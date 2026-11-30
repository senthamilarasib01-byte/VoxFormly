import type { ApplicantProfile, ServiceCategory } from '../types/voxformly';

export interface SampleFormTemplate {
  id: string;
  title: string;
  authority: string;
  category: ServiceCategory;
  shortDesc: string;
  rawText: string;
}

export const SAMPLE_FORMS: SampleFormTemplate[] = [
  {
    id: 'tpl-scholarship',
    title: 'Post-Matric State Scholarship Application (2026-27)',
    authority: 'Department of Backward Classes & Minorities Welfare',
    category: 'Education',
    shortDesc: 'Tuition, hostel maintenance & book allowance for undergraduate students.',
    rawText: `POST-MATRIC SCHOLARSHIP APPLICATION FORM (ACADEMIC YEAR 2026-27)
Issuing Authority: State Directorate of Collegiate & Welfare Scholarships
Eligibility: Resident students enrolled in recognized UG/PG institutions with annual family income below ₹2,50,000 and minimum 60% attendance.
Section A - Applicant Identity:
1. Full Name (as per Aadhaar / SSLC Certificate) [Mandatory]
2. Father / Mother / Guardian Full Name [Mandatory]
3. Date of Birth (DD/MM/YYYY) [Mandatory]
4. Community / Caste Category & Certificate Number [Mandatory]
5. Masked Aadhaar Reference (No OTP shared) [Mandatory]
Section B - Household & Academic Details:
6. Annual Family Income (from all sources, certified by Tahsildar) [Mandatory]
7. Current Institution Name & Course Enrolled [Mandatory]
8. Previous Semester Percentage / CGPA [Optional for First Year]
9. Bank Account IFSC Code (Aadhaar-seeded DBT account) [Mandatory]
Required Enclosures: Valid Income Certificate (issued within 12 months), Permanent Community Certificate, Aadhaar Copy, Bonafide / Semester Marksheet, Bank Passbook Front Page.`,
  },
  {
    id: 'tpl-ssc',
    title: 'SSC Combined Graduate Level (CGL) Examination OTR',
    authority: 'Staff Selection Commission (Govt. of India)',
    category: 'Employment',
    shortDesc: 'One-Time Registration & exam center preference for Group B & C recruitment.',
    rawText: `STAFF SELECTION COMMISSION - COMBINED GRADUATE LEVEL EXAMINATION FORM
Authority: Staff Selection Commission (SSC)
Eligibility: Bachelor's degree from a recognized university; Age limit 18-30 years (relaxation as per category norms).
Fields:
1. Candidate Name (Strictly matching Matriculation / 10th Board Certificate, without salutations) [Mandatory]
2. Father's Name [Mandatory]
3. Date of Birth (DD/MM/YYYY) [Mandatory]
4. Gender [Mandatory]
5. Mobile Number & Active Email Address [Mandatory]
6. Category (General / EWS / OBC / SC / ST) [Mandatory]
7. Highest Educational Qualification & Passing Year [Mandatory]
8. Permanent Residential Address with PIN Code [Mandatory]
9. Preferred Examination Region / City [Mandatory]
Required Documents: Matriculation Certificate (DOB proof), Degree Marksheet, Category Certificate (if claiming reservation), Recent Passport Photograph & Signature.`,
  },
  {
    id: 'tpl-community-income',
    title: 'Integrated Citizen Revenue Certificate (Income & Residence)',
    authority: 'State e-Sevai / Revenue Department',
    category: 'Citizen services',
    shortDesc: 'Official Tahsildar-verified annual income and domicile proof.',
    rawText: `APPLICATION FOR INTEGRATED INCOME & RESIDENCE CERTIFICATE
Issuing Office: Revenue Tahsildar Office
Required Details:
1. Applicant Full Name [Mandatory]
2. Father / Spouse Name [Mandatory]
3. Current Residential Address, District & State [Mandatory]
4. PIN Code [Mandatory]
5. Total Annual Household Income from Salary, Agriculture, Business & Pension (in INR) [Mandatory]
6. Purpose of Certificate (Scholarship / Employment / Welfare Scheme) [Mandatory]
Required Enclosures: Aadhaar Card, Ration Card / Smart Family Card, Self-Declaration signed by applicant, Employer Salary Slip or Village Administrative Officer report.`,
  },
  {
    id: 'tpl-svanidhi',
    title: 'PM SVANidhi Street Vendor Micro-Credit Working Capital Form',
    authority: 'Ministry of Housing & Urban Affairs',
    category: 'Livelihood',
    shortDesc: 'Collateral-free working capital loan for urban street vendors & micro-traders.',
    rawText: `PM SVANidhi URBAN STREET VENDOR WORKING CAPITAL APPLICATION
Eligibility: Urban street vendors holding Certificate of Vending (CoV) or Letter of Recommendation (LoR) from Urban Local Body.
Fields:
1. Vendor Full Name [Mandatory]
2. Mobile Number linked with Aadhaar [Mandatory]
3. Vending Zone / Ward District & State [Mandatory]
4. Nature of Trade (Vegetables, Tea Stall, Artisan, Tailoring, etc.) [Mandatory]
5. Monthly / Annual Household Income [Mandatory]
6. Bank Name & IFSC Code for Direct Loan Disbursement [Mandatory]
Required Documents: Aadhaar Card, Certificate of Vending / ULB Letter of Recommendation, Active Savings Bank Passbook.`,
  },
  {
    id: 'tpl-senior-pension',
    title: 'Indira Gandhi National Old Age Pension Scheme (IGNOAPS)',
    authority: 'Department of Social Welfare & Senior Citizen Care',
    category: 'Senior citizens',
    shortDesc: 'Monthly pension support for senior citizens aged 60+ from low-income households.',
    rawText: `SENIOR CITIZEN SOCIAL SECURITY PENSION APPLICATION
Eligibility: Citizen aged 60 years or above belonging to BPL / low-income household.
Fields:
1. Senior Citizen Full Name [Mandatory]
2. Date of Birth & Age Proof Reference [Mandatory]
3. Residential Address, District & PIN Code [Mandatory]
4. Annual Family Income [Mandatory]
5. Aadhaar-linked Bank Account IFSC & Bank Name [Mandatory]
6. Nominee / Guardian Contact Number [Optional]
Required Documents: Age Proof (Aadhaar / Voter ID / Birth Certificate), Income Certificate or BPL Card, Bank Passbook Copy, Passport Photograph.`,
  },
];

