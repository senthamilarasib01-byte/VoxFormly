import type { FormRequiredDoc, ServiceCategory, WalletDocument } from '../types/voxformly';

export interface ProblemWeSolveItem {
  id: string;
  title: string;
  description: string;
  actionLabel: string;
  target: 'resources-photo' | 'smart-forms' | 'resources-security' | 'wallet';
}

export const PROBLEMS_WE_SOLVE: ProblemWeSolveItem[] = [
  {
    id: 'wrong-size',
    title: 'Wrong size, format, or dimensions',
    description:
      'Portals often ask for exact KB limits, pixel dimensions, or file formats.',
    actionLabel: 'Fix photo, signature & PDF size',
    target: 'resources-photo',
  },
  {
    id: 'retyping-details',
    title: 'Typing the Same Details Again',
    description:
      'Re-entering personal details takes time and leads to mistakes.',
    actionLabel: 'Speak once · Autofill portals',
    target: 'smart-forms',
  },
  {
    id: 'sensitive-risk',
    title: 'Sensitive document risk',
    description:
      'Uploading IDs, signatures, or certificates to unknown tools can expose private information.',
    actionLabel: 'Resize privately on-device',
    target: 'resources-security',
  },
  {
    id: 'last-minute-stress',
    title: 'Last-Minute Stress',
    description:
      'Finding documents and signatures at the last moment is tough.',
    actionLabel: 'Check wallet & offline checklist',
    target: 'wallet',
  },
];

export interface EvergreenResourceGuide {
  id: string;
  title: string;
  summary: string;
  badge: string;
  toolTarget?: 'photo-200x230' | 'signature-10kb' | 'marksheet-300kb';
  steps: string[];
  voiceScript: string;
}

export const EVERGREEN_GUIDES: EvergreenResourceGuide[] = [
  {
    id: 'signature-10kb',
    title: 'Signature under 10KB',
    summary:
      'Exact advice for tight signature upload limits on exam and government portals.',
    badge: '140×60 px · JPG <= 10 KB',
    toolTarget: 'signature-10kb',
    steps: [
      'Sign with dark black or blue ink on clean unruled white paper in bright daylight (avoid flash shadows).',
      'Crop tightly around your signature leaving only 3–4 mm of white margin so pixels are not wasted on blank paper.',
      'Convert to grayscale, boost contrast slightly so paper is pure white (#FFFFFF), and save as JPG under 10 KB — VoxFormly does this automatically in your browser.',
    ],
    voiceScript:
      'To keep your signature under 10 KB and readable: sign in dark ink on plain white paper, crop tightly around the signature, convert to high-contrast grayscale, and export as JPG under 10 KB using VoxFormly on-device tool.',
  },
  {
    id: 'photo-200x230',
    title: 'Photo 200x230 under 50KB',
    summary:
      'Use the right order for crop, resize, and compression when the portal checks both.',
    badge: '200×230 px · JPG <= 50 KB',
    toolTarget: 'photo-200x230',
    steps: [
      'Step 1 — Crop first to the exact 200:230 vertical portrait aspect ratio so your face is centered and never stretched.',
      'Step 2 — Resize to exactly 200 pixels wide by 230 pixels tall.',
      'Step 3 — Compress JPEG quality last until the file lands cleanly between 20 KB and 50 KB without blurring facial features.',
    ],
    voiceScript:
      'Always prepare a 200 by 230 portal photo in three steps: crop to the 200 to 230 portrait ratio first, resize to exactly 200 by 230 pixels second, and compress JPEG quality last to stay under 50 KB.',
  },
  {
    id: 'marksheet-300kb',
    title: 'Marksheet PDF under 300KB',
    summary:
      'Keep grades readable while meeting strict PDF upload limits.',
    badge: 'A4 PDF · <= 300 KB',
    toolTarget: 'marksheet-300kb',
    steps: [
      'Capture the full marksheet flat in even light without desk borders so all subject rows and total marks stay crisp.',
      'Target 110–150 DPI page scale rather than raw 12-megapixel camera resolution; text stays sharp while file size drops 90%.',
      'Always zoom to 100% on subject codes, roll number, and seal before uploading to the portal.',
    ],
    voiceScript:
      'To compress a marksheet PDF under 300 KB without losing readability, trim extra background borders, keep page resolution around 120 DPI, and inspect subject grades and roll numbers at 100 percent zoom before uploading.',
  },
  {
    id: 'keep-data-secure',
    title: 'Keep your data secure',
    summary:
      'Simple steps to protect saved information on your phone.',
    badge: 'On-Device Privacy Guide',
    steps: [
      'Process Aadhaar, signatures, and marksheets locally in your browser — VoxFormly’s image & PDF tools run 100% on your device with zero unknown third-party uploads.',
      'Mask Aadhaar numbers (show only last 4 digits like XXXX-XXXX-4821) and never save portal passwords or Aadhaar OTPs in any note or form assistant.',
      'Use Family Profile privacy toggles to lock bank details and mask IDs when filling forms on a shared device, and enable phone screen lock.',
    ],
    voiceScript:
      'Protect your documents on your phone by resizing photos and PDFs locally on-device, masking Aadhaar numbers to show only the last 4 digits, never saving portal passwords or OTPs, and turning on Family Profile privacy locks.',
  },
];

