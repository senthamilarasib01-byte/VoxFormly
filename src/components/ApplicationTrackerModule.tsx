import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileUp,
  Globe,
  Loader2,
  Mic,
  MicOff,
  Plus,
  RefreshCw,
  Scale,
  Sparkles,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import { readFileAsBase64 } from '../lib/fileUtils';
import {
  downloadCalendarReminderIcs,
  requestAndSendBrowserNotification,
} from '../lib/notifications';
import { getUiStrings } from '../lib/i18n';
import {
  playVoiceReply,
  startUnifiedVoiceRecorder,
  stopActiveVoicePlayback,
  unlockVoicePlayback,
  type UnifiedVoiceSession,
} from '../lib/voiceUtils';
import { useVoiceInput } from './VoiceInputProvider';
import type {
  ApplicationStatus,
  DeadlineReminder,
  SupportedLanguage,
  TrackedApplication,
  WorkspaceSection,
} from '../types/voxformly';

interface ApplicationTrackerModuleProps {
  applications: TrackedApplication[];
  reminders: DeadlineReminder[];
  preferredLanguage: SupportedLanguage;
  onAddApplication: (
    app: Omit<TrackedApplication, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  ) => Promise<void>;
  onUpdateStatus: (id: string, status: ApplicationStatus) => Promise<void>;
  onUpdateDetails?: (
    id: string,
    updates: {
      status?: ApplicationStatus;
      stages?: TrackedApplication['stages'];
      deadlineOrAdmitDate?: string;
      notes?: string;
    },
  ) => Promise<void>;
  onDeleteApplication: (id: string) => Promise<void>;
  onAddReminder: (
    reminder: Omit<DeadlineReminder, 'id' | 'ownerId' | 'createdAt'>,
  ) => Promise<void>;
  onToggleReminder: (id: string, completed: boolean) => Promise<void>;
  onDeleteReminder: (id: string) => Promise<void>;
  onEscalateToGrievance: (app: TrackedApplication) => void;
  onNavigate: (section: WorkspaceSection) => void;
}

const DEMO_RECEIPT_TEXT = `GOVERNMENT ACKNOWLEDGMENT RECEIPT (DEMO EXAMPLE)
Portal: National / State Welfare & Citizen Services Portal
Application Reference Number: DEMO-WELFARE-2026-88341
Scheme Name: Chief Minister Youth Skill & Stipend Grant (Demo)
Submission Date: 2026-11-18
Status: Submitted — Forwarded to District Verification Cell
Important Date: Verification Window on 2026-12-28`;

function formatDaysCountdown(dateStr: string): string | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}/.test(dateStr)) return null;
  const target = new Date(dateStr.slice(0, 10) + 'T00:00:00');
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return 'Due today';
  if (diffDays === 1) return 'Due tomorrow';
  if (diffDays > 1) return `${diffDays} days left`;
  return `${Math.abs(diffDays)}d past date`;
}

