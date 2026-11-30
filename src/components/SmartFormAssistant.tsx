import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  Edit3,
  FileCheck2,
  FileSearch,
  FileText,
  FileUp,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { readFileAsBase64 } from '../lib/fileUtils';
import {
  buildProfileSchemaWithValues,
  mapExtractedTokensToFormSchema,
  type ProgrammaticSchemaMappingResult,
} from '../lib/formSchemaMapper';
import { getUiStrings, LANGUAGE_OPTIONS } from '../lib/i18n';
import { syncAnalyzedFormToOffline } from '../lib/offlineChecklists';
import { downloadChecklistPdf, downloadCompletedFormPdf } from '../lib/pdfExport';
import { matchDocumentInWallet } from '../lib/portalGuidesAndFees';
import { SAMPLE_FORMS } from '../lib/sampleForms';
import {
  playVoiceReply,
  postSseStream,
  startUnifiedVoiceRecorder,
  stopActiveVoicePlayback,
  unlockVoicePlayback,
  type UnifiedVoiceSession,
} from '../lib/voiceUtils';
import { useVoiceInput } from './VoiceInputProvider';
import type {
  AnalyzedForm,
  ApplicantProfile,
  FormFieldGuide,
  ServiceCategory,
  SupportedLanguage,
  TrackedApplication,
  VoiceFillResponse,
  WalletDocument,
  WorkspaceSection,
} from '../types/voxformly';

interface SmartFormAssistantProps {
  profile: ApplicantProfile;
  documents: WalletDocument[];
  analyzedForms: AnalyzedForm[];
  initialCategory?: ServiceCategory;
  entryActionTrigger?: { mode: 'new' | 'upload'; nonce: number } | null;
  onChangeLanguage: (lang: SupportedLanguage) => void;
  onSaveAnalyzedForm: (
    form: Omit<AnalyzedForm, 'id' | 'ownerId' | 'createdAt'>,
  ) => Promise<void>;
  onUpdateProfileField: (key: keyof ApplicantProfile, value: string) => Promise<void>;
  onCreateTrackedRecord?: (
    app: Omit<TrackedApplication, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  ) => Promise<void>;
  onNavigate: (section: WorkspaceSection) => void;
}

type WorkflowViewTab = 'voice-fill' | 'preview-edit' | 'download';

const isOfficialField = (f: FormFieldGuide): boolean =>
  Boolean(f.isOfficialUseOnly) || f.fieldType === 'official_only';

const FORM_DRAFT_STORAGE_KEY = 'voxformly_active_form_draft_v1';

function readLocalFormDraft(): AnalyzedForm | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(FORM_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AnalyzedForm;
    return parsed && Array.isArray(parsed.fields) ? parsed : null;
  } catch {
    return null;
  }
}

