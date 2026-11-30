import {
  GoogleGenAI,
  Modality,
  ThinkingLevel,
  Type,
  type LiveServerMessage,
} from '@google/genai';
import type {
  ApplicantProfile,
  GrievanceIssueType,
  SupportedLanguage,
  WalletDocument,
} from '../src/types/voxformly.ts';

const PRIMARY_TEXT_MODEL = 'gemini-4-hydrogen';
const FALLBACK_TEXT_MODEL = 'gemini-3.1-flash-lite';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getGeminiClient(apiVersion?: string): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is missing. Please configure it in Settings > Secrets (or .env when running locally in VS Code).',
    );
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getErrorStatus(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const anyErr = err as { status?: number; code?: number; message?: string };
  if (typeof anyErr.status === 'number') return anyErr.status;
  if (typeof anyErr.code === 'number') return anyErr.code;
  const msg = anyErr.message || '';
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) return 429;
  if (msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand')) {
    return 503;
  }
  if (msg.includes('502') || msg.includes('504') || msg.includes('500')) return 503;
  return undefined;
}

function isRetryableModelError(err: unknown): boolean {
  const status = getErrorStatus(err);
  if (status === 429 || status === 503 || status === 502 || status === 504 || status === 500) {
    return true;
  }
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('timeout') ||
    msg.includes('econnreset') ||
    msg.includes('fetch failed')
  );
}

function normalizeGeminiError(err: unknown): Error {
  const status = getErrorStatus(err);
  const raw = err instanceof Error ? err.message : String(err);
  if (status === 503 || raw.includes('UNAVAILABLE') || raw.includes('high demand')) {
    return new Error(
      '503: AI service is temporarily under high demand. Retrying automatically or tap Retry — your form and text are safe.',
    );
  }
  if (status === 429 || raw.includes('RESOURCE_EXHAUSTED')) {
    return new Error(
      'Gemini API rate/quota limit reached (429). Please retry shortly or select a billing-enabled API key in Settings > Secrets.',
    );
  }
  if (status === 403 || raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID')) {
    return new Error(
      'Gemini API key was rejected (400/403). Please verify your key in Settings > Secrets or your local .env file.',
    );
  }
  return err instanceof Error ? err : new Error(raw || 'Gemini API request failed.');
}

function parseJsonResponse<T>(rawText: string | undefined, fallback = '{}'): T {
  const cleaned = (rawText ?? fallback)
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned || fallback) as T;
}

async function generateWithFallback(params: {
  contents: unknown;
  config?: Record<string, unknown>;
  fastMode?: boolean;
}) {
  const ai = getGeminiClient();
  const modelsOrder = params.fastMode
    ? [FALLBACK_TEXT_MODEL, PRIMARY_TEXT_MODEL, FALLBACK_TEXT_MODEL]
    : [
        PRIMARY_TEXT_MODEL,
        FALLBACK_TEXT_MODEL,
        PRIMARY_TEXT_MODEL,
        FALLBACK_TEXT_MODEL,
        FALLBACK_TEXT_MODEL,
      ];
  const baseDelayMs = params.fastMode ? 300 : 650;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < modelsOrder.length; attempt++) {
    const model = modelsOrder[attempt];
    if (attempt > 0) {
      const exponentialMs = Math.min(
        params.fastMode ? 1800 : 5500,
        baseDelayMs * Math.pow(2, attempt - 1),
      );
      const jitterMs = Math.floor(Math.random() * 200);
      await sleep(exponentialMs + jitterMs);
    }
    try {
      const baseConfig = params.config ? { ...params.config } : {};
      if (model === PRIMARY_TEXT_MODEL && !('thinkingConfig' in baseConfig)) {
        baseConfig.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      } else if (model === FALLBACK_TEXT_MODEL && !('thinkingConfig' in baseConfig)) {
        baseConfig.thinkingConfig = { thinkingLevel: ThinkingLevel.MINIMAL };
      }
      return await ai.models.generateContent({
        model,
        contents: params.contents as never,
        config: Object.keys(baseConfig).length > 0 ? (baseConfig as never) : undefined,
      });
    } catch (err) {
      lastError = err;
      if (!isRetryableModelError(err)) {
        throw normalizeGeminiError(err);
      }
    }
  }

  throw normalizeGeminiError(lastError);
}

