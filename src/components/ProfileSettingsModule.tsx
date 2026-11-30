import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  Mic,
  MicOff,
  Plus,
  ShieldCheck,
  Square,
  Trash2,
  Users,
  Volume2,
} from 'lucide-react';
import { getUiStrings, LANGUAGE_OPTIONS } from '../lib/i18n';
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
  FamilyMemberProfile,
  FamilyRelationship,
  SupportedLanguage,
} from '../types/voxformly';

interface ProfileSettingsModuleProps {
  profile: ApplicantProfile;
  familyMembers: FamilyMemberProfile[];
  selectedFamilyMemberId: string | null;
  onSelectFamilyMember: (id: string | null) => void;
  onAddFamilyMember: (
    member: Omit<FamilyMemberProfile, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  ) => Promise<void>;
  onUpdateFamilyMember: (
    memberId: string,
    updates: Partial<FamilyMemberProfile>,
  ) => Promise<void>;
  onDeleteFamilyMember: (memberId: string) => Promise<void>;
  onChangeLanguage?: (lang: SupportedLanguage) => void;
  onSaveProfile: (updates: Partial<ApplicantProfile>) => Promise<void>;
  onSignOut: () => Promise<void>;
}

const RELATIONSHIPS: FamilyRelationship[] = [
  'Father',
  'Mother',
  'Spouse',
  'Child',
  'Sibling',
  'Self',
  'Other',
];

