import crypto from 'node:crypto';
import type { GoogleGenAI } from '@google/genai';
import { Type } from '@google/genai';
import type { AiImageMetadata } from '../../src/types/domain.js';
import {
  getGeminiClient,
  getGeminiModel,
  safeParseAgentJson,
  withExponentialBackoff,
} from '../geminiClient.js';
import { detectImageMimeFromMagicBytes } from '../security.js';

// In-memory SHA-256 deduplication cache & in-flight map to prevent duplicate Gemini API calls
const imageAnalysisCache = new Map<string, { metadata: AiImageMetadata; cachedAt: number }>();
const inFlightAnalyses = new Map<
  string,
  Promise<{ metadata: AiImageMetadata; imageHash: string; cacheHit: boolean }>
>();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;

export function computeImageSha256(base64Data: string): string {
  return crypto.createHash('sha256').update(base64Data).digest('hex');
}

export async function runImageDetectiveAgent(params: {
  imageBase64: string;
  declaredMimeType: string;
  aiClient?: Pick<GoogleGenAI, 'models'>;
}): Promise<{ metadata: AiImageMetadata; imageHash: string; cacheHit: boolean }> {
  const cleanBase64 = params.imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  const buf = Buffer.from(cleanBase64, 'base64');

  if (buf.length === 0 || buf.length > 5 * 1024 * 1024) {
    throw new Error('Image size must be between 1 byte and 5 MB.');
  }

  const detectedMime = detectImageMimeFromMagicBytes(buf);
  if (!detectedMime) {
    throw new Error(
      'Invalid image binary content. Only genuine JPEG, PNG, or WebP images are accepted.'
    );
  }

  const imageHash = computeImageSha256(cleanBase64);
  const existing = imageAnalysisCache.get(imageHash);
  if (existing && Date.now() - existing.cachedAt < CACHE_TTL_MS) {
    return { metadata: existing.metadata, imageHash, cacheHit: true };
  }

  const pending = inFlightAnalyses.get(imageHash);
  if (pending) {
    const shared = await pending;
    return { ...shared, cacheHit: true };
  }

  const job = (async () => {
    const ai = params.aiClient ?? getGeminiClient();
    const model = getGeminiModel();

    const response = await withExponentialBackoff(() =>
      ai.models.generateContent({
        model,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: detectedMime,
                data: cleanBase64,
              },
            },
            {
              text:
                'Analyze this lost or found campus item photograph. Identify strictly what is visually observable. ' +
                'Distinguish observed facts from uncertain predictions. Do NOT invent serial numbers, brands, or hidden details that are not visible. ' +
                'If sensitive personal information (student ID numbers, credit card numbers, license plates, or clear faces) appears in the image, set privacyRedactionWarning=true and note it without transcribing the sensitive numbers.',
            },
          ],
        },
        config: {
          systemInstruction:
            'You are the Image Detective Agent for a university Lost & Found platform. ' +
            'Return strictly structured JSON matching the schema. Never fabricate details that cannot be seen. ' +
            'Never transcribe private numbers, emails, or personal identifiers visible on cards or screens.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              category: {
                type: Type.STRING,
                description:
                  'One of: Electronics, Bags, Keys & IDs, Books & Notes, Clothing, Accessories, Sports & Gear, Other',
              },
              objectType: {
                type: Type.STRING,
                description: 'Specific object type, e.g., Backpack, Laptop, Wireless Earbuds Case',
              },
              primaryColor: { type: Type.STRING },
              secondaryColor: { type: Type.STRING },
              shape: { type: Type.STRING },
              brandOrModel: {
                type: Type.STRING,
                description: 'Visible brand/model if clearly legible, otherwise "Unknown"',
              },
              brandConfidence: {
                type: Type.STRING,
                description: 'One of: observed, uncertain, unknown',
              },
              distinguishingMarks: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Visible stickers, zipper tags, scratches, wear marks, or patches',
              },
              visibleAccessories: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Attached lanyards, keyrings, cables, cases, or straps',
              },
              imageQuality: {
                type: Type.STRING,
                description: 'One of: clear, blurry, low_light, occluded',
              },
              observedSummary: {
                type: Type.STRING,
                description:
                  'Concise factual summary of visible characteristics only (max 300 chars)',
              },
              uncertainPredictions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Any tentative guesses clearly separated from observed facts',
              },
              privacyRedactionWarning: {
                type: Type.BOOLEAN,
                description:
                  'True if faces, IDs, payment cards, or readable personal info appear in frame',
              },
              privacyNotes: {
                type: Type.STRING,
                description:
                  'Brief warning if privacyRedactionWarning is true, without repeating PII',
              },
            },
            required: [
              'category',
              'objectType',
              'primaryColor',
              'brandConfidence',
              'distinguishingMarks',
              'visibleAccessories',
              'imageQuality',
              'observedSummary',
              'privacyRedactionWarning',
            ],
          },
        },
      })
    );

    const rawText = response.text;
    if (!rawText) {
      throw new Error('Image Detective Agent returned an empty response.');
    }

    const parsed = safeParseAgentJson<AiImageMetadata>(rawText, 'Image Detective Agent');
    const normalized: AiImageMetadata = {
      category: String(parsed.category || 'Other').slice(0, 60),
      objectType: String(parsed.objectType || 'Item').slice(0, 80),
      primaryColor: String(parsed.primaryColor || 'Unspecified').slice(0, 40),
      secondaryColor: parsed.secondaryColor ? String(parsed.secondaryColor).slice(0, 40) : '',
      shape: parsed.shape ? String(parsed.shape).slice(0, 80) : '',
      brandOrModel: parsed.brandOrModel ? String(parsed.brandOrModel).slice(0, 80) : 'Unknown',
      brandConfidence:
        parsed.brandConfidence === 'observed' || parsed.brandConfidence === 'uncertain'
          ? parsed.brandConfidence
          : 'unknown',
      distinguishingMarks: Array.isArray(parsed.distinguishingMarks)
        ? parsed.distinguishingMarks.slice(0, 10).map((s) => String(s).slice(0, 120))
        : [],
      visibleAccessories: Array.isArray(parsed.visibleAccessories)
        ? parsed.visibleAccessories.slice(0, 10).map((s) => String(s).slice(0, 120))
        : [],
      imageQuality:
        parsed.imageQuality === 'blurry' ||
        parsed.imageQuality === 'low_light' ||
        parsed.imageQuality === 'occluded'
          ? parsed.imageQuality
          : 'clear',
      observedSummary: String(parsed.observedSummary || '').slice(0, 400),
      uncertainPredictions: Array.isArray(parsed.uncertainPredictions)
        ? parsed.uncertainPredictions.slice(0, 5).map((s) => String(s).slice(0, 120))
        : [],
      privacyRedactionWarning: Boolean(parsed.privacyRedactionWarning),
      privacyNotes: parsed.privacyNotes ? String(parsed.privacyNotes).slice(0, 200) : '',
    };

    if (imageAnalysisCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = imageAnalysisCache.keys().next().value;
      if (oldestKey) imageAnalysisCache.delete(oldestKey);
    }
    imageAnalysisCache.set(imageHash, { metadata: normalized, cachedAt: Date.now() });
    return { metadata: normalized, imageHash, cacheHit: false };
  })();

  inFlightAnalyses.set(imageHash, job);
  try {
    return await job;
  } finally {
    inFlightAnalyses.delete(imageHash);
  }
}