export async function analyzeFormWithGemini(params: {
  formText?: string;
  fileBase64?: string;
  mimeType?: string;
  targetLanguage: SupportedLanguage;
  profile: Partial<ApplicantProfile>;
  documents: WalletDocument[];
}) {
  const { formText, fileBase64, mimeType, targetLanguage, profile, documents } = params;

  const walletSummary = documents
    .map(
      (d) =>
        `${d.name} (Category: ${d.category}, Expiry: ${d.expiryDate ?? 'No expiry'}, Consent: ${d.consentApprovedForApps ? 'Yes' : 'No'}, Demo: ${d.isDemo ? 'Yes' : 'No'})`,
    )
    .join('\n');

  const profileSummary = JSON.stringify({
    fullName: profile.fullName || '',
    fatherOrGuardianName: profile.fatherOrGuardianName || '',
    dateOfBirth: profile.dateOfBirth || '',
    annualFamilyIncome: profile.annualFamilyIncome || '',
    communityCategory: profile.communityCategory || '',
    state: profile.state || '',
    district: profile.district || '',
    highestQualification: profile.highestQualification || '',
  });

  const promptText = `You are VoxFormly Smart Form Assistant, helping everyday citizens understand and fill real government and welfare application forms.
Read the uploaded PDF/image or pasted text carefully and extract the ACTUAL questions, sections, fillable fields, eligibility criteria, and required enclosures while preserving the original section order and structure.
Target explanation language: ${targetLanguage}.
CRITICAL:
- Write plainSummary and every field's localizedExplanation strictly and naturally in ${targetLanguage} as a friendly spoken question/instruction (for example in Tamil: "உங்கள் முழுப் பெயரைச் சொல்லுங்கள்.").
- Preserve official English field labels in fieldName.
- Set fieldType to one of: "text", "date", "checkbox", "select", or "official_only".
- Set isOfficialUseOnly=true and fieldType="official_only" for any "For Office Use Only", official signature, verifier attestation, or external verification boxes so the citizen knows to leave them blank.
- For checkbox or select fields, list available choices in options (or [] for text/date/official_only).

Also compare requirements against the citizen's actual saved profile and document wallet to flag missing certificates, expiring documents, or empty profile fields:
Citizen Profile: ${profileSummary}
Document Wallet:
${walletSummary || 'No documents uploaded yet.'}

For each field, map mappedProfileKey to one of: fullName, fatherOrGuardianName, dateOfBirth, gender, email, phone, state, district, address, pincode, aadhaarMasked, annualFamilyIncome, communityCategory, highestQualification, institutionName, bankName, bankIfsc, or empty string "" if none matches.
${formText ? `\nForm Text / Context:\n${formText}` : ''}`;

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (fileBase64 && mimeType) {
    parts.push({
      inlineData: {
        mimeType,
        data: fileBase64,
      },
    });
  }
  parts.push({ text: promptText });

  const response = await generateWithFallback({
    contents: { parts },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          issuingAuthority: { type: Type.STRING },
          category: {
            type: Type.STRING,
            description:
              'One of: Education, Employment, Government welfare, Livelihood, Citizen services, Senior citizens',
          },
          plainSummary: { type: Type.STRING },
          eligibilityHighlights: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          fields: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                fieldName: { type: Type.STRING },
                sectionName: { type: Type.STRING },
                isMandatory: { type: Type.BOOLEAN },
                fieldType: {
                  type: Type.STRING,
                  description: 'One of: text, date, checkbox, select, official_only',
                },
                options: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                isOfficialUseOnly: { type: Type.BOOLEAN },
                plainExplanation: { type: Type.STRING },
                localizedExplanation: { type: Type.STRING },
                exampleAnswer: { type: Type.STRING },
                commonMistake: { type: Type.STRING },
                mappedProfileKey: { type: Type.STRING },
              },
              required: [
                'id',
                'fieldName',
                'sectionName',
                'isMandatory',
                'fieldType',
                'options',
                'isOfficialUseOnly',
                'plainExplanation',
                'localizedExplanation',
                'exampleAnswer',
                'commonMistake',
                'mappedProfileKey',
              ],
            },
          },
          requiredDocuments: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                docName: { type: Type.STRING },
                purpose: { type: Type.STRING },
                isMandatory: { type: Type.BOOLEAN },
                acceptedFormat: { type: Type.STRING },
              },
              required: ['docName', 'purpose', 'isMandatory', 'acceptedFormat'],
            },
          },
          consistencyAlerts: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'title',
          'issuingAuthority',
          'category',
          'plainSummary',
          'eligibilityHighlights',
          'fields',
          'requiredDocuments',
          'consistencyAlerts',
        ],
      },
    },
  });

  return parseJsonResponse<{
    title?: string;
    issuingAuthority?: string;
    category?: string;
    plainSummary?: string;
    eligibilityHighlights?: string[];
    fields?: Array<Record<string, unknown>>;
    requiredDocuments?: Array<Record<string, unknown>>;
    consistencyAlerts?: string[];
  }>(response.text);
}

const LANGUAGE_SCRIPT_META: Record<
  SupportedLanguage,
  {
    nativeName: string;
    bcp47: string;
    scriptName: string;
    scriptRegex?: RegExp;
    blockGroup?: string;
  }
> = {
  English: { nativeName: 'English', bcp47: 'en-IN', scriptName: 'English' },
  Tamil: {
    nativeName: 'தமிழ்',
    bcp47: 'ta-IN',
    scriptName: 'Tamil (தமிழ்)',
    scriptRegex: /[\u0B80-\u0BFF]/,
    blockGroup: 'tamil',
  },
  Hindi: {
    nativeName: 'हिन्दी',
    bcp47: 'hi-IN',
    scriptName: 'Hindi Devanagari (हिन्दी)',
    scriptRegex: /[\u0900-\u097F]/,
    blockGroup: 'devanagari',
  },
  Telugu: {
    nativeName: 'తెలుగు',
    bcp47: 'te-IN',
    scriptName: 'Telugu (తెలుగు)',
    scriptRegex: /[\u0C00-\u0C7F]/,
    blockGroup: 'telugu',
  },
  Malayalam: {
    nativeName: 'മലയാളം',
    bcp47: 'ml-IN',
    scriptName: 'Malayalam (മലയാളം)',
    scriptRegex: /[\u0D00-\u0D7F]/,
    blockGroup: 'malayalam',
  },
  Marathi: {
    nativeName: 'मराठी',
    bcp47: 'mr-IN',
    scriptName: 'Marathi Devanagari (मराठी)',
    scriptRegex: /[\u0900-\u097F]/,
    blockGroup: 'devanagari',
  },
  Kannada: {
    nativeName: 'ಕನ್ನಡ',
    bcp47: 'kn-IN',
    scriptName: 'Kannada (ಕನ್ನಡ)',
    scriptRegex: /[\u0C80-\u0CFF]/,
    blockGroup: 'kannada',
  },
  Bengali: {
    nativeName: 'বাংলা',
    bcp47: 'bn-IN',
    scriptName: 'Bengali (বাংলা)',
    scriptRegex: /[\u0980-\u09FF]/,
    blockGroup: 'bengali',
  },
  Gujarati: {
    nativeName: 'ગુજરાતી',
    bcp47: 'gu-IN',
    scriptName: 'Gujarati (ગુજરાતી)',
    scriptRegex: /[\u0A80-\u0AFF]/,
    blockGroup: 'gujarati',
  },
  Punjabi: {
    nativeName: 'ਪੰਜਾਬੀ',
    bcp47: 'pa-IN',
    scriptName: 'Punjabi Gurmukhi (ਪੰਜਾਬੀ)',
    scriptRegex: /[\u0A00-\u0A7F]/,
    blockGroup: 'gurmukhi',
  },
  Odia: {
    nativeName: 'ଓଡ଼ିଆ',
    bcp47: 'or-IN',
    scriptName: 'Odia (ଓଡ଼ିଆ)',
    scriptRegex: /[\u0B00-\u0B7F]/,
    blockGroup: 'odia',
  },
  Assamese: {
    nativeName: 'অসমীয়া',
    bcp47: 'as-IN',
    scriptName: 'Assamese (অসমীয়া)',
    scriptRegex: /[\u0980-\u09FF]/,
    blockGroup: 'bengali',
  },
  Urdu: {
    nativeName: 'اردو',
    bcp47: 'ur-IN',
    scriptName: 'Urdu (اردو)',
    scriptRegex: /[\u0600-\u06FF]/,
    blockGroup: 'arabic',
  },
};

