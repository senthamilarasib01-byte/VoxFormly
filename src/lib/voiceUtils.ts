import type { SupportedLanguage } from '../types/voxformly';

export const LANGUAGE_BCP47: Record<SupportedLanguage, string> = {
  English: 'en-IN',
  Tamil: 'ta-IN',
  Hindi: 'hi-IN',
  Telugu: 'te-IN',
  Malayalam: 'ml-IN',
  Marathi: 'mr-IN',
  Kannada: 'kn-IN',
  Bengali: 'bn-IN',
  Gujarati: 'gu-IN',
  Punjabi: 'pa-IN',
  Odia: 'or-IN',
  Assamese: 'as-IN',
  Urdu: 'ur-IN',
};

export function pickSupportedAudioMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((type) => {
    try {
      return MediaRecorder.isTypeSupported(type);
    } catch {
      return false;
    }
  });
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const bytes = base64ToUint8Array(base64);
  return new Blob([bytes.buffer as ArrayBuffer], { type: mimeType });
}

let sharedAudioEl: HTMLAudioElement | null = null;
let activeAudioUrl: string | null = null;
let sharedAudioCtx: AudioContext | null = null;
let activeBufferSource: AudioBufferSourceNode | null = null;
let activeSpeakTimer: ReturnType<typeof setTimeout> | null = null;
let activeWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
let cachedVoices: SpeechSynthesisVoice[] = [];
let voicesHooked = false;
let activePlayToken = 0;

function ensureVoicesLoaded() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const refresh = () => {
    try {
      const list = window.speechSynthesis.getVoices();
      if (list.length > 0) {
        cachedVoices = list;
      }
    } catch {
      // Ignore
    }
  };
  refresh();
  if (!voicesHooked) {
    voicesHooked = true;
    try {
      window.speechSynthesis.addEventListener('voiceschanged', refresh);
    } catch {
      // Ignore
    }
  }
}

if (typeof window !== 'undefined') {
  ensureVoicesLoaded();
}

/**
 * Call synchronously inside any user tap/click handler before awaiting async APIs
 * so Chrome unlocks Web Audio, HTMLAudioElement, and SpeechSynthesis.
 */
export function unlockVoicePlayback() {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (AudioCtx) {
      if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
        sharedAudioCtx = new AudioCtx();
      }
      if (sharedAudioCtx.state === 'suspended') {
        void sharedAudioCtx.resume();
      }
      // Play 1 silent sample inside gesture to guarantee Chrome Web Audio unlock
      const silentBuffer = sharedAudioCtx.createBuffer(1, 1, 22050);
      const source = sharedAudioCtx.createBufferSource();
      source.buffer = silentBuffer;
      source.connect(sharedAudioCtx.destination);
      source.start(0);
    }
  } catch {
    // Ignore AudioContext errors
  }

  try {
    if (!sharedAudioEl) {
      sharedAudioEl = new Audio();
      sharedAudioEl.preload = 'auto';
    }
    ensureVoicesLoaded();
  } catch {
    // Ignore
  }
}

export function stopActiveVoicePlayback() {
  activePlayToken++;
  if (activeSpeakTimer) {
    clearTimeout(activeSpeakTimer);
    activeSpeakTimer = null;
  }
  if (activeWatchdogTimer) {
    clearTimeout(activeWatchdogTimer);
    activeWatchdogTimer = null;
  }
  if (activeBufferSource) {
    try {
      activeBufferSource.onended = null;
      activeBufferSource.stop();
      activeBufferSource.disconnect();
    } catch {
      // Ignore
    }
    activeBufferSource = null;
  }
  if (sharedAudioEl) {
    try {
      sharedAudioEl.pause();
      sharedAudioEl.currentTime = 0;
      sharedAudioEl.onended = null;
      sharedAudioEl.onerror = null;
    } catch {
      // Ignore
    }
  }
  if (activeAudioUrl) {
    URL.revokeObjectURL(activeAudioUrl);
    activeAudioUrl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }
}

