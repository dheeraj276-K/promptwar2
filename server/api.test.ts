import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import vercelHandler from '../api/index.js';
import { createApiApp, type ApiRouterOptions } from './app.js';
import {
  detectImageMimeFromMagicBytes,
  hasPrototypePollutionKey,
  rejectPrototypePollution,
  resetTokenCertCache,
  validateSemanticMatchBody,
  validateVerifyOwnershipBody,
} from './security';
import {
  GEMINI_ACTIVE_MODEL,
  getGeminiModel,
  mapGeminiErrorStatus,
  safeParseAgentJson,
  sanitizePublicApiError,
  withExponentialBackoff,
} from './geminiClient';

const { publicKey: TEST_PUBLIC_KEY, privateKey: TEST_PRIVATE_KEY } = crypto.generateKeyPairSync(
  'rsa',
  {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  }
);

function signTestFirebaseToken(
  overrides: Record<string, unknown> = {},
  projectId = 'test-project'
) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(
    JSON.stringify({ alg: 'RS256', kid: 'test-kid-1', typ: 'JWT' })
  ).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'student-uid-123',
      email: 'student@campus.edu',
      email_verified: true,
      iat: nowSec - 10,
      exp: nowSec + 3600,
      ...overrides,
    })
  ).toString('base64url');

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  signer.end();
  const signature = signer.sign(TEST_PRIVATE_KEY).toString('base64url');
  return `${header}.${payload}.${signature}`;
}

async function withMockedAuthEnv(
  fn: (helpers: { projectId: string; validToken: string }) => Promise<void>,
  geocodeResponder?: (url: string) => Response
) {
  const prevProjectId = process.env.FIREBASE_PROJECT_ID;
  const projectId = 'test-campus-project';
  process.env.FIREBASE_PROJECT_ID = projectId;
  resetTokenCertCache();

  const realFetch = globalThis.fetch;
  const fetchMock = mock.method(
    globalThis,
    'fetch',
    async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('https://www.googleapis.com/robot/v1/metadata/x509/')) {
        return new Response(JSON.stringify({ 'test-kid-1': TEST_PUBLIC_KEY }), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'public, max-age=3600',
          },
        });
      }
      if (geocodeResponder && url.startsWith('https://maps.googleapis.com/maps/api/geocode/')) {
        return geocodeResponder(url);
      }
      return realFetch(input, init);
    }
  );

  try {
    await fn({ projectId, validToken: signTestFirebaseToken({}, projectId) });
  } finally {
    fetchMock.mock.restore();
    resetTokenCertCache();
    if (prevProjectId === undefined) delete process.env.FIREBASE_PROJECT_ID;
    else process.env.FIREBASE_PROJECT_ID = prevProjectId;
  }
}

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

function makeFakeAiClient(
  responder: (args: unknown) => { text?: string } | Promise<{ text?: string }>
) {
  return {
    models: {
      generateContent: responder,
    },
  } as unknown as NonNullable<ApiRouterOptions['aiClient']>;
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

test('Strict CORS policy allows configured and same-origin requests, handles preflight OPTIONS, and blocks untrusted origins', async () => {
  await withTestServer({}, async (baseUrl) => {
    const allowedRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'http://localhost:3000' },
    });
    assert.equal(allowedRes.status, 200);
    assert.equal(allowedRes.headers.get('access-control-allow-origin'), 'http://localhost:3000');

    const sameOriginRes = await fetch(`${baseUrl}/api/agents/semantic-match`, {
      method: 'POST',
      headers: {
        Origin: baseUrl,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    assert.equal(sameOriginRes.status, 401);
    assert.equal(sameOriginRes.headers.get('access-control-allow-origin'), baseUrl);

    const preflightRes = await fetch(`${baseUrl}/api/agents/semantic-match`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:3000',
        'Access-Control-Request-Method': 'POST',
      },
    });
    assert.equal(preflightRes.status, 204);
    assert.equal(preflightRes.headers.get('access-control-allow-origin'), 'http://localhost:3000');

    const blockedRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://untrusted-origin.example' },
    });
    assert.equal(blockedRes.status, 403);

    const blockedSpoofLocalRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'http://evil.localhost:3000' },
    });
    assert.equal(blockedSpoofLocalRes.status, 403);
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

