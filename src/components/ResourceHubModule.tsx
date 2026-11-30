import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calculator,
  CheckCircle2,
  Download,
  FileCheck2,
  FileImage,
  FilePlus2,
  FolderHeart,
  Image as ImageIcon,
  Lock,
  Plus,
  ShieldCheck,
  Square,
  Trash2,
  Volume2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { getUiStrings } from '../lib/i18n';
import {
  createCustomOfflineChecklist,
  deleteOfflineChecklist,
  downloadOfflineChecklistPdf,
  loadOfflineChecklists,
  savePresetAsOfflineChecklist,
  toggleOfflineChecklistItem,
} from '../lib/offlineChecklists';
import {
  APPLICATION_FEE_PRESETS,
  APP_DOCUMENT_PRESETS,
  EVERGREEN_GUIDES,
  matchDocumentInWallet,
  PROBLEMS_WE_SOLVE,
  type FeeApplicantCategory,
} from '../lib/portalGuidesAndFees';
import {
  buildCompressedMarksheetPdf,
  preparePortalImage,
  triggerBlobDownload,
  type ProcessedImageResult,
  type ProcessedPdfResult,
} from '../lib/portalPrepUtils';
import {
  playVoiceReply,
  stopActiveVoicePlayback,
  unlockVoicePlayback,
} from '../lib/voiceUtils';
import { useVoiceInput } from './VoiceInputProvider';
import type {
  AnalyzedForm,
  DocumentCategory,
  OfflineChecklist,
  SupportedLanguage,
  WalletDocument,
  WorkspaceSection,
} from '../types/voxformly';

export type ResourceHubTab = 'all' | 'prep-tools' | 'calculator' | 'upload-advisor' | 'offline';

interface ResourceHubModuleProps {
  preferredLanguage: SupportedLanguage;
  documents: WalletDocument[];
  analyzedForms: AnalyzedForm[];
  initialTab?: ResourceHubTab;
  onAddWalletDocument: (
    doc: Omit<WalletDocument, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    file?: File | null,
  ) => Promise<void>;
  onNavigate: (section: WorkspaceSection) => void;
}