const LANGUAGE_VOICE_NAMES: Record<SupportedLanguage, string[]> = {
  English: ['english'],
  Tamil: ['tamil', 'தமிழ்', 'valluvar', 'pallavi'],
  Hindi: ['hindi', 'हिन्दी', 'हिंदी', 'kalpana', 'hemant', 'madhur', 'swara'],
  Telugu: ['telugu', 'తెలుగు', 'chitra', 'mohan', 'shruti'],
  Malayalam: ['malayalam', 'മലയാളം', 'midhun', 'sobha'],
  Marathi: ['marathi', 'मराठी', 'aarohi', 'manohar'],
  Kannada: ['kannada', 'ಕನ್ನಡ', 'gagan', 'sapna'],
  Bengali: ['bengali', 'bangla', 'বাংলা', 'bashkar', 'tanishaa'],
  Gujarati: ['gujarati', 'ગુજરાતી', 'dhwani', 'niranjan'],
  Punjabi: ['punjabi', 'ਪੰਜਾਬੀ', 'gurpreet'],
  Odia: ['odia', 'oriya', 'ଓଡ଼ିଆ'],
  Assamese: ['assamese', 'অসমীয়া'],
  Urdu: ['urdu', 'اردو', 'asad', 'uzma'],
};

function pickBestSynthesisVoice(
  bcp47: string,
  language: SupportedLanguage,
): SpeechSynthesisVoice | null {
  ensureVoicesLoaded();
  const voices =
    cachedVoices.length > 0
      ? cachedVoices
      : typeof window !== 'undefined' && 'speechSynthesis' in window
        ? window.speechSynthesis.getVoices()
        : [];
  if (!voices.length) return null;
  const normalized = bcp47.toLowerCase();
  const shortCode = normalized.split('-')[0];
  const keywords = LANGUAGE_VOICE_NAMES[language] || [];

  return (
    voices.find((v) => v.lang.toLowerCase() === normalized) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(`${shortCode}-`)) ||
    voices.find((v) => v.lang.toLowerCase() === shortCode) ||
    voices.find((v) =>
      keywords.some((kw) => v.name.toLowerCase().includes(kw)),
    ) ||
    null
  );
}

function speakWithBrowserSynthesis(
  text: string,
  language: SupportedLanguage,
  token: number,
  onEnded?: () => void,
  englishFallbackText?: string,
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }
  try {
    const synth = window.speechSynthesis;
    const hadActiveSpeech = synth.speaking || synth.pending;
    if (hadActiveSpeech) {
      synth.cancel();
    }

    const startUtterance = () => {
      if (token !== activePlayToken) return;
      const bcp47 = LANGUAGE_BCP47[language] || 'en-IN';
      const matchedVoice = pickBestSynthesisVoice(bcp47, language);

      // If browser has NO local voice for this regional language AND we have English fallback text,
      // speak the English translation via en-IN rather than letting another regional voice butcher Unicode script.
      const useEnglishFallback =
        language !== 'English' && !matchedVoice && Boolean(englishFallbackText?.trim());
      const spokenText = useEnglishFallback ? englishFallbackText!.trim() : text;
      const spokenLang = useEnglishFallback ? 'en-IN' : bcp47;
      const chosenVoice = useEnglishFallback
        ? pickBestSynthesisVoice('en-IN', 'English')
        : matchedVoice;

      const utterance = new SpeechSynthesisUtterance(spokenText);
      utterance.lang = spokenLang;
      utterance.rate = 0.96;
      if (chosenVoice) {
        utterance.voice = chosenVoice;
      }

      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (activeWatchdogTimer) {
          clearTimeout(activeWatchdogTimer);
          activeWatchdogTimer = null;
        }
        if (token === activePlayToken) {
          onEnded?.();
        }
      };

      utterance.onend = finish;
      utterance.onerror = () => {
        if (!settled && !useEnglishFallback && englishFallbackText?.trim()) {
          const enVoice = pickBestSynthesisVoice('en-IN', 'English');
          const retryUtt = new SpeechSynthesisUtterance(englishFallbackText.trim());
          retryUtt.lang = 'en-IN';
          if (enVoice) retryUtt.voice = enVoice;
          retryUtt.rate = 0.96;
          retryUtt.onend = finish;
          retryUtt.onerror = finish;
          synth.speak(retryUtt);
          return;
        }
        finish();
      };

      const maxDurationMs = Math.max(8000, Math.min(45000, spokenText.length * 160));
      activeWatchdogTimer = setTimeout(finish, maxDurationMs);

      synth.speak(utterance);
      if (synth.paused) {
        synth.resume();
      }
    };

    if (hadActiveSpeech) {
      activeSpeakTimer = setTimeout(startUtterance, 50);
    } else {
      startUtterance();
    }
    return true;
  } catch {
    return false;
  }
}

