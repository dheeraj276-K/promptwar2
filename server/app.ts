import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { runImageDetectiveAgent } from './agents/imageDetective';
import { runSemanticMatchingAgent } from './agents/semanticMatcher';
import { runOwnershipVerificationAgent } from './agents/ownershipVerifier';
import {
  AuthenticatedRequest,
  createRateLimiter,
  detectImageMimeFromMagicBytes,
  requireFirebaseAuth,
  sanitizeUploadId,
} from './security';
import { evaluateDeterministicMatch } from '../src/utils/matchingEngine';
import { evaluateVerificationAnswers } from '../src/utils/verificationEngine';
import type { ItemReport } from '../src/types/domain';

const UPLOAD_DIR = path.resolve(process.cwd(), '.uploads');

export function createApiRouter(): express.Router {
  const router = express.Router();

  if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  }

  const aiRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 25 });
  const uploadRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 20 });

  router.get('/health', (_req, res) => {
    const hasGeminiKey = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );
    const hasMapsKey = Boolean(
      process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_SERVER_API_KEY
    );
    res.json({
      status: 'ok',
      geminiConfigured: hasGeminiKey,
      mapsConfigured: hasMapsKey,
      timestamp: new Date().toISOString(),
    });
  });

  // Safe local fallback upload endpoint when Firebase Storage bucket rules are not yet initialized
  router.post(
    '/uploads',
    uploadRateLimiter,
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res) => {
      try {
        const { imageBase64 } = req.body as { imageBase64?: string };
        if (!imageBase64 || typeof imageBase64 !== 'string') {
          res.status(400).json({ error: 'imageBase64 payload is required.' });
          return;
        }
        const clean = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
        const buf = Buffer.from(clean, 'base64');
        if (buf.length === 0 || buf.length > 5 * 1024 * 1024) {
          res.status(400).json({ error: 'Image size must be between 1 byte and 5 MB.' });
          return;
        }
        const mime = detectImageMimeFromMagicBytes(buf);
        if (!mime) {
          res.status(400).json({ error: 'Invalid image binary. Upload JPEG, PNG, or WebP.' });
          return;
        }
        const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
        const fileName = `${crypto.randomUUID()}.${ext}`;
        const resolved = path.resolve(UPLOAD_DIR, fileName);
        if (!resolved.startsWith(UPLOAD_DIR + path.sep)) {
          res.status(400).json({ error: 'Invalid upload path.' });
          return;
        }
        fs.writeFileSync(resolved, buf);
        res.status(201).json({
          url: `/api/uploads/${fileName}`,
          mimeType: mime,
          sizeBytes: buf.length,
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Upload failed.',
        });
      }
    }
  );

  router.get('/uploads/:fileId', (req, res) => {
    const safeId = sanitizeUploadId(req.params.fileId);
    if (!safeId) {
      res.status(400).json({ error: 'Invalid upload identifier.' });
      return;
    }
    const resolved = path.resolve(UPLOAD_DIR, safeId);
    if (!resolved.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    res.sendFile(resolved);
  });

  // Agent 1: Image Detective Agent
  router.post(
    '/agents/image-detective',
    aiRateLimiter,
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const { imageBase64, mimeType } = req.body as {
          imageBase64?: string;
          mimeType?: string;
        };
        if (!imageBase64 || typeof imageBase64 !== 'string') {
          res.status(400).json({ error: 'imageBase64 is required for image analysis.' });
          return;
        }
        const result = await runImageDetectiveAgent({
          imageBase64,
          declaredMimeType: mimeType || 'image/jpeg',
        });
        res.json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Image Detective analysis failed.';
        const status = msg.includes('GEMINI_API_KEY_MISSING') ? 503 : msg.includes('Invalid image') ? 400 : 502;
        res.status(status).json({ error: msg });
      }
    }
  );

  // Agent 2: Semantic Matching Agent (Deterministic + Gemini Refinement)
  router.post(
    '/agents/semantic-match',
    aiRateLimiter,
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const { lostReport, foundReport } = req.body as {
          lostReport?: ItemReport;
          foundReport?: ItemReport;
        };
        if (!lostReport?.id || !foundReport?.id) {
          res.status(400).json({ error: 'Both lostReport and foundReport are required.' });
          return;
        }
        const deterministic = evaluateDeterministicMatch(lostReport, foundReport);
        const aiComparison = await runSemanticMatchingAgent({
          lost: lostReport,
          found: foundReport,
        });
        const blendedScore = Math.round(
          deterministic.score * 0.7 + aiComparison.semanticCompatibilityScore * 0.3
        );
        const confidence = blendedScore >= 72 ? 'high' : blendedScore >= 48 ? 'medium' : 'low';
        res.json({
          score: blendedScore,
          confidence,
          breakdown: deterministic.breakdown,
          distanceMeters: deterministic.distanceMeters,
          matchingCharacteristics: Array.from(
            new Set([...deterministic.matchingCharacteristics, ...aiComparison.matchingCharacteristics])
          ).slice(0, 10),
          differences: Array.from(
            new Set([...deterministic.differences, ...aiComparison.differences])
          ).slice(0, 10),
          aiExplanation: aiComparison.aiExplanation,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Semantic matching failed.';
        const status = msg.includes('GEMINI_API_KEY_MISSING') ? 503 : 502;
        res.status(status).json({ error: msg });
      }
    }
  );

  // Agent 4: Ownership Verification Evaluation (Deterministic + AI Assist, Never Auto-Approves Handover)
  router.post(
    '/agents/verify-ownership',
    aiRateLimiter,
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const { questions, answers, hiddenCharacteristics, brandOrModel, primaryColor } = req.body as {
          questions?: string[];
          answers?: string[];
          hiddenCharacteristics?: string;
          brandOrModel?: string;
          primaryColor?: string;
        };
        if (!Array.isArray(questions) || !Array.isArray(answers) || !hiddenCharacteristics) {
          res.status(400).json({ error: 'questions, answers, and hiddenCharacteristics are required.' });
          return;
        }

        const deterministic = evaluateVerificationAnswers(answers, {
          hiddenCharacteristics,
          brandOrModel,
          primaryColor,
        });

        let aiAssessment = '';
        let combinedScore = deterministic.deterministicScore;
        let flagSuspicious = deterministic.flagSuspicious;

        try {
          const aiEval = await runOwnershipVerificationAgent({
            questions,
            answers,
            hiddenCharacteristics,
            brandOrModel,
          });
          combinedScore = Math.round(
            deterministic.deterministicScore * 0.6 + aiEval.semanticAlignmentScore * 0.4
          );
          flagSuspicious = flagSuspicious || aiEval.flagSuspicious;
          aiAssessment = aiEval.assessmentSummary;
        } catch (aiErr) {
          aiAssessment =
            aiErr instanceof Error
              ? `Deterministic evaluation completed (${aiErr.message})`
              : 'Deterministic evaluation completed.';
        }

        // Strict guardrail: suspicious or borderline scores always route to manual admin review
        const recommendation =
          flagSuspicious || (combinedScore >= 40 && combinedScore < 72)
            ? 'manual_review'
            : combinedScore >= 72
              ? 'pass'
              : 'fail';

        res.json({
          deterministicScore: combinedScore,
          recommendation,
          flagSuspicious,
          aiAssessment,
          reasons: deterministic.reasons,
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Verification evaluation failed.',
        });
      }
    }
  );

  // Server-side Geocoding proxy (avoids browser CORS issues per Google Maps CF1)
  router.get('/geocode', aiRateLimiter, async (req, res) => {
    const query = typeof req.query.address === 'string' ? req.query.address.trim() : '';
    if (!query || query.length > 160) {
      res.status(400).json({ error: 'Provide a valid address query (1-160 chars).' });
      return;
    }
    const apiKey = process.env.GOOGLE_MAPS_SERVER_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
    if (!apiKey) {
      res.status(503).json({ error: 'Google Maps API key is not configured for geocoding.' });
      return;
    }
    try {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}&key=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(url);
      if (!resp.ok) {
        res.status(resp.status).json({ error: `Geocoding request failed (${resp.status})` });
        return;
      }
      const data = (await resp.json()) as {
        status?: string;
        results?: Array<{
          formatted_address?: string;
          geometry?: { location?: { lat: number; lng: number } };
        }>;
      };
      if (data.status !== 'OK' || !data.results?.length) {
        res.status(404).json({ error: 'No matching location found for that campus query.' });
        return;
      }
      const top = data.results[0];
      res.json({
        formattedAddress: top.formatted_address,
        location: top.geometry?.location,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Geocoding proxy error.',
      });
    }
  });

  return router;
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '7mb' }));
  app.use('/api', createApiRouter());
  return app;
}
