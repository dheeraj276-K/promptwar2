import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import helmet from 'helmet';
import type { NextFunction, Request, Response } from 'express';
import { ITEM_CATEGORIES } from '../src/types/domain.js';

export interface AuthenticatedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

function getFirebaseProjectId(): string {
  const envId =
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (envId) return envId.trim();

  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidatePaths = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(currentDir, '..', 'firebase-applet-config.json'),
    path.resolve(currentDir, '..', '..', 'firebase-applet-config.json'),
  ];

  for (const configPath of candidatePaths) {
    try {
      if (!fs.existsSync(configPath)) continue;
      const raw = fs.readFileSync(configPath, 'utf8');
      const parsed = JSON.parse(raw) as { projectId?: string };
      if (parsed.projectId) return parsed.projectId;
    } catch {
      // try next path
    }
  }
  return '';
}

let cachedCerts: Record<string, string> = {};
let certsExpiryMs = 0;

export function resetTokenCertCache(): void {
  cachedCerts = {};
  certsExpiryMs = 0;
}

async function fetchGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpiryMs && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error(`Failed to fetch Firebase public keys (${resp.status})`);
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpiryMs = now + maxAgeSec * 1000;
  return cachedCerts;
}

function decodeBase64Url(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

export async function verifyFirebaseIdToken(token: string): Promise<AuthenticatedUser> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed bearer token');
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(decodeBase64Url(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Invalid token algorithm or key ID');
  }

  const projectId = getFirebaseProjectId();
  if (!projectId) {
    throw new Error('Firebase project configuration missing');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Token expired');
  }
  if (!payload.iat || payload.iat > nowSec + 300) {
    throw new Error('Invalid token issued-at timestamp');
  }
  if (payload.aud !== projectId) {
    throw new Error('Token audience mismatch');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Token issuer mismatch');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Token missing subject');
  }

  const certs = await fetchGoogleSecureTokenCerts();
  const cert = certs[header.kid];
  if (!cert) {
    throw new Error('Unknown token signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureBuf = decodeBase64Url(signatureB64);
  const isValidSig = verifier.verify(cert, signatureBuf);
  if (!isValidSig) {
    throw new Error('Invalid token signature');
  }

  return {
    uid: payload.sub,
    email: payload.email ?? '',
    emailVerified: Boolean(payload.email_verified),
  };
}

export async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res
      .status(401)
      .json({ error: 'Authentication required. Sign in with Google to use this endpoint.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!token || token.length > 8192) {
    res.status(401).json({ error: 'Invalid authentication token format.' });
    return;
  }
  try {
    const user = await verifyFirebaseIdToken(token);
    if (!user.emailVerified) {
      res.status(403).json({ error: 'Verified email required.' });
      return;
    }
    req.user = user;
    next();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Invalid authentication token.',
    });
  }
}

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix?: string;
  keyExtractor?: (req: AuthenticatedRequest) => string;
}