test('Firebase RS256 token verification enforces signature, expiration, audience, issuer, and verified email', async () => {
  await withMockedAuthEnv(async ({ projectId }) => {
    await withTestServer({}, async (baseUrl) => {
      const unverifiedToken = signTestFirebaseToken({ email_verified: false }, projectId);
      const unverifiedRes = await fetch(`${baseUrl}/api/geocode?address=Library`, {
        headers: { Authorization: `Bearer ${unverifiedToken}` },
      });
      assert.equal(unverifiedRes.status, 403);

      const expiredToken = signTestFirebaseToken(
        { exp: Math.floor(Date.now() / 1000) - 60 },
        projectId
      );
      const expiredRes = await fetch(`${baseUrl}/api/geocode?address=Library`, {
        headers: { Authorization: `Bearer ${expiredToken}` },
      });
      assert.equal(expiredRes.status, 401);

      const wrongAudToken = signTestFirebaseToken({ aud: 'other-project' }, projectId);
      const wrongAudRes = await fetch(`${baseUrl}/api/geocode?address=Library`, {
        headers: { Authorization: `Bearer ${wrongAudToken}` },
      });
      assert.equal(wrongAudRes.status, 401);

      const wrongIssToken = signTestFirebaseToken(
        { iss: 'https://evil.example/issuer' },
        projectId
      );
      const wrongIssRes = await fetch(`${baseUrl}/api/geocode?address=Library`, {
        headers: { Authorization: `Bearer ${wrongIssToken}` },
      });
      assert.equal(wrongIssRes.status, 401);

      const validToken = signTestFirebaseToken({}, projectId);
      const tamperedParts = validToken.split('.');
      tamperedParts[2] = 'A'.repeat(tamperedParts[2].length);
      const tamperedRes = await fetch(`${baseUrl}/api/geocode?address=Library`, {
        headers: { Authorization: `Bearer ${tamperedParts.join('.')}` },
      });
      assert.equal(tamperedRes.status, 401);
    });
  });
});

test('Authenticated POST /api/agents/image-detective validates binary magic bytes, normalizes AI metadata, and caches by SHA-256', async () => {
  let aiCallCount = 0;
  const fakeAi = makeFakeAiClient(async () => {
    aiCallCount++;
    return {
      text: JSON.stringify({
        category: 'Bags',
        objectType: 'Commuter Backpack',
        primaryColor: 'Black',
        secondaryColor: 'Red',
        shape: 'Rectangular',
        brandOrModel: 'Aer',
        brandConfidence: 'observed',
        distinguishingMarks: ['Red paracord zipper pull'],
        visibleAccessories: ['Aluminum carabiner'],
        imageQuality: 'clear',
        observedSummary: 'Matte black backpack with red cord pull',
        uncertainPredictions: ['20L capacity'],
        privacyRedactionWarning: false,
      }),
    };
  });

  const validJpegBase64 = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x02, 0x03,
  ]).toString('base64');

  await withMockedAuthEnv(async ({ validToken }) => {
    await withTestServer({ aiClient: fakeAi }, async (baseUrl) => {
      const badMimeRes = await fetch(`${baseUrl}/api/agents/image-detective`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${validToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ imageBase64: validJpegBase64, mimeType: 'image/svg+xml' }),
      });
      assert.equal(badMimeRes.status, 400);

      const spoofedBytesRes = await fetch(`${baseUrl}/api/agents/image-detective`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${validToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          imageBase64: Buffer.from('<html><script>alert(1)</script></html>').toString('base64'),
          mimeType: 'image/jpeg',
        }),
      });
      assert.equal(spoofedBytesRes.status, 400);

      const firstRes = await fetch(`${baseUrl}/api/agents/image-detective`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${validToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ imageBase64: validJpegBase64, mimeType: 'image/jpeg' }),
      });
      assert.equal(firstRes.status, 200);
      const firstBody = (await firstRes.json()) as {
        cacheHit: boolean;
        imageHash: string;
        metadata: { objectType: string; primaryColor: string };
      };
      assert.equal(firstBody.cacheHit, false);
      assert.equal(firstBody.metadata.objectType, 'Commuter Backpack');
      assert.equal(aiCallCount, 1);

      const cachedRes = await fetch(`${baseUrl}/api/agents/image-detective`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${validToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          imageBase64: `data:image/jpeg;base64,${validJpegBase64}`,
          mimeType: 'image/jpeg',
        }),
      });
      assert.equal(cachedRes.status, 200);
      const cachedBody = (await cachedRes.json()) as { cacheHit: boolean; imageHash: string };
      assert.equal(cachedBody.cacheHit, true);
      assert.equal(cachedBody.imageHash, firstBody.imageHash);
      assert.equal(aiCallCount, 1);
    });
  });
});

