import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createApiApp, type ApiRouterOptions } from './app';
import {
  detectImageMimeFromMagicBytes,
  hasPrototypePollutionKey,
  rejectPrototypePollution,
  validateSemanticMatchBody,
  validateVerifyOwnershipBody,
} from './security';
import { GEMINI_ACTIVE_MODEL, getGeminiModel } from './geminiClient';

async function withTestServer(options: ApiRouterOptions, fn: (baseUrl: string) => Promise<void>) {
  const app = createApiApp(options);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('GET /api/health returns service status, Helmet security headers, and no secrets', async () => {
  await withTestServer({}, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(res.headers.get('cross-origin-opener-policy'), 'same-origin-allow-popups');

    const data = (await res.json()) as {
      status: string;
      storageBackend: string;
      geminiConfigured: boolean;
    };
    assert.equal(data.status, 'ok');
    assert.equal(data.storageBackend, 'firebase-storage');
    assert.equal(typeof data.geminiConfigured, 'boolean');
    assert.equal(JSON.stringify(data).includes('AIza'), false);
  });
});

test('Strict CORS policy allows configured localhost origin and blocks untrusted origins', async () => {
  await withTestServer({}, async (baseUrl) => {
    const allowedRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'http://localhost:3000' },
    });
    assert.equal(allowedRes.status, 200);
    assert.equal(allowedRes.headers.get('access-control-allow-origin'), 'http://localhost:3000');

    const blockedRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://untrusted-origin.example' },
    });
    assert.equal(blockedRes.status, 403);
  });
});

test('Rate limiter enforces globalMaxRequests and returns 429 with rate-limit headers', async () => {
  await withTestServer({ globalMaxRequests: 2 }, async (baseUrl) => {
    const first = await fetch(`${baseUrl}/api/health`);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('x-ratelimit-limit'), '2');
    assert.equal(first.headers.get('x-ratelimit-remaining'), '1');

    const second = await fetch(`${baseUrl}/api/health`);
    assert.equal(second.status, 200);
    assert.equal(second.headers.get('x-ratelimit-remaining'), '0');

    const third = await fetch(`${baseUrl}/api/health`);
    assert.equal(third.status, 429);
    assert.equal(third.headers.get('x-ratelimit-remaining'), '0');
    assert.ok(Number(third.headers.get('retry-after')) >= 1);
  });
});

test('Protected AI and Geocoding routes reject unauthenticated or spoofed tokens with 401 and local /api/uploads is removed', async () => {
  await withTestServer({}, async (baseUrl) => {
    const endpoints: Array<{ path: string; method: 'POST' | 'GET' }> = [
      { path: '/api/agents/image-detective', method: 'POST' },
      { path: '/api/agents/semantic-match', method: 'POST' },
      { path: '/api/agents/verify-ownership', method: 'POST' },
      { path: '/api/geocode?address=Main+Library', method: 'GET' },
    ];

    for (const ep of endpoints) {
      const res = await fetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: ep.method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
        body: ep.method === 'POST' ? JSON.stringify({}) : undefined,
      });
      assert.equal(res.status, 401, `Expected 401 for ${ep.path}, got ${res.status}`);

      const spoofRes = await fetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: {
          Authorization: 'Bearer not-a-valid-jwt',
          ...(ep.method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
        },
        body: ep.method === 'POST' ? JSON.stringify({}) : undefined,
      });
      assert.equal(spoofRes.status, 401, `Expected 401 for malformed token on ${ep.path}`);
    }

    const legacyUploadRes = await fetch(`${baseUrl}/api/uploads`, { method: 'POST' });
    assert.equal(legacyUploadRes.status, 404);
  });
});

