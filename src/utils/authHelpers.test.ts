import test from 'node:test';
import assert from 'node:assert/strict';
import type { User } from 'firebase/auth';
import {
  buildUnauthorizedDomainHelp,
  executeGoogleSignInFlow,
  extractFirebaseAuthErrorCode,
  mapFirebaseAuthError,
  resolveAuthorizedUserRole,
  validateFirebaseAuthConfig,
} from './authHelpers';

function makeFakeUser(uid = 'uid-123'): User {
  return {
    uid,
    email: 'student@campus.edu',
    displayName: 'Campus Student',
    emailVerified: true,
  } as User;
}

test('extractFirebaseAuthErrorCode reads FirebaseError code and fallback error messages', () => {
  assert.equal(
    extractFirebaseAuthErrorCode({ code: 'auth/unauthorized-domain' }),
    'auth/unauthorized-domain'
  );
  assert.equal(
    extractFirebaseAuthErrorCode(new Error('Firebase: Error (auth/popup-closed-by-user).')),
    'auth/popup-closed-by-user'
  );
  assert.equal(extractFirebaseAuthErrorCode(new Error('Unexpected failure')), 'auth/unknown');
});

test('mapFirebaseAuthError classifies unauthorized-domain without redirect fallback', () => {
  const mapped = mapFirebaseAuthError(
    { code: 'auth/unauthorized-domain' },
    'promptwar-3.vercel.app',
    'elemental-pixel-4c43l'
  );
  assert.equal(mapped.code, 'auth/unauthorized-domain');
  assert.equal(mapped.shouldFallbackToRedirect, false);
  assert.equal(mapped.isUserCancellation, false);
  assert.match(mapped.message, /promptwar-3\.vercel\.app/);
  assert.match(mapped.message, /elemental-pixel-4c43l/);
  assert.match(mapped.message, /Authorized domains/);
});

test('validateFirebaseAuthConfig and buildUnauthorizedDomainHelp diagnose localhost and Vercel previews cleanly', () => {
  assert.deepEqual(
    validateFirebaseAuthConfig({
      apiKey: 'key',
      authDomain: 'demo.firebaseapp.com',
      projectId: 'demo',
    }),
    { valid: true, missingFields: [] }
  );
  assert.deepEqual(validateFirebaseAuthConfig({ apiKey: '', authDomain: 'a', projectId: '' }), {
    valid: false,
    missingFields: ['apiKey', 'projectId'],
  });

  const localhostMsg = buildUnauthorizedDomainHelp('localhost', 'elemental-pixel-4c43l');
  assert.match(localhostMsg, /"localhost"/);
  assert.match(localhostMsg, /local development/i);

  const previewMsg = buildUnauthorizedDomainHelp(
    'promptwar-3-git-main-team.vercel.app',
    'elemental-pixel-4c43l'
  );
  assert.match(previewMsg, /Vercel preview domain/);
  assert.match(previewMsg, /promptwar-3\.vercel\.app/);
});

test('mapFirebaseAuthError classifies popup-blocked for redirect fallback and user cancellations cleanly', () => {
  const blocked = mapFirebaseAuthError({ code: 'auth/popup-blocked' });
  assert.equal(blocked.shouldFallbackToRedirect, true);
  assert.equal(blocked.isUserCancellation, false);

  const closed = mapFirebaseAuthError({ code: 'auth/popup-closed-by-user' });
  assert.equal(closed.shouldFallbackToRedirect, false);
  assert.equal(closed.isUserCancellation, true);

  const cancelled = mapFirebaseAuthError({ code: 'auth/cancelled-popup-request' });
  assert.equal(cancelled.shouldFallbackToRedirect, false);
  assert.equal(cancelled.isUserCancellation, true);

  const network = mapFirebaseAuthError({ code: 'auth/network-request-failed' });
  assert.equal(network.shouldFallbackToRedirect, false);
  assert.match(network.message, /Network connection failed/i);

  const storageBlocked = mapFirebaseAuthError({ code: 'auth/web-storage-unsupported' });
  assert.equal(storageBlocked.shouldFallbackToRedirect, false);
  assert.match(storageBlocked.message, /cookies/i);

  const appNotAuthorized = mapFirebaseAuthError({ code: 'auth/app-not-authorized' });
  assert.equal(appNotAuthorized.shouldFallbackToRedirect, false);
  assert.match(appNotAuthorized.message, /API key and project settings/i);
});

