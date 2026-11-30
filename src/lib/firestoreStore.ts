import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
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
} from '../types/voxformly';
import { db, handleFirestoreError, OperationType, storage } from './firebase';
import { isSupportedLanguage } from './i18n';

function trimStr(val: unknown, max: number): string {
  return String(val ?? '').trim().slice(0, max);
}

function getTimestampMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'string') return Date.parse(ts) || 0;
  if (typeof ts === 'object') {
    const obj = ts as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  }
  return 0;
}

function sortByCreatedAtDesc<T extends { createdAt?: unknown }>(items: T[]): T[] {
  return [...items].sort(
    (a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt),
  );
}

export async function ensureUserProfile(
  user: User,
  preferredLanguage: SupportedLanguage = 'English',
): Promise<ApplicantProfile> {
  const path = `users/${user.uid}`;
  const refDoc = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(refDoc);
    if (snap.exists()) {
      return snap.data() as ApplicantProfile;
    }
    const initialProfile: ApplicantProfile = {
      uid: user.uid,
      fullName: trimStr(user.displayName || user.email?.split('@')[0] || 'Citizen User', 120),
      fatherOrGuardianName: '',
      dateOfBirth: '',
      gender: '',
      email: trimStr(user.email || '', 160),
      phone: '',
      preferredLanguage,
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(refDoc, initialProfile);
    return initialProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserProfileInFirestore(
  uid: string,
  updates: Partial<ApplicantProfile>,
) {
  const path = `users/${uid}`;
  const allowed: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  const fieldLimits: Record<string, number> = {
    fullName: 120,
    fatherOrGuardianName: 120,
    dateOfBirth: 20,
    gender: 30,
    phone: 30,
    state: 80,
    district: 80,
    address: 300,
    pincode: 12,
    aadhaarMasked: 24,
    annualFamilyIncome: 40,
    communityCategory: 60,
    highestQualification: 120,
    institutionName: 160,
    bankName: 120,
    bankIfsc: 20,
  };

  for (const [key, max] of Object.entries(fieldLimits)) {
    if (key in updates) {
      const v = trimStr((updates as Record<string, unknown>)[key], max);
      if (key === 'fullName' && !v) continue;
      allowed[key] = v;
    }
  }
  if (updates.preferredLanguage) {
    allowed.preferredLanguage = updates.preferredLanguage;
  }
  if (typeof updates.consentToAutofill === 'boolean') {
    allowed.consentToAutofill = updates.consentToAutofill;
  }

  try {
    await updateDoc(doc(db, 'users', uid), allowed);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeUserWorkspace(
  uid: string,
  handlers: {
    onProfile: (p: ApplicantProfile) => void;
    onFamilyMembers: (members: FamilyMemberProfile[]) => void;
    onDocuments: (docs: WalletDocument[]) => void;
    onAnalyzedForms: (forms: AnalyzedForm[]) => void;
    onApplications: (apps: TrackedApplication[]) => void;
    onGrievances: (drafts: GrievanceDraft[]) => void;
    onReminders: (reminders: DeadlineReminder[]) => void;
    onError: (err: Error) => void;
  },
) {
  const unsubProfile = onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (snap.exists()) {
        handlers.onProfile(snap.data() as ApplicantProfile);
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, `users/${uid}`);
      } catch (e) {
        handlers.onError(e as Error);
      }
    },
  );

  const docsPath = `users/${uid}/documents`;
  const unsubDocs = onSnapshot(
    query(collection(db, 'users', uid, 'documents'), where('ownerId', '==', uid)),
    (snap) => {
      handlers.onDocuments(
        sortByCreatedAtDesc(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<WalletDocument, 'id'>),
          })),
        ),
      );
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, docsPath);
      } catch (e) {
        handlers.onError(e as Error);
      }
    },
  );

  const formsPath = `users/${uid}/analyzedForms`;
  const unsubForms = onSnapshot(
    query(collection(db, 'users', uid, 'analyzedForms'), where('ownerId', '==', uid)),
    (snap) => {
      handlers.onAnalyzedForms(
        sortByCreatedAtDesc(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<AnalyzedForm, 'id'>),
          })),
        ),
      );
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, formsPath);
      } catch (e) {
        handlers.onError(e as Error);
      }
    },
  );

  const appsPath = `users/${uid}/applications`;
  const unsubApps = onSnapshot(
    query(collection(db, 'users', uid, 'applications'), where('ownerId', '==', uid)),
    (snap) => {
      handlers.onApplications(
        sortByCreatedAtDesc(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<TrackedApplication, 'id'>),
          })),
        ),
      );
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, appsPath);
      } catch (e) {
        handlers.onError(e as Error);
      }
    },
  );

  const grvPath = `users/${uid}/grievances`;
  const unsubGrv = onSnapshot(
    query(collection(db, 'users', uid, 'grievances'), where('ownerId', '==', uid)),
    (snap) => {
      handlers.onGrievances(
        sortByCreatedAtDesc(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<GrievanceDraft, 'id'>),
          })),
        ),
      );
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, grvPath);
      } catch (e) {
        handlers.onError(e as Error);
      }
    },
  );

  const remPath = `users/${uid}/reminders`;
  const unsubRem = onSnapshot(
    query(collection(db, 'users', uid, 'reminders'), where('ownerId', '==', uid)),
    (snap) => {
      handlers.onReminders(
        sortByCreatedAtDesc(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<DeadlineReminder, 'id'>),
          })),
        ),
      );
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, remPath);
      } catch (e) {
        handlers.onError(e as Error);
      }
    },
  );

  const familyPath = `users/${uid}/familyMembers`;
  const unsubFamily = onSnapshot(
    query(collection(db, 'users', uid, 'familyMembers'), where('ownerId', '==', uid)),
    (snap) => {
      handlers.onFamilyMembers(
        sortByCreatedAtDesc(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<FamilyMemberProfile, 'id'>),
          })),
        ),
      );
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, familyPath);
      } catch (e) {
        handlers.onError(e as Error);
      }
    },
  );

  return () => {
    unsubProfile();
    unsubFamily();
    unsubDocs();
    unsubForms();
    unsubApps();
    unsubGrv();
    unsubRem();
  };
}

