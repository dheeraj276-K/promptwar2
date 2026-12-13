import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReportStoragePath,
  decodeBase64ToBytes,
  isRecoverableWithoutPhoto,
  mapFirebaseStorageError,
  StorageUploadError,
} from './storageHelpers.js';
import { validateImageFileMeta } from './validation.js';
import { FIELD_LIMITS } from '../types/domain.js';

test('validateImageFileMeta accepts valid JPEG, JPG, PNG, and WebP files within 5 MB', () => {
  assert.deepEqual(
    validateImageFileMeta({ type: 'image/jpeg', size: 1024, name: 'backpack.jpg' }),
    { valid: true }
  );
  assert.deepEqual(validateImageFileMeta({ type: 'image/jpg', size: 2048, name: 'wallet.jpg' }), {
    valid: true,
  });
  assert.deepEqual(validateImageFileMeta({ type: 'image/png', size: 4096, name: 'keys.png' }), {
    valid: true,
  });
  assert.deepEqual(
    validateImageFileMeta({
      type: 'IMAGE/WEBP',
      size: FIELD_LIMITS.imageMaxBytes,
      name: 'id.webp',
    }),
    { valid: true }
  );
});

test('validateImageFileMeta rejects files exceeding 5 MB, empty files, and unsupported MIME types', () => {
  const oversized = validateImageFileMeta({
    type: 'image/jpeg',
    size: FIELD_LIMITS.imageMaxBytes + 1,
    name: 'huge.jpg',
  });
  assert.equal(oversized.valid, false);
  assert.match(oversized.error || '', /5 MB/i);

  const empty = validateImageFileMeta({ type: 'image/png', size: 0, name: 'empty.png' });
  assert.equal(empty.valid, false);
  assert.match(empty.error || '', /empty/i);

  const svg = validateImageFileMeta({ type: 'image/svg+xml', size: 512, name: 'xss.svg' });
  assert.equal(svg.valid, false);
  assert.match(svg.error || '', /JPEG, PNG, or WebP/i);

  const pdf = validateImageFileMeta({ type: 'application/pdf', size: 1024, name: 'doc.pdf' });
  assert.equal(pdf.valid, false);
  assert.match(pdf.error || '', /Unsupported image format/i);
});

test('buildReportStoragePath generates structured lost-found/{userId}/{timestamp}_{fileName} paths', () => {
  const path = buildReportStoragePath('user_abc123', 'My Lost Backpack (1).png', 1765641127000);
  assert.equal(path, 'lost-found/user_abc123/1765641127000_My_Lost_Backpack__1_.png');

  const longFileName = `${'a'.repeat(180)}.jpeg`;
  const clippedPath = buildReportStoragePath('uid42', longFileName, 1765641127000);
  const fileSegment = clippedPath.split('/').pop() || '';
  assert.ok(clippedPath.startsWith('lost-found/uid42/1765641127000_'));
  assert.ok(fileSegment.length <= 100);
  assert.match(fileSegment, /^[a-zA-Z0-9._-]+$/);

  assert.throws(
    () => buildReportStoragePath('   ', 'photo.jpg', 1765641127000),
    (err: unknown) => err instanceof StorageUploadError && err.code === 'storage/unauthenticated'
  );
});

test('decodeBase64ToBytes validates valid payloads and rejects empty, malformed, or oversized data', () => {
  const sampleBytes = decodeBase64ToBytes('SGVsbG8=');
  assert.deepEqual(Array.from(sampleBytes), [72, 101, 108, 108, 111]);

  const dataUrlBytes = decodeBase64ToBytes('data:image/jpeg;base64,SGVsbG8=');
  assert.deepEqual(Array.from(dataUrlBytes), [72, 101, 108, 108, 111]);

  assert.throws(
    () => decodeBase64ToBytes(''),
    (err: unknown) => err instanceof StorageUploadError && err.code === 'storage/invalid-argument'
  );

  const overLimitBase64 = Buffer.alloc(FIELD_LIMITS.imageMaxBytes + 4, 1).toString('base64');
  assert.throws(
    () => decodeBase64ToBytes(overLimitBase64),
    (err: unknown) => err instanceof StorageUploadError && /5 MB/i.test(err.message)
  );
});

test('mapFirebaseStorageError maps all Storage error codes cleanly without exposing raw internals', () => {
  const unauthz = mapFirebaseStorageError({
    code: 'storage/unauthorized',
    message: 'Firebase Storage: User does not have permission',
  });
  assert.equal(unauthz.code, 'storage/unauthorized');
  assert.match(unauthz.userMessage, /Permission denied/i);

  const unauth = mapFirebaseStorageError({ code: 'storage/unauthenticated' });
  assert.equal(unauth.code, 'storage/unauthenticated');
  assert.match(unauth.userMessage, /session expired|unverified/i);

  const retry = mapFirebaseStorageError({ code: 'storage/retry-limit-exceeded' });
  assert.equal(retry.code, 'storage/retry-limit-exceeded');
  assert.match(retry.userMessage, /timed out/i);

  const canceled = mapFirebaseStorageError({ code: 'storage/canceled' });
  assert.equal(canceled.code, 'storage/canceled');
  assert.match(canceled.userMessage, /cancelled/i);

  const quota = mapFirebaseStorageError({ code: 'storage/quota-exceeded' });
  assert.equal(quota.code, 'storage/quota-exceeded');
  assert.match(quota.userMessage, /quota exceeded/i);

  const missingBucket = mapFirebaseStorageError({
    code: 'storage/unknown',
    message: 'Firebase Storage: An unknown error occurred.',
    customData: { serverResponse: '{"error":{"code":404,"message":"Not Found."}}' },
  });
  assert.equal(missingBucket.code, 'storage/unknown');
  assert.equal(missingBucket.isBucketMissingSuspected, true);
  assert.match(missingBucket.userMessage, /not yet enabled|Enable Storage/i);
  assert.equal(missingBucket.userMessage.includes('AIza'), false);

  const browserMaskedUnknown = mapFirebaseStorageError({
    code: 'storage/unknown',
    message:
      'Firebase Storage: An unknown error occurred, please check the error payload for server response. (storage/unknown)',
  });
  assert.equal(browserMaskedUnknown.code, 'storage/unknown');
  assert.equal(browserMaskedUnknown.isBucketMissingSuspected, true);
  assert.equal(
    isRecoverableWithoutPhoto(
      new StorageUploadError(browserMaskedUnknown.code, browserMaskedUnknown.userMessage)
    ),
    true
  );
  assert.equal(
    isRecoverableWithoutPhoto(new StorageUploadError('storage/invalid-argument', 'bad file')),
    false
  );

  const network = mapFirebaseStorageError(new Error('Failed to fetch due to network offline'));
  assert.equal(network.code, 'storage/network-error');
  assert.match(network.userMessage, /Network error/i);
});
