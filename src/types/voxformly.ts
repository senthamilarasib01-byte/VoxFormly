export type SupportedLanguage =
  | 'English'
  | 'Tamil'
  | 'Hindi'
  | 'Telugu'
  | 'Malayalam'
  | 'Marathi'
  | 'Kannada'
  | 'Bengali'
  | 'Gujarati'
  | 'Punjabi'
  | 'Odia'
  | 'Assamese'
  | 'Urdu';

export type ServiceCategory =
  | 'Education'
  | 'Employment'
  | 'Government welfare'
  | 'Livelihood'
  | 'Citizen services'
  | 'Senior citizens';

export type WorkspaceSection =
  | 'overview'
  | 'smart-forms'
  | 'voicesaathi'
  | 'autofill'
  | 'wallet'
  | 'tracker'
  | 'grievance'
  | 'resources'
  | 'profile';

export type FamilyRelationship =
  | 'Self'
  | 'Father'
  | 'Mother'
  | 'Spouse'
  | 'Child'
  | 'Sibling'
  | 'Other';

export interface FamilyMemberProfile {
  id: string;
  ownerId: string;
  relationship: FamilyRelationship;
  fullName: string;
  fatherOrGuardianName: string;
  dateOfBirth: string;
  gender: string;
  email: string;
  phone: string;
  state: string;
  district: string;
  address: string;
  pincode: string;
  aadhaarMasked: string;
  annualFamilyIncome: string;
  communityCategory: string;
  highestQualification: string;
  institutionName: string;
  bankName: string;
  bankIfsc: string;
  consentToAutofill: boolean;
  shareFinancialDetails: boolean;
  hideSensitiveIds: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OfflineChecklistItem {
  id: string;
  docName: string;
  purpose: string;
  isMandatory: boolean;
  acceptedFormat: string;
  checked: boolean;
}

export interface OfflineChecklist {
  id: string;
  title: string;
  authority: string;
  updatedAt: string;
  source: 'Analyzed form' | 'Preset guide' | 'Custom';
  notes: string;
  items: OfflineChecklistItem[];
}

export interface ApplicantProfile {
  uid: string;
  fullName: string;
  fatherOrGuardianName: string;
  dateOfBirth: string;
  gender: string;
  email: string;
  phone: string;
  preferredLanguage: SupportedLanguage;
  state: string;
  district: string;
  address: string;
  pincode: string;
  aadhaarMasked: string;
  annualFamilyIncome: string;
  communityCategory: string;
  highestQualification: string;
  institutionName: string;
  bankName: string;
  bankIfsc: string;
  consentToAutofill: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FormFieldGuide {
  id: string;
  fieldName: string;
  sectionName: string;
  isMandatory: boolean;
  fieldType?: 'text' | 'date' | 'checkbox' | 'select' | 'official_only';
  options?: string[];
  isOfficialUseOnly?: boolean;
  plainExplanation: string;
  localizedExplanation: string;
  exampleAnswer: string;
  commonMistake: string;
  mappedProfileKey: keyof ApplicantProfile | '';
  currentValue: string;
}

export interface FormRequiredDoc {
  docName: string;
  purpose: string;
  isMandatory: boolean;
  acceptedFormat: string;
}

export interface AnalyzedForm {
  id: string;
  ownerId: string;
  title: string;
  issuingAuthority: string;
  category: ServiceCategory;
  targetLanguage: SupportedLanguage;
  plainSummary: string;
  eligibilityHighlights: string[];
  fields: FormFieldGuide[];
  requiredDocuments: FormRequiredDoc[];
  consistencyAlerts: string[];
  createdAt?: unknown;
}

export interface VoiceExtractedField {
  fieldLabel: string;
  formattedValue: string;
  profileKey: keyof ApplicantProfile | '';
  confidenceNote: string;
  uncertain?: boolean;
}

export interface VoiceParseResult {
  rawTranscript: string;
  detectedLanguage: string;
  officialEnglishTranslation: string;
  assistantReply: string;
  suggestedNavigation: WorkspaceSection | '';
  requestedLanguage?: SupportedLanguage | '';
  actionCommand?: string;
  extractedFields: VoiceExtractedField[];
  followUpQuestion: string;
  readBackConfirmation: string;
}

export interface VoiceFillFieldUpdate {
  fieldId: string;
  fieldName: string;
  formattedValue: string;
  mappedProfileKey: string;
  uncertain?: boolean;
}

export interface VoiceFillResponse {
  rawTranscript: string;
  officialEnglishTranslation: string;
  unclearAnswer?: boolean;
  extractedKeyValues?: Array<{ label: string; value: string }>;
  uncertainFieldIds?: string[];
  fieldUpdates: VoiceFillFieldUpdate[];
  spokenConfirmation: string;
  nextEmptyFieldId: string;
  error?: string;
  retryable?: boolean;
}

export type DocumentCategory =
  | 'Identity'
  | 'Income'
  | 'Community / Caste'
  | 'Residence / Domicile'
  | 'Education'
  | 'Bank / Financial'
  | 'Other';

export interface WalletDocument {
  id: string;
  ownerId: string;
  name: string;
  category: DocumentCategory;
  docNumberMasked: string;
  issuedBy: string;
  issueDate: string;
  expiryDate: string | null;
  fileType: string;
  fileName?: string;
  fileSizeBytes?: number;
  storagePath?: string;
  downloadUrl?: string;
  consentApprovedForApps: boolean;
  notes: string;
  isDemo: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ApplicationStatus =
  | 'Drafting'
  | 'Submitted'
  | 'Pending Verification'
  | 'Action Required'
  | 'Approved';

export type StatusSourceType =
  | 'Receipt extracted'
  | 'User updated'
  | 'Demo example';

export interface ApplicationStage {
  label: string;
  status: 'Completed' | 'In progress' | 'Awaiting official update';
  date: string;
}

export interface TrackedApplication {
  id: string;
  ownerId: string;
  applicationNumber: string;
  title: string;
  portalName: string;
  officialStatusUrl: string;
  category: ServiceCategory;
  submissionDate: string;
  deadlineOrAdmitDate: string;
  status: ApplicationStatus;
  sourceType: StatusSourceType;
  stages: ApplicationStage[];
  notes: string;
  isDemo: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type GrievanceIssueType =
  | 'Delayed Verification'
  | 'RTI Status Request (RTI Act 2005)'
  | 'Scholarship Disbursement Delay'
  | 'Document Rejection Appeal';

export interface GrievanceDraft {
  id: string;
  ownerId: string;
  applicationId: string;
  applicationNumber: string;
  schemeName: string;
  issueType: GrievanceIssueType;
  regionalLanguage: SupportedLanguage;
  englishLetter: string;
  regionalLetter: string;
  officialPortalName: string;
  officialPortalUrl: string;
  proceduralSteps: string[];
  createdAt?: unknown;
}

export interface DeadlineReminder {
  id: string;
  ownerId: string;
  title: string;
  dueDate: string;
  channel: 'Browser Notification' | 'Calendar Export' | 'In-App Reminder';
  completed: boolean;
  createdAt?: unknown;
}

export interface WorkspaceState {
  profile: ApplicantProfile;
  familyMembers: FamilyMemberProfile[];
  documents: WalletDocument[];
  analyzedForms: AnalyzedForm[];
  applications: TrackedApplication[];
  grievances: GrievanceDraft[];
  reminders: DeadlineReminder[];
}
