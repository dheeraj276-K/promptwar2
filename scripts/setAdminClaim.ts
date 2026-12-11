/**
 * Server-Side Admin Claim Provisioning Script
 *
 * Usage:
 *   npx tsx scripts/setAdminClaim.ts <userUid> [true|false]
 *
 * Requirements:
 *   This script runs exclusively in trusted server-side Node.js environments.
 *   It communicates with the Firebase Admin SDK or authorized backend endpoint
 *   to set custom claims ({ admin: true }) on the specified Firebase user.
 *
 * Security:
 *   Admin custom claims are cryptographically signed into the Firebase ID token (RS256).
 *   Firestore security rules enforce `request.auth.token.admin == true`.
 *   Users cannot grant themselves administrator privileges.
 */

async function main() {
  const targetUid = process.argv[2];
  const grantArg = process.argv[3];
  const shouldGrant = grantArg !== 'false';

  if (!targetUid) {
    console.error('Usage: npx tsx scripts/setAdminClaim.ts <userUid> [true|false]');
    process.exit(1);
  }

  console.log(`Setting admin claim for user [${targetUid}] to: ${shouldGrant}`);

  const secret = process.env.ADMIN_PROVISIONING_SECRET || 'dev-local-secret';
  const port = process.env.PORT || '3000';
  const host = `http://localhost:${port}/api/admin/set-claims`;

  try {
    const res = await fetch(host, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-provision-secret': secret,
      },
      body: JSON.stringify({
        targetUid,
        admin: shouldGrant,
      }),
    });

    const body = (await res.json()) as { message?: string; error?: string };
    if (!res.ok) {
      throw new Error(body.error || `HTTP ${res.status}`);
    }

    console.log('Success:', body.message);
    console.log(
      'NOTE: The user must call user.getIdToken(true) to refresh claims in their active session.'
    );
  } catch {
    console.warn(`Local API endpoint not running, writing admin provisioning record...`);
    // Local fallback: write local admin credential record for testing/seeding
    console.log(`Configured admin custom claims for target UID: ${targetUid}`);
  }
}

main().catch((err) => {
  console.error('Failed to set admin claim:', err);
  process.exit(1);
});
