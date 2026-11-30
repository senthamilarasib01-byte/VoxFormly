import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bell,
  BookOpen,
  Calculator,
  FileWarning,
  FolderCheck,
  Languages,
  Loader2,
  LogIn,
  Mic,
  ShieldCheck,
  Users,
  Volume2,
  WifiOff,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { getUiStrings, LANGUAGE_OPTIONS } from '../lib/i18n';
import { EVERGREEN_GUIDES, PROBLEMS_WE_SOLVE } from '../lib/portalGuidesAndFees';
import type { SupportedLanguage } from '../types/voxformly';
import { PWAInstallButton } from './PWAControls';

interface LandingPageProps {
  user: User | null;
  authLoading: boolean;
  signingIn: boolean;
  authError: string | null;
  selectedLanguage: SupportedLanguage;
  onChangeLanguage: (lang: SupportedLanguage) => void;
  onSignInWithGoogle: () => Promise<void>;
  onEnterWorkspace: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  user,
  authLoading,
  signingIn,
  authError,
  selectedLanguage,
  onChangeLanguage,
  onSignInWithGoogle,
  onEnterWorkspace,
}) => {
  const [imgError, setImgError] = useState(false);
  const t = getUiStrings(selectedLanguage);

  const handlePrimaryAction = async () => {
    if (user) {
      onEnterWorkspace();
    } else {
      await onSignInWithGoogle();
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#F5F3FF] via-white to-[#F0F9FF] text-indigo-950 flex flex-col">
      {/* Minimal Welcoming Top Bar */}
      <header className="w-full">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-5 sm:px-6 sm:py-6">
          <span className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-violet-700 whitespace-nowrap shrink-0">
            VoxFormly
          </span>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <label htmlFor="welcome-lang-select" className="sr-only">
              {t.chooseLanguagePrompt}
            </label>
            <select
              id="welcome-lang-select"
              value={selectedLanguage}
              onChange={(e) => onChangeLanguage(e.target.value as SupportedLanguage)}
              className="min-h-[40px] rounded-xl border border-violet-200 bg-white px-3 py-2 text-xs sm:text-sm font-semibold text-indigo-950 shadow-xs hover:border-violet-300 cursor-pointer"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.nativeLabel} ({opt.englishLabel})
                </option>
              ))}
            </select>
          </div>
        </div>
      </header>

      {/* Spacious Centered Welcome Stage */}
      <main className="flex-1 flex items-center">
        <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:py-12">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
            {/* Left: Friendly Headline & Get Started / Google Sign-In */}
            <div className="lg:col-span-6 space-y-5 sm:space-y-6">
              <div className="space-y-1.5">
                <p className="font-display text-sm sm:text-base font-extrabold uppercase tracking-[0.18em] text-violet-700">
                  VOXFORMLY
                </p>
                <p className="font-display text-base sm:text-xl font-bold text-indigo-950">
                  Speak. Understand. Complete.
                </p>
              </div>

              <div className="space-y-2">
                <h1
                  className="font-display font-extrabold tracking-tight text-indigo-950 leading-[1.08]"
                  style={{
                    fontSize: 'clamp(2.2rem, 4.5vw, 3.75rem)',
                    textWrap: 'balance',
                  }}
                >
                  {t.welcomeHeadline}
                </h1>
                <p className="font-display text-lg font-bold text-violet-700 sm:text-2xl">
                  {t.kicker} · {t.welcomeSubheadline}
                </p>
              </div>

              <p className="max-w-lg text-sm leading-relaxed text-slate-600 sm:text-lg">
                {t.welcomeDesc}
              </p>

              {authError && (
                <div className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-xs sm:text-sm text-red-800">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <span>{authError}</span>
                </div>
              )}

              <div className="pt-1 space-y-3">
                <button
                  type="button"
                  disabled={authLoading || signingIn}
                  onClick={handlePrimaryAction}
                  className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-3 rounded-2xl bg-violet-600 px-7 py-3.5 text-base font-bold text-white shadow-md shadow-violet-200 hover:bg-violet-700 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {authLoading || signingIn ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" />
                      <span>{signingIn ? 'Signing in...' : 'Checking account...'}</span>
                    </>
                  ) : user ? (
                    <>
                      <span>{t.getStarted}</span>
                      <ArrowRight className="h-5 w-5" />
                    </>
                  ) : (
                    <>
                      <LogIn className="h-5 w-5" />
                      <span>{t.signInGoogle}</span>
                      <ArrowRight className="h-5 w-5" />
                    </>
                  )}
                </button>

                {!user && !authLoading && (
                  <p className="max-w-md text-xs leading-relaxed text-slate-500">
                    {t.signInDesc}
                  </p>
                )}

                {user && (
                  <p className="text-xs font-medium text-emerald-700">
                    Signed in as {user.displayName || user.email}
                  </p>
                )}
              </div>

              {/* Clean Regional Language Selection */}
              <div className="pt-2">
                <p className="text-xs font-medium text-slate-500">
                  {t.chooseLanguagePrompt}
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  {LANGUAGE_OPTIONS.map((opt) => {
                    const active = selectedLanguage === opt.code;
                    return (
                      <button
                        key={opt.code}
                        type="button"
                        onClick={() => onChangeLanguage(opt.code)}
                        className={`min-h-[40px] rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'bg-violet-100 text-violet-800 border border-violet-300'
                            : 'bg-white text-slate-600 border border-slate-200 hover:border-violet-200 hover:text-violet-700'
                        }`}
                      >
                        {opt.nativeLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Right: Friendly AI Voice Assistant Illustration */}
            <div className="lg:col-span-6">
              <div className="overflow-hidden rounded-3xl border border-violet-100 bg-white p-2.5 sm:p-3 shadow-lg shadow-violet-100/60">
                <div className="overflow-hidden rounded-2xl bg-violet-50">
                  {!imgError ? (
                    <img
                      src="/src/assets/images/welcome_voice_assistant_1795886532310.jpg"
                      alt="Friendly voice assistant microphone next to a simplified form with a green checkmark"
                      referrerPolicy="no-referrer"
                      onError={() => setImgError(true)}
                      className="w-full h-auto object-cover"
                    />
                  ) : (
                    <div className="flex aspect-[4/3] flex-col items-center justify-center bg-gradient-to-br from-violet-100 to-sky-100 p-8 text-center">
                      <div className="flex h-20 w-20 items-center justify-center rounded-full bg-violet-600 text-white shadow-md">
                        <Mic className="h-9 w-9" />
                      </div>
                      <p className="mt-4 font-display text-lg font-bold text-indigo-950">
                        {t.welcomeSubheadline}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* BELOW HERO: The problem we solve + Browse all resources */}
          <section className="mt-14 sm:mt-20 space-y-6 border-t border-violet-100/90 pt-10">
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-violet-700">
                  The problem we solve
                </p>
                <h2 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-indigo-950">
                  Built for real portal limits, security, and zero last-minute panic
                </h2>
              </div>
              <button
                type="button"
                disabled={authLoading || signingIn}
                onClick={handlePrimaryAction}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-violet-200 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-violet-700 hover:bg-violet-50 whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
              >
                <BookOpen className="h-4 w-4" />
                <span>Browse all resources</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {PROBLEMS_WE_SOLVE.map((prob) => (
                <div
                  key={prob.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2"
                >
                  <h3 className="font-display text-base font-bold text-indigo-950">
                    {prob.title}
                  </h3>
                  <p className="text-xs sm:text-sm leading-relaxed text-slate-600">
                    {prob.description}
                  </p>
                </div>
              ))}
            </div>

            {/* Evergreen Portal Guides & Unique Capabilities */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 pt-2">
              <div className="lg:col-span-7 rounded-2xl border border-violet-100 bg-white p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-lg font-bold text-indigo-950">
                      Evergreen Guides &amp; On-Device Portal Tools
                    </h3>
                    <p className="text-xs text-slate-500">
                      Open guides, resize photo/signature offline in your browser, and protect your files.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {EVERGREEN_GUIDES.map((guide) => (
                    <div
                      key={guide.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-1.5"
                    >
                      <span className="inline-block rounded-md bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-800">
                        {guide.badge}
                      </span>
                      <p className="font-display text-sm font-bold text-indigo-950">
                        {guide.title}
                      </p>
                      <p className="text-xs leading-relaxed text-slate-600">
                        {guide.summary}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-5 rounded-2xl border border-violet-100 bg-white p-5 sm:p-6 space-y-4">
                <div>
                  <h3 className="font-display text-lg font-bold text-indigo-950">
                    Unique Citizen Assistance Features
                  </h3>
                  <p className="text-xs text-slate-500">
                    Everything included inside your VoxFormly workspace.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {[
                    { icon: Bell, title: 'Deadline Alert', desc: 'Reminders before applications close.' },
                    { icon: FolderCheck, title: 'What Should I Upload?', desc: 'Required document recommender.' },
                    { icon: FileWarning, title: 'Missing Document Alert', desc: 'Flags gaps against your Wallet.' },
                    { icon: Languages, title: 'Form Translation', desc: 'Instructions in 13 languages.' },
                    { icon: Volume2, title: 'Voice Instructions', desc: 'Reads instructions aloud.' },
                    { icon: Calculator, title: 'Application Cost Calculator', desc: 'Category fees & charges.' },
                    { icon: WifiOff, title: 'Offline Checklist', desc: 'Saved checklists without internet.' },
                    { icon: Users, title: 'Family Profile', desc: 'Separate profiles & privacy controls.' },
                  ].map((feat) => {
                    const Icon = feat.icon;
                    return (
                      <div
                        key={feat.title}
                        className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3"
                      >
                        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-violet-700" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-indigo-950">{feat.title}</p>
                          <p className="text-[11px] text-slate-600">{feat.desc}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-900">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-700" />
                  <span>
                    Photo, signature &amp; PDF resizing runs locally in your browser. Nothing is uploaded to unknown third-party websites.
                  </span>
                </div>
              </div>
            </div>
          </section>
        </div>
      </main>

      <footer className="py-5 text-center text-xs text-slate-500 px-4">
        <span>VoxFormly</span>
        <span className="mx-2" aria-hidden="true">·</span>
        <span>{t.footerTagline}</span>
      </footer>
    </div>
  );
};
