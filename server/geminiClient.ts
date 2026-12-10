import { GoogleGenAI } from '@google/genai';

export const GEMINI_ACTIVE_MODEL = 'gemini-4-hydrogen' as const;

export const SUPPORTED_GEMINI_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-4-neon',
] as const;

let cachedClient: GoogleGenAI | null = null;

export function getGeminiModel(): string {
  const configured = process.env.GEMINI_MODEL?.trim();
  if (configured && (SUPPORTED_GEMINI_MODELS as readonly string[]).includes(configured)) {
    return configured;
  }
  return GEMINI_ACTIVE_MODEL;
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY_MISSING: Server Gemini API key is not configured.');
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

export async function withExponentialBackoff<T>(
  operation: () => Promise<T>,
  maxAttempts = 2
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const msg = error instanceof Error ? error.message : String(error);
      const isTransient = msg.includes('429') || msg.includes('503') || msg.includes('UNAVAILABLE');
      if (!isTransient || attempt === maxAttempts) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
    }
  }
  throw lastError;
}

export function safeParseAgentJson<T>(rawText: string, agentName: string): T {
  const trimmed = rawText.trim();
  const unwrapped = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(unwrapped) as T;
  } catch (err) {
    throw new Error(`${agentName} returned malformed JSON response.`, { cause: err });
  }
}

export function mapGeminiErrorStatus(err: unknown): number {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('GEMINI_API_KEY_MISSING')) return 503;
  if (msg.includes('Invalid image') || msg.includes('Image size')) return 400;
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) return 429;
  if (msg.includes('503') || msg.includes('UNAVAILABLE')) return 503;
  return 502;
}

export function sanitizePublicApiError(err: unknown, fallbackMessage: string): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('GEMINI_API_KEY_MISSING')) {
    return 'AI service is temporarily unavailable because the server Gemini API key is not configured.';
  }
  if (
    msg.includes('Invalid image') ||
    msg.includes('Image size') ||
    msg.includes('Unsupported mimeType')
  ) {
    return msg;
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return 'AI service rate limit reached. Please wait briefly before retrying.';
  }
  if (msg.includes('503') || msg.includes('UNAVAILABLE')) {
    return 'AI service is temporarily unavailable. Deterministic matching remains active.';
  }
  return fallbackMessage;
}
