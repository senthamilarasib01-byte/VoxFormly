import type {
  ApplicantProfile,
  FormFieldGuide,
  VoiceFillResponse,
} from '../types/voxformly';

export interface ProgrammaticSchemaMappingResult {
  updatesByFieldId: Map<string, string>;
  appliedFieldIds: string[];
  uncertainIds: string[];
  missingMandatoryIds: string[];
  updatedFields: FormFieldGuide[];
  unmappedTokens: Array<{ label: string; value: string }>;
  profileUpdates: Partial<ApplicantProfile>;
}

const VALID_PROFILE_KEYS = new Set<keyof ApplicantProfile>([
  'fullName',
  'fatherOrGuardianName',
  'dateOfBirth',
  'gender',
  'email',
  'phone',
  'state',
  'district',
  'address',
  'pincode',
  'aadhaarMasked',
  'annualFamilyIncome',
  'communityCategory',
  'highestQualification',
  'institutionName',
  'bankName',
  'bankIfsc',
]);

export const APPLICANT_PROFILE_FORM_SCHEMA: FormFieldGuide[] = [
  {
    id: 'profile_fullName',
    fieldName: 'Full Name',
    sectionName: 'Applicant Identity',
    isMandatory: true,
    fieldType: 'text',
    plainExplanation: 'Full legal name as printed on Aadhaar or school certificate',
    localizedExplanation: 'Full legal name',
    exampleAnswer: 'Senthamilarasi B',
    commonMistake: 'Using nicknames instead of official name',
    mappedProfileKey: 'fullName',
    currentValue: '',
  },
  {
    id: 'profile_fatherOrGuardianName',
    fieldName: 'Father / Mother / Guardian Name',
    sectionName: 'Applicant Identity',
    isMandatory: true,
    fieldType: 'text',
    plainExplanation: 'Parent or legal guardian full name',
    localizedExplanation: 'Parent or guardian name',
    exampleAnswer: 'Balasubramanian K',
    commonMistake: 'Omitting initials',
    mappedProfileKey: 'fatherOrGuardianName',
    currentValue: '',
  },
  {
    id: 'profile_dateOfBirth',
    fieldName: 'Date of Birth',
    sectionName: 'Applicant Identity',
    isMandatory: true,
    fieldType: 'date',
    plainExplanation: 'Date of birth in DD/MM/YYYY format',
    localizedExplanation: 'Date of birth',
    exampleAnswer: '14/05/2003',
    commonMistake: 'Swapping day and month',
    mappedProfileKey: 'dateOfBirth',
    currentValue: '',
  },
  {
    id: 'profile_gender',
    fieldName: 'Gender',
    sectionName: 'Applicant Identity',
    isMandatory: false,
    fieldType: 'select',
    options: ['Female', 'Male', 'Transgender', 'Other'],
    plainExplanation: 'Applicant gender',
    localizedExplanation: 'Gender',
    exampleAnswer: 'Female',
    commonMistake: 'Leaving blank when required',
    mappedProfileKey: 'gender',
    currentValue: '',
  },
  {
    id: 'profile_phone',
    fieldName: 'Mobile Number',
    sectionName: 'Contact & Address',
    isMandatory: true,
    fieldType: 'text',
    plainExplanation: '10-digit active mobile number',
    localizedExplanation: 'Mobile number',
    exampleAnswer: '9876543210',
    commonMistake: 'Typing fewer than 10 digits',
    mappedProfileKey: 'phone',
    currentValue: '',
  },
  {
    id: 'profile_email',
    fieldName: 'Email Address',
    sectionName: 'Contact & Address',
    isMandatory: false,
    fieldType: 'text',
    plainExplanation: 'Active email address for portal alerts',
    localizedExplanation: 'Email address',
    exampleAnswer: 'applicant@example.com',
    commonMistake: 'Misspelling domain name',
    mappedProfileKey: 'email',
    currentValue: '',
  },
  {
    id: 'profile_address',
    fieldName: 'Residential Address',
    sectionName: 'Contact & Address',
    isMandatory: true,
    fieldType: 'text',
    plainExplanation: 'House/door number, street, village or locality',
    localizedExplanation: 'Residential address',
    exampleAnswer: '14 Anna Nagar East',
    commonMistake: 'Missing door number or street',
    mappedProfileKey: 'address',
    currentValue: '',
  },
  {
    id: 'profile_district',
    fieldName: 'District',
    sectionName: 'Contact & Address',
    isMandatory: true,
    fieldType: 'text',
    plainExplanation: 'District name',
    localizedExplanation: 'District',
    exampleAnswer: 'Madurai',
    commonMistake: 'Writing taluk instead of district',
    mappedProfileKey: 'district',
    currentValue: '',
  },
  {
    id: 'profile_state',
    fieldName: 'State',
    sectionName: 'Contact & Address',
    isMandatory: true,
    fieldType: 'text',
    plainExplanation: 'State or Union Territory',
    localizedExplanation: 'State',
    exampleAnswer: 'Tamil Nadu',
    commonMistake: 'Using informal abbreviations',
    mappedProfileKey: 'state',
    currentValue: '',
  },
  {
    id: 'profile_pincode',
    fieldName: 'PIN Code',
    sectionName: 'Contact & Address',
    isMandatory: true,
    fieldType: 'text',
    plainExplanation: '6-digit postal PIN code',
    localizedExplanation: 'PIN code',
    exampleAnswer: '625020',
    commonMistake: 'Entering 5 digits',
    mappedProfileKey: 'pincode',
    currentValue: '',
  },
  {
    id: 'profile_aadhaarMasked',
    fieldName: 'Aadhaar Number (Masked)',
    sectionName: 'Eligibility & Education',
    isMandatory: false,
    fieldType: 'text',
    plainExplanation: 'Last 4 digits or masked Aadhaar number',
    localizedExplanation: 'Aadhaar number',
    exampleAnswer: 'XXXX-XXXX-4821',
    commonMistake: 'Entering wrong last 4 digits',
    mappedProfileKey: 'aadhaarMasked',
    currentValue: '',
  },
  {
    id: 'profile_communityCategory',
    fieldName: 'Community / Caste Category',
    sectionName: 'Eligibility & Education',
    isMandatory: false,
    fieldType: 'select',
    options: ['General', 'OBC', 'BC', 'MBC', 'SC', 'ST', 'EWS'],
    plainExplanation: 'Social category on community certificate',
    localizedExplanation: 'Community category',
    exampleAnswer: 'BC',
    commonMistake: 'Selecting sub-caste instead of official category',
    mappedProfileKey: 'communityCategory',
    currentValue: '',
  },
  {
    id: 'profile_annualFamilyIncome',
    fieldName: 'Annual Family Income',
    sectionName: 'Eligibility & Education',
    isMandatory: false,
    fieldType: 'text',
    plainExplanation: 'Total yearly family income in INR',
    localizedExplanation: 'Annual family income',
    exampleAnswer: '₹1,20,000',
    commonMistake: 'Entering monthly income instead of annual',
    mappedProfileKey: 'annualFamilyIncome',
    currentValue: '',
  },
  {
    id: 'profile_highestQualification',
    fieldName: 'Highest Qualification / Course',
    sectionName: 'Eligibility & Education',
    isMandatory: false,
    fieldType: 'text',
    plainExplanation: 'Current or highest completed degree/class',
    localizedExplanation: 'Education qualification',
    exampleAnswer: 'B.Sc Computer Science',
    commonMistake: 'Omitting stream or year',
    mappedProfileKey: 'highestQualification',
    currentValue: '',
  },
  {
    id: 'profile_institutionName',
    fieldName: 'School / College / Institution Name',
    sectionName: 'Eligibility & Education',
    isMandatory: false,
    fieldType: 'text',
    plainExplanation: 'Official name of school, college, or university',
    localizedExplanation: 'Institution name',
    exampleAnswer: 'Madurai Kamaraj University',
    commonMistake: 'Using unexpanded acronyms',
    mappedProfileKey: 'institutionName',
    currentValue: '',
  },
  {
    id: 'profile_bankName',
    fieldName: 'Bank Name',
    sectionName: 'Bank Details',
    isMandatory: false,
    fieldType: 'text',
    plainExplanation: 'Name of bank holding applicant account',
    localizedExplanation: 'Bank name',
    exampleAnswer: 'State Bank of India',
    commonMistake: 'Writing branch name only',
    mappedProfileKey: 'bankName',
    currentValue: '',
  },
  {
    id: 'profile_bankIfsc',
    fieldName: 'Bank IFSC Code',
    sectionName: 'Bank Details',
    isMandatory: false,
    fieldType: 'text',
    plainExplanation: '11-character bank branch IFSC code',
    localizedExplanation: 'IFSC code',
    exampleAnswer: 'SBIN0001234',
    commonMistake: 'Confusing zero 0 with letter O',
    mappedProfileKey: 'bankIfsc',
    currentValue: '',
  },
];

