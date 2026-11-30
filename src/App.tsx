/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import { ApplicationTrackerModule } from './components/ApplicationTrackerModule';
import { DocumentWalletModule } from './components/DocumentWalletModule';
import { FillFormHub } from './components/FillFormHub';
import { GrievanceAssistantModule } from './components/GrievanceAssistantModule';
import { LandingPage } from './components/LandingPage';
import { OverviewDashboard } from './components/OverviewDashboard';
import { ProfileSettingsModule } from './components/ProfileSettingsModule';
import {
  ResourceHubModule,
  type ResourceHubTab,
} from './components/ResourceHubModule';
import { OfflineIndicator } from './components/PWAControls';
import { VoiceInputProvider } from './components/VoiceInputProvider';
import { VoiceSaathiModule } from './components/VoiceSaathiModule';
import { WorkspaceLayout } from './components/WorkspaceLayout';
import { auth, googleAuthProvider } from './lib/firebase';
import {
  addDeadlineReminder,
  addFamilyMember,
  addTrackedApplication,
  addWalletDocument,
  deleteDeadlineReminder,
  deleteFamilyMember,
  deleteTrackedApplication,
  deleteWalletDocument,
  ensureUserProfile,
  saveAnalyzedFormInFirestore,
  saveGrievanceDraftInFirestore,
  subscribeUserWorkspace,
  toggleReminderCompleted,
  updateFamilyMember,
  updateTrackedApplicationDetails,
  updateTrackedApplicationStatus,
  updateUserProfileInFirestore,
  updateWalletDocumentConsent,
} from './lib/firestoreStore';
import {
  getSavedDefaultLanguage,
  isSupportedLanguage,
  persistDefaultLanguageLocally,
} from './lib/i18n';
import type {
  AnalyzedForm,
  ApplicantProfile,
  ApplicationStatus,
  DeadlineReminder,
  FamilyMemberProfile,
  GrievanceDraft,
  SupportedLanguage,
  TrackedApplication,
  WalletDocument,
  WorkspaceSection,
  WorkspaceState,
} from './types/voxformly';