async function playWavViaAudioContext(
  base64: string,
  token: number,
  onEnded?: () => void,
): Promise<boolean> {
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') return false;
  try {
    if (sharedAudioCtx.state === 'suspended') {
      await sharedAudioCtx.resume();
    }
    if (sharedAudioCtx.state !== 'running') return false;
    const bytes = base64ToUint8Array(base64);
    const decoded = await sharedAudioCtx.decodeAudioData(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    );
    if (token !== activePlayToken) return false;

    const source = sharedAudioCtx.createBufferSource();
    source.buffer = decoded;
    source.connect(sharedAudioCtx.destination);
    activeBufferSource = source;
    source.onended = () => {
      if (activeBufferSource === source) {
        activeBufferSource = null;
      }
      if (token === activePlayToken) {
        onEnded?.();
      }
    };
    source.start(0);
    return true;
  } catch {
    return false;
  }
}

export async function playVoiceReply(
  text: string,
  language: SupportedLanguage,
  options?: {
    isAutoPlay?: boolean;
    onEnded?: () => void;
    englishFallbackText?: string;
  },
): Promise<{ played: boolean; blockedByAutoplay?: boolean }> {
  if (!text.trim()) return { played: false };
  stopActiveVoicePlayback();
  const token = ++activePlayToken;

  try {
    const response = await fetch('/api/ai/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, language }),
    });
    const data = await response.json();
    if (token !== activePlayToken) {
      return { played: false };
    }
    if (!response.ok || !data.audioBase64) {
      throw new Error(data.error || 'Could not generate voice reply.');
    }

    const playedCtx = await playWavViaAudioContext(
      data.audioBase64,
      token,
      options?.onEnded,
    );
    if (playedCtx) {
      return { played: true };
    }
    if (token !== activePlayToken) {
      return { played: false };
    }

    const blob = base64ToBlob(data.audioBase64, data.mimeType || 'audio/wav');
    const url = URL.createObjectURL(blob);
    if (!sharedAudioEl) {
      sharedAudioEl = new Audio();
    }
    const audio = sharedAudioEl;
    activeAudioUrl = url;
    audio.src = url;

    audio.onended = () => {
      if (activeAudioUrl === url) {
        URL.revokeObjectURL(url);
        activeAudioUrl = null;
      }
      if (token === activePlayToken) {
        options?.onEnded?.();
      }
    };
    audio.onerror = () => {
      if (activeAudioUrl === url) {
        URL.revokeObjectURL(url);
        activeAudioUrl = null;
      }
      if (token === activePlayToken) {
        const spokeFallback = speakWithBrowserSynthesis(
          text,
          language,
          token,
          options?.onEnded,
          options?.englishFallbackText,
        );
        if (!spokeFallback) options?.onEnded?.();
      }
    };

    try {
      await audio.play();
      return { played: true };
    } catch (playErr) {
      if (
        playErr instanceof Error &&
        (playErr.name === 'NotAllowedError' ||
          playErr.message.toLowerCase().includes('user gesture') ||
          playErr.message.toLowerCase().includes('autoplay'))
      ) {
        const spokeFallback = speakWithBrowserSynthesis(
          text,
          language,
          token,
          options?.onEnded,
          options?.englishFallbackText,
        );
        if (spokeFallback) return { played: true };
        if (options?.isAutoPlay) {
          options?.onEnded?.();
          return { played: false, blockedByAutoplay: true };
        }
      }
      throw playErr;
    }
  } catch (err) {
    if (token !== activePlayToken) return { played: false };
    const spokeFallback = speakWithBrowserSynthesis(
      text,
      language,
      token,
      options?.onEnded,
      options?.englishFallbackText,
    );
    if (spokeFallback) {
      return { played: true };
    }
    options?.onEnded?.();
    if (options?.isAutoPlay) {
      return { played: false };
    }
    throw err;
  }
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<{
    isFinal?: boolean;
    0?: { transcript?: string };
  }>;
}

