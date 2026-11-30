import dotenv from 'dotenv';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import {
  analyzeFormWithGemini,
  createLiveTranscribeSession,
  draftGrievanceWithGemini,
  extractReceiptWithGemini,
  fillFormFieldsByVoice,
  generateVoiceReadBackAudio,
  processVoiceSaathi,
  streamVoiceFillForm,
  streamVoiceSaathi,
} from './server/gemini.ts';
import { isSupportedLanguage } from './src/lib/i18n.ts';
import type { SupportedLanguage } from './src/types/voxformly.ts';

dotenv.config({ path: '.env.local' });
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '25mb' }));
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'microphone=*');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  const getHttpStatusFromError = (err: unknown): number => {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high-demand')) {
      return 503;
    }
    if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
      return 429;
    }
    return 500;
  };

  // AI Module 1: Smart Form Assistant (PDF / Image OCR + Explanation)
  app.post('/api/ai/analyze-form', async (req, res) => {
    try {
      const {
        formText,
        fileBase64,
        mimeType,
        targetLanguage,
        profile = {},
        documents = [],
      } = req.body;

      const resolvedLanguage: SupportedLanguage = isSupportedLanguage(targetLanguage)
        ? targetLanguage
        : 'English';

      const result = await analyzeFormWithGemini({
        formText,
        fileBase64,
        mimeType,
        targetLanguage: resolvedLanguage,
        profile,
        documents,
      });

      const fields = (result.fields || []).map(
        (f: Record<string, unknown>, idx: number) => {
          const key = (f.mappedProfileKey as string) || '';
          const mappedVal =
            key && key in profile ? String((profile as Record<string, unknown>)[key] ?? '') : '';
          return {
            ...f,
            id: (f.id as string) || `field-${idx + 1}`,
            currentValue: mappedVal,
          };
        },
      );

      res.json({
        form: {
          ...result,
          targetLanguage: resolvedLanguage,
          fields,
        },
      });
    } catch (err) {
      const status = getHttpStatusFromError(err);
      res.status(status).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to analyze the form with Gemini.',
        retryable: status === 503 || status === 429,
      });
    }
  });

  // AI Module 2: VoiceSaathi (Speech-to-Text + Translation + Formatting)
  app.post('/api/ai/voicesaathi', async (req, res) => {
    try {
      const result = await processVoiceSaathi({
        utteranceText: req.body.utteranceText,
        fallbackTranscript: req.body.fallbackTranscript,
        audioBase64: req.body.audioBase64,
        audioMimeType: req.body.audioMimeType,
        preferredLanguage: req.body.preferredLanguage || 'English',
      });
      res.json(result);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to process voice input.';
      res.status(getHttpStatusFromError(err)).json({ error: msg });
    }
  });

  // Streaming SSE endpoint for VoiceSaathi (low-latency incremental transcript & parse updates)
  app.post('/api/ai/voicesaathi/stream', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    try {
      await streamVoiceSaathi(
        {
          utteranceText: req.body.utteranceText,
          fallbackTranscript: req.body.fallbackTranscript,
          audioBase64: req.body.audioBase64,
          audioMimeType: req.body.audioMimeType,
          preferredLanguage: req.body.preferredLanguage || 'English',
        },
        writeEvent,
      );
      res.end();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to process streaming voice input.';
      writeEvent({ stage: 'error', error: msg });
      res.end();
    }
  });

  // Single-Shot Form Voice Filling (Maps continuous spoken details directly to form fields)
  app.post('/api/ai/voice-fill-form', async (req, res) => {
    try {
      const result = await fillFormFieldsByVoice({
        utteranceText: req.body.utteranceText,
        fallbackTranscript: req.body.fallbackTranscript,
        audioBase64: req.body.audioBase64,
        audioMimeType: req.body.audioMimeType,
        preferredLanguage: req.body.preferredLanguage || 'English',
        formTitle: req.body.formTitle || 'Government Application Form',
        targetFieldId: req.body.targetFieldId,
        fields: Array.isArray(req.body.fields) ? req.body.fields : [],
      });
      res.json(result);
    } catch (err) {
      const status = getHttpStatusFromError(err);
      const msg =
        err instanceof Error ? err.message : 'Unable to fill form by voice.';
      res.status(status).json({ error: msg, retryable: status === 503 || status === 429 });
    }
  });

  // Streaming SSE endpoint for Single-Shot Form Voice Filling
  app.post('/api/ai/voice-fill-form/stream', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    try {
      await streamVoiceFillForm(
        {
          utteranceText: req.body.utteranceText,
          fallbackTranscript: req.body.fallbackTranscript,
          audioBase64: req.body.audioBase64,
          audioMimeType: req.body.audioMimeType,
          preferredLanguage: req.body.preferredLanguage || 'English',
          formTitle: req.body.formTitle || 'Government Application Form',
          targetFieldId: req.body.targetFieldId,
          fields: Array.isArray(req.body.fields) ? req.body.fields : [],
        },
        writeEvent,
      );
      res.end();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to stream voice form fill.';
      writeEvent({ stage: 'error', error: msg });
      res.end();
    }
  });

  // AI Speech Response (TTS)
  app.post('/api/ai/tts', async (req, res) => {
    try {
      const { text, language } = req.body;
      if (!text) {
        res.status(400).json({ error: 'Text is required for speech read-back.' });
        return;
      }
      const audioBase64 = await generateVoiceReadBackAudio(text, language || 'English');
      res.json({ audioBase64, mimeType: 'audio/wav' });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to generate voice read-back audio.';
      const status = msg.includes('429') ? 429 : 500;
      res.status(status).json({
        error: msg,
        fallbackToBrowserTts: true,
      });
    }
  });

  // AI Module 5: Receipt PDF / Image Extraction
  app.post('/api/ai/extract-receipt', async (req, res) => {
    try {
      const { receiptText, fileBase64, mimeType } = req.body;
      const extracted = await extractReceiptWithGemini({
        receiptText,
        fileBase64,
        mimeType,
      });

      res.json({
        extracted: {
          applicationNumber: extracted.applicationNumber || '',
          title: extracted.title || 'Government Application',
          portalName: extracted.portalName || 'Official Portal',
          officialStatusUrl:
            extracted.officialStatusUrl || 'https://services.india.gov.in',
          category: extracted.category || 'Citizen services',
          submissionDate:
            extracted.submissionDate || new Date().toISOString().slice(0, 10),
          deadlineOrAdmitDate: extracted.deadlineOrAdmitDate || 'Awaiting update',
          status: 'Submitted',
          sourceType: 'Receipt extracted',
          stages: extracted.stages || [
            {
              label: 'Application submitted',
              status: 'Completed',
              date: new Date().toISOString().slice(0, 10),
            },
            {
              label: 'Document verification',
              status: 'In progress',
              date: 'Awaiting official update',
            },
            {
              label: 'Final approval',
              status: 'Awaiting official update',
              date: 'Awaiting official update',
            },
          ],
          notes:
            extracted.notes ||
            'Extracted from uploaded acknowledgment receipt.',
          isDemo: false,
        },
      });
    } catch (err) {
      res.status(getHttpStatusFromError(err)).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to extract acknowledgment receipt details.',
      });
    }
  });

  // AI Module 6: Grievance & RTI Drafting
  app.post('/api/ai/draft-grievance', async (req, res) => {
    try {
      const {
        applicationNumber,
        schemeName,
        portalName,
        submissionDate,
        issueType,
        regionalLanguage,
        applicantName,
        districtAndState,
        additionalContext,
      } = req.body;

      const drafted = await draftGrievanceWithGemini({
        applicationNumber,
        schemeName,
        portalName,
        submissionDate,
        issueType,
        regionalLanguage: regionalLanguage || 'English',
        applicantName: applicantName || 'Applicant',
        districtAndState: districtAndState || 'India',
        additionalContext,
      });

      res.json({ drafted });
    } catch (err) {
      res.status(getHttpStatusFromError(err)).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to draft grievance letter.',
      });
    }
  });

  // Real-Time Official Portal Reachability Verification
  app.post('/api/tracker/check-portal', async (req, res) => {
    const rawUrl = String(req.body?.officialStatusUrl || '').trim();
    if (!rawUrl) {
      res.status(400).json({ error: 'Official portal URL is required.' });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
    } catch {
      res.status(400).json({ error: 'Invalid official portal URL.' });
      return;
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      res.status(400).json({ error: 'Only HTTP/HTTPS portal URLs are allowed.' });
      return;
    }

    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.endsWith('.local')
    ) {
      res.status(400).json({ error: 'Private or local network URLs cannot be queried.' });
      return;
    }

    const startedAt = Date.now();
    try {
      let response = await fetch(parsed.toString(), {
        method: 'HEAD',
        redirect: 'follow',
        signal: AbortSignal.timeout(6000),
      });
      if (response.status === 405 || response.status === 403) {
        response = await fetch(parsed.toString(), {
          method: 'GET',
          redirect: 'follow',
          signal: AbortSignal.timeout(6000),
        });
      }
      const latencyMs = Date.now() - startedAt;
      res.json({
        reachable: response.status < 500,
        statusCode: response.status,
        latencyMs,
        checkedAt: new Date().toISOString(),
        officialUrl: parsed.toString(),
        note:
          response.status < 400
            ? `Official portal is online (HTTP ${response.status}, ${latencyMs}ms). Your application ID has been copied so you can verify status directly on the official portal.`
            : `Official portal responded with HTTP ${response.status} (${latencyMs}ms). Open the official portal link to verify directly.`,
      });
    } catch (err) {
      const latencyMs = Date.now() - startedAt;
      res.json({
        reachable: false,
        statusCode: null,
        latencyMs,
        checkedAt: new Date().toISOString(),
        officialUrl: parsed.toString(),
        note: `Could not reach ${parsed.hostname} directly from server (${err instanceof Error ? err.message : 'timeout'}). You can still open the official portal link directly in Chrome.`,
      });
    }
  });

  // Vite dev middleware or static production build
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  const liveTranscribeWss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const reqUrl = new URL(request.url || '/', 'http://localhost');
      if (reqUrl.pathname === '/ws/live-transcribe') {
        liveTranscribeWss.handleUpgrade(request, socket, head, (ws) => {
          liveTranscribeWss.emit('connection', ws, request);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  liveTranscribeWss.on('connection', async (clientWs: WebSocket, req) => {
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    const langParam = reqUrl.searchParams.get('lang') || 'English';
    const resolvedLanguage: SupportedLanguage = isSupportedLanguage(langParam)
      ? langParam
      : 'English';

    let session: Awaited<ReturnType<typeof createLiveTranscribeSession>> | null = null;
    let clientClosed = false;

    const sendSafe = (obj: Record<string, unknown>) => {
      if (!clientClosed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(obj));
      }
    };

    try {
      session = await createLiveTranscribeSession({
        language: resolvedLanguage,
        onInterimTranscript: (text) => sendSafe({ type: 'interim', text }),
        onFinalTranscript: (text) => sendSafe({ type: 'final', text }),
        onError: (message) => sendSafe({ type: 'error', message }),
        onClose: () => sendSafe({ type: 'closed' }),
      });
      if (clientClosed) {
        session.close();
        return;
      }
      sendSafe({ type: 'ready', language: resolvedLanguage });
    } catch (err) {
      sendSafe({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to open live transcription stream.',
      });
      clientWs.close();
      return;
    }

    clientWs.on('message', (raw) => {
      if (!session) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          audio?: string;
          mimeType?: string;
          type?: string;
        };
        if (msg.type === 'stop') {
          return;
        }
        if (msg.audio) {
          session.sendRealtimeInput({
            audio: {
              data: msg.audio,
              mimeType: msg.mimeType || 'audio/pcm;rate=16000',
            },
          });
        }
      } catch {
        // Ignore malformed PCM frames
      }
    });

    clientWs.on('close', () => {
      clientClosed = true;
      try {
        session?.close();
      } catch {
        // Ignore close errors
      }
      session = null;
    });
  });

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`VoxFormly server running on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start VoxFormly server:', err);
  process.exit(1);
});