const createPlaceholderProfile = (lang: SupportedLanguage): ApplicantProfile => ({
  uid: '',
  fullName: 'Citizen User',
  fatherOrGuardianName: '',
  dateOfBirth: '',
  gender: '',
  email: '',
  phone: '',
  preferredLanguage: lang,
  state: '',
  district: '',
  address: '',
  pincode: '',
  aadhaarMasked: '',
  annualFamilyIncome: '',
  communityCategory: '',
  highestQualification: '',
  institutionName: '',
  bankName: '',
  bankIfsc: '',
  consentToAutofill: true,
});

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [selectedLang, setSelectedLang] = useState<SupportedLanguage>(() =>
    getSavedDefaultLanguage(),
  );
  const selectedLangRef = useRef<SupportedLanguage>(selectedLang);
  const preAuthPickedLangRef = useRef<SupportedLanguage | null>(null);

  const [profile, setProfile] = useState<ApplicantProfile | null>(null);
  const [documents, setDocuments] = useState<WalletDocument[]>([]);
  const [analyzedForms, setAnalyzedForms] = useState<AnalyzedForm[]>([]);
  const [applications, setApplications] = useState<TrackedApplication[]>([]);
  const [grievances, setGrievances] = useState<GrievanceDraft[]>([]);
  const [reminders, setReminders] = useState<DeadlineReminder[]>([]);
  const [familyMembers, setFamilyMembers] = useState<FamilyMemberProfile[]>([]);
  const [selectedFamilyMemberId, setSelectedFamilyMemberId] = useState<string | null>(
    null,
  );
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  const [inWorkspace, setInWorkspace] = useState(false);
  const [activeSection, setActiveSection] = useState<WorkspaceSection>('overview');
  const [resourceInitialTab, setResourceInitialTab] =
    useState<ResourceHubTab>('all');
  const [smartFormEntryTrigger, setSmartFormEntryTrigger] = useState<{
    mode: 'new' | 'upload';
    nonce: number;
  } | null>(null);
  const [preselectedGrievanceApp, setPreselectedGrievanceApp] =
    useState<TrackedApplication | null>(null);

  useEffect(() => {
    selectedLangRef.current = selectedLang;
    persistDefaultLanguageLocally(selectedLang);
  }, [selectedLang]);

  useEffect(() => {
    let unsubWorkspace: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (unsubWorkspace) {
        unsubWorkspace();
        unsubWorkspace = null;
      }

      if (!firebaseUser) {
        setUser(null);
        setProfile(null);
        setDocuments([]);
        setAnalyzedForms([]);
        setApplications([]);
        setGrievances([]);
        setReminders([]);
        setFamilyMembers([]);
        setSelectedFamilyMemberId(null);
        setInWorkspace(false);
        setAuthLoading(false);
        return;
      }

      if (!firebaseUser.emailVerified) {
        setAuthError(
          'Your Google account email is not verified. Please sign in with a verified Google account.',
        );
        await signOut(auth);
        setAuthLoading(false);
        return;
      }

      setUser(firebaseUser);
      setAuthError(null);
      try {
        const chosenBeforeAuth = preAuthPickedLangRef.current;
        const initialLang = chosenBeforeAuth || selectedLangRef.current;
        let ensured = await ensureUserProfile(firebaseUser, initialLang);

        // If user explicitly picked a language on the welcome screen before signing in,
        // update their saved Firestore default language right away.
        if (
          chosenBeforeAuth &&
          ensured.preferredLanguage !== chosenBeforeAuth
        ) {
          await updateUserProfileInFirestore(firebaseUser.uid, {
            preferredLanguage: chosenBeforeAuth,
          });
          ensured = { ...ensured, preferredLanguage: chosenBeforeAuth };
        }
        preAuthPickedLangRef.current = null;

        const effectiveLang = isSupportedLanguage(ensured.preferredLanguage)
          ? ensured.preferredLanguage
          : initialLang;
        setProfile({ ...ensured, preferredLanguage: effectiveLang });
        setSelectedLang(effectiveLang);
        persistDefaultLanguageLocally(effectiveLang);
        setInWorkspace(true);

        unsubWorkspace = subscribeUserWorkspace(firebaseUser.uid, {
          onProfile: (p) => {
            const pLang = isSupportedLanguage(p.preferredLanguage)
              ? p.preferredLanguage
              : selectedLangRef.current;
            setProfile({ ...p, preferredLanguage: pLang });
            setSelectedLang(pLang);
            persistDefaultLanguageLocally(pLang);
          },
          onDocuments: setDocuments,
          onAnalyzedForms: setAnalyzedForms,
          onApplications: setApplications,
          onGrievances: setGrievances,
          onReminders: setReminders,
          onFamilyMembers: setFamilyMembers,
          onError: (err) => setWorkspaceError(err.message),
        });
      } catch (err) {
        setWorkspaceError(
          err instanceof Error
            ? err.message
            : 'Unable to initialize your cloud workspace.',
        );
      } finally {
        setAuthLoading(false);
      }
    });

    return () => {
      unsubAuth();
      if (unsubWorkspace) unsubWorkspace();
    };
  }, []);

  const handleSignInWithGoogle = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes('popup-blocked')) {
        setAuthError(
          'Sign-in popup was blocked by your browser. Please allow popups for this site and click Continue with Google again.',
        );
      } else if (message.includes('popup-closed-by-user')) {
        setAuthError('Sign-in was cancelled. Tap Continue with Google when ready.');
      } else {
        setAuthError(message);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setInWorkspace(false);
    setActiveSection('overview');
  };

  const handleChangeLanguage = async (lang: SupportedLanguage) => {
    setSelectedLang(lang);
    selectedLangRef.current = lang;
    persistDefaultLanguageLocally(lang);

    if (!user) {
      preAuthPickedLangRef.current = lang;
      return;
    }

    setProfile((prev) => (prev ? { ...prev, preferredLanguage: lang } : prev));
    try {
      await updateUserProfileInFirestore(user.uid, { preferredLanguage: lang });
    } catch (err) {
      setWorkspaceError(
        err instanceof Error ? err.message : 'Unable to save default language.',
      );
    }
  };

  const handleEnterWorkspace = () => {
    setActiveSection('overview');
    setInWorkspace(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openResources = (tab: ResourceHubTab = 'all') => {
    setResourceInitialTab(tab);
    setActiveSection('resources');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (workspaceError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF9FF] p-6">
        <div className="max-w-md rounded-2xl border border-red-200 bg-white p-6 text-center shadow-sm space-y-3">
          <h1 className="font-display text-lg font-bold text-indigo-950">
            Could not load cloud workspace
          </h1>
          <p className="text-sm text-slate-600 break-words">
            {workspaceError.includes('Missing or insufficient permissions')
              ? 'Database permissions check failed. Please sign out and sign in again with your verified Google account.'
              : workspaceError}
          </p>
          <button
            type="button"
            onClick={() => {
              setWorkspaceError(null);
              handleSignOut();
            }}
            className="min-h-[42px] rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-700 cursor-pointer"
          >
            Sign Out &amp; Retry
          </button>
        </div>
      </div>
    );
  }

  if (authLoading && !profile) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF9FF]">
        <div className="flex items-center gap-3 text-sm font-medium text-violet-700">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>Loading VoxFormly...</span>
        </div>
      </div>
    );
  }

  if (!user || !inWorkspace) {
    return (
      <>
        <LandingPage
          user={user}
          authLoading={authLoading}
          signingIn={signingIn}
          authError={authError}
          selectedLanguage={selectedLang}
          onChangeLanguage={handleChangeLanguage}
          onSignInWithGoogle={handleSignInWithGoogle}
          onEnterWorkspace={handleEnterWorkspace}
        />
        <OfflineIndicator />
      </>
    );
  }

  const activeProfile: ApplicantProfile = {
    ...(profile ?? createPlaceholderProfile(selectedLang)),
    preferredLanguage: selectedLang,
  };
  const workspace: WorkspaceState = {
    profile: activeProfile,
    documents,
    analyzedForms,
    applications,
    grievances,
    reminders,
    familyMembers,
  };

  const handleNavigateSection = (section: WorkspaceSection) => {
    if (section === 'resources') {
      setResourceInitialTab('all');
    }
    setActiveSection(section);
  };

  return (
    <VoiceInputProvider
      preferredLanguage={activeProfile.preferredLanguage}
      activeSection={activeSection}
      onNavigate={handleNavigateSection}
      onChangeLanguage={handleChangeLanguage}
      onTriggerFormAction={(mode) => {
        setSmartFormEntryTrigger({ mode, nonce: Date.now() });
        setActiveSection('smart-forms');
      }}
      onSaveProfileFields={(updates) =>
        updateUserProfileInFirestore(user.uid, updates)
      }
    >
      <WorkspaceLayout
        activeSection={activeSection}
        onSelectSection={handleNavigateSection}
        onBackToLanding={() => setInWorkspace(false)}
        profile={activeProfile}
        userPhotoUrl={user.photoURL}
        onChangeLanguage={handleChangeLanguage}
      >
      {activeSection === 'overview' && (
        <OverviewDashboard
          workspace={workspace}
          onNavigate={(section) => setActiveSection(section)}
          onStartNewForm={() => {
            setSmartFormEntryTrigger({ mode: 'new', nonce: Date.now() });
            setActiveSection('smart-forms');
          }}
          onUploadForm={() => {
            setSmartFormEntryTrigger({ mode: 'upload', nonce: Date.now() });
            setActiveSection('smart-forms');
          }}
          onOpenResources={openResources}
          onChangeLanguage={handleChangeLanguage}
          onSaveExtractedFields={(updates) =>
            updateUserProfileInFirestore(user.uid, updates)
          }
        />
      )}

      {(activeSection === 'smart-forms' || activeSection === 'autofill') && (
        <FillFormHub
          profile={activeProfile}
          familyMembers={familyMembers}
          selectedFamilyMemberId={selectedFamilyMemberId}
          onSelectFamilyMember={setSelectedFamilyMemberId}
          documents={documents}
          analyzedForms={analyzedForms}
          initialTab={activeSection === 'autofill' ? 'autofill' : 'understand'}
          entryActionTrigger={smartFormEntryTrigger}
          onChangeLanguage={handleChangeLanguage}
          onSaveAnalyzedForm={(form) => saveAnalyzedFormInFirestore(user.uid, form)}
          onUpdateProfileField={(key, value) =>
            updateUserProfileInFirestore(user.uid, { [key]: value })
          }
          onCreateTrackedRecord={(app) => addTrackedApplication(user.uid, app)}
          onNavigate={(section) => setActiveSection(section)}
        />
      )}

      {activeSection === 'voicesaathi' && (
        <VoiceSaathiModule
          profile={activeProfile}
          onChangeLanguage={handleChangeLanguage}
          onSaveExtractedFields={(updates) =>
            updateUserProfileInFirestore(user.uid, updates)
          }
          onNavigate={(section) => setActiveSection(section)}
        />
      )}

      {activeSection === 'wallet' && (
        <DocumentWalletModule
          documents={documents}
          preferredLanguage={activeProfile.preferredLanguage}
          onAddDocument={(docInput, file) =>
            addWalletDocument(user.uid, docInput, file)
          }
          onToggleConsent={(docId, approved) =>
            updateWalletDocumentConsent(user.uid, docId, approved)
          }
          onDeleteDocument={(docItem) => deleteWalletDocument(user.uid, docItem)}
          onOpenResources={openResources}
        />
      )}

      {activeSection === 'tracker' && (
        <ApplicationTrackerModule
          applications={applications}
          reminders={reminders}
          preferredLanguage={activeProfile.preferredLanguage}
          onAddApplication={(app) => addTrackedApplication(user.uid, app)}
          onUpdateStatus={(id: string, status: ApplicationStatus) =>
            updateTrackedApplicationStatus(user.uid, id, status)
          }
          onUpdateDetails={(id, updates) =>
            updateTrackedApplicationDetails(user.uid, id, updates)
          }
          onDeleteApplication={(id: string) =>
            deleteTrackedApplication(user.uid, id)
          }
          onAddReminder={(rem) => addDeadlineReminder(user.uid, rem)}
          onToggleReminder={(id, completed) =>
            toggleReminderCompleted(user.uid, id, completed)
          }
          onDeleteReminder={(id) => deleteDeadlineReminder(user.uid, id)}
          onEscalateToGrievance={(app) => {
            setPreselectedGrievanceApp(app);
            setActiveSection('grievance');
          }}
          onNavigate={(section) => setActiveSection(section)}
        />
      )}

      {activeSection === 'grievance' && (
        <GrievanceAssistantModule
          profile={activeProfile}
          applications={applications}
          grievances={grievances}
          preselectedApplication={preselectedGrievanceApp}
          onChangeLanguage={handleChangeLanguage}
          onSaveGrievanceDraft={(draft) =>
            saveGrievanceDraftInFirestore(user.uid, draft)
          }
        />
      )}

      {activeSection === 'resources' && (
        <ResourceHubModule
          preferredLanguage={activeProfile.preferredLanguage}
          documents={documents}
          analyzedForms={analyzedForms}
          initialTab={resourceInitialTab}
          onAddWalletDocument={(docInput, file) =>
            addWalletDocument(user.uid, docInput, file)
          }
          onNavigate={(section) => setActiveSection(section)}
        />
      )}

      {activeSection === 'profile' && (
        <div className="space-y-6">
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-violet-100 bg-white p-5 sm:flex-row sm:items-center">
            <div>
              <p className="text-sm font-bold text-indigo-950">
                Portal Autofill &amp; Chrome Extension (MV3)
              </p>
              <p className="text-xs text-slate-600">
                Download the Manifest V3 Chrome Extension or copy your Profile Sync JSON.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveSection('autofill')}
              className="min-h-[40px] rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Chrome Extension &amp; Autofill
            </button>
          </div>
          <ProfileSettingsModule
            profile={activeProfile}
            familyMembers={familyMembers}
            selectedFamilyMemberId={selectedFamilyMemberId}
            onSelectFamilyMember={setSelectedFamilyMemberId}
            onAddFamilyMember={(member) => addFamilyMember(user.uid, member)}
            onUpdateFamilyMember={(id, updates) =>
              updateFamilyMember(user.uid, id, updates)
            }
            onDeleteFamilyMember={(id) => deleteFamilyMember(user.uid, id)}
            onChangeLanguage={handleChangeLanguage}
            onSaveProfile={(updates) => updateUserProfileInFirestore(user.uid, updates)}
            onSignOut={handleSignOut}
          />
        </div>
      )}
      </WorkspaceLayout>
      <OfflineIndicator />
    </VoiceInputProvider>
  );
}
