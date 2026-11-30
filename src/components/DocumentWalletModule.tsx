import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FilePlus2,
  FileUp,
  FolderHeart,
  Loader2,
  Lock,
  Mic,
  MicOff,
  Search,
  Sparkles,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import { getUiStrings } from '../lib/i18n';
import {
  APP_DOCUMENT_PRESETS,
  matchDocumentInWallet,
} from '../lib/portalGuidesAndFees';
import {
  playVoiceReply,
  startUnifiedVoiceRecorder,
  stopActiveVoicePlayback,
  unlockVoicePlayback,
  type UnifiedVoiceSession,
} from '../lib/voiceUtils';
import { useVoiceInput } from './VoiceInputProvider';
import type { ResourceHubTab } from './ResourceHubModule';
import type {
  DocumentCategory,
  SupportedLanguage,
  WalletDocument,
} from '../types/voxformly';

interface DocumentWalletModuleProps {
  documents: WalletDocument[];
  preferredLanguage: SupportedLanguage;
  onAddDocument: (
    doc: Omit<WalletDocument, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    file?: File | null,
  ) => Promise<void>;
  onToggleConsent: (id: string, approved: boolean) => Promise<void>;
  onDeleteDocument: (doc: WalletDocument) => Promise<void>;
  onOpenResources?: (tab?: ResourceHubTab) => void;
}

const CATEGORIES: DocumentCategory[] = [
  'Identity',
  'Income',
  'Community / Caste',
  'Residence / Domicile',
  'Education',
  'Bank / Financial',
  'Other',
];

function detectCategoryFromName(fileName: string): DocumentCategory {
  const lower = fileName.toLowerCase();
  if (lower.includes('income')) return 'Income';
  if (lower.includes('community') || lower.includes('caste')) return 'Community / Caste';
  if (lower.includes('aadhaar') || lower.includes('pan') || lower.includes('voter')) {
    return 'Identity';
  }
  if (lower.includes('domicile') || lower.includes('residence')) {
    return 'Residence / Domicile';
  }
  if (lower.includes('mark') || lower.includes('degree') || lower.includes('bonafide')) {
    return 'Education';
  }
  if (lower.includes('bank') || lower.includes('passbook')) return 'Bank / Financial';
  return 'Other';
}