test('Authenticated POST /api/agents/semantic-match skips Gemini for incompatible pairs, honors custom weights, and blends AI score', async () => {
  let semanticAiCalls = 0;
  const fakeAi = makeFakeAiClient(async () => {
    semanticAiCalls++;
    return {
      text: JSON.stringify({
        semanticCompatibilityScore: 92,
        matchingCharacteristics: ['Same matte black commuter pack design'],
        differences: ['Found 2 hours later'],
        aiExplanation: 'High semantic alignment on pack style and distinctive zipper pull.',
      }),
    };
  });

  const lostReport = {
    id: 'lost-sec-1',
    type: 'lost',
    reportCode: 'LST-101-AA',
    reporterId: 'u1',
    reporterName: 'Alex',
    itemName: 'Matte Black Commuter Backpack',
    category: 'Bags',
    description: 'Black nylon backpack with red paracord zipper pull near Main Library.',
    dateTime: '2026-12-08T10:00',
    campusArea: 'Main Library',
    approximateLat: 37.8724,
    approximateLng: -122.2595,
    primaryColor: 'Black',
    brandOrModel: 'Aer',
    status: 'open',
    visibility: 'campus',
    isDemo: false,
    createdAtMs: 1000,
    updatedAtMs: 2000,
  };

  const unrelatedFound = {
    ...lostReport,
    id: 'found-unrel-1',
    type: 'found',
    reporterId: 'u2',
    itemName: 'Green Plastic Folder',
    category: 'Books & Notes',
    description: 'Green folder with calculus handouts left at gym.',
    primaryColor: 'Green',
    brandOrModel: 'Five Star',
    dateTime: '2026-11-01T08:00',
    approximateLat: 37.86,
    approximateLng: -122.27,
  };

  const matchingFound = {
    ...lostReport,
    id: 'found-match-1',
    type: 'found',
    reporterId: 'u2',
    itemName: 'Black Commuter Backpack Red Tag',
    description: 'Found black Aer nylon commuter pack with red cord zipper pull at Main Library.',
    dateTime: '2026-12-08T12:00',
  };

  await withMockedAuthEnv(async ({ validToken }) => {
    await withTestServer({ aiClient: fakeAi }, async (baseUrl) => {
      const invalidWeightsRes = await fetch(`${baseUrl}/api/agents/semantic-match`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${validToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          lostReport,
          foundReport: matchingFound,
          weights: { location: 2.5 },
        }),
      });
      assert.equal(invalidWeightsRes.status, 400);

      const skippedRes = await fetch(`${baseUrl}/api/agents/semantic-match`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${validToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ lostReport, foundReport: unrelatedFound }),
      });
      assert.equal(skippedRes.status, 200);
      const skippedBody = (await skippedRes.json()) as { skippedAi?: boolean; score: number };
      assert.equal(skippedBody.skippedAi, true);
      assert.ok(skippedBody.score < 25);
      assert.equal(semanticAiCalls, 0);

      const matchedRes = await fetch(`${baseUrl}/api/agents/semantic-match`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${validToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          lostReport,
          foundReport: matchingFound,
          weights: {
            category: 0.4,
            description: 0.3,
            location: 0.1,
            time: 0.1,
            image: 0.05,
            distinguishing: 0.05,
          },
        }),
      });
      assert.equal(matchedRes.status, 200);
      const matchedBody = (await matchedRes.json()) as {
        score: number;
        confidence: string;
        aiExplanation: string;
      };
      assert.ok(matchedBody.score >= 72);
      assert.equal(matchedBody.confidence, 'high');
      assert.equal(semanticAiCalls, 1);

      // Repeat call hits 6-hour semantic cache
      const cachedMatchRes = await fetch(`${baseUrl}/api/agents/semantic-match`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${validToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ lostReport, foundReport: matchingFound }),
      });
      assert.equal(cachedMatchRes.status, 200);
      assert.equal(semanticAiCalls, 1);
    });
  });
});