export interface ApplicationDocPreset {
  id: string;
  title: string;
  authority: string;
  category: ServiceCategory;
  requiredDocuments: FormRequiredDoc[];
}

export const APP_DOCUMENT_PRESETS: ApplicationDocPreset[] = [
  {
    id: 'preset-scholarship',
    title: 'Post-Matric State Scholarship',
    authority: 'State Welfare / NSP Portal',
    category: 'Education',
    requiredDocuments: [
      {
        docName: 'Income Certificate',
        purpose: 'Verify household income eligibility within scheme slab',
        isMandatory: true,
        acceptedFormat: 'PDF <= 300 KB',
      },
      {
        docName: 'Community / Caste Certificate',
        purpose: 'Category verification for scholarship reservation',
        isMandatory: true,
        acceptedFormat: 'PDF <= 300 KB',
      },
      {
        docName: 'Aadhaar Card (Masked Ref)',
        purpose: 'Citizen identity & DBT verification',
        isMandatory: true,
        acceptedFormat: 'PDF / JPG <= 200 KB',
      },
      {
        docName: 'Marksheet / Bonafide Certificate',
        purpose: 'Proof of enrollment and previous grades',
        isMandatory: true,
        acceptedFormat: 'Marksheet PDF <= 300 KB',
      },
      {
        docName: 'Bank Passbook Front Page',
        purpose: 'Confirm IFSC and Aadhaar-seeded DBT bank account',
        isMandatory: true,
        acceptedFormat: 'PDF / JPG <= 200 KB',
      },
    ],
  },
  {
    id: 'preset-ssc-upsc',
    title: 'SSC / UPSC / NTA Exam Registration',
    authority: 'SSC / UPSC / NTA',
    category: 'Employment',
    requiredDocuments: [
      {
        docName: 'Passport Photograph (200x230)',
        purpose: 'Admit card and biometric candidate verification',
        isMandatory: true,
        acceptedFormat: 'JPG 200x230 px <= 50 KB',
      },
      {
        docName: 'Candidate Signature',
        purpose: 'Admit card signature verification',
        isMandatory: true,
        acceptedFormat: 'JPG <= 10 KB (or 20 KB)',
      },
      {
        docName: '10th / Matriculation Marksheet',
        purpose: 'Official Date of Birth and candidate name proof',
        isMandatory: true,
        acceptedFormat: 'PDF <= 300 KB',
      },
      {
        docName: 'Photo ID (Aadhaar / Voter ID / PAN)',
        purpose: 'Exam hall identity proof',
        isMandatory: true,
        acceptedFormat: 'PDF / JPG <= 200 KB',
      },
      {
        docName: 'Category / EWS Certificate',
        purpose: 'Fee concession and reservation claim (if applicable)',
        isMandatory: false,
        acceptedFormat: 'PDF <= 300 KB',
      },
    ],
  },
  {
    id: 'preset-revenue-cert',
    title: 'Income / Residence / Community Certificate',
    authority: 'State e-Sevai / MeeSeva / Revenue Dept',
    category: 'Citizen services',
    requiredDocuments: [
      {
        docName: 'Aadhaar Card',
        purpose: 'Applicant identity verification',
        isMandatory: true,
        acceptedFormat: 'PDF / JPG <= 200 KB',
      },
      {
        docName: 'Residence / Ration / Smart Card',
        purpose: 'Current household address proof',
        isMandatory: true,
        acceptedFormat: 'PDF <= 300 KB',
      },
      {
        docName: 'Passport Photograph (200x230)',
        purpose: 'Printed on issued e-certificate',
        isMandatory: true,
        acceptedFormat: 'JPG 200x230 px <= 50 KB',
      },
      {
        docName: 'Salary Slip / Self-Declaration',
        purpose: 'Supports declared annual household income',
        isMandatory: true,
        acceptedFormat: 'PDF <= 300 KB',
      },
    ],
  },
  {
    id: 'preset-senior-pension',
    title: 'Senior Citizen Pension (IGNOAPS)',
    authority: 'Social Welfare Department',
    category: 'Senior citizens',
    requiredDocuments: [
      {
        docName: 'Age Proof (Aadhaar / Voter ID)',
        purpose: 'Confirm age 60+ eligibility',
        isMandatory: true,
        acceptedFormat: 'PDF / JPG <= 200 KB',
      },
      {
        docName: 'Income / BPL Certificate',
        purpose: 'Verify household pension eligibility',
        isMandatory: true,
        acceptedFormat: 'PDF <= 300 KB',
      },
      {
        docName: 'Bank Passbook Copy',
        purpose: 'Monthly pension direct bank credit',
        isMandatory: true,
        acceptedFormat: 'PDF / JPG <= 200 KB',
      },
      {
        docName: 'Passport Photograph (200x230)',
        purpose: 'Beneficiary record verification',
        isMandatory: true,
        acceptedFormat: 'JPG 200x230 px <= 50 KB',
      },
    ],
  },
];

