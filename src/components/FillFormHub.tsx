import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  FileSearch,
  Loader2,
  Mic,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Users,
  Zap,
} from 'lucide-react';
import { resolveApplicantProfileWithPrivacy } from '../lib/alertsAndFamily';
import { buildProfileSchemaWithValues } from '../lib/formSchemaMapper';
import { getUiStrings } from '../lib/i18n';
import type {
  AnalyzedForm,
  ApplicantProfile,
  FamilyMemberProfile,
  ServiceCategory,
  SupportedLanguage,
  TrackedApplication,
  WalletDocument,
  WorkspaceSection,
} from '../types/voxformly';
import { PortalAutofillModule } from './PortalAutofillModule';
import { SmartFormAssistant } from './SmartFormAssistant';
import { useVoiceInput } from './VoiceInputProvider';

interface FillFormHubProps {
  profile: ApplicantProfile;
  familyMembers: FamilyMemberProfile[];
  selectedFamilyMemberId: string | null;
  onSelectFamilyMember: (id: string | null) => void;
  documents: WalletDocument[];
  analyzedForms: AnalyzedForm[];
  initialCategory?: ServiceCategory;
  initialTab?: 'understand' | 'autofill';
  entryActionTrigger?: { mode: 'new' | 'upload'; nonce: number } | null;
  onChangeLanguage: (lang: SupportedLanguage) => void;
  onSaveAnalyzedForm: (
    form: Omit<AnalyzedForm, 'id' | 'ownerId' | 'createdAt'>,
  ) => Promise<void>;
  onUpdateProfileField: (key: keyof ApplicantProfile, value: string) => Promise<void>;
  onCreateTrackedRecord: (
    app: Omit<TrackedApplication, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  ) => Promise<void>;
  onNavigate: (section: WorkspaceSection) => void;
}