const ALL_INDIC_BLOCKS: Array<{ group: string; regex: RegExp }> = [
  { group: 'tamil', regex: /[\u0B80-\u0BFF]/ },
  { group: 'devanagari', regex: /[\u0900-\u097F]/ },
  { group: 'telugu', regex: /[\u0C00-\u0C7F]/ },
  { group: 'malayalam', regex: /[\u0D00-\u0D7F]/ },
  { group: 'kannada', regex: /[\u0C80-\u0CFF]/ },
  { group: 'bengali', regex: /[\u0980-\u09FF]/ },
  { group: 'gujarati', regex: /[\u0A80-\u0AFF]/ },
  { group: 'gurmukhi', regex: /[\u0A00-\u0A7F]/ },
  { group: 'odia', regex: /[\u0B00-\u0B7F]/ },
  { group: 'arabic', regex: /[\u0600-\u06FF]/ },
];

function needsTargetLanguageRewrite(text: string, targetLanguage: SupportedLanguage): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const meta = LANGUAGE_SCRIPT_META[targetLanguage];
  if (!meta) return false;

  if (targetLanguage === 'English') {
    return ALL_INDIC_BLOCKS.some((b) => b.regex.test(trimmed));
  }

  // Must contain target language script characters
  if (meta.scriptRegex && !meta.scriptRegex.test(trimmed)) {
    return true;
  }

  // Must NOT contain characters from any other Indic/Arabic script block (e.g. Kannada inside Tamil)
  for (const block of ALL_INDIC_BLOCKS) {
    if (block.group !== meta.blockGroup && block.regex.test(trimmed)) {
      return true;
    }
  }

  return false;
}

async function ensureTargetLanguageText(
  text: string,
  targetLanguage: SupportedLanguage,
  forSpeech = false,
): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  const meta = LANGUAGE_SCRIPT_META[targetLanguage];
  const hasLatinOrSymbols =
    forSpeech &&
    targetLanguage !== 'English' &&
    (/[A-Za-z₹]/.test(trimmed) || /\d/.test(trimmed));

  if (!needsTargetLanguageRewrite(trimmed, targetLanguage) && !hasLatinOrSymbols) {
    return trimmed;
  }

  const prompt =
    targetLanguage === 'English'
      ? `Rewrite the following text into clear, natural English only:\n"${trimmed}"`
      : `Translate and rewrite the following text STRICTLY into pure, natural ${meta.scriptName}.
Rules:
- Output ONLY in ${meta.scriptName}.
- NEVER include Kannada, Telugu, Malayalam, Hindi, or English words unless transliterated into ${meta.scriptName}.
${forSpeech ? `- Write all numbers, amounts (₹), and names in natural spoken ${targetLanguage} words using ${meta.scriptName} so a ${targetLanguage} voice reads them accurately.` : ''}
- Return ONLY the final ${targetLanguage} text with no quotes or explanation.

Text:
"${trimmed}"`;

  try {
    const res = await generateWithFallback({ contents: prompt, fastMode: true });
    const rewritten = (res.text ?? '').trim().replace(/^["'“]+|["'”]+$/g, '');
    if (rewritten && !needsTargetLanguageRewrite(rewritten, targetLanguage)) {
      return rewritten;
    }
  } catch {
    // Keep original if rewrite fails due to transient error
  }
  return trimmed;
}

async function transcribeUserAudio(params: {
  audioBase64: string;
  audioMimeType: string;
  preferredLanguage: SupportedLanguage;
  fallbackTranscript?: string;
}): Promise<string> {
  const ai = getGeminiClient();
  const cleanMime = params.audioMimeType.split(';')[0].trim() || 'audio/webm';
  const meta = LANGUAGE_SCRIPT_META[params.preferredLanguage];
  const fallbackTranscript = params.fallbackTranscript?.trim() ?? '';
  let transcript = '';

  const transcribePrompt = `Transcribe this spoken Indian citizen audio accurately.
The user's selected default language is ${params.preferredLanguage} (${meta.scriptName}, locale ${meta.bcp47}).
CRITICAL RULES:
- If the speaker is speaking ${params.preferredLanguage}, transcribe STRICTLY using ${meta.scriptName}.
- NEVER mis-transcribe Tamil speech as Kannada, Telugu, or Malayalam, and NEVER switch to another Indic script unless the user unambiguously spoke a completely different language.
- If the speaker spoke English words or regional code-mix, preserve the exact spoken words cleanly.
- Return ONLY the spoken transcription text with no commentary.`;

  const audioParts = [
    {
      inlineData: {
        mimeType: cleanMime,
        data: params.audioBase64,
      },
    },
    { text: transcribePrompt },
  ];

  let lastTranscribeErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) {
      await sleep(280 + Math.floor(Math.random() * 140));
    }
    try {
      const transcribeRes = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: { parts: audioParts },
      });
      transcript = (transcribeRes.text ?? '').trim();
      if (transcript) break;
    } catch (err) {
      lastTranscribeErr = err;
      if (!isRetryableModelError(err)) break;
    }
  }

  // Fallback to fast multimodal Flash Lite / Gemini 4 Hydrogen if gemini-3.5-transcribe had a temporary spike
  if (!transcript) {
    try {
      const fallbackRes = await generateWithFallback({
        contents: { parts: audioParts },
        fastMode: true,
      });
      transcript = (fallbackRes.text ?? '').trim();
    } catch (err) {
      lastTranscribeErr = err;
    }
  }

  if (!transcript) {
    if (fallbackTranscript) {
      transcript = fallbackTranscript;
    } else if (lastTranscribeErr) {
      throw normalizeGeminiError(lastTranscribeErr);
    }
  }

  // If Gemini transcribed into a conflicting regional script while Chrome SpeechRecognition captured clean target script, prefer Chrome's capture
  if (
    params.preferredLanguage !== 'English' &&
    fallbackTranscript &&
    (!transcript || needsTargetLanguageRewrite(transcript, params.preferredLanguage)) &&
    !needsTargetLanguageRewrite(fallbackTranscript, params.preferredLanguage)
  ) {
    transcript = fallbackTranscript;
  } else if (!transcript && fallbackTranscript) {
    transcript = fallbackTranscript;
  }

  if (!transcript) {
    throw new Error(
      'Could not hear any speech in the audio recording. Please try speaking closer to the microphone.',
    );
  }

  return transcript;
}

