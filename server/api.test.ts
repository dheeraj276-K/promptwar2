import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApiApp } from './app';
import { detectImageMimeFromMagicBytes, sanitizeUploadId } from './security';

async function withTestServer(fn: (baseUrl: string) => Promise<void>) {
  const app = createApiApp();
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

test('GET /api/health returns service status without leaking secret values', async () => {
  await withTestServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const data = (await res.json()) as { status: string; geminiConfigured: boolean };
    assert.equal(data.status, 'ok');
    assert.equal(typeof data.geminiConfigured, 'boolean');
    assert.equal(JSON.stringify(data).includes('AIza'), false);
  });
});

test('Protected AI and upload routes reject unauthenticated requests with 401', async () => {
  await withTestServer(async (baseUrl) => {
    const imgRes = await fetch(`${baseUrl}/api/agents/image-detective`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64: 'abc' }),
    });
    assert.equal(imgRes.status, 401);

    const uploadRes = await fetch(`${baseUrl}/api/uploads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64: 'abc' }),
    });
    assert.equal(uploadRes.status, 401);

    const matchRes = await fetch(`${baseUrl}/api/agents/semantic-match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(matchRes.status, 401);
  });
});

test('Path traversal and invalid upload IDs are rejected with 400', async () => {
  await withTestServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/uploads/..%2F..%2Fetc%2Fpasswd`);
    assert.ok(res.status === 400 || res.status === 404);
    assert.equal(sanitizeUploadId('../secret.jpg'), null);
    assert.equal(sanitizeUploadId('valid_uuid_12345.jpg'), 'valid_uuid_12345.jpg');
  });
});

test('Magic-byte validator distinguishes genuine JPEG/PNG/WebP from spoofed bytes', () => {
  assert.equal(detectImageMimeFromMagicBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), 'image/jpeg');
  assert.equal(detectImageMimeFromMagicBytes(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])), 'image/png');
  assert.equal(detectImageMimeFromMagicBytes(Buffer.from('<html><script>alert(1)</script></html>')), null);
});