async function incrementUpstashBucket(
  url: string,
  token: string,
  bucketKey: string,
  windowMs: number
): Promise<{ count: number; ttlMs: number } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1200);
  try {
    const endpoint = `${url.replace(/\/$/, '')}/pipeline`;
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', bucketKey],
        ['PEXPIRE', bucketKey, String(windowMs), 'NX'],
        ['PTTL', bucketKey],
      ]),
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    const payload = (await resp.json()) as Array<{ result?: unknown }>;
    const count = Number(payload?.[0]?.result);
    const rawTtl = Number(payload?.[2]?.result);
    if (!Number.isFinite(count) || count < 1) return null;
    const ttlMs = Number.isFinite(rawTtl) && rawTtl > 0 ? rawTtl : windowMs;
    return { count, ttlMs };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function createRateLimiter(options: RateLimiterOptions) {
  const buckets = new Map<string, number[]>();
  const MAX_TRACKED_KEYS = 2000;
  const prefix = options.keyPrefix || 'rl';

  const applyInMemoryRateLimit = (key: string, res: Response, next: NextFunction): void => {
    const now = Date.now();

    if (buckets.size > MAX_TRACKED_KEYS) {
      for (const [k, timestamps] of buckets.entries()) {
        if (timestamps.every((ts) => now - ts >= options.windowMs)) {
          buckets.delete(k);
        }
      }
    }

    const history = (buckets.get(key) ?? []).filter((ts) => now - ts < options.windowMs);
    const resetSec = Math.ceil((now + options.windowMs) / 1000);

    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Reset', String(resetSec));

    if (history.length >= options.maxRequests) {
      const oldest = history[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
      res.setHeader('X-RateLimit-Remaining', '0');
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'Rate limit exceeded for this endpoint. Please wait briefly before retrying.',
      });
      return;
    }

    history.push(now);
    buckets.set(key, history);
    res.setHeader(
      'X-RateLimit-Remaining',
      String(Math.max(0, options.maxRequests - history.length))
    );
    next();
  };

  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const baseKey = options.keyExtractor
      ? options.keyExtractor(req)
      : req.ip || req.socket?.remoteAddress || 'unknown';
    const memoryKey = `${prefix}:${baseKey}`;

    const upstashUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
    const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

    if (!upstashUrl || !upstashToken) {
      applyInMemoryRateLimit(memoryKey, res, next);
      return;
    }

    const now = Date.now();
    const windowSlot = Math.floor(now / options.windowMs);
    const bucketKey = `${memoryKey}:${windowSlot}`;

    void incrementUpstashBucket(upstashUrl, upstashToken, bucketKey, options.windowMs).then(
      (distributed) => {
        if (!distributed) {
          applyInMemoryRateLimit(memoryKey, res, next);
          return;
        }
        const resetSec = Math.ceil((now + distributed.ttlMs) / 1000);
        res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
        res.setHeader('X-RateLimit-Reset', String(resetSec));

        if (distributed.count > options.maxRequests) {
          const retryAfterSec = Math.max(1, Math.ceil(distributed.ttlMs / 1000));
          res.setHeader('X-RateLimit-Remaining', '0');
          res.setHeader('Retry-After', String(retryAfterSec));
          res.status(429).json({
            error: 'Rate limit exceeded for this endpoint. Please wait briefly before retrying.',
          });
          return;
        }

        res.setHeader(
          'X-RateLimit-Remaining',
          String(Math.max(0, options.maxRequests - distributed.count))
        );
        next();
      }
    );
  };
}

export function getAllowedOrigins(): string[] {
  const origins = new Set<string>(['http://localhost:3000', 'http://127.0.0.1:3000']);
  const candidates = [
    process.env.APP_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : undefined,
    ...(process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',') : []),
  ];
  for (const item of candidates) {
    if (!item) continue;
    const trimmed = item.trim().replace(/\/$/, '');
    if (trimmed && trimmed !== 'MY_APP_URL' && /^https?:\/\//i.test(trimmed)) {
      origins.add(trimmed);
    }
  }
  return Array.from(origins);
}

export function isSameOriginRequest(origin: string, hostHeader?: string): boolean {
  if (!hostHeader) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    return parsed.host.toLowerCase() === hostHeader.trim().toLowerCase();
  } catch {
    return false;
  }
}

export function createStrictCorsMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const allowed = getAllowedOrigins();
    const requestHost = typeof req.headers.host === 'string' ? req.headers.host : undefined;
    const middleware = cors({
      origin: (origin, callback) => {
        if (!origin) {
          // Same-origin non-CORS or server-to-server requests
          callback(null, true);
          return;
        }
        const normalized = origin.replace(/\/$/, '');
        if (allowed.includes(normalized) || isSameOriginRequest(normalized, requestHost)) {
          callback(null, true);
          return;
        }
        callback(new Error('CORS_ORIGIN_DISALLOWED'));
      },
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      credentials: false,
      maxAge: 600,
    });

    middleware(req, res, (err) => {
      if (err) {
        res.status(403).json({ error: 'Origin not allowed by strict CORS policy.' });
        return;
      }
      next();
    });
  };
}

export function createHelmetMiddleware() {
  return helmet({
    // Allow embedding in AI Studio / Vercel preview iframes while keeping strict MIME & referrer protections
    xFrameOptions: false,
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });
}