export async function createLiveTranscribeSession(params: {
  language?: SupportedLanguage;
  onInterimTranscript: (text: string) => void;
  onFinalTranscript: (text: string) => void;
  onError: (message: string) => void;
  onClose?: () => void;
}) {
  const ai = getGeminiClient('v1alpha');
  const meta = params.language ? LANGUAGE_SCRIPT_META[params.language] : undefined;
  const languageCodes = meta?.bcp47 ? [meta.bcp47] : [];

  const session = await ai.live.connect({
    model: 'gemini-3.5-transcribe-live',
    config: {
      responseModalities: [Modality.TEXT],
      inputAudioTranscription:
        languageCodes.length > 0 ? { languageCodes } : {},
    },
    callbacks: {
      onmessage: (message: LiveServerMessage) => {
        const content = message.serverContent as
          | {
              interimInputTranscription?: { text?: string };
              inputTranscription?: { text?: string };
              modelTurn?: { parts?: Array<{ text?: string }> };
            }
          | undefined;

        if (content?.interimInputTranscription?.text) {
          params.onInterimTranscript(content.interimInputTranscription.text);
        }
        if (content?.inputTranscription?.text) {
          params.onFinalTranscript(content.inputTranscription.text);
        }
        for (const part of content?.modelTurn?.parts ?? []) {
          if (part.text) {
            params.onFinalTranscript(part.text);
          }
        }
      },
      onerror: (err: unknown) => {
        params.onError(
          err instanceof Error ? err.message : 'Live transcription connection error.',
        );
      },
      onclose: () => {
        params.onClose?.();
      },
    },
  });

  return session;
}

function buildVoiceSaathiPrompt(
  transcript: string,
  preferredLanguage: SupportedLanguage,
) {
  const meta = LANGUAGE_SCRIPT_META[preferredLanguage];
  return `You are the VoxFormly Voice Assistant, a warm, friendly multilingual government application assistant.
The citizen's selected language is: ${preferredLanguage} (${meta.scriptName}).
Citizen input:
"${transcript}"

Tasks:
1. Identify the detected language of the input (note: if the input is in ${preferredLanguage} or English/code-mix, treat the user's preferred language as ${preferredLanguage}).
2. officialEnglishTranslation: Translate the complete citizen input accurately into clear official English.
3. assistantReply: Write a clear, warm, helpful response STRICTLY and 100% in ${meta.scriptName}. NEVER write assistantReply in Kannada, Telugu, Hindi, or English (unless the selected language itself is that language). Write natural, everyday ${preferredLanguage}.
4. suggestedNavigation: if the user wants to upload/fill a form return "smart-forms"; if they want portal autofill/extension return "autofill"; if they want to manage/upload/search certificates return "wallet"; if they want to track/check application status return "tracker"; if they want to file a complaint/RTI return "grievance"; if they want guides/checklists/cost calculator/deadline alerts return "resources"; if they want profile/family settings return "profile"; if they want home dashboard return "overview"; if they are dictating fields or module content without switching tabs, return "".
5. requestedLanguage: If the user explicitly asks to switch the app/voice language (e.g., "Speak in Tamil", "Switch to Hindi", "தமிழில் பேசு"), return the exact name from: English, Tamil, Hindi, Telugu, Malayalam, Marathi, Kannada, Bengali, Gujarati, Punjabi, Odia, Assamese, Urdu; otherwise return "".
6. actionCommand: If the user asks for an explicit workflow action, return one of: "upload_form" (wants to upload a PDF/image form), "new_form" (wants to start a fresh form), "download_pdf" (wants to download completed form PDF), "review_form" (wants to review/edit form), "save_tracker", or "" if none.
7. extractedFields: Extract ALL structured personal/form fields mentioned, formatted in official English form format:
   - Currency in Indian numbering format with ₹ symbol (e.g., "one lakh twenty thousand" -> "₹1,20,000").
   - Dates in DD/MM/YYYY format.
   - Proper English spelling and capitalization for names, districts, and states (e.g., "கவின் அரசு" -> "Kavin Arasu", "மதுரை" -> "Madurai").
   - Map profileKey to one of: fullName, fatherOrGuardianName, dateOfBirth, gender, email, phone, state, district, address, pincode, aadhaarMasked, annualFamilyIncome, communityCategory, highestQualification, institutionName, bankName, bankIfsc, or "" if none.
8. followUpQuestion: If anything needs clarification, write one short gentle follow-up question STRICTLY in ${meta.scriptName}; otherwise "".
9. readBackConfirmation: Write one concise, clear sentence STRICTLY in ${meta.scriptName} confirming what was understood and saved/ready, written naturally so a ${preferredLanguage} speaker hears clean ${preferredLanguage} without other scripts.`;
}

const VOICE_SAATHI_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    rawTranscript: { type: Type.STRING },
    detectedLanguage: { type: Type.STRING },
    officialEnglishTranslation: { type: Type.STRING },
    assistantReply: { type: Type.STRING },
    suggestedNavigation: {
      type: Type.STRING,
      description:
        'One of: "", "overview", "smart-forms", "autofill", "wallet", "tracker", "grievance", "resources", "profile"',
    },
    requestedLanguage: {
      type: Type.STRING,
      description:
        'One of: "", "English", "Tamil", "Hindi", "Telugu", "Malayalam", "Marathi", "Kannada", "Bengali", "Gujarati", "Punjabi", "Odia", "Assamese", "Urdu"',
    },
    actionCommand: {
      type: Type.STRING,
      description:
        'One of: "", "upload_form", "new_form", "download_pdf", "review_form", "save_tracker"',
    },
    extractedFields: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          fieldLabel: { type: Type.STRING },
          formattedValue: { type: Type.STRING },
          profileKey: { type: Type.STRING },
          confidenceNote: { type: Type.STRING },
        },
        required: ['fieldLabel', 'formattedValue', 'profileKey', 'confidenceNote'],
      },
    },
    followUpQuestion: { type: Type.STRING },
    readBackConfirmation: { type: Type.STRING },
  },
  required: [
    'rawTranscript',
    'detectedLanguage',
    'officialEnglishTranslation',
    'assistantReply',
    'suggestedNavigation',
    'requestedLanguage',
    'actionCommand',
    'extractedFields',
    'followUpQuestion',
    'readBackConfirmation',
  ],
};

function extractPartialStringField(partialJson: string, fieldName: string): string {
  const escaped = fieldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`"${escaped}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)`).exec(partialJson);
  if (!match) return '';
  return match[1]
    .replace(/\\n/g, ' ')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