export interface ChromeSpeechSession {
  stop: () => string;
  stopAndFlush: () => Promise<string>;
}

const TARGET_SCRIPT_RANGES: Record<SupportedLanguage, RegExp | null> = {
  English: null,
  Tamil: /[\u0B80-\u0BFF]/,
  Hindi: /[\u0900-\u097F]/,
  Telugu: /[\u0C00-\u0C7F]/,
  Malayalam: /[\u0D00-\u0D7F]/,
  Marathi: /[\u0900-\u097F]/,
  Kannada: /[\u0C80-\u0CFF]/,
  Bengali: /[\u0980-\u09FF]/,
  Gujarati: /[\u0A80-\u0AFF]/,
  Punjabi: /[\u0A00-\u0A7F]/,
  Odia: /[\u0B00-\u0B7F]/,
  Assamese: /[\u0980-\u09FF]/,
  Urdu: /[\u0600-\u06FF]/,
};

const ALL_INDIC_RANGES: Array<{ regex: RegExp; langs: SupportedLanguage[] }> = [
  { regex: /[\u0B80-\u0BFF]/, langs: ['Tamil'] },
  { regex: /[\u0900-\u097F]/, langs: ['Hindi', 'Marathi'] },
  { regex: /[\u0C00-\u0C7F]/, langs: ['Telugu'] },
  { regex: /[\u0D00-\u0D7F]/, langs: ['Malayalam'] },
  { regex: /[\u0C80-\u0CFF]/, langs: ['Kannada'] },
  { regex: /[\u0980-\u09FF]/, langs: ['Bengali', 'Assamese'] },
  { regex: /[\u0A80-\u0AFF]/, langs: ['Gujarati'] },
  { regex: /[\u0A00-\u0A7F]/, langs: ['Punjabi'] },
  { regex: /[\u0B00-\u0B7F]/, langs: ['Odia'] },
  { regex: /[\u0600-\u06FF]/, langs: ['Urdu'] },
];

export function isCleanTargetTranscript(
  text: string,
  language: SupportedLanguage,
): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 2) return false;
  // Reject if characters from any OTHER regional script appeared
  for (const group of ALL_INDIC_RANGES) {
    if (!group.langs.includes(language) && group.regex.test(trimmed)) {
      return false;
    }
  }
  const targetRegex = TARGET_SCRIPT_RANGES[language];
  if (!targetRegex) {
    // English: accept Latin letters or digits
    return /[A-Za-z0-9]/.test(trimmed);
  }
  // Regional language: accept target script OR Latin/digits (e.g. spoken English names, numbers, dates, IFSC)
  return targetRegex.test(trimmed) || /[A-Za-z0-9]/.test(trimmed);
}

/**
 * Starts Chrome's built-in SpeechRecognition in parallel with MediaRecorder
 * as a real-time low-latency streaming transcript across all 13 supported languages.
 */