export interface PortalFieldSpec {
  portalFieldId: string;
  portalLabel: string;
  profileKey: keyof ApplicantProfile;
  inputType: 'text' | 'email' | 'select';
  required: boolean;
}

export interface SupportedPortalSpec {
  id: string;
  name: string;
  domain: string;
  purpose: string;
  category: ServiceCategory;
  portalNote: string;
  fields: PortalFieldSpec[];
}

export const SUPPORTED_PORTALS: SupportedPortalSpec[] = [
  {
    id: 'portal-scholarship',
    name: 'State Scholarship Portal',
    domain: 'scholarships.gov.in / ssp.tn.gov.in',
    purpose: 'Post-matric & merit-cum-means scholarships',
    category: 'Education',
    portalNote: 'CAPTCHA and Aadhaar OTP verification remain strictly manual for security.',
    fields: [
      { portalFieldId: 'ssp_fullname', portalLabel: 'Student Full Name (as per Aadhaar)', profileKey: 'fullName', inputType: 'text', required: true },
      { portalFieldId: 'ssp_guardian', portalLabel: 'Father / Guardian Name', profileKey: 'fatherOrGuardianName', inputType: 'text', required: true },
      { portalFieldId: 'ssp_dob', portalLabel: 'Date of Birth (DD/MM/YYYY)', profileKey: 'dateOfBirth', inputType: 'text', required: true },
      { portalFieldId: 'ssp_income', portalLabel: 'Annual Family Income (INR)', profileKey: 'annualFamilyIncome', inputType: 'text', required: true },
      { portalFieldId: 'ssp_community', portalLabel: 'Community / Reservation Category', profileKey: 'communityCategory', inputType: 'text', required: true },
      { portalFieldId: 'ssp_institution', portalLabel: 'College / Institution Name', profileKey: 'institutionName', inputType: 'text', required: true },
      { portalFieldId: 'ssp_ifsc', portalLabel: 'DBT Bank IFSC Code', profileKey: 'bankIfsc', inputType: 'text', required: true },
      { portalFieldId: 'ssp_district', portalLabel: 'Home District', profileKey: 'district', inputType: 'text', required: true },
    ],
  },
  {
    id: 'portal-ssc',
    name: 'SSC Recruitment Portal',
    domain: 'ssc.gov.in',
    purpose: 'Government recruitment (CGL, CHSL, MTS)',
    category: 'Employment',
    portalNote: 'Maps One-Time Registration (OTR) personal & academic details; never stores portal passwords.',
    fields: [
      { portalFieldId: 'ssc_name', portalLabel: 'Candidate Name (10th Certificate)', profileKey: 'fullName', inputType: 'text', required: true },
      { portalFieldId: 'ssc_father', portalLabel: "Father's Name", profileKey: 'fatherOrGuardianName', inputType: 'text', required: true },
      { portalFieldId: 'ssc_dob', portalLabel: 'Date of Birth', profileKey: 'dateOfBirth', inputType: 'text', required: true },
      { portalFieldId: 'ssc_gender', portalLabel: 'Gender', profileKey: 'gender', inputType: 'text', required: true },
      { portalFieldId: 'ssc_email', portalLabel: 'Primary Email ID', profileKey: 'email', inputType: 'email', required: true },
      { portalFieldId: 'ssc_mobile', portalLabel: 'Mobile Number', profileKey: 'phone', inputType: 'text', required: true },
      { portalFieldId: 'ssc_qual', portalLabel: 'Highest Educational Qualification', profileKey: 'highestQualification', inputType: 'text', required: true },
      { portalFieldId: 'ssc_pincode', portalLabel: 'Permanent Address PIN Code', profileKey: 'pincode', inputType: 'text', required: true },
    ],
  },
  {
    id: 'portal-upsc',
    name: 'UPSC OTR Portal',
    domain: 'upsconline.nic.in',
    purpose: 'Civil services & central examinations',
    category: 'Employment',
    portalNote: 'Populates personal identity & correspondence fields; manual photo/CAPTCHA verification required.',
    fields: [
      { portalFieldId: 'upsc_name', portalLabel: 'Applicant Full Name', profileKey: 'fullName', inputType: 'text', required: true },
      { portalFieldId: 'upsc_father', portalLabel: "Father's / Guardian's Name", profileKey: 'fatherOrGuardianName', inputType: 'text', required: true },
      { portalFieldId: 'upsc_dob', portalLabel: 'Date of Birth', profileKey: 'dateOfBirth', inputType: 'text', required: true },
      { portalFieldId: 'upsc_cat', portalLabel: 'Community Category', profileKey: 'communityCategory', inputType: 'text', required: true },
      { portalFieldId: 'upsc_addr', portalLabel: 'Correspondence Address', profileKey: 'address', inputType: 'text', required: true },
      { portalFieldId: 'upsc_state', portalLabel: 'State of Domicile', profileKey: 'state', inputType: 'text', required: true },
    ],
  },
  {
    id: 'portal-nta',
    name: 'NTA Examination Portal',
    domain: 'exams.nta.ac.in',
    purpose: 'National entrance examinations (CUET, JEE, NEET)',
    category: 'Education',
    portalNote: 'Aligns applicant academic & family income metadata prior to fee payment.',
    fields: [
      { portalFieldId: 'nta_cand', portalLabel: "Candidate's Name", profileKey: 'fullName', inputType: 'text', required: true },
      { portalFieldId: 'nta_parent', portalLabel: "Father's / Guardian's Name", profileKey: 'fatherOrGuardianName', inputType: 'text', required: true },
      { portalFieldId: 'nta_dob', portalLabel: 'Date of Birth', profileKey: 'dateOfBirth', inputType: 'text', required: true },
      { portalFieldId: 'nta_income', portalLabel: 'Annual Family Income', profileKey: 'annualFamilyIncome', inputType: 'text', required: true },
      { portalFieldId: 'nta_state', portalLabel: 'State / UT of Eligibility', profileKey: 'state', inputType: 'text', required: true },
      { portalFieldId: 'nta_email', portalLabel: 'Registered Email', profileKey: 'email', inputType: 'email', required: true },
    ],
  },
  {
    id: 'portal-citizen',
    name: 'State Citizen e-Services Portal',
    domain: 'tnesevai.tn.gov.in / serviceonline.gov.in',
    purpose: 'Income, community & residence certificates',
    category: 'Citizen services',
    portalNote: 'Pre-populates Tahsildar revenue form fields with user-approved wallet references.',
    fields: [
      { portalFieldId: 'cit_name', portalLabel: 'Applicant Name', profileKey: 'fullName', inputType: 'text', required: true },
      { portalFieldId: 'cit_addr', portalLabel: 'Door No. & Street Address', profileKey: 'address', inputType: 'text', required: true },
      { portalFieldId: 'cit_dist', portalLabel: 'District', profileKey: 'district', inputType: 'text', required: true },
      { portalFieldId: 'cit_pin', portalLabel: 'PIN Code', profileKey: 'pincode', inputType: 'text', required: true },
      { portalFieldId: 'cit_inc', portalLabel: 'Declared Annual Income', profileKey: 'annualFamilyIncome', inputType: 'text', required: true },
      { portalFieldId: 'cit_aadhaar', portalLabel: 'Masked Aadhaar Ref', profileKey: 'aadhaarMasked', inputType: 'text', required: false },
    ],
  },
];