export async function processVoiceSaathi(params: {
  utteranceText?: string;
  fallbackTranscript?: string;
  audioBase64?: string;
  audioMimeType?: string;
  preferredLanguage: SupportedLanguage;
}) {
  let transcript = params.utteranceText?.trim() ?? '';

  if (params.audioBase64 && params.audioMimeType && !transcript) {
    transcript = await transcribeUserAudio({
      audioBase64: params.audioBase64,
      audioMimeType: params.audioMimeType,
      preferredLanguage: params.preferredLanguage,
      fallbackTranscript: params.fallbackTranscript,
    });
  }

  if (!transcript) {
    throw new Error('Please speak or type a message to process.');
  }

  const response = await generateWithFallback({
    contents: buildVoiceSaathiPrompt(transcript, params.preferredLanguage),
    fastMode: true,
    config: {
      responseMimeType: 'application/json',
      responseSchema: VOICE_SAATHI_SCHEMA,
    },
  });

  const parsed = parseJsonResponse<{
    rawTranscript?: string;
    detectedLanguage?: string;
    officialEnglishTranslation?: string;
    assistantReply?: string;
    suggestedNavigation?: string;
    requestedLanguage?: string;
    actionCommand?: string;
    extractedFields?: Array<{
      fieldLabel: string;
      formattedValue: string;
      profileKey: string;
      confidenceNote: string;
    }>;
    followUpQuestion?: string;
    readBackConfirmation?: string;
  }>(response.text);

  const [assistantReply, readBackConfirmation, followUpQuestion] = await Promise.all([
    parsed.assistantReply
      ? ensureTargetLanguageText(parsed.assistantReply, params.preferredLanguage)
      : Promise.resolve(''),
    parsed.readBackConfirmation
      ? ensureTargetLanguageText(parsed.readBackConfirmation, params.preferredLanguage)
      : Promise.resolve(''),
    parsed.followUpQuestion
      ? ensureTargetLanguageText(parsed.followUpQuestion, params.preferredLanguage)
      : Promise.resolve(''),
  ]);

  return {
    ...parsed,
    rawTranscript: parsed.rawTranscript || transcript,
    assistantReply,
    readBackConfirmation: readBackConfirmation || assistantReply,
    followUpQuestion,
  };
}

export async function streamVoiceSaathi(
  params: {
    utteranceText?: string;
    fallbackTranscript?: string;
    audioBase64?: string;
    audioMimeType?: string;
    preferredLanguage: SupportedLanguage;
  },
  onEvent: (event: Record<string, unknown>) => void,
) {
  let transcript = params.utteranceText?.trim() ?? '';

  if (params.audioBase64 && params.audioMimeType && !transcript) {
    transcript = await transcribeUserAudio({
      audioBase64: params.audioBase64,
      audioMimeType: params.audioMimeType,
      preferredLanguage: params.preferredLanguage,
      fallbackTranscript: params.fallbackTranscript,
    });
  }

  if (!transcript) {
    throw new Error('Please speak or type a message to process.');
  }

  onEvent({ stage: 'transcript', transcript });

  const ai = getGeminiClient();
  const prompt = buildVoiceSaathiPrompt(transcript, params.preferredLanguage);
  let fullText = '';
  let lastPreview = '';

  const models = [FALLBACK_TEXT_MODEL, FALLBACK_TEXT_MODEL, PRIMARY_TEXT_MODEL];
  let streamed = false;
  let lastErr: unknown = null;

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    if (i > 0) await sleep(350 * i);
    try {
      const streamRes = await ai.models.generateContentStream({
        model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: VOICE_SAATHI_SCHEMA,
          thinkingConfig: {
            thinkingLevel:
              model === PRIMARY_TEXT_MODEL ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL,
          },
        } as never,
      });

      fullText = '';
      for await (const chunk of streamRes) {
        const txt = chunk.text ?? '';
        if (!txt) continue;
        fullText += txt;
        const partialEnglish = extractPartialStringField(
          fullText,
          'officialEnglishTranslation',
        );
        const partialReply = extractPartialStringField(fullText, 'assistantReply');
        const preview = partialReply || partialEnglish;
        if (preview && preview !== lastPreview) {
          lastPreview = preview;
          onEvent({
            stage: 'partial',
            officialEnglishPreview: partialEnglish,
            assistantReplyPreview: partialReply,
          });
        }
      }
      if (fullText.trim()) {
        streamed = true;
        break;
      }
    } catch (err) {
      lastErr = err;
      if (!isRetryableModelError(err)) {
        throw normalizeGeminiError(err);
      }
    }
  }

  if (!streamed || !fullText.trim()) {
    throw lastErr
      ? normalizeGeminiError(lastErr)
      : new Error('Streaming voice parsing failed.');
  }

  const parsed = parseJsonResponse<{
    rawTranscript?: string;
    detectedLanguage?: string;
    officialEnglishTranslation?: string;
    assistantReply?: string;
    suggestedNavigation?: string;
    requestedLanguage?: string;
    actionCommand?: string;
    extractedFields?: Array<{
      fieldLabel: string;
      formattedValue: string;
      profileKey: string;
      confidenceNote: string;
    }>;
    followUpQuestion?: string;
    readBackConfirmation?: string;
  }>(fullText);

  const [assistantReply, readBackConfirmation, followUpQuestion] = await Promise.all([
    parsed.assistantReply
      ? ensureTargetLanguageText(parsed.assistantReply, params.preferredLanguage)
      : Promise.resolve(''),
    parsed.readBackConfirmation
      ? ensureTargetLanguageText(parsed.readBackConfirmation, params.preferredLanguage)
      : Promise.resolve(''),
    parsed.followUpQuestion
      ? ensureTargetLanguageText(parsed.followUpQuestion, params.preferredLanguage)
      : Promise.resolve(''),
  ]);

  const result = {
    ...parsed,
    rawTranscript: parsed.rawTranscript || transcript,
    assistantReply,
    readBackConfirmation: readBackConfirmation || assistantReply,
    followUpQuestion,
  };

  onEvent({ stage: 'done', result });
  return result;
}