export function startChromeSpeechBackup(
  language: SupportedLanguage,
  onTranscriptUpdate?: (text: string) => void,
): ChromeSpeechSession | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  };
  const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
  if (!Ctor) return null;

  try {
    const recognition = new Ctor();
    recognition.lang = LANGUAGE_BCP47[language] || 'en-IN';
    recognition.continuous = true;
    recognition.interimResults = true;

    let latestTranscript = '';
    let resolveEnd: (() => void) | null = null;

    recognition.onresult = (event) => {
      const parts: string[] = [];
      for (let i = 0; i < event.results.length; i++) {
        const piece = event.results[i]?.[0]?.transcript;
        if (piece) parts.push(piece);
      }
      latestTranscript = parts.join(' ').trim();
      if (latestTranscript) {
        onTranscriptUpdate?.(latestTranscript);
      }
    };
    recognition.onend = () => {
      resolveEnd?.();
      resolveEnd = null;
    };
    recognition.onerror = () => {
      resolveEnd?.();
      resolveEnd = null;
    };
    recognition.start();

    return {
      stop: () => {
        try {
          recognition.stop();
        } catch {
          // Ignore
        }
        return latestTranscript;
      },
      stopAndFlush: () =>
        new Promise<string>((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            resolve(latestTranscript);
          };
          resolveEnd = finish;
          try {
            recognition.stop();
          } catch {
            finish();
            return;
          }
          setTimeout(finish, latestTranscript.trim() ? 45 : 130);
        }),
    };
  } catch {
    return null;
  }
}

export type MicPermissionState =
  | 'granted'
  | 'prompt'
  | 'denied'
  | 'unsupported'
  | 'unknown';

export function isEmbeddedPreviewFrame(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export async function checkMicrophonePermission(): Promise<MicPermissionState> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'unknown';
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    const win = window as unknown as {
      SpeechRecognition?: unknown;
      webkitSpeechRecognition?: unknown;
    };
    return win.SpeechRecognition || win.webkitSpeechRecognition
      ? 'prompt'
      : 'unsupported';
  }
  try {
    if (navigator.permissions?.query) {
      const status = await navigator.permissions.query({
        name: 'microphone' as PermissionName,
      });
      if (
        status.state === 'granted' ||
        status.state === 'prompt' ||
        status.state === 'denied'
      ) {
        return status.state;
      }
    }
  } catch {
    // Safari / some iframe contexts throw on permissions.query({ name: 'microphone' })
  }
  return 'unknown';
}

export async function requestMicrophoneAccess(): Promise<{
  granted: boolean;
  state: MicPermissionState;
  error?: string;
}> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { granted: false, state: 'unsupported', error: 'Browser unavailable.' };
  }
  if (!window.isSecureContext) {
    return {
      granted: false,
      state: 'denied',
      error: 'Microphone requires HTTPS or http://localhost:3000 in Chrome.',
    };
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    return {
      granted: false,
      state: 'unsupported',
      error: 'Microphone capture API is not available in this browser.',
    };
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
      },
    });
    stream.getTracks().forEach((t) => t.stop());
    return { granted: true, state: 'granted' };
  } catch (err) {
    const state = await checkMicrophonePermission();
    return {
      granted: false,
      state: state === 'granted' ? 'granted' : 'denied',
      error: formatMicrophoneError(err),
    };
  }
}

export function formatMicrophoneError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : '';
  if (
    name === 'NotAllowedError' ||
    name === 'SecurityError' ||
    msg.toLowerCase().includes('permission') ||
    msg.toLowerCase().includes('not allowed')
  ) {
    if (isEmbeddedPreviewFrame()) {
      return 'Microphone is currently blocked in this browser/preview frame. Click the tune/lock icon near the Chrome address bar → allow Microphone, or open the App URL directly in a new Chrome tab and tap "Allow Microphone".';
    }
    return 'Microphone permission is blocked in Chrome. Click the tune/lock icon near the address bar, set Microphone to Allow, then tap "Allow Microphone".';
  }
  if (
    name === 'NotFoundError' ||
    msg.toLowerCase().includes('requested device not found')
  ) {
    return 'No microphone was detected on this device. Connect a mic or type your command/answer below.';
  }
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'Microphone access requires http://localhost:3000 or HTTPS in Chrome.';
  }
  return msg || 'Please allow microphone access in Chrome or type your answer below.';
}