export function buildProfileSchemaWithValues(
  profile: Partial<ApplicantProfile>,
): FormFieldGuide[] {
  return APPLICANT_PROFILE_FORM_SCHEMA.map((f) => ({
    ...f,
    currentValue: f.mappedProfileKey
      ? String(profile[f.mappedProfileKey] ?? '').trim()
      : '',
  }));
}

function normalizeTokenKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const KEY_SYNONYMS: Array<{ profileKey: keyof ApplicantProfile; terms: string[] }> = [
  {
    profileKey: 'fullName',
    terms: ['full name', 'applicant name', 'candidate name', 'student name', 'name'],
  },
  {
    profileKey: 'fatherOrGuardianName',
    terms: ['father', 'guardian', 'mother', 'parent', 'spouse'],
  },
  {
    profileKey: 'dateOfBirth',
    terms: ['date of birth', 'dob', 'birth date', 'birthday'],
  },
  { profileKey: 'gender', terms: ['gender', 'sex'] },
  { profileKey: 'email', terms: ['email', 'e mail', 'mail id'] },
  {
    profileKey: 'phone',
    terms: ['phone', 'mobile', 'contact number', 'telephone', 'whatsapp'],
  },
  { profileKey: 'district', terms: ['district', 'zilla'] },
  { profileKey: 'state', terms: ['state', 'domicile', 'province'] },
  {
    profileKey: 'pincode',
    terms: ['pincode', 'pin code', 'postal code', 'zip'],
  },
  {
    profileKey: 'address',
    terms: ['address', 'residential', 'correspondence', 'permanent address', 'street'],
  },
  { profileKey: 'aadhaarMasked', terms: ['aadhaar', 'aadhar', 'uid'] },
  {
    profileKey: 'annualFamilyIncome',
    terms: ['annual income', 'family income', 'income', 'salary'],
  },
  {
    profileKey: 'communityCategory',
    terms: ['community', 'caste', 'category', 'reservation'],
  },
  {
    profileKey: 'highestQualification',
    terms: ['qualification', 'education', 'degree', 'course', 'class', 'study'],
  },
  {
    profileKey: 'institutionName',
    terms: ['institution', 'college', 'school', 'university', 'institute'],
  },
  { profileKey: 'bankName', terms: ['bank name', 'bank'] },
  { profileKey: 'bankIfsc', terms: ['ifsc', 'ifsc code'] },
];