const SINGLE_SHOT_FORM_FILL_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    rawTranscript: { type: Type.STRING },
    officialEnglishTranslation: { type: Type.STRING },
    unclearAnswer: { type: Type.BOOLEAN },
    extractedKeyValues: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING },
          value: { type: Type.STRING },
        },
        required: ['label', 'value'],
      },
    },
    uncertainFieldIds: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    fieldUpdates: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          fieldId: { type: Type.STRING },
          fieldName: { type: Type.STRING },
          formattedValue: { type: Type.STRING },
          mappedProfileKey: { type: Type.STRING },
          uncertain: { type: Type.BOOLEAN },
        },
        required: ['fieldId', 'fieldName', 'formattedValue', 'mappedProfileKey'],
      },
    },
    spokenConfirmation: { type: Type.STRING },
    nextEmptyFieldId: { type: Type.STRING },
  },
  required: [
    'rawTranscript',
    'officialEnglishTranslation',
    'unclearAnswer',
    'extractedKeyValues',
    'uncertainFieldIds',
    'fieldUpdates',
    'spokenConfirmation',
    'nextEmptyFieldId',
  ],
};

function buildSingleShotFormFillPrompt(params: {
  transcript: string;
  preferredLanguage: SupportedLanguage;
  formTitle: string;
  targetFieldId?: string;
  fields: Array<{
    id: string;
    fieldName: string;
    sectionName?: string;
    fieldType?: string;
    options?: string[];
    isOfficialUseOnly?: boolean;
    plainExplanation: string;
    exampleAnswer: string;
    currentValue: string;
    mappedProfileKey: string;
    isMandatory: boolean;
  }>;
}) {
  const meta = LANGUAGE_SCRIPT_META[params.preferredLanguage];
  const targetField = params.targetFieldId
    ? params.fields.find((f) => f.id === params.targetFieldId)
    : undefined;

  const fieldCatalog = params.fields
    .filter((f) => !f.isOfficialUseOnly && f.fieldType !== 'official_only')
    .map((f) => {
      const opts =
        Array.isArray(f.options) && f.options.length > 0
          ? `, options: [${f.options.map((o) => `"${o}"`).join(', ')}]`
          : '';
      const sec = f.sectionName ? `, section: "${f.sectionName}"` : '';
      return `- id: "${f.id}", fieldName: "${f.fieldName}", type: "${f.fieldType || 'text'}"${opts}${sec}, mandatory: ${f.isMandatory}, example: "${f.exampleAnswer}", currentValue: "${f.currentValue || ''}", profileKey: "${f.mappedProfileKey || ''}"`;
    })
    .join('\n');

  return `You are VoxFormly Single-Shot Continuous Voice Form Extraction AI.
The citizen spoke all their personal and application details in ONE continuous utterance in ${params.preferredLanguage} (${meta.scriptName}) or natural English/code-mix.
Form: "${params.formTitle}"
Citizen continuous speech/text:
"${params.transcript}"
${targetField ? `\nFOCUS FIELD: The citizen is specifically updating field id "${targetField.id}" ("${targetField.fieldName}"). Extract it accurately (plus any extra fields clearly stated).` : ''}

Target Form Schema:
${fieldCatalog}

STRICT RULES:
1. NEVER invent, guess, or fabricate ANY personal information that the citizen did not state.
2. Convert the complete speech into structured extractedKeyValues tokens (Full Name, Father/Guardian Name, Date of Birth, Gender, Address, District, State, PIN Code, Phone, Email, Education, Institution, Family Details, Annual Income, Community Category, Bank Name, IFSC, etc.) preserving the citizen's exact meaning.
3. officialEnglishTranslation: Clear official English rendering of everything the citizen spoke.
4. fieldUpdates: Intelligently match EVERY extracted token to its exact target schema "fieldId" above in ONE programmatic pass:
   - Format names & places with clean English spelling & capitalization.
   - For type="select" with options, pick the closest matching option string from the listed options array.
   - For type="checkbox", output "Yes" or "No".
   - For type="date" or date fields, format in DD/MM/YYYY (or YYYY-MM-DD if the example uses YYYY-MM-DD).
   - Phone numbers cleanly as 10 digits, PIN codes as 6 digits, emails in lowercase, IFSC/IDs in uppercase, Indian Rupee amounts with ₹ (e.g. ₹1,20,000).
   - If a spoken value for a field sounds partially ambiguous/uncertain (e.g. incomplete digits or unclear spelling), still map best-effort OR mark uncertain=true and add that "fieldId" to uncertainFieldIds so the UI highlights ONLY that field for user review.
   - Do NOT emit updates for fields the citizen did not mention at all.
5. unclearAnswer: true ONLY if the entire input is unintelligible/noise with zero extractable personal details; false otherwise.
6. uncertainFieldIds: Array of field IDs whose spoken value was ambiguous or uncertain. Leave empty [] if all mapped fields were clearly stated.
7. spokenConfirmation: Write ONE concise, encouraging summary sentence STRICTLY in ${meta.scriptName} saying how many details were filled automatically and reminding them to review highlighted/missing fields (NEVER use another Indic script).
8. nextEmptyFieldId: Return the "id" of the first remaining empty mandatory field (not counting fields filled just now), or "" if all mandatory fields are covered.`;
}

export async function fillFormFieldsByVoice(params: {
  utteranceText?: string;
  fallbackTranscript?: string;
  audioBase64?: string;
  audioMimeType?: string;
  preferredLanguage: SupportedLanguage;
  formTitle: string;
  targetFieldId?: string;
  fields: Array<{
    id: string;
    fieldName: string;
    sectionName?: string;
    fieldType?: string;
    options?: string[];
    isOfficialUseOnly?: boolean;
    plainExplanation: string;
    exampleAnswer: string;
    currentValue: string;
    mappedProfileKey: string;
    isMandatory: boolean;
  }>;
}) {
  let transcript = params.utteranceText?.trim() ?? '';

  if (params.audioBase64 && params.audioMimeType && !transcript) {
    transcript = await transcribeUserAudio({
      audioBase64: params.audioBase64,
      audioMimeType: params.audioMimeType,
      preferredLanguage: params.preferredLanguage,
      fallbackTranscript: params.fallbackTranscript,
    });
  }

  if (!transcript) {
    throw new Error('Please speak or type your details to auto-fill the form.');
  }

  const prompt = buildSingleShotFormFillPrompt({
    transcript,
    preferredLanguage: params.preferredLanguage,
    formTitle: params.formTitle,
    targetFieldId: params.targetFieldId,
    fields: params.fields,
  });

  const response = await generateWithFallback({
    contents: prompt,
    fastMode: true,
    config: {
      responseMimeType: 'application/json',
      responseSchema: SINGLE_SHOT_FORM_FILL_SCHEMA,
    },
  });

  const parsed = parseJsonResponse<{
    rawTranscript?: string;
    officialEnglishTranslation?: string;
    unclearAnswer?: boolean;
    extractedKeyValues?: Array<{ label: string; value: string }>;
    uncertainFieldIds?: string[];
    fieldUpdates?: Array<{
      fieldId: string;
      fieldName: string;
      formattedValue: string;
      mappedProfileKey: string;
      uncertain?: boolean;
    }>;
    spokenConfirmation?: string;
    nextEmptyFieldId?: string;
  }>(response.text);

  const spokenConfirmation = parsed.spokenConfirmation
    ? await ensureTargetLanguageText(parsed.spokenConfirmation, params.preferredLanguage)
    : '';

  return {
    rawTranscript: parsed.rawTranscript || transcript,
    officialEnglishTranslation: parsed.officialEnglishTranslation || transcript,
    unclearAnswer: Boolean(parsed.unclearAnswer),
    extractedKeyValues: parsed.extractedKeyValues || [],
    uncertainFieldIds: parsed.uncertainFieldIds || [],
    fieldUpdates: parsed.fieldUpdates || [],
    spokenConfirmation,
    nextEmptyFieldId: parsed.nextEmptyFieldId || '',
  };
}

