import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Mic,
  MicOff,
  Scale,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import { getUiStrings, LANGUAGE_OPTIONS } from '../lib/i18n';
import { downloadGrievancePdf } from '../lib/pdfExport';
import {
  playVoiceReply,
  startUnifiedVoiceRecorder,
  stopActiveVoicePlayback,
  unlockVoicePlayback,
  type UnifiedVoiceSession,
} from '../lib/voiceUtils';
import { useVoiceInput } from './VoiceInputProvider';
import type {
  ApplicantProfile,
  GrievanceDraft,
  GrievanceIssueType,
  SupportedLanguage,
  TrackedApplication,
} from '../types/voxformly';

interface GrievanceAssistantModuleProps {
  profile: ApplicantProfile;
  applications: TrackedApplication[];
  grievances: GrievanceDraft[];
  preselectedApplication: TrackedApplication | null;
  onChangeLanguage: (lang: SupportedLanguage) => void;
  onSaveGrievanceDraft: (
    draft: Omit<GrievanceDraft, 'id' | 'ownerId' | 'createdAt'>,
  ) => Promise<void>;
}

const ISSUE_TYPES: GrievanceIssueType[] = [
  'Delayed Verification',
  'RTI Status Request (RTI Act 2005)',
  'Scholarship Disbursement Delay',
  'Document Rejection Appeal',
];

const OFFICIAL_PORTALS = [
  {
    name: 'CPGRAMS (Centralized Public Grievance Redress)',
    url: 'https://pgportal.gov.in',
    scope: 'Central ministries, SSC, UPSC, scholarships & public grievances',
  },
  {
    name: 'RTI Online Portal (Govt. of India)',
    url: 'https://rtionline.gov.in',
    scope: 'Right to Information status & public authority disclosures',
  },
  {
    name: 'National Scholarship Portal Helpdesk',
    url: 'https://scholarships.gov.in',
    scope: 'Post-matric & central sector scholarship disbursement queries',
  },
];