export const DocumentWalletModule: React.FC<DocumentWalletModuleProps> = ({
  documents,
  preferredLanguage,
  onAddDocument,
  onToggleConsent,
  onDeleteDocument,
  onOpenResources,
}) => {
  const t = getUiStrings(preferredLanguage);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | DocumentCategory>('All');
  const [showAddForm, setShowAddForm] = useState(false);
  const [advisorPresetId, setAdvisorPresetId] = useState(APP_DOCUMENT_PRESETS[0].id);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<DocumentCategory>('Income');
  const [docNumberMasked, setDocNumberMasked] = useState('');
  const [issuedBy, setIssuedBy] = useState('');
  const [issueDate, setIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [expiryDate, setExpiryDate] = useState('');
  const [notes, setNotes] = useState('');
  const [consentApprovedForApps, setConsentApprovedForApps] = useState(true);
  const [saving, setSaving] = useState(false);
  const [addingDemo, setAddingDemo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Voice Access inside Document Wallet
  const [voiceTarget, setVoiceTarget] = useState<
    null | 'command' | 'docName' | 'issuedBy'
  >(null);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [liveVoiceText, setLiveVoiceText] = useState('');
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const voiceSessionRef = useRef<UnifiedVoiceSession | null>(null);

  const { registerModuleVoiceHandler } = useVoiceInput();

  useEffect(() => {
    return () => {
      voiceSessionRef.current?.abort();
      stopActiveVoicePlayback();
    };
  }, []);

  useEffect(() => {
    registerModuleVoiceHandler('wallet', async (result) => {
      const english = (
        result.officialEnglishTranslation ||
        result.rawTranscript ||
        ''
      ).trim();
      if (!english) return;
      const lower = english.toLowerCase();

      if (lower.includes('clear search') || lower.includes('show all')) {
        setSearchQuery('');
        setCategoryFilter('All');
        setVoiceNotice('Showing all documents in your Wallet.');
        return 'Showing all documents in your Document Wallet.';
      }
      if (
        lower.startsWith('search ') ||
        lower.startsWith('find ') ||
        lower.startsWith('show ') ||
        lower.startsWith('filter ')
      ) {
        const term = english
          .replace(/^(search|find|show|filter)\s+(for|me|my)?\s*/i, '')
          .trim();
        setSearchQuery(term);
        setVoiceNotice(`Filtered Document Wallet for "${term}".`);
        return `Filtered Document Wallet for "${term}".`;
      }

      setShowAddForm(true);
      setName(english.slice(0, 120));
      setCategory(detectCategoryFromName(english));
      setNotes(`Added via global Voice Assistant (${preferredLanguage}): ${english}`);
      setVoiceNotice(
        `Prepared certificate upload from voice: "${english}". Attach PDF/image and tap Save.`,
      );
      return `Opened certificate upload form pre-filled with "${english}".`;
    });
    return () => registerModuleVoiceHandler('wallet', null);
  }, [preferredLanguage, registerModuleVoiceHandler]);

  const handleToggleSpeak = async (id: string, text: string) => {
    unlockVoicePlayback();
    if (speakingId === id) {
      stopActiveVoicePlayback();
      setSpeakingId(null);
      return;
    }
    setSpeakingId(id);
    try {
      await playVoiceReply(text, preferredLanguage, {
        onEnded: () => setSpeakingId((cur) => (cur === id ? null : cur)),
      });
    } catch {
      setSpeakingId(null);
    }
  };

  const handleToggleWalletVoice = async (
    target: 'command' | 'docName' | 'issuedBy',
  ) => {
    unlockVoicePlayback();
    setError(null);
    setVoiceNotice(null);

    if (voiceTarget !== null && voiceSessionRef.current) {
      voiceSessionRef.current.stop();
      setVoiceTarget(null);
      return;
    }

    setLiveVoiceText('');
    try {
      const session = await startUnifiedVoiceRecorder({
        language: preferredLanguage,
        onLiveTranscript: (txt) => setLiveVoiceText(txt),
        onError: (msg) => {
          setVoiceTarget(null);
          setError(msg);
        },
        onComplete: async (capture) => {
          setVoiceTarget(null);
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
              throw new Error(data.error || 'Could not process voice input.');
            }
            const english = (
              data.officialEnglishTranslation ||
              data.rawTranscript ||
              ''
            ).trim();
            const lower = english.toLowerCase();

            if (target === 'docName') {
              if (english) {
                setName(english);
                setCategory(detectCategoryFromName(english));
              }
              setVoiceNotice(`Document name filled by voice: "${english}"`);
            } else if (target === 'issuedBy') {
              if (english) setIssuedBy(english);
              setVoiceNotice(`Issuing authority filled by voice: "${english}"`);
            } else {
              // Smart Wallet Command: Search vs Add Document
              if (
                lower.startsWith('search ') ||
                lower.startsWith('find ') ||
                lower.startsWith('show ') ||
                lower.startsWith('filter ')
              ) {
                const term = english
                  .replace(/^(search|find|show|filter)\s+(for|me|my)?\s*/i, '')
                  .trim();
                setSearchQuery(term);
                setVoiceNotice(`Searching Document Wallet for "${term}".`);
                await handleToggleSpeak(
                  'wallet-cmd-reply',
                  `Showing documents matching ${term}`,
                );
              } else if (lower.includes('clear search') || lower.includes('show all')) {
                setSearchQuery('');
                setCategoryFilter('All');
                setVoiceNotice('Showing all documents in your Wallet.');
              } else {
                // Pre-fill Upload Certificate form from spoken details
                setShowAddForm(true);
                if (english) {
                  setName(english.slice(0, 120));
                  setCategory(detectCategoryFromName(english));
                  setNotes(`Added via voice (${preferredLanguage}): ${english}`);
                }
                setVoiceNotice(
                  `Prepared new certificate upload from voice: "${english}". Attach your PDF/image and tap Save.`,
                );
                if (data.readBackConfirmation) {
                  await handleToggleSpeak(
                    'wallet-cmd-reply',
                    data.readBackConfirmation,
                  );
                }
              }
            }
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setVoiceBusy(false);
          }
        },
      });
      voiceSessionRef.current = session;
      setVoiceTarget(target);
    } catch (err) {
      setVoiceTarget(null);
      setError((err as Error).message);
    }
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    if (file.size > 15 * 1024 * 1024) {
      setError('File exceeds 15 MB limit. Please upload a smaller PDF or image.');
      return;
    }
    setSelectedFile(file);
    const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
    if (!name.trim()) setName(cleanName);
    setCategory(detectCategoryFromName(file.name));
  };

  const handleSubmitNew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await onAddDocument(
        {
          name: name.trim(),
          category,
          docNumberMasked: docNumberMasked.trim() || 'SELF-UPLOADED',
          issuedBy: issuedBy.trim() || 'Authorized Issuing Office',
          issueDate,
          expiryDate: expiryDate.trim() || null,
          fileType: selectedFile?.type || 'application/pdf',
          fileName: selectedFile?.name || '',
          fileSizeBytes: selectedFile?.size || 0,
          consentApprovedForApps,
          notes: notes.trim() || 'Uploaded to your private cloud Document Wallet.',
          isDemo: false,
        },
        selectedFile,
      );
      setSelectedFile(null);
      setName('');
      setDocNumberMasked('');
      setIssuedBy('');
      setExpiryDate('');
      setNotes('');
      setShowAddForm(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not upload document. Please verify your connection and try again.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleAddDemoSample = async () => {
    setAddingDemo(true);
    setError(null);
    try {
      await onAddDocument({
        name: 'Sample Annual Income Certificate (Demo)',
        category: 'Income',
        docNumberMasked: 'DEMO-INC-2026-0001',
        issuedBy: 'Sample Revenue Office',
        issueDate: '2026-05-01',
        expiryDate: '2027-04-30',
        fileType: 'application/pdf',
        fileName: '',
        fileSizeBytes: 0,
        consentApprovedForApps: false,
        notes: 'Clearly-labeled demo example record for testing checklists. Replace with your real certificate.',
        isDemo: true,
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAddingDemo(false);
    }
  };

  const filteredDocs = documents.filter((doc) => {
    const matchesCat = categoryFilter === 'All' || doc.category === categoryFilter;
    const matchesQuery =
      !searchQuery.trim() ||
      doc.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      doc.docNumberMasked.toLowerCase().includes(searchQuery.toLowerCase()) ||
      doc.issuedBy.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCat && matchesQuery;
  });

  const isExpiringSoon = (expiry: string | null) => {
    if (!expiry) return false;
    const diff = (new Date(expiry).getTime() - Date.now()) / (1000 * 60 * 60 * 24);
    return diff <= 45;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-violet-100 pb-5 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold text-violet-700">
            {t.cardDocsTitle} · {t.defaultLanguageBadge}: {preferredLanguage}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-indigo-950">
            {t.walletTitle}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {t.cardDocsDesc}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={voiceBusy}
            onClick={() => handleToggleWalletVoice('command')}
            className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-white whitespace-nowrap cursor-pointer ${
              voiceTarget === 'command'
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-indigo-950 hover:bg-indigo-900'
            }`}
          >
            {voiceBusy && voiceTarget === null ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Processing Voice...</span>
              </>
            ) : voiceTarget === 'command' ? (
              <>
                <MicOff className="h-4 w-4" />
                <span>Stop Listening</span>
              </>
            ) : (
              <>
                <Mic className="h-4 w-4" />
                <span>Speak to Search / Add ({preferredLanguage})</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              const summary =
                documents.length === 0
                  ? 'Your Document Wallet is currently empty. Tap Upload Certificate or speak the name of your document to add it.'
                  : `You have ${documents.length} documents saved in your Wallet: ${documents
                      .slice(0, 5)
                      .map((d) => `${d.name} (${d.category})`)
                      .join(', ')}.`;
              void handleToggleSpeak('wallet-header-read', summary);
            }}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 whitespace-nowrap cursor-pointer"
          >
            {speakingId === 'wallet-header-read' ? (
              <Square className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
            <span>{speakingId === 'wallet-header-read' ? t.stopVoiceBtn : 'Voice Summary'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FilePlus2 className="h-4 w-4" />
            <span>{showAddForm ? 'Close Upload Form' : t.walletUploadBtn}</span>
          </button>
        </div>
      </div>

      {voiceTarget !== null && (
        <div className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-xs text-indigo-950">
          <span className="font-bold text-rose-600">● Listening ({preferredLanguage}): </span>
          <span>
            {liveVoiceText ||
              'Say "Search Income Certificate" or speak the certificate name you want to add...'}
          </span>
        </div>
      )}

      {voiceNotice && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          <span>{voiceNotice}</span>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {/* What Should I Upload? + Missing Document Alert + On-Device Size Fixer */}
      {(() => {
        const preset =
          APP_DOCUMENT_PRESETS.find((p) => p.id === advisorPresetId) ||
          APP_DOCUMENT_PRESETS[0];
        const missing = preset.requiredDocuments.filter(
          (req) => !matchDocumentInWallet(req.docName, documents),
        );
        return (
          <div className="rounded-2xl border border-violet-100 bg-white p-4 sm:p-5 space-y-3">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 className="font-display text-sm font-bold text-indigo-950">
                  What Should I Upload? &amp; Missing Document Check
                </h2>
                <p className="text-xs text-slate-500">
                  Check required uploads for an exam or scheme against your Wallet before applying.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Choose application checklist"
                  value={advisorPresetId}
                  onChange={(e) => setAdvisorPresetId(e.target.value)}
                  className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-indigo-950 cursor-pointer"
                >
                  {APP_DOCUMENT_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    const spoken =
                      missing.length > 0
                        ? `For ${preset.title}, ${missing.length} documents are missing from your Wallet: ${missing.map((m) => m.docName).join(', ')}.`
                        : `All ${preset.requiredDocuments.length} required documents for ${preset.title} are already stored in your Wallet.`;
                    void handleToggleSpeak('wallet-advisor-read', spoken);
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 whitespace-nowrap cursor-pointer"
                >
                  {speakingId === 'wallet-advisor-read' ? (
                    <Square className="h-3 w-3 fill-current" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" />
                  )}
                  <span>{speakingId === 'wallet-advisor-read' ? t.stopVoiceBtn : t.listenBtn}</span>
                </button>
                {onOpenResources && (
                  <button
                    type="button"
                    onClick={() => onOpenResources('prep-tools')}
                    className="min-h-[38px] rounded-xl border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-800 hover:bg-violet-100 whitespace-nowrap cursor-pointer"
                  >
                    Fix Photo / Sign / PDF Size
                  </button>
                )}
              </div>
            </div>

            {missing.length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <span>
                    <strong>Missing Document Alert:</strong> {missing.length} of{' '}
                    {preset.requiredDocuments.length} missing —{' '}
                    {missing.map((m) => m.docName).join(' · ')}
                  </span>
                </div>
                {onOpenResources && (
                  <button
                    type="button"
                    onClick={() => onOpenResources('upload-advisor')}
                    className="font-semibold text-amber-900 underline cursor-pointer shrink-0"
                  >
                    View Full Checklist
                  </button>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>All {preset.requiredDocuments.length} documents for {preset.title} are in your Wallet.</span>
              </div>
            )}
          </div>
        );
      })()}

      {/* Upload Form */}
      {showAddForm && (
        <form
          onSubmit={handleSubmitNew}
          className="rounded-2xl border border-violet-100 bg-white p-4 sm:p-6 space-y-4 shadow-xs"
        >
          <h2 className="font-display text-base font-bold text-indigo-950">
            Upload Certificate to Cloud Wallet
          </h2>

          <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-violet-300 bg-violet-50/40 px-4 py-5 text-center hover:border-violet-500 transition-colors">
            <FileUp className="h-6 w-6 text-violet-600" />
            <span className="mt-2 text-xs font-semibold text-indigo-950 break-all">
              {selectedFile
                ? `Attached: ${selectedFile.name} (${Math.round(selectedFile.size / 1024)} KB)`
                : 'Tap to choose PDF, PNG, or JPG file from your device'}
            </span>
            <span className="mt-0.5 text-[11px] text-slate-500">
              Stored privately in your Google-authenticated cloud bucket
            </span>
            <input
              type="file"
              accept=".pdf,image/*"
              onChange={handleFilePick}
              className="sr-only"
            />
          </label>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Document Name *
              </label>
              <div className="mt-1 flex gap-1.5">
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Income Certificate 2026"
                  className="min-h-[42px] w-full flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
                />
                <button
                  type="button"
                  onClick={() => handleToggleWalletVoice('docName')}
                  title="Speak document name"
                  aria-label="Speak document name"
                  className={`inline-flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border cursor-pointer shrink-0 ${
                    voiceTarget === 'docName'
                      ? 'border-rose-600 bg-rose-600 text-white'
                      : 'border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100'
                  }`}
                >
                  {voiceTarget === 'docName' ? (
                    <MicOff className="h-4 w-4" />
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as DocumentCategory)}
                className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Masked Certificate / Reference No.
              </label>
              <input
                type="text"
                value={docNumberMasked}
                onChange={(e) => setDocNumberMasked(e.target.value)}
                placeholder="e.g. TN-INC-2026-XXXX"
                className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm text-indigo-950"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Issuing Authority
              </label>
              <div className="mt-1 flex gap-1.5">
                <input
                  type="text"
                  value={issuedBy}
                  onChange={(e) => setIssuedBy(e.target.value)}
                  placeholder="e.g. Revenue Tahsildar Office"
                  className="min-h-[42px] w-full flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
                />
                <button
                  type="button"
                  onClick={() => handleToggleWalletVoice('issuedBy')}
                  title="Speak issuing authority"
                  aria-label="Speak issuing authority"
                  className={`inline-flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border cursor-pointer shrink-0 ${
                    voiceTarget === 'issuedBy'
                      ? 'border-rose-600 bg-rose-600 text-white'
                      : 'border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100'
                  }`}
                >
                  {voiceTarget === 'issuedBy' ? (
                    <MicOff className="h-4 w-4" />
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Issue Date
              </label>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Expiry Date (optional)
              </label>
              <input
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional notes..."
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
            />
          </div>

          <div className="flex flex-col justify-between gap-4 border-t border-slate-200 pt-4 sm:flex-row sm:items-center">
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={consentApprovedForApps}
                onChange={(e) => setConsentApprovedForApps(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-violet-600"
              />
              <span>Approve reuse of this certificate for active applications</span>
            </label>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] rounded-xl bg-violet-600 px-5 py-2 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {saving ? 'Uploading to Cloud...' : 'Save to Document Wallet'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Category Filter */}
      {documents.length > 0 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search certificates or reference IDs..."
              className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-sm text-indigo-950"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['All', ...CATEGORIES] as Array<'All' | DocumentCategory>).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`min-h-[36px] rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  categoryFilter === cat
                    ? 'bg-violet-600 text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:text-indigo-950'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Document List / Empty State */}
      {filteredDocs.length === 0 ? (
        <div className="rounded-2xl border border-violet-100 bg-white p-8 sm:p-10 text-center space-y-4">
          <FolderHeart className="mx-auto h-10 w-10 text-violet-400" />
          <div>
            <p className="font-display text-base font-bold text-indigo-950">
              {documents.length === 0
                ? 'Your Document Wallet is empty'
                : 'No matching certificates found'}
            </p>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
              {documents.length === 0
                ? 'Upload your own PDF or photo certificates so Smart Form Assistant can check what you already have.'
                : 'Try clearing your search or category filter.'}
            </p>
          </div>
          {documents.length === 0 && (
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => setShowAddForm(true)}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700 cursor-pointer"
              >
                <FilePlus2 className="h-4 w-4" />
                Upload First Certificate
              </button>
              <button
                type="button"
                disabled={addingDemo}
                onClick={handleAddDemoSample}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <Sparkles className="h-4 w-4 text-amber-600" />
                {addingDemo ? 'Adding...' : 'Add Clearly-Labelled Demo Sample'}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filteredDocs.map((doc) => {
            const expiring = isExpiringSoon(doc.expiryDate);
            return (
              <div
                key={doc.id}
                className="flex flex-col justify-between rounded-2xl border border-violet-100 bg-white p-4 sm:p-5 shadow-xs"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xs text-slate-500">
                          {doc.category} · {doc.issuedBy}
                        </p>
                        {doc.isDemo && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                            DEMO EXAMPLE
                          </span>
                        )}
                      </div>
                      <h3 className="mt-1 font-display text-base font-bold text-indigo-950 break-words">
                        {doc.name}
                      </h3>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          handleToggleSpeak(
                            `doc-${doc.id}`,
                            `${doc.name}. Category ${doc.category}. Issued by ${doc.issuedBy}. Reference ${doc.docNumberMasked}. ${doc.expiryDate ? `Expires on ${doc.expiryDate}.` : 'Permanent validity.'} ${doc.consentApprovedForApps ? 'Approved for applications.' : 'Approval required before sharing.'}`,
                          )
                        }
                        title="Listen to document details"
                        aria-label={`Listen to ${doc.name}`}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg p-1.5 text-sky-700 hover:bg-sky-50 transition-colors cursor-pointer"
                      >
                        {speakingId === `doc-${doc.id}` ? (
                          <Square className="h-3.5 w-3.5 fill-current" />
                        ) : (
                          <Volume2 className="h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteDocument(doc)}
                        title="Delete document permanently"
                        aria-label={`Delete ${doc.name}`}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                    <span className="font-mono font-medium text-indigo-950 tabular-nums">
                      Ref: {doc.docNumberMasked}
                    </span>
                    <span className="font-mono tabular-nums">
                      Issued: {doc.issueDate}
                    </span>
                    <span
                      className={`font-mono tabular-nums ${
                        expiring ? 'font-semibold text-amber-700' : ''
                      }`}
                    >
                      {doc.expiryDate ? `Expires: ${doc.expiryDate}` : 'Permanent'}
                    </span>
                  </div>

                  {expiring && (
                    <div className="mt-3 flex items-center gap-2 text-xs font-medium text-amber-800">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                      <span>Expiring soon — renew before upcoming submissions</span>
                    </div>
                  )}

                  <p className="mt-2.5 text-xs text-slate-600">{doc.notes}</p>

                  {doc.downloadUrl && (
                    <a
                      href={doc.downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-violet-700 hover:underline"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open Stored File ({doc.fileName || 'Document'})
                    </a>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                    <Lock className="h-3.5 w-3.5 text-slate-400" />
                    Private Cloud Storage
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onToggleConsent(doc.id, !doc.consentApprovedForApps)
                    }
                    className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      doc.consentApprovedForApps
                        ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {doc.consentApprovedForApps
                      ? 'Reuse Approved'
                      : 'Approval Required'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