export async function streamVoiceFillForm(
  params: {
    utteranceText?: string;
    fallbackTranscript?: string;
    audioBase64?: string;
    audioMimeType?: string;
    preferredLanguage: SupportedLanguage;
    formTitle: string;
    targetFieldId?: string;
    fields: Array<{
      id: string;
      fieldName: string;
      sectionName?: string;
      fieldType?: string;
      options?: string[];
      isOfficialUseOnly?: boolean;
      plainExplanation: string;
      exampleAnswer: string;
      currentValue: string;
      mappedProfileKey: string;
      isMandatory: boolean;
    }>;
  },
  onEvent: (event: Record<string, unknown>) => void,
) {
  let transcript = params.utteranceText?.trim() ?? '';

  if (params.audioBase64 && params.audioMimeType && !transcript) {
    transcript = await transcribeUserAudio({
      audioBase64: params.audioBase64,
      audioMimeType: params.audioMimeType,
      preferredLanguage: params.preferredLanguage,
      fallbackTranscript: params.fallbackTranscript,
    });
  }

  if (!transcript) {
    throw new Error('Please speak or type your details to auto-fill the form.');
  }

  onEvent({ stage: 'transcript', transcript });

  const ai = getGeminiClient();
  const prompt = buildSingleShotFormFillPrompt({
    transcript,
    preferredLanguage: params.preferredLanguage,
    formTitle: params.formTitle,
    targetFieldId: params.targetFieldId,
    fields: params.fields,
  });

  let fullText = '';
  let lastPreview = '';
  const models = [FALLBACK_TEXT_MODEL, FALLBACK_TEXT_MODEL, PRIMARY_TEXT_MODEL];
  let streamed = false;
  let lastErr: unknown = null;

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    if (i > 0) await sleep(350 * i);
    try {
      const streamRes = await ai.models.generateContentStream({
        model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: SINGLE_SHOT_FORM_FILL_SCHEMA,
          thinkingConfig: {
            thinkingLevel:
              model === PRIMARY_TEXT_MODEL ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL,
          },
        } as never,
      });

      fullText = '';
      for await (const chunk of streamRes) {
        const txt = chunk.text ?? '';
        if (!txt) continue;
        fullText += txt;
        const partialEnglish = extractPartialStringField(
          fullText,
          'officialEnglishTranslation',
        );
        if (partialEnglish && partialEnglish !== lastPreview) {
          lastPreview = partialEnglish;
          onEvent({
            stage: 'partial',
            officialEnglishPreview: partialEnglish,
          });
        }
      }
      if (fullText.trim()) {
        streamed = true;
        break;
      }
    } catch (err) {
      lastErr = err;
      if (!isRetryableModelError(err)) {
        throw normalizeGeminiError(err);
      }
    }
  }

  if (!streamed || !fullText.trim()) {
    throw lastErr
      ? normalizeGeminiError(lastErr)
      : new Error('Streaming form extraction failed.');
  }

  const parsed = parseJsonResponse<{
    rawTranscript?: string;
    officialEnglishTranslation?: string;
    unclearAnswer?: boolean;
    extractedKeyValues?: Array<{ label: string; value: string }>;
    uncertainFieldIds?: string[];
    fieldUpdates?: Array<{
      fieldId: string;
      fieldName: string;
      formattedValue: string;
      mappedProfileKey: string;
      uncertain?: boolean;
    }>;
    spokenConfirmation?: string;
    nextEmptyFieldId?: string;
  }>(fullText);

  const spokenConfirmation = parsed.spokenConfirmation
    ? await ensureTargetLanguageText(parsed.spokenConfirmation, params.preferredLanguage)
    : '';

  const result = {
    rawTranscript: parsed.rawTranscript || transcript,
    officialEnglishTranslation: parsed.officialEnglishTranslation || transcript,
    unclearAnswer: Boolean(parsed.unclearAnswer),
    extractedKeyValues: parsed.extractedKeyValues || [],
    uncertainFieldIds: parsed.uncertainFieldIds || [],
    fieldUpdates: parsed.fieldUpdates || [],
    spokenConfirmation,
    nextEmptyFieldId: parsed.nextEmptyFieldId || '',
  };

  onEvent({ stage: 'done', result });
  return result;
}

function wrapPcmAsWav(pcmBase64: string, sampleRate = 24000): string {
  const pcmBuffer = Buffer.from(pcmBase64, 'base64');
  // If already has RIFF WAV header, return as-is
  if (pcmBuffer.length >= 4 && pcmBuffer.toString('ascii', 0, 4) === 'RIFF') {
    return pcmBase64;
  }
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * 2;
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]).toString('base64');
}

function extractInlineAudioData(res: {
  candidates?: Array<{
    content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> };
  }>;
}): { data?: string; mimeType?: string } {
  const parts = res.candidates?.[0]?.content?.parts || [];
  for (const part of parts) {
    if (part.inlineData?.data) {
      return { data: part.inlineData.data, mimeType: part.inlineData.mimeType };
    }
  }
  return {};
}

