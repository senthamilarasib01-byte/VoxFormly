import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bell,
  BookOpen,
  Calculator,
  CheckCircle2,
  Clock,
  FileText,
  FileUp,
  FolderHeart,
  HelpCircle,
  Loader2,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Users,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import { useVoiceInput } from './VoiceInputProvider';
import {
  computeMissingDocsForForms,
  computeUpcomingDeadlineAlerts,
} from '../lib/alertsAndFamily';
import { getUiStrings, LANGUAGE_OPTIONS } from '../lib/i18n';
import type { ResourceHubTab } from './ResourceHubModule';
import {
  playVoiceReply,
  postSseStream,
  startUnifiedVoiceRecorder,
  stopActiveVoicePlayback,
  unlockVoicePlayback,
  type UnifiedVoiceSession,
} from '../lib/voiceUtils';
import type {
  ApplicantProfile,
  SupportedLanguage,
  VoiceParseResult,
  WorkspaceSection,
  WorkspaceState,
} from '../types/voxformly';

interface OverviewDashboardProps {
  workspace: WorkspaceState;
  onNavigate: (section: WorkspaceSection) => void;
  onStartNewForm?: () => void;
  onUploadForm?: () => void;
  onOpenResources?: (tab?: ResourceHubTab) => void;
  onChangeLanguage: (lang: SupportedLanguage) => void;
  onSaveExtractedFields: (updates: Partial<ApplicantProfile>) => Promise<void>;
}

const SAMPLE_PROMPTS: Record<SupportedLanguage, string> = {
  Tamil: 'என் தந்தை பெயர் அரசு சுந்தரம், எங்கள் குடும்ப ஆண்டு வருமானம் 1,20,000 ரூபாய்.',
  English:
    'My father name is Arasu Sundaram and annual family income is one lakh twenty thousand.',
  Hindi:
    'मेरे पिता जी का नाम अरसु सुंदरम है और परिवार की सालाना आय 1,20,000 रुपये है।',
  Telugu:
    'మా నాన్న పేరు అరసు సుందరం, మా కుటుంబ వార్షిక ఆదాయం 1,20,000 రూపాయలు.',
  Malayalam:
    'എന്റെ അച്ഛന്റെ പേര് അരസു സുന്ദരം, കുടുംബ വാർഷിക വരുമാനം 1,20,000 രൂപയാണ്.',
  Marathi:
    'माझ्या वडिलांचे नाव अरसू सुंदरम आहे आणि कुटुंबाचे वार्षिक उत्पन्न 1,20,000 रुपये आहे.',
  Kannada:
    'ನನ್ನ ತಂದೆಯ ಹೆಸರು ಅರಸು ಸುಂದರಂ ಮತ್ತು ಕುಟುಂಬದ ವಾರ್ಷಿಕ ಆದಾಯ 1,20,000 ರೂಪಾಯಿ.',
  Bengali:
    'আমার বাবার নাম আরাসু সুন্দরম এবং পরিবারের বার্ষিক আয় ১,২০,০০০ টাকা।',
  Gujarati:
    'મારા પિતાનું નામ અરસુ સુંદરમ છે અને પરિવારની વાર્ષిక આવક ૧,૨૦,૦૦૦ રૂપિયા છે.',
  Punjabi:
    'ਮੇਰੇ ਪਿਤਾ ਜੀ ਦਾ ਨਾਮ ਅਰਸੁ ਸੁੰਦਰਮ ਹੈ ਅਤੇ ਪਰਿਵਾਰ ਦੀ ਸਾਲਾਨਾ ਆਮਦਨ 1,20,000 ਰੁਪਏ ਹੈ।',
  Odia:
    'ମୋ ବାପାଙ୍କ ନାମ ଅରସୁ ସୁନ୍ଦରମ୍ ଏବଂ ପରିବାରର ବାର୍ଷିକ ଆୟ ୧,୨୦,୦୦୦ ଟଙ୍କା।',
  Assamese:
    'মোৰ দেউতাৰ নাম আৰাছু সুন্দৰম আৰু পৰিয়ালৰ বাৰ্ষিক আয় ১,২০,০০০ টকা।',
  Urdu:
    'میرے والد کا نام ارسو سندرم ہے اور خاندان کی سالانہ آمدنی 1,20,000 روپے ہے۔',
};