export type FeeApplicantCategory = 'General / OBC / EWS' | 'SC / ST / PwD / Female';

export interface ApplicationFeePreset {
  id: string;
  title: string;
  portalName: string;
  baseFeeGeneral: number;
  baseFeeExempt: number;
  portalServiceFee: number;
  biometricOrPrintEstimate: number;
  exemptionNote: string;
}

export const APPLICATION_FEE_PRESETS: ApplicationFeePreset[] = [
  {
    id: 'fee-ssc-cgl',
    title: 'SSC CGL / CHSL Examination',
    portalName: 'ssc.gov.in',
    baseFeeGeneral: 100,
    baseFeeExempt: 0,
    portalServiceFee: 0,
    biometricOrPrintEstimate: 30,
    exemptionNote: 'Women candidates, SC, ST, PwBD, and Ex-Servicemen pay ₹0 official exam fee.',
  },
  {
    id: 'fee-upsc-cse',
    title: 'UPSC Civil Services (Prelims)',
    portalName: 'upsconline.nic.in',
    baseFeeGeneral: 100,
    baseFeeExempt: 0,
    portalServiceFee: 0,
    biometricOrPrintEstimate: 30,
    exemptionNote: 'Female, SC, ST, and PwBD candidates are 100% exempted from UPSC application fee.',
  },
  {
    id: 'fee-nta-cuet',
    title: 'NTA CUET (UG) Registration (Up to 3 Subjects)',
    portalName: 'exams.nta.ac.in',
    baseFeeGeneral: 1000,
    baseFeeExempt: 800,
    portalServiceFee: 15,
    biometricOrPrintEstimate: 40,
    exemptionNote: 'General ₹1000 · OBC-NCL/EWS ₹900 · SC/ST/PwBD/Third Gender ₹800 (varies by paper count).',
  },
  {
    id: 'fee-nta-neet',
    title: 'NTA NEET (UG) Application',
    portalName: 'exams.nta.ac.in',
    baseFeeGeneral: 1700,
    baseFeeExempt: 1000,
    portalServiceFee: 20,
    biometricOrPrintEstimate: 40,
    exemptionNote: 'General ₹1700 · Gen-EWS/OBC-NCL ₹1600 · SC/ST/PwBD/Third Gender ₹1000.',
  },
  {
    id: 'fee-scholarship',
    title: 'National / State Post-Matric Scholarship',
    portalName: 'scholarships.gov.in',
    baseFeeGeneral: 0,
    baseFeeExempt: 0,
    portalServiceFee: 0,
    biometricOrPrintEstimate: 25,
    exemptionNote: 'Official government scholarship filing is always ₹0 free on official portals.',
  },
  {
    id: 'fee-revenue-cert',
    title: 'State Revenue Certificate (Income / Community / Residence)',
    portalName: 'e-Sevai / MeeSeva / ServicePlus',
    baseFeeGeneral: 60,
    baseFeeExempt: 60,
    portalServiceFee: 20,
    biometricOrPrintEstimate: 20,
    exemptionNote: 'Standard e-Sevai / CSC statutory service charge (~₹60 official receipt + print if needed).',
  },
];

export function matchDocumentInWallet(
  docName: string,
  documents: WalletDocument[],
): WalletDocument | undefined {
  const normalized = docName.toLowerCase();
  const tokens = normalized
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !['card', 'page', 'copy', 'proof', 'form'].includes(w));

  return documents.find((d) => {
    const wName = d.name.toLowerCase();
    const wCat = d.category.toLowerCase();
    if (tokens.some((tok) => wName.includes(tok))) return true;
    if (normalized.includes('income') && wCat === 'income') return true;
    if ((normalized.includes('community') || normalized.includes('caste')) && wCat.includes('community')) {
      return true;
    }
    if ((normalized.includes('aadhaar') || normalized.includes('identity') || normalized.includes('voter')) && wCat === 'identity') {
      return true;
    }
    if ((normalized.includes('marksheet') || normalized.includes('bonafide') || normalized.includes('10th')) && wCat === 'education') {
      return true;
    }
    if ((normalized.includes('bank') || normalized.includes('passbook')) && wCat.includes('bank')) {
      return true;
    }
    if ((normalized.includes('residence') || normalized.includes('ration') || normalized.includes('domicile')) && wCat.includes('residence')) {
      return true;
    }
    return false;
  });
}