export async function generateVoiceReadBackAudio(
  text: string,
  language: SupportedLanguage = 'English',
): Promise<string> {
  const aiDefault = getGeminiClient();
  const aiAlpha = getGeminiClient('v1alpha');
  const meta = LANGUAGE_SCRIPT_META[language];

  // Guarantee the text sent to TTS is 100% pure target language native script with spoken numbers/currency
  const speechText = await ensureTargetLanguageText(text, language, true);

  const ttsModels = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'];
  let lastError: unknown = null;

  for (const model of ttsModels) {
    const attempts: Array<() => Promise<{ data?: string; mimeType?: string }>> = [
      async () => {
        const res = await aiDefault.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: speechText,
                  speechMetadata: {
                    style: `Speak strictly and naturally in ${language} (${meta.nativeName}, ${meta.bcp47}) with clear authentic ${language} pronunciation.`,
                  },
                } as never,
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Kore' },
              },
            },
          } as never,
        });
        return extractInlineAudioData(res);
      },
      async () => {
        const res = await aiDefault.models.generateContent({
          model,
          contents: speechText,
          config: {
            systemInstruction: `Read the user text aloud strictly in ${language} (${meta.nativeName}, ${meta.bcp47}). Do not translate or switch to any other language.`,
            responseModalities: ['AUDIO'],
          } as never,
        });
        return extractInlineAudioData(res);
      },
      async () => {
        const res = await aiAlpha.models.generateContent({
          model,
          contents: speechText,
          config: {
            responseModalities: ['AUDIO'],
          } as never,
        });
        return extractInlineAudioData(res);
      },
    ];

    for (const attempt of attempts) {
      try {
        const { data } = await attempt();
        if (data) {
          return wrapPcmAsWav(data);
        }
      } catch (err) {
        lastError = err;
        if (isRetryableModelError(err)) {
          break; // Switch immediately to the next TTS model on 429/503
        }
      }
    }
  }

  throw lastError
    ? normalizeGeminiError(lastError)
    : new Error('Speech synthesis did not return audio data.');
}

export async function extractReceiptWithGemini(params: {
  receiptText?: string;
  fileBase64?: string;
  mimeType?: string;
}) {
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (params.fileBase64 && params.mimeType) {
    parts.push({
      inlineData: {
        mimeType: params.mimeType,
        data: params.fileBase64,
      },
    });
  }

  parts.push({
    text: `Extract structured application tracking details from this government application acknowledgment receipt.
Return dates in YYYY-MM-DD format where visible, officialStatusUrl (the authentic .gov.in portal URL for checking status such as https://scholarships.gov.in, https://ssc.gov.in, https://upsconline.nic.in, https://serviceonline.gov.in, or https://pgportal.gov.in/Status), and 3 milestone stages.
Do NOT invent fake approval status; mark document verification or final approval accurately as In progress or Awaiting official update based on what the receipt states.
${params.receiptText ? `\nReceipt Content:\n${params.receiptText}` : ''}`,
  });

  const response = await generateWithFallback({
    contents: { parts },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          applicationNumber: { type: Type.STRING },
          title: { type: Type.STRING },
          portalName: { type: Type.STRING },
          officialStatusUrl: { type: Type.STRING },
          category: {
            type: Type.STRING,
            description:
              'One of: Education, Employment, Government welfare, Livelihood, Citizen services, Senior citizens',
          },
          submissionDate: { type: Type.STRING },
          deadlineOrAdmitDate: { type: Type.STRING },
          notes: { type: Type.STRING },
          stages: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                label: { type: Type.STRING },
                status: {
                  type: Type.STRING,
                  description: 'Completed, In progress, or Awaiting official update',
                },
                date: { type: Type.STRING },
              },
              required: ['label', 'status', 'date'],
            },
          },
        },
        required: [
          'applicationNumber',
          'title',
          'portalName',
          'officialStatusUrl',
          'category',
          'submissionDate',
          'deadlineOrAdmitDate',
          'notes',
          'stages',
        ],
      },
    },
  });

  return parseJsonResponse<{
    applicationNumber?: string;
    title?: string;
    portalName?: string;
    officialStatusUrl?: string;
    category?: string;
    submissionDate?: string;
    deadlineOrAdmitDate?: string;
    notes?: string;
    stages?: Array<{ label: string; status: string; date: string }>;
  }>(response.text);
}

export async function draftGrievanceWithGemini(params: {
  applicationNumber: string;
  schemeName: string;
  portalName: string;
  submissionDate: string;
  issueType: GrievanceIssueType;
  regionalLanguage: SupportedLanguage;
  applicantName: string;
  districtAndState: string;
  additionalContext?: string;
}) {
  const prompt = `You are VoxFormly Grievance & RTI Assistant.
Draft a formal, respectful, legally accurate Indian citizen grievance letter or RTI application (referencing RTI Act 2005 Section 6(1) if issueType is RTI, or CPGRAMS / State Grievance Redressal format otherwise).

Details:
- Applicant Name: ${params.applicantName}
- Location: ${params.districtAndState}
- Scheme / Exam Name: ${params.schemeName}
- Application Reference ID: ${params.applicationNumber}
- Portal / Department: ${params.portalName}
- Submission Date: ${params.submissionDate}
- Issue Type: ${params.issueType}
- Additional Context: ${params.additionalContext || 'Application has remained pending beyond normal processing timeline.'}
- Regional Language Requested: ${params.regionalLanguage}

Provide:
1. englishLetter: Complete formal letter ready for submission.
2. regionalLetter: Accurate formal translation of the letter in ${params.regionalLanguage} (if regionalLanguage is English, provide a concise citizen filing summary).
3. officialPortalName: Name of the appropriate official grievance or RTI portal.
4. officialPortalUrl: Official .gov.in URL (e.g., https://pgportal.gov.in or https://rtionline.gov.in).
5. proceduralSteps: 3-4 clear, practical steps reminding the citizen to review and submit directly on the official portal.`;

  const response = await generateWithFallback({
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          englishLetter: { type: Type.STRING },
          regionalLetter: { type: Type.STRING },
          officialPortalName: { type: Type.STRING },
          officialPortalUrl: { type: Type.STRING },
          proceduralSteps: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'englishLetter',
          'regionalLetter',
          'officialPortalName',
          'officialPortalUrl',
          'proceduralSteps',
        ],
      },
    },
  });

  return parseJsonResponse<{
    englishLetter?: string;
    regionalLetter?: string;
    officialPortalName?: string;
    officialPortalUrl?: string;
    proceduralSteps?: string[];
  }>(response.text);
}