export const ResourceHubModule: React.FC<ResourceHubModuleProps> = ({
  preferredLanguage,
  documents,
  analyzedForms,
  initialTab = 'all',
  onAddWalletDocument,
  onNavigate,
}) => {
  const t = getUiStrings(preferredLanguage);
  const [activeTab, setActiveTab] = useState<ResourceHubTab>(initialTab);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  // Local-only File Prep Studio State
  const [studioMode, setStudioMode] = useState<'photo-200x230' | 'signature-10kb' | 'marksheet-300kb'>('photo-200x230');
  const [imageWidth, setImageWidth] = useState(200);
  const [imageHeight, setImageHeight] = useState(230);
  const [imageMaxKb, setImageMaxKb] = useState(50);
  const [grayscaleSign, setGrayscaleSign] = useState(false);
  const [processingFile, setProcessingFile] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [imageResult, setImageResult] = useState<ProcessedImageResult | null>(null);
  const [pdfMaxKb, setPdfMaxKb] = useState(300);
  const [pdfResult, setPdfResult] = useState<ProcessedPdfResult | null>(null);
  const [savingToWallet, setSavingToWallet] = useState(false);
  const [savedWalletMsg, setSavedWalletMsg] = useState<string | null>(null);

  // Application Cost Calculator State
  const [selectedFeeId, setSelectedFeeId] = useState<string>(APPLICATION_FEE_PRESETS[0].id);
  const [feeCategory, setFeeCategory] = useState<FeeApplicantCategory>('General / OBC / EWS');
  const [includeServicePrint, setIncludeServicePrint] = useState(true);
  const [customExamName, setCustomExamName] = useState('Custom State / Entrance Exam');
  const [customBaseFee, setCustomBaseFee] = useState(250);
  const [customPortalFee, setCustomPortalFee] = useState(20);

  // "What Should I Upload?" & Missing Document Alert State
  const [selectedDocPresetId, setSelectedDocPresetId] = useState<string>(
    analyzedForms[0] ? `form:${analyzedForms[0].id}` : APP_DOCUMENT_PRESETS[0].id,
  );

  // Offline Checklist State
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [offlineChecklists, setOfflineChecklists] = useState<OfflineChecklist[]>(() =>
    loadOfflineChecklists(),
  );
  const [customListTitle, setCustomListTitle] = useState('');
  const [customListDocs, setCustomListDocs] = useState('');
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const { registerModuleVoiceHandler } = useVoiceInput();

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      stopActiveVoicePlayback();
    };
  }, []);

  useEffect(() => {
    registerModuleVoiceHandler('resources', (result) => {
      const lower = (
        result.officialEnglishTranslation ||
        result.rawTranscript ||
        ''
      ).toLowerCase();
      if (lower.includes('cost') || lower.includes('fee') || lower.includes('calculator')) {
        setActiveTab('calculator');
        return 'Switched to Application Cost Calculator.';
      }
      if (lower.includes('offline') || lower.includes('checklist')) {
        setActiveTab('offline');
        return 'Switched to Offline Checklists.';
      }
      if (lower.includes('upload') || lower.includes('missing')) {
        setActiveTab('upload-advisor');
        return 'Switched to What Should I Upload & Missing Document Alert.';
      }
      if (
        lower.includes('photo') ||
        lower.includes('signature') ||
        lower.includes('marksheet') ||
        lower.includes('resize') ||
        lower.includes('compress')
      ) {
        setActiveTab('prep-tools');
        return 'Switched to Local Photo, Signature & PDF Prep Tools.';
      }
      setActiveTab('all');
      return 'Showing all Resource Hub guides and tools.';
    });
    return () => registerModuleVoiceHandler('resources', null);
  }, [registerModuleVoiceHandler]);

  const handleVoiceReadAloud = async (
    keyId: string,
    englishScript: string,
  ) => {
    unlockVoicePlayback();
    setVoiceError(null);
    if (speakingId === keyId) {
      stopActiveVoicePlayback();
      setSpeakingId(null);
      return;
    }
    setSpeakingId(keyId);
    try {
      let textToSpeak = englishScript;
      if (preferredLanguage !== 'English') {
        try {
          const resp = await fetch('/api/ai/voicesaathi', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              utteranceText: `Translate and summarize clearly as spoken instructions in ${preferredLanguage}: ${englishScript}`,
              preferredLanguage,
            }),
          });
          if (resp.ok) {
            const parsed = (await resp.json()) as { assistantReply?: string };
            if (parsed.assistantReply?.trim()) {
              textToSpeak = parsed.assistantReply.trim();
            }
          }
        } catch {
          // Offline or API limit reached — fallback seamlessly to browser synthesis
        }
      }
      const res = await playVoiceReply(textToSpeak, preferredLanguage, {
        englishFallbackText: englishScript,
        onEnded: () => setSpeakingId((prev) => (prev === keyId ? null : prev)),
      });
      if (!res.played) {
        setSpeakingId(null);
      }
    } catch (err) {
      setSpeakingId(null);
      setVoiceError((err as Error).message);
    }
  };

  const applyStudioPreset = (mode: 'photo-200x230' | 'signature-10kb' | 'marksheet-300kb') => {
    setStudioMode(mode);
    setFileError(null);
    setSavedWalletMsg(null);
    if (mode === 'photo-200x230') {
      setImageWidth(200);
      setImageHeight(230);
      setImageMaxKb(50);
      setGrayscaleSign(false);
    } else if (mode === 'signature-10kb') {
      setImageWidth(140);
      setImageHeight(60);
      setImageMaxKb(10);
      setGrayscaleSign(true);
    } else {
      setPdfMaxKb(300);
    }
  };

  const handleProcessImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProcessingFile(true);
    setFileError(null);
    setSavedWalletMsg(null);
    try {
      const result = await preparePortalImage(file, {
        targetWidth: imageWidth,
        targetHeight: imageHeight,
        maxKb: imageMaxKb,
        grayscaleContrast: grayscaleSign,
        outputBaseName: studioMode === 'signature-10kb' ? 'signature' : 'passport_photo',
      });
      setImageResult(result);
    } catch (err) {
      setFileError((err as Error).message);
    } finally {
      setProcessingFile(false);
      e.target.value = '';
    }
  };

  const handleProcessMarksheetPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setProcessingFile(true);
    setFileError(null);
    setSavedWalletMsg(null);
    try {
      const res = await buildCompressedMarksheetPdf(files, pdfMaxKb);
      setPdfResult(res);
    } catch (err) {
      setFileError((err as Error).message);
    } finally {
      setProcessingFile(false);
      e.target.value = '';
    }
  };

  const handleSavePreparedToWallet = async (
    blob: Blob,
    fileName: string,
    mimeType: string,
    docName: string,
    category: DocumentCategory,
  ) => {
    setSavingToWallet(true);
    setSavedWalletMsg(null);
    setFileError(null);
    try {
      const preparedFile = new File([blob], fileName, { type: mimeType });
      await onAddWalletDocument(
        {
          name: docName,
          category,
          docNumberMasked: `READY-${Math.max(1, Math.round(blob.size / 1024))}KB`,
          issuedBy: 'Prepared On-Device (VoxFormly)',
          issueDate: new Date().toISOString().slice(0, 10),
          expiryDate: null,
          fileType: mimeType,
          fileName,
          fileSizeBytes: blob.size,
          consentApprovedForApps: true,
          notes: `Portal-ready compressed file (${(blob.size / 1024).toFixed(1)} KB).`,
          isDemo: false,
        },
        preparedFile,
      );
      setSavedWalletMsg(`Saved "${docName}" directly to your cloud Document Wallet.`);
    } catch (err) {
      setFileError((err as Error).message);
    } finally {
      setSavingToWallet(false);
    }
  };

  // Cost Calculator Calculations
  const isCustomFee = selectedFeeId === 'custom';
  const activeFeePreset =
    APPLICATION_FEE_PRESETS.find((f) => f.id === selectedFeeId) ||
    APPLICATION_FEE_PRESETS[0];
  const baseOfficialFee = isCustomFee
    ? Math.max(0, customBaseFee)
    : feeCategory === 'General / OBC / EWS'
      ? activeFeePreset.baseFeeGeneral
      : activeFeePreset.baseFeeExempt;
  const portalCharge = isCustomFee
    ? Math.max(0, customPortalFee)
    : activeFeePreset.portalServiceFee;
  const printAndScanCost = includeServicePrint
    ? isCustomFee
      ? 30
      : activeFeePreset.biometricOrPrintEstimate
    : 0;
  const totalPayable = baseOfficialFee + portalCharge + printAndScanCost;
  const feeVoiceSummary = `Cost estimate for ${
    isCustomFee ? customExamName : activeFeePreset.title
  } under ${feeCategory}: Official fee is ${baseOfficialFee} rupees, portal convenience charge is ${portalCharge} rupees, print and scan estimate is ${printAndScanCost} rupees, making a total estimated cost of ${totalPayable} rupees.`;

  // "What Should I Upload?" Selected Requirement Set
  const selectedAnalyzedForm = selectedDocPresetId.startsWith('form:')
    ? analyzedForms.find((f) => `form:${f.id}` === selectedDocPresetId)
    : undefined;
  const selectedDocPreset = selectedAnalyzedForm
    ? {
        id: `form:${selectedAnalyzedForm.id}`,
        title: selectedAnalyzedForm.title,
        authority: selectedAnalyzedForm.issuingAuthority || selectedAnalyzedForm.category,
        category: selectedAnalyzedForm.category,
        requiredDocuments: selectedAnalyzedForm.requiredDocuments || [],
      }
    : APP_DOCUMENT_PRESETS.find((p) => p.id === selectedDocPresetId) ||
      APP_DOCUMENT_PRESETS[0];

  const missingDocumentsList = selectedDocPreset.requiredDocuments.filter(
    (req) => !matchDocumentInWallet(req.docName, documents),
  );

  const handleSavePresetOffline = () => {
    const updated = savePresetAsOfflineChecklist(selectedDocPreset);
    setOfflineChecklists(updated);
    setOfflineNotice(`"${selectedDocPreset.title}" saved locally for offline access.`);
  };

  const handleCreateCustomOfflineChecklist = (e: React.FormEvent) => {
    e.preventDefault();
    const lines = customListDocs
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!customListTitle.trim() || lines.length === 0) return;
    const updated = createCustomOfflineChecklist(
      customListTitle,
      'My Saved Offline Checklist',
      lines.map((docName) => ({
        docName,
        purpose: 'Required for submission',
        isMandatory: true,
        acceptedFormat: 'PDF / JPG',
      })),
    );
    setOfflineChecklists(updated);
    setCustomListTitle('');
    setCustomListDocs('');
    setOfflineNotice('Custom offline checklist saved in browser storage.');
  };

  const TABS: Array<{ id: ResourceHubTab; label: string }> = [
    { id: 'all', label: 'Browse All Resources' },
    { id: 'prep-tools', label: 'Photo, Sign & PDF Fixer' },
    { id: 'upload-advisor', label: 'What Should I Upload?' },
    { id: 'calculator', label: 'Cost Calculator' },
    { id: 'offline', label: `Offline Checklists (${offlineChecklists.length})` },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-violet-100 pb-5 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold text-violet-700">
            On-Device Tools &amp; Guides · {t.defaultLanguageBadge}: {preferredLanguage}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-indigo-950">
            Browse All Resources &amp; Portal Prep Studio
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Prepare Photo 200x230 under 50KB, Signature under 10KB, Marksheet PDF under 300KB,
            calculate fees, check missing documents, and access offline checklists privately on your device.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 text-xs font-semibold">
          <span
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 ${
              isOnline
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            <span>{isOnline ? 'Online · Offline Cache Ready' : 'Offline Mode Active'}</span>
          </span>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap gap-2">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`min-h-[40px] rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === tab.id
                ? 'bg-violet-600 text-white shadow-xs'
                : 'border border-slate-200 bg-white text-slate-700 hover:border-violet-300'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {voiceError && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          {voiceError}
        </div>
      )}

      {/* SECTION 1: THE PROBLEM WE SOLVE + EVERGREEN GUIDES (Visible in 'all') */}
      {activeTab === 'all' && (
        <div className="space-y-8">
          <section className="space-y-3">
            <div>
              <h2 className="font-display text-lg font-bold text-indigo-950">
                The problems we solve
              </h2>
              <p className="text-xs text-slate-600">
                Built around the real friction citizens face on exam, scholarship, and welfare portals.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {PROBLEMS_WE_SOLVE.map((item, idx) => (
                <div
                  key={item.id}
                  className="flex flex-col justify-between rounded-2xl border border-violet-100 bg-white p-5 space-y-3"
                >
                  <div>
                    <span className="font-mono text-[11px] font-semibold text-violet-700 tabular-nums">
                      0{idx + 1}
                    </span>
                    <h3 className="mt-1 font-display text-base font-bold text-indigo-950">
                      {item.title}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      {item.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (item.target === 'resources-photo') {
                        applyStudioPreset('photo-200x230');
                        setActiveTab('prep-tools');
                      } else if (item.target === 'resources-security') {
                        const secEl = document.getElementById('guide-keep-data-secure');
                        secEl?.scrollIntoView({ behavior: 'smooth' });
                      } else if (item.target === 'smart-forms') {
                        onNavigate('smart-forms');
                      } else {
                        onNavigate('wallet');
                      }
                    }}
                    className="self-start text-xs font-semibold text-violet-700 hover:underline cursor-pointer"
                  >
                    {item.actionLabel} &rarr;
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Quick Jump Strip to Built-in Utilities */}
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => setActiveTab('upload-advisor')}
              className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4 text-left hover:border-sky-300 transition-colors cursor-pointer"
            >
              <p className="text-xs font-bold text-sky-900">What Should I Upload?</p>
              <p className="mt-1 text-xs text-slate-600">
                Recommend required documents &amp; detect missing items before deadlines.
              </p>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('calculator')}
              className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-left hover:border-emerald-300 transition-colors cursor-pointer"
            >
              <p className="text-xs font-bold text-emerald-900">Application Cost Calculator</p>
              <p className="mt-1 text-xs text-slate-600">
                Check official fees, female/SC/ST exemptions, and total charges.
              </p>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('offline')}
              className="rounded-2xl border border-violet-200 bg-violet-50/70 p-4 text-left hover:border-violet-300 transition-colors cursor-pointer"
            >
              <p className="text-xs font-bold text-violet-900">Offline Checklist</p>
              <p className="mt-1 text-xs text-slate-600">
                Access saved checklists on your phone even without internet.
              </p>
            </button>
          </section>

          {/* Evergreen Guides & Tool Explainers with Voice Instructions */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-indigo-950">
                  Evergreen Guides &amp; Tool Explainers
                </h2>
                <p className="text-xs text-slate-600">
                  Tap &ldquo;{t.listenBtn}&rdquo; on any guide to hear Voice Instructions in {preferredLanguage}.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {EVERGREEN_GUIDES.map((guide) => {
                const isSpeakingThis = speakingId === guide.id;
                return (
                  <div
                    key={guide.id}
                    id={`guide-${guide.id}`}
                    className="flex flex-col justify-between rounded-2xl border border-violet-100 bg-white p-5 space-y-4"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="font-mono text-[11px] font-semibold text-violet-700">
                            {guide.badge}
                          </span>
                          <h3 className="mt-0.5 font-display text-base font-bold text-indigo-950">
                            {guide.title}
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleVoiceReadAloud(guide.id, guide.voiceScript)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-800 hover:bg-violet-100 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {isSpeakingThis ? (
                            <>
                              <Square className="h-3.5 w-3.5 fill-current" />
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

                      <p className="text-xs font-medium text-slate-700">{guide.summary}</p>
                      <ol className="space-y-1.5 text-xs text-slate-600 list-decimal pl-4">
                        {guide.steps.map((step, i) => (
                          <li key={i} className="leading-relaxed">
                            {step}
                          </li>
                        ))}
                      </ol>
                    </div>

                    {guide.toolTarget && (
                      <div className="border-t border-slate-100 pt-3">
                        <button
                          type="button"
                          onClick={() => {
                            applyStudioPreset(guide.toolTarget!);
                            setActiveTab('prep-tools');
                          }}
                          className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-indigo-950 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-900 cursor-pointer"
                        >
                          <ImageIcon className="h-3.5 w-3.5" />
                          <span>Open {guide.title} Tool</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* SECTION 2: ON-DEVICE PHOTO 200x230, SIGNATURE <10KB, MARKSHEET PDF <300KB */}
      {activeTab === 'prep-tools' && (
        <div className="space-y-5">
          <div className="flex items-start justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-950">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
              <div>
                <p className="font-bold">100% On-Device Private Processing</p>
                <p className="mt-0.5 text-emerald-900">
                  Your passport photo, signature, and marksheets are cropped, resized, and
                  compressed right inside your browser. Nothing is uploaded to unknown third-party servers.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                handleVoiceReadAloud(
                  'prep-voice',
                  EVERGREEN_GUIDES.find((g) => g.toolTarget === studioMode)?.voiceScript ||
                    EVERGREEN_GUIDES[1].voiceScript,
                )
              }
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {speakingId === 'prep-voice' ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>{t.stopVoiceBtn}</span>
                </>
              ) : (
                <>
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>Voice Instructions</span>
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => applyStudioPreset('photo-200x230')}
              className={`min-h-[42px] rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer ${
                studioMode === 'photo-200x230'
                  ? 'bg-violet-600 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:border-violet-300'
              }`}
            >
              Photo 200x230 (&lt; 50 KB)
            </button>
            <button
              type="button"
              onClick={() => applyStudioPreset('signature-10kb')}
              className={`min-h-[42px] rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer ${
                studioMode === 'signature-10kb'
                  ? 'bg-violet-600 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:border-violet-300'
              }`}
            >
              Signature (&lt; 10 KB)
            </button>
            <button
              type="button"
              onClick={() => applyStudioPreset('marksheet-300kb')}
              className={`min-h-[42px] rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer ${
                studioMode === 'marksheet-300kb'
                  ? 'bg-violet-600 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:border-violet-300'
              }`}
            >
              Marksheet PDF (&lt; 300 KB)
            </button>
          </div>

          {fileError && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              {fileError}
            </div>
          )}
          {savedWalletMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{savedWalletMsg}</span>
            </div>
          )}

          {studioMode !== 'marksheet-300kb' ? (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 rounded-2xl border border-violet-100 bg-white p-5">
              <div className="lg:col-span-6 space-y-4">
                <div>
                  <h2 className="font-display text-base font-bold text-indigo-950">
                    {studioMode === 'photo-200x230'
                      ? 'Photo 200x230 under 50KB (Crop -> Resize -> Compress)'
                      : 'Signature under 10KB (Clean Ink Contrast -> Resize -> Compress)'}
                  </h2>
                  <p className="mt-1 text-xs text-slate-600">
                    {studioMode === 'photo-200x230'
                      ? 'Automatically center-crops to 200:230 ratio first, resizes to exact pixels, and searches optimal JPEG quality under 50 KB.'
                      : 'Fits your signature cleanly on pure white background, sharpens dark ink, and compresses cleanly below 10 KB.'}
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">
                      Width (px)
                    </label>
                    <input
                      type="number"
                      min={60}
                      max={1200}
                      value={imageWidth}
                      onChange={(e) => setImageWidth(Number(e.target.value) || 200)}
                      className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-sm tabular-nums text-indigo-950"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">
                      Height (px)
                    </label>
                    <input
                      type="number"
                      min={30}
                      max={1200}
                      value={imageHeight}
                      onChange={(e) => setImageHeight(Number(e.target.value) || 230)}
                      className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-sm tabular-nums text-indigo-950"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">
                      Max Size (KB)
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={500}
                      value={imageMaxKb}
                      onChange={(e) => setImageMaxKb(Number(e.target.value) || 50)}
                      className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-sm tabular-nums text-indigo-950"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={grayscaleSign}
                    onChange={(e) => setGrayscaleSign(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-violet-600"
                  />
                  <span>Clean white paper &amp; high-contrast ink (best for signatures)</span>
                </label>

                <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-violet-300 bg-violet-50/50 px-4 py-6 text-center hover:border-violet-500 transition-colors">
                  <FileImage className="h-7 w-7 text-violet-600" />
                  <span className="mt-2 text-xs font-semibold text-indigo-950">
                    {processingFile
                      ? 'Resizing & compressing locally...'
                      : 'Choose JPG, PNG, or WebP from your device'}
                  </span>
                  <span className="mt-0.5 text-[11px] text-slate-500">
                    Outputs exact {imageWidth}×{imageHeight} px JPG &le; {imageMaxKb} KB
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleProcessImageFile}
                    className="sr-only"
                  />
                </label>
              </div>

              <div className="lg:col-span-6 flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50 p-4">
                {imageResult ? (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-emerald-700">
                        {imageResult.metTarget
                          ? 'Portal-Ready Output Verified'
                          : 'Closest Minimum Size Reached'}
                      </span>
                      <span className="font-mono font-semibold text-indigo-950 tabular-nums">
                        {imageResult.width}×{imageResult.height} px ·{' '}
                        {(imageResult.sizeBytes / 1024).toFixed(1)} KB
                      </span>
                    </div>

                    <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white p-4">
                      <img
                        src={imageResult.dataUrl}
                        alt="Processed portal image preview"
                        className="max-h-56 w-auto rounded border border-slate-200 object-contain"
                      />
                    </div>

                    <p className="font-mono text-[11px] text-slate-600 tabular-nums">
                      Original: {(imageResult.originalSizeBytes / 1024).toFixed(1)} KB &rarr;
                      Final: {(imageResult.sizeBytes / 1024).toFixed(1)} KB (JPEG quality{' '}
                      {imageResult.qualityUsed}%)
                    </p>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          triggerBlobDownload(imageResult.blob, imageResult.fileName)
                        }
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700 cursor-pointer"
                      >
                        <Download className="h-4 w-4" />
                        <span>Download {imageResult.fileName}</span>
                      </button>

                      <button
                        type="button"
                        disabled={savingToWallet}
                        onClick={() =>
                          handleSavePreparedToWallet(
                            imageResult.blob,
                            imageResult.fileName,
                            'image/jpeg',
                            studioMode === 'signature-10kb'
                              ? 'Portal Signature (<10KB)'
                              : 'Portal Photo (200x230 <50KB)',
                            'Identity',
                          )
                        }
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-violet-200 bg-white px-4 py-2 text-xs font-semibold text-violet-800 hover:bg-violet-50 disabled:opacity-60 cursor-pointer"
                      >
                        <FolderHeart className="h-4 w-4" />
                        <span>{savingToWallet ? 'Saving...' : 'Save to Document Wallet'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center py-10 text-center text-xs text-slate-500">
                    <ImageIcon className="h-8 w-8 text-slate-300" />
                    <p className="mt-2 font-medium text-slate-700">
                      Preview will appear here after selecting an image
                    </p>
                    <p className="mt-0.5">
                      Shows exact pixel dimensions and KB size before downloading.
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 rounded-2xl border border-violet-100 bg-white p-5">
              <div className="lg:col-span-6 space-y-4">
                <div>
                  <h2 className="font-display text-base font-bold text-indigo-950">
                    Marksheet PDF under 300KB (Readable Grades)
                  </h2>
                  <p className="mt-1 text-xs text-slate-600">
                    Select one or more marksheet page photos (JPG/PNG). VoxFormly builds a
                    clean A4 PDF, stepping DPI carefully so subject marks stay readable under {pdfMaxKb} KB.
                  </p>
                </div>

                <div className="max-w-xs">
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Target PDF Limit (KB)
                  </label>
                  <input
                    type="number"
                    min={80}
                    max={2000}
                    value={pdfMaxKb}
                    onChange={(e) => setPdfMaxKb(Number(e.target.value) || 300)}
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-sm tabular-nums text-indigo-950"
                  />
                </div>

                <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-violet-300 bg-violet-50/50 px-4 py-6 text-center hover:border-violet-500 transition-colors">
                  <FilePlus2 className="h-7 w-7 text-violet-600" />
                  <span className="mt-2 text-xs font-semibold text-indigo-950">
                    {processingFile
                      ? 'Building compressed readable PDF...'
                      : 'Select 1 or more Marksheet Photos (JPG / PNG)'}
                  </span>
                  <span className="mt-0.5 text-[11px] text-slate-500">
                    Combines pages into a single A4 PDF strictly &le; {pdfMaxKb} KB
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleProcessMarksheetPdf}
                    className="sr-only"
                  />
                </label>
              </div>

              <div className="lg:col-span-6 flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50 p-4">
                {pdfResult ? (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-emerald-700">
                        {pdfResult.metTarget
                          ? 'PDF Fits Under Portal Limit'
                          : 'Smallest Readable PDF Generated'}
                      </span>
                      <span className="font-mono font-semibold text-indigo-950 tabular-nums">
                        {pdfResult.pageCount} page{pdfResult.pageCount === 1 ? '' : 's'} ·{' '}
                        {(pdfResult.sizeBytes / 1024).toFixed(1)} KB
                      </span>
                    </div>

                    <p className="font-mono text-xs text-slate-600 tabular-nums">
                      Input photos total: {(pdfResult.originalSizeBytes / 1024).toFixed(1)} KB &rarr;
                      Final PDF: {(pdfResult.sizeBytes / 1024).toFixed(1)} KB
                    </p>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          triggerBlobDownload(pdfResult.blob, pdfResult.fileName)
                        }
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700 cursor-pointer"
                      >
                        <Download className="h-4 w-4" />
                        <span>Download {pdfResult.fileName}</span>
                      </button>

                      <button
                        type="button"
                        disabled={savingToWallet}
                        onClick={() =>
                          handleSavePreparedToWallet(
                            pdfResult.blob,
                            pdfResult.fileName,
                            'application/pdf',
                            'Marksheet PDF (<300KB)',
                            'Education',
                          )
                        }
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-violet-200 bg-white px-4 py-2 text-xs font-semibold text-violet-800 hover:bg-violet-50 disabled:opacity-60 cursor-pointer"
                      >
                        <FolderHeart className="h-4 w-4" />
                        <span>{savingToWallet ? 'Saving...' : 'Save to Document Wallet'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center py-10 text-center text-xs text-slate-500">
                    <FileCheck2 className="h-8 w-8 text-slate-300" />
                    <p className="mt-2 font-medium text-slate-700">
                      Select marksheet image(s) to generate a compact PDF
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 3: WHAT SHOULD I UPLOAD? + MISSING DOCUMENT ALERT */}
      {activeTab === 'upload-advisor' && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-violet-100 bg-white p-5 space-y-4">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 className="font-display text-lg font-bold text-indigo-950">
                  What Should I Upload? &amp; Missing Document Alert
                </h2>
                <p className="text-xs text-slate-600">
                  Select an application or analyzed form to see exact required uploads matched live against your Document Wallet.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const listNames = selectedDocPreset.requiredDocuments
                    .map((d) => `${d.docName} (${d.acceptedFormat})`)
                    .join(', ');
                  const missingNames = missingDocumentsList.map((m) => m.docName).join(', ');
                  const msg = missingDocumentsList.length
                    ? `For ${selectedDocPreset.title}, you need: ${listNames}. Alert: you are missing ${missingDocumentsList.length} documents in your wallet: ${missingNames}.`
                    : `For ${selectedDocPreset.title}, all ${selectedDocPreset.requiredDocuments.length} required documents are ready in your wallet.`;
                  void handleVoiceReadAloud('advisor-voice', msg);
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3.5 py-2 text-xs font-semibold text-violet-800 hover:bg-violet-100 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {speakingId === 'advisor-voice' ? (
                  <>
                    <Square className="h-3.5 w-3.5 fill-current" />
                    <span>{t.stopVoiceBtn}</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5" />
                    <span>Voice Instructions</span>
                  </>
                )}
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {analyzedForms.slice(0, 3).map((form) => (
                <button
                  key={form.id}
                  type="button"
                  onClick={() => setSelectedDocPresetId(`form:${form.id}`)}
                  className={`min-h-[38px] rounded-xl px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                    selectedDocPresetId === `form:${form.id}`
                      ? 'bg-violet-600 text-white'
                      : 'border border-violet-200 bg-violet-50 text-violet-800 hover:bg-violet-100'
                  }`}
                >
                  My Form: {form.title}
                </button>
              ))}
              {APP_DOCUMENT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setSelectedDocPresetId(preset.id)}
                  className={`min-h-[38px] rounded-xl px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                    selectedDocPresetId === preset.id
                      ? 'bg-violet-600 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:border-violet-300'
                  }`}
                >
                  {preset.title}
                </button>
              ))}
            </div>

            {/* Missing Document Alert Banner */}
            {missingDocumentsList.length > 0 ? (
              <div className="flex flex-col justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center">
                <div className="flex items-start gap-2.5 text-xs text-amber-950">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                  <div>
                    <p className="font-bold">
                      Missing Document Alert: {missingDocumentsList.length} of{' '}
                      {selectedDocPreset.requiredDocuments.length} items missing from Wallet
                    </p>
                    <p className="mt-0.5 text-amber-900">
                      Missing: {missingDocumentsList.map((m) => m.docName).join(' · ')}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onNavigate('wallet')}
                    className="min-h-[38px] rounded-xl bg-amber-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 whitespace-nowrap cursor-pointer"
                  >
                    Upload Missing Docs
                  </button>
                  <button
                    type="button"
                    onClick={handleSavePresetOffline}
                    className="min-h-[38px] rounded-xl border border-amber-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap cursor-pointer"
                  >
                    Save Offline Checklist
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
                <div className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                  <span>All recommended uploads are present in your Document Wallet.</span>
                </div>
                <button
                  type="button"
                  onClick={handleSavePresetOffline}
                  className="min-h-[36px] rounded-xl border border-emerald-300 bg-white px-3 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                >
                  Save Offline Checklist
                </button>
              </div>
            )}

            <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
              {selectedDocPreset.requiredDocuments.map((doc, idx) => {
                const match = matchDocumentInWallet(doc.docName, documents);
                return (
                  <div
                    key={idx}
                    className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-indigo-950">
                        {doc.docName}{' '}
                        <span className="text-xs font-normal text-slate-500">
                          · {doc.isMandatory ? 'Mandatory' : 'Optional'} · {doc.acceptedFormat}
                        </span>
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600">{doc.purpose}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 text-xs font-semibold">
                      {match ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-700">
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          Ready in Wallet
                        </span>
                      ) : (
                        <>
                          <span className="inline-flex items-center gap-1.5 text-amber-700">
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                            Missing
                          </span>
                          {(doc.docName.toLowerCase().includes('photo') ||
                            doc.docName.toLowerCase().includes('signature') ||
                            doc.docName.toLowerCase().includes('marksheet')) && (
                            <button
                              type="button"
                              onClick={() => {
                                if (doc.docName.toLowerCase().includes('signature')) {
                                  applyStudioPreset('signature-10kb');
                                } else if (doc.docName.toLowerCase().includes('marksheet')) {
                                  applyStudioPreset('marksheet-300kb');
                                } else {
                                  applyStudioPreset('photo-200x230');
                                }
                                setActiveTab('prep-tools');
                              }}
                              className="rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1 text-[11px] font-semibold text-violet-800 hover:bg-violet-100 cursor-pointer"
                            >
                              Prepare Size
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 4: APPLICATION COST CALCULATOR */}
      {activeTab === 'calculator' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 rounded-2xl border border-violet-100 bg-white p-5">
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-indigo-950 flex items-center gap-2">
                  <Calculator className="h-5 w-5 text-violet-600" />
                  <span>Application Cost Calculator</span>
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Estimate official portal fees, category exemptions, and facilitation charges before you apply.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleVoiceReadAloud('cost-voice', feeVoiceSummary)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-800 hover:bg-violet-100 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {speakingId === 'cost-voice' ? (
                  <>
                    <Square className="h-3.5 w-3.5 fill-current" />
                    <span>{t.stopVoiceBtn}</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5" />
                    <span>Voice Summary</span>
                  </>
                )}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Exam / Application Scheme
                </label>
                <select
                  value={selectedFeeId}
                  onChange={(e) => setSelectedFeeId(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
                >
                  {APPLICATION_FEE_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.title}
                    </option>
                  ))}
                  <option value="custom">Custom Application Fee</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Applicant Category / Exemption Group
                </label>
                <select
                  value={feeCategory}
                  onChange={(e) => setFeeCategory(e.target.value as FeeApplicantCategory)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
                >
                  <option value="General / OBC / EWS">General / OBC / EWS</option>
                  <option value="SC / ST / PwD / Female">SC / ST / PwD / Female</option>
                </select>
              </div>
            </div>

            {isCustomFee && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Application Name
                  </label>
                  <input
                    type="text"
                    value={customExamName}
                    onChange={(e) => setCustomExamName(e.target.value)}
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-indigo-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Official Fee (INR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={customBaseFee}
                    onChange={(e) => setCustomBaseFee(Number(e.target.value) || 0)}
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs tabular-nums text-indigo-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Portal / Gateway Fee (INR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={customPortalFee}
                    onChange={(e) => setCustomPortalFee(Number(e.target.value) || 0)}
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs tabular-nums text-indigo-950"
                  />
                </div>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeServicePrint}
                onChange={(e) => setIncludeServicePrint(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-violet-600"
              />
              <span>Include optional acknowledgment printout / photocopy buffer</span>
            </label>

            {!isCustomFee && (
              <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-xs text-sky-900">
                <span className="font-semibold">Category Note ({activeFeePreset.portalName}): </span>
                {activeFeePreset.exemptionNote}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-slate-50 p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <p className="text-xs font-semibold text-slate-500">
                Itemized Cost Breakdown
              </p>
              <div className="space-y-2 text-sm">
                <div className="flex items-center justify-between text-slate-700">
                  <span>Official Application Fee</span>
                  <span className="font-mono font-semibold tabular-nums">
                    ₹{baseOfficialFee.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-700">
                  <span>Portal / Statutory Charge</span>
                  <span className="font-mono font-semibold tabular-nums">
                    ₹{portalCharge.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-700">
                  <span>Print &amp; Document Prep Buffer</span>
                  <span className="font-mono font-semibold tabular-nums">
                    ₹{printAndScanCost.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-4">
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-bold text-indigo-950">
                  Estimated Total Payable
                </span>
                <span className="font-display text-2xl font-extrabold text-violet-700 tabular-nums">
                  ₹{totalPayable.toLocaleString('en-IN')}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                Always verify final fee notification on the official portal before payment.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 5: OFFLINE CHECKLIST MANAGER */}
      {activeTab === 'offline' && (
        <div className="space-y-5">
          {offlineNotice && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
              <span>{offlineNotice}</span>
              <button
                type="button"
                onClick={() => setOfflineNotice(null)}
                className="text-emerald-900 underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Create Custom Offline Checklist */}
          <form
            onSubmit={handleCreateCustomOfflineChecklist}
            className="rounded-2xl border border-violet-100 bg-white p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-indigo-950">
                  Offline Checklists (Available Without Internet)
                </h2>
                <p className="text-xs text-slate-600">
                  Analyzed forms auto-save here locally. You can also save custom checklists to check off when offline.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <input
                type="text"
                value={customListTitle}
                onChange={(e) => setCustomListTitle(e.target.value)}
                placeholder="Checklist title (e.g. College Admission Document Kit)"
                className="sm:col-span-5 min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
              />
              <textarea
                rows={2}
                value={customListDocs}
                onChange={(e) => setCustomListDocs(e.target.value)}
                placeholder="One document per line (e.g. Photo 200x230 under 50KB)"
                className="sm:col-span-5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-indigo-950"
              />
              <button
                type="submit"
                disabled={!customListTitle.trim() || !customListDocs.trim()}
                className="sm:col-span-2 inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-3 py-2 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-50 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Save Offline</span>
              </button>
            </div>
          </form>

          {offlineChecklists.length === 0 ? (
            <div className="rounded-2xl border border-violet-100 bg-white p-8 text-center space-y-3">
              <BookOpen className="mx-auto h-9 w-9 text-violet-400" />
              <p className="font-display text-base font-bold text-indigo-950">
                No offline checklists saved yet
              </p>
              <p className="mx-auto max-w-md text-xs text-slate-600">
                Analyze any form in Fill a Form or save a guide from &ldquo;What Should I Upload?&rdquo; to keep a complete checklist offline on your device.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('upload-advisor')}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700 cursor-pointer"
              >
                Open What Should I Upload?
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {offlineChecklists.map((list) => {
                const doneCount = list.items.filter((i) => i.checked).length;
                return (
                  <div
                    key={list.id}
                    className="rounded-2xl border border-violet-100 bg-white p-5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-violet-700">
                          {list.source} · {doneCount}/{list.items.length} checked
                        </p>
                        <h3 className="mt-0.5 font-display text-base font-bold text-indigo-950 break-words">
                          {list.title}
                        </h3>
                        <p className="text-xs text-slate-500">{list.authority}</p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            handleVoiceReadAloud(
                              `offline_${list.id}`,
                              `Offline checklist for ${list.title}: ${list.items
                                .map((it) => `${it.docName} (${it.checked ? 'ready' : 'pending'})`)
                                .join(', ')}.`,
                            )
                          }
                          title="Read checklist aloud"
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100 cursor-pointer"
                        >
                          {speakingId === `offline_${list.id}` ? (
                            <Square className="h-3.5 w-3.5 fill-current" />
                          ) : (
                            <Volume2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadOfflineChecklistPdf(list)}
                          title="Export offline PDF"
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setOfflineChecklists(deleteOfflineChecklist(list.id))
                          }
                          title="Delete offline checklist"
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      {list.items.map((item) => (
                        <label
                          key={item.id}
                          className="flex items-start gap-2.5 text-xs cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={item.checked}
                            onChange={() =>
                              setOfflineChecklists(
                                toggleOfflineChecklistItem(list.id, item.id),
                              )
                            }
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-violet-600"
                          />
                          <div className="min-w-0">
                            <span
                              className={`font-medium ${
                                item.checked
                                  ? 'line-through text-slate-400'
                                  : 'text-indigo-950'
                              }`}
                            >
                              {item.docName}
                            </span>
                            <span className="ml-1.5 text-[11px] text-slate-500">
                              ({item.acceptedFormat})
                            </span>
                          </div>
                        </label>
                      ))}
                    </div>

                    <div className="flex items-center gap-1.5 pt-1 text-[11px] text-slate-500">
                      <Lock className="h-3 w-3 text-slate-400" />
                      <span>Stored offline on this device</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