export const CATEGORY_CATALOG: Array<{
  category: ServiceCategory;
  examples: string;
  portals: string;
  summary: string;
}> = [
  {
    category: 'Education',
    examples: 'Post-Matric Scholarships, CUET, JEE, University Admissions',
    portals: 'NSP, State Scholarship Portals, NTA',
    summary: 'Plain-language field guides, income & caste verification checks, and admit card reminders.',
  },
  {
    category: 'Employment',
    examples: 'SSC CGL, UPSC OTR, State PSC, Railway Recruitment',
    portals: 'SSC, UPSC, State Public Service Portals',
    summary: 'Exact name & DOB matching checks against 10th certificates plus one-click OTR autofill.',
  },
  {
    category: 'Government welfare',
    examples: 'Ration Card Updates, Housing Aid, Maternity & Health Schemes',
    portals: 'State Welfare Portals, UMANG',
    summary: 'Eligibility breakdowns in regional languages with zero jargon.',
  },
  {
    category: 'Livelihood',
    examples: 'PM SVANidhi, MUDRA Micro-Credit, Artisan & Street Vendor Aid',
    portals: 'JanSamarth, Municipal ULB Portals',
    summary: 'Voice-assisted loan & registration filling for small business owners and street vendors.',
  },
  {
    category: 'Citizen services',
    examples: 'Income Certificate, Community Certificate, Residence / Domicile',
    portals: 'e-Sevai, MeeSeva, ServicePlus',
    summary: 'Expiry reminders on 12-month certificates and automated document readiness checklists.',
  },
  {
    category: 'Senior citizens',
    examples: 'IGNOAPS Old Age Pension, Life Certificate & Medical Assistance',
    portals: 'NSAP, State Social Welfare Portals',
    summary: 'Speak comfortably in Tamil, Hindi, Telugu, Malayalam, or Marathi without typing.',
  },
];
