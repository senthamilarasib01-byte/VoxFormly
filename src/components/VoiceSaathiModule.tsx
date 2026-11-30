import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Send,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { getUiStrings, LANGUAGE_OPTIONS } from '../lib/i18n';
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
} from '../types/voxformly';
import { useVoiceInput } from './VoiceInputProvider';

interface VoiceSaathiModuleProps {
  profile: ApplicantProfile;
  onChangeLanguage: (lang: SupportedLanguage) => void;
  onSaveExtractedFields: (updates: Partial<ApplicantProfile>) => Promise<void>;
  onNavigate?: (section: WorkspaceSection) => void;
}

const SAMPLE_UTTERANCES: Array<{
  langLabel: string;
  language: SupportedLanguage;
  phrase: string;
}> = [
  {
    langLabel: 'Tamil / தமிழ்',
    language: 'Tamil',
    phrase: 'என் பெயர் கவின் அரசு, பிறந்த தேதி 14 மே 2003, மாவட்டம் மதுரை, ஆண்டு வருமானம் 1,20,000 ரூபாய்.',
  },
  {
    langLabel: 'Hindi / हिंदी',
    language: 'Hindi',
    phrase:
      'मेरे पिता जी का नाम अरसु सुंदरम है और परिवार की सालाना आय 1,20,000 रुपये है।',
  },
  {
    langLabel: 'Telugu / తెలుగు',
    language: 'Telugu',
    phrase:
      'నా పేరు కవిన్ అరసు, మా కుటుంబ వార్షిక ఆదాయం 1,20,000 రూపాయలు, జిల్లా మధురై.',
  },
  {
    langLabel: 'Malayalam / മലയാളം',
    language: 'Malayalam',
    phrase:
      'എന്റെ പേര് കവിൻ അരസു, കുടുംബ വാർഷിക വരുമാനം 1,20,000 രൂപയാണ്.',
  },
  {
    langLabel: 'Marathi / मराठी',
    language: 'Marathi',
    phrase:
      'माझ्या वडिलांचे नाव अरसू सुंदरम आहे आणि कुटुंबाचे वार्षिक उत्पन्न 1,20,000 रुपये आहे.',
  },
  {
    langLabel: 'Kannada / ಕನ್ನಡ',
    language: 'Kannada',
    phrase:
      'ನನ್ನ ತಂದೆಯ ಹೆಸರು ಅರಸು ಸುಂದರಂ ಮತ್ತು ವಾರ್ಷಿಕ ಆದಾಯ 1,20,000 ರೂಪಾಯಿ.',
  },
  {
    langLabel: 'Bengali / বাংলা',
    language: 'Bengali',
    phrase:
      'আমার বাবার নাম আরাসু সুন্দরম এবং বার্ষিক আয় ১,২০,০০০ টাকা।',
  },
  {
    langLabel: 'Gujarati / ગુજરાતી',
    language: 'Gujarati',
    phrase:
      'મારા પિતાનું નામ અરસુ સુંદરમ છે અને વાર્ષિક આવક ૧,૨૦,૦૦૦ રૂપિયા છે.',
  },
  {
    langLabel: 'Punjabi / ਪੰਜਾਬੀ',
    language: 'Punjabi',
    phrase:
      'ਮੇਰੇ ਪਿਤਾ ਜੀ ਦਾ ਨਾਮ ਅਰਸੁ ਸੁੰਦਰਮ ਹੈ ਅਤੇ ਸਾਲਾਨਾ ਆਮਦਨ 1,20,000 ਰੁਪਏ ਹੈ।',
  },
  {
    langLabel: 'Odia / ଓଡ଼ିଆ',
    language: 'Odia',
    phrase:
      'ମୋ ବାପାଙ୍କ ନାମ ଅରସୁ ସୁନ୍ଦରମ୍ ଏବଂ ବାର୍ଷିକ ଆୟ ୧,୨୦,୦୦୦ ଟଙ୍କା।',
  },
  {
    langLabel: 'Assamese / অসমীয়া',
    language: 'Assamese',
    phrase:
      'মোৰ দেউতাৰ নাম আৰাছু সুন্দৰম আৰু বাৰ্ষিক আয় ১,২০,০০০ টকা।',
  },
  {
    langLabel: 'Urdu / اردو',
    language: 'Urdu',
    phrase:
      'میرے والد کا نام ارسو سندرم ہے اور سالانہ آمدنی 1,20,000 روپے ہے۔',
  },
  {
    langLabel: 'English',
    language: 'English',
    phrase:
      'My father name is Arasu Sundaram and annual family income is one lakh twenty thousand.',
  },
];