const NAV_LABELS: Record<WorkspaceSection, string> = {
  overview: 'Home',
  'smart-forms': 'Open Fill a Form',
  voicesaathi: 'Open Voice Assistant',
  autofill: 'Open Portal Autofill',
  wallet: 'Open My Documents',
  tracker: 'Open Track Application',
  grievance: 'Open Get Help / RTI',
  resources: 'Browse All Resources',
  profile: 'Open My Profile',
};

export const OverviewDashboard: React.FC<OverviewDashboardProps> = ({
  workspace,
  onNavigate,
  onStartNewForm,
  onUploadForm,
  onOpenResources,
  onChangeLanguage,
  onSaveExtractedFields,
}) => {
  const lang = workspace.profile.preferredLanguage;
  const t = getUiStrings(lang);

  const [isRecording, setIsRecording] = useState(false);
  const [typedInput, setTypedInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [ttsLoading, setTtsLoading] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [voiceResult, setVoiceResult] = useState<VoiceParseResult | null>(null);
  const [editedValues, setEditedValues] = useState<Record<number, string>>({});

  const [liveTranscript, setLiveTranscript] = useState('');

  const voiceSessionRef = useRef<UnifiedVoiceSession | null>(null);

  const {
    micPermission,
    requestMicPermission,
    refreshMicPermission,
    registerModuleVoiceHandler,
  } = useVoiceInput();

  useEffect(() => {
    registerModuleVoiceHandler('overview', async (result) => {
      if (result.extractedFields && result.extractedFields.length > 0) {
        const updates: Partial<ApplicantProfile> = {};
        for (const ef of result.extractedFields) {
          if (ef.profileKey && ef.formattedValue) {
            (updates as Record<string, string>)[ef.profileKey] = ef.formattedValue;
          }
        }
        const count = Object.keys(updates).length;
        if (count > 0) {
          await onSaveExtractedFields(updates);
          setSavedNotice(`Saved ${count} profile detail(s) by voice!`);
          return `Saved ${count} profile detail(s) to your cloud profile.`;
        }
      }
      setVoiceResult(result);
      return result.readBackConfirmation || result.assistantReply;
    });
    return () => registerModuleVoiceHandler('overview', null);
  }, [onSaveExtractedFields, registerModuleVoiceHandler]);

  useEffect(() => {
    return () => {
      voiceSessionRef.current?.abort();
      stopActiveVoicePlayback();
    };
  }, []);

  const speakText = async (
    text: string,
    targetLang: SupportedLanguage,
    isAutoPlay = false,
    englishFallbackText?: string,
  ) => {
    if (!text.trim()) return;
    setTtsLoading(true);
    setIsSpeaking(true);
    if (!isAutoPlay) setError(null);
    try {
      const res = await playVoiceReply(text, targetLang, {
        isAutoPlay,
        englishFallbackText,
        onEnded: () => setIsSpeaking(false),
      });
      if (!res.played) {
        setIsSpeaking(false);
      }
    } catch (err) {
      setIsSpeaking(false);
      if (!isAutoPlay) {
        setError((err as Error).message);
      }
    } finally {
      setTtsLoading(false);
    }
  };

  const processVoiceOrText = async (payload: {
    utteranceText?: string;
    audioBase64?: string;
    audioMimeType?: string;
    fallbackText?: string;
  }) => {
    setLoading(true);
    setError(null);
    setSavedNotice(null);
    stopActiveVoicePlayback();
    setIsSpeaking(false);

    const requestBody = {
      utteranceText: payload.utteranceText,
      fallbackTranscript: payload.fallbackText?.trim() || undefined,
      audioBase64: payload.audioBase64,
      audioMimeType: payload.audioMimeType,
      preferredLanguage: lang,
    };

    try {
      let data: VoiceParseResult;
      try {
        data = await postSseStream<VoiceParseResult>(
          '/api/ai/voicesaathi/stream',
          requestBody,
          (evt) => {
            if (evt.transcript) {
              setLiveTranscript(evt.transcript);
              setTypedInput(evt.transcript);
            } else if (evt.officialEnglishPreview || evt.assistantReplyPreview) {
              setLiveTranscript(
                evt.assistantReplyPreview || evt.officialEnglishPreview || '',
              );
            }
          },
        );
      } catch {
        let response = await fetch('/api/ai/voicesaathi', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestBody),
        });
        let jsonData = (await response.json()) as VoiceParseResult & { error?: string };

        if (!response.ok && payload.fallbackText?.trim()) {
          response = await fetch('/api/ai/voicesaathi', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              utteranceText: payload.fallbackText.trim(),
              preferredLanguage: lang,
            }),
          });
          jsonData = (await response.json()) as VoiceParseResult & { error?: string };
        }

        if (!response.ok) {
          throw new Error(jsonData.error || 'Could not understand your voice input.');
        }
        data = jsonData;
      }
      setVoiceResult(data);
      const edits: Record<number, string> = {};
      (data.extractedFields || []).forEach((field, idx) => {
        edits[idx] = field.formattedValue;
      });
      setEditedValues(edits);

      if (data.requestedLanguage && LANGUAGE_OPTIONS.some((o) => o.code === data.requestedLanguage)) {
        onChangeLanguage(data.requestedLanguage);
      }
      if (data.actionCommand === 'upload_form' && onUploadForm) {
        onUploadForm();
      } else if (data.actionCommand === 'new_form' && onStartNewForm) {
        onStartNewForm();
      } else if (data.suggestedNavigation && data.suggestedNavigation !== 'overview') {
        onNavigate(data.suggestedNavigation as WorkspaceSection);
      }

      setLoading(false);
      const spokenText = data.readBackConfirmation || data.assistantReply;
      if (autoSpeak && spokenText) {
        void speakText(spokenText, lang, true, data.officialEnglishTranslation);
      }
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  };

  const handleToggleSpeak = async () => {
    unlockVoicePlayback();
    setError(null);
    stopActiveVoicePlayback();
    setIsSpeaking(false);

    if (isRecording && voiceSessionRef.current) {
      voiceSessionRef.current.stop();
      setIsRecording(false);
      return;
    }

    setLiveTranscript('');

    try {
      const session = await startUnifiedVoiceRecorder({
        language: lang,
        onLiveTranscript: (txt) => {
          setLiveTranscript(txt);
          setTypedInput(txt);
        },
        onError: (msg) => {
          setIsRecording(false);
          voiceSessionRef.current = null;
          void refreshMicPermission();
          setError(msg);
        },
        onComplete: async (capture) => {
          setIsRecording(false);
          voiceSessionRef.current = null;
          await processVoiceOrText({
            utteranceText: capture.utteranceText,
            audioBase64: capture.audioBase64,
            audioMimeType: capture.audioMimeType,
            fallbackText: capture.fallbackText,
          });
        },
      });
      void refreshMicPermission();
      voiceSessionRef.current = session;
      setIsRecording(true);
    } catch (err) {
      setIsRecording(false);
      voiceSessionRef.current = null;
      void refreshMicPermission();
      setError(err instanceof Error ? err.message : 'Unable to start microphone.');
    }
  };

  const handlePlayOrStopReadBack = async () => {
    unlockVoicePlayback();
    if (isSpeaking) {
      stopActiveVoicePlayback();
      setIsSpeaking(false);
      return;
    }
    const textToSpeak =
      voiceResult?.readBackConfirmation || voiceResult?.assistantReply;
    if (!textToSpeak) return;
    await speakText(
      textToSpeak,
      lang,
      false,
      voiceResult?.officialEnglishTranslation,
    );
  };

  const handleSaveToProfile = async () => {
    if (!voiceResult) return;
    setSaving(true);
    setError(null);
    try {
      const updates: Partial<ApplicantProfile> = {};
      voiceResult.extractedFields.forEach((field, idx) => {
        if (field.profileKey) {
          (updates as Record<string, string>)[field.profileKey] =
            editedValues[idx] ?? field.formattedValue;
        }
      });
      if (Object.keys(updates).length === 0) {
        setSavedNotice('No profile fields were extracted from that message.');
        return;
      }
      await onSaveExtractedFields(updates);
      setSavedNotice('Saved to your cloud profile! Ready to fill or auto-fill forms.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const pendingReminderCount = workspace.reminders.filter((r) => !r.completed).length;
  const deadlineAlerts = computeUpcomingDeadlineAlerts(
    workspace.reminders,
    workspace.applications,
  );
  const missingDocSummary = computeMissingDocsForForms(
    workspace.analyzedForms,
    workspace.documents,
  );

  const SIX_DASHBOARD_CARDS: Array<{
    key: string;
    title: string;
    desc: string;
    liveMeta?: string;
    icon: React.ComponentType<{ className?: string }>;
    tintClass: string;
    iconClass: string;
    onClick: () => void;
  }> = [
    {
      key: 'start-new-form',
      title: 'Start New Form',
      desc: 'Speak all your details once in your language to auto-fill an entire form',
      liveMeta:
        workspace.analyzedForms.length > 0
          ? `${workspace.analyzedForms.length} ready`
          : undefined,
      icon: Sparkles,
      tintClass: 'bg-violet-50',
      iconClass: 'text-violet-700',
      onClick: () => (onStartNewForm ? onStartNewForm() : onNavigate('smart-forms')),
    },
    {
      key: 'upload-your-form',
      title: 'Upload Your Form',
      desc: 'Upload a real PDF or photo form to extract fields & fill by voice',
      liveMeta: 'PDF · PNG · JPG',
      icon: FileUp,
      tintClass: 'bg-indigo-50',
      iconClass: 'text-indigo-700',
      onClick: () => (onUploadForm ? onUploadForm() : onNavigate('smart-forms')),
    },
    {
      key: 'my-applications',
      title: 'My Applications',
      desc: t.cardTrackDesc,
      liveMeta:
        workspace.applications.length > 0 || pendingReminderCount > 0
          ? `${workspace.applications.length} tracked${pendingReminderCount > 0 ? ` · ${pendingReminderCount} reminder` : ''}`
          : undefined,
      icon: Clock,
      tintClass: 'bg-emerald-50',
      iconClass: 'text-emerald-700',
      onClick: () => onNavigate('tracker'),
    },
    {
      key: 'saved-documents',
      title: 'Saved Documents',
      desc: t.cardDocsDesc,
      liveMeta:
        workspace.documents.length > 0
          ? `${workspace.documents.length} stored`
          : undefined,
      icon: FolderHeart,
      tintClass: 'bg-sky-50',
      iconClass: 'text-sky-700',
      onClick: () => onNavigate('wallet'),
    },
    {
      key: 'document-tools',
      title: 'Document Tools',
      desc: 'Resize photo 200x230 <50KB, signature <10KB & PDF <300KB offline',
      liveMeta: 'Runs locally in browser',
      icon: Wrench,
      tintClass: 'bg-amber-50',
      iconClass: 'text-amber-700',
      onClick: () =>
        onOpenResources ? onOpenResources('prep-tools') : onNavigate('resources'),
    },
    {
      key: 'learn-explore',
      title: 'Learn & Explore',
      desc: 'Evergreen portal guides, cost calculator & offline checklists',
      liveMeta: `${workspace.analyzedForms.length} offline synced`,
      icon: BookOpen,
      tintClass: 'bg-rose-50',
      iconClass: 'text-rose-700',
      onClick: () =>
        onOpenResources ? onOpenResources('all') : onNavigate('resources'),
    },
  ];

  const firstName = workspace.profile.fullName.split(' ')[0] || '';

  return (
    <div className="space-y-8 sm:space-y-10">
      {/* Friendly Greeting */}
      <div className="text-center space-y-1.5 sm:space-y-2">
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-indigo-950 sm:text-4xl">
          {t.homeGreeting}
          {firstName ? `, ${firstName}` : ''} 👋
        </h1>
        <p className="text-sm text-slate-600 sm:text-lg">{t.homePrompt}</p>
      </div>

      {/* Live Deadline Alert & Missing Document Alert (computed from real Firestore records) */}
      {(deadlineAlerts.length > 0 ||
        (missingDocSummary && missingDocSummary.missingDocs.length > 0)) && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {deadlineAlerts.length > 0 && (
            <div className="flex items-start justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50/80 p-4 text-xs text-rose-950">
              <div className="flex items-start gap-2.5 min-w-0">
                <Bell className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
                <div className="min-w-0">
                  <p className="font-bold">
                    Deadline Alert ({deadlineAlerts.length} due soon)
                  </p>
                  <p className="mt-0.5 text-rose-900 truncate">
                    {deadlineAlerts[0].title} ·{' '}
                    {deadlineAlerts[0].daysLeft < 0
                      ? 'Overdue'
                      : deadlineAlerts[0].daysLeft === 0
                        ? 'Due today'
                        : `${deadlineAlerts[0].daysLeft}d left (${deadlineAlerts[0].dueDate})`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('tracker')}
                className="shrink-0 font-semibold text-rose-800 underline cursor-pointer"
              >
                Review
              </button>
            </div>
          )}

          {missingDocSummary && missingDocSummary.missingDocs.length > 0 && (
            <div className="flex items-start justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-xs text-amber-950">
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div className="min-w-0">
                  <p className="font-bold">
                    Missing Document Alert ({missingDocSummary.missingDocs.length} missing)
                  </p>
                  <p className="mt-0.5 text-amber-900 truncate">
                    For {missingDocSummary.formTitle}:{' '}
                    {missingDocSummary.missingDocs.join(', ')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  onOpenResources ? onOpenResources('upload-advisor') : onNavigate('wallet')
                }
                className="shrink-0 font-semibold text-amber-900 underline cursor-pointer"
              >
                Check
              </button>
            </div>
          )}
        </div>
      )}

      {/* MAIN HERO FEATURE: Talk to VoxFormly */}
      <section className="rounded-3xl border border-violet-100 bg-gradient-to-br from-white via-[#F5F3FF]/60 to-[#F0F9FF]/80 p-5 shadow-md shadow-violet-100/60 sm:p-10">
        <div className="mx-auto max-w-2xl text-center space-y-5 sm:space-y-6">
          <div>
            <h2 className="font-display text-xl font-bold text-indigo-950 sm:text-3xl">
              {t.talkTitle}
            </h2>
            <p className="mt-1.5 text-xs text-slate-600 sm:text-base">
              {t.talkInstruction}
            </p>
          </div>

          {/* Large Central Microphone Button */}
          <div className="flex flex-col items-center justify-center py-2">
            <div className="relative flex items-center justify-center">
              {isRecording && (
                <span
                  aria-hidden="true"
                  className="animate-listening-ring absolute h-28 w-28 rounded-full bg-violet-400/40"
                />
              )}
              <button
                type="button"
                disabled={loading}
                onClick={handleToggleSpeak}
                aria-label={isRecording ? t.listeningTapToStop : t.tapToSpeak}
                className={`relative z-10 flex h-24 w-24 items-center justify-center rounded-full shadow-lg transition-transform active:scale-95 cursor-pointer ${
                  isRecording
                    ? 'bg-rose-600 text-white shadow-rose-200 hover:bg-rose-700'
                    : 'bg-violet-600 text-white shadow-violet-200 hover:bg-violet-700'
                }`}
              >
                {loading ? (
                  <Loader2 className="h-10 w-10 animate-spin" />
                ) : isRecording ? (
                  <MicOff className="h-10 w-10" />
                ) : (
                  <Mic className="h-10 w-10" />
                )}
              </button>
            </div>
            <p className="mt-4 text-sm font-bold text-violet-800">
              {loading
                ? t.processingVoice
                : isRecording
                  ? t.listeningTapToStop
                  : t.tapToSpeak}
            </p>
            {micPermission !== 'granted' && !isRecording && (
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-2 text-xs text-amber-950">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  {micPermission === 'denied'
                    ? 'Microphone blocked — click the lock icon in Chrome & Allow Mic'
                    : 'Tap Allow Microphone for instant voice access'}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await requestMicPermission();
                    if (ok) void handleToggleSpeak();
                  }}
                  className="rounded-lg bg-violet-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-violet-700 cursor-pointer"
                >
                  Allow Microphone
                </button>
              </div>
            )}
            {isRecording && liveTranscript && (
              <p className="mt-2 max-w-md rounded-xl bg-white/90 px-3 py-1.5 text-xs text-slate-700 border border-violet-200">
                &ldquo;{liveTranscript}&rdquo;
              </p>
            )}
          </div>

          {/* Quick Default Language Switcher Row + Auto-Speak Toggle */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
              {LANGUAGE_OPTIONS.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => onChangeLanguage(opt.code)}
                  className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    lang === opt.code
                      ? 'bg-violet-600 text-white shadow-xs'
                      : 'bg-white text-slate-600 border border-slate-200 hover:border-violet-300'
                  }`}
                >
                  {opt.nativeLabel}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-slate-600">
              <span>
                {t.defaultLanguageBadge}:{' '}
                <strong className="text-violet-700">{lang}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => {
                  unlockVoicePlayback();
                  setAutoSpeak((prev) => !prev);
                }}
                className="inline-flex items-center gap-1.5 font-semibold text-violet-700 hover:underline cursor-pointer"
              >
                {autoSpeak ? (
                  <Volume2 className="h-3.5 w-3.5" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5 text-slate-400" />
                )}
                <span>
                  {t.autoSpeakLabel}: {autoSpeak ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>
          </div>

          {/* Easy Text Fallback + Try Sample Phrase */}
          <div className="pt-1 space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={typedInput}
                onChange={(e) => setTypedInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && typedInput.trim()) {
                    unlockVoicePlayback();
                    processVoiceOrText({ utteranceText: typedInput });
                  }
                }}
                placeholder={t.orTypeHere}
                className="min-h-[44px] w-full flex-1 rounded-2xl border border-violet-200 bg-white px-4 py-3 text-sm text-indigo-950 placeholder:text-slate-400 focus:border-violet-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={loading || !typedInput.trim()}
                onClick={() => {
                  unlockVoicePlayback();
                  processVoiceOrText({ utteranceText: typedInput });
                }}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl bg-indigo-950 px-5 py-3 text-sm font-semibold text-white hover:bg-indigo-900 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Send className="h-4 w-4" />
                <span>{t.sendTextBtn}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-slate-500">
              <button
                type="button"
                onClick={() => {
                  unlockVoicePlayback();
                  const sample = SAMPLE_PROMPTS[lang] || SAMPLE_PROMPTS.English;
                  setTypedInput(sample);
                  processVoiceOrText({ utteranceText: sample });
                }}
                className="min-h-[36px] font-semibold text-violet-700 hover:underline cursor-pointer"
              >
                {t.tryExampleBtn} ({lang})
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigate('voicesaathi')}
                className="min-h-[36px] font-medium text-slate-600 hover:text-violet-700 hover:underline cursor-pointer"
              >
                {t.openFullVoiceBtn}
              </button>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-left text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          {/* Friendly Voice Result Preview */}
          {voiceResult && !loading && (
            <div className="rounded-2xl border border-violet-200 bg-white p-4 sm:p-5 text-left shadow-sm space-y-4">
              {voiceResult.assistantReply && (
                <div className="rounded-xl bg-violet-50/80 border border-violet-100 p-3.5 text-sm text-indigo-950">
                  <p className="text-xs font-semibold text-violet-700">
                    VoxFormly ({lang})
                  </p>
                  <p className="mt-1 leading-relaxed">{voiceResult.assistantReply}</p>
                </div>
              )}

              <div className="border-b border-slate-100 pb-3">
                <p className="text-xs font-medium text-slate-500">
                  {voiceResult.detectedLanguage} &rarr; Official English
                </p>
                <p className="mt-1 text-sm text-slate-700 break-words">
                  &ldquo;{voiceResult.rawTranscript}&rdquo;
                </p>
                <p className="mt-1 text-sm font-semibold text-violet-800 break-words">
                  {voiceResult.officialEnglishTranslation}
                </p>
              </div>

              {voiceResult.extractedFields.length > 0 && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {voiceResult.extractedFields.map((field, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3 min-w-0"
                    >
                      <p className="text-xs font-medium text-slate-500">
                        {field.fieldLabel}
                      </p>
                      <input
                        type="text"
                        value={editedValues[idx] ?? field.formattedValue}
                        onChange={(e) =>
                          setEditedValues((prev) => ({
                            ...prev,
                            [idx]: e.target.value,
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-sm font-semibold text-indigo-950 tabular-nums"
                      />
                    </div>
                  ))}
                </div>
              )}

              {voiceResult.followUpQuestion && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <span className="font-semibold">Follow-up: </span>
                  {voiceResult.followUpQuestion}
                </div>
              )}

              {/* Spoken Read-Back & Confirm */}
              <div className="flex flex-col justify-between gap-3 rounded-xl bg-sky-50/80 p-3.5 sm:flex-row sm:items-center">
                <p className="text-xs leading-relaxed text-slate-800">
                  {voiceResult.readBackConfirmation}
                </p>
                <button
                  type="button"
                  disabled={ttsLoading}
                  onClick={handlePlayOrStopReadBack}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-sky-800 border border-sky-200 hover:bg-sky-100 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {ttsLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : isSpeaking ? (
                    <Square className="h-3.5 w-3.5 fill-current" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" />
                  )}
                  <span>{isSpeaking ? t.stopVoiceBtn : t.listenBtn}</span>
                </button>
              </div>

              {savedNotice && (
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{savedNotice}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                {voiceResult.suggestedNavigation ? (
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate(voiceResult.suggestedNavigation as WorkspaceSection)
                    }
                    className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-semibold text-violet-700 hover:underline cursor-pointer"
                  >
                    <span>
                      {voiceResult.suggestedNavigation === 'smart-forms'
                        ? t.cardFillFormTitle
                        : voiceResult.suggestedNavigation === 'wallet'
                          ? t.cardDocsTitle
                          : voiceResult.suggestedNavigation === 'tracker'
                            ? t.cardTrackTitle
                            : voiceResult.suggestedNavigation === 'grievance'
                              ? t.cardHelpTitle
                              : voiceResult.suggestedNavigation === 'voicesaathi'
                                ? t.voiceModuleTitle
                                : voiceResult.suggestedNavigation === 'profile'
                                  ? t.profileLabel
                                  : NAV_LABELS[voiceResult.suggestedNavigation] || t.navHome}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onNavigate('smart-forms')}
                    className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-semibold text-violet-700 hover:underline cursor-pointer"
                  >
                    <span>Go to {t.cardFillFormTitle}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}

                {voiceResult.extractedFields.some((f) => f.profileKey) && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveToProfile}
                    className="min-h-[40px] rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-60 cursor-pointer"
                  >
                    {saving ? 'Saving...' : t.confirmSaveProfileBtn}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* BELOW VOICE SECTION: 6 Core VoxFormly Dashboard Actions */}
      <section className="space-y-4">
        <h2 className="text-center font-display text-base font-bold text-slate-700">
          {t.orChooseNeed}
        </h2>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 sm:gap-4">
          {SIX_DASHBOARD_CARDS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={item.onClick}
                className="group flex items-start gap-4 rounded-2xl border border-slate-200/90 bg-white p-5 text-left shadow-xs hover:border-violet-300 hover:shadow-md hover:shadow-violet-100/50 transition-all cursor-pointer min-w-0"
              >
                <div
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${item.tintClass}`}
                >
                  <Icon className={`h-6 w-6 ${item.iconClass}`} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-base font-bold text-indigo-950 group-hover:text-violet-700 transition-colors truncate">
                      {item.title}
                    </h3>
                    <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-violet-600 group-hover:translate-x-0.5 transition-all shrink-0" />
                  </div>
                  <p className="mt-1 text-xs sm:text-sm text-slate-600">{item.desc}</p>
                  {item.liveMeta && (
                    <p className="mt-2 text-[11px] font-semibold text-violet-700 tabular-nums">
                      {item.liveMeta}
                    </p>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Quick Access Strip: Grievance / RTI, Cost Calculator & Family Profiles */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 pt-1">
          <button
            type="button"
            onClick={() => onNavigate('grievance')}
            className="group flex items-start gap-3.5 rounded-2xl border border-slate-200 bg-white p-4 text-left hover:border-violet-300 transition-colors cursor-pointer"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <HelpCircle className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="font-display text-sm font-bold text-indigo-950 group-hover:text-violet-700">
                {t.cardHelpTitle}
              </p>
              <p className="mt-0.5 text-xs text-slate-600">{t.cardHelpDesc}</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              onOpenResources ? onOpenResources('calculator') : onNavigate('resources')
            }
            className="group flex items-start gap-3.5 rounded-2xl border border-slate-200 bg-white p-4 text-left hover:border-violet-300 transition-colors cursor-pointer"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Calculator className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="font-display text-sm font-bold text-indigo-950 group-hover:text-violet-700">
                Application Cost Calculator
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                Official fees, category exemptions &amp; voice fee breakdown
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('profile')}
            className="group flex items-start gap-3.5 rounded-2xl border border-slate-200 bg-white p-4 text-left hover:border-violet-300 transition-colors cursor-pointer"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <Users className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="font-display text-sm font-bold text-indigo-950 group-hover:text-violet-700">
                Family Profiles ({workspace.familyMembers.length + 1})
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                Separate profiles for family members with privacy &amp; masking controls
              </p>
            </div>
          </button>
        </div>
      </section>

      <p className="text-center text-xs text-slate-500 pb-2">{t.footerTagline}</p>
    </div>
  );
};