function matchSelectOption(value: string, options: string[]): string {
  const clean = value.trim();
  if (!clean || options.length === 0) return clean;
  const lower = clean.toLowerCase();

  const exact = options.find((o) => o.trim().toLowerCase() === lower);
  if (exact) return exact;

  const partial = options.find((o) => {
    const ol = o.trim().toLowerCase();
    return ol.includes(lower) || lower.includes(ol);
  });
  if (partial) return partial;

  return clean;
}

function normalizeCheckboxValue(value: string): string {
  const lower = value.trim().toLowerCase();
  if (
    ['yes', 'y', 'true', '1', 'checked', 'agree', 'ஆம்', 'हाँ', 'ok'].some(
      (k) => lower === k || lower.startsWith(`${k} `),
    )
  ) {
    return 'Yes';
  }
  if (['no', 'n', 'false', '0', 'unchecked', 'இல்லை', 'नहीं'].includes(lower)) {
    return 'No';
  }
  return value.trim();
}

function formatDateValueForField(value: string, field: FormFieldGuide): string {
  const trimmed = value.trim();
  if (!trimmed) return trimmed;
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(trimmed);

  const example = (field.exampleAnswer || '').trim();
  const wantsIso =
    /^\d{4}-\d{2}-\d{2}$/.test(example) ||
    example.toUpperCase().includes('YYYY-MM-DD');
  if (wantsIso && dmyMatch) {
    const [, dd, mm, yyyy] = dmyMatch;
    return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }
  if (!wantsIso && isoMatch) {
    const [, yyyy, mm, dd] = isoMatch;
    return `${dd}/${mm}/${yyyy}`;
  }
  return trimmed;
}