export const VoiceSaathiModule: React.FC<VoiceSaathiModuleProps> = ({
  profile,
  onChangeLanguage,
  onSaveExtractedFields,
  onNavigate,
}) => {
  const language = profile.preferredLanguage;
  const t = getUiStrings(language);

  const [utteranceText, setUtteranceText] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [loading, setLoading] = useState(false);
  const [ttsLoading, setTtsLoading] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VoiceParseResult | null>(null);
  const [editedValues, setEditedValues] = useState<Record<number, string>>({});

  const [liveTranscript, setLiveTranscript] = useState('');
  const [waveformLevels, setWaveformLevels] = useState<number[]>([]);

  const {
    micPermission,
    requestMicPermission,
    refreshMicPermission,
    registerModuleVoiceHandler,
  } = useVoiceInput();

  useEffect(() => {
    registerModuleVoiceHandler('voicesaathi', (voiceRes) => {
      setResult(voiceRes);
      const initialEdits: Record<number, string> = {};
      (voiceRes.extractedFields || []).forEach((field, idx) => {
        initialEdits[idx] = field.formattedValue;
      });
      setEditedValues(initialEdits);
      return `Loaded ${voiceRes.extractedFields?.length || 0} fields into Voice Assistant.`;
    });
    return () => registerModuleVoiceHandler('voicesaathi', null);
  }, [registerModuleVoiceHandler]);

  useEffect(() => {
    return () => {
      voiceSessionRef.current?.abort();
      stopActiveVoicePlayback();
    };
  }, []);

  const voiceSessionRef = useRef<UnifiedVoiceSession | null>(null);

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

  const processUtterance = async (
    payload: {
      utteranceText?: string;
      audioBase64?: string;
      audioMimeType?: string;
      fallbackText?: string;
    },
    overrideLang?: SupportedLanguage,
  ) => {
    const activeLang = overrideLang || language;
    setLoading(true);
    setError(null);
    setSavedNotice(null);
    stopActiveVoicePlayback();
    setIsSpeaking(false);

    const reqBody = {
      utteranceText: payload.utteranceText,
      fallbackTranscript: payload.fallbackText?.trim() || undefined,
      audioBase64: payload.audioBase64,
      audioMimeType: payload.audioMimeType,
      preferredLanguage: activeLang,
    };

    try {
      let data: VoiceParseResult;
      try {
        data = await postSseStream<VoiceParseResult>(
          '/api/ai/voicesaathi/stream',
          reqBody,
          (evt) => {
            if (evt.transcript) {
              setLiveTranscript(evt.transcript);
              setUtteranceText(evt.transcript);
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
          body: JSON.stringify(reqBody),
        });
        let jsonData = (await response.json()) as VoiceParseResult & { error?: string };

        if (!response.ok && payload.fallbackText?.trim()) {
          response = await fetch('/api/ai/voicesaathi', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              utteranceText: payload.fallbackText.trim(),
              preferredLanguage: activeLang,
            }),
          });
          jsonData = (await response.json()) as VoiceParseResult & { error?: string };
        }
        if (!response.ok) {
          throw new Error(jsonData.error || 'Voice Assistant processing failed.');
        }
        data = jsonData;
      }

      setResult(data);
      const initialEdits: Record<number, string> = {};
      (data.extractedFields || []).forEach((field, idx) => {
        initialEdits[idx] = field.formattedValue;
      });
      setEditedValues(initialEdits);

      setLoading(false);
      const spokenText = data.readBackConfirmation || data.assistantReply;
      if (autoSpeak && spokenText) {
        void speakText(spokenText, activeLang, true, data.officialEnglishTranslation);
      }
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  };

  const handleToggleRecording = async () => {
    unlockVoicePlayback();
    setError(null);
    stopActiveVoicePlayback();
    setIsSpeaking(false);

    if (isRecording && voiceSessionRef.current) {
      voiceSessionRef.current.stop();
      setIsRecording(false);
      setWaveformLevels([]);
      return;
    }

    setLiveTranscript('');
    setWaveformLevels([]);

    try {
      const session = await startUnifiedVoiceRecorder({
        language,
        onLiveTranscript: (txt) => {
          setLiveTranscript(txt);
          setUtteranceText(txt);
        },
        onWaveformLevels: (levels) => setWaveformLevels(levels),
        onError: (msg) => {
          setIsRecording(false);
          setWaveformLevels([]);
          voiceSessionRef.current = null;
          void refreshMicPermission();
          setError(msg);
        },
        onComplete: async (capture) => {
          setIsRecording(false);
          setWaveformLevels([]);
          voiceSessionRef.current = null;
          await processUtterance({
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
    const textToSpeak = result?.readBackConfirmation || result?.assistantReply;
    if (!textToSpeak) return;
    await speakText(
      textToSpeak,
      language,
      false,
      result?.officialEnglishTranslation,
    );
  };

  const handleConfirmAndSave = async () => {
    if (!result) return;
    setSaving(true);
    setError(null);
    try {
      const updates: Partial<ApplicantProfile> = {};
      result.extractedFields.forEach((field, idx) => {
        if (field.profileKey) {
          (updates as Record<string, string>)[field.profileKey] =
            editedValues[idx] ?? field.formattedValue;
        }
      });
      if (Object.keys(updates).length === 0) {
        setSavedNotice('No profile fields were found in that message.');
        return;
      }
      await onSaveExtractedFields(updates);
      setSavedNotice(
        'Verified answers saved to your cloud profile and ready for One-Click Portal Autofill.',
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="border-b border-violet-100 pb-5">
        <p className="text-xs font-semibold text-violet-700">
          {t.defaultLanguageBadge}: {language}
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold text-indigo-950">
          {t.voiceModuleTitle}
        </h1>
        <p className="mt-1 text-sm text-slate-600">{t.voiceModuleSubtitle}</p>
      </div>

      {/* Main Voice Console */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-6 space-y-5 rounded-2xl border border-violet-100 bg-white p-4 sm:p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label
              htmlFor="vs-language"
              className="text-xs font-semibold text-slate-700"
            >
              {t.chooseLanguagePrompt}
            </label>
            <select
              id="vs-language"
              value={language}
              onChange={(e) => onChangeLanguage(e.target.value as SupportedLanguage)}
              className="min-h-[40px] rounded-xl border border-violet-200 bg-violet-50/70 px-3 py-1.5 text-xs font-semibold text-indigo-950 cursor-pointer"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.nativeLabel} ({opt.englishLabel})
                </option>
              ))}
            </select>
          </div>

          {micPermission !== 'granted' && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-950">
              <span>
                {micPermission === 'denied'
                  ? 'Microphone is blocked in browser settings. Click the lock icon next to the URL, set Microphone to Allow, then click Unblock & Retry.'
                  : 'Allow microphone access to speak in your language.'}
              </span>
              <button
                type="button"
                onClick={async () => {
                  const granted = await requestMicPermission();
                  if (granted) setError(null);
                }}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1 font-bold text-white hover:bg-violet-700 cursor-pointer shrink-0"
              >
                <Mic className="h-3.5 w-3.5" />
                <span>{micPermission === 'denied' ? 'Unblock & Retry Mic' : 'Allow Microphone'}</span>
              </button>
            </div>
          )}

          {/* Microphone Capture */}
          <div className="rounded-2xl border border-violet-100 bg-violet-50/50 p-5 text-center space-y-2">
            <button
              type="button"
              disabled={loading}
              onClick={handleToggleRecording}
              className={`mx-auto flex h-20 w-20 items-center justify-center rounded-full shadow-md transition-colors cursor-pointer ${
                isRecording
                  ? 'bg-rose-600 text-white hover:bg-rose-700'
                  : 'bg-violet-600 text-white hover:bg-violet-700'
              }`}
              aria-label={isRecording ? t.listeningTapToStop : t.tapToSpeak}
            >
              {loading ? (
                <Loader2 className="h-8 w-8 animate-spin" />
              ) : isRecording ? (
                <MicOff className="h-8 w-8" />
              ) : (
                <Mic className="h-8 w-8" />
              )}
            </button>
            <p className="pt-1 font-display text-sm font-bold text-indigo-950">
              {loading
                ? t.processingVoice
                : isRecording
                  ? t.listeningTapToStop
                  : t.tapToSpeak}
            </p>
            {isRecording && waveformLevels.length > 0 && (
              <div
                aria-hidden="true"
                className="mx-auto flex h-8 max-w-xs items-center justify-center gap-1 pt-1"
              >
                {waveformLevels.map((lvl, idx) => (
                  <span
                    key={idx}
                    className="w-1.5 rounded-full bg-violet-600 transition-all duration-75"
                    style={{ height: `${Math.round(6 + lvl * 24)}px` }}
                  />
                ))}
              </div>
            )}
            {isRecording && liveTranscript && (
              <p className="mx-auto max-w-sm rounded-xl bg-white px-3 py-1.5 text-xs text-slate-700 border border-violet-200">
                &ldquo;{liveTranscript}&rdquo;
              </p>
            )}
            <button
              type="button"
              onClick={() => {
                unlockVoicePlayback();
                setAutoSpeak((prev) => !prev);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-700 hover:underline cursor-pointer"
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

          {/* Text / Spoken Phrase Input */}
          <div>
            <label
              htmlFor="vs-phrase-input"
              className="block text-xs font-semibold text-slate-700"
            >
              {t.orTypeHere}
            </label>
            <textarea
              id="vs-phrase-input"
              rows={3}
              value={utteranceText}
              onChange={(e) => setUtteranceText(e.target.value)}
              placeholder={t.orTypeHere}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-indigo-950 focus:border-violet-500 focus:bg-white focus:outline-none"
            />
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                disabled={loading || !utteranceText.trim()}
                onClick={() => {
                  unlockVoicePlayback();
                  processUtterance({ utteranceText });
                }}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-indigo-950 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-900 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{t.processingVoice}</span>
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    <span>{t.sendTextBtn}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Optional Demo Sample Phrases */}
          <div className="border-t border-slate-200 pt-4">
            <p className="text-xs font-semibold text-slate-600">
              Optional Example Phrases to Try
            </p>
            <div className="mt-2 space-y-2">
              {SAMPLE_UTTERANCES.map((sample, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    onChangeLanguage(sample.language);
                    setUtteranceText(sample.phrase);
                  }}
                  className="block w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs hover:border-violet-300 hover:bg-violet-50/40 transition-colors cursor-pointer"
                >
                  <span className="font-semibold text-violet-700">
                    {sample.langLabel}:{' '}
                  </span>
                  <span className="text-slate-700">{sample.phrase}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Structured Output & Verification */}
        <div className="lg:col-span-6 space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          {!result && !loading && (
            <div className="flex h-full min-h-[300px] flex-col items-center justify-center rounded-2xl border border-violet-100 bg-white p-8 text-center">
              <Mic className="h-8 w-8 text-violet-400" />
              <h2 className="mt-3 font-display text-base font-bold text-indigo-950">
                Structured Official Output Appears Here
              </h2>
              <p className="mt-1 max-w-sm text-sm text-slate-600">
                {t.talkInstruction}
              </p>
            </div>
          )}

          {loading && (
            <div className="flex min-h-[300px] flex-col items-center justify-center rounded-2xl border border-violet-100 bg-white p-8 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-violet-600" />
              <p className="mt-3 text-sm font-medium text-slate-700">
                {t.processingVoice}
              </p>
            </div>
          )}

          {result && !loading && (
            <div className="space-y-4 rounded-2xl border border-violet-100 bg-white p-4 sm:p-6 shadow-xs">
              {result.assistantReply && (
                <div className="rounded-xl border border-violet-100 bg-violet-50/70 p-3.5 text-sm text-indigo-950">
                  <p className="text-xs font-semibold text-violet-700">
                    VoxFormly ({language})
                  </p>
                  <p className="mt-1 leading-relaxed">{result.assistantReply}</p>
                </div>
              )}

              <div className="border-b border-slate-200 pb-4">
                <p className="text-xs font-medium text-slate-500">
                  Detected Language: {result.detectedLanguage}
                </p>
                <p className="mt-1 text-sm text-slate-800 break-words">
                  <span className="font-semibold">Spoken: </span>
                  {result.rawTranscript}
                </p>
                <p className="mt-1 text-sm text-violet-800 break-words">
                  <span className="font-semibold">Official English: </span>
                  {result.officialEnglishTranslation}
                </p>
              </div>

              {result.extractedFields.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-700">
                    Formatted Form Fields (Editable before confirmation)
                  </h3>
                  <div className="mt-2 space-y-3">
                    {result.extractedFields.map((field, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-slate-200 bg-slate-50 p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-indigo-950">
                            {field.fieldLabel}
                          </span>
                          {field.profileKey && (
                            <span className="font-mono text-violet-700">
                              {field.profileKey}
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          value={editedValues[idx] ?? field.formattedValue}
                          onChange={(e) =>
                            setEditedValues((prev) => ({
                              ...prev,
                              [idx]: e.target.value,
                            }))
                          }
                          className="mt-1.5 min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-sm font-semibold text-indigo-950 tabular-nums"
                        />
                        <p className="mt-1 text-[11px] text-slate-500">
                          {field.confidenceNote}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {result.followUpQuestion && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <span className="font-semibold">Follow-up Question: </span>
                  {result.followUpQuestion}
                </div>
              )}

              <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div>
                    <p className="text-xs font-semibold text-sky-900">
                      Read-Back Verification ({language})
                    </p>
                    <p className="mt-1 text-sm text-indigo-950">
                      {result.readBackConfirmation}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={ttsLoading}
                    onClick={handlePlayOrStopReadBack}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-sky-300 bg-white px-3.5 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100 whitespace-nowrap shrink-0 cursor-pointer"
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
              </div>

              {savedNotice && (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{savedNotice}</span>
                </div>
              )}

              <div className="flex flex-col gap-2 sm:flex-row">
                {result.extractedFields.some((f) => f.profileKey) && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleConfirmAndSave}
                    className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {saving ? 'Saving...' : t.confirmSaveProfileBtn}
                  </button>
                )}

                {result.suggestedNavigation && onNavigate && (
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate(result.suggestedNavigation as WorkspaceSection)
                    }
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-4 py-2.5 text-sm font-semibold text-violet-800 hover:bg-violet-100 cursor-pointer"
                  >
                    <span>Go to Next Step</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
