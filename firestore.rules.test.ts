import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesContent = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
const blueprint = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8')
);

test('firestore.rules contains global default-deny catch-all and rules_version 2', () => {
  assert.match(rulesContent, /rules_version = '2';/);
  assert.match(rulesContent, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('firestore.rules enforces email_verified and valid ID pattern', () => {
  assert.match(rulesContent, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesContent, /id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);
});

test('firestore.rules enforces all collections defined in firebase-blueprint.json', () => {
  const requiredPaths = Object.keys(blueprint.firestore);
  assert.ok(requiredPaths.length >= 12);
  for (const collectionKey of [
    'users',
    'admins',
    'lostReports',
    'foundReports',
    'matches',
    'verificationRequests',
    'notifications',
    'recoveryRecords',
    'auditLogs',
  ]) {
    assert.match(rulesContent, new RegExp(`match /${collectionKey}/`));
  }
});

test('firestore.rules prevents self-role escalation and claimant self-approval', () => {
  assert.match(rulesContent, /incoming\(\)\.role == 'student'/);
  assert.match(rulesContent, /incoming\(\)\.status == 'pending_answers'/);
  assert.match(rulesContent, /incoming\(\)\.status in \['submitted', 'under_admin_review'\]/);
});

test('firestore.rules blocks blanket list scraping', () => {
  assert.doesNotMatch(rulesContent, /allow list:\s*if\s*isSignedIn\(\)\s*;/);
  assert.doesNotMatch(rulesContent, /allow read:\s*if\s*isSignedIn\(\)\s*;/);
});