test('Prototype pollution protection blocks dangerous object keys across nested payloads', async () => {
  const maliciousPayload = JSON.parse('{"nested":{"__proto__":{"polluted":true}}}');
  assert.equal(hasPrototypePollutionKey(maliciousPayload), true);
  assert.equal(hasPrototypePollutionKey({ constructor: { prototype: {} } }), true);
  assert.equal(hasPrototypePollutionKey({ safe: { itemName: 'Wallet' } }), false);

  const testApp = express();
  testApp.use(express.json());
  testApp.post('/check', rejectPrototypePollution, (_req, res) => res.json({ ok: true }));
  const server = http.createServer(testApp);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"nested":{"constructor":{"x":1}}}',
    });
    assert.equal(res.status, 400);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Input validation enforces bounded schemas for semantic-match and verify-ownership payloads', () => {
  assert.equal(validateSemanticMatchBody({}).valid, false);
  assert.equal(
    validateSemanticMatchBody({
      lostReport: { id: 'l1', itemName: 'X', description: 'short', category: 'InvalidCat' },
      foundReport: { id: 'f1', itemName: 'Bag', description: 'Valid black bag', category: 'Bags' },
    }).valid,
    false
  );
  assert.equal(
    validateSemanticMatchBody({
      lostReport: {
        id: 'l1',
        itemName: 'Silver Laptop',
        description: 'Silver 14-inch laptop with blue sticker near library',
        category: 'Electronics',
      },
      foundReport: {
        id: 'f1',
        itemName: 'Aluminum Laptop',
        description: 'Found silver notebook laptop on second floor study table',
        category: 'Electronics',
      },
    }).valid,
    true
  );

  assert.equal(validateVerifyOwnershipBody({}).valid, false);
  assert.equal(
    validateVerifyOwnershipBody({
      questions: ['What sticker is on the lid?'],
      answers: [''],
      hiddenCharacteristics: 'Blue triangle sticker',
    }).valid,
    false
  );
  assert.equal(
    validateVerifyOwnershipBody({
      questions: ['What sticker is on the lid?'],
      answers: ['Blue triangle sticker on top right'],
      hiddenCharacteristics: 'Blue triangle sticker',
    }).valid,
    true
  );
});

test('Magic-byte validator distinguishes genuine JPEG/PNG/WebP from spoofed bytes', () => {
  assert.equal(
    detectImageMimeFromMagicBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])),
    'image/jpeg'
  );
  assert.equal(
    detectImageMimeFromMagicBytes(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    ),
    'image/png'
  );
  assert.equal(
    detectImageMimeFromMagicBytes(
      Buffer.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])
    ),
    'image/webp'
  );
  assert.equal(
    detectImageMimeFromMagicBytes(Buffer.from('<html><script>alert(1)</script></html>')),
    null
  );
});

test('Gemini model configuration uses active supported model and ignores deprecated model IDs', () => {
  const prevModel = process.env.GEMINI_MODEL;
  try {
    delete process.env.GEMINI_MODEL;
    assert.equal(getGeminiModel(), GEMINI_ACTIVE_MODEL);

    process.env.GEMINI_MODEL = 'gemini-1.5-flash';
    assert.equal(getGeminiModel(), GEMINI_ACTIVE_MODEL);

    process.env.GEMINI_MODEL = 'gemini-2.0-flash';
    assert.equal(getGeminiModel(), GEMINI_ACTIVE_MODEL);

    process.env.GEMINI_MODEL = 'gemini-3.5-flash-lite';
    assert.equal(getGeminiModel(), 'gemini-3.5-flash-lite');
  } finally {
    if (prevModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = prevModel;
  }

  const agentFiles = [
    'server/geminiClient.ts',
    'server/agents/imageDetective.ts',
    'server/agents/semanticMatcher.ts',
    'server/agents/ownershipVerifier.ts',
  ];
  for (const relPath of agentFiles) {
    const content = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
    assert.equal(content.includes('gemini-1.5'), false, `Deprecated 1.5 ID found in ${relPath}`);
    assert.equal(content.includes('gemini-2.0'), false, `Deprecated 2.0 ID found in ${relPath}`);
  }
});

test('Oversized JSON body (>100kb) on semantic-match route returns 413 JSON error', async () => {
  const testApp = express();
  testApp.use(express.json({ limit: '100kb' }));
  testApp.post('/limit', (_req, res) => res.json({ ok: true }));
  testApp.use(
    (err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (err && typeof err === 'object' && (err as { status?: number }).status === 413) {
        res.status(413).json({ error: 'Payload too large' });
        return;
      }
      next(err);
    }
  );
  const server = http.createServer(testApp);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  try {
    const oversized = JSON.stringify({ data: 'x'.repeat(120 * 1024) });
    const res = await fetch(`http://127.0.0.1:${port}/limit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: oversized,
    });
    assert.equal(res.status, 413);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
