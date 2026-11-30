import type {
  AnalyzedForm,
  ApplicantProfile,
  DeadlineReminder,
  FamilyMemberProfile,
  TrackedApplication,
  WalletDocument,
} from '../types/voxformly';
import { matchDocumentInWallet } from './portalGuidesAndFees';

export interface ActiveDeadlineAlert {
  id: string;
  title: string;
  dueDate: string;
  daysLeft: number;
  source: 'Reminder' | 'Application';
}

export function computeUpcomingDeadlineAlerts(
  reminders: DeadlineReminder[],
  applications: TrackedApplication[],
): ActiveDeadlineAlert[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const alerts: ActiveDeadlineAlert[] = [];

  const parseIsoDay = (raw: string): number | null => {
    const m = String(raw || '').match(/\d{4}-\d{2}-\d{2}/);
    if (!m) return null;
    const d = new Date(`${m[0]}T00:00:00`);
    if (Number.isNaN(d.getTime())) return null;
    return Math.round((d.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  };

  for (const rem of reminders) {
    if (rem.completed) continue;
    const daysLeft = parseIsoDay(rem.dueDate);
    if (daysLeft !== null && daysLeft <= 14) {
      alerts.push({
        id: `rem_${rem.id}`,
        title: rem.title,
        dueDate: rem.dueDate,
        daysLeft,
        source: 'Reminder',
      });
    }
  }

  for (const app of applications) {
    if (app.status === 'Approved') continue;
    const daysLeft = parseIsoDay(app.deadlineOrAdmitDate);
    if (daysLeft !== null && daysLeft <= 14) {
      alerts.push({
        id: `app_${app.id}`,
        title: `${app.title} (${app.applicationNumber})`,
        dueDate: app.deadlineOrAdmitDate,
        daysLeft,
        source: 'Application',
      });
    }
  }

  return alerts.sort((a, b) => a.daysLeft - b.daysLeft);
}

export interface MissingDocSummary {
  formTitle: string;
  missingDocs: string[];
  totalRequired: number;
}

export function computeMissingDocsForForms(
  analyzedForms: AnalyzedForm[],
  documents: WalletDocument[],
): MissingDocSummary | null {
  const latest = analyzedForms[0];
  if (!latest || !latest.requiredDocuments?.length) return null;

  const missingDocs = latest.requiredDocuments
    .filter((req) => !matchDocumentInWallet(req.docName, documents))
    .map((req) => req.docName);

  return {
    formTitle: latest.title,
    missingDocs,
    totalRequired: latest.requiredDocuments.length,
  };
}

function maskKeepLast(val: string, visibleDigits = 4): string {
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (trimmed.length <= visibleDigits) return '****';
  return `${'*'.repeat(Math.max(4, trimmed.length - visibleDigits))}${trimmed.slice(-visibleDigits)}`;
}

/**
 * Resolves an effective ApplicantProfile for Smart Form filling or Autofill,
 * strictly enforcing the chosen FamilyMemberProfile's privacy controls.
 */
export function resolveApplicantProfileWithPrivacy(
  primaryProfile: ApplicantProfile,
  selectedMember: FamilyMemberProfile | null,
): ApplicantProfile {
  if (!selectedMember) return primaryProfile;

  return {
    ...primaryProfile,
    fullName: selectedMember.fullName || primaryProfile.fullName,
    fatherOrGuardianName: selectedMember.fatherOrGuardianName || '',
    dateOfBirth: selectedMember.dateOfBirth || '',
    gender: selectedMember.gender || '',
    email: selectedMember.email || primaryProfile.email,
    phone: selectedMember.hideSensitiveIds
      ? maskKeepLast(selectedMember.phone, 4)
      : selectedMember.phone || '',
    state: selectedMember.state || '',
    district: selectedMember.district || '',
    address: selectedMember.address || '',
    pincode: selectedMember.pincode || '',
    aadhaarMasked: selectedMember.hideSensitiveIds
      ? 'XXXX-XXXX-**** (Hidden)'
      : selectedMember.aadhaarMasked || '',
    annualFamilyIncome: selectedMember.shareFinancialDetails
      ? selectedMember.annualFamilyIncome || ''
      : '',
    communityCategory: selectedMember.communityCategory || '',
    highestQualification: selectedMember.highestQualification || '',
    institutionName: selectedMember.institutionName || '',
    bankName: selectedMember.shareFinancialDetails
      ? selectedMember.bankName || ''
      : '',
    bankIfsc: selectedMember.shareFinancialDetails
      ? selectedMember.bankIfsc || ''
      : '',
    consentToAutofill: selectedMember.consentToAutofill,
  };
}
