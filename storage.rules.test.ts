import test, { after, before, beforeEach } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';

const PROJECT_ID = 'demo-lost-and-found';
const storageRulesContent = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');

function parseStorageEmulatorHost(): { host: string; port: number } {
  const raw = process.env.FIREBASE_STORAGE_EMULATOR_HOST || '127.0.0.1:9199';
  const [host, portStr] = raw.split(':');
  return {
    host: host || '127.0.0.1',
    port: Number(portStr) || 9199,
  };
}

let testEnv: RulesTestEnvironment;

before(async () => {
  const { host, port } = parseStorageEmulatorHost();
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    storage: {
      rules: storageRulesContent,
      host,
      port,
    },
  });
});

beforeEach(async () => {
  await testEnv.clearStorage();
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

test('Authenticated verified user can upload valid JPEG and PNG images to own lost-found/{uid}/ path', async () => {
  const aliceStorage = testEnv
    .authenticatedContext('userA', { email: 'alice@campus.edu', email_verified: true })
    .storage();

  const jpgBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  await assertSucceeds(
    aliceStorage
      .ref('lost-found/userA/1765641127000_backpack.jpg')
      .put(jpgBytes, { contentType: 'image/jpeg' })
      .then((snap) => snap)
  );
  await assertSucceeds(
    aliceStorage
      .ref('lost-found/userA/1765641128000_keys.png')
      .put(pngBytes, { contentType: 'image/png' })
      .then((snap) => snap)
  );
  await assertSucceeds(
    aliceStorage.ref('lost-found/userA/1765641127000_backpack.jpg').getDownloadURL()
  );
});

test('Unauthenticated and unverified users cannot upload or read from Firebase Storage', async () => {
  const aliceStorage = testEnv
    .authenticatedContext('userA', { email: 'alice@campus.edu', email_verified: true })
    .storage();
  await assertSucceeds(
    aliceStorage
      .ref('lost-found/userA/1765641127000_item.jpg')
      .put(new Uint8Array([1, 2, 3, 4]), { contentType: 'image/jpeg' })
      .then((snap) => snap)
  );

  const anonStorage = testEnv.unauthenticatedContext().storage();
  await assertFails(
    anonStorage
      .ref('lost-found/anon/1765641127000_item.jpg')
      .put(new Uint8Array([1, 2, 3, 4]), { contentType: 'image/jpeg' })
      .then((snap) => snap)
  );
  await assertFails(anonStorage.ref('lost-found/userA/1765641127000_item.jpg').getDownloadURL());

  const unverifiedStorage = testEnv
    .authenticatedContext('userB', { email: 'bob@campus.edu', email_verified: false })
    .storage();
  await assertFails(
    unverifiedStorage
      .ref('lost-found/userB/1765641127000_item.jpg')
      .put(new Uint8Array([1, 2, 3, 4]), { contentType: 'image/jpeg' })
      .then((snap) => snap)
  );
});

test('Users cannot upload into another user folder, list buckets, or delete another user uploads', async () => {
  const aliceStorage = testEnv
    .authenticatedContext('userA', { email: 'alice@campus.edu', email_verified: true })
    .storage();
  const bobStorage = testEnv
    .authenticatedContext('userB', { email: 'bob@campus.edu', email_verified: true })
    .storage();

  await assertSucceeds(
    aliceStorage
      .ref('lost-found/userA/1765641127000_owned.jpg')
      .put(new Uint8Array([1, 2, 3, 4]), { contentType: 'image/jpeg' })
      .then((snap) => snap)
  );

  // Cross-user upload denied
  await assertFails(
    bobStorage
      .ref('lost-found/userA/1765641127000_spoof.jpg')
      .put(new Uint8Array([1, 2, 3, 4]), { contentType: 'image/jpeg' })
      .then((snap) => snap)
  );

  // Bucket/folder listing denied
  await assertFails(bobStorage.ref('lost-found/userA').listAll());

  // Cross-user delete denied, owner delete succeeds (for orphan cleanup)
  await assertFails(bobStorage.ref('lost-found/userA/1765641127000_owned.jpg').delete());
  await assertSucceeds(aliceStorage.ref('lost-found/userA/1765641127000_owned.jpg').delete());
});

test('Storage rules reject files exceeding 5 MB, empty files, and unsupported MIME types', async () => {
  const aliceStorage = testEnv
    .authenticatedContext('userA', { email: 'alice@campus.edu', email_verified: true })
    .storage();

  const overLimit = new Uint8Array(5 * 1024 * 1024 + 1);
  await assertFails(
    aliceStorage
      .ref('lost-found/userA/1765641127000_huge.jpg')
      .put(overLimit, { contentType: 'image/jpeg' })
      .then((snap) => snap)
  );

  const emptyBytes = new Uint8Array(0);
  await assertFails(
    aliceStorage
      .ref('lost-found/userA/1765641127000_empty.jpg')
      .put(emptyBytes, { contentType: 'image/jpeg' })
      .then((snap) => snap)
  );

  const svgBytes = new Uint8Array([0x3c, 0x73, 0x76, 0x67, 0x3e]);
  await assertFails(
    aliceStorage
      .ref('lost-found/userA/1765641127000_bad.svg')
      .put(svgBytes, { contentType: 'image/svg+xml' })
      .then((snap) => snap)
  );

  const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
  await assertFails(
    aliceStorage
      .ref('lost-found/userA/1765641127000_bad.pdf')
      .put(pdfBytes, { contentType: 'application/pdf' })
      .then((snap) => snap)
  );
});