export function normalizeValueForFieldSchema(
  field: FormFieldGuide,
  rawValue: string,
): string {
  const trimmed = rawValue.trim();
  if (!trimmed) return '';

  if (field.fieldType === 'checkbox') {
    return normalizeCheckboxValue(trimmed);
  }
  if (field.fieldType === 'select' && Array.isArray(field.options) && field.options.length > 0) {
    return matchSelectOption(trimmed, field.options);
  }
  if (field.fieldType === 'date') {
    return formatDateValueForField(trimmed, field);
  }
  if (field.mappedProfileKey === 'bankIfsc') {
    return trimmed.toUpperCase().replace(/\s+/g, '');
  }
  if (field.mappedProfileKey === 'email') {
    return trimmed.toLowerCase().replace(/\s+/g, '');
  }
  if (field.mappedProfileKey === 'phone') {
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length >= 10) {
      return digits.slice(-10);
    }
    return trimmed;
  }
  if (field.mappedProfileKey === 'pincode') {
    const digits = trimmed.replace(/\D/g, '');
    return digits.length === 6 ? digits : trimmed;
  }
  return trimmed;
}

function findMatchingFieldForToken(
  fields: FormFieldGuide[],
  tokenLabel: string,
  alreadyMappedIds: Set<string>,
): FormFieldGuide | undefined {
  const normLabel = normalizeTokenKey(tokenLabel);
  if (!normLabel) return undefined;

  const eligible = fields.filter(
    (f) => !f.isOfficialUseOnly && f.fieldType !== 'official_only',
  );

  // 1. Exact or strong substring match against schema fieldName
  const byName = eligible.find((f) => {
    if (alreadyMappedIds.has(f.id)) return false;
    const normField = normalizeTokenKey(f.fieldName);
    return (
      normField === normLabel ||
      normField.includes(normLabel) ||
      normLabel.includes(normField)
    );
  });
  if (byName) return byName;

  // 2. Match via canonical profileKey synonym table
  const synonymRule = KEY_SYNONYMS.find((rule) =>
    rule.terms.some(
      (term) => normLabel === term || normLabel.includes(term) || term.includes(normLabel),
    ),
  );
  if (synonymRule) {
    const byProfileKey = eligible.find(
      (f) =>
        !alreadyMappedIds.has(f.id) && f.mappedProfileKey === synonymRule.profileKey,
    );
    if (byProfileKey) return byProfileKey;
  }

  return undefined;
}

/**
 * Programmatically resolves AI-extracted speech tokens and field updates onto
 * the exact target form schema (`FormFieldGuide[]`), enforcing official-only
 * boundaries, select option normalization, checkbox normalization, and date formatting.
 */