export const ProfileSettingsModule: React.FC<ProfileSettingsModuleProps> = ({
  profile,
  familyMembers,
  selectedFamilyMemberId,
  onSelectFamilyMember,
  onAddFamilyMember,
  onUpdateFamilyMember,
  onDeleteFamilyMember,
  onChangeLanguage,
  onSaveProfile,
  onSignOut,
}) => {
  const [formState, setFormState] = useState<ApplicantProfile>(profile);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = getUiStrings(profile.preferredLanguage);

  const [showAddFamily, setShowAddFamily] = useState(false);
  const [famRel, setFamRel] = useState<FamilyRelationship>('Mother');
  const [famName, setFamName] = useState('');
  const [famDob, setFamDob] = useState('');
  const [famPhone, setFamPhone] = useState('');
  const [famIncome, setFamIncome] = useState('');
  const [famCommunity, setFamCommunity] = useState('');
  const [famAadhaar, setFamAadhaar] = useState('');
  const [famBankIfsc, setFamBankIfsc] = useState('');
  const [famAddress, setFamAddress] = useState('');
  const [famConsentAutofill, setFamConsentAutofill] = useState(true);
  const [famShareFinancial, setFamShareFinancial] = useState(false);
  const [famHideIds, setFamHideIds] = useState(true);
  const [savingFamily, setSavingFamily] = useState(false);
  const [familyError, setFamilyError] = useState<string | null>(null);
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [liveVoice, setLiveVoice] = useState('');
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [speakingProfile, setSpeakingProfile] = useState(false);
  const voiceSessionRef = useRef<UnifiedVoiceSession | null>(null);

  useEffect(() => {
    setFormState(profile);
  }, [profile]);

  const { registerModuleVoiceHandler } = useVoiceInput();

  useEffect(() => {
    return () => {
      voiceSessionRef.current?.abort();
      stopActiveVoicePlayback();
    };
  }, []);

  useEffect(() => {
    registerModuleVoiceHandler('profile', (result) => {
      if (result.extractedFields && result.extractedFields.length > 0) {
        const updates: Record<string, string> = {};
        for (const ef of result.extractedFields) {
          if (ef.profileKey && ef.formattedValue) {
            updates[ef.profileKey] = ef.formattedValue;
          }
        }
        const count = Object.keys(updates).length;
        if (count > 0) {
          setFormState((prev) => ({ ...prev, ...updates }));
          setVoiceNotice(`Updated & synced ${count} profile field(s) by voice.`);
          return `Updated ${count} profile field(s) in your cloud profile.`;
        }
      }
      return result.readBackConfirmation || result.assistantReply;
    });
    return () => registerModuleVoiceHandler('profile', null);
  }, [registerModuleVoiceHandler]);

  const handleToggleSpeakProfile = async () => {
    unlockVoicePlayback();
    if (speakingProfile) {
      stopActiveVoicePlayback();
      setSpeakingProfile(false);
      return;
    }
    const summary = `Profile for ${formState.fullName}. District ${formState.district || 'not set'}, State ${formState.state || 'not set'}. Annual family income ${formState.annualFamilyIncome || 'not set'}. Community category ${formState.communityCategory || 'not set'}. Default language ${profile.preferredLanguage}.`;
    setSpeakingProfile(true);
    try {
      await playVoiceReply(summary, profile.preferredLanguage, {
        onEnded: () => setSpeakingProfile(false),
      });
    } catch {
      setSpeakingProfile(false);
    }
  };

  const handleToggleVoiceProfileFill = async () => {
    unlockVoicePlayback();
    setError(null);
    setVoiceNotice(null);
    if (voiceListening && voiceSessionRef.current) {
      voiceSessionRef.current.stop();
      setVoiceListening(false);
      return;
    }
    setLiveVoice('');
    try {
      const session = await startUnifiedVoiceRecorder({
        language: profile.preferredLanguage,
        onLiveTranscript: (txt) => setLiveVoice(txt),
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
                preferredLanguage: profile.preferredLanguage,
              }),
            });
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || 'Voice update failed.');
            const updates: Partial<ApplicantProfile> = {};
            if (Array.isArray(data.extractedFields)) {
              for (const ef of data.extractedFields) {
                if (ef.profileKey && ef.formattedValue) {
                  (updates as Record<string, string>)[ef.profileKey] = ef.formattedValue;
                }
              }
            }
            const keys = Object.keys(updates);
            if (keys.length > 0) {
              setFormState((prev) => ({ ...prev, ...updates }));
              await onSaveProfile(updates);
              setVoiceNotice(
                `Updated ${keys.length} profile field${keys.length === 1 ? '' : 's'} by voice (${keys.join(', ')}).`,
              );
            } else {
              setVoiceNotice(
                `Heard "${data.rawTranscript || ''}". Speak details like name, district, income, or IFSC to fill your profile.`,
              );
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(false);
    setError(null);
    try {
      await onSaveProfile(formState);
      setSavedMsg(true);
      setTimeout(() => setSavedMsg(false), 3000);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateFamilyMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!famName.trim()) return;
    setSavingFamily(true);
    setFamilyError(null);
    try {
      await onAddFamilyMember({
        relationship: famRel,
        fullName: famName.trim(),
        fatherOrGuardianName: '',
        dateOfBirth: famDob.trim(),
        gender: '',
        email: '',
        phone: famPhone.trim(),
        state: profile.state || '',
        district: profile.district || '',
        address: famAddress.trim() || profile.address || '',
        pincode: profile.pincode || '',
        aadhaarMasked: famAadhaar.trim(),
        annualFamilyIncome: famIncome.trim(),
        communityCategory: famCommunity.trim(),
        highestQualification: '',
        institutionName: '',
        bankName: '',
        bankIfsc: famBankIfsc.trim(),
        consentToAutofill: famConsentAutofill,
        shareFinancialDetails: famShareFinancial,
        hideSensitiveIds: famHideIds,
      });
      setFamName('');
      setFamDob('');
      setFamPhone('');
      setFamIncome('');
      setFamCommunity('');
      setFamAadhaar('');
      setFamBankIfsc('');
      setFamAddress('');
      setShowAddFamily(false);
    } catch (err) {
      setFamilyError((err as Error).message);
    } finally {
      setSavingFamily(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-violet-100 pb-5 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold text-violet-700">
            Citizen Identity &amp; Consent Controls
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-indigo-950">
            {t.profileLabel} &amp; Privacy Settings
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Saved details sync to your secure cloud profile and populate Smart Form guides
            and the Chrome Autofill Extension. Passwords and OTPs are never requested or
            stored.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={voiceBusy}
            onClick={handleToggleVoiceProfileFill}
            className={`inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold text-white whitespace-nowrap cursor-pointer ${
              voiceListening
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-violet-600 hover:bg-violet-700'
            }`}
          >
            {voiceBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : voiceListening ? (
              <MicOff className="h-4 w-4" />
            ) : (
              <Mic className="h-4 w-4" />
            )}
            <span>
              {voiceBusy
                ? 'Saving...'
                : voiceListening
                  ? 'Stop Listening'
                  : `Fill Profile by Voice (${profile.preferredLanguage})`}
            </span>
          </button>

          <button
            type="button"
            onClick={handleToggleSpeakProfile}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100 whitespace-nowrap cursor-pointer"
          >
            {speakingProfile ? (
              <Square className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
            <span>{speakingProfile ? t.stopVoiceBtn : 'Listen'}</span>
          </button>

          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:border-red-200 hover:bg-red-50 hover:text-red-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            <span>{t.signOut}</span>
          </button>
        </div>
      </div>

      {voiceListening && (
        <div className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-xs text-indigo-950">
          <span className="font-bold text-rose-600">● Listening ({profile.preferredLanguage}): </span>
          <span>
            {liveVoice ||
              'Speak your full name, father name, district, income, or bank IFSC...'}
          </span>
        </div>
      )}

      {voiceNotice && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          <span>{voiceNotice}</span>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-violet-100 bg-white p-4 sm:p-6 space-y-6 shadow-xs"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Applicant Full Name *
            </label>
            <input
              type="text"
              required
              value={formState.fullName}
              onChange={(e) =>
                setFormState({ ...formState, fullName: e.target.value })
              }
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Father / Guardian Name
            </label>
            <input
              type="text"
              value={formState.fatherOrGuardianName}
              onChange={(e) =>
                setFormState({ ...formState, fatherOrGuardianName: e.target.value })
              }
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Date of Birth (DD/MM/YYYY)
            </label>
            <input
              type="text"
              value={formState.dateOfBirth}
              onChange={(e) =>
                setFormState({ ...formState, dateOfBirth: e.target.value })
              }
              placeholder="14/05/2003"
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm tabular-nums text-indigo-950"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              {t.defaultLanguageBadge}
            </label>
            <select
              value={formState.preferredLanguage}
              onChange={(e) => {
                const nextLang = e.target.value as SupportedLanguage;
                setFormState({
                  ...formState,
                  preferredLanguage: nextLang,
                });
                onChangeLanguage?.(nextLang);
              }}
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
            >
              {LANGUAGE_OPTIONS.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.nativeLabel} ({lang.englishLabel})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Gender
            </label>
            <input
              type="text"
              value={formState.gender}
              onChange={(e) =>
                setFormState({ ...formState, gender: e.target.value })
              }
              placeholder="Female / Male / Other"
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Annual Family Income
            </label>
            <input
              type="text"
              value={formState.annualFamilyIncome}
              onChange={(e) =>
                setFormState({ ...formState, annualFamilyIncome: e.target.value })
              }
              placeholder="₹1,20,000"
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm tabular-nums text-indigo-950"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Community / Category
            </label>
            <input
              type="text"
              value={formState.communityCategory}
              onChange={(e) =>
                setFormState({ ...formState, communityCategory: e.target.value })
              }
              placeholder="General / OBC / BC / SC / ST"
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Google Account Email
            </label>
            <input
              type="email"
              readOnly
              value={formState.email}
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-sm text-slate-600"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Mobile Number
            </label>
            <input
              type="text"
              value={formState.phone}
              onChange={(e) => setFormState({ ...formState, phone: e.target.value })}
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm tabular-nums text-indigo-950"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Masked Aadhaar Reference
            </label>
            <input
              type="text"
              value={formState.aadhaarMasked}
              onChange={(e) =>
                setFormState({ ...formState, aadhaarMasked: e.target.value })
              }
              placeholder="XXXX-XXXX-4821"
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm tabular-nums text-indigo-950"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Highest Qualification
            </label>
            <input
              type="text"
              value={formState.highestQualification}
              onChange={(e) =>
                setFormState({ ...formState, highestQualification: e.target.value })
              }
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Institution Name
            </label>
            <input
              type="text"
              value={formState.institutionName}
              onChange={(e) =>
                setFormState({ ...formState, institutionName: e.target.value })
              }
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Bank IFSC Code
            </label>
            <input
              type="text"
              value={formState.bankIfsc}
              onChange={(e) =>
                setFormState({ ...formState, bankIfsc: e.target.value })
              }
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm tabular-nums text-indigo-950"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700">
              Permanent Address
            </label>
            <input
              type="text"
              value={formState.address}
              onChange={(e) =>
                setFormState({ ...formState, address: e.target.value })
              }
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-950"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              State, District &amp; PIN
            </label>
            <div className="mt-1 grid grid-cols-3 gap-2">
              <input
                type="text"
                value={formState.state}
                onChange={(e) =>
                  setFormState({ ...formState, state: e.target.value })
                }
                placeholder="State"
                className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-indigo-950"
              />
              <input
                type="text"
                value={formState.district}
                onChange={(e) =>
                  setFormState({ ...formState, district: e.target.value })
                }
                placeholder="District"
                className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-indigo-950"
              />
              <input
                type="text"
                value={formState.pincode}
                onChange={(e) =>
                  setFormState({ ...formState, pincode: e.target.value })
                }
                placeholder="PIN"
                className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 font-mono text-sm tabular-nums text-indigo-950"
              />
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-violet-100 bg-violet-50/60 p-4">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={formState.consentToAutofill}
              onChange={(e) =>
                setFormState({ ...formState, consentToAutofill: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-violet-600"
            />
            <div className="text-xs text-slate-700">
              <span className="font-semibold text-indigo-950">
                Allow One-Click Portal Autofill &amp; Chrome Extension Sync
              </span>
              <p className="mt-0.5 text-slate-600">
                When enabled, VoxFormly may populate mapped fields via the downloadable
                Chrome extension or practice preview. Manual review is always required
                before submitting any form.
              </p>
            </div>
          </label>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-4">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>Zero portal passwords or OTPs stored</span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {savedMsg && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                <CheckCircle2 className="h-4 w-4" />
                Saved to cloud
              </span>
            )}
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving...' : t.profileSaveBtn}
            </button>
          </div>
        </div>
      </form>

      {/* FAMILY PROFILES & PER-MEMBER PRIVACY CONTROLS */}
      <section className="rounded-2xl border border-violet-100 bg-white p-4 sm:p-6 space-y-5 shadow-xs">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
          <div>
            <p className="text-xs font-semibold text-violet-700 flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5" />
              <span>Family Profile Switcher &amp; Privacy Controls</span>
            </p>
            <h2 className="mt-0.5 font-display text-lg font-bold text-indigo-950">
              Separate Profiles for Family Members
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Store parents, spouse, or children separately with individual controls for autofill permission, financial sharing, and ID masking.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddFamily((p) => !p)}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>{showAddFamily ? 'Close Form' : 'Add Family Member'}</span>
          </button>
        </div>

        {/* Active Applicant Selector */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-violet-100 bg-violet-50/60 p-3">
          <span className="text-xs font-semibold text-indigo-950">
            Active Form-Filling Profile:
          </span>
          <button
            type="button"
            onClick={() => onSelectFamilyMember(null)}
            className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              selectedFamilyMemberId === null
                ? 'bg-violet-600 text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:border-violet-300'
            }`}
          >
            Primary ({profile.fullName})
          </button>
          {familyMembers.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onSelectFamilyMember(m.id)}
              className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                selectedFamilyMemberId === m.id
                  ? 'bg-violet-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:border-violet-300'
              }`}
            >
              {m.relationship}: {m.fullName}
            </button>
          ))}
        </div>

        {showAddFamily && (
          <form
            onSubmit={handleCreateFamilyMember}
            className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-4"
          >
            <h3 className="font-display text-sm font-bold text-indigo-950">
              Add Family Member Profile
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Relationship *
                </label>
                <select
                  value={famRel}
                  onChange={(e) => setFamRel(e.target.value as FamilyRelationship)}
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm text-indigo-950"
                >
                  {RELATIONSHIPS.map((rel) => (
                    <option key={rel} value={rel}>
                      {rel}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={famName}
                  onChange={(e) => setFamName(e.target.value)}
                  placeholder="Member full name"
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm text-indigo-950"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Date of Birth
                </label>
                <input
                  type="text"
                  value={famDob}
                  onChange={(e) => setFamDob(e.target.value)}
                  placeholder="DD/MM/YYYY"
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-sm tabular-nums text-indigo-950"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Mobile Number
                </label>
                <input
                  type="text"
                  value={famPhone}
                  onChange={(e) => setFamPhone(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-sm tabular-nums text-indigo-950"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Community / Category
                </label>
                <input
                  type="text"
                  value={famCommunity}
                  onChange={(e) => setFamCommunity(e.target.value)}
                  placeholder="OBC / SC / ST / Gen"
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm text-indigo-950"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Annual Income
                </label>
                <input
                  type="text"
                  value={famIncome}
                  onChange={(e) => setFamIncome(e.target.value)}
                  placeholder="₹96,000"
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-sm tabular-nums text-indigo-950"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Masked Aadhaar Ref
                </label>
                <input
                  type="text"
                  value={famAadhaar}
                  onChange={(e) => setFamAadhaar(e.target.value)}
                  placeholder="XXXX-XXXX-1234"
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-sm tabular-nums text-indigo-950"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Bank IFSC
                </label>
                <input
                  type="text"
                  value={famBankIfsc}
                  onChange={(e) => setFamBankIfsc(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-sm tabular-nums text-indigo-950"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Address (defaults to primary household address if left blank)
              </label>
              <input
                type="text"
                value={famAddress}
                onChange={(e) => setFamAddress(e.target.value)}
                className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm text-indigo-950"
              />
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 border-t border-slate-200 pt-3 text-xs text-slate-700">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={famConsentAutofill}
                  onChange={(e) => setFamConsentAutofill(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-violet-600"
                />
                <span>Allow portal autofill</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={famShareFinancial}
                  onChange={(e) => setFamShareFinancial(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-violet-600"
                />
                <span>Share income &amp; bank IFSC</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={famHideIds}
                  onChange={(e) => setFamHideIds(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-violet-600"
                />
                <span>Mask Aadhaar &amp; phone in forms</span>
              </label>
            </div>

            {familyError && (
              <p className="text-xs font-medium text-red-700">{familyError}</p>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingFamily || !famName.trim()}
                className="min-h-[40px] rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-50 cursor-pointer"
              >
                {savingFamily ? 'Saving Member...' : 'Save Family Profile'}
              </button>
            </div>
          </form>
        )}

        {familyMembers.length === 0 ? (
          <p className="text-xs text-slate-500">
            No family member profiles added yet. Add a parent, spouse, or child above to manage separate form details with individual privacy rules.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {familyMembers.map((member) => {
              const isSelected = selectedFamilyMemberId === member.id;
              return (
                <div
                  key={member.id}
                  className={`rounded-xl border p-4 space-y-3 ${
                    isSelected
                      ? 'border-violet-400 bg-violet-50/40'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-semibold text-violet-700">
                        {member.relationship}
                      </p>
                      <h3 className="font-display text-base font-bold text-indigo-950">
                        {member.fullName}
                      </h3>
                      <p className="text-xs text-slate-500 font-mono tabular-nums">
                        {member.dateOfBirth ? `DOB: ${member.dateOfBirth}` : 'DOB not set'} ·{' '}
                        {member.hideSensitiveIds
                          ? 'IDs Masked'
                          : member.aadhaarMasked || 'No Aadhaar ref'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onSelectFamilyMember(isSelected ? null : member.id)
                        }
                        className={`min-h-[34px] rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                          isSelected
                            ? 'bg-violet-600 text-white'
                            : 'border border-violet-200 bg-violet-50 text-violet-800 hover:bg-violet-100'
                        }`}
                      >
                        {isSelected ? 'Active ✓' : 'Use in Forms'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (isSelected) onSelectFamilyMember(null);
                          void onDeleteFamilyMember(member.id);
                        }}
                        aria-label={`Delete ${member.fullName}`}
                        className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Per-member Privacy Controls */}
                  <div className="grid grid-cols-1 gap-2 border-t border-slate-100 pt-3 text-xs text-slate-700">
                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className="inline-flex items-center gap-1.5">
                        <Lock className="h-3.5 w-3.5 text-slate-400" />
                        Allow portal autofill
                      </span>
                      <input
                        type="checkbox"
                        checked={member.consentToAutofill}
                        onChange={(e) =>
                          onUpdateFamilyMember(member.id, {
                            consentToAutofill: e.target.checked,
                          })
                        }
                        className="h-4 w-4 rounded border-slate-300 text-violet-600"
                      />
                    </label>

                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className="inline-flex items-center gap-1.5">
                        <ShieldCheck className="h-3.5 w-3.5 text-slate-400" />
                        Share income &amp; bank details
                      </span>
                      <input
                        type="checkbox"
                        checked={member.shareFinancialDetails}
                        onChange={(e) =>
                          onUpdateFamilyMember(member.id, {
                            shareFinancialDetails: e.target.checked,
                          })
                        }
                        className="h-4 w-4 rounded border-slate-300 text-violet-600"
                      />
                    </label>

                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className="inline-flex items-center gap-1.5">
                        <EyeOff className="h-3.5 w-3.5 text-slate-400" />
                        Mask Aadhaar &amp; phone in forms
                      </span>
                      <input
                        type="checkbox"
                        checked={member.hideSensitiveIds}
                        onChange={(e) =>
                          onUpdateFamilyMember(member.id, {
                            hideSensitiveIds: e.target.checked,
                          })
                        }
                        className="h-4 w-4 rounded border-slate-300 text-violet-600"
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