export const GrievanceAssistantModule: React.FC<GrievanceAssistantModuleProps> = ({
  profile,
  applications,
  grievances,
  preselectedApplication,
  onChangeLanguage,
  onSaveGrievanceDraft,
}) => {
  const pendingApps = applications.filter(
    (app) => app.status === 'Pending Verification' || app.status === 'Action Required',
  );

  const [selectedAppId, setSelectedAppId] = useState<string>(
    preselectedApplication?.id || pendingApps[0]?.id || applications[0]?.id || '',
  );
  const [manualSchemeName, setManualSchemeName] = useState('');
  const [manualAppNumber, setManualAppNumber] = useState('');
  const [manualPortalName, setManualPortalName] = useState('');
  const [issueType, setIssueType] = useState<GrievanceIssueType>('Delayed Verification');
  const regionalLanguage = profile.preferredLanguage;
  const t = getUiStrings(regionalLanguage);
  const [additionalContext, setAdditionalContext] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeDraft, setActiveDraft] = useState<GrievanceDraft | null>(
    grievances[0] ?? null,
  );
  const [copiedLang, setCopiedLang] = useState<'en' | 'reg' | null>(null);
  const [dictating, setDictating] = useState(false);
  const [dictatingBusy, setDictatingBusy] = useState(false);
  const [liveDictate, setLiveDictate] = useState('');
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const voiceSessionRef = useRef<UnifiedVoiceSession | null>(null);

  const { registerModuleVoiceHandler } = useVoiceInput();

  useEffect(() => {
    return () => {
      voiceSessionRef.current?.abort();
      stopActiveVoicePlayback();
    };
  }, []);

  useEffect(() => {
    registerModuleVoiceHandler('grievance', (result) => {
      const english = (
        result.officialEnglishTranslation ||
        result.rawTranscript ||
        ''
      ).trim();
      if (!english) return;
      const lower = english.toLowerCase();
      if (lower.includes('rti')) {
        setIssueType('RTI Status Request (RTI Act 2005)');
      } else if (lower.includes('scholarship') || lower.includes('disbursement')) {
        setIssueType('Scholarship Disbursement Delay');
      } else if (lower.includes('reject')) {
        setIssueType('Document Rejection Appeal');
      }
      setAdditionalContext((prev) =>
        prev.trim() ? `${prev.trim()}\n${english}` : english,
      );
      return `Added spoken details to Grievance / RTI context: "${english}".`;
    });
    return () => registerModuleVoiceHandler('grievance', null);
  }, [registerModuleVoiceHandler]);

  const handleSpeakDraft = async (key: string, text: string, lang: SupportedLanguage) => {
    unlockVoicePlayback();
    if (speakingKey === key) {
      stopActiveVoicePlayback();
      setSpeakingKey(null);
      return;
    }
    setSpeakingKey(key);
    try {
      await playVoiceReply(text, lang, {
        onEnded: () => setSpeakingKey((cur) => (cur === key ? null : cur)),
      });
    } catch {
      setSpeakingKey(null);
    }
  };

  const handleToggleDictateContext = async () => {
    unlockVoicePlayback();
    setError(null);
    if (dictating && voiceSessionRef.current) {
      voiceSessionRef.current.stop();
      setDictating(false);
      return;
    }
    setLiveDictate('');
    try {
      const session = await startUnifiedVoiceRecorder({
        language: regionalLanguage,
        onLiveTranscript: (txt) => setLiveDictate(txt),
        onError: (msg) => {
          setDictating(false);
          setError(msg);
        },
        onComplete: async (capture) => {
          setDictating(false);
          setDictatingBusy(true);
          try {
            const resp = await fetch('/api/ai/voicesaathi', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                ...capture,
                fallbackTranscript: capture.fallbackText,
                preferredLanguage: regionalLanguage,
              }),
            });
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || 'Could not process voice.');
            const english = (data.officialEnglishTranslation || data.rawTranscript || '').trim();
            if (english) {
              setAdditionalContext((prev) =>
                prev.trim() ? `${prev.trim()} ${english}` : english,
              );
            }
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setDictatingBusy(false);
          }
        },
      });
      voiceSessionRef.current = session;
      setDictating(true);
    } catch (err) {
      setDictating(false);
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    if (preselectedApplication) {
      setSelectedAppId(preselectedApplication.id);
    } else if (!selectedAppId && applications.length > 0) {
      setSelectedAppId(pendingApps[0]?.id || applications[0].id);
    }
  }, [preselectedApplication, applications, pendingApps, selectedAppId]);

  useEffect(() => {
    if (!activeDraft && grievances.length > 0) {
      setActiveDraft(grievances[0]);
    }
  }, [grievances, activeDraft]);

  const selectedApp = applications.find((a) => a.id === selectedAppId) ?? null;

  const handleGenerateDraft = async () => {
    const schemeName = selectedApp?.title || manualSchemeName.trim();
    const applicationNumber =
      selectedApp?.applicationNumber || manualAppNumber.trim() || 'PENDING-REF';
    const portalName =
      selectedApp?.portalName || manualPortalName.trim() || 'Concerned Department Portal';

    if (!schemeName) {
      setError(
        'Please select a tracked application or enter the scheme/application name below.',
      );
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/ai/draft-grievance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          applicationNumber,
          schemeName,
          portalName,
          submissionDate:
            selectedApp?.submissionDate || new Date().toISOString().slice(0, 10),
          issueType,
          regionalLanguage,
          applicantName: profile.fullName,
          districtAndState:
            [profile.district, profile.state].filter(Boolean).join(', ') || 'India',
          additionalContext,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to draft grievance.');
      }

      const draftInput: Omit<GrievanceDraft, 'id' | 'ownerId' | 'createdAt'> = {
        applicationId: selectedApp?.id || '',
        applicationNumber,
        schemeName,
        issueType,
        regionalLanguage,
        englishLetter: data.drafted.englishLetter,
        regionalLetter: data.drafted.regionalLetter,
        officialPortalName: data.drafted.officialPortalName,
        officialPortalUrl: data.drafted.officialPortalUrl,
        proceduralSteps: data.drafted.proceduralSteps || [],
      };

      await onSaveGrievanceDraft(draftInput);
      setActiveDraft({
        ...draftInput,
        id: `grv_${Date.now()}`,
        ownerId: profile.uid,
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async (text: string, which: 'en' | 'reg') => {
    await navigator.clipboard.writeText(text);
    setCopiedLang(which);
    setTimeout(() => setCopiedLang(null), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="border-b border-violet-100 pb-5">
        <p className="text-xs font-semibold text-violet-700">
          {t.cardHelpTitle} · {t.defaultLanguageBadge}: {regionalLanguage}
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold text-indigo-950">
          {t.grievanceTitle}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {t.cardHelpDesc}
        </p>
      </div>

      {/* Pending Detection Notice */}
      {pendingApps.length > 0 && (
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div>
              <p className="text-sm font-semibold text-amber-950">
                {pendingApps.length} pending application detected
              </p>
              <p className="text-xs text-amber-800">
                {pendingApps[0].title} ({pendingApps[0].applicationNumber}) — submitted{' '}
                {pendingApps[0].submissionDate}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSelectedAppId(pendingApps[0].id)}
            className="min-h-[38px] rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Select Pending Application
          </button>
        </div>
      )}

      {/* Configuration & Generator */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5 space-y-4 rounded-2xl border border-violet-100 bg-white p-4 sm:p-6 shadow-xs">
          {applications.length > 0 ? (
            <div>
              <label
                htmlFor="grv-app-select"
                className="block text-xs font-semibold text-slate-700"
              >
                Tracked Application Record
              </label>
              <select
                id="grv-app-select"
                value={selectedAppId}
                onChange={(e) => setSelectedAppId(e.target.value)}
                className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
              >
                {applications.map((app) => (
                  <option key={app.id} value={app.id}>
                    {app.applicationNumber} — {app.title} ({app.status})
                  </option>
                ))}
                <option value="">— Or enter details manually below —</option>
              </select>
            </div>
          ) : null}

          {(!selectedApp || applications.length === 0) && (
            <div className="space-y-3 rounded-xl border border-violet-100 bg-violet-50/40 p-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Scheme / Application Name *
                </label>
                <input
                  type="text"
                  value={manualSchemeName}
                  onChange={(e) => setManualSchemeName(e.target.value)}
                  placeholder="e.g. Post-Matric Scholarship 2026"
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-indigo-950"
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Application Number
                  </label>
                  <input
                    type="text"
                    value={manualAppNumber}
                    onChange={(e) => setManualAppNumber(e.target.value)}
                    placeholder="e.g. NSP-2026-12345"
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-indigo-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Department / Portal
                  </label>
                  <input
                    type="text"
                    value={manualPortalName}
                    onChange={(e) => setManualPortalName(e.target.value)}
                    placeholder="e.g. State Welfare Portal"
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-indigo-950"
                  />
                </div>
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="grv-issue-type"
              className="block text-xs font-semibold text-slate-700"
            >
              Document Type / Issue
            </label>
            <select
              id="grv-issue-type"
              value={issueType}
              onChange={(e) => setIssueType(e.target.value as GrievanceIssueType)}
              className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
            >
              {ISSUE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="grv-lang"
                className="block text-xs font-semibold text-slate-700"
              >
                {t.defaultLanguageBadge}
              </label>
              <span className="text-[11px] font-medium text-violet-700">
                Synced across app &amp; voice
              </span>
            </div>
            <select
              id="grv-lang"
              value={regionalLanguage}
              onChange={(e) =>
                onChangeLanguage(e.target.value as SupportedLanguage)
              }
              className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
            >
              {LANGUAGE_OPTIONS.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.nativeLabel} ({lang.englishLabel})
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="grv-context"
                className="block text-xs font-semibold text-slate-700"
              >
                Additional Context (Optional)
              </label>
              <button
                type="button"
                disabled={dictatingBusy}
                onClick={handleToggleDictateContext}
                className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer ${
                  dictating
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-violet-600 hover:bg-violet-700'
                }`}
              >
                {dictatingBusy ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : dictating ? (
                  <MicOff className="h-3 w-3" />
                ) : (
                  <Mic className="h-3 w-3" />
                )}
                <span>
                  {dictatingBusy
                    ? 'Translating...'
                    : dictating
                      ? 'Stop Speaking'
                      : `Speak Issue (${regionalLanguage})`}
                </span>
              </button>
            </div>
            {dictating && (
              <p className="mt-1.5 rounded-lg bg-violet-50 px-2.5 py-1.5 text-[11px] text-indigo-950">
                ● {liveDictate || `Speaking in ${regionalLanguage}...`}
              </p>
            )}
            <textarea
              id="grv-context"
              rows={3}
              value={additionalContext}
              onChange={(e) => setAdditionalContext(e.target.value)}
              placeholder="e.g. Submitted income certificate at district office 45 days ago..."
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-indigo-950"
            />
          </div>

          {error && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              <span>{error}</span>
              <button
                type="button"
                onClick={handleGenerateDraft}
                className="font-bold underline cursor-pointer shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={handleGenerateDraft}
            className="min-h-[44px] w-full inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-60 cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Drafting Formal Letters...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                <span>{t.grievanceGenerateBtn}</span>
              </>
            )}
          </button>

          {/* Official Grievance Portals */}
          <div className="border-t border-slate-200 pt-4 space-y-2.5">
            <p className="text-xs font-semibold text-slate-700">
              Official Citizen Grievance Portals
            </p>
            {OFFICIAL_PORTALS.map((portal) => (
              <a
                key={portal.url}
                href={portal.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 hover:border-violet-300 transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-indigo-950">{portal.name}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">{portal.scope}</p>
                </div>
                <ExternalLink className="h-3.5 w-3.5 shrink-0 text-violet-600" />
              </a>
            ))}
          </div>
        </div>

        {/* Draft Output Panel */}
        <div className="lg:col-span-7 space-y-4">
          {grievances.length > 1 && (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-violet-100 bg-white px-4 py-3">
              <span className="text-xs font-semibold text-slate-600">Saved Drafts:</span>
              {grievances.slice(0, 5).map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setActiveDraft(g)}
                  className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                    activeDraft?.id === g.id
                      ? 'bg-violet-600 text-white'
                      : 'bg-violet-50 text-violet-800 hover:bg-violet-100'
                  }`}
                >
                  {g.applicationNumber}
                </button>
              ))}
            </div>
          )}

          {!activeDraft && !loading && (
            <div className="flex h-full min-h-[340px] flex-col items-center justify-center rounded-2xl border border-violet-100 bg-white p-8 text-center">
              <Scale className="h-8 w-8 text-violet-400" />
              <h2 className="mt-3 font-display text-base font-bold text-indigo-950">
                Formal Bilingual Drafts Ready on Demand
              </h2>
              <p className="mt-1 max-w-sm text-sm text-slate-600">
                Select an application (or enter scheme details) and click &ldquo;Generate
                Grievance / RTI Draft&rdquo; to prepare a structured complaint or RTI Act
                2005 letter.
              </p>
            </div>
          )}

          {loading && (
            <div className="flex min-h-[340px] flex-col items-center justify-center rounded-2xl border border-violet-100 bg-white p-8 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-violet-600" />
              <p className="mt-3 text-sm font-medium text-slate-700">
                Preparing formal English and {regionalLanguage} drafts...
              </p>
            </div>
          )}

          {activeDraft && !loading && (
            <div className="rounded-2xl border border-violet-100 bg-white p-4 sm:p-6 space-y-5 shadow-xs">
              <div className="flex flex-col justify-between gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <p className="text-xs text-slate-500">
                    {activeDraft.applicationNumber} · {activeDraft.issueType}
                  </p>
                  <h2 className="font-display text-lg font-bold text-indigo-950 break-words">
                    {activeDraft.schemeName}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => downloadGrievancePdf(activeDraft)}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-indigo-950 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-900 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Official PDF
                </button>
              </div>

              {/* English Letter */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-700">
                    Official English Draft (Editable)
                  </h3>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        handleSpeakDraft('grv-en', activeDraft.englishLetter, 'English')
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-sky-800 hover:underline cursor-pointer"
                    >
                      {speakingKey === 'grv-en' ? (
                        <Square className="h-3 w-3 fill-current" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                      <span>{speakingKey === 'grv-en' ? t.stopVoiceBtn : t.listenBtn}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy(activeDraft.englishLetter, 'en')}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700 hover:underline cursor-pointer"
                    >
                      {copiedLang === 'en' ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy English Text
                        </>
                      )}
                    </button>
                  </div>
                </div>
                <textarea
                  rows={10}
                  value={activeDraft.englishLetter}
                  onChange={(e) =>
                    setActiveDraft({ ...activeDraft, englishLetter: e.target.value })
                  }
                  className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-indigo-950 focus:border-violet-500 focus:bg-white focus:outline-none"
                />
              </div>

              {/* Regional Language Letter */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-700">
                    {activeDraft.regionalLanguage} Reference Draft
                  </h3>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        handleSpeakDraft(
                          'grv-reg',
                          activeDraft.regionalLetter,
                          activeDraft.regionalLanguage,
                        )
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-sky-800 hover:underline cursor-pointer"
                    >
                      {speakingKey === 'grv-reg' ? (
                        <Square className="h-3 w-3 fill-current" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                      <span>{speakingKey === 'grv-reg' ? t.stopVoiceBtn : t.listenBtn}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy(activeDraft.regionalLetter, 'reg')}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700 hover:underline cursor-pointer"
                    >
                      {copiedLang === 'reg' ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy {activeDraft.regionalLanguage} Text
                        </>
                      )}
                    </button>
                  </div>
                </div>
                <textarea
                  rows={6}
                  value={activeDraft.regionalLetter}
                  onChange={(e) =>
                    setActiveDraft({ ...activeDraft, regionalLetter: e.target.value })
                  }
                  className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-indigo-950 focus:border-violet-500 focus:bg-white focus:outline-none"
                />
              </div>

              {/* Procedural Next Steps */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-semibold text-indigo-950">
                  Recommended Filing Procedure ({activeDraft.officialPortalName})
                </p>
                <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs text-slate-700">
                  {activeDraft.proceduralSteps.map((step, idx) => (
                    <li key={idx}>{step}</li>
                  ))}
                </ol>
                <a
                  href={activeDraft.officialPortalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-violet-700 hover:underline"
                >
                  Open {activeDraft.officialPortalName}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