export const ApplicationTrackerModule: React.FC<ApplicationTrackerModuleProps> = ({
  applications,
  reminders,
  preferredLanguage,
  onAddApplication,
  onUpdateStatus,
  onUpdateDetails,
  onDeleteApplication,
  onAddReminder,
  onToggleReminder,
  onDeleteReminder,
  onEscalateToGrievance,
}) => {
  const t = getUiStrings(preferredLanguage);
  const [statusFilter, setStatusFilter] = useState<'All' | ApplicationStatus>('All');
  const [receiptText, setReceiptText] = useState('');
  const [uploadedReceipt, setUploadedReceipt] = useState<{
    name: string;
    base64: string;
    mimeType: string;
  } | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [addingDemo, setAddingDemo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reminderNotice, setReminderNotice] = useState<string | null>(null);

  const [newReminderTitle, setNewReminderTitle] = useState('');
  const [newReminderDate, setNewReminderDate] = useState('');
  const [savingReminder, setSavingReminder] = useState(false);
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);

  // Direct Manual / Voice-Filled Application Entry
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualAppNo, setManualAppNo] = useState('');
  const [manualPortalName, setManualPortalName] = useState('');
  const [manualPortalUrl, setManualPortalUrl] = useState('https://scholarships.gov.in');
  const [manualSubmissionDate, setManualSubmissionDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [manualDeadline, setManualDeadline] = useState('');
  const [manualStatus, setManualStatus] = useState<ApplicationStatus>('Submitted');
  const [savingManual, setSavingManual] = useState(false);

  // Voice Add / Search inside Application Tracker
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [liveVoiceText, setLiveVoiceText] = useState('');
  const voiceSessionRef = useRef<UnifiedVoiceSession | null>(null);

  // Live Portal Verification Results per App ID
  const [checkingPortalId, setCheckingPortalId] = useState<string | null>(null);
  const [portalChecks, setPortalChecks] = useState<
    Record<string, { reachable: boolean; note: string; checkedAt: string }>
  >({});

  const { registerModuleVoiceHandler } = useVoiceInput();

  useEffect(() => {
    return () => {
      voiceSessionRef.current?.abort();
      stopActiveVoicePlayback();
    };
  }, []);

  useEffect(() => {
    registerModuleVoiceHandler('tracker', async (result) => {
      const english = (
        result.officialEnglishTranslation ||
        result.rawTranscript ||
        ''
      ).trim();
      if (!english) return;
      const lower = english.toLowerCase();

      if (lower.includes('read') || lower.includes('status') || lower.includes('summary') || lower.includes('deadline')) {
        await handleToggleSpeakDeadlines();
        return 'Reading your tracked application statuses and deadlines aloud.';
      }

      setReceiptText(english);
      setShowManualForm(true);
      setManualTitle(english.slice(0, 120));
      const appIdMatch = english.match(/[A-Z0-9]{2,}-\d{3,}[A-Z0-9-]*/i);
      if (appIdMatch) {
        setManualAppNo(appIdMatch[0].toUpperCase());
      }
      const dateMatch = english.match(/\d{4}-\d{2}-\d{2}/);
      if (dateMatch) {
        setManualDeadline(dateMatch[0]);
      }
      setReminderNotice(
        `Captured by global voice (${preferredLanguage}): "${english}". Review below and tap Save Application.`,
      );
      return `Opened Add Application form pre-filled from voice: "${english}".`;
    });
    return () => registerModuleVoiceHandler('tracker', null);
  });

  const speakText = async (key: string, text: string) => {
    unlockVoicePlayback();
    if (speakingKey === key) {
      stopActiveVoicePlayback();
      setSpeakingKey(null);
      return;
    }
    setSpeakingKey(key);
    try {
      await playVoiceReply(text, preferredLanguage, {
        onEnded: () => setSpeakingKey((cur) => (cur === key ? null : cur)),
      });
    } catch {
      setSpeakingKey(null);
    }
  };

  const handleToggleSpeakDeadlines = async () => {
    const openReminders = reminders.filter((r) => !r.completed);
    const appDates = applications.filter((a) => a.deadlineOrAdmitDate);
    const parts: string[] = [];
    if (applications.length > 0) {
      parts.push(
        `You are tracking ${applications.length} applications. ` +
          applications
            .slice(0, 3)
            .map((a) => `${a.title}, reference ${a.applicationNumber}, status ${a.status}.`)
            .join(' '),
      );
    }
    if (openReminders.length > 0) {
      parts.push(
        `You have ${openReminders.length} pending reminders. ` +
          openReminders.slice(0, 4).map((r) => `${r.title} due on ${r.dueDate}.`).join(' '),
      );
    }
    if (appDates.length > 0) {
      parts.push(
        `Upcoming dates: ` +
          appDates
            .slice(0, 3)
            .map((a) => `${a.title}, date ${a.deadlineOrAdmitDate}.`)
            .join(' '),
      );
    }
    const text =
      parts.join(' ') ||
      'You have no tracked applications or pending reminders right now.';
    await speakText('tracker-deadlines', text);
  };

  const handleToggleVoiceTracker = async () => {
    unlockVoicePlayback();
    setError(null);
    setReminderNotice(null);
    if (voiceListening && voiceSessionRef.current) {
      voiceSessionRef.current.stop();
      setVoiceListening(false);
      return;
    }
    setLiveVoiceText('');
    try {
      const session = await startUnifiedVoiceRecorder({
        language: preferredLanguage,
        onLiveTranscript: (txt) => setLiveVoiceText(txt),
        onError: (msg) => {
          setVoiceListening(false);
          setError(msg);
        },
        onComplete: async (capture) => {
          setVoiceListening(false);
          setVoiceBusy(true);
          try {
            const resp = await fetch('/api/ai/voicesaathi', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                ...capture,
                fallbackTranscript: capture.fallbackText,
                preferredLanguage,
              }),
            });
            const data = await resp.json();
            if (!resp.ok) {
              throw new Error(data.error || 'Could not understand voice command.');
            }
            const english = (
              data.officialEnglishTranslation ||
              data.rawTranscript ||
              ''
            ).trim();
            if (!english) return;

            const lower = english.toLowerCase();
            if (lower.includes('read') || lower.includes('status') || lower.includes('summary')) {
              await handleToggleSpeakDeadlines();
              return;
            }

            // Use receipt extractor on spoken text to auto-populate structured tracking fields
            setReceiptText(english);
            setShowManualForm(true);
            setManualTitle(english.slice(0, 120));
            const appIdMatch = english.match(/[A-Z0-9]{2,}-\d{3,}[A-Z0-9-]*/i);
            if (appIdMatch) {
              setManualAppNo(appIdMatch[0].toUpperCase());
            }
            const dateMatch = english.match(/\d{4}-\d{2}-\d{2}/);
            if (dateMatch) {
              setManualDeadline(dateMatch[0]);
            }
            setReminderNotice(
              `Captured by voice (${preferredLanguage}): "${english}". Review below and tap Save Application (or Extract from Receipt).`,
            );
            if (data.readBackConfirmation) {
              await speakText('tracker-voice-ack', data.readBackConfirmation);
            }
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setVoiceBusy(false);
          }
        },
      });
      voiceSessionRef.current = session;
      setVoiceListening(true);
    } catch (err) {
      setVoiceListening(false);
      setError((err as Error).message);
    }
  };

  const handleSaveManualApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim() || !manualAppNo.trim()) return;
    setSavingManual(true);
    setError(null);
    try {
      await onAddApplication({
        applicationNumber: manualAppNo.trim(),
        title: manualTitle.trim(),
        portalName: manualPortalName.trim() || 'Official Government Portal',
        officialStatusUrl:
          manualPortalUrl.trim() || 'https://services.india.gov.in',
        category: 'Citizen services',
        submissionDate:
          manualSubmissionDate || new Date().toISOString().slice(0, 10),
        deadlineOrAdmitDate: manualDeadline.trim() || 'Awaiting update',
        status: manualStatus,
        sourceType: 'User updated',
        stages: [
          {
            label: 'Application submitted',
            status: manualStatus === 'Drafting' ? 'In progress' : 'Completed',
            date: manualSubmissionDate || new Date().toISOString().slice(0, 10),
          },
          {
            label: 'Document verification',
            status:
              manualStatus === 'Approved'
                ? 'Completed'
                : manualStatus === 'Submitted' || manualStatus === 'Pending Verification'
                  ? 'In progress'
                  : 'Awaiting official update',
            date: manualDeadline.trim() || 'In progress',
          },
          {
            label: 'Final approval / sanction',
            status: manualStatus === 'Approved' ? 'Completed' : 'Awaiting official update',
            date: manualStatus === 'Approved' ? 'Completed' : 'Awaiting official update',
          },
        ],
        notes: 'Added to real-time Cloud Tracker.',
        isDemo: false,
      });
      setManualTitle('');
      setManualAppNo('');
      setManualPortalName('');
      setManualDeadline('');
      setShowManualForm(false);
      setReminderNotice('Application added to real-time Cloud Tracker.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingManual(false);
    }
  };

  const handleCheckOfficialPortalLive = async (app: TrackedApplication) => {
    setCheckingPortalId(app.id);
    try {
      if (navigator.clipboard && app.applicationNumber) {
        await navigator.clipboard.writeText(app.applicationNumber).catch(() => undefined);
      }
      const resp = await fetch('/api/tracker/check-portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ officialStatusUrl: app.officialStatusUrl }),
      });
      const data = await resp.json();
      setPortalChecks((prev) => ({
        ...prev,
        [app.id]: {
          reachable: Boolean(data.reachable),
          note: data.note || data.error || 'Checked official portal.',
          checkedAt: new Date().toLocaleTimeString(),
        },
      }));
    } catch (err) {
      setPortalChecks((prev) => ({
        ...prev,
        [app.id]: {
          reachable: false,
          note: err instanceof Error ? err.message : 'Unable to reach portal check.',
          checkedAt: new Date().toLocaleTimeString(),
        },
      }));
    } finally {
      setCheckingPortalId(null);
    }
  };

  const handleCycleStage = async (app: TrackedApplication, stageIndex: number) => {
    if (!onUpdateDetails) return;
    const order = ['Awaiting official update', 'In progress', 'Completed'] as const;
    const updatedStages = app.stages.map((st, idx) => {
      if (idx !== stageIndex) return st;
      const curPos = order.indexOf(st.status as (typeof order)[number]);
      const nextStatus = order[(curPos + 1) % order.length];
      return {
        ...st,
        status: nextStatus,
        date:
          nextStatus === 'Completed'
            ? new Date().toISOString().slice(0, 10)
            : st.date,
      };
    });
    const allCompleted = updatedStages.every((s) => s.status === 'Completed');
    const nextAppStatus: ApplicationStatus = allCompleted
      ? 'Approved'
      : updatedStages.some((s) => s.status === 'In progress')
        ? 'Pending Verification'
        : app.status;
    await onUpdateDetails(app.id, {
      stages: updatedStages,
      status: nextAppStatus,
    });
  };

  const handleReceiptUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const { base64, mimeType } = await readFileAsBase64(file);
      setUploadedReceipt({ name: file.name, base64, mimeType });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleExtractReceipt = async () => {
    if (!uploadedReceipt && !receiptText.trim()) {
      setError('Upload an acknowledgment receipt PDF/image or paste receipt text.');
      return;
    }
    setExtracting(true);
    setError(null);
    try {
      const response = await fetch('/api/ai/extract-receipt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          receiptText: uploadedReceipt ? '' : receiptText,
          fileBase64: uploadedReceipt?.base64,
          mimeType: uploadedReceipt?.mimeType,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Receipt extraction failed.');
      }

      const extracted = data.extracted as Omit<
        TrackedApplication,
        'id' | 'ownerId' | 'createdAt' | 'updatedAt'
      >;
      await onAddApplication(extracted);
      setUploadedReceipt(null);
      setReceiptText('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setExtracting(false);
    }
  };

  const handleAddDemoApplication = async () => {
    setAddingDemo(true);
    setError(null);
    try {
      await onAddApplication({
        applicationNumber: 'DEMO-NSP-2026-40921',
        title: 'Post-Matric State Scholarship (Demo Example)',
        portalName: 'National Scholarship Portal',
        officialStatusUrl: 'https://scholarships.gov.in',
        category: 'Education',
        submissionDate: '2026-10-14',
        deadlineOrAdmitDate: '2026-12-20',
        status: 'Pending Verification',
        sourceType: 'Demo example',
        stages: [
          { label: 'Application submitted', status: 'Completed', date: '2026-10-14' },
          {
            label: 'Institute & district verification',
            status: 'In progress',
            date: 'Awaiting official update',
          },
          {
            label: 'Disbursement decision',
            status: 'Awaiting official update',
            date: 'Check official portal',
          },
        ],
        notes:
          'Clearly-labeled demo example record. Upload your own receipt PDF above to track real applications.',
        isDemo: true,
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAddingDemo(false);
    }
  };

  const handleEnableBrowserReminder = async (app: TrackedApplication) => {
    setReminderNotice(null);
    const res = await requestAndSendBrowserNotification(
      `VoxFormly Reminder: ${app.title}`,
      `App ID ${app.applicationNumber} — Next window: ${app.deadlineOrAdmitDate}. Check status at ${app.officialStatusUrl}`,
    );
    setReminderNotice(res.message);
    if (res.granted) {
      await onAddReminder({
        title: `Check status: ${app.title} (${app.applicationNumber})`,
        dueDate: app.deadlineOrAdmitDate || new Date().toISOString().slice(0, 10),
        channel: 'Browser Notification',
        completed: false,
      });
    }
  };

  const handleExportCalendarReminder = async (app: TrackedApplication) => {
    downloadCalendarReminderIcs({
      title: `Application Deadline: ${app.title}`,
      dueDate: app.deadlineOrAdmitDate,
      description: `Application ID: ${app.applicationNumber}. Official portal: ${app.officialStatusUrl}`,
    });
    await onAddReminder({
      title: `Calendar alert saved: ${app.title}`,
      dueDate: app.deadlineOrAdmitDate || new Date().toISOString().slice(0, 10),
      channel: 'Calendar Export',
      completed: false,
    });
    setReminderNotice('Calendar (.ics) reminder downloaded and saved to your reminder list.');
  };

  const handleAddCustomReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newReminderTitle.trim() || !newReminderDate.trim()) return;
    setSavingReminder(true);
    try {
      await onAddReminder({
        title: newReminderTitle.trim(),
        dueDate: newReminderDate,
        channel: 'In-App Reminder',
        completed: false,
      });
      setNewReminderTitle('');
      setNewReminderDate('');
    } finally {
      setSavingReminder(false);
    }
  };

  const filteredApps = applications.filter(
    (app) => statusFilter === 'All' || app.status === statusFilter,
  );

  return (
    <div className="space-y-6">
      {/* Header + Voice & Quick-Add Controls */}
      <div className="flex flex-col justify-between gap-4 border-b border-violet-100 pb-5 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold text-violet-700">
            {t.cardTrackTitle} · Real-Time Cloud Sync · {t.defaultLanguageBadge}: {preferredLanguage}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-indigo-950">
            {t.trackerTitle}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {t.cardTrackDesc}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={voiceBusy}
            onClick={handleToggleVoiceTracker}
            className={`inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold text-white whitespace-nowrap cursor-pointer ${
              voiceListening
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-indigo-950 hover:bg-indigo-900'
            }`}
          >
            {voiceBusy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Processing...</span>
              </>
            ) : voiceListening ? (
              <>
                <MicOff className="h-4 w-4" />
                <span>Stop Listening</span>
              </>
            ) : (
              <>
                <Mic className="h-4 w-4" />
                <span>Add / Check by Voice</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleToggleSpeakDeadlines}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100 whitespace-nowrap cursor-pointer"
          >
            {speakingKey === 'tracker-deadlines' ? (
              <Square className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
            <span>{speakingKey === 'tracker-deadlines' ? t.stopVoiceBtn : 'Voice Summary'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowManualForm((p) => !p)}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700 whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>{showManualForm ? 'Close Form' : 'Add Application'}</span>
          </button>
        </div>
      </div>

      {voiceListening && (
        <div className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-xs text-indigo-950">
          <span className="font-bold text-rose-600">● Listening ({preferredLanguage}): </span>
          <span>
            {liveVoiceText ||
              'Say your application name, application ID, or say "Read status"...'}
          </span>
        </div>
      )}

      {/* Direct Manual / Voice-Prefilled Application Entry */}
      {showManualForm && (
        <form
          onSubmit={handleSaveManualApplication}
          className="rounded-2xl border border-violet-200 bg-white p-4 sm:p-6 space-y-4 shadow-xs"
        >
          <div>
            <h2 className="font-display text-base font-bold text-indigo-950">
              Add Application Directly to Real-Time Tracker
            </h2>
            <p className="text-xs text-slate-500">
              Syncs immediately to your cloud account across devices and lets you track milestones and portal status.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Scheme / Exam Title *
              </label>
              <input
                type="text"
                required
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
                placeholder="e.g. Post-Matric Scholarship 2026"
                className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Application / Reference Number *
              </label>
              <input
                type="text"
                required
                value={manualAppNo}
                onChange={(e) => setManualAppNo(e.target.value)}
                placeholder="e.g. NSP-2026-48102"
                className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm text-indigo-950"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Portal Name
              </label>
              <input
                type="text"
                value={manualPortalName}
                onChange={(e) => setManualPortalName(e.target.value)}
                placeholder="e.g. National Scholarship Portal"
                className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Official Status URL
              </label>
              <input
                type="url"
                value={manualPortalUrl}
                onChange={(e) => setManualPortalUrl(e.target.value)}
                placeholder="https://scholarships.gov.in"
                className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-indigo-950"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Submission Date
              </label>
              <input
                type="date"
                value={manualSubmissionDate}
                onChange={(e) => setManualSubmissionDate(e.target.value)}
                className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Next Deadline / Verification Date
              </label>
              <input
                type="date"
                value={manualDeadline}
                onChange={(e) => setManualDeadline(e.target.value)}
                className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <select
              aria-label="Initial application status"
              value={manualStatus}
              onChange={(e) => setManualStatus(e.target.value as ApplicationStatus)}
              className="min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-indigo-950"
            >
              <option value="Drafting">Drafting</option>
              <option value="Submitted">Submitted</option>
              <option value="Pending Verification">Pending Verification</option>
              <option value="Action Required">Action Required</option>
            </select>
            <button
              type="submit"
              disabled={savingManual}
              className="min-h-[42px] rounded-xl bg-violet-600 px-5 py-2 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-60 cursor-pointer"
            >
              {savingManual ? 'Saving...' : 'Save Application to Tracker'}
            </button>
          </div>
        </form>
      )}

      {/* Receipt Extractor */}
      <div className="rounded-2xl border border-violet-100 bg-white p-4 sm:p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-indigo-950">
            Add Application from Acknowledgment Receipt
          </h2>
          <button
            type="button"
            onClick={() => setReceiptText(DEMO_RECEIPT_TEXT)}
            className="text-xs font-semibold text-violet-700 hover:underline cursor-pointer"
          >
            Load Demo Receipt Text (Optional)
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <label className="flex h-full min-h-[140px] cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-violet-300 bg-violet-50/40 p-4 text-center hover:border-violet-500 hover:bg-violet-50 transition-colors">
              <FileUp className="h-6 w-6 text-violet-600" />
              <span className="mt-2 text-xs font-semibold text-indigo-950 break-all">
                {uploadedReceipt
                  ? `Selected: ${uploadedReceipt.name}`
                  : 'Upload Acknowledgment PDF or Image'}
              </span>
              <span className="mt-0.5 text-[11px] text-slate-500">
                Extracts application ID, portal URL &amp; important dates
              </span>
              <input
                type="file"
                accept=".pdf,image/*"
                onChange={handleReceiptUpload}
                className="sr-only"
              />
            </label>
          </div>

          <div className="lg:col-span-7 flex flex-col justify-between">
            <textarea
              rows={5}
              value={receiptText}
              onChange={(e) => setReceiptText(e.target.value)}
              placeholder="Or paste acknowledgment receipt text here..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-indigo-950 focus:border-violet-500 focus:bg-white focus:outline-none"
            />
            {error && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                <span>{error}</span>
                <button
                  type="button"
                  onClick={handleExtractReceipt}
                  className="font-bold underline cursor-pointer shrink-0"
                >
                  Retry
                </button>
              </div>
            )}
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                disabled={extracting}
                onClick={handleExtractReceipt}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {extracting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Extracting Receipt...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{t.trackerExtractBtn}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {reminderNotice && (
        <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3.5 text-xs text-sky-900">
          <Bell className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" />
          <span>{reminderNotice}</span>
        </div>
      )}

      {/* Filter Bar */}
      {applications.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                'All',
                'Drafting',
                'Submitted',
                'Pending Verification',
                'Action Required',
                'Approved',
              ] as Array<'All' | ApplicationStatus>
            ).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === status
                    ? 'bg-violet-600 text-white'
                    : 'border border-slate-200 bg-white text-slate-600 hover:text-indigo-950'
                }`}
              >
                {status}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            Showing {filteredApps.length} of {applications.length} tracked
          </span>
        </div>
      )}

      {/* Empty State or Application Cards */}
      {filteredApps.length === 0 ? (
        <div className="rounded-2xl border border-violet-100 bg-white p-8 text-center space-y-4">
          <Clock className="mx-auto h-9 w-9 text-violet-400" />
          <div>
            <p className="font-display text-base font-bold text-indigo-950">
              {applications.length === 0
                ? 'No tracked applications yet'
                : 'No applications match this status filter'}
            </p>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
              {applications.length === 0
                ? 'Upload an acknowledgment receipt PDF or image above to extract your application number, official portal link, and deadline.'
                : 'Select "All" above to see all your tracked applications.'}
            </p>
          </div>
          {applications.length === 0 && (
            <button
              type="button"
              disabled={addingDemo}
              onClick={handleAddDemoApplication}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <Sparkles className="h-4 w-4 text-amber-600" />
              {addingDemo ? 'Loading...' : 'Add Clearly-Labelled Demo Application'}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {filteredApps.map((app) => {
            const countdown = formatDaysCountdown(app.deadlineOrAdmitDate);
            const portalCheck = portalChecks[app.id];
            const isSpeakingCard = speakingKey === `app-${app.id}`;
            const cardVoiceSummary = `${app.title}. Application number ${app.applicationNumber}. Portal ${app.portalName}. Status ${app.status}. Next date ${app.deadlineOrAdmitDate}. ${app.notes}`;

            return (
              <div
                key={app.id}
                className="rounded-2xl border border-violet-100 bg-white p-4 sm:p-6 space-y-5 shadow-xs"
              >
                <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 lg:flex-row lg:items-start">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-indigo-950 tabular-nums">
                        {app.applicationNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{app.portalName}</span>
                      <span aria-hidden="true">·</span>
                      <span>Source: {app.sourceType}</span>
                      {app.isDemo && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                          DEMO EXAMPLE
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1 font-display text-lg font-bold text-indigo-950 break-words">
                      {app.title}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      aria-label={`Update status for ${app.title}`}
                      disabled={app.status === 'Approved'}
                      value={app.status}
                      onChange={(e) =>
                        onUpdateStatus(app.id, e.target.value as ApplicationStatus)
                      }
                      className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-950 disabled:opacity-70 cursor-pointer"
                    >
                      <option value="Drafting">Drafting</option>
                      <option value="Submitted">Submitted</option>
                      <option value="Pending Verification">Pending Verification</option>
                      <option value="Action Required">Action Required</option>
                      <option value="Approved">Approved</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => speakText(`app-${app.id}`, cardVoiceSummary)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {isSpeakingCard ? (
                        <Square className="h-3.5 w-3.5 fill-current" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                      <span>{isSpeakingCard ? t.stopVoiceBtn : 'Listen'}</span>
                    </button>

                    {app.officialStatusUrl && (
                      <>
                        <button
                          type="button"
                          disabled={checkingPortalId === app.id}
                          onClick={() => handleCheckOfficialPortalLive(app)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {checkingPortalId === app.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5" />
                          )}
                          <span>Verify Portal Live</span>
                        </button>
                        <a
                          href={app.officialStatusUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          <Globe className="h-3.5 w-3.5 text-emerald-700" />
                          <span>Open Portal</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => onEscalateToGrievance(app)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-800 hover:bg-violet-100 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Scale className="h-3.5 w-3.5" />
                      <span>Prepare Grievance / RTI</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteApplication(app.id)}
                      aria-label={`Delete ${app.title}`}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {portalCheck && (
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs ${
                      portalCheck.reachable
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-amber-200 bg-amber-50 text-amber-900'
                    }`}
                  >
                    <span>
                      <strong>Live Portal Status:</strong> {portalCheck.note} (Application ID copied to clipboard)
                    </span>
                    <span className="font-mono text-[11px] opacity-80">
                      Checked at {portalCheck.checkedAt}
                    </span>
                  </div>
                )}

                {/* Interactive 3-Step Timeline */}
                <div className="space-y-2">
                  <p className="text-[11px] font-medium text-slate-500">
                    Milestone Timeline {onUpdateDetails ? '(tap any stage to update progress live in Cloud)' : ''}
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {app.stages.map((stage, idx) => (
                      <button
                        key={idx}
                        type="button"
                        disabled={!onUpdateDetails || app.status === 'Approved'}
                        onClick={() => handleCycleStage(app, idx)}
                        className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-left transition-colors hover:border-violet-300 hover:bg-violet-50/40 disabled:cursor-default disabled:hover:border-slate-200 disabled:hover:bg-slate-50 cursor-pointer"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-mono text-slate-500 tabular-nums">
                            0{idx + 1}
                          </span>
                          {stage.status === 'Completed' ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Completed
                            </span>
                          ) : stage.status === 'In progress' ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                              <Clock className="h-3.5 w-3.5" />
                              In progress
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-medium text-slate-500">
                              <AlertCircle className="h-3.5 w-3.5" />
                              Awaiting update
                            </span>
                          )}
                        </div>
                        <p className="mt-2 text-sm font-semibold text-indigo-950">
                          {stage.label}
                        </p>
                        <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                          {stage.date}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-slate-600 sm:flex-row sm:items-center">
                  <p>{app.notes}</p>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="inline-flex items-center gap-1.5 font-mono font-medium text-violet-700 tabular-nums">
                      <CalendarClock className="h-3.5 w-3.5" />
                      Next Date: {app.deadlineOrAdmitDate}
                    </span>
                    {countdown && (
                      <span className="rounded-lg bg-violet-100 px-2 py-0.5 text-[11px] font-bold text-violet-900">
                        {countdown}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleEnableBrowserReminder(app)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Bell className="h-3 w-3 text-violet-600" />
                      Alert Me
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportCalendarReminder(app)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <CalendarPlus className="h-3 w-3 text-sky-600" />
                      Calendar (.ics)
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Cloud Deadline Reminders Checklist */}
      <div className="rounded-2xl border border-violet-100 bg-white p-4 sm:p-6 space-y-4 shadow-xs">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-bold text-indigo-950">
              My Deadline Reminders
            </h2>
            <p className="text-xs text-slate-500">
              Saved in your cloud account. Export `.ics` alerts or trigger browser
              notifications for any application above.
            </p>
          </div>
          <button
            type="button"
            onClick={handleToggleSpeakDeadlines}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
          >
            {speakingKey === 'tracker-deadlines' ? (
              <Square className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" />
            )}
            <span>
              {speakingKey === 'tracker-deadlines' ? t.stopVoiceBtn : 'Voice Instructions'}
            </span>
          </button>
        </div>

        <form
          onSubmit={handleAddCustomReminder}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <input
            type="text"
            value={newReminderTitle}
            onChange={(e) => setNewReminderTitle(e.target.value)}
            placeholder="e.g. Renew Income Certificate before scholarship round"
            className="min-h-[42px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
          />
          <input
            type="date"
            value={newReminderDate}
            onChange={(e) => setNewReminderDate(e.target.value)}
            className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
          />
          <button
            type="submit"
            disabled={savingReminder || !newReminderTitle.trim() || !newReminderDate}
            className="min-h-[42px] rounded-xl bg-indigo-950 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-900 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {savingReminder ? 'Adding...' : 'Add Reminder'}
          </button>
        </form>

        {reminders.length > 0 && (
          <div className="divide-y divide-slate-100">
            {reminders.map((rem) => (
              <div
                key={rem.id}
                className="flex items-center justify-between gap-3 py-2.5"
              >
                <label className="flex items-start gap-2.5 cursor-pointer min-w-0">
                  <input
                    type="checkbox"
                    checked={rem.completed}
                    onChange={(e) => onToggleReminder(rem.id, e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-violet-600"
                  />
                  <div className="min-w-0">
                    <p
                      className={`text-sm font-medium break-words ${
                        rem.completed
                          ? 'line-through text-slate-400'
                          : 'text-indigo-950'
                      }`}
                    >
                      {rem.title}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Due: {rem.dueDate} · {rem.channel}
                    </p>
                  </div>
                </label>
                <button
                  type="button"
                  onClick={() => onDeleteReminder(rem.id)}
                  aria-label={`Delete reminder ${rem.title}`}
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer shrink-0"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
