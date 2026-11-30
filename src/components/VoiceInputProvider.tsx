import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  mapExtractedTokensToFormSchema,
  type ProgrammaticSchemaMappingResult,
} from '../lib/formSchemaMapper';
import { isSupportedLanguage } from '../lib/i18n';
import {
  checkMicrophonePermission,
  playVoiceReply,
  postSseStream,
  requestMicrophoneAccess,
  startUnifiedVoiceRecorder,
  stopActiveVoicePlayback,
  unlockVoicePlayback,
  type MicPermissionState,
  type UnifiedVoiceSession,
} from '../lib/voiceUtils';
import type {
  ApplicantProfile,
  FormFieldGuide,
  SupportedLanguage,
  VoiceFillResponse,
  VoiceParseResult,
  WorkspaceSection,
} from '../types/voxformly';

export type ModuleVoiceHandler = (
  result: VoiceParseResult,
) => Promise<string | void> | string | void;

export type VoiceInputMode = 'command' | 'one-shot';

export interface OneShotFormSchemaConfig {
  formId: string;
  formTitle: string;
  fields: FormFieldGuide[];
  autoSaveProfile?: boolean;
  onApplySchemaMapping: (
    mapping: ProgrammaticSchemaMappingResult,
    rawResponse: VoiceFillResponse,
    targetFieldId?: string,
  ) => Promise<void> | void;
}

export interface OneShotExecutionSummary {
  formId: string;
  formTitle: string;
  rawTranscript: string;
  officialEnglishTranslation: string;
  spokenConfirmation: string;
  extractedKeyValues: Array<{ label: string; value: string }>;
  mappedCount: number;
  uncertainCount: number;
  missingMandatoryCount: number;
  unmappedTokens: Array<{ label: string; value: string }>;
  unclear?: boolean;
  targetFieldId?: string;
}

export interface ActiveFormSchemaMeta {
  formId: string;
  formTitle: string;
  fillableCount: number;
  filledCount: number;
}

const VALID_SECTIONS: WorkspaceSection[] = [
  'overview',
  'smart-forms',
  'voicesaathi',
  'autofill',
  'wallet',
  'tracker',
  'grievance',
  'resources',
  'profile',
];

const VALID_PROFILE_KEYS = new Set<string>([
  'fullName',
  'fatherOrGuardianName',
  'dateOfBirth',
  'gender',
  'email',
  'phone',
  'state',
  'district',
  'address',
  'pincode',
  'aadhaarMasked',
  'annualFamilyIncome',
  'communityCategory',
  'highestQualification',
  'institutionName',
  'bankName',
  'bankIfsc',
]);

export interface GlobalVoiceFeedback extends VoiceParseResult {
  moduleFeedback?: string;
}

interface VoiceInputContextValue {
  preferredLanguage: SupportedLanguage;
  activeSection: WorkspaceSection;
  voiceMode: VoiceInputMode;
  setVoiceMode: (mode: VoiceInputMode) => void;
  activeFormSchemaMeta: ActiveFormSchemaMeta | null;
  micPermission: MicPermissionState;
  isListening: boolean;
  isProcessing: boolean;
  isSpeaking: boolean;
  isDrawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  liveTranscript: string;
  waveformLevels: number[];
  recordingSeconds: number;
  recordingTargetFieldId: string | 'all' | null;
  lastResult: GlobalVoiceFeedback | null;
  lastOneShotResult: OneShotExecutionSummary | null;
  voiceError: string | null;
  requestMicPermission: () => Promise<boolean>;
  refreshMicPermission: () => Promise<MicPermissionState>;
  toggleGlobalVoice: () => Promise<void>;
  toggleOneShotVoice: (targetFieldId?: string) => Promise<void>;
  submitVoiceText: (text: string) => Promise<void>;
  submitOneShotText: (text: string, targetFieldId?: string) => Promise<void>;
  navigateByVoice: (section: WorkspaceSection) => void;
  speak: (
    text: string,
    langOverride?: SupportedLanguage,
    fallbackText?: string,
  ) => Promise<void>;
  stopSpeaking: () => void;
  clearFeedback: () => void;
  registerModuleVoiceHandler: (
    section: WorkspaceSection,
    handler: ModuleVoiceHandler | null,
  ) => void;
  registerFormSchema: (config: OneShotFormSchemaConfig | null) => void;
}

const VoiceInputContext = createContext<VoiceInputContextValue | null>(null);