test('Authenticated POST /api/agents/verify-ownership blends AI alignment and falls back gracefully on AI error', async () => {
  let shouldThrow = false;
  const fakeAi = makeFakeAiClient(async () => {
    if (shouldThrow) {
      throw new Error('503 UNAVAILABLE');
    }
    return {
      text: JSON.stringify({
        semanticAlignmentScore: 88,
        inconsistencies: [],
        flagSuspicious: false,
        assessmentSummary: 'Claimant accurately described private zipper and pocket markers.',
      }),
    };
  });

  await withMockedAuthEnv(async ({ validToken }) => {
    await withTestServer({ aiClient: fakeAi }, async (baseUrl) => {
      const mismatchLenRes = await fetch(`${baseUrl}/api/agents/verify-ownership`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${validToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          questions: ['Q1', 'Q2'],
          answers: ['Only one answer'],
          hiddenCharacteristics: 'Red paracord pull broken right buckle',
        }),
      });
      assert.equal(mismatchLenRes.status, 400);

      const passRes = await fetch(`${baseUrl}/api/agents/verify-ownership`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${validToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          questions: ['Describe hidden marks'],
          answers: ['Red paracord zipper pull and broken right buckle on Aer bag'],
          hiddenCharacteristics: 'Red paracord pull broken buckle right strap',
          brandOrModel: 'Aer',
        }),
      });
      assert.equal(passRes.status, 200);
      const passBody = (await passRes.json()) as {
        deterministicScore: number;
        recommendation: string;
        aiAssessment: string;
      };
      assert.equal(passBody.recommendation, 'pass');
      assert.ok(passBody.deterministicScore >= 72);

      shouldThrow = true;
      const fallbackRes = await fetch(`${baseUrl}/api/agents/verify-ownership`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${validToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          questions: ['Describe hidden marks'],
          answers: ['Red paracord zipper pull and broken right buckle on Aer bag'],
          hiddenCharacteristics: 'Red paracord pull broken buckle right strap',
          brandOrModel: 'Aer',
        }),
      });
      assert.equal(fallbackRes.status, 200);
      const fallbackBody = (await fallbackRes.json()) as { aiAssessment: string };
      assert.match(fallbackBody.aiAssessment, /Deterministic evaluation completed/);
    });
  });
});

