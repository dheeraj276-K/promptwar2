import express, { type NextFunction, type Request, type Response } from 'express';
import type { GoogleGenAI } from '@google/genai';
import { runImageDetectiveAgent } from './agents/imageDetective.js';
import { runSemanticMatchingAgent } from './agents/semanticMatcher.js';
import { runOwnershipVerificationAgent } from './agents/ownershipVerifier.js';
import { mapGeminiErrorStatus, sanitizePublicApiError } from './geminiClient.js';
import {
  AuthenticatedRequest,
  createHelmetMiddleware,
  createRateLimiter,
  createStrictCorsMiddleware,
  rejectPrototypePollution,
  requireFirebaseAuth,
  validateSemanticMatchBody,
  validateVerifyOwnershipBody,
} from './security.js';
import {
  evaluateDeterministicMatch,
  normalizeMatchingWeights,
  type MatchingWeights,
} from '../src/utils/matchingEngine.js';
import { evaluateVerificationAnswers } from '../src/utils/verificationEngine.js';
import type { ItemReport } from '../src/types/domain.js';

export interface ApiRouterOptions {
  globalMaxRequests?: number;
  aiMaxRequests?: number;
  aiClient?: Pick<GoogleGenAI, 'models'>;
}

export function createApiRouter(options: ApiRouterOptions = {}): express.Router {
  const router = express.Router();

  const globalRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: options.globalMaxRequests ?? 120,
    keyPrefix: 'rl:global',
  });
  const aiRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: options.aiMaxRequests ?? 25,
    keyPrefix: 'rl:ai',
    keyExtractor: (req) =>
      req.user?.uid
        ? `uid:${req.user.uid}`
        : `ip:${req.ip || req.socket?.remoteAddress || 'unknown'}`,
  });

  // Strict CORS and global IP rate limiting on ALL /api routes
  router.use(createStrictCorsMiddleware());
  router.use(globalRateLimiter);

  router.get('/health', (_req, res) => {
    const hasGeminiKey = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );
    const hasMapsKey = Boolean(
      process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_SERVER_API_KEY
    );
    res.json({
      status: 'ok',
      storageBackend: 'firebase-storage',
      geminiConfigured: hasGeminiKey,
      mapsConfigured: hasMapsKey,
      timestamp: new Date().toISOString(),
    });
  });

  // Agent 1: Image Detective Agent (tight 6mb JSON limit for base64 photo)
  router.post(
    '/agents/image-detective',
    requireFirebaseAuth,
    aiRateLimiter,
    express.json({ limit: '6mb' }),
    rejectPrototypePollution,
    async (req: AuthenticatedRequest, res) => {
      try {
        const { imageBase64, mimeType } = req.body as {
          imageBase64?: unknown;
          mimeType?: unknown;
        };
        if (!imageBase64 || typeof imageBase64 !== 'string') {
          res.status(400).json({ error: 'imageBase64 is required for image analysis.' });
          return;
        }
        if (
          mimeType !== undefined &&
          (typeof mimeType !== 'string' ||
            !['image/jpeg', 'image/png', 'image/webp'].includes(mimeType))
        ) {
          res.status(400).json({ error: 'Unsupported mimeType. Use JPEG, PNG, or WebP.' });
          return;
        }
        const safeMime = typeof mimeType === 'string' ? mimeType : 'image/jpeg';
        const result = await runImageDetectiveAgent({
          imageBase64,
          declaredMimeType: safeMime,
          aiClient: options.aiClient,
        });
        res.json(result);
      } catch (err) {
        res
          .status(mapGeminiErrorStatus(err))
          .json({ error: sanitizePublicApiError(err, 'Image Detective analysis failed.') });
      }
    }
  );

  // Agent 2: Semantic Matching Agent (100kb JSON limit, deterministic pre-filter + Gemini memoization)
  router.post(
    '/agents/semantic-match',
    requireFirebaseAuth,
    aiRateLimiter,
    express.json({ limit: '100kb' }),
    rejectPrototypePollution,
    async (req: AuthenticatedRequest, res) => {
      try {
        const validation = validateSemanticMatchBody(req.body);
        if (!validation.valid) {
          res.status(400).json({ error: validation.error });
          return;
        }
        const { lostReport, foundReport, weights } = req.body as {
          lostReport: ItemReport;
          foundReport: ItemReport;
          weights?: Partial<MatchingWeights>;
        };

        const normalizedWeights = normalizeMatchingWeights(weights);
        const deterministic = evaluateDeterministicMatch(
          lostReport,
          foundReport,
          normalizedWeights
        );

        // Skip expensive Gemini call for clearly incompatible pairs
        if (deterministic.score < 25) {
          res.json({
            score: deterministic.score,
            confidence: deterministic.confidence,
            breakdown: deterministic.breakdown,
            distanceMeters: deterministic.distanceMeters,
            matchingCharacteristics: deterministic.matchingCharacteristics,
            differences: deterministic.differences,
            aiExplanation:
              'Low deterministic compatibility across category, color, and campus distance; semantic AI scan skipped.',
            skippedAi: true,
          });
          return;
        }

        const aiComparison = await runSemanticMatchingAgent({
          lost: lostReport,
          found: foundReport,
          aiClient: options.aiClient,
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
            new Set([
              ...deterministic.matchingCharacteristics,
              ...aiComparison.matchingCharacteristics,
            ])
          ).slice(0, 10),
          differences: Array.from(
            new Set([...deterministic.differences, ...aiComparison.differences])
          ).slice(0, 10),
          aiExplanation: aiComparison.aiExplanation,
        });
      } catch (err) {
        res
          .status(mapGeminiErrorStatus(err))
          .json({ error: sanitizePublicApiError(err, 'Semantic matching failed.') });
      }
    }
  );

  // Agent 4: Ownership Verification Evaluation (100kb JSON limit, never auto-approves handover)
  router.post(
    '/agents/verify-ownership',
    requireFirebaseAuth,
    aiRateLimiter,
    express.json({ limit: '100kb' }),
    rejectPrototypePollution,
    async (req: AuthenticatedRequest, res) => {
      try {
        const validation = validateVerifyOwnershipBody(req.body);
        if (!validation.valid) {
          res.status(400).json({ error: validation.error });
          return;
        }
        const { questions, answers, hiddenCharacteristics, brandOrModel, primaryColor } =
          req.body as {
            questions: string[];
            answers: string[];
            hiddenCharacteristics: string;
            brandOrModel?: string;
            primaryColor?: string;
          };

        const deterministic = evaluateVerificationAnswers(answers, {
          hiddenCharacteristics,
          brandOrModel: typeof brandOrModel === 'string' ? brandOrModel.slice(0, 80) : undefined,
          primaryColor: typeof primaryColor === 'string' ? primaryColor.slice(0, 40) : undefined,
        });

        let aiAssessment = '';
        let combinedScore = deterministic.deterministicScore;
        let flagSuspicious = deterministic.flagSuspicious;

        try {
          const aiEval = await runOwnershipVerificationAgent({
            questions,
            answers,
            hiddenCharacteristics,
            brandOrModel: typeof brandOrModel === 'string' ? brandOrModel.slice(0, 80) : undefined,
            aiClient: options.aiClient,
          });
          combinedScore = Math.round(
            deterministic.deterministicScore * 0.6 + aiEval.semanticAlignmentScore * 0.4
          );
          flagSuspicious = flagSuspicious || aiEval.flagSuspicious;
          aiAssessment = aiEval.assessmentSummary;
        } catch {
          aiAssessment = 'Deterministic evaluation completed (AI review unavailable).';
        }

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
          error: sanitizePublicApiError(err, 'Verification evaluation failed.'),
        });
      }
    }
  );

  // Authenticated Server-side Geocoding proxy
  router.get('/geocode', requireFirebaseAuth, aiRateLimiter, async (req, res) => {
    const rawQuery = typeof req.query.address === 'string' ? req.query.address.trim() : '';
    const query = Array.from(rawQuery)
      .filter((ch) => {
        const code = ch.charCodeAt(0);
        return code >= 32 && code !== 127;
      })
      .join('');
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
        error: sanitizePublicApiError(err, 'Geocoding service temporarily unavailable.'),
      });
    }
  });

  // Consistent JSON error handling for oversized bodies and malformed JSON
  router.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err && typeof err === 'object') {
      const e = err as { type?: string; status?: number; message?: string };
      if (e.type === 'entity.too.large' || e.status === 413) {
        res.status(413).json({ error: 'Request payload exceeds the maximum allowed size limit.' });
        return;
      }
      if (e instanceof SyntaxError || e.status === 400) {
        res.status(400).json({ error: 'Malformed JSON request body.' });
        return;
      }
    }
    next(err);
  });

  return router;
}

export function createApiApp(options: ApiRouterOptions = {}): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(createHelmetMiddleware());
  const apiRouter = createApiRouter(options);
  app.use('/api', apiRouter);
  // Support Vercel serverless path forwarding where the /api prefix may be stripped before hitting api/index.ts
  app.use('/', apiRouter);
  return app;
}