interface VoiceInputProviderProps {
  preferredLanguage: SupportedLanguage;
  activeSection: WorkspaceSection;
  onNavigate: (section: WorkspaceSection) => void;
  onChangeLanguage?: (lang: SupportedLanguage) => void;
  onTriggerFormAction?: (mode: 'new' | 'upload') => void;
  onSaveProfileFields: (updates: Partial<ApplicantProfile>) => Promise<void>;
  children: React.ReactNode;
}

export const VoiceInputProvider: React.FC<VoiceInputProviderProps> = ({
  preferredLanguage,
  activeSection,
  onNavigate,
  onChangeLanguage,
  onTriggerFormAction,
  onSaveProfileFields,
  children,
}) => {
  const [voiceMode, setVoiceModeState] = useState<VoiceInputMode>('command');
  const [activeFormSchemaMeta, setActiveFormSchemaMeta] =
    useState<ActiveFormSchemaMeta | null>(null);
  const [micPermission, setMicPermission] = useState<MicPermissionState>('unknown');
  const [isListening, setIsListening] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isDrawerOpen, setDrawerOpen] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [waveformLevels, setWaveformLevels] = useState<number[]>([]);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordingTargetFieldId, setRecordingTargetFieldId] = useState<
    string | 'all' | null
  >(null);
  const [lastResult, setLastResult] = useState<GlobalVoiceFeedback | null>(null);
  const [lastOneShotResult, setLastOneShotResult] =
    useState<OneShotExecutionSummary | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const sessionRef = useRef<UnifiedVoiceSession | null>(null);
  const handlersRef = useRef<Map<WorkspaceSection, ModuleVoiceHandler>>(new Map());
  const activeSchemaRef = useRef<OneShotFormSchemaConfig | null>(null);
  const userExplicitCommandRef = useRef(false);
  const voiceModeRef = useRef<VoiceInputMode>(voiceMode);
  const pendingNavigationDispatchRef = useRef<{
    targetSection: WorkspaceSection;
    result: VoiceParseResult;
  } | null>(null);
  const activeSectionRef = useRef<WorkspaceSection>(activeSection);
  const preferredLangRef = useRef<SupportedLanguage>(preferredLanguage);

  useEffect(() => {
    voiceModeRef.current = voiceMode;
  }, [voiceMode]);

  useEffect(() => {
    activeSectionRef.current = activeSection;
    const isFormHub = activeSection === 'smart-forms' || activeSection === 'autofill';
    if (!isFormHub) {
      userExplicitCommandRef.current = false;
      setVoiceModeState('command');
    } else if (activeSchemaRef.current && !userExplicitCommandRef.current) {
      setVoiceModeState('one-shot');
    }
  }, [activeSection]);

  useEffect(() => {
    preferredLangRef.current = preferredLanguage;
  }, [preferredLanguage]);

  const setVoiceMode = useCallback((mode: VoiceInputMode) => {
    userExplicitCommandRef.current = mode === 'command';
    setVoiceModeState(mode);
  }, []);

  // Recording elapsed seconds timer
  useEffect(() => {
    if (!isListening) {
      setRecordingSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isListening]);

  const refreshMicPermission = useCallback(async () => {
    const state = await checkMicrophonePermission();
    setMicPermission(state);
    return state;
  }, []);

  useEffect(() => {
    let cancelled = false;
    let statusObj: PermissionStatus | null = null;
    const handleChange = () => {
      if (!cancelled && statusObj) {
        setMicPermission(statusObj.state as MicPermissionState);
      }
    };

    void checkMicrophonePermission().then((state) => {
      if (!cancelled) setMicPermission(state);
    });

    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((status) => {
          if (cancelled) return;
          statusObj = status;
          setMicPermission(status.state as MicPermissionState);
          status.addEventListener('change', handleChange);
        })
        .catch(() => undefined);
    }

    return () => {
      cancelled = true;
      if (statusObj) {
        statusObj.removeEventListener('change', handleChange);
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      sessionRef.current?.abort();
      stopActiveVoicePlayback();
    };
  }, []);

  const requestMicPermission = useCallback(async () => {
    unlockVoicePlayback();
    setVoiceError(null);
    const res = await requestMicrophoneAccess();
    setMicPermission(res.state);
    if (!res.granted && res.error) {
      setVoiceError(res.error);
    }
    return res.granted;
  }, []);

  const stopSpeaking = useCallback(() => {
    stopActiveVoicePlayback();
    setIsSpeaking(false);
  }, []);

  const speak = useCallback(
    async (
      text: string,
      langOverride?: SupportedLanguage,
      fallbackText?: string,
    ) => {
      if (!text.trim()) return;
      unlockVoicePlayback();
      setIsSpeaking(true);
      try {
        const res = await playVoiceReply(
          text,
          langOverride || preferredLangRef.current,
          {
            englishFallbackText: fallbackText,
            onEnded: () => setIsSpeaking(false),
          },
        );
        if (!res.played) {
          setIsSpeaking(false);
        }
      } catch {
        setIsSpeaking(false);
      }
    },
    [],
  );

  const clearFeedback = useCallback(() => {
    setVoiceError(null);
    setLastResult(null);
    setLastOneShotResult(null);
    setLiveTranscript('');
  }, []);

  const navigateByVoice = useCallback(
    (section: WorkspaceSection) => {
      onNavigate(section);
    },
    [onNavigate],
  );

  const registerModuleVoiceHandler = useCallback(
    (section: WorkspaceSection, handler: ModuleVoiceHandler | null) => {
      if (handler) {
        handlersRef.current.set(section, handler);
        const pending = pendingNavigationDispatchRef.current;
        if (pending && pending.targetSection === section) {
          pendingNavigationDispatchRef.current = null;
          Promise.resolve(handler(pending.result))
            .then((feedback) => {
              if (feedback) {
                setLastResult((prev) =>
                  prev ? { ...prev, moduleFeedback: feedback } : prev,
                );
              }
            })
            .catch(() => undefined);
        }
      } else {
        handlersRef.current.delete(section);
      }
    },
    [],
  );

  const registerFormSchema = useCallback(
    (config: OneShotFormSchemaConfig | null) => {
      activeSchemaRef.current = config;
      if (!config) {
        setActiveFormSchemaMeta(null);
        return;
      }
      const fillable = config.fields.filter(
        (f) => !f.isOfficialUseOnly && f.fieldType !== 'official_only',
      );
      const filled = fillable.filter((f) => f.currentValue.trim().length > 0);
      setActiveFormSchemaMeta({
        formId: config.formId,
        formTitle: config.formTitle,
        fillableCount: fillable.length,
        filledCount: filled.length,
      });

      const inHub =
        activeSectionRef.current === 'smart-forms' ||
        activeSectionRef.current === 'autofill';
      if (inHub && !userExplicitCommandRef.current) {
        setVoiceModeState('one-shot');
      }
    },
    [],
  );

  const executeOneShotSchemaMapping = useCallback(
    async (
      bodyPayload: {
        utteranceText?: string;
        audioBase64?: string;
        audioMimeType?: string;
      },
      fallbackText?: string,
      targetFieldId?: string,
    ) => {
      const schema = activeSchemaRef.current;
      if (!schema) {
        setVoiceError('No form schema is currently loaded for One-Shot filling.');
        return;
      }

      setIsProcessing(true);
      setVoiceError(null);
      stopSpeaking();
      const lang = preferredLangRef.current;

      const requestPayload = {
        utteranceText: bodyPayload.utteranceText,
        fallbackTranscript: fallbackText?.trim() || undefined,
        audioBase64: bodyPayload.audioBase64,
        audioMimeType: bodyPayload.audioMimeType,
        preferredLanguage: lang,
        formTitle: schema.formTitle,
        targetFieldId,
        fields: schema.fields
          .filter((f) => !f.isOfficialUseOnly && f.fieldType !== 'official_only')
          .map((f) => ({
            id: f.id,
            fieldName: f.fieldName,
            sectionName: f.sectionName,
            fieldType: f.fieldType || 'text',
            options: Array.isArray(f.options) ? f.options : [],
            isOfficialUseOnly: Boolean(f.isOfficialUseOnly),
            plainExplanation: f.plainExplanation,
            exampleAnswer: f.exampleAnswer,
            currentValue: f.currentValue,
            mappedProfileKey: f.mappedProfileKey,
            isMandatory: f.isMandatory,
          })),
      };

      try {
        let data: VoiceFillResponse;
        try {
          data = await postSseStream<VoiceFillResponse>(
            '/api/ai/voice-fill-form/stream',
            requestPayload,
            (evt) => {
              if (evt.transcript) {
                setLiveTranscript(evt.transcript);
              } else if (evt.officialEnglishPreview) {
                setLiveTranscript(evt.officialEnglishPreview);
              }
            },
          );
        } catch {
          let resp = await fetch('/api/ai/voice-fill-form', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestPayload),
          });
          let jsonData = (await resp.json()) as VoiceFillResponse;

          if (!resp.ok && fallbackText?.trim()) {
            resp = await fetch('/api/ai/voice-fill-form', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                ...requestPayload,
                utteranceText: fallbackText.trim(),
                audioBase64: undefined,
                audioMimeType: undefined,
              }),
            });
            jsonData = (await resp.json()) as VoiceFillResponse;
          }

          if (!resp.ok) {
            throw new Error(
              jsonData.error || 'Could not map speech tokens to the form schema.',
            );
          }
          data = jsonData;
        }

        // Programmatically map AI-extracted tokens onto the registered form schema
        const mapping = mapExtractedTokensToFormSchema(schema.fields, data);

        await schema.onApplySchemaMapping(mapping, data, targetFieldId);

        if (
          schema.autoSaveProfile !== false &&
          Object.keys(mapping.profileUpdates).length > 0 &&
          !data.unclearAnswer
        ) {
          await onSaveProfileFields(mapping.profileUpdates).catch(() => undefined);
        }

        const summary: OneShotExecutionSummary = {
          formId: schema.formId,
          formTitle: schema.formTitle,
          rawTranscript: data.rawTranscript,
          officialEnglishTranslation: data.officialEnglishTranslation,
          spokenConfirmation: data.spokenConfirmation,
          extractedKeyValues: data.extractedKeyValues || [],
          mappedCount: mapping.appliedFieldIds.length,
          uncertainCount: mapping.uncertainIds.length,
          missingMandatoryCount: mapping.missingMandatoryIds.length,
          unmappedTokens: mapping.unmappedTokens,
          unclear: Boolean(data.unclearAnswer),
          targetFieldId,
        };

        setLastOneShotResult(summary);
        setLastResult({
          rawTranscript: data.rawTranscript,
          detectedLanguage: lang,
          officialEnglishTranslation: data.officialEnglishTranslation,
          assistantReply: data.spokenConfirmation,
          suggestedNavigation: '',
          extractedFields: mapping.appliedFieldIds.map((id) => {
            const f = schema.fields.find((item) => item.id === id);
            return {
              fieldLabel: f?.fieldName || id,
              formattedValue: mapping.updatesByFieldId.get(id) || '',
              profileKey: (f?.mappedProfileKey || '') as keyof ApplicantProfile | '',
              confidenceNote: mapping.uncertainIds.includes(id)
                ? 'Needs review'
                : 'Mapped to schema',
              uncertain: mapping.uncertainIds.includes(id),
            };
          }),
          followUpQuestion: '',
          readBackConfirmation: data.spokenConfirmation,
          moduleFeedback: data.unclearAnswer
            ? data.spokenConfirmation || 'Please tap the microphone and speak clearly.'
            : `Mapped ${mapping.appliedFieldIds.length} extracted token${mapping.appliedFieldIds.length === 1 ? '' : 's'} to "${schema.formTitle}" schema.`,
        });

        setIsProcessing(false);

        if (data.spokenConfirmation) {
          void speak(data.spokenConfirmation, lang, data.officialEnglishTranslation);
        }
      } catch (err) {
        setVoiceError(
          err instanceof Error ? err.message : 'One-Shot schema mapping failed.',
        );
        setIsProcessing(false);
      }
    },
    [onSaveProfileFields, speak, stopSpeaking],
  );

  const handleVoiceSaathiPayload = useCallback(
    async (bodyPayload: Record<string, unknown>, fallbackText?: string) => {
      setIsProcessing(true);
      setVoiceError(null);
      setDrawerOpen(true);
      stopSpeaking();

      const lang = preferredLangRef.current;

      try {
        let data: VoiceParseResult;
        try {
          data = await postSseStream<VoiceParseResult>(
            '/api/ai/voicesaathi/stream',
            {
              ...bodyPayload,
              fallbackTranscript: fallbackText?.trim() || undefined,
              preferredLanguage: lang,
            },
            (evt) => {
              if (evt.transcript) {
                setLiveTranscript(evt.transcript);
              } else if (evt.assistantReplyPreview || evt.officialEnglishPreview) {
                setLiveTranscript(
                  evt.assistantReplyPreview || evt.officialEnglishPreview || '',
                );
              }
            },
          );
        } catch {
          let resp = await fetch('/api/ai/voicesaathi', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...bodyPayload,
              fallbackTranscript: fallbackText?.trim() || undefined,
              preferredLanguage: lang,
            }),
          });
          let jsonData = (await resp.json()) as VoiceParseResult & { error?: string };

          if (!resp.ok && fallbackText?.trim()) {
            resp = await fetch('/api/ai/voicesaathi', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                utteranceText: fallbackText.trim(),
                preferredLanguage: lang,
              }),
            });
            jsonData = (await resp.json()) as VoiceParseResult & { error?: string };
          }

          if (!resp.ok) {
            throw new Error(jsonData.error || 'Could not process voice command.');
          }
          data = jsonData;
        }

        // 1. Switch language globally if user asked by voice
        let activeReplyLang: SupportedLanguage = lang;
        if (
          data.requestedLanguage &&
          isSupportedLanguage(data.requestedLanguage) &&
          data.requestedLanguage !== lang
        ) {
          activeReplyLang = data.requestedLanguage;
          onChangeLanguage?.(data.requestedLanguage);
        }

        // 2. Sync any extracted profile fields automatically to Firestore
        if (Array.isArray(data.extractedFields) && data.extractedFields.length > 0) {
          const updates: Record<string, string> = {};
          for (const ef of data.extractedFields) {
            if (ef.profileKey && VALID_PROFILE_KEYS.has(ef.profileKey) && ef.formattedValue) {
              updates[ef.profileKey] = ef.formattedValue;
            }
          }
          if (Object.keys(updates).length > 0) {
            await onSaveProfileFields(updates as Partial<ApplicantProfile>).catch(
              () => undefined,
            );
          }
        }

        // 3. Handle explicit form entry triggers ("upload_form" / "new_form")
        let targetSection = data.suggestedNavigation as WorkspaceSection | '';
        if (data.actionCommand === 'upload_form') {
          targetSection = 'smart-forms';
          onTriggerFormAction?.('upload');
        } else if (data.actionCommand === 'new_form') {
          targetSection = 'smart-forms';
          onTriggerFormAction?.('new');
        }

        // 4. Dispatch navigation if requested, and route to module-specific handler
        let moduleFeedback: string | undefined;
        const isValidNav =
          Boolean(targetSection) && VALID_SECTIONS.includes(targetSection as WorkspaceSection);

        if (isValidNav && targetSection !== activeSectionRef.current) {
          const target = targetSection as WorkspaceSection;
          const existingHandler = handlersRef.current.get(target);
          onNavigate(target);
          if (existingHandler) {
            const res = await existingHandler(data);
            if (typeof res === 'string' && res.trim()) moduleFeedback = res;
          } else {
            pendingNavigationDispatchRef.current = {
              targetSection: target,
              result: data,
            };
          }
        } else {
          const activeHandler = handlersRef.current.get(activeSectionRef.current);
          if (activeHandler) {
            const res = await activeHandler(data);
            if (typeof res === 'string' && res.trim()) moduleFeedback = res;
          }
        }

        setLastResult({ ...data, moduleFeedback });
        setIsProcessing(false);

        // 5. Speak confirmation in the active language without blocking text visibility
        const replyToSpeak =
          data.readBackConfirmation ||
          data.assistantReply ||
          moduleFeedback ||
          '';
        if (replyToSpeak) {
          void speak(replyToSpeak, activeReplyLang, data.officialEnglishTranslation);
        }
      } catch (err) {
        setVoiceError(
          err instanceof Error ? err.message : 'Unable to process voice input.',
        );
        setIsProcessing(false);
      }
    },
    [
      onChangeLanguage,
      onNavigate,
      onSaveProfileFields,
      onTriggerFormAction,
      speak,
      stopSpeaking,
    ],
  );

  const startUnifiedRecording = useCallback(
    async (options: {
      mode: VoiceInputMode;
      targetFieldId?: string;
      openDrawer?: boolean;
    }) => {
      unlockVoicePlayback();
      setVoiceError(null);
      stopSpeaking();

      if (isListening && sessionRef.current) {
        sessionRef.current.stop();
        setIsListening(false);
        setRecordingTargetFieldId(null);
        setWaveformLevels([]);
        return;
      }

      setLiveTranscript('');
      setWaveformLevels([]);
      if (options.openDrawer) {
        setDrawerOpen(true);
      }

      try {
        const session = await startUnifiedVoiceRecorder({
          language: preferredLangRef.current,
          onLiveTranscript: (txt) => setLiveTranscript(txt),
          onWaveformLevels: (levels) => setWaveformLevels(levels),
          onError: (msg) => {
            setIsListening(false);
            setRecordingTargetFieldId(null);
            setWaveformLevels([]);
            sessionRef.current = null;
            setVoiceError(msg);
            if (
              msg.toLowerCase().includes('blocked') ||
              msg.toLowerCase().includes('permission')
            ) {
              setMicPermission('denied');
            }
          },
          onComplete: async (capture) => {
            setIsListening(false);
            setRecordingTargetFieldId(null);
            setWaveformLevels([]);
            sessionRef.current = null;

            if (options.mode === 'one-shot' && activeSchemaRef.current) {
              await executeOneShotSchemaMapping(
                {
                  utteranceText: capture.utteranceText,
                  audioBase64: capture.audioBase64,
                  audioMimeType: capture.audioMimeType,
                },
                capture.fallbackText,
                options.targetFieldId,
              );
            } else {
              await handleVoiceSaathiPayload(
                {
                  utteranceText: capture.utteranceText,
                  audioBase64: capture.audioBase64,
                  audioMimeType: capture.audioMimeType,
                },
                capture.fallbackText,
              );
            }
          },
        });
        setMicPermission('granted');
        sessionRef.current = session;
        setRecordingTargetFieldId(options.targetFieldId || 'all');
        setIsListening(true);
      } catch (err) {
        setIsListening(false);
        setRecordingTargetFieldId(null);
        setWaveformLevels([]);
        sessionRef.current = null;
        const errMsg =
          err instanceof Error ? err.message : 'Microphone could not be started.';
        if (
          errMsg.toLowerCase().includes('blocked') ||
          errMsg.toLowerCase().includes('permission')
        ) {
          setMicPermission('denied');
        }
        setVoiceError(errMsg);
      }
    },
    [
      executeOneShotSchemaMapping,
      handleVoiceSaathiPayload,
      isListening,
      stopSpeaking,
    ],
  );

  const toggleGlobalVoice = useCallback(async () => {
    const shouldUseOneShot =
      voiceModeRef.current === 'one-shot' && Boolean(activeSchemaRef.current);
    await startUnifiedRecording({
      mode: shouldUseOneShot ? 'one-shot' : 'command',
      openDrawer: true,
    });
  }, [startUnifiedRecording]);

  const toggleOneShotVoice = useCallback(
    async (targetFieldId?: string) => {
      if (activeSchemaRef.current) {
        userExplicitCommandRef.current = false;
        setVoiceModeState('one-shot');
      }
      await startUnifiedRecording({
        mode: activeSchemaRef.current ? 'one-shot' : 'command',
        targetFieldId,
        openDrawer: false,
      });
    },
    [startUnifiedRecording],
  );

  const submitVoiceText = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      unlockVoicePlayback();
      if (voiceModeRef.current === 'one-shot' && activeSchemaRef.current) {
        await executeOneShotSchemaMapping({ utteranceText: trimmed }, trimmed);
      } else {
        await handleVoiceSaathiPayload({ utteranceText: trimmed }, trimmed);
      }
    },
    [executeOneShotSchemaMapping, handleVoiceSaathiPayload],
  );

  const submitOneShotText = useCallback(
    async (text: string, targetFieldId?: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      unlockVoicePlayback();
      if (activeSchemaRef.current) {
        await executeOneShotSchemaMapping(
          { utteranceText: trimmed },
          trimmed,
          targetFieldId,
        );
      } else {
        await handleVoiceSaathiPayload({ utteranceText: trimmed }, trimmed);
      }
    },
    [executeOneShotSchemaMapping, handleVoiceSaathiPayload],
  );

  return (
    <VoiceInputContext.Provider
      value={{
        preferredLanguage,
        activeSection,
        voiceMode,
        setVoiceMode,
        activeFormSchemaMeta,
        micPermission,
        isListening,
        isProcessing,
        isSpeaking,
        isDrawerOpen,
        setDrawerOpen,
        liveTranscript,
        waveformLevels,
        recordingSeconds,
        recordingTargetFieldId,
        lastResult,
        lastOneShotResult,
        voiceError,
        requestMicPermission,
        refreshMicPermission,
        toggleGlobalVoice,
        toggleOneShotVoice,
        submitVoiceText,
        submitOneShotText,
        navigateByVoice,
        speak,
        stopSpeaking,
        clearFeedback,
        registerModuleVoiceHandler,
        registerFormSchema,
      }}
    >
      {children}
    </VoiceInputContext.Provider>
  );
};

export function useVoiceInput(): VoiceInputContextValue {
  const ctx = useContext(VoiceInputContext);
  if (!ctx) {
    throw new Error('useVoiceInput must be used inside a VoiceInputProvider');
  }
  return ctx;
}