function formatRecordingTimer(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const SmartFormAssistant: React.FC<SmartFormAssistantProps> = ({
  profile,
  documents,
  analyzedForms,
  initialCategory,
  entryActionTrigger,
  onChangeLanguage,
  onSaveAnalyzedForm,
  onUpdateProfileField,
  onCreateTrackedRecord,
  onNavigate,
}) => {
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [customFormText, setCustomFormText] = useState<string>('');
  const [uploadedFile, setUploadedFile] = useState<{
    name: string;
    base64: string;
    mimeType: string;
    previewUrl: string;
  } | null>(null);

  const targetLanguage = profile.preferredLanguage;
  const t = getUiStrings(targetLanguage);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [highDemandRetry, setHighDemandRetry] = useState<{
    message: string;
    secondsLeft: number;
    paused: boolean;
    attempt: number;
  } | null>(null);

  const [activeForm, setActiveForm] = useState<AnalyzedForm | null>(
    () => analyzedForms[0] ?? readLocalFormDraft(),
  );
  const [workflowTab, setWorkflowTab] = useState<WorkflowViewTab>('voice-fill');
  const [selectedSectionFilter, setSelectedSectionFilter] = useState<string>('ALL');
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [previewZoom, setPreviewZoom] = useState<number>(100);

  const [savingFieldId, setSavingFieldId] = useState<string | null>(null);
  const [savedFieldId, setSavedFieldId] = useState<string | null>(null);
  const [trackingCreatedMsg, setTrackingCreatedMsg] = useState<string | null>(null);
  const [savingTracker, setSavingTracker] = useState(false);
  const [pdfDownloading, setPdfDownloading] = useState(false);
  const [pdfDownloadedNotice, setPdfDownloadedNotice] = useState(false);
  const [showDownloadConfirmModal, setShowDownloadConfirmModal] = useState(false);
  const [confirmReviewChecked, setConfirmReviewChecked] = useState(false);

  // Top-level Voice Dictation for Form Input
  const [dictatingInput, setDictatingInput] = useState(false);
  const [dictatingBusy, setDictatingBusy] = useState(false);
  const [dictatePreview, setDictatePreview] = useState('');
  const dictateSessionRef = useRef<UnifiedVoiceSession | null>(null);

  // Single-Shot Continuous Voice Form Filling State
  const [voiceFilling, setVoiceFilling] = useState(false);
  const [recordingTargetFieldId, setRecordingTargetFieldId] = useState<string | 'all' | null>(
    null,
  );
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [waveformLevels, setWaveformLevels] = useState<number[]>([]);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [voiceTypedInput, setVoiceTypedInput] = useState('');
  const [autoSpeakConfirm, setAutoSpeakConfirm] = useState(true);
  const [autoSaveProfile, setAutoSaveProfile] = useState(true);
  const [extractedKeyValues, setExtractedKeyValues] = useState<
    Array<{ label: string; value: string }>
  >([]);
  const [uncertainFieldIds, setUncertainFieldIds] = useState<Record<string, boolean>>({});
  const [voiceBanner, setVoiceBanner] = useState<{
    transcript: string;
    english: string;
    confirmation: string;
    updatedCount: number;
    unclear?: boolean;
  } | null>(null);
  const [voiceFilledIds, setVoiceFilledIds] = useState<Record<string, boolean>>({});
  const [speakingFieldId, setSpeakingFieldId] = useState<string | null>(null);

  const formVoiceSessionRef = useRef<UnifiedVoiceSession | null>(null);
  const activeFormRef = useRef<AnalyzedForm | null>(activeForm);
  const uploadSectionRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const voiceConsoleRef = useRef<HTMLDivElement | null>(null);
  const previewSplitRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    activeFormRef.current = activeForm;
    if (activeForm) {
      syncAnalyzedFormToOffline(activeForm);
      try {
        window.localStorage.setItem(FORM_DRAFT_STORAGE_KEY, JSON.stringify(activeForm));
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [activeForm]);

  // Clean up object URLs on replacement/unmount
  useEffect(() => {
    const url = uploadedFile?.previewUrl;
    return () => {
      if (url && url.startsWith('blob:')) {
        URL.revokeObjectURL(url);
      }
    };
  }, [uploadedFile?.previewUrl]);

  // Recording elapsed seconds timer
  useEffect(() => {
    if (recordingTargetFieldId === null) {
      setRecordingSeconds(0);
      return;
    }
    const interval = window.setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [recordingTargetFieldId]);

  useEffect(() => {
    if (!entryActionTrigger) return;
    setError(null);
    setHighDemandRetry(null);
    setWorkflowTab('voice-fill');
    setSelectedSectionFilter('ALL');
    setExtractedKeyValues([]);
    setUncertainFieldIds({});
    setVoiceFilledIds({});
    setShowDownloadConfirmModal(false);
    setConfirmReviewChecked(false);
    if (entryActionTrigger.mode === 'new') {
      setActiveForm(null);
      setCustomFormText('');
      setUploadedFile(null);
      setSelectedTemplateId('');
      try {
        window.localStorage.removeItem(FORM_DRAFT_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
    } else if (entryActionTrigger.mode === 'upload') {
      uploadSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [entryActionTrigger]);

  useEffect(() => {
    return () => {
      dictateSessionRef.current?.abort();
      formVoiceSessionRef.current?.abort();
      stopActiveVoicePlayback();
    };
  }, []);

  const {
    micPermission,
    isListening: providerListening,
    isProcessing: providerProcessing,
    liveTranscript: providerLiveTranscript,
    waveformLevels: providerWaveformLevels,
    recordingSeconds: providerRecordingSeconds,
    recordingTargetFieldId: providerTargetFieldId,
    requestMicPermission,
    refreshMicPermission,
    registerModuleVoiceHandler,
    registerFormSchema,
    toggleOneShotVoice,
    submitOneShotText,
  } = useVoiceInput();

  useEffect(() => {
    if (!activeForm && analyzedForms.length > 0 && !entryActionTrigger) {
      setActiveForm(analyzedForms[0]);
    }
  }, [analyzedForms, activeForm, entryActionTrigger]);

  // Prefill empty fillable fields when profile updates
  useEffect(() => {
    setActiveForm((prev) => {
      if (!prev) return prev;
      let changed = false;
      const updatedFields = prev.fields.map((f) => {
        if (!isOfficialField(f) && !f.currentValue && f.mappedProfileKey) {
          const pVal = String(profile[f.mappedProfileKey] ?? '').trim();
          if (pVal) {
            changed = true;
            return { ...f, currentValue: pVal };
          }
        }
        return f;
      });
      return changed ? { ...prev, fields: updatedFields } : prev;
    });
  }, [profile]);

  // Exponential backoff client auto-retry countdown for 503 high demand
  useEffect(() => {
    if (!highDemandRetry || highDemandRetry.paused || loading) return;
    if (highDemandRetry.secondsLeft <= 0) {
      const nextAttempt = highDemandRetry.attempt;
      setHighDemandRetry(null);
      void runAnalyzeWithPayload(customFormText, uploadedFile, nextAttempt);
      return;
    }
    const timer = window.setTimeout(() => {
      setHighDemandRetry((prev) =>
        prev ? { ...prev, secondsLeft: prev.secondsLeft - 1 } : null,
      );
    }, 1000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highDemandRetry, loading]);

  const fillableFields = useMemo(
    () => (activeForm ? activeForm.fields.filter((f) => !isOfficialField(f)) : []),
    [activeForm],
  );

  const sectionNames = useMemo(() => {
    if (!activeForm) return [];
    const seen = new Set<string>();
    const list: string[] = [];
    for (const f of activeForm.fields) {
      const s = f.sectionName || 'General Details';
      if (!seen.has(s)) {
        seen.add(s);
        list.push(s);
      }
    }
    return list;
  }, [activeForm]);

  const missingMandatoryFields = useMemo(
    () => fillableFields.filter((f) => f.isMandatory && !f.currentValue.trim()),
    [fillableFields],
  );

  const uncertainFieldList = useMemo(
    () => fillableFields.filter((f) => Boolean(uncertainFieldIds[f.id])),
    [fillableFields, uncertainFieldIds],
  );

  const handleLoadDemoTemplate = (id: string) => {
    setSelectedTemplateId(id);
    if (!id) return;
    const tpl = SAMPLE_FORMS.find((f) => f.id === id);
    if (tpl) {
      setCustomFormText(tpl.rawText);
      setUploadedFile(null);
      setHighDemandRetry(null);
      setError(null);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setHighDemandRetry(null);
    try {
      const { base64, mimeType } = await readFileAsBase64(file);
      const previewUrl = URL.createObjectURL(file);
      const nextFile = { name: file.name, base64, mimeType, previewUrl };
      setUploadedFile(nextFile);
      setSelectedTemplateId('');
      setPreviewZoom(100);
      await runAnalyzeWithPayload(customFormText, nextFile, 0);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const runAnalyzeWithPayload = async (
    formTextToUse: string,
    fileToUse = uploadedFile,
    clientRetryAttempt = 0,
  ) => {
    if (!fileToUse && !formTextToUse.trim()) {
      setError('Please upload a form PDF/image or paste official form text below.');
      return;
    }
    setLoading(true);
    setError(null);
    setHighDemandRetry(null);
    setVoiceBanner(null);
    setVoiceFilledIds({});
    setUncertainFieldIds({});
    setExtractedKeyValues([]);
    setPdfDownloadedNotice(false);
    setConfirmReviewChecked(false);

    try {
      const response = await fetch('/api/ai/analyze-form', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          formText: formTextToUse.trim(),
          fileBase64: fileToUse?.base64,
          mimeType: fileToUse?.mimeType,
          targetLanguage,
          profile,
          documents,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        const rawErr = String(data.error || 'Failed to analyze form.');
        const isTransient =
          Boolean(data.retryable) ||
          response.status === 503 ||
          response.status === 429 ||
          rawErr.includes('503') ||
          rawErr.toLowerCase().includes('high demand') ||
          rawErr.toLowerCase().includes('unavailable');

        if (isTransient && clientRetryAttempt < 2) {
          const waitSec = 4 * Math.pow(2, clientRetryAttempt);
          setHighDemandRetry({
            message:
              'AI models are experiencing temporary high demand. Your uploaded file and form text are safe.',
            secondsLeft: waitSec,
            paused: false,
            attempt: clientRetryAttempt + 1,
          });
          return;
        }
        throw new Error(rawErr);
      }

      const rawForm = data.form as Partial<AnalyzedForm>;
      const normalizedFields: FormFieldGuide[] = (rawForm.fields || []).map((f) => {
        const official = isOfficialField(f);
        return {
          ...f,
          fieldType: f.fieldType || (official ? 'official_only' : 'text'),
          options: Array.isArray(f.options) ? f.options : [],
          isOfficialUseOnly: official,
          currentValue: official ? '' : f.currentValue || '',
        };
      });

      const analyzed: Omit<AnalyzedForm, 'id' | 'ownerId' | 'createdAt'> = {
        title: rawForm.title || 'Analyzed Government Form',
        issuingAuthority: rawForm.issuingAuthority || 'Government Authority',
        category: rawForm.category || 'Citizen services',
        targetLanguage: rawForm.targetLanguage || targetLanguage || 'English',
        plainSummary: rawForm.plainSummary || 'Form summary ready.',
        eligibilityHighlights: rawForm.eligibilityHighlights || [],
        fields: normalizedFields,
        requiredDocuments: rawForm.requiredDocuments || [],
        consistencyAlerts: rawForm.consistencyAlerts || [],
      };
      await onSaveAnalyzedForm(analyzed);
      setActiveForm({
        ...analyzed,
        id: `form_${Date.now()}`,
        ownerId: profile.uid,
      });
      setWorkflowTab('voice-fill');
      setSelectedSectionFilter('ALL');
      window.setTimeout(() => {
        voiceConsoleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 150);

      if (autoSpeakConfirm) {
        const intro = `Form analyzed with ${normalizedFields.filter((f) => !isOfficialField(f)).length} fields. Tap the microphone once and speak all your details continuously in ${targetLanguage}.`;
        void handleSpeakText('form-ready-intro', intro, intro, true);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleAnalyze = async () => {
    await runAnalyzeWithPayload(customFormText, uploadedFile, 0);
  };

  const handleToggleDictateFormInput = async () => {
    unlockVoicePlayback();
    setError(null);
    if (dictatingInput && dictateSessionRef.current) {
      dictateSessionRef.current.stop();
      setDictatingInput(false);
      return;
    }
    setDictatePreview('');
    try {
      const session = await startUnifiedVoiceRecorder({
        language: targetLanguage,
        onLiveTranscript: (txt) => setDictatePreview(txt),
        onError: (msg) => {
          setDictatingInput(false);
          setError(msg);
        },
        onComplete: async (capture) => {
          setDictatingInput(false);
          setDictatingBusy(true);
          try {
            const data = await postSseStream<{
              rawTranscript?: string;
              officialEnglishTranslation?: string;
              readBackConfirmation?: string;
              extractedFields?: Array<{
                profileKey?: string;
                formattedValue?: string;
              }>;
            }>('/api/ai/voicesaathi/stream', {
              ...capture,
              fallbackTranscript: capture.fallbackText,
              preferredLanguage: targetLanguage,
            });
            const englishText = (
              data.officialEnglishTranslation ||
              data.rawTranscript ||
              ''
            ).trim();
            if (englishText) {
              setCustomFormText((prev) =>
                prev.trim() ? `${prev.trim()}\n${englishText}` : englishText,
              );
            }
            if (Array.isArray(data.extractedFields)) {
              for (const ef of data.extractedFields) {
                if (ef.profileKey && ef.formattedValue) {
                  await onUpdateProfileField(
                    ef.profileKey as keyof ApplicantProfile,
                    ef.formattedValue,
                  );
                }
              }
            }
            setDictatingBusy(false);
            if (data.readBackConfirmation) {
              void handleSpeakText(
                'top-dictate-confirm',
                data.readBackConfirmation,
                englishText,
                true,
              );
            }
          } catch (err) {
            setError((err as Error).message);
            setDictatingBusy(false);
          }
        },
      });
      dictateSessionRef.current = session;
      setDictatingInput(true);
    } catch (err) {
      setDictatingInput(false);
      setError((err as Error).message);
    }
  };

  const executeConfirmedPdfDownload = async () => {
    const currentForm = activeFormRef.current;
    if (!currentForm) return;
    setPdfDownloading(true);
    try {
      await downloadCompletedFormPdf(currentForm, uploadedFile);
      setPdfDownloadedNotice(true);
      setShowDownloadConfirmModal(false);
      setWorkflowTab('download');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPdfDownloading(false);
    }
  };

  const applyProgrammaticSchemaMapping = React.useCallback(
    async (
      mapping: ProgrammaticSchemaMappingResult,
      data: VoiceFillResponse,
      targetFieldId?: string,
    ) => {
      if (data.unclearAnswer) {
        const repeatMsg =
          data.spokenConfirmation ||
          'We could not hear clear personal details in that recording. Please tap Speak All Details Again and speak clearly.';
        setVoiceBanner({
          transcript: data.rawTranscript,
          english: data.officialEnglishTranslation || 'Unclear speech',
          confirmation: repeatMsg,
          updatedCount: 0,
          unclear: true,
        });
        return;
      }

      const newlyFilledFlags: Record<string, boolean> = {};
      for (const id of mapping.appliedFieldIds) {
        newlyFilledFlags[id] = true;
      }

      const newUncertainMap: Record<string, boolean> = { ...uncertainFieldIds };
      for (const id of mapping.appliedFieldIds) {
        if (!mapping.uncertainIds.includes(id)) {
          delete newUncertainMap[id];
        }
      }
      for (const id of mapping.uncertainIds) {
        newUncertainMap[id] = true;
      }

      if (Array.isArray(data.extractedKeyValues) && data.extractedKeyValues.length > 0) {
        setExtractedKeyValues(data.extractedKeyValues);
      }

      if (mapping.updatesByFieldId.size > 0) {
        setActiveForm((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            fields: prev.fields.map((f) => {
              if (isOfficialField(f)) return { ...f, currentValue: '' };
              const nextVal = mapping.updatesByFieldId.get(f.id);
              return nextVal !== undefined ? { ...f, currentValue: nextVal } : f;
            }),
          };
        });
        setVoiceFilledIds((prev) => ({ ...prev, ...newlyFilledFlags }));
        setUncertainFieldIds(newUncertainMap);
      }

      setVoiceBanner({
        transcript: data.rawTranscript,
        english: data.officialEnglishTranslation,
        confirmation: data.spokenConfirmation,
        updatedCount: mapping.updatesByFieldId.size,
      });
      setVoiceTypedInput('');

      if (mapping.updatesByFieldId.size > 0 && !targetFieldId) {
        window.setTimeout(() => {
          previewSplitRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 200);
      }
    },
    [uncertainFieldIds],
  );

  // Keep VoiceInputProvider synced with the current form's schema for Continuous One-Shot mode
  useEffect(() => {
    if (activeForm) {
      registerFormSchema({
        formId: activeForm.id,
        formTitle: activeForm.title,
        fields: activeForm.fields,
        autoSaveProfile,
        onApplySchemaMapping: applyProgrammaticSchemaMapping,
      });
    } else {
      registerFormSchema({
        formId: 'preupload_profile_schema',
        formTitle: `Profile Pre-Fill (${profile.fullName})`,
        fields: buildProfileSchemaWithValues(profile),
        autoSaveProfile: true,
        onApplySchemaMapping: async (mapping, data) => {
          if (data.officialEnglishTranslation) {
            setCustomFormText((prev) =>
              prev.trim()
                ? `${prev.trim()}\n${data.officialEnglishTranslation}`
                : data.officialEnglishTranslation,
            );
          }
          if (Object.keys(mapping.profileUpdates).length > 0) {
            setVoiceBanner({
              transcript: data.rawTranscript,
              english: data.officialEnglishTranslation,
              confirmation: data.spokenConfirmation,
              updatedCount: Object.keys(mapping.profileUpdates).length,
            });
          }
        },
      });
    }
    return () => {
      registerFormSchema(null);
    };
  }, [
    activeForm,
    applyProgrammaticSchemaMapping,
    autoSaveProfile,
    profile,
    registerFormSchema,
  ]);

  useEffect(() => {
    registerModuleVoiceHandler('smart-forms', async (result) => {
      const english = (
        result.officialEnglishTranslation ||
        result.rawTranscript ||
        ''
      ).trim();
      const cmd = (result.actionCommand || '').trim();
      const currentForm = activeFormRef.current;

      if (cmd === 'upload_form') {
        uploadSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return 'Ready to upload your PDF or image form. Tap the upload box to select your file.';
      }
      if (cmd === 'new_form') {
        setActiveForm(null);
        setCustomFormText('');
        setUploadedFile(null);
        setExtractedKeyValues([]);
        setUncertainFieldIds({});
        return 'Started a fresh form. Upload a file or pick a template to begin.';
      }

      if (currentForm) {
        if (cmd === 'review_form') {
          setWorkflowTab('preview-edit');
          return 'Opened Live Form Preview & Edit.';
        }
        if (cmd === 'download_pdf') {
          setShowDownloadConfirmModal(true);
          return 'Opened pre-download confirmation. Review your answers and confirm to download your completed PDF.';
        }
        if (cmd === 'save_tracker') {
          await handleSaveFormToTracker();
          return 'Saved form to My Applications.';
        }

        if (english) {
          await submitOneShotText(result.rawTranscript || english);
          return `Auto-filled fields in "${currentForm.title}" from your speech.`;
        }
      }

      if (!english) return;
      setCustomFormText((prev) =>
        prev.trim() ? `${prev.trim()}\n${english}` : english,
      );
      if (
        english.toLowerCase().includes('analyze') ||
        english.toLowerCase().includes('explain')
      ) {
        await runAnalyzeWithPayload(english);
        return 'Analyzed spoken form details.';
      }
      return 'Added spoken details into the form box. Tap Analyze & Explain Form when ready.';
    });
    return () => registerModuleVoiceHandler('smart-forms', null);
  });

  const handleSaveFormToTracker = async () => {
    if (!activeForm || !onCreateTrackedRecord) return;
    setSavingTracker(true);
    setTrackingCreatedMsg(null);
    try {
      await onCreateTrackedRecord({
        applicationNumber: `VX-${Date.now().toString().slice(-6)}`,
        title: activeForm.title,
        portalName: activeForm.issuingAuthority || 'Official Government Portal',
        officialStatusUrl: 'https://services.india.gov.in',
        category: activeForm.category,
        submissionDate: new Date().toISOString().slice(0, 10),
        deadlineOrAdmitDate: 'Awaiting submission / deadline',
        status: 'Drafting',
        sourceType: 'User updated',
        stages: [
          {
            label: 'Form Prepared in VoxFormly',
            status: 'Completed',
            date: new Date().toISOString().slice(0, 10),
          },
          {
            label: 'Portal Submission & Fee Payment',
            status: 'In progress',
            date: 'Pending submission',
          },
          {
            label: 'Department Verification & Approval',
            status: 'Awaiting official update',
            date: 'After submission',
          },
        ],
        notes: `Prepared ${fillableFields.filter((f) => f.currentValue.trim()).length}/${fillableFields.length} fields in ${targetLanguage}.`,
        isDemo: false,
      });
      setTrackingCreatedMsg(
        'Added to Application Tracker! Open My Applications to monitor milestones live.',
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingTracker(false);
    }
  };

  const handleFieldValueChange = (fieldId: string, val: string) => {
    if (!activeForm) return;
    setActiveForm({
      ...activeForm,
      fields: activeForm.fields.map((f) =>
        f.id === fieldId && !isOfficialField(f) ? { ...f, currentValue: val } : f,
      ),
    });
    setUncertainFieldIds((prev) => {
      if (!prev[fieldId]) return prev;
      const next = { ...prev };
      delete next[fieldId];
      return next;
    });
  };

  const handleSaveFieldToProfile = async (
    fieldId: string,
    key: keyof ApplicantProfile | '',
    value: string,
  ) => {
    if (!key) return;
    setSavingFieldId(fieldId);
    setSavedFieldId(null);
    try {
      await onUpdateProfileField(key, value);
      setSavedFieldId(fieldId);
      setTimeout(() => setSavedFieldId(null), 2000);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingFieldId(null);
    }
  };

  const handleSpeakText = async (
    keyId: string,
    text: string,
    englishFallbackText?: string,
    isAutoPlay = false,
  ) => {
    unlockVoicePlayback();
    if (!isAutoPlay && speakingFieldId === keyId) {
      stopActiveVoicePlayback();
      setSpeakingFieldId(null);
      return;
    }
    if (!text.trim()) return;
    setSpeakingFieldId(keyId);
    try {
      const res = await playVoiceReply(text, targetLanguage, {
        isAutoPlay,
        englishFallbackText,
        onEnded: () => setSpeakingFieldId((prev) => (prev === keyId ? null : prev)),
      });
      if (!res.played) {
        setSpeakingFieldId(null);
      }
    } catch (err) {
      setSpeakingFieldId(null);
      if (!isAutoPlay) {
        setError((err as Error).message);
      }
    }
  };

  const submitVoiceFormFill = async (payload: {
    utteranceText?: string;
    audioBase64?: string;
    audioMimeType?: string;
    fallbackText?: string;
    targetFieldId?: string;
  }) => {
    const currentForm = activeFormRef.current;
    if (!currentForm) return;

    if (payload.utteranceText && !payload.audioBase64) {
      await submitOneShotText(payload.utteranceText, payload.targetFieldId);
      return;
    }

    setVoiceFilling(true);
    setError(null);
    stopActiveVoicePlayback();
    setSpeakingFieldId(null);

    const requestPayload = {
      utteranceText: payload.utteranceText,
      fallbackTranscript: payload.fallbackText?.trim() || undefined,
      audioBase64: payload.audioBase64,
      audioMimeType: payload.audioMimeType,
      preferredLanguage: targetLanguage,
      formTitle: currentForm.title,
      targetFieldId: payload.targetFieldId,
      fields: currentForm.fields
        .filter((f) => !isOfficialField(f))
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
              setVoiceTypedInput(evt.transcript);
            } else if (evt.officialEnglishPreview) {
              setLiveTranscript(evt.officialEnglishPreview);
            }
          },
        );
      } catch {
        let response = await fetch('/api/ai/voice-fill-form', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestPayload),
        });
        let jsonData = (await response.json()) as VoiceFillResponse;

        if (!response.ok && payload.fallbackText?.trim()) {
          response = await fetch('/api/ai/voice-fill-form', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...requestPayload,
              utteranceText: payload.fallbackText.trim(),
              audioBase64: undefined,
              audioMimeType: undefined,
            }),
          });
          jsonData = (await response.json()) as VoiceFillResponse;
        }

        if (!response.ok) {
          throw new Error(
            jsonData.error || 'Could not extract details from your voice input.',
          );
        }
        data = jsonData;
      }

      const mapping = mapExtractedTokensToFormSchema(currentForm.fields, data);
      await applyProgrammaticSchemaMapping(mapping, data, payload.targetFieldId);

      if (autoSaveProfile && !data.unclearAnswer) {
        for (const [key, val] of Object.entries(mapping.profileUpdates)) {
          if (val) {
            await onUpdateProfileField(key as keyof ApplicantProfile, String(val));
          }
        }
      }

      setVoiceFilling(false);

      if (autoSpeakConfirm && data.spokenConfirmation) {
        void handleSpeakText(
          'voice-confirm',
          data.spokenConfirmation,
          data.officialEnglishTranslation,
          true,
        );
      }
    } catch (err) {
      setError((err as Error).message);
      setVoiceFilling(false);
    }
  };

  const handleToggleFormVoice = async (target: string | 'all') => {
    unlockVoicePlayback();
    setError(null);
    stopActiveVoicePlayback();
    setSpeakingFieldId(null);

    if (target === 'all') {
      await toggleOneShotVoice();
      return;
    }

    if (recordingTargetFieldId !== null && formVoiceSessionRef.current) {
      formVoiceSessionRef.current.stop();
      setRecordingTargetFieldId(null);
      setWaveformLevels([]);
      return;
    }

    setLiveTranscript('');
    setWaveformLevels([]);

    try {
      const session = await startUnifiedVoiceRecorder({
        language: targetLanguage,
        onLiveTranscript: (txt) => {
          setLiveTranscript(txt);
        },
        onWaveformLevels: (levels) => setWaveformLevels(levels),
        onError: (msg) => {
          setRecordingTargetFieldId(null);
          setWaveformLevels([]);
          formVoiceSessionRef.current = null;
          void refreshMicPermission();
          setError(msg);
        },
        onComplete: async (capture) => {
          setRecordingTargetFieldId(null);
          setWaveformLevels([]);
          formVoiceSessionRef.current = null;
          await submitVoiceFormFill({
            utteranceText: capture.utteranceText,
            audioBase64: capture.audioBase64,
            audioMimeType: capture.audioMimeType,
            fallbackText: capture.fallbackText,
            targetFieldId: target,
          });
        },
      });
      void refreshMicPermission();
      formVoiceSessionRef.current = session;
      setRecordingTargetFieldId(target);
    } catch (err) {
      formVoiceSessionRef.current = null;
      setRecordingTargetFieldId(null);
      setWaveformLevels([]);
      void refreshMicPermission();
      setError(
        err instanceof Error
          ? err.message
          : 'Could not access microphone. Please click Allow Microphone or type below.',
      );
    }
  };

  const matchDocInWallet = (docName: string) => matchDocumentInWallet(docName, documents);

  const defaultCategoryHint = initialCategory
    ? SAMPLE_FORMS.find((f) => f.category === initialCategory)?.title
    : null;

  const filledFieldCount = fillableFields.filter(
    (f) => f.currentValue.trim().length > 0,
  ).length;

  const currentStepNumber = !activeForm
    ? 1
    : pdfDownloadedNotice
      ? 6
      : workflowTab === 'download'
        ? 5
        : workflowTab === 'preview-edit'
          ? 4
          : filledFieldCount > 0
            ? 3
            : 2;

  const visibleReviewFields = useMemo(() => {
    if (!activeForm) return [];
    if (selectedSectionFilter === 'ALL') return activeForm.fields;
    return activeForm.fields.filter(
      (f) => (f.sectionName || 'General Details') === selectedSectionFilter,
    );
  }, [activeForm, selectedSectionFilter]);

  const sectionsGroupedForPreview = useMemo(() => {
    if (!activeForm) return [];
    const groups: Array<{ sectionName: string; fields: FormFieldGuide[] }> = [];
    const map = new Map<string, FormFieldGuide[]>();
    for (const f of activeForm.fields) {
      const s = f.sectionName || 'General Details';
      if (!map.has(s)) {
        const arr: FormFieldGuide[] = [];
        map.set(s, arr);
        groups.push({ sectionName: s, fields: arr });
      }
      map.get(s)!.push(f);
    }
    return groups;
  }, [activeForm]);

  return (
    <div className="space-y-6">
      {/* Workflow Progress Stepper */}
      <div className="rounded-2xl border border-violet-100 bg-white p-3.5 sm:p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {[
            { num: 1, label: '1. Upload Form' },
            { num: 2, label: '2. Speak All Details Once' },
            { num: 3, label: '3. Auto-Fill Fields' },
            { num: 4, label: '4. Live Preview & Edit' },
            { num: 5, label: '5. Confirm & Download PDF' },
            { num: 6, label: '6. Official Submit' },
          ].map((step) => {
            const reached = currentStepNumber >= step.num;
            const current = currentStepNumber === step.num;
            return (
              <div
                key={step.num}
                className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] sm:text-xs font-semibold transition-colors ${
                  current
                    ? 'bg-violet-600 text-white'
                    : reached
                      ? 'bg-emerald-50 text-emerald-800'
                      : 'bg-slate-50 text-slate-500'
                }`}
              >
                {reached && !current ? (
                  <Check className="h-3.5 w-3.5 shrink-0" />
                ) : null}
                <span className="whitespace-nowrap">{step.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Microphone Permission Banner */}
      {micPermission !== 'granted' && (
        <div
          className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 text-xs sm:flex-row sm:items-center ${
            micPermission === 'denied'
              ? 'border-amber-300 bg-amber-50 text-amber-950'
              : 'border-violet-200 bg-violet-50/80 text-indigo-950'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <p className="font-bold">
                {micPermission === 'denied'
                  ? 'Microphone Access Blocked in Browser'
                  : 'Enable Microphone for One-Shot Voice Form Filling'}
              </p>
              <p className="mt-0.5 text-slate-700">
                {micPermission === 'denied'
                  ? 'Click the lock/tune icon in your browser address bar, set Microphone to Allow, then click Allow Microphone here.'
                  : 'Allow microphone permission once so you can speak all your details continuously and auto-fill the form.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={async () => {
              const ok = await requestMicPermission();
              if (ok) {
                setError(null);
              }
            }}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-bold text-white hover:bg-violet-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Mic className="h-4 w-4" />
            <span>Allow Microphone</span>
          </button>
        </div>
      )}

      {/* STEP 1: Real PDF/Image Upload, Language Selection & Form Text */}
      <div
        ref={uploadSectionRef}
        className="grid grid-cols-1 gap-5 lg:grid-cols-12"
      >
        <div className="lg:col-span-5 space-y-4 rounded-2xl border border-violet-100 bg-white p-4 sm:p-5 shadow-xs">
          <div>
            <span className="block text-xs font-semibold text-indigo-950">
              {t.smartFormUploadHeading}
            </span>
            <label className="mt-2 flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-violet-300 bg-violet-50/40 px-4 py-6 text-center hover:border-violet-500 hover:bg-violet-50 transition-colors">
              {loading && uploadedFile ? (
                <Loader2 className="h-7 w-7 animate-spin text-violet-600" />
              ) : (
                <FileUp className="h-7 w-7 text-violet-600" />
              )}
              <span className="mt-2 text-xs font-semibold text-indigo-950 break-all">
                {loading && uploadedFile
                  ? `Reading ${uploadedFile.name} & mapping fields...`
                  : uploadedFile
                    ? `Uploaded: ${uploadedFile.name}`
                    : 'Tap to upload PDF, PNG, or JPG form'}
              </span>
              <span className="mt-1 text-[11px] text-slate-500">
                Displays your real uploaded form visibly &amp; fills it from one voice recording
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,image/png,image/jpeg,image/webp"
                onChange={handleFileUpload}
                className="sr-only"
              />
            </label>
            {uploadedFile && (
              <div className="mt-2 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
                <span className="inline-flex items-center gap-1.5 font-medium truncate">
                  <FileCheck2 className="h-4 w-4 shrink-0 text-emerald-700" />
                  <span className="truncate">{uploadedFile.name}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setUploadedFile(null)}
                  className="ml-2 text-[11px] font-semibold text-rose-700 hover:underline shrink-0 cursor-pointer"
                >
                  Remove
                </button>
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="explanation-lang"
                className="block text-xs font-semibold text-slate-700"
              >
                {t.defaultLanguageBadge}
              </label>
              <span className="text-[11px] font-medium text-violet-700">
                All 13 languages &amp; voice
              </span>
            </div>
            <select
              id="explanation-lang"
              value={targetLanguage}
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

          <div className="border-t border-slate-100 pt-3">
            <label
              htmlFor="sample-form-select"
              className="block text-[11px] font-semibold text-slate-500"
            >
              Supported-Form Fallback &amp; Sample Templates
            </label>
            <select
              id="sample-form-select"
              value={selectedTemplateId}
              onChange={(e) => handleLoadDemoTemplate(e.target.value)}
              className="mt-1.5 min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700"
            >
              <option value="">
                — Choose a supported form template{defaultCategoryHint ? ` (${initialCategory})` : ''} —
              </option>
              {SAMPLE_FORMS.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.title}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-[11px] text-slate-500">
              If a scanned document cannot be OCR&apos;d cleanly, load a template or paste questions on the right.
            </p>
          </div>
        </div>

        <div className="lg:col-span-7 flex flex-col justify-between rounded-2xl border border-violet-100 bg-white p-4 sm:p-5 shadow-xs">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="form-raw-text"
                className="block text-xs font-semibold text-slate-700"
              >
                2. Paste Form Questions or Dictate Form Text ({targetLanguage})
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    handleSpeakText(
                      'top-upload-guide',
                      'Upload your PDF or photo form, tap the large microphone button once, speak all your details naturally, review the side-by-side form preview, and download your completed PDF.',
                      'Upload your PDF or photo form, tap the large microphone button once, speak all your details naturally, review the side-by-side form preview, and download your completed PDF.',
                      false,
                    )
                  }
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-900 hover:bg-sky-100 cursor-pointer"
                >
                  {speakingFieldId === 'top-upload-guide' ? (
                    <Square className="h-3 w-3 fill-current" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {speakingFieldId === 'top-upload-guide'
                      ? t.stopVoiceBtn
                      : 'Voice Guide'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={dictatingBusy}
                  onClick={handleToggleDictateFormInput}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 py-1 text-[11px] font-bold text-white cursor-pointer ${
                    dictatingInput
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-violet-600 hover:bg-violet-700'
                  }`}
                >
                  {dictatingBusy ? (
                    <>
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>Processing...</span>
                    </>
                  ) : dictatingInput ? (
                    <>
                      <MicOff className="h-3.5 w-3.5" />
                      <span>Stop Speaking</span>
                    </>
                  ) : (
                    <>
                      <Mic className="h-3.5 w-3.5" />
                      <span>Dictate Form Text</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {dictatingInput && (
              <div className="rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-xs text-indigo-950">
                <span className="font-bold text-rose-600">
                  ● Listening ({targetLanguage}):{' '}
                </span>
                <span>
                  {dictatePreview || 'Speak form questions or details now...'}
                </span>
              </div>
            )}

            <textarea
              id="form-raw-text"
              rows={8}
              value={customFormText}
              onChange={(e) => setCustomFormText(e.target.value)}
              placeholder="Paste text from any government PDF, notice, or portal instructions here — or upload a real PDF/photo on the left..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-indigo-950 focus:border-violet-500 focus:bg-white focus:outline-none"
            />
          </div>

          {/* 503 Exponential Backoff Retry Banner */}
          {highDemandRetry && (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-2">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2">
                  <RefreshCw
                    className={`mt-0.5 h-4 w-4 shrink-0 text-amber-700 ${
                      highDemandRetry.paused ? '' : 'animate-spin'
                    }`}
                  />
                  <div>
                    <p className="font-bold">
                      Temporary High Demand (503) — Auto-Retry {highDemandRetry.attempt}/2
                    </p>
                    <p className="mt-0.5 text-amber-900">
                      {highDemandRetry.paused
                        ? 'Auto-retry paused. Your uploaded form and text are preserved.'
                        : `${highDemandRetry.message} Retrying in ${highDemandRetry.secondsLeft}s...`}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setHighDemandRetry((prev) =>
                        prev ? { ...prev, paused: !prev.paused } : null,
                      )
                    }
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
                  >
                    {highDemandRetry.paused ? (
                      <>
                        <Play className="h-3 w-3" />
                        <span>Resume</span>
                      </>
                    ) : (
                      <>
                        <Pause className="h-3 w-3" />
                        <span>Pause</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const attempt = highDemandRetry.attempt;
                      setHighDemandRetry(null);
                      void runAnalyzeWithPayload(customFormText, uploadedFile, attempt);
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-violet-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-violet-700 cursor-pointer"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Retry Now</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {error && !highDemandRetry && (
            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <div>
                  <p>{error}</p>
                  <p className="mt-1 text-[11px] text-red-700">
                    Your form text/file is still loaded. Tap Retry Analysis, or choose a template on the left.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={handleAnalyze}
                className="min-h-[34px] rounded-lg border border-red-300 bg-white px-3 py-1 text-[11px] font-bold text-red-700 hover:bg-red-100 whitespace-nowrap shrink-0 self-end sm:self-auto cursor-pointer"
              >
                Retry Analysis
              </button>
            </div>
          )}

          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs text-slate-500">
              Cross-checks {documents.length} wallet doc
              {documents.length === 1 ? '' : 's'} · Voice recordings are never saved
            </span>
            <button
              type="button"
              disabled={loading}
              onClick={handleAnalyze}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Analyzing Form Fields...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>{t.smartFormAnalyzeBtn}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Saved Forms Quick Switcher */}
      {analyzedForms.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-violet-100 bg-white px-4 py-3">
          <span className="text-xs font-semibold text-slate-600">
            Saved Forms:
          </span>
          {analyzedForms.slice(0, 6).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setActiveForm(f);
                setVoiceBanner(null);
                setVoiceFilledIds({});
                setUncertainFieldIds({});
                setExtractedKeyValues([]);
                setWorkflowTab('voice-fill');
              }}
              className={`min-h-[36px] rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                activeForm?.id === f.id
                  ? 'bg-violet-600 text-white'
                  : 'bg-violet-50 text-violet-800 hover:bg-violet-100'
              }`}
            >
              {f.title}
            </button>
          ))}
        </div>
      )}

      {/* Empty Initial State */}
      {!activeForm && !loading && (
        <div className="rounded-2xl border border-violet-100 bg-white p-8 text-center space-y-3">
          <FileSearch className="mx-auto h-8 w-8 text-violet-400" />
          <h2 className="font-display text-base font-bold text-indigo-950">
            Upload your real PDF or photo form to start Single-Shot Voice Filling
          </h2>
          <p className="mx-auto max-w-lg text-sm text-slate-600">
            Upload your form, tap the microphone once, speak all your details naturally in{' '}
            {targetLanguage}, watch every matching field populate automatically beside your document, edit if needed, and download your completed PDF.
          </p>
          <button
            type="button"
            onClick={() => {
              const firstTpl = SAMPLE_FORMS[0];
              setSelectedTemplateId(firstTpl.id);
              setCustomFormText(firstTpl.rawText);
              setUploadedFile(null);
              void runAnalyzeWithPayload(firstTpl.rawText, null, 0);
            }}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700 cursor-pointer"
          >
            <Sparkles className="h-4 w-4" />
            <span>Try Sample Scholarship Form With One-Shot Voice</span>
          </button>
        </div>
      )}

      {activeForm && (
        <div className="space-y-6">
          {/* Form Header + Workflow View Tabs */}
          <div className="rounded-2xl border border-violet-100 bg-white p-4 sm:p-6 shadow-xs space-y-4">
            <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-start">
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500">
                  {activeForm.category} · {activeForm.issuingAuthority} ·{' '}
                  {t.defaultLanguageBadge}: {targetLanguage}
                </p>
                <h2 className="mt-1 font-display text-lg sm:text-xl font-bold text-indigo-950 break-words">
                  {activeForm.title}
                </h2>
                {activeForm.targetLanguage !== targetLanguage && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      const formAsText = activeForm.fields
                        .map((f) => `${f.fieldName}: ${f.plainExplanation}`)
                        .join('\n');
                      void runAnalyzeWithPayload(
                        customFormText.trim() || `${activeForm.title}\n${formAsText}`,
                        uploadedFile,
                        0,
                      );
                    }}
                    className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1 text-xs font-semibold text-violet-800 hover:bg-violet-100 cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Translate form guide to {targetLanguage}</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    handleSpeakText(
                      'form-summary-voice',
                      `${activeForm.title}. ${activeForm.plainSummary}`,
                      activeForm.plainSummary,
                      false,
                    )
                  }
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3.5 py-2 text-xs font-semibold text-violet-800 hover:bg-violet-100 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {speakingFieldId === 'form-summary-voice' ? (
                    <>
                      <Square className="h-3.5 w-3.5 fill-current" />
                      <span>{t.stopVoiceBtn}</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-3.5 w-3.5" />
                      <span>Hear Summary</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setShowDownloadConfirmModal(true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-700 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Review &amp; Download PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('autofill')}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-indigo-950 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-900 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Zap className="h-3.5 w-3.5" />
                  <span>Portal Autofill</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5 rounded-xl bg-violet-50 p-1 border border-violet-100">
                <button
                  type="button"
                  onClick={() => setWorkflowTab('voice-fill')}
                  className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    workflowTab === 'voice-fill'
                      ? 'bg-violet-600 text-white shadow-xs'
                      : 'text-slate-700 hover:text-violet-800'
                  }`}
                >
                  Single-Shot Voice Fill ({filledFieldCount}/{fillableFields.length})
                </button>
                <button
                  type="button"
                  onClick={() => setWorkflowTab('preview-edit')}
                  className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    workflowTab === 'preview-edit'
                      ? 'bg-violet-600 text-white shadow-xs'
                      : 'text-slate-700 hover:text-violet-800'
                  }`}
                >
                  Live Document &amp; Edit
                  {missingMandatoryFields.length > 0
                    ? ` (${missingMandatoryFields.length} missing)`
                    : ''}
                </button>
                <button
                  type="button"
                  onClick={() => setWorkflowTab('download')}
                  className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    workflowTab === 'download'
                      ? 'bg-violet-600 text-white shadow-xs'
                      : 'text-slate-700 hover:text-violet-800'
                  }`}
                >
                  Confirm &amp; Download
                </button>
              </div>

              <span className="text-xs font-medium text-emerald-700">
                {sectionNames.length} sections preserved · Offline Checklist synced
              </span>
            </div>

            <p className="text-sm leading-relaxed text-slate-700">
              {activeForm.plainSummary}
            </p>

            {trackingCreatedMsg && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800">
                <span>{trackingCreatedMsg}</span>
                <button
                  type="button"
                  onClick={() => onNavigate('tracker')}
                  className="underline cursor-pointer"
                >
                  Open My Applications
                </button>
              </div>
            )}
          </div>

          {/* STEP 2 & 3: CENTRAL SINGLE-SHOT CONTINUOUS VOICE INPUT CONSOLE */}
          <div
            ref={voiceConsoleRef}
            className="rounded-2xl border-2 border-violet-200 bg-gradient-to-br from-white via-[#F5F3FF]/80 to-sky-50/70 p-5 sm:p-7 shadow-sm space-y-5"
          >
            <div className="flex flex-col items-center text-center space-y-3">
              <div className="inline-flex items-center gap-2 rounded-xl bg-violet-100 px-3 py-1 text-xs font-bold text-violet-800">
                <Mic className="h-3.5 w-3.5" />
                <span>Single-Shot Voice Auto-Fill · {targetLanguage}</span>
              </div>

              <h3 className="font-display text-lg sm:text-2xl font-bold text-indigo-950">
                Speak All Your Details Once — AI Fills Every Matching Field
              </h3>
              <p className="max-w-2xl text-xs sm:text-sm text-slate-600">
                No one-by-one questions. Tap the microphone once and naturally speak your full name, date of birth, parent/guardian name, address, phone, email, education, income, and bank details continuously.
              </p>

              {/* Central Hero Microphone Button (Synced with VoiceInputProvider One-Shot Mode) */}
              {(() => {
                const heroRecording =
                  providerListening && providerTargetFieldId === 'all';
                const heroBusy = voiceFilling || providerProcessing;
                const heroWaveform =
                  providerWaveformLevels.length > 0
                    ? providerWaveformLevels
                    : waveformLevels;
                const heroTranscript =
                  providerLiveTranscript || liveTranscript;
                const heroSeconds =
                  providerRecordingSeconds || recordingSeconds;

                return (
                  <div className="pt-2 flex flex-col items-center gap-3 w-full">
                    <button
                      type="button"
                      disabled={heroBusy}
                      onClick={() => void handleToggleFormVoice('all')}
                      aria-label={
                        heroRecording
                          ? t.listeningTapToStop
                          : `Speak all form details in ${targetLanguage}`
                      }
                      className={`relative flex h-24 w-24 items-center justify-center rounded-full text-white shadow-lg transition-all duration-200 cursor-pointer disabled:opacity-60 ${
                        heroRecording
                          ? 'bg-rose-600 hover:bg-rose-700 ring-8 ring-rose-200'
                          : 'bg-violet-600 hover:bg-violet-700 hover:scale-105 ring-8 ring-violet-100'
                      }`}
                    >
                      {heroBusy ? (
                        <Loader2 className="h-10 w-10 animate-spin" />
                      ) : heroRecording ? (
                        <Square className="h-9 w-9 fill-current" />
                      ) : (
                        <Mic className="h-10 w-10" />
                      )}
                    </button>

                    <div className="space-y-1">
                      <p className="font-display text-sm sm:text-base font-bold text-indigo-950">
                        {heroBusy
                          ? 'Extracting tokens & mapping to form schema...'
                          : heroRecording
                            ? `Recording Continuously (${formatRecordingTimer(heroSeconds)}) — Tap to Auto-Fill`
                            : `Tap Mic & Speak All Your Details (${targetLanguage})`}
                      </p>
                      {heroRecording && (
                        <p className="text-xs font-medium text-rose-700">
                          Take your time — speak continuously without interruption
                        </p>
                      )}
                    </div>

                    {/* Real-time Audio Waveform Visualizer */}
                    {heroRecording && (
                      <div
                        aria-label="Live voice audio waveform"
                        className="flex h-12 w-full max-w-md items-center justify-center gap-1.5 rounded-2xl border border-violet-200 bg-white/90 px-4 py-2 shadow-xs"
                      >
                        {(heroWaveform.length > 0
                          ? heroWaveform
                          : new Array(20).fill(0.15)
                        ).map((lvl, idx) => (
                          <span
                            key={idx}
                            className="w-1.5 rounded-full bg-gradient-to-t from-violet-600 to-indigo-400 transition-all duration-75"
                            style={{ height: `${Math.round(6 + lvl * 30)}px` }}
                          />
                        ))}
                      </div>
                    )}

                    {/* Real-Time Streaming Transcript */}
                    {(heroRecording || heroBusy) && (
                      <div className="w-full max-w-2xl rounded-xl border border-violet-200 bg-white px-4 py-3 text-left text-xs sm:text-sm text-indigo-950 shadow-xs">
                        <span className="font-bold text-violet-700">
                          {heroBusy
                            ? 'AI Stream: '
                            : `● Live Transcript (${targetLanguage}): `}
                        </span>
                        <span>
                          {heroTranscript ||
                            'Listening in real time... speak your name, date of birth, phone, address, education, income, etc.'}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Typed Continuous Input Fallback */}
            <div className="mx-auto max-w-3xl flex flex-col gap-2 sm:flex-row pt-1">
              <input
                type="text"
                value={voiceTypedInput}
                onChange={(e) => setVoiceTypedInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && voiceTypedInput.trim()) {
                    unlockVoicePlayback();
                    void submitOneShotText(voiceTypedInput);
                  }
                }}
                placeholder={`Or speak/type all details in ${targetLanguage} (e.g. Name, DOB, Father name, Phone, Address, College, Income)...`}
                className="min-h-[46px] flex-1 rounded-xl border border-violet-200 bg-white px-3.5 py-2 text-sm text-indigo-950 focus:border-violet-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={voiceFilling || providerProcessing || !voiceTypedInput.trim()}
                onClick={() => {
                  unlockVoicePlayback();
                  void submitOneShotText(voiceTypedInput);
                }}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-indigo-950 px-5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-indigo-900 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Send className="h-4 w-4" />
                <span>Auto-Fill Form</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700 border-t border-violet-100 pt-3">
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => {
                    unlockVoicePlayback();
                    setAutoSpeakConfirm((p) => !p);
                  }}
                  className="inline-flex items-center gap-1.5 font-semibold text-violet-700 hover:underline cursor-pointer"
                >
                  {autoSpeakConfirm ? (
                    <Volume2 className="h-3.5 w-3.5" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5 text-slate-400" />
                  )}
                  <span>
                    {t.autoSpeakLabel}: {autoSpeakConfirm ? 'ON' : 'OFF'}
                  </span>
                </button>

                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSaveProfile}
                    onChange={(e) => setAutoSaveProfile(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-violet-600"
                  />
                  <span>Also save clear answers to Profile</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
                <span className="text-emerald-700 tabular-nums">
                  Filled: {filledFieldCount}/{fillableFields.length}
                </span>
                {missingMandatoryFields.length > 0 && (
                  <span className="text-amber-700 tabular-nums">
                    Missing Required: {missingMandatoryFields.length}
                  </span>
                )}
                {uncertainFieldList.length > 0 && (
                  <span className="text-rose-700 tabular-nums">
                    Needs Verification: {uncertainFieldList.length}
                  </span>
                )}
              </div>
            </div>

            {/* Extracted Key-Value Summary Chips + Recognition Banner */}
            {(voiceBanner || extractedKeyValues.length > 0) && (
              <div
                className={`rounded-2xl border p-4 space-y-3 shadow-xs ${
                  voiceBanner?.unclear
                    ? 'border-amber-300 bg-amber-50'
                    : 'border-emerald-200 bg-white'
                }`}
              >
                {voiceBanner && (
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-indigo-950">
                      {voiceBanner.unclear
                        ? 'Speech Unclear — Please Tap Mic & Speak Again'
                        : `Auto-Filled ${voiceBanner.updatedCount} Form Field${voiceBanner.updatedCount === 1 ? '' : 's'} From Your Voice`}
                    </p>
                    {voiceBanner.transcript && (
                      <p className="text-xs text-slate-600 break-words">
                        &ldquo;{voiceBanner.transcript}&rdquo; &rarr;{' '}
                        <span className="font-semibold text-indigo-950">
                          {voiceBanner.english}
                        </span>
                      </p>
                    )}
                    {voiceBanner.confirmation && (
                      <p className="text-xs font-medium text-violet-800">
                        {voiceBanner.confirmation}
                      </p>
                    )}
                  </div>
                )}

                {extractedKeyValues.length > 0 && (
                  <div className="border-t border-slate-100 pt-2.5">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-2">
                      Structured Details Extracted From Speech
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                      {extractedKeyValues.map((kv, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs"
                        >
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-800">
                            {kv.label}
                          </p>
                          <p className="mt-0.5 font-semibold text-indigo-950 break-words">
                            {kv.value}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* STEP 5 & 6: LIVE SPLIT VIEW (ACTUAL UPLOADED FORM PREVIEW + AUTO-FILLED FIELDS & EDIT) */}
          <div
            ref={previewSplitRef}
            className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start"
          >
            {/* LEFT PANE: ACTUAL UPLOADED DOCUMENT PREVIEW WITH ZOOM CONTROLS */}
            <div className="lg:col-span-5 lg:sticky lg:top-4 rounded-2xl border border-violet-200 bg-white overflow-hidden shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-indigo-950 truncate">
                    {uploadedFile
                      ? `Original Uploaded Form · ${uploadedFile.name}`
                      : 'Live Form Layout Preview'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Zoom in to inspect original layout &amp; fields side by side
                  </p>
                </div>

                <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
                  <button
                    type="button"
                    onClick={() => setPreviewZoom((z) => Math.max(60, z - 15))}
                    title="Zoom out"
                    aria-label="Zoom out document"
                    className="rounded-lg p-1.5 text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <span className="min-w-[42px] text-center text-[11px] font-mono font-bold text-indigo-950 tabular-nums">
                    {previewZoom}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setPreviewZoom((z) => Math.min(200, z + 15))}
                    title="Zoom in"
                    aria-label="Zoom in document"
                    className="rounded-lg p-1.5 text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewZoom(100)}
                    title="Reset zoom"
                    aria-label="Reset zoom"
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="max-h-[680px] overflow-auto bg-slate-100 p-3">
                {uploadedFile?.mimeType === 'application/pdf' ? (
                  <div
                    className="origin-top-left transition-transform duration-150"
                    style={{
                      width: `${Math.max(100, previewZoom)}%`,
                      minHeight: '560px',
                    }}
                  >
                    <iframe
                      src={`${uploadedFile.previewUrl}#toolbar=1&navpanes=0`}
                      title={uploadedFile.name}
                      className="h-[580px] w-full rounded-xl border border-slate-200 bg-white"
                    />
                  </div>
                ) : uploadedFile && uploadedFile.mimeType.startsWith('image/') ? (
                  <div className="overflow-auto rounded-xl border border-slate-200 bg-white p-2">
                    <img
                      src={uploadedFile.previewUrl}
                      alt={uploadedFile.name}
                      style={{
                        width: `${previewZoom}%`,
                        maxWidth: 'none',
                      }}
                      className="mx-auto block rounded-lg transition-all duration-150"
                    />
                  </div>
                ) : (
                  <div
                    className="rounded-xl border border-slate-200 bg-white p-4 space-y-4 shadow-xs transition-all duration-150"
                    style={{ fontSize: `${Math.max(85, Math.min(130, previewZoom))}%` }}
                  >
                    <div className="border-b border-slate-200 pb-2">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-violet-700">
                        {activeForm.issuingAuthority}
                      </p>
                      <h4 className="font-display text-sm font-bold text-indigo-950">
                        {activeForm.title}
                      </h4>
                    </div>

                    {sectionsGroupedForPreview.map((group) => (
                      <div key={group.sectionName} className="space-y-2">
                        <p className="rounded-lg bg-violet-50 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-violet-900">
                          {group.sectionName}
                        </p>
                        <div className="space-y-1.5">
                          {group.fields.map((f) => {
                            const official = isOfficialField(f);
                            const isUncertain = Boolean(uncertainFieldIds[f.id]);
                            const isFilled = !official && f.currentValue.trim().length > 0;
                            const isMissing = !official && f.isMandatory && !isFilled;
                            return (
                              <div
                                key={f.id}
                                onClick={() => setEditingFieldId(f.id)}
                                className={`cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs transition-all duration-300 ${
                                  official
                                    ? 'border-dashed border-slate-200 bg-slate-50 text-slate-500'
                                    : voiceFilledIds[f.id]
                                      ? 'border-emerald-400 bg-emerald-50/80 ring-1 ring-emerald-300'
                                      : isUncertain
                                        ? 'border-rose-300 bg-rose-50/70'
                                        : isFilled
                                          ? 'border-emerald-200 bg-emerald-50/40'
                                          : isMissing
                                            ? 'border-amber-300 bg-amber-50/60'
                                            : 'border-slate-200 bg-white'
                                }`}
                              >
                                <span className="font-semibold text-slate-600">
                                  {f.fieldName}
                                  {f.isMandatory && !official ? ' *' : ''}:{' '}
                                </span>
                                <span
                                  className={
                                    official
                                      ? 'italic text-slate-400'
                                      : isFilled
                                        ? 'font-bold text-indigo-950'
                                        : isMissing
                                          ? 'font-medium text-amber-800'
                                          : 'text-slate-400'
                                  }
                                >
                                  {official
                                    ? '[Official Use / Left Blank]'
                                    : f.currentValue.trim() ||
                                      (f.isMandatory ? '[Missing Required]' : '[Blank]')}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT PANE: REVIEW, HIGHLIGHT MISSING/UNCERTAIN FIELDS & MANUAL EDIT */}
            <div className="lg:col-span-7 rounded-2xl border border-violet-100 bg-white overflow-hidden shadow-xs">
              <div className="flex flex-col justify-between gap-3 border-b border-slate-200 px-4 sm:px-6 py-4 sm:flex-row sm:items-center">
                <div>
                  <h3 className="font-display text-base font-bold text-indigo-950">
                    Populated Fields · Review &amp; Edit ({targetLanguage})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Green = Auto-filled · Amber = Missing required · Rose = Verify unclear · Gray = Official Use (kept blank)
                  </p>
                </div>

                {(missingMandatoryFields.length > 0 || uncertainFieldList.length > 0) ? (
                  <button
                    type="button"
                    onClick={() => {
                      voiceConsoleRef.current?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <AlertCircle className="h-3.5 w-3.5 text-amber-700" />
                    <span>
                      {missingMandatoryFields.length + uncertainFieldList.length} To Review / Fill
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowDownloadConfirmModal(true)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>All Required Filled · Prepare PDF</span>
                  </button>
                )}
              </div>

              {/* Section Filter Bar */}
              {sectionNames.length > 1 && (
                <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-4 sm:px-6 py-3">
                  <span className="text-[11px] font-semibold text-slate-500">
                    Sections:
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedSectionFilter('ALL')}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                      selectedSectionFilter === 'ALL'
                        ? 'bg-violet-600 text-white'
                        : 'bg-white text-slate-700 border border-slate-200'
                    }`}
                  >
                    All ({activeForm.fields.length})
                  </button>
                  {sectionNames.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setSelectedSectionFilter(sec)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                        selectedSectionFilter === sec
                          ? 'bg-violet-600 text-white'
                          : 'bg-white text-slate-700 border border-slate-200'
                      }`}
                    >
                      {sec}
                    </button>
                  ))}
                </div>
              )}

              <div className="divide-y divide-slate-200">
                {visibleReviewFields.map((field) => {
                  const official = isOfficialField(field);
                  const isMissingRequired =
                    !official && field.isMandatory && !field.currentValue.trim();
                  const isUncertain = !official && Boolean(uncertainFieldIds[field.id]);
                  const isThisFieldRecording = recordingTargetFieldId === field.id;
                  const isRecentlyVoiceFilled = Boolean(voiceFilledIds[field.id]);
                  const explainAudioText =
                    field.localizedExplanation || field.plainExplanation;
                  const isThisFieldSpeaking = speakingFieldId === field.id;
                  const isCheckbox = field.fieldType === 'checkbox';
                  const isDate = field.fieldType === 'date';
                  const isSelect =
                    field.fieldType === 'select' &&
                    Array.isArray(field.options) &&
                    field.options.length > 0;
                  const isFocusedEdit = editingFieldId === field.id;

                  return (
                    <div
                      key={field.id}
                      className={`p-4 sm:p-5 space-y-3 transition-colors duration-500 ${
                        official
                          ? 'bg-slate-50/80'
                          : isUncertain
                            ? 'bg-rose-50/40'
                            : isRecentlyVoiceFilled
                              ? 'bg-emerald-50/40'
                              : isMissingRequired
                                ? 'bg-amber-50/35'
                                : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-xs text-slate-500">
                            {field.sectionName} ·{' '}
                            {official
                              ? 'Official Use / Signature (Leave Blank)'
                              : field.isMandatory
                                ? 'Mandatory'
                                : 'Optional'}
                          </span>
                          <h4 className="font-display text-base font-bold text-indigo-950 break-words">
                            {field.fieldName}
                          </h4>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {isRecentlyVoiceFilled && !isUncertain && (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-900">
                              <CheckCircle2 className="h-3 w-3" />
                              Auto-Filled
                            </span>
                          )}
                          {isUncertain && (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-900">
                              <AlertCircle className="h-3 w-3" />
                              Uncertain · Verify
                            </span>
                          )}
                          {isMissingRequired && (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                              <AlertCircle className="h-3 w-3" />
                              Missing Required
                            </span>
                          )}
                          {!official && (
                            <button
                              type="button"
                              onClick={() =>
                                setEditingFieldId(isFocusedEdit ? null : field.id)
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              <Edit3 className="h-3 w-3" />
                              <span>{isFocusedEdit ? 'Done' : 'Edit'}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        <p className="text-xs sm:text-sm text-slate-600">
                          {field.plainExplanation}
                        </p>

                        {field.localizedExplanation &&
                          field.localizedExplanation !== field.plainExplanation && (
                            <div className="flex items-start justify-between gap-2 text-xs text-slate-700 bg-violet-50/60 rounded-xl p-2.5 border border-violet-100">
                              <p>
                                <span className="font-semibold text-indigo-950">
                                  {targetLanguage}:{' '}
                                </span>
                                {field.localizedExplanation}
                              </p>
                              <button
                                type="button"
                                onClick={() =>
                                  handleSpeakText(
                                    field.id,
                                    explainAudioText,
                                    field.plainExplanation,
                                    false,
                                  )
                                }
                                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-violet-700 border border-violet-200 hover:bg-violet-50 cursor-pointer"
                              >
                                {isThisFieldSpeaking ? (
                                  <>
                                    <Square className="h-3 w-3 fill-current" />
                                    <span>{t.stopVoiceBtn}</span>
                                  </>
                                ) : (
                                  <>
                                    <Volume2 className="h-3.5 w-3.5" />
                                    <span>{t.listenBtn}</span>
                                  </>
                                )}
                              </button>
                            </div>
                          )}

                        {official ? (
                          <div className="flex items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-100 px-3.5 py-3 text-xs font-semibold text-slate-600">
                            <ShieldAlert className="h-4 w-4 shrink-0 text-slate-500" />
                            <span>
                              Left blank intentionally — Official Use / Signature / Verification section
                            </span>
                          </div>
                        ) : (
                          <div className="flex flex-col gap-2 sm:flex-row">
                            <div className="flex flex-1 gap-1.5">
                              {isCheckbox ? (
                                <label className="flex min-h-[42px] flex-1 items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950 cursor-pointer">
                                  <input
                                    id={`field-input-${field.id}`}
                                    type="checkbox"
                                    checked={
                                      field.currentValue.toLowerCase() === 'yes' ||
                                      field.currentValue.toLowerCase() === 'checked' ||
                                      field.currentValue.toLowerCase() === 'true'
                                    }
                                    onChange={(e) =>
                                      handleFieldValueChange(
                                        field.id,
                                        e.target.checked ? 'Yes' : 'No',
                                      )
                                    }
                                    className="h-4 w-4 rounded border-slate-300 text-violet-600"
                                  />
                                  <span className="font-medium">
                                    {field.currentValue || 'Unchecked (Tap to toggle Yes/No)'}
                                  </span>
                                </label>
                              ) : isSelect ? (
                                <select
                                  id={`field-input-${field.id}`}
                                  value={field.currentValue}
                                  onChange={(e) =>
                                    handleFieldValueChange(field.id, e.target.value)
                                  }
                                  className="min-h-[42px] w-full flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950 focus:border-violet-500 focus:bg-white focus:outline-none"
                                >
                                  <option value="">— Select option —</option>
                                  {field.options?.map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                  {field.currentValue &&
                                    !field.options?.includes(field.currentValue) && (
                                      <option value={field.currentValue}>
                                        {field.currentValue}
                                      </option>
                                    )}
                                </select>
                              ) : (
                                <input
                                  id={`field-input-${field.id}`}
                                  type={
                                    isDate &&
                                    (!field.currentValue ||
                                      /^\d{4}-\d{2}-\d{2}$/.test(field.currentValue))
                                      ? 'date'
                                      : 'text'
                                  }
                                  value={field.currentValue}
                                  onChange={(e) =>
                                    handleFieldValueChange(field.id, e.target.value)
                                  }
                                  placeholder={`e.g. ${field.exampleAnswer}`}
                                  className={`min-h-[42px] w-full flex-1 rounded-xl border px-3 py-2 text-sm text-indigo-950 focus:border-violet-500 focus:bg-white focus:outline-none transition-all duration-300 ${
                                    isUncertain
                                      ? 'border-rose-400 bg-rose-50/70 ring-1 ring-rose-200 font-medium'
                                      : isRecentlyVoiceFilled
                                        ? 'border-emerald-400 bg-emerald-50/60 ring-1 ring-emerald-200 font-semibold'
                                        : isMissingRequired
                                          ? 'border-amber-300 bg-amber-50/50'
                                          : isFocusedEdit
                                            ? 'border-violet-500 bg-white ring-2 ring-violet-100'
                                            : 'border-slate-200 bg-slate-50'
                                  }`}
                                />
                              )}

                              <button
                                type="button"
                                disabled={voiceFilling}
                                onClick={() => handleToggleFormVoice(field.id)}
                                title={`Speak update for ${field.fieldName} in ${targetLanguage}`}
                                aria-label={`Speak update for ${field.fieldName}`}
                                className={`inline-flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border px-2.5 transition-colors cursor-pointer shrink-0 ${
                                  isThisFieldRecording
                                    ? 'border-rose-600 bg-rose-600 text-white'
                                    : 'border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100'
                                }`}
                              >
                                {isThisFieldRecording ? (
                                  <MicOff className="h-4 w-4" />
                                ) : (
                                  <Mic className="h-4 w-4" />
                                )}
                              </button>
                            </div>

                            {field.mappedProfileKey && (
                              <button
                                type="button"
                                disabled={savingFieldId === field.id}
                                onClick={() =>
                                  handleSaveFieldToProfile(
                                    field.id,
                                    field.mappedProfileKey,
                                    field.currentValue,
                                  )
                                }
                                className="min-h-[42px] rounded-xl border border-violet-200 bg-violet-50 px-3.5 py-2 text-xs font-semibold text-violet-800 hover:bg-violet-100 whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                {savingFieldId === field.id
                                  ? 'Saving...'
                                  : savedFieldId === field.id
                                    ? 'Saved ✓'
                                    : 'Save to Profile'}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Required Supporting Enclosures & Wallet Cross-Check */}
          <div className="rounded-2xl border border-violet-100 bg-white overflow-hidden shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 sm:px-6 py-4">
              <div>
                <h3 className="font-display text-base font-bold text-indigo-950">
                  Required Enclosures (Matched Against Document Wallet)
                </h3>
                <p className="text-xs text-slate-500">
                  Matched live against your cloud Document Wallet · Saved for Offline Access
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('resources')}
                  className="min-h-[36px] text-xs font-semibold text-indigo-950 hover:text-violet-700 hover:underline cursor-pointer"
                >
                  Resize Photo / Sign / PDF
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('wallet')}
                  className="min-h-[36px] text-xs font-semibold text-violet-700 hover:underline cursor-pointer"
                >
                  Open Document Wallet
                </button>
              </div>
            </div>
            {(() => {
              const missing = activeForm.requiredDocuments.filter(
                (doc) => !matchDocInWallet(doc.docName),
              );
              if (missing.length === 0) return null;
              return (
                <div className="flex items-start gap-2.5 border-b border-amber-200 bg-amber-50 px-4 sm:px-6 py-3 text-xs text-amber-950">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <span>
                    <strong>Missing Document Alert:</strong> {missing.length} required item
                    {missing.length === 1 ? '' : 's'} not found in your Wallet ({missing.map((m) => m.docName).join(', ')}).
                  </span>
                </div>
              );
            })()}
            <div className="divide-y divide-slate-200">
              {activeForm.requiredDocuments.map((doc, idx) => {
                const match = matchDocInWallet(doc.docName);
                return (
                  <div
                    key={idx}
                    className="flex flex-col justify-between gap-3 px-4 sm:px-6 py-4 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-indigo-950">
                        {doc.docName}{' '}
                        <span className="text-xs font-normal text-slate-500">
                          · {doc.isMandatory ? 'Mandatory' : 'Optional'} ·{' '}
                          {doc.acceptedFormat}
                        </span>
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600">{doc.purpose}</p>
                    </div>
                    <div className="shrink-0 text-xs font-semibold">
                      {match ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-700">
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          In Wallet ({match.docNumberMasked || 'Stored'})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-amber-700">
                          <AlertCircle className="h-4 w-4 shrink-0" />
                          Missing in Wallet
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* STEP 7: EXPLICIT CONFIRMATION & COMPLETED PDF GENERATION */}
          <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-white via-emerald-50/40 to-violet-50/40 p-5 sm:p-6 shadow-xs space-y-4">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <span className="text-xs font-bold uppercase tracking-wide text-emerald-700">
                  Final Review &amp; PDF Download
                </span>
                <h3 className="font-display text-lg font-bold text-indigo-950">
                  Your form is ready! Download it and submit it through the respective official website or office.
                </h3>
                <p className="text-xs text-slate-600">
                  {filledFieldCount}/{fillableFields.length} fillable fields completed
                  {missingMandatoryFields.length > 0
                    ? ` · ${missingMandatoryFields.length} mandatory field(s) still blank`
                    : ' · All mandatory fields filled'}
                  . {uploadedFile ? 'Preserves your original uploaded PDF/photo alongside filled sections.' : ''}
                </p>
              </div>

              <div className="flex flex-wrap gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowDownloadConfirmModal(true)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-violet-700 whitespace-nowrap cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  <span>Confirm &amp; Download Completed PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadChecklistPdf(activeForm)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                >
                  <FileText className="h-4 w-4" />
                  <span>Export Checklist PDF</span>
                </button>
                {onCreateTrackedRecord && (
                  <button
                    type="button"
                    disabled={savingTracker}
                    onClick={handleSaveFormToTracker}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap cursor-pointer"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>{savingTracker ? 'Saving...' : 'Save to My Applications'}</span>
                  </button>
                )}
              </div>
            </div>

            {pdfDownloadedNotice && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 py-2.5 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>
                  Completed PDF downloaded! Your form is ready! Download it and submit it through the respective official website or office.
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Pre-Download User Confirmation Modal */}
      {showDownloadConfirmModal && activeForm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-pdf-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg rounded-2xl border border-violet-200 bg-white p-6 shadow-xl space-y-4">
            <div className="space-y-1">
              <p className="text-xs font-bold uppercase tracking-wide text-violet-700">
                Confirm Before Generating PDF
              </p>
              <h3
                id="confirm-pdf-title"
                className="font-display text-lg font-bold text-indigo-950"
              >
                Final Review — {activeForm.title}
              </h3>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs text-slate-700">
              <div className="flex justify-between">
                <span>Filled Fields:</span>
                <span className="font-bold text-emerald-700 tabular-nums">
                  {filledFieldCount} / {fillableFields.length}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Missing Mandatory Fields:</span>
                <span
                  className={`font-bold tabular-nums ${
                    missingMandatoryFields.length > 0 ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {missingMandatoryFields.length}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Fields Marked Uncertain:</span>
                <span
                  className={`font-bold tabular-nums ${
                    uncertainFieldList.length > 0 ? 'text-rose-700' : 'text-emerald-700'
                  }`}
                >
                  {uncertainFieldList.length}
                </span>
              </div>
              {uploadedFile && (
                <p className="pt-1 text-[11px] text-violet-800 font-medium">
                  Original file ({uploadedFile.name}) layout and filled values will be combined into the downloaded PDF.
                </p>
              )}
            </div>

            <label className="flex items-start gap-2.5 rounded-xl border border-violet-200 bg-violet-50/60 p-3 text-xs text-indigo-950 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmReviewChecked}
                onChange={(e) => setConfirmReviewChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-violet-600"
              />
              <span>
                I have inspected all populated answers and confirm they are accurate. I understand VoxFormly leaves official-use boxes blank and I must submit this completed form myself on the official portal or office.
              </span>
            </label>

            <div className="flex flex-wrap justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowDownloadConfirmModal(false);
                  previewSplitRef.current?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Back to Edit Fields
              </button>
              <button
                type="button"
                disabled={!confirmReviewChecked || pdfDownloading}
                onClick={() => void executeConfirmedPdfDownload()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-violet-600 px-5 py-2 text-xs font-bold text-white hover:bg-violet-700 disabled:opacity-50 cursor-pointer"
              >
                {pdfDownloading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Generating PDF...</span>
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4" />
                    <span>Generate &amp; Download Completed PDF</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