export function mapExtractedTokensToFormSchema(
  fields: FormFieldGuide[],
  aiResult: VoiceFillResponse,
): ProgrammaticSchemaMappingResult {
  const fieldById = new Map<string, FormFieldGuide>();
  for (const f of fields) {
    fieldById.set(f.id, f);
  }

  const updatesByFieldId = new Map<string, string>();
  const uncertainSet = new Set<string>(
    (aiResult.uncertainFieldIds || []).filter((id) => fieldById.has(id)),
  );
  const mappedIds = new Set<string>();
  const profileUpdates: Partial<ApplicantProfile> = {};

  // Pass 1: Direct schema updates returned by AI
  for (const upd of aiResult.fieldUpdates || []) {
    const rawVal = String(upd.formattedValue || '').trim();
    if (!rawVal) continue;

    let targetField = upd.fieldId ? fieldById.get(upd.fieldId) : undefined;
    if (!targetField && upd.fieldName) {
      targetField = findMatchingFieldForToken(fields, upd.fieldName, mappedIds);
    }
    if (!targetField && upd.mappedProfileKey) {
      targetField = fields.find(
        (f) =>
          !f.isOfficialUseOnly &&
          f.fieldType !== 'official_only' &&
          f.mappedProfileKey === upd.mappedProfileKey,
      );
    }
    if (!targetField || targetField.isOfficialUseOnly || targetField.fieldType === 'official_only') {
      continue;
    }

    const normalized = normalizeValueForFieldSchema(targetField, rawVal);
    if (!normalized) continue;

    updatesByFieldId.set(targetField.id, normalized);
    mappedIds.add(targetField.id);

    if (upd.uncertain) {
      uncertainSet.add(targetField.id);
    } else if (!(aiResult.uncertainFieldIds || []).includes(targetField.id)) {
      uncertainSet.delete(targetField.id);
    }

    const pKey = (targetField.mappedProfileKey || upd.mappedProfileKey) as keyof ApplicantProfile;
    if (
      pKey &&
      VALID_PROFILE_KEYS.has(pKey) &&
      !uncertainSet.has(targetField.id)
    ) {
      (profileUpdates as Record<string, string>)[pKey] = normalized;
    }
  }

  // Pass 2: Programmatically map any remaining extractedKeyValues tokens onto unmatched schema fields
  const unmappedTokens: Array<{ label: string; value: string }> = [];
  for (const kv of aiResult.extractedKeyValues || []) {
    const label = String(kv.label || '').trim();
    const val = String(kv.value || '').trim();
    if (!label || !val) continue;

    // Check if an already-mapped field already carries this token value or matches its name
    const alreadyCovered = Array.from(mappedIds).some((id) => {
      const f = fieldById.get(id);
      if (!f) return false;
      const mappedVal = updatesByFieldId.get(id) || '';
      return (
        mappedVal.toLowerCase() === val.toLowerCase() ||
        normalizeTokenKey(f.fieldName).includes(normalizeTokenKey(label))
      );
    });
    if (alreadyCovered) continue;

    const candidate = findMatchingFieldForToken(fields, label, mappedIds);
    if (candidate) {
      const normalized = normalizeValueForFieldSchema(candidate, val);
      if (normalized) {
        updatesByFieldId.set(candidate.id, normalized);
        mappedIds.add(candidate.id);
        if (
          candidate.mappedProfileKey &&
          VALID_PROFILE_KEYS.has(candidate.mappedProfileKey)
        ) {
          (profileUpdates as Record<string, string>)[candidate.mappedProfileKey] =
            normalized;
        }
        continue;
      }
    }

    unmappedTokens.push({ label, value: val });
  }

  const updatedFields = fields.map((f) => {
    if (f.isOfficialUseOnly || f.fieldType === 'official_only') {
      return { ...f, currentValue: '' };
    }
    const nextVal = updatesByFieldId.get(f.id);
    return nextVal !== undefined ? { ...f, currentValue: nextVal } : f;
  });

  const missingMandatoryIds = updatedFields
    .filter(
      (f) =>
        !f.isOfficialUseOnly &&
        f.fieldType !== 'official_only' &&
        f.isMandatory &&
        !f.currentValue.trim(),
    )
    .map((f) => f.id);

  return {
    updatesByFieldId,
    appliedFieldIds: Array.from(updatesByFieldId.keys()),
    uncertainIds: Array.from(uncertainSet),
    missingMandatoryIds,
    updatedFields,
    unmappedTokens,
    profileUpdates,
  };
}