export async function addWalletDocument(
  uid: string,
  docInput: Omit<WalletDocument, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  file?: File | null,
) {
  const docId = `doc_${Date.now()}`;
  const path = `users/${uid}/documents/${docId}`;

  let storagePath = '';
  let downloadUrl = '';
  let fileName = docInput.fileName || '';
  let fileSizeBytes = docInput.fileSizeBytes || 0;
  let fileType = docInput.fileType || 'application/pdf';

  if (file) {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
    storagePath = `users/${uid}/documents/${docId}/${safeName}`;
    fileName = safeName;
    fileSizeBytes = file.size;
    fileType = file.type || 'application/octet-stream';
    const storageRef = ref(storage, storagePath);
    await uploadBytes(storageRef, file);
    downloadUrl = await getDownloadURL(storageRef);
  }

  const payload = {
    ownerId: uid,
    name: trimStr(docInput.name, 160),
    category: docInput.category,
    docNumberMasked: trimStr(docInput.docNumberMasked, 64),
    issuedBy: trimStr(docInput.issuedBy, 160),
    issueDate: trimStr(docInput.issueDate, 20),
    expiryDate: docInput.expiryDate ? trimStr(docInput.expiryDate, 20) : null,
    fileType: trimStr(fileType, 80),
    fileName: trimStr(fileName, 180),
    fileSizeBytes,
    storagePath: trimStr(storagePath, 300),
    downloadUrl: trimStr(downloadUrl, 1000),
    consentApprovedForApps: Boolean(docInput.consentApprovedForApps),
    notes: trimStr(docInput.notes, 500),
    isDemo: Boolean(docInput.isDemo),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', uid, 'documents', docId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateWalletDocumentConsent(
  uid: string,
  docId: string,
  consentApprovedForApps: boolean,
) {
  const path = `users/${uid}/documents/${docId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'documents', docId), {
      consentApprovedForApps,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWalletDocument(
  uid: string,
  docItem: WalletDocument,
) {
  const path = `users/${uid}/documents/${docItem.id}`;
  try {
    if (docItem.storagePath) {
      try {
        await deleteObject(ref(storage, docItem.storagePath));
      } catch {
        // Storage file may already be absent; continue deleting Firestore record.
      }
    }
    await deleteDoc(doc(db, 'users', uid, 'documents', docItem.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveAnalyzedFormInFirestore(
  uid: string,
  form: Omit<AnalyzedForm, 'id' | 'ownerId' | 'createdAt'>,
) {
  const formId = `form_${Date.now()}`;
  const path = `users/${uid}/analyzedForms/${formId}`;
  const safeLanguage: SupportedLanguage = isSupportedLanguage(form.targetLanguage)
    ? form.targetLanguage
    : 'English';
  const safeFields = (form.fields || []).slice(0, 60).map((f, idx) => ({
    id: trimStr(f.id, 80) || `field_${idx + 1}`,
    fieldName: trimStr(f.fieldName, 200) || `Field ${idx + 1}`,
    sectionName: trimStr(f.sectionName, 120) || 'General',
    isMandatory: Boolean(f.isMandatory),
    fieldType: f.fieldType || 'text',
    options: Array.isArray(f.options)
      ? f.options.slice(0, 15).map((o) => trimStr(o, 120)).filter(Boolean)
      : [],
    isOfficialUseOnly: Boolean(f.isOfficialUseOnly),
    plainExplanation: trimStr(f.plainExplanation, 1000),
    localizedExplanation: trimStr(f.localizedExplanation, 1500),
    exampleAnswer: trimStr(f.exampleAnswer, 400),
    commonMistake: trimStr(f.commonMistake, 500),
    mappedProfileKey: trimStr(f.mappedProfileKey, 60),
    currentValue: trimStr(f.currentValue, 500),
  }));
  const safeRequiredDocs = (form.requiredDocuments || []).slice(0, 30).map((d) => ({
    docName: trimStr(d.docName, 180) || 'Required Document',
    purpose: trimStr(d.purpose, 400),
    isMandatory: Boolean(d.isMandatory),
    acceptedFormat: trimStr(d.acceptedFormat, 160),
  }));
  const safeEligibility = (form.eligibilityHighlights || [])
    .slice(0, 20)
    .map((item) => trimStr(item, 400))
    .filter(Boolean);
  const safeAlerts = (form.consistencyAlerts || [])
    .slice(0, 20)
    .map((item) => trimStr(item, 500))
    .filter(Boolean);

  try {
    await setDoc(doc(db, 'users', uid, 'analyzedForms', formId), {
      ownerId: uid,
      title: trimStr(form.title, 200) || 'Analyzed Government Form',
      issuingAuthority: trimStr(form.issuingAuthority, 200) || 'Government Authority',
      category: trimStr(form.category, 60) || 'Citizen services',
      targetLanguage: safeLanguage,
      plainSummary: trimStr(form.plainSummary, 3000) || 'Form guide ready.',
      eligibilityHighlights: safeEligibility,
      fields: safeFields,
      requiredDocuments: safeRequiredDocs,
      consistencyAlerts: safeAlerts,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function addTrackedApplication(
  uid: string,
  appInput: Omit<TrackedApplication, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
) {
  const appId = `app_${Date.now()}`;
  const path = `users/${uid}/applications/${appId}`;
  const safeStages = (appInput.stages || []).slice(0, 6).map((st) => ({
    label: trimStr(st.label, 120) || 'Stage',
    status: st.status || 'Awaiting official update',
    date: trimStr(st.date, 40) || 'Awaiting update',
  }));
  try {
    await setDoc(doc(db, 'users', uid, 'applications', appId), {
      ownerId: uid,
      applicationNumber: trimStr(appInput.applicationNumber, 80) || `APP-${Date.now()}`,
      title: trimStr(appInput.title, 200) || 'Government Application',
      portalName: trimStr(appInput.portalName, 160) || 'Official Portal',
      officialStatusUrl: trimStr(appInput.officialStatusUrl, 500),
      category: trimStr(appInput.category, 60) || 'Citizen services',
      submissionDate: trimStr(appInput.submissionDate, 20),
      deadlineOrAdmitDate: trimStr(appInput.deadlineOrAdmitDate, 40) || 'Awaiting update',
      status: appInput.status || 'Submitted',
      sourceType: appInput.sourceType || 'User updated',
      stages: safeStages,
      notes: trimStr(appInput.notes, 600),
      isDemo: Boolean(appInput.isDemo),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTrackedApplicationStatus(
  uid: string,
  appId: string,
  status: ApplicationStatus,
) {
  const path = `users/${uid}/applications/${appId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'applications', appId), {
      status,
      sourceType: 'User updated',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateTrackedApplicationDetails(
  uid: string,
  appId: string,
  updates: {
    status?: ApplicationStatus;
    stages?: TrackedApplication['stages'];
    deadlineOrAdmitDate?: string;
    notes?: string;
  },
) {
  const path = `users/${uid}/applications/${appId}`;
  const allowed: Record<string, unknown> = {
    sourceType: 'User updated',
    updatedAt: serverTimestamp(),
  };
  if (updates.status) allowed.status = updates.status;
  if (Array.isArray(updates.stages)) allowed.stages = updates.stages.slice(0, 6);
  if (typeof updates.deadlineOrAdmitDate === 'string') {
    allowed.deadlineOrAdmitDate = trimStr(updates.deadlineOrAdmitDate, 40);
  }
  if (typeof updates.notes === 'string') {
    allowed.notes = trimStr(updates.notes, 600);
  }
  try {
    await updateDoc(doc(db, 'users', uid, 'applications', appId), allowed);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTrackedApplication(uid: string, appId: string) {
  const path = `users/${uid}/applications/${appId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'applications', appId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveGrievanceDraftInFirestore(
  uid: string,
  draft: Omit<GrievanceDraft, 'id' | 'ownerId' | 'createdAt'>,
) {
  const grievanceId = `grv_${Date.now()}`;
  const path = `users/${uid}/grievances/${grievanceId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'grievances', grievanceId), {
      ownerId: uid,
      applicationId: trimStr(draft.applicationId, 128),
      applicationNumber: trimStr(draft.applicationNumber, 80),
      schemeName: trimStr(draft.schemeName, 200),
      issueType: trimStr(draft.issueType, 100),
      regionalLanguage: draft.regionalLanguage,
      englishLetter: trimStr(draft.englishLetter, 12000),
      regionalLetter: trimStr(draft.regionalLetter, 12000),
      officialPortalName: trimStr(draft.officialPortalName, 160),
      officialPortalUrl: trimStr(draft.officialPortalUrl, 500),
      proceduralSteps: (draft.proceduralSteps || []).slice(0, 10),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function addDeadlineReminder(
  uid: string,
  reminder: Omit<DeadlineReminder, 'id' | 'ownerId' | 'createdAt'>,
) {
  const reminderId = `rem_${Date.now()}`;
  const path = `users/${uid}/reminders/${reminderId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'reminders', reminderId), {
      ownerId: uid,
      title: trimStr(reminder.title, 160),
      dueDate: trimStr(reminder.dueDate, 30),
      channel: reminder.channel,
      completed: Boolean(reminder.completed),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleReminderCompleted(
  uid: string,
  reminderId: string,
  completed: boolean,
) {
  const path = `users/${uid}/reminders/${reminderId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'reminders', reminderId), {
      completed,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDeadlineReminder(uid: string, reminderId: string) {
  const path = `users/${uid}/reminders/${reminderId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'reminders', reminderId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function addFamilyMember(
  uid: string,
  member: Omit<FamilyMemberProfile, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
) {
  const memberId = `fam_${Date.now()}`;
  const path = `users/${uid}/familyMembers/${memberId}`;
  const fullName = trimStr(member.fullName, 120);
  if (!fullName) {
    throw new Error('Family member full name is required.');
  }
  try {
    await setDoc(doc(db, 'users', uid, 'familyMembers', memberId), {
      ownerId: uid,
      relationship: member.relationship,
      fullName,
      fatherOrGuardianName: trimStr(member.fatherOrGuardianName, 120),
      dateOfBirth: trimStr(member.dateOfBirth, 20),
      gender: trimStr(member.gender, 30),
      email: trimStr(member.email, 160),
      phone: trimStr(member.phone, 30),
      state: trimStr(member.state, 80),
      district: trimStr(member.district, 80),
      address: trimStr(member.address, 300),
      pincode: trimStr(member.pincode, 12),
      aadhaarMasked: trimStr(member.aadhaarMasked, 24),
      annualFamilyIncome: trimStr(member.annualFamilyIncome, 40),
      communityCategory: trimStr(member.communityCategory, 60),
      highestQualification: trimStr(member.highestQualification, 120),
      institutionName: trimStr(member.institutionName, 160),
      bankName: trimStr(member.bankName, 120),
      bankIfsc: trimStr(member.bankIfsc, 20),
      consentToAutofill: Boolean(member.consentToAutofill),
      shareFinancialDetails: Boolean(member.shareFinancialDetails),
      hideSensitiveIds: Boolean(member.hideSensitiveIds),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateFamilyMember(
  uid: string,
  memberId: string,
  updates: Partial<FamilyMemberProfile>,
) {
  const path = `users/${uid}/familyMembers/${memberId}`;
  const allowed: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  const fieldLimits: Record<string, number> = {
    fullName: 120,
    fatherOrGuardianName: 120,
    dateOfBirth: 20,
    gender: 30,
    email: 160,
    phone: 30,
    state: 80,
    district: 80,
    address: 300,
    pincode: 12,
    aadhaarMasked: 24,
    annualFamilyIncome: 40,
    communityCategory: 60,
    highestQualification: 120,
    institutionName: 160,
    bankName: 120,
    bankIfsc: 20,
  };
  for (const [key, max] of Object.entries(fieldLimits)) {
    if (key in updates) {
      const val = trimStr((updates as Record<string, unknown>)[key], max);
      if (key === 'fullName' && !val) continue;
      allowed[key] = val;
    }
  }
  if (updates.relationship) {
    allowed.relationship = updates.relationship;
  }
  if (typeof updates.consentToAutofill === 'boolean') {
    allowed.consentToAutofill = updates.consentToAutofill;
  }
  if (typeof updates.shareFinancialDetails === 'boolean') {
    allowed.shareFinancialDetails = updates.shareFinancialDetails;
  }
  if (typeof updates.hideSensitiveIds === 'boolean') {
    allowed.hideSensitiveIds = updates.hideSensitiveIds;
  }

  try {
    await updateDoc(doc(db, 'users', uid, 'familyMembers', memberId), allowed);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteFamilyMember(uid: string, memberId: string) {
  const path = `users/${uid}/familyMembers/${memberId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'familyMembers', memberId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
