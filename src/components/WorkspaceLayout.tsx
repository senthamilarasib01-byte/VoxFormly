import React, { useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  FileText,
  FolderHeart,
  Globe,
  Home,
  Loader2,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { getUiStrings, LANGUAGE_OPTIONS } from '../lib/i18n';
import { PWAInstallButton } from './PWAControls';
import { useVoiceInput } from './VoiceInputProvider';
import type {
  ApplicantProfile,
  SupportedLanguage,
  WorkspaceSection,
} from '../types/voxformly';

interface WorkspaceLayoutProps {
  activeSection: WorkspaceSection;
  onSelectSection: (section: WorkspaceSection) => void;
  onBackToLanding: () => void;
  profile: ApplicantProfile;
  userPhotoUrl?: string | null;
  onChangeLanguage: (lang: SupportedLanguage) => void;
  children: React.ReactNode;
}

const SECTION_VOICE_HINTS: Record<WorkspaceSection, string> = {
  overview: 'Speak profile details or say "Open Document Wallet / Fill a Form / Track Application"',
  'smart-forms': 'Speak form answers to fill fields in real time, or dictate form text',
  voicesaathi: 'Speak freely in your language to extract and save citizen details',
  autofill: 'Speak profile updates to sync into Chrome Extension autofill',
  wallet: 'Say "Search Income", "Show all", or speak a certificate name & issuer to add',
  tracker: 'Say "Read status", or speak an application title, reference ID & deadline',
  grievance: 'Describe your delay or rejection issue by voice to prefill your grievance',
  resources: 'Ask for checklist, cost calculator, or guides by voice',
  profile: 'Speak your name, district, state, income, or bank details to update profile',
};

export const WorkspaceLayout: React.FC<WorkspaceLayoutProps> = ({
  activeSection,
  onSelectSection,
  onBackToLanding,
  profile,
  userPhotoUrl,
  onChangeLanguage,
  children,
}) => {
  const [avatarError, setAvatarError] = useState(false);
  const [quickVoiceText, setQuickVoiceText] = useState('');
  const t = getUiStrings(profile.preferredLanguage);
  const isHome = activeSection === 'overview';

  const {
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
    lastResult,
    voiceError,
    requestMicPermission,
    toggleGlobalVoice,
    submitVoiceText,
    speak,
    stopSpeaking,
  } = useVoiceInput();

  const mobileTabs: Array<{
    id: WorkspaceSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'overview', label: t.navHome, icon: Home },
    { id: 'smart-forms', label: t.navFill, icon: FileText },
    { id: 'wallet', label: t.navDocs, icon: FolderHeart },
    { id: 'tracker', label: t.navTrack, icon: Clock },
    { id: 'resources', label: t.navResources, icon: BookOpen },
  ];

  const isTabActive = (tabId: WorkspaceSection) => {
    if (tabId === 'smart-forms') {
      return activeSection === 'smart-forms' || activeSection === 'autofill';
    }
    return activeSection === tabId;
  };

  const handleQuickTextSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickVoiceText.trim() || isProcessing) return;
    const text = quickVoiceText.trim();
    setQuickVoiceText('');
    await submitVoiceText(text);
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#F5F3FF]/80 via-[#FAF9FF] to-[#F0F9FF]/60 text-indigo-950 flex flex-col">
      {/* Compact Sticky Top Bar (< 15% mobile height) */}
      <header className="sticky top-0 z-30 border-b border-violet-100 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-3 sm:h-16 sm:gap-4 sm:px-6">
          <div className="flex items-center gap-2 min-w-0">
            {!isHome && (
              <button
                type="button"
                onClick={() => onSelectSection('overview')}
                className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-xs font-semibold text-violet-800 hover:bg-violet-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span className="hidden xs:inline sm:inline">{t.backHome}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => (isHome ? onBackToLanding() : onSelectSection('overview'))}
              className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-violet-700 hover:text-violet-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              VoxFormly
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => onSelectSection('resources')}
              className={`hidden md:inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeSection === 'resources'
                  ? 'border-violet-400 bg-violet-100 text-violet-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-violet-200'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5 text-violet-600" />
              <span>{t.navResources}</span>
            </button>

            <div className="relative flex items-center">
              <Globe className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-violet-600" />
              <label htmlFor="top-language-select" className="sr-only">
                {t.chooseLanguagePrompt}
              </label>
              <select
                id="top-language-select"
                value={profile.preferredLanguage}
                onChange={(e) => onChangeLanguage(e.target.value as SupportedLanguage)}
                className="min-h-[40px] rounded-xl border border-violet-200 bg-violet-50/70 pl-7 pr-2.5 py-1.5 text-xs font-semibold text-indigo-950 hover:border-violet-300 cursor-pointer"
              >
                {LANGUAGE_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.nativeLabel}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => onSelectSection('profile')}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-2 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeSection === 'profile'
                  ? 'border-violet-400 bg-violet-100 text-violet-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-violet-200'
              }`}
              title={t.profileLabel}
              aria-label={t.profileLabel}
            >
              <span className="h-6 w-6 overflow-hidden rounded-full bg-violet-100 shrink-0">
                {userPhotoUrl && !avatarError ? (
                  <img
                    src={userPhotoUrl}
                    alt={profile.fullName}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarError(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="flex h-full w-full items-center justify-center text-[10px] font-bold text-violet-700">
                    {profile.fullName.slice(0, 2).toUpperCase()}
                  </span>
                )}
              </span>
              <span className="hidden sm:inline max-w-[110px] truncate">
                {profile.fullName}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Viewport with generous bottom padding so FAB and mobile bottom bar never overlap */}
      <main className="flex-1 px-3.5 pt-6 pb-36 sm:px-6 sm:pt-8 md:pb-24">
        <div className="mx-auto max-w-5xl min-w-0">{children}</div>
      </main>

      {/* Global Voice Assistant Drawer + Floating Microphone Action Button */}
      <div className="fixed bottom-20 right-4 z-50 flex flex-col items-end gap-3 md:bottom-6 md:right-6">
        {isDrawerOpen && (
          <div className="w-[min(calc(100vw-2rem),360px)] rounded-2xl border border-violet-200 bg-white p-4 shadow-xl space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-violet-100 pb-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="font-display text-xs font-bold uppercase tracking-wider text-violet-700">
                    VoxFormly Voice · {profile.preferredLanguage}
                  </p>
                  {activeFormSchemaMeta && (
                    <span className="rounded-md bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-800">
                      {voiceMode === 'one-shot' ? 'One-Shot' : 'Command'}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 truncate">
                  {voiceMode === 'one-shot' && activeFormSchemaMeta
                    ? `One-Shot Schema: ${activeFormSchemaMeta.formTitle}`
                    : SECTION_VOICE_HINTS[activeSection]}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Minimize voice panel"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {activeFormSchemaMeta && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-violet-100 bg-violet-50/60 px-2.5 py-1.5 text-[11px]">
                <span className="font-semibold text-indigo-950 truncate">
                  Mode: {voiceMode === 'one-shot' ? 'One-Shot Form Fill' : 'Navigation / Command'}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setVoiceMode(voiceMode === 'one-shot' ? 'command' : 'one-shot')
                  }
                  className="font-bold text-violet-700 hover:underline shrink-0 cursor-pointer"
                >
                  Switch to {voiceMode === 'one-shot' ? 'Command' : 'One-Shot'}
                </button>
              </div>
            )}

            {micPermission !== 'granted' && (
              <div
                className={`rounded-xl border px-3 py-2.5 text-xs space-y-2 ${
                  micPermission === 'denied'
                    ? 'border-amber-300 bg-amber-50 text-amber-950'
                    : 'border-violet-200 bg-violet-50/70 text-indigo-950'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                    {micPermission === 'denied'
                      ? 'Microphone blocked in browser'
                      : 'Allow microphone for hands-free voice'}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await requestMicPermission();
                      if (ok) {
                        void toggleGlobalVoice();
                      }
                    }}
                    className="rounded-lg bg-violet-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-violet-700 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Allow Mic
                  </button>
                </div>
                {micPermission === 'denied' && (
                  <p className="text-[11px] leading-relaxed text-amber-900">
                    Click the lock/tune icon in Chrome&apos;s address bar &rarr; set Microphone to <strong>Allow</strong> &rarr; click <strong>Allow Mic</strong> (or open this URL in a standalone Chrome tab).
                  </p>
                )}
              </div>
            )}

            {micPermission === 'granted' && !isListening && !voiceError && !lastResult && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] font-medium text-emerald-900">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                  Microphone allowed &amp; ready
                </span>
                <button
                  type="button"
                  onClick={toggleGlobalVoice}
                  className="font-bold text-violet-700 hover:underline cursor-pointer"
                >
                  Tap to Speak
                </button>
              </div>
            )}

            {isListening && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-950 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-rose-600">
                    ● {voiceMode === 'one-shot' ? 'One-Shot Dictation' : 'Listening'} (
                    {String(Math.floor(recordingSeconds / 60)).padStart(2, '0')}:
                    {String(recordingSeconds % 60).padStart(2, '0')})
                  </span>
                  {waveformLevels.length > 0 && (
                    <div className="flex h-4 items-center gap-0.5">
                      {waveformLevels.slice(0, 10).map((lvl, idx) => (
                        <span
                          key={idx}
                          className="w-1 rounded-full bg-rose-500 transition-all duration-75"
                          style={{ height: `${Math.round(3 + lvl * 12)}px` }}
                        />
                      ))}
                    </div>
                  )}
                </div>
                <p>
                  {liveTranscript ||
                    (voiceMode === 'one-shot'
                      ? 'Speak all your answers continuously, then tap Mic to map to form...'
                      : 'Speak clearly now, then tap Mic again to process...')}
                </p>
              </div>
            )}

            {isProcessing && (
              <div className="flex items-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-medium text-violet-900">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-600" />
                <span>Understanding &amp; applying in {profile.preferredLanguage}...</span>
              </div>
            )}

            {voiceError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 break-words space-y-1.5">
                <p>{voiceError}</p>
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await requestMicPermission();
                    if (ok) void toggleGlobalVoice();
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-300 bg-white px-2.5 py-1 text-[11px] font-bold text-red-800 hover:bg-red-100 cursor-pointer"
                >
                  <Mic className="h-3 w-3" />
                  <span>Unblock &amp; Retry Microphone</span>
                </button>
              </div>
            )}

            {lastResult && !isListening && !isProcessing && (
              <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-indigo-950">
                <p className="font-semibold text-emerald-900">
                  {lastResult.moduleFeedback ||
                    lastResult.readBackConfirmation ||
                    lastResult.assistantReply}
                </p>
                {lastResult.officialEnglishTranslation && (
                  <p className="text-[11px] text-slate-600">
                    English: {lastResult.officialEnglishTranslation}
                  </p>
                )}
                {lastResult.extractedFields && lastResult.extractedFields.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {lastResult.extractedFields.map((ef, idx) => (
                      <span
                        key={idx}
                        className="rounded-md bg-white px-2 py-0.5 text-[10px] font-semibold text-violet-800 border border-violet-100"
                      >
                        {ef.fieldLabel}: {ef.formattedValue}
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex items-center gap-2 pt-1">
                  {isSpeaking ? (
                    <button
                      type="button"
                      onClick={stopSpeaking}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 cursor-pointer"
                    >
                      <Square className="h-3 w-3 fill-current" />
                      <span>{t.stopVoiceBtn}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        speak(
                          lastResult.readBackConfirmation ||
                            lastResult.assistantReply ||
                            lastResult.moduleFeedback ||
                            '',
                          profile.preferredLanguage,
                          lastResult.officialEnglishTranslation,
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-700 cursor-pointer"
                    >
                      <Volume2 className="h-3 w-3" />
                      <span>Replay Voice</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            <form onSubmit={handleQuickTextSubmit} className="flex items-center gap-1.5">
              <input
                type="text"
                value={quickVoiceText}
                onChange={(e) => setQuickVoiceText(e.target.value)}
                placeholder={`Type command in ${profile.preferredLanguage}...`}
                className="min-h-[38px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-indigo-950 focus:border-violet-500 focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={isProcessing || !quickVoiceText.trim()}
                aria-label="Send voice text command"
                className="flex h-[38px] w-[38px] items-center justify-center rounded-xl bg-violet-600 text-white hover:bg-violet-700 disabled:opacity-50 cursor-pointer shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        )}

        <div className="flex items-center gap-2">
          {!isDrawerOpen && (
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-violet-200 bg-white/95 px-3 py-1.5 text-xs font-semibold text-indigo-950 shadow-md hover:border-violet-400 cursor-pointer"
            >
              <Volume2 className="h-3.5 w-3.5 text-violet-600" />
              <span>VoxFormly Voice ({profile.preferredLanguage})</span>
            </button>
          )}
          <button
            type="button"
            disabled={isProcessing}
            onClick={toggleGlobalVoice}
            aria-label={
              isListening
                ? 'Stop global voice microphone'
                : 'Start global VoxFormly voice microphone'
            }
            title={`VoxFormly Global Mic (${profile.preferredLanguage})`}
            className={`relative flex h-14 w-14 items-center justify-center rounded-full text-white shadow-lg transition-transform active:scale-95 disabled:opacity-70 cursor-pointer ${
              isListening
                ? 'bg-rose-600 hover:bg-rose-700 ring-4 ring-rose-200 animate-pulse'
                : 'bg-gradient-to-br from-violet-600 to-indigo-900 hover:from-violet-700 hover:to-indigo-950 ring-4 ring-violet-100'
            }`}
          >
            {isProcessing ? (
              <Loader2 className="h-6 w-6 animate-spin" />
            ) : isListening ? (
              <MicOff className="h-6 w-6" />
            ) : (
              <Mic className="h-6 w-6" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile-First Thumb-Zone Bottom Tab Bar (zero overlap, >=44px touch targets) */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid h-16 grid-cols-5 border-t border-violet-100 bg-white/95 backdrop-blur-md md:hidden"
      >
        {mobileTabs.map((tab) => {
          const Icon = tab.icon;
          const active = isTabActive(tab.id);
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectSection(tab.id)}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                active
                  ? 'text-violet-700'
                  : 'text-slate-500 hover:text-indigo-950'
              }`}
            >
              <Icon className={`h-5 w-5 ${active ? 'text-violet-600' : 'text-slate-400'}`} />
              <span className="max-w-full truncate">{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};