export interface UnifiedVoiceCaptureResult {
  audioBase64?: string;
  audioMimeType?: string;
  fallbackText?: string;
  utteranceText?: string;
}

export interface UnifiedVoiceSession {
  stop: () => void;
  abort: () => void;
}

function floatToInt16PcmBase64(input: Float32Array): string {
  const buffer = new ArrayBuffer(input.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function postSseStream<T>(
  url: string,
  body: Record<string, unknown>,
  onProgress?: (event: {
    stage?: string;
    transcript?: string;
    officialEnglishPreview?: string;
    assistantReplyPreview?: string;
  }) => void,
): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    let errText = 'Streaming request failed.';
    try {
      const errJson = (await response.json()) as { error?: string };
      if (errJson.error) errText = errJson.error;
    } catch {
      // Ignore parse error
    }
    throw new Error(errText);
  }

  if (!response.body) {
    return (await response.json()) as T;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalResult: T | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split('\n\n');
    buffer = events.pop() || '';

    for (const rawEvent of events) {
      const dataLines = rawEvent
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim());
      if (dataLines.length === 0) continue;
      const jsonStr = dataLines.join('\n');
      try {
        const evt = JSON.parse(jsonStr) as {
          stage?: string;
          transcript?: string;
          officialEnglishPreview?: string;
          assistantReplyPreview?: string;
          result?: T;
          error?: string;
        };
        if (evt.stage === 'error') {
          throw new Error(evt.error || 'Voice streaming error.');
        }
        if (evt.stage === 'done' && evt.result) {
          finalResult = evt.result;
        } else {
          onProgress?.(evt);
        }
      } catch (err) {
        if (err instanceof Error && err.message !== 'Unexpected end of JSON input') {
          throw err;
        }
      }
    }
  }

  if (!finalResult) {
    throw new Error('Did not receive final response from voice stream.');
  }
  return finalResult;
}