test('executeGoogleSignInFlow signs in via popup immediately without awaiting persistence', async () => {
  const order: string[] = [];
  let redirectCalled = 0;
  const user = makeFakeUser('user-abc');

  const result = await executeGoogleSignInFlow({
    ensurePersistence: () =>
      new Promise<void>((resolve) => {
        setTimeout(() => {
          order.push('persistence');
          resolve();
        }, 10);
      }),
    signInWithPopup: async () => {
      order.push('popup');
      return user;
    },
    signInWithRedirect: async () => {
      redirectCalled += 1;
    },
  });

  assert.equal(order[0], 'popup');
  assert.equal(redirectCalled, 0);
  assert.deepEqual(result, { status: 'signed_in', user });
});

test('executeGoogleSignInFlow continues even if persistence throws and falls back to redirect only when popup is blocked', async () => {
  let redirectCalled = 0;

  const result = await executeGoogleSignInFlow({
    ensurePersistence: async () => {
      throw new Error('Storage disabled');
    },
    signInWithPopup: async () => {
      throw Object.assign(new Error('Firebase: Error (auth/popup-blocked).'), {
        code: 'auth/popup-blocked',
      });
    },
    signInWithRedirect: async () => {
      redirectCalled += 1;
    },
    canAttemptRedirect: () => true,
  });

  assert.equal(redirectCalled, 1);
  assert.deepEqual(result, { status: 'redirect_started' });
});

test('executeGoogleSignInFlow does NOT redirect on unauthorized-domain, popup-closed-by-user, or network failure', async () => {
  for (const code of [
    'auth/unauthorized-domain',
    'auth/popup-closed-by-user',
    'auth/cancelled-popup-request',
    'auth/network-request-failed',
  ]) {
    let redirectCalled = 0;
    const result = await executeGoogleSignInFlow({
      ensurePersistence: async () => {},
      signInWithPopup: async () => {
        throw Object.assign(new Error(`Firebase: Error (${code}).`), { code });
      },
      signInWithRedirect: async () => {
        redirectCalled += 1;
      },
      getHostname: () => 'promptwar-3.vercel.app',
      canAttemptRedirect: () => true,
    });

    assert.equal(redirectCalled, 0, `Redirect must not run for ${code}`);
    assert.equal(result.status, 'error');
    if (result.status === 'error') {
      assert.equal(result.code, code);
    }
  }
});

test('executeGoogleSignInFlow surfaces error cleanly when popup is blocked inside iframe where redirect cannot run', async () => {
  let redirectCalled = 0;
  const result = await executeGoogleSignInFlow({
    ensurePersistence: async () => {},
    signInWithPopup: async () => {
      throw Object.assign(new Error('Popup blocked'), { code: 'auth/popup-blocked' });
    },
    signInWithRedirect: async () => {
      redirectCalled += 1;
    },
    canAttemptRedirect: () => false,
  });

  assert.equal(redirectCalled, 0);
  assert.equal(result.status, 'error');
  if (result.status === 'error') {
    assert.equal(result.code, 'auth/popup-blocked');
  }
});

test('resolveAuthorizedUserRole enforces emailVerified, custom claims, and admin directory membership without email allowlists', () => {
  assert.equal(
    resolveAuthorizedUserRole({
      emailVerified: false,
      claims: { admin: true },
      adminDocExists: true,
    }),
    'student'
  );
  assert.equal(
    resolveAuthorizedUserRole({
      emailVerified: true,
      claims: { admin: true },
      adminDocExists: false,
    }),
    'admin'
  );
  assert.equal(
    resolveAuthorizedUserRole({
      emailVerified: true,
      claims: { admin: false },
      adminDocExists: true,
    }),
    'admin'
  );
  assert.equal(
    resolveAuthorizedUserRole({
      emailVerified: true,
      claims: { email: 'legacy-allowlist@campus.edu' },
      adminDocExists: false,
    }),
    'student'
  );
});