function formatTimer(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const FillFormHub: React.FC<FillFormHubProps> = ({
  profile,
  familyMembers,
  selectedFamilyMemberId,
  onSelectFamilyMember,
  documents,
  analyzedForms,
  initialCategory,
  initialTab = 'understand',
  entryActionTrigger,
  onChangeLanguage,
  onSaveAnalyzedForm,
  onUpdateProfileField,
  onCreateTrackedRecord,
  onNavigate,
}) => {
  const [activeTab, setActiveTab] = useState<'understand' | 'autofill'>(initialTab);
  const [hubQuickInput, setHubQuickInput] = useState('');
  const [hubSchemaNotice, setHubSchemaNotice] = useState<string | null>(null);
  const t = getUiStrings(profile.preferredLanguage);

  const {
    voiceMode,
    setVoiceMode,
    activeFormSchemaMeta,
    isListening,
    isProcessing,
    liveTranscript,
    waveformLevels,
    recordingSeconds,
    lastOneShotResult,
    voiceError,
    toggleOneShotVoice,
    submitOneShotText,
    registerFormSchema,
  } = useVoiceInput();

  useEffect(() => {
    if (entryActionTrigger) {
      setActiveTab('understand');
    }
  }, [entryActionTrigger]);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const activeMember =
    familyMembers.find((m) => m.id === selectedFamilyMemberId) ?? null;
  const effectiveProfile = resolveApplicantProfileWithPrivacy(profile, activeMember);

  const profileSchemaFields = useMemo(
    () => buildProfileSchemaWithValues(effectiveProfile),
    [effectiveProfile],
  );

  // When on Portal Autofill tab, register the 17-field Applicant Profile schema
  // so One-Shot voice mode programmatically populates profile & Chrome Extension JSON.
  useEffect(() => {
    if (activeTab !== 'autofill') return;

    registerFormSchema({
      formId: 'portal_autofill_profile_schema',
      formTitle: `Portal Autofill Profile (${effectiveProfile.fullName})`,
      fields: profileSchemaFields,
      autoSaveProfile: false,
      onApplySchemaMapping: async (mapping) => {
        const entries = Object.entries(mapping.profileUpdates) as Array<
          [keyof ApplicantProfile, string]
        >;
        for (const [key, val] of entries) {
          if (val) {
            await onUpdateProfileField(key, val);
          }
        }
        setHubSchemaNotice(
          entries.length > 0
            ? `Programmatically mapped ${entries.length} spoken token${entries.length === 1 ? '' : 's'} into your Portal Autofill profile schema.`
            : 'No matching profile tokens found. Try speaking your name, DOB, phone, address, income, or IFSC.',
        );
      },
    });

    return () => {
      registerFormSchema(null);
    };
  }, [
    activeTab,
    effectiveProfile.fullName,
    onUpdateProfileField,
    profileSchemaFields,
    registerFormSchema,
  ]);

  const handleHubOneShotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const txt = hubQuickInput.trim();
    if (!txt || isProcessing) return;
    setHubQuickInput('');
    await submitOneShotText(txt);
  };

  return (
    <div className="space-y-6">
      {/* Friendly Unified Header & Mobile-Safe Tab Toggle */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-violet-100 bg-white p-4 sm:p-5 shadow-xs lg:flex-row lg:items-center">
        <div className="min-w-0">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-indigo-950">
            {t.cardFillFormTitle}
          </h1>
          <p className="mt-0.5 text-xs sm:text-sm text-slate-600">
            {t.cardFillFormDesc}
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 rounded-xl bg-violet-50 p-1.5 border border-violet-100 self-start lg:self-auto">
          <button
            type="button"
            onClick={() => setActiveTab('understand')}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'understand'
                ? 'bg-violet-600 text-white shadow-xs'
                : 'text-slate-700 hover:text-violet-800'
            }`}
          >
            <FileSearch className="h-3.5 w-3.5 shrink-0" />
            <span>{t.tabUnderstandForm}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('autofill')}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'autofill'
                ? 'bg-violet-600 text-white shadow-xs'
                : 'text-slate-700 hover:text-violet-800'
            }`}
          >
            <Zap className="h-3.5 w-3.5 shrink-0" />
            <span>{t.tabAutofillPortal}</span>
          </button>
        </div>
      </div>

      {/* Family Profile Quick Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-violet-100 bg-white px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-950">
            <Users className="h-4 w-4 text-violet-600" />
            <span>Filling For:</span>
          </span>
          <select
            aria-label="Choose active family profile"
            value={selectedFamilyMemberId || ''}
            onChange={(e) => onSelectFamilyMember(e.target.value || null)}
            className="min-h-[36px] rounded-xl border border-violet-200 bg-violet-50/60 px-3 py-1.5 text-xs font-semibold text-indigo-950 cursor-pointer"
          >
            <option value="">Primary Profile ({profile.fullName})</option>
            {familyMembers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.relationship}: {m.fullName}
              </option>
            ))}
          </select>
          {activeMember && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              {activeMember.hideSensitiveIds ? 'IDs Masked' : 'Full ID'} ·{' '}
              {activeMember.shareFinancialDetails ? 'Financial Shared' : 'Financial Locked'}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => onNavigate('profile')}
          className="text-xs font-semibold text-violet-700 hover:underline cursor-pointer"
        >
          Manage Family Profiles &amp; Privacy
        </button>
      </div>

      {/* Unified Continuous One-Shot Voice Mode Bar (Synced with VoiceInputProvider) */}
      <div className="rounded-2xl border border-violet-200 bg-gradient-to-r from-violet-50/90 via-white to-sky-50/80 p-4 shadow-xs space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-violet-100 px-2.5 py-1 text-[11px] font-bold text-violet-800">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Continuous One-Shot Voice Mode</span>
              </span>
              {activeFormSchemaMeta && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 truncate max-w-full">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    Schema Linked: {activeFormSchemaMeta.formTitle} (
                    {activeFormSchemaMeta.filledCount}/{activeFormSchemaMeta.fillableCount})
                  </span>
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600">
              Dictate all answers in a single flow — AI extracts structured tokens and maps them programmatically to{' '}
              {activeFormSchemaMeta ? activeFormSchemaMeta.formTitle : 'the active form schema'}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex rounded-xl border border-violet-200 bg-white p-1 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setVoiceMode('one-shot')}
                className={`rounded-lg px-2.5 py-1 transition-colors cursor-pointer ${
                  voiceMode === 'one-shot'
                    ? 'bg-violet-600 text-white'
                    : 'text-slate-600 hover:text-violet-800'
                }`}
              >
                One-Shot Fill
              </button>
              <button
                type="button"
                onClick={() => setVoiceMode('command')}
                className={`rounded-lg px-2.5 py-1 transition-colors cursor-pointer ${
                  voiceMode === 'command'
                    ? 'bg-indigo-950 text-white'
                    : 'text-slate-600 hover:text-indigo-950'
                }`}
              >
                Command Mode
              </button>
            </div>

            <button
              type="button"
              disabled={isProcessing || !activeFormSchemaMeta}
              onClick={() => void toggleOneShotVoice()}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-xs transition-colors cursor-pointer disabled:opacity-50 ${
                isListening
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-violet-600 hover:bg-violet-700'
              }`}
            >
              {isProcessing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Mapping Schema...</span>
                </>
              ) : isListening ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>Stop &amp; Map ({formatTimer(recordingSeconds)})</span>
                </>
              ) : (
                <>
                  <Mic className="h-3.5 w-3.5" />
                  <span>Start One-Shot Dictation</span>
                </>
              )}
            </button>
          </div>
        </div>

        {isListening && (
          <div className="space-y-2 rounded-xl border border-rose-200 bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-rose-600">
                ● Continuous One-Shot Stream ({profile.preferredLanguage}) ·{' '}
                {formatTimer(recordingSeconds)}
              </span>
              {waveformLevels.length > 0 && (
                <div
                  aria-label="One-Shot live waveform"
                  className="flex h-6 items-center gap-1"
                >
                  {waveformLevels.slice(0, 16).map((lvl, idx) => (
                    <span
                      key={idx}
                      className="w-1 rounded-full bg-violet-600 transition-all duration-75"
                      style={{ height: `${Math.round(4 + lvl * 18)}px` }}
                    />
                  ))}
                </div>
              )}
            </div>
            <p className="text-xs text-indigo-950">
              {liveTranscript ||
                'Speak all your answers continuously (name, DOB, guardian, mobile, address, income, bank IFSC)...'}
            </p>
          </div>
        )}

        {activeTab === 'autofill' && (
          <div className="space-y-2 pt-1">
            <form onSubmit={handleHubOneShotSubmit} className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={hubQuickInput}
                onChange={(e) => setHubQuickInput(e.target.value)}
                placeholder={`Or dictate/type all profile details in ${profile.preferredLanguage} to map to Portal Autofill schema...`}
                className="min-h-[40px] flex-1 rounded-xl border border-violet-200 bg-white px-3 py-1.5 text-xs text-indigo-950 focus:border-violet-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isProcessing || !hubQuickInput.trim()}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-indigo-950 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-900 disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Map to Profile Schema</span>
              </button>
            </form>

            {hubSchemaNotice && (
              <p className="text-xs font-semibold text-emerald-800">{hubSchemaNotice}</p>
            )}

            {lastOneShotResult &&
              lastOneShotResult.formId === 'portal_autofill_profile_schema' &&
              lastOneShotResult.extractedKeyValues.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {lastOneShotResult.extractedKeyValues.map((kv, idx) => (
                    <span
                      key={idx}
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-900"
                    >
                      {kv.label}: {kv.value}
                    </span>
                  ))}
                </div>
              )}
          </div>
        )}

        {voiceError && (
          <p className="text-xs font-medium text-red-700">{voiceError}</p>
        )}
      </div>

      {activeTab === 'understand' ? (
        <SmartFormAssistant
          profile={effectiveProfile}
          documents={documents}
          analyzedForms={analyzedForms}
          initialCategory={initialCategory}
          entryActionTrigger={entryActionTrigger}
          onChangeLanguage={onChangeLanguage}
          onSaveAnalyzedForm={onSaveAnalyzedForm}
          onUpdateProfileField={onUpdateProfileField}
          onCreateTrackedRecord={onCreateTrackedRecord}
          onNavigate={(section) => {
            if (section === 'autofill') {
              setActiveTab('autofill');
            } else {
              onNavigate(section);
            }
          }}
        />
      ) : (
        <PortalAutofillModule
          profile={effectiveProfile}
          onCreateTrackedRecord={onCreateTrackedRecord}
        />
      )}
    </div>
  );
};