export async function startUnifiedVoiceRecorder(params: {
  language: SupportedLanguage;
  onLiveTranscript?: (text: string) => void;
  onWaveformLevels?: (levels: number[]) => void;
  onComplete: (result: UnifiedVoiceCaptureResult) => void | Promise<void>;
  onError: (message: string) => void;
}): Promise<UnifiedVoiceSession> {
  unlockVoicePlayback();
  stopActiveVoicePlayback();

  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    const speechOnly = startChromeSpeechBackup(
      params.language,
      params.onLiveTranscript,
    );
    if (speechOnly) {
      return {
        stop: () => {
          void speechOnly.stopAndFlush().then((txt) => {
            if (txt.trim()) {
              void params.onComplete({ utteranceText: txt.trim(), fallbackText: txt.trim() });
            } else {
              params.onError('Could not hear speech. Please tap the mic and speak clearly.');
            }
          });
        },
        abort: () => {
          speechOnly.stop();
        },
      };
    }
    throw new Error(
      'Microphone is unavailable in this browser. Please type your details below.',
    );
  }

  // Acquire getUserMedia FIRST so Chrome prompts cleanly without SpeechRecognition contention
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
      },
    });
  } catch (err) {
    throw new Error(formatMicrophoneError(err));
  }

  let chromeLiveText = '';
  let liveCommittedSegments: string[] = [];
  let liveInterimSegment = '';

  const publishBestLiveTranscript = () => {
    const wsCombined = [
      ...liveCommittedSegments,
      liveInterimSegment,
    ]
      .join(' ')
      .trim();
    const best =
      isCleanTargetTranscript(wsCombined, params.language) && wsCombined.length >= chromeLiveText.length
        ? wsCombined
        : chromeLiveText || wsCombined;
    if (best) {
      params.onLiveTranscript?.(best);
    }
  };

  let speechBackup: ChromeSpeechSession | null = null;
  try {
    speechBackup = startChromeSpeechBackup(params.language, (txt) => {
      chromeLiveText = txt;
      publishBestLiveTranscript();
    });
  } catch {
    speechBackup = null;
  }

  // Live PCM WebSocket + Real-time Waveform Analyser
  let liveWs: WebSocket | null = null;
  let liveWsReady = false;
  let pcmAudioCtx: AudioContext | null = null;
  let pcmSource: MediaStreamAudioSourceNode | null = null;
  let pcmProcessor: ScriptProcessorNode | null = null;
  let analyserNode: AnalyserNode | null = null;
  let waveformRaf: number | null = null;
  let lastWavePush = 0;

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (AudioCtx) {
      pcmAudioCtx = new AudioCtx({ sampleRate: 16000 });
      pcmSource = pcmAudioCtx.createMediaStreamSource(stream);
      analyserNode = pcmAudioCtx.createAnalyser();
      analyserNode.fftSize = 64;
      pcmSource.connect(analyserNode);

      if (params.onWaveformLevels) {
        const freqData = new Uint8Array(analyserNode.frequencyBinCount);
        const tickWaveform = (now: number) => {
          if (!analyserNode) return;
          if (now - lastWavePush > 55) {
            lastWavePush = now;
            analyserNode.getByteFrequencyData(freqData);
            const bars: number[] = [];
            const barCount = 20;
            for (let i = 0; i < barCount; i++) {
              const val = freqData[i % freqData.length] || 0;
              bars.push(Math.max(0.1, Math.min(1, val / 190)));
            }
            params.onWaveformLevels?.(bars);
          }
          waveformRaf = window.requestAnimationFrame(tickWaveform);
        };
        waveformRaf = window.requestAnimationFrame(tickWaveform);
      }

      // Open Live API WebSocket stream for real-time audio transcription
      try {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${proto}//${window.location.host}/ws/live-transcribe?lang=${encodeURIComponent(params.language)}`;
        liveWs = new WebSocket(wsUrl);
        liveWs.onmessage = (ev) => {
          try {
            const msg = JSON.parse(String(ev.data)) as {
              type?: string;
              text?: string;
            };
            if (msg.type === 'ready') {
              liveWsReady = true;
            } else if (msg.type === 'interim' && msg.text) {
              liveInterimSegment = msg.text.trim();
              publishBestLiveTranscript();
            } else if (msg.type === 'final' && msg.text) {
              const cleaned = msg.text.trim();
              if (cleaned) {
                liveCommittedSegments.push(cleaned);
                liveInterimSegment = '';
                publishBestLiveTranscript();
              }
            } else if (msg.type === 'error') {
              liveWsReady = false;
            }
          } catch {
            // Ignore malformed WS message
          }
        };
        liveWs.onerror = () => {
          liveWsReady = false;
        };
        liveWs.onclose = () => {
          liveWsReady = false;
        };
      } catch {
        liveWs = null;
      }

      pcmProcessor = pcmAudioCtx.createScriptProcessor(4096, 1, 1);
      pcmSource.connect(pcmProcessor);
      pcmProcessor.connect(pcmAudioCtx.destination);
      pcmProcessor.onaudioprocess = (event) => {
        if (liveWs && liveWs.readyState === WebSocket.OPEN && liveWsReady) {
          const channel = event.inputBuffer.getChannelData(0);
          const b64 = floatToInt16PcmBase64(channel);
          liveWs.send(
            JSON.stringify({ audio: b64, mimeType: 'audio/pcm;rate=16000' }),
          );
        }
      };
    }
  } catch {
    // Web Audio / WebSocket optional; MediaRecorder + Chrome SpeechRecognition still work cleanly
  }

  const cleanupStreamingResources = () => {
    if (waveformRaf !== null) {
      window.cancelAnimationFrame(waveformRaf);
      waveformRaf = null;
    }
    params.onWaveformLevels?.([]);
    try {
      pcmProcessor?.disconnect();
      pcmSource?.disconnect();
      analyserNode?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    pcmProcessor = null;
    pcmSource = null;
    analyserNode = null;
    if (pcmAudioCtx && pcmAudioCtx.state !== 'closed') {
      void pcmAudioCtx.close().catch(() => undefined);
    }
    pcmAudioCtx = null;
    if (liveWs) {
      try {
        if (liveWs.readyState === WebSocket.OPEN) {
          liveWs.send(JSON.stringify({ type: 'stop' }));
        }
        liveWs.close();
      } catch {
        // Ignore WS close errors
      }
      liveWs = null;
    }
  };

  const supportedMime = pickSupportedAudioMimeType();
  let recorder: MediaRecorder;
  try {
    recorder = supportedMime
      ? new MediaRecorder(stream, {
          mimeType: supportedMime,
          audioBitsPerSecond: 24000,
        })
      : new MediaRecorder(stream, { audioBitsPerSecond: 24000 });
  } catch {
    recorder = supportedMime
      ? new MediaRecorder(stream, { mimeType: supportedMime })
      : new MediaRecorder(stream);
  }
  const actualMime = recorder.mimeType || supportedMime || 'audio/webm';
  const chunks: Blob[] = [];
  let aborted = false;

  recorder.ondataavailable = (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data);
  };

  recorder.onstop = async () => {
    cleanupStreamingResources();
    stream.getTracks().forEach((t) => t.stop());
    const chromeFinal = ((await speechBackup?.stopAndFlush()) || '').trim();
    const wsFinal = [...liveCommittedSegments, liveInterimSegment]
      .join(' ')
      .trim();
    const fallbackText =
      isCleanTargetTranscript(wsFinal, params.language) && wsFinal.length > chromeFinal.length
        ? wsFinal
        : chromeFinal || wsFinal;
    if (aborted) return;

    // FAST PATH: If Chrome SpeechRecognition or Live WS already produced a clean transcript in target script,
    // pass it directly without encoding/uploading audio so transcription is near-instantaneous.
    if (isCleanTargetTranscript(fallbackText, params.language)) {
      await params.onComplete({
        utteranceText: fallbackText,
        fallbackText,
      });
      return;
    }

    const blob = new Blob(chunks, { type: actualMime });
    if (blob.size < 256) {
      if (fallbackText) {
        await params.onComplete({ utteranceText: fallbackText, fallbackText });
      } else {
        params.onError('Could not hear speech. Please tap the mic and speak clearly.');
      }
      return;
    }

    const reader = new FileReader();
    reader.onloadend = async () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
      await params.onComplete({
        audioBase64: base64 || undefined,
        audioMimeType: actualMime,
        fallbackText: fallbackText || undefined,
      });
    };
    reader.onerror = () => {
      if (fallbackText) {
        void params.onComplete({ utteranceText: fallbackText, fallbackText });
      } else {
        params.onError('Failed to process recorded audio.');
      }
    };
    reader.readAsDataURL(blob);
  };

  recorder.start(100);

  return {
    stop: () => {
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        cleanupStreamingResources();
        void speechBackup?.stopAndFlush().then((txt) => {
          if (!aborted && txt.trim()) {
            void params.onComplete({ utteranceText: txt.trim(), fallbackText: txt.trim() });
          }
        });
      }
    },
    abort: () => {
      aborted = true;
      cleanupStreamingResources();
      speechBackup?.stop();
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // Ignore
        }
      }
      stream.getTracks().forEach((t) => t.stop());
    },
  };
}

