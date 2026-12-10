import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildAiMetadataPayload,
  buildMatchFirestorePayload,
  buildNotificationFirestorePayload,
  buildRecoveryFirestorePayload,
  buildReportUpdatePayload,
  buildVerificationFirestorePayload,
} from './src/services/firestorePayloads';

const rulesContent = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
const storageRulesContent = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');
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

test('firestore.rules prevents self-role escalation, claimant self-approval, and third-party notification spam', () => {
  assert.match(rulesContent, /incoming\(\)\.role == 'student'/);
  assert.match(
    rulesContent,
    /incoming\(\)\.status in \['pending_answers', 'submitted', 'under_admin_review'\]/
  );
  assert.match(rulesContent, /!\('reviewedBy' in incoming\(\)\)/);
  assert.match(rulesContent, /!\('reviewNote' in incoming\(\)\)/);
  assert.match(rulesContent, /incoming\(\)\.status in \['submitted', 'under_admin_review'\]/);
  assert.match(rulesContent, /'relatedMatchId' in incoming\(\)/);
});

test('firestore.rules blocks blanket list scraping', () => {
  assert.doesNotMatch(rulesContent, /allow list:\s*if\s*isSignedIn\(\)\s*;/);
  assert.doesNotMatch(rulesContent, /allow read:\s*if\s*isSignedIn\(\)\s*;/);
});

test('firestorePayloads builders strip UI-only fields and conform strictly to Firestore rule allowlists', () => {
  const aiMeta = buildAiMetadataPayload({
    category: 'Electronics',
    objectType: 'Laptop',
    primaryColor: 'Silver',
    secondaryColor: 'Black',
    shape: 'Rectangular',
    brandOrModel: 'Dell XPS',
    brandConfidence: 'observed',
    distinguishingMarks: ['Blue sticker'],
    visibleAccessories: ['Charger'],
    imageQuality: 'clear',
    observedSummary: 'Silver laptop with blue corner sticker',
    uncertainPredictions: ['Maybe 2024 model'],
    privacyRedactionWarning: false,
  });
  assert.equal('uncertainPredictions' in aiMeta, false);
  assert.equal('privacyRedactionWarning' in aiMeta, false);

  const reportUpdate = buildReportUpdatePayload({
    itemName: 'Silver Laptop\u0000',
    category: 'Electronics',
    description: 'Found silver notebook on 2nd floor desk.',
    campusArea: 'Main Library',
  });
  assert.equal(reportUpdate.itemName, 'Silver Laptop');
  assert.equal(reportUpdate.primaryColor, '');

  const matchPayload = buildMatchFirestorePayload({
    lostReportId: 'l1',
    foundReportId: 'f1',
    lostReporterId: 'u1',
    foundReporterId: 'u2',
    score: 104.6,
    confidence: 'high',
    breakdown: {
      image: 80,
      description: 85,
      category: 100,
      distinguishing: 75,
      location: 90,
      time: 95,
    },
    matchingCharacteristics: ['Same category'],
    differences: [],
    distanceMeters: -4,
    aiExplanation: 'Strong visual and spatial overlap.',
    status: 'pending',
    isDemo: false,
  });
  assert.equal('isDemo' in matchPayload, false);
  assert.equal(matchPayload.score, 100);
  assert.equal(matchPayload.distanceMeters, 0);

  const verificationPayload = buildVerificationFirestorePayload({
    id: 'ver-1',
    matchId: 'm-1',
    lostReportId: 'l1',
    foundReportId: 'f1',
    claimantId: 'u1',
    finderId: 'u2',
    questions: ['What sticker?'],
    answers: ['Blue triangle'],
    deterministicScore: 82,
    aiAssessment: 'Consistent response',
    recommendation: 'pass',
    status: 'approved',
    reviewedBy: 'spoof-admin',
    reviewNote: 'spoof note',
    createdAtMs: 1,
    updatedAtMs: 2,
  });
  assert.equal('id' in verificationPayload, false);
  assert.equal('reviewedBy' in verificationPayload, false);
  assert.equal('reviewNote' in verificationPayload, false);
  assert.equal(verificationPayload.status, 'under_admin_review');

  const notifPayload = buildNotificationFirestorePayload({
    recipientId: 'u2',
    type: 'potential_match',
    title: 'Potential Match',
    message: 'Match score 85%',
    relatedMatchId: 'm-1',
    dedupeKey: 'match:m-1:u2',
    read: false,
    createdAtMs: 1,
    updatedAtMs: 2,
  });
  assert.equal('createdAtMs' in notifPayload, false);
  assert.equal(notifPayload.relatedMatchId, 'm-1');
  assert.equal('relatedReportId' in notifPayload, false);

  const recoveryPayload = buildRecoveryFirestorePayload({
    id: 'rec-1',
    matchId: 'm-1',
    lostReportId: 'l1',
    foundReportId: 'f1',
    ownerId: 'u1',
    finderId: 'u2',
    verifiedByAdminId: 'admin-1',
    handoverLocation: 'Campus Safety Desk',
    handoverCode: 'RCV-123456',
    ownerConfirmed: true,
    finderConfirmed: false,
    status: 'scheduled',
    createdAtMs: 1,
    updatedAtMs: 2,
  });
  assert.equal('id' in recoveryPayload, false);
  assert.equal(recoveryPayload.verifiedByAdminId, 'admin-1');
});

test('storage.rules enforces default-deny, email_verified get, blocked list, safe filenames, and 5 MB image caps', () => {
  assert.match(storageRulesContent, /rules_version = '2';/);
  assert.match(
    storageRulesContent,
    /match \/\{allPaths=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/
  );
  assert.match(
    storageRulesContent,
    /allow get:\s*if request\.auth != null && request\.auth\.token\.email_verified == true;/
  );
  assert.match(storageRulesContent, /allow list:\s*if false;/);
  assert.match(storageRulesContent, /fileName\.matches\('\^\[a-zA-Z0-9\._\\\\-\]\{1,100\}\$'\)/);
  assert.match(storageRulesContent, /request\.resource\.size <= 5 \* 1024 \* 1024/);
  assert.match(storageRulesContent, /image\/\(jpeg\|png\|webp\)/);
});

test('firestore.rules enforces authentication and admin custom claims without requiring Java emulator binary', () => {
  assert.match(rulesContent, /request\.auth\.token\.admin == true/);
  assert.match(rulesContent, /incoming\(\)\.role == 'student'/);
  assert.match(
    rulesContent,
    /incoming\(\)\.status in \['pending_answers', 'submitted', 'under_admin_review'\]/
  );
  assert.match(rulesContent, /!\('reviewedBy' in incoming\(\)\)/);
  assert.match(rulesContent, /!\('reviewNote' in incoming\(\)\)/);
  assert.match(rulesContent, /incoming\(\)\.status in \['submitted', 'under_admin_review'\]/);
  assert.match(rulesContent, /'relatedMatchId' in incoming\(\)/);
});