const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function hasPrototypePollutionKey(value: unknown, depth = 0): boolean {
  if (depth > 8 || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => hasPrototypePollutionKey(item, depth + 1));
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (BLOCKED_KEYS.has(key)) return true;
    if (hasPrototypePollutionKey(obj[key], depth + 1)) return true;
  }
  return false;
}

export function rejectPrototypePollution(req: Request, res: Response, next: NextFunction): void {
  if (req.body && hasPrototypePollutionKey(req.body)) {
    res.status(400).json({ error: 'Invalid property key in request payload.' });
    return;
  }
  next();
}

export function validateSemanticMatchBody(body: unknown): {
  valid: boolean;
  error?: string;
} {
  if (!body || typeof body !== 'object') {
    return { valid: false, error: 'Request body must be a JSON object.' };
  }
  const { lostReport, foundReport, weights } = body as Record<string, unknown>;
  if (
    !lostReport ||
    typeof lostReport !== 'object' ||
    !foundReport ||
    typeof foundReport !== 'object'
  ) {
    return { valid: false, error: 'Both lostReport and foundReport objects are required.' };
  }
  for (const [label, rep] of [
    ['lostReport', lostReport],
    ['foundReport', foundReport],
  ] as const) {
    const r = rep as Record<string, unknown>;
    if (typeof r.id !== 'string' || !r.id.trim() || r.id.length > 128) {
      return { valid: false, error: `${label}.id must be a valid string (1-128 chars).` };
    }
    if (typeof r.itemName !== 'string' || r.itemName.trim().length < 2 || r.itemName.length > 120) {
      return { valid: false, error: `${label}.itemName must be 2-120 characters.` };
    }
    if (
      typeof r.description !== 'string' ||
      r.description.trim().length < 5 ||
      r.description.length > 1500
    ) {
      return { valid: false, error: `${label}.description must be 5-1500 characters.` };
    }
    if (
      typeof r.category !== 'string' ||
      !(ITEM_CATEGORIES as readonly string[]).includes(r.category)
    ) {
      return { valid: false, error: `${label}.category is invalid.` };
    }
  }
  if (weights !== undefined) {
    if (!weights || typeof weights !== 'object' || Array.isArray(weights)) {
      return { valid: false, error: 'weights must be a plain object when provided.' };
    }
    const weightKeys = ['image', 'description', 'category', 'distinguishing', 'location', 'time'];
    const wObj = weights as Record<string, unknown>;
    for (const k of weightKeys) {
      if (wObj[k] !== undefined) {
        if (
          typeof wObj[k] !== 'number' ||
          !Number.isFinite(wObj[k]) ||
          wObj[k] < 0 ||
          wObj[k] > 1
        ) {
          return { valid: false, error: `weights.${k} must be a number between 0 and 1.` };
        }
      }
    }
  }
  return { valid: true };
}

export function validateVerifyOwnershipBody(body: unknown): {
  valid: boolean;
  error?: string;
} {
  if (!body || typeof body !== 'object') {
    return { valid: false, error: 'Request body must be a JSON object.' };
  }
  const { questions, answers, hiddenCharacteristics } = body as Record<string, unknown>;
  if (!Array.isArray(questions) || questions.length === 0 || questions.length > 8) {
    return { valid: false, error: 'questions must be an array of 1-8 strings.' };
  }
  if (!Array.isArray(answers) || answers.length === 0 || answers.length > 8) {
    return { valid: false, error: 'answers must be an array of 1-8 strings.' };
  }
  if (questions.length !== answers.length) {
    return { valid: false, error: 'answers must match the number of questions provided.' };
  }
  if (
    questions.some((q) => typeof q !== 'string' || q.trim().length === 0 || q.length > 400) ||
    answers.some((a) => typeof a !== 'string' || a.trim().length === 0 || a.length > 600)
  ) {
    return { valid: false, error: 'Each question and answer must be a non-empty bounded string.' };
  }
  if (
    typeof hiddenCharacteristics !== 'string' ||
    hiddenCharacteristics.trim().length === 0 ||
    hiddenCharacteristics.length > 800
  ) {
    return {
      valid: false,
      error: 'hiddenCharacteristics must be a non-empty string (max 800 chars).',
    };
  }
  return { valid: true };
}

export function detectImageMimeFromMagicBytes(
  buf: Buffer
): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}