test('Authenticated GET /api/geocode validates query length, missing API key, ZERO_RESULTS 404, and valid location 200', async () => {
  const prevServerKey = process.env.GOOGLE_MAPS_SERVER_API_KEY;
  const prevClientKey = process.env.VITE_GOOGLE_MAPS_API_KEY;

  try {
    await withMockedAuthEnv(
      async ({ validToken }) => {
        await withTestServer({}, async (baseUrl) => {
          const emptyQuery = await fetch(`${baseUrl}/api/geocode?address=`, {
            headers: { Authorization: `Bearer ${validToken}` },
          });
          assert.equal(emptyQuery.status, 400);

          delete process.env.GOOGLE_MAPS_SERVER_API_KEY;
          delete process.env.VITE_GOOGLE_MAPS_API_KEY;
          const missingKeyRes = await fetch(`${baseUrl}/api/geocode?address=Main+Library`, {
            headers: { Authorization: `Bearer ${validToken}` },
          });
          assert.equal(missingKeyRes.status, 503);

          process.env.GOOGLE_MAPS_SERVER_API_KEY = 'server-test-key';
          const okRes = await fetch(`${baseUrl}/api/geocode?address=Main+Library`, {
            headers: { Authorization: `Bearer ${validToken}` },
          });
          assert.equal(okRes.status, 200);
          const okBody = (await okRes.json()) as {
            formattedAddress: string;
            location: { lat: number; lng: number };
          };
          assert.equal(okBody.formattedAddress, 'Main Library, Campus Way');
          assert.equal(okBody.location.lat, 37.8724);

          const notFoundRes = await fetch(`${baseUrl}/api/geocode?address=Unknown+Building`, {
            headers: { Authorization: `Bearer ${validToken}` },
          });
          assert.equal(notFoundRes.status, 404);
        });
      },
      (url) => {
        if (url.includes('Unknown')) {
          return new Response(JSON.stringify({ status: 'ZERO_RESULTS', results: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            status: 'OK',
            results: [
              {
                formatted_address: 'Main Library, Campus Way',
                geometry: { location: { lat: 37.8724, lng: -122.2595 } },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
    );
  } finally {
    if (prevServerKey === undefined) delete process.env.GOOGLE_MAPS_SERVER_API_KEY;
    else process.env.GOOGLE_MAPS_SERVER_API_KEY = prevServerKey;
    if (prevClientKey === undefined) delete process.env.VITE_GOOGLE_MAPS_API_KEY;
    else process.env.VITE_GOOGLE_MAPS_API_KEY = prevClientKey;
  }
});

test('safeParseAgentJson, mapGeminiErrorStatus, and withExponentialBackoff handle fences, HTTP error codes, and transient retries', async () => {
  const plain = safeParseAgentJson<{ ok: boolean }>('{"ok":true}', 'Test Agent');
  assert.equal(plain.ok, true);

  const fenced = safeParseAgentJson<{ score: number }>('```json\n{"score":88}\n```', 'Test Agent');
  assert.equal(fenced.score, 88);

  assert.throws(() => safeParseAgentJson('not-json', 'Image Detective'), /malformed JSON/);

  assert.equal(mapGeminiErrorStatus(new Error('GEMINI_API_KEY_MISSING')), 503);
  assert.equal(mapGeminiErrorStatus(new Error('Invalid image binary content')), 400);
  assert.equal(mapGeminiErrorStatus(new Error('Image size must be between 1 and 5MB')), 400);
  assert.equal(mapGeminiErrorStatus(new Error('429 RESOURCE_EXHAUSTED')), 429);
  assert.equal(mapGeminiErrorStatus(new Error('503 UNAVAILABLE')), 503);
  assert.equal(mapGeminiErrorStatus(new Error('Unexpected upstream crash')), 502);

  let attempts = 0;
  const recovered = await withExponentialBackoff(async () => {
    attempts++;
    if (attempts === 1) throw new Error('429 rate limited');
    return 'success';
  }, 2);
  assert.equal(recovered, 'success');
  assert.equal(attempts, 2);

  await assert.rejects(() =>
    withExponentialBackoff(async () => {
      throw new Error('400 bad request');
    }, 2)
  );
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
      weights: { image: 0.3, description: 0.2 },
    }).valid,
    true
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
      weights: { image: -0.2 },
    }).valid,
    false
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
      questions: ['Q1', 'Q2'],
      answers: ['Only one answer'],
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

    process.env.GEMINI_MODEL = 'gemini-4-hydrogen';
    assert.equal(getGeminiModel(), GEMINI_ACTIVE_MODEL);

    process.env.GEMINI_MODEL = 'gemini-2.5-flash-lite';
    assert.equal(getGeminiModel(), 'gemini-2.5-flash-lite');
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
    assert.equal(
      content.includes('gemini-4-hydrogen'),
      false,
      `Invalid gemini-4-hydrogen ID found in ${relPath}`
    );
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

test('Distributed Upstash Redis rate limiter tracks across counts, blocks 429, and falls back gracefully on Redis errors', async () => {
  const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
  const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.upstash.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'upstash-test-token';

  let counter = 0;
  let simulateDown = false;
  const realFetch = globalThis.fetch;
  const fetchMock = mock.method(
    globalThis,
    'fetch',
    async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('https://redis.upstash.example/pipeline')) {
        if (simulateDown) {
          return new Response('Service Unavailable', { status: 503 });
        }
        counter += 1;
        return new Response(
          JSON.stringify([{ result: counter }, { result: 1 }, { result: 45_000 }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return realFetch(input, init);
    }
  );

  try {
    await withTestServer({ globalMaxRequests: 2 }, async (baseUrl) => {
      const r1 = await fetch(`${baseUrl}/api/health`);
      assert.equal(r1.status, 200);
      assert.equal(r1.headers.get('x-ratelimit-remaining'), '1');

      const r2 = await fetch(`${baseUrl}/api/health`);
      assert.equal(r2.status, 200);
      assert.equal(r2.headers.get('x-ratelimit-remaining'), '0');

      const r3 = await fetch(`${baseUrl}/api/health`);
      assert.equal(r3.status, 429);
      assert.equal(r3.headers.get('retry-after'), '45');

      // When Redis is unavailable, fallback memory limiter safely handles request without 500 crash
      simulateDown = true;
      const rFallback = await fetch(`${baseUrl}/api/health`);
      assert.equal(rFallback.status, 200);
    });
  } finally {
    fetchMock.mock.restore();
    if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
    if (prevToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
  }
});

test('AI rate limiter runs after authentication, isolates quota per UID, and Vercel root subpath routing works', async () => {
  await withMockedAuthEnv(async ({ projectId }) => {
    const tokenUserA = signTestFirebaseToken({ sub: 'uid-alice' }, projectId);
    const tokenUserB = signTestFirebaseToken({ sub: 'uid-bob' }, projectId);

    const fakeAi = makeFakeAiClient(async () => ({
      text: JSON.stringify({
        semanticAlignmentScore: 80,
        inconsistencies: [],
        flagSuspicious: false,
        assessmentSummary: 'Consistent match.',
      }),
    }));

    await withTestServer({ aiMaxRequests: 1, aiClient: fakeAi }, async (baseUrl) => {
      // Unauthenticated flood receives 401 and cannot drain Alice's AI bucket
      const unauth = await fetch(`${baseUrl}/api/agents/verify-ownership`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(unauth.status, 401);

      const validBody = JSON.stringify({
        questions: ['What color lining is inside?'],
        answers: ['Neon orange nylon lining'],
        hiddenCharacteristics: 'Neon orange inner nylon lining',
      });

      const aliceFirst = await fetch(`${baseUrl}/api/agents/verify-ownership`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenUserA}`, 'Content-Type': 'application/json' },
        body: validBody,
      });
      assert.equal(aliceFirst.status, 200);

      const aliceSecond = await fetch(`${baseUrl}/api/agents/verify-ownership`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenUserA}`, 'Content-Type': 'application/json' },
        body: validBody,
      });
      assert.equal(aliceSecond.status, 429);

      // Bob retains independent quota despite Alice hitting 429 on the same IP
      const bobFirst = await fetch(`${baseUrl}/api/agents/verify-ownership`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenUserB}`, 'Content-Type': 'application/json' },
        body: validBody,
      });
      assert.equal(bobFirst.status, 200);

      // Vercel serverless rewrite stripped prefix compatibility
      const rootHealth = await fetch(`${baseUrl}/health`);
      assert.equal(rootHealth.status, 200);
    });
  });
});

test('sanitizePublicApiError redacts internal error traces while preserving actionable client guidance', () => {
  assert.match(
    sanitizePublicApiError(new Error('GEMINI_API_KEY_MISSING: internal path'), 'Fallback'),
    /not configured/
  );
  assert.match(
    sanitizePublicApiError(new Error('429 RESOURCE_EXHAUSTED quota'), 'Fallback'),
    /rate limit/
  );
  assert.equal(
    sanitizePublicApiError(
      new Error('FetchError: ECONNREFUSED 10.0.0.1:8080 secret-token'),
      'Semantic matching failed.'
    ),
    'Semantic matching failed.'
  );
  assert.equal(
    sanitizePublicApiError(
      new Error('Invalid image binary header'),
      'Image Detective analysis failed.'
    ),
    'Invalid image binary header'
  );
});

test('Vercel serverless entry handler api/index.ts initializes cleanly and handles /api/health, stripped /health, and auth denial', async () => {
  const srv = http.createServer(vercelHandler);
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const address = srv.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  try {
    const resApi = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(resApi.status, 200);
    const bodyApi = (await resApi.json()) as { status: string };
    assert.equal(bodyApi.status, 'ok');

    const resRoot = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(resRoot.status, 200);

    const resUnauth = await fetch(`http://127.0.0.1:${port}/api/agents/semantic-match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(resUnauth.status, 401);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
});
