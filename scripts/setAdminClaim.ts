/**
 * Server-Side Admin Claim Provisioning Script
 *
 * Usage:
 *   npx tsx scripts/setAdminClaim.ts <userUid> [true|false]
 *
 * Supported Environments:
 *   1. Local Firebase Auth Emulator (`FIREBASE_AUTH_EMULATOR_HOST`, e.g. `127.0.0.1:9099`)
 *   2. User-owned Firebase project with explicit OAuth2 access token (`FIREBASE_ADMIN_ACCESS_TOKEN`)
 *      granted `roles/firebaseauth.admin`
 *
 * Security:
 *   - No hardcoded secrets or fake fallback success logs.
 *   - Admin custom claims (`{ admin: true }`) are cryptographically signed into the Firebase ID token.
 *   - Firestore rules enforce `request.auth.token.admin == true` or `/admins/{uid}` membership.
 */

import fs from 'node:fs';
import path from 'node:path';

function loadProjectId(): string {
  const fromEnv = process.env.FIREBASE_PROJECT_ID?.trim();
  if (fromEnv) return fromEnv;

  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (!fs.existsSync(configPath)) {
    throw new Error('firebase-applet-config.json not found and FIREBASE_PROJECT_ID is unset.');
  }
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
  if (!raw.projectId) {
    throw new Error('Missing projectId in firebase-applet-config.json.');
  }
  return raw.projectId;
}

async function main() {
  const targetUid = process.argv[2]?.trim();
  const grantArg = process.argv[3]?.trim();
  const shouldGrant = grantArg !== 'false';

  if (!targetUid || !/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
    console.error('Usage: npx tsx scripts/setAdminClaim.ts <userUid> [true|false]');
    process.exit(1);
  }

  const projectId = loadProjectId();
  const emulatorHost = process.env.FIREBASE_AUTH_EMULATOR_HOST?.trim();
  const accessToken = process.env.FIREBASE_ADMIN_ACCESS_TOKEN?.trim();

  if (!emulatorHost && !accessToken) {
    console.error(
      'Missing credentials: set FIREBASE_AUTH_EMULATOR_HOST for local emulator testing or ' +
        'FIREBASE_ADMIN_ACCESS_TOKEN (with firebaseauth.admin permission) for a user-owned Firebase project. ' +
        'On Google-hosted Starter Tier projects without IAM, add trusted admin UIDs to /admins/{uid} via the Firebase Console.'
    );
    process.exit(1);
  }

  const baseUrl = emulatorHost
    ? `http://${emulatorHost.replace(/^https?:\/\//, '')}/identitytoolkit.googleapis.com/v1`
    : 'https://identitytoolkit.googleapis.com/v1';

  const endpoint = `${baseUrl}/projects/${encodeURIComponent(projectId)}/accounts:update`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${accessToken || 'owner'}`,
  };

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      localId: targetUid,
      customAttributes: JSON.stringify({ admin: shouldGrant }),
    }),
  });

  const payload = (await resp.json().catch(() => ({}))) as {
    localId?: string;
    error?: { message?: string };
  };

  if (!resp.ok) {
    throw new Error(payload.error?.message || `Identity Toolkit API returned HTTP ${resp.status}`);
  }

  console.log(
    `Updated admin custom claim ({ admin: ${shouldGrant} }) for UID [${payload.localId || targetUid}] on project [${projectId}].`
  );
  console.log('User must call user.getIdToken(true) to refresh claims in their active session.');
}

main().catch((err) => {
  console.error('Failed to set admin claim:', err instanceof Error ? err.message : err);
  process.exit(1);
});
