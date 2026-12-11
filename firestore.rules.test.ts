import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  setLogLevel,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  buildAiMetadataPayload,
  buildMatchFirestorePayload,
  buildNotificationFirestorePayload,
  buildRecoveryFirestorePayload,
  buildReportUpdatePayload,
  buildVerificationFirestorePayload,
} from './src/services/firestorePayloads.js';

const PROJECT_ID = 'demo-lost-and-found';
const rulesContent = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
const storageRulesContent = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');
const blueprint = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8')
);

function parseEmulatorHost(): { host: string; port: number } {
  const raw = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8180';
  const [host, portStr] = raw.split(':');
  return {
    host: host || '127.0.0.1',
    port: Number(portStr) || 8180,
  };
}

let testEnv: RulesTestEnvironment;

before(async () => {
  setLogLevel('error');
  const { host, port } = parseEmulatorHost();
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: rulesContent,
      host,
      port,
    },
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

function baseReportDoc(reporterId: string, overrides: Record<string, unknown> = {}) {
  return {
    reportCode: 'LF-2026-1001',
    reporterId,
    reporterName: 'Campus User',
    itemName: 'Silver MacBook Pro 14',
    category: 'Electronics',
    description: 'Silver laptop with blue corner sticker left on second-floor study desk.',
    dateTime: '2026-04-01T14:30',
    campusArea: 'Main Library',
    approximateLat: 37.4275,
    approximateLng: -122.1697,
    primaryColor: 'Silver',
    brandOrModel: 'Apple MacBook Pro',
    status: 'open',
    visibility: 'campus',
    isDemo: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function basePrivateReportDoc(reporterId: string, overrides: Record<string, unknown> = {}) {
  return {
    reporterId,
    contactPreference: 'in_app',
    contactValue: 'desk-12',
    hiddenCharacteristics: 'Serial ends in 789Q and blue geometric sticker near hinge',
    storageLocation: 'Library Security Desk Bin B',
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function baseMatchDoc(
  lostReportId: string,
  foundReportId: string,
  lostUid: string,
  foundUid: string
) {
  return {
    lostReportId,
    foundReportId,
    lostReporterId: lostUid,
    foundReporterId: foundUid,
    score: 88,
    confidence: 'high',
    breakdown: {
      image: 85,
      description: 88,
      category: 100,
      distinguishing: 82,
      location: 92,
      time: 85,
    },
    matchingCharacteristics: ['Same Electronics category', 'Silver Apple laptop'],
    differences: [],
    distanceMeters: 25,
    aiExplanation: 'High color, model, and campus proximity match.',
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

async function seedCoreWorkflow() {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const adminDb = ctx.firestore();
    await setDoc(doc(adminDb, 'users', 'userA'), {
      uid: 'userA',
      displayName: 'Alice Lost',
      role: 'student',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(adminDb, 'users', 'userA', 'private', 'profile'), {
      uid: 'userA',
      email: 'alice@campus.edu',
      phone: '555-0101',
      department: 'Computer Science',
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(adminDb, 'users', 'userB'), {
      uid: 'userB',
      displayName: 'Bob Finder',
      role: 'student',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(adminDb, 'users', 'userB', 'private', 'profile'), {
      uid: 'userB',
      email: 'bob@campus.edu',
      phone: '555-0102',
      department: 'Engineering',
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(adminDb, 'admins', 'dbAdmin'), {
      uid: 'dbAdmin',
      assignedAt: serverTimestamp(),
    });
    await setDoc(doc(adminDb, 'lostReports', 'lost-1'), baseReportDoc('userA'));
    await setDoc(
      doc(adminDb, 'lostReports', 'lost-private'),
      baseReportDoc('userA', { reportCode: 'LF-2026-1002', visibility: 'private' })
    );
    await setDoc(
      doc(adminDb, 'lostReports', 'lost-1', 'private', 'details'),
      basePrivateReportDoc('userA')
    );
    await setDoc(
      doc(adminDb, 'foundReports', 'found-1'),
      baseReportDoc('userB', { reportCode: 'FD-2026-2001' })
    );
    await setDoc(
      doc(adminDb, 'foundReports', 'found-1', 'private', 'details'),
      basePrivateReportDoc('userB')
    );
    await setDoc(
      doc(adminDb, 'matches', 'match-1'),
      baseMatchDoc('lost-1', 'found-1', 'userA', 'userB')
    );
  });
}

// ---------------------------------------------------------------------------
// 1. Unauthenticated & Unverified User Rejection
// ---------------------------------------------------------------------------

test('Unauthenticated users are denied read, list, and write access across all collections', async () => {
  await seedCoreWorkflow();
  const anonDb = testEnv.unauthenticatedContext().firestore();

  await assertFails(getDoc(doc(anonDb, 'users', 'userA')));
  await assertFails(getDoc(doc(anonDb, 'users', 'userA', 'private', 'profile')));
  await assertFails(getDoc(doc(anonDb, 'admins', 'dbAdmin')));
  await assertFails(getDoc(doc(anonDb, 'lostReports', 'lost-1')));
  await assertFails(getDoc(doc(anonDb, 'lostReports', 'lost-1', 'private', 'details')));
  await assertFails(getDoc(doc(anonDb, 'foundReports', 'found-1')));
  await assertFails(getDoc(doc(anonDb, 'foundReports', 'found-1', 'private', 'details')));
  await assertFails(getDoc(doc(anonDb, 'matches', 'match-1')));
  await assertFails(
    getDocs(query(collection(anonDb, 'lostReports'), where('visibility', '==', 'campus')))
  );
  await assertFails(getDoc(doc(anonDb, 'unknownCollection', 'doc-1')));
  await assertFails(setDoc(doc(anonDb, 'lostReports', 'lost-anon'), baseReportDoc('anon')));
  await assertFails(setDoc(doc(anonDb, 'unknownCollection', 'doc-1'), { foo: 'bar' }));
});

test('Signed-in users without email_verified == true are denied access', async () => {
  await seedCoreWorkflow();
  const unverifiedDb = testEnv
    .authenticatedContext('userA', { email: 'alice@campus.edu', email_verified: false })
    .firestore();

  await assertFails(getDoc(doc(unverifiedDb, 'users', 'userA')));
  await assertFails(getDoc(doc(unverifiedDb, 'lostReports', 'lost-1')));
  await assertFails(setDoc(doc(unverifiedDb, 'lostReports', 'lost-unv'), baseReportDoc('userA')));
});

// ---------------------------------------------------------------------------
// 2. Ownership, Campus Visibility & Private Subcollection Protection
// ---------------------------------------------------------------------------

test('Authenticated users can read own data and campus-visible reports, but cannot access another user private PII or private reports', async () => {
  await seedCoreWorkflow();
  const aliceDb = testEnv
    .authenticatedContext('userA', { email: 'alice@campus.edu', email_verified: true })
    .firestore();
  const bobDb = testEnv
    .authenticatedContext('userB', { email: 'bob@campus.edu', email_verified: true })
    .firestore();

  // Owner can read own profile, own private profile, own private report, and campus reports
  await assertSucceeds(getDoc(doc(aliceDb, 'users', 'userA')));
  await assertSucceeds(getDoc(doc(aliceDb, 'users', 'userA', 'private', 'profile')));
  await assertSucceeds(getDoc(doc(aliceDb, 'lostReports', 'lost-private')));
  await assertSucceeds(getDoc(doc(aliceDb, 'lostReports', 'lost-1', 'private', 'details')));
  await assertSucceeds(
    getDocs(query(collection(aliceDb, 'lostReports'), where('visibility', '==', 'campus')))
  );
  await assertSucceeds(getDocs(query(collection(aliceDb, 'users'), where('uid', '==', 'userA'))));

  // Bob can read public campus report lost-1, but NOT private report or Alice's PII/hidden details
  await assertSucceeds(getDoc(doc(bobDb, 'lostReports', 'lost-1')));
  await assertFails(getDoc(doc(bobDb, 'lostReports', 'lost-private')));
  await assertFails(getDoc(doc(bobDb, 'lostReports', 'lost-1', 'private', 'details')));
  await assertFails(getDoc(doc(bobDb, 'users', 'userA')));
  await assertFails(getDoc(doc(bobDb, 'users', 'userA', 'private', 'profile')));
  await assertFails(getDoc(doc(bobDb, 'admins', 'dbAdmin')));
  await assertFails(getDocs(collection(bobDb, 'lostReports'))); // blanket list without visibility filter blocked

  // Uninvolved userC cannot read match-1 between userA and userB
  const charlieDb = testEnv
    .authenticatedContext('userC', { email: 'charlie@campus.edu', email_verified: true })
    .firestore();
  await assertFails(getDoc(doc(charlieDb, 'matches', 'match-1')));
});

test('Users cannot modify or delete reports or private details they do not own', async () => {
  await seedCoreWorkflow();
  const bobDb = testEnv
    .authenticatedContext('userB', { email: 'bob@campus.edu', email_verified: true })
    .firestore();
  const aliceDb = testEnv
    .authenticatedContext('userA', { email: 'alice@campus.edu', email_verified: true })
    .firestore();

  await assertFails(
    updateDoc(doc(bobDb, 'lostReports', 'lost-1'), {
      description: 'Bob trying to overwrite Alice lost report description.',
      updatedAt: serverTimestamp(),
    })
  );
  await assertFails(deleteDoc(doc(bobDb, 'lostReports', 'lost-1')));
  await assertFails(deleteDoc(doc(aliceDb, 'lostReports', 'lost-1'))); // regular users cannot hard-delete own reports
  await assertFails(
    updateDoc(doc(bobDb, 'lostReports', 'lost-1', 'private', 'details'), {
      hiddenCharacteristics: 'Tampered secret',
      updatedAt: serverTimestamp(),
    })
  );

  // Alice CAN update her own report allowed fields & archive it
  await assertSucceeds(
    updateDoc(doc(aliceDb, 'lostReports', 'lost-1'), {
      description: 'Updated description: silver MacBook Pro 14 with blue corner sticker.',
      status: 'archived',
      updatedAt: serverTimestamp(),
    })
  );
});

// ---------------------------------------------------------------------------
// 3. Privilege Escalation & Tampering Prevention
// ---------------------------------------------------------------------------

test('Users cannot self-assign admin role, write /admins, approve verifications, forge audit logs, or spam third parties', async () => {
  await seedCoreWorkflow();
  const aliceDb = testEnv
    .authenticatedContext('userA', { email: 'alice@campus.edu', email_verified: true })
    .firestore();
  const charlieDb = testEnv
    .authenticatedContext('userC', { email: 'charlie@campus.edu', email_verified: true })
    .firestore();

  // Cannot create user doc with role: 'admin'
  await assertFails(
    setDoc(doc(charlieDb, 'users', 'userC'), {
      uid: 'userC',
      displayName: 'Charlie Attacker',
      role: 'admin',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Valid student user creation succeeds, but escalating role afterward fails
  await assertSucceeds(
    setDoc(doc(charlieDb, 'users', 'userC'), {
      uid: 'userC',
      displayName: 'Charlie Student',
      role: 'student',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
  await assertFails(
    updateDoc(doc(charlieDb, 'users', 'userC'), {
      role: 'admin',
      updatedAt: serverTimestamp(),
    })
  );

  // Cannot write /admins/{uid}
  await assertFails(
    setDoc(doc(charlieDb, 'admins', 'userC'), {
      uid: 'userC',
      assignedAt: serverTimestamp(),
    })
  );

  // Claimant cannot self-approve a verification request or inject reviewedBy/reviewNote
  await assertFails(
    setDoc(doc(aliceDb, 'verificationRequests', 'ver-escalate'), {
      matchId: 'match-1',
      lostReportId: 'lost-1',
      foundReportId: 'found-1',
      claimantId: 'userA',
      finderId: 'userB',
      questions: ['What sticker?'],
      answers: ['Blue corner sticker'],
      deterministicScore: 95,
      aiAssessment: 'Claimant forged approval',
      recommendation: 'pass',
      status: 'approved',
      reviewedBy: 'userA',
      reviewNote: 'Self-approved',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Claimant cannot hijack another user's match or spoof match participants
  await assertFails(
    setDoc(doc(charlieDb, 'verificationRequests', 'ver-hijack'), {
      matchId: 'match-1',
      lostReportId: 'lost-1',
      foundReportId: 'found-1',
      claimantId: 'userC',
      finderId: 'userB',
      questions: ['What sticker?'],
      answers: ['Blue corner sticker'],
      deterministicScore: 0,
      aiAssessment: 'Hijack',
      recommendation: 'manual_review',
      status: 'under_admin_review',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Non-admin cannot forge privileged audit log actions or read audit logs
  await assertFails(
    setDoc(doc(aliceDb, 'auditLogs', 'audit-forged'), {
      actorId: 'userA',
      action: 'VERIFICATION_APPROVED',
      targetCollection: 'verificationRequests',
      targetId: 'ver-1',
      summary: 'Forged admin approval log',
      createdAt: serverTimestamp(),
    })
  );
  await assertFails(getDocs(collection(aliceDb, 'auditLogs')));

  // Regular student CAN write allowed self-audit log action
  await assertSucceeds(
    setDoc(doc(aliceDb, 'auditLogs', 'audit-valid'), {
      actorId: 'userA',
      action: 'LOST_REPORT_CREATED',
      targetCollection: 'lostReports',
      targetId: 'lost-1',
      summary: 'Created lost report LF-2026-1001',
      createdAt: serverTimestamp(),
    })
  );

  // Unrelated userC cannot send notifications to userA even referencing match-1
  await assertFails(
    setDoc(doc(charlieDb, 'notifications', 'notif-spam'), {
      recipientId: 'userA',
      type: 'potential_match',
      title: 'Phishing Alert',
      message: 'Fake match notification',
      relatedMatchId: 'match-1',
      dedupeKey: 'spam-1',
      read: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Regular user cannot create recoveryRecords directly (admin only)
  await assertFails(
    setDoc(doc(aliceDb, 'recoveryRecords', 'rec-forged'), {
      matchId: 'match-1',
      lostReportId: 'lost-1',
      foundReportId: 'found-1',
      ownerId: 'userA',
      finderId: 'userB',
      handoverLocation: 'Library Desk',
      handoverCode: 'RCV-999999',
      ownerConfirmed: true,
      finderConfirmed: false,
      status: 'scheduled',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
});

// ---------------------------------------------------------------------------
// 4. Schema Validation & Relational Integrity Enforcement
// ---------------------------------------------------------------------------

test('Invalid payloads, shadow fields, spoofed reporters, and relational mismatches are rejected', async () => {
  await seedCoreWorkflow();
  const aliceDb = testEnv
    .authenticatedContext('userA', { email: 'alice@campus.edu', email_verified: true })
    .firestore();

  // Spoofed reporterId
  await assertFails(setDoc(doc(aliceDb, 'lostReports', 'lost-spoof'), baseReportDoc('userB')));
  // isDemo: true rejected from client rules
  await assertFails(
    setDoc(doc(aliceDb, 'lostReports', 'lost-demo'), baseReportDoc('userA', { isDemo: true }))
  );
  // Shadow field rejected
  await assertFails(
    setDoc(
      doc(aliceDb, 'lostReports', 'lost-shadow'),
      baseReportDoc('userA', { adminBypass: true })
    )
  );
  // Invalid document ID characters rejected
  await assertFails(setDoc(doc(aliceDb, 'lostReports', 'bad.id!'), baseReportDoc('userA')));
  // Creating match with mismatched lostReporterId rejected
  await assertFails(
    setDoc(
      doc(aliceDb, 'matches', 'match-spoof'),
      baseMatchDoc('lost-1', 'found-1', 'userC', 'userB')
    )
  );
});

// ---------------------------------------------------------------------------
// 5. Authorized Admin Custom-Claim & DB-Role Workflow + Dual Recovery Handover
// ---------------------------------------------------------------------------

test('Authorized admins (custom claim and /admins doc) can inspect private details, approve verifications, schedule recoveries, and audit logs remain immutable', async () => {
  await seedCoreWorkflow();

  const aliceDb = testEnv
    .authenticatedContext('userA', { email: 'alice@campus.edu', email_verified: true })
    .firestore();
  const bobDb = testEnv
    .authenticatedContext('userB', { email: 'bob@campus.edu', email_verified: true })
    .firestore();
  const claimAdminDb = testEnv
    .authenticatedContext('claimAdmin', {
      email: 'safety@campus.edu',
      email_verified: true,
      admin: true,
    })
    .firestore();
  const dbAdminDb = testEnv
    .authenticatedContext('dbAdmin', { email: 'dbadmin@campus.edu', email_verified: true })
    .firestore();

  // 1. Claimant creates valid verification request (sealed/under_admin_review)
  await assertSucceeds(
    setDoc(doc(aliceDb, 'verificationRequests', 'ver-1'), {
      matchId: 'match-1',
      lostReportId: 'lost-1',
      foundReportId: 'found-1',
      claimantId: 'userA',
      finderId: 'userB',
      questions: ['What unique mark is near the hinge?'],
      answers: ['Blue geometric sticker and serial ending 789Q'],
      deterministicScore: 0,
      aiAssessment: 'Answers sealed and submitted for administrator verification.',
      recommendation: 'manual_review',
      status: 'under_admin_review',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // 2. Match participant Alice can notify finder Bob with valid relatedMatchId
  await assertSucceeds(
    setDoc(doc(aliceDb, 'notifications', 'notif-1'), {
      recipientId: 'userB',
      type: 'verification_requested',
      title: 'Ownership Claim Submitted',
      message: 'A claimant submitted answers for review.',
      relatedMatchId: 'match-1',
      dedupeKey: 'verif:ver-1:userB',
      read: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // 3. Both custom-claim admin and /admins/{uid} admin can read private report details & audit logs
  await assertSucceeds(getDoc(doc(claimAdminDb, 'foundReports', 'found-1', 'private', 'details')));
  await assertSucceeds(getDoc(doc(dbAdminDb, 'lostReports', 'lost-1', 'private', 'details')));

  // 4. Custom-claim admin approves verification and issues recovery record
  await assertSucceeds(
    updateDoc(doc(claimAdminDb, 'verificationRequests', 'ver-1'), {
      status: 'approved',
      reviewedBy: 'claimAdmin',
      reviewNote: 'Serial and sticker confirmed against private finder intake.',
      updatedAt: serverTimestamp(),
    })
  );
  await assertSucceeds(
    setDoc(doc(claimAdminDb, 'recoveryRecords', 'rec-1'), {
      matchId: 'match-1',
      lostReportId: 'lost-1',
      foundReportId: 'found-1',
      ownerId: 'userA',
      finderId: 'userB',
      verifiedByAdminId: 'claimAdmin',
      handoverLocation: 'Campus Safety Desk',
      handoverCode: 'RCV-482910',
      ownerConfirmed: false,
      finderConfirmed: false,
      status: 'scheduled',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // 5. Owner cannot unilaterally mark recovery completed, only ownerConfirmed
  await assertFails(
    updateDoc(doc(aliceDb, 'recoveryRecords', 'rec-1'), {
      ownerConfirmed: true,
      status: 'completed',
      updatedAt: serverTimestamp(),
    })
  );
  await assertSucceeds(
    updateDoc(doc(aliceDb, 'recoveryRecords', 'rec-1'), {
      ownerConfirmed: true,
      updatedAt: serverTimestamp(),
    })
  );
  await assertSucceeds(
    updateDoc(doc(bobDb, 'recoveryRecords', 'rec-1'), {
      finderConfirmed: true,
      updatedAt: serverTimestamp(),
    })
  );

  // 6. Admin finalizes recovery & writes immutable audit log (cannot be updated or deleted even by admin)
  await assertSucceeds(
    updateDoc(doc(claimAdminDb, 'recoveryRecords', 'rec-1'), {
      status: 'completed',
      updatedAt: serverTimestamp(),
    })
  );
  await assertSucceeds(
    setDoc(doc(claimAdminDb, 'auditLogs', 'audit-admin-1'), {
      actorId: 'claimAdmin',
      action: 'RECOVERY_COMPLETED',
      targetCollection: 'recoveryRecords',
      targetId: 'rec-1',
      summary: 'Authorized handover completed for match-1',
      createdAt: serverTimestamp(),
    })
  );
  await assertFails(
    updateDoc(doc(claimAdminDb, 'auditLogs', 'audit-admin-1'), {
      summary: 'Altered summary',
    })
  );
  await assertFails(deleteDoc(doc(claimAdminDb, 'auditLogs', 'audit-admin-1')));
});

// ---------------------------------------------------------------------------
// 6. Payload Builder Allowlist & Storage/Blueprint Consistency Checks
// ---------------------------------------------------------------------------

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

test('firebase-blueprint.json and storage.rules define expected collections and media safety constraints', () => {
  const requiredPaths = Object.keys(blueprint.firestore);
  assert.ok(requiredPaths.length >= 12);
  assert.match(storageRulesContent, /rules_version = '2';/);
  assert.match(storageRulesContent, /request\.auth\.token\.email_verified == true/);
  assert.match(storageRulesContent, /allow list:\s*if false;/);
  assert.match(storageRulesContent, /request\.resource\.size <= 5 \* 1024 \* 1024/);
});
