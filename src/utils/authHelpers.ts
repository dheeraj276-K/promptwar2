import type { User } from 'firebase/auth';

export interface MappedAuthError {
  code: string;
  message: string;
  shouldFallbackToRedirect: boolean;
  isUserCancellation: boolean;
}

export type GoogleSignInFlowResult =
  | { status: 'signed_in'; user: User }
  | { status: 'redirect_started' }
  | {
      status: 'error';
      code: string;
      message: string;
      isUserCancellation: boolean;
    };

export interface GoogleSignInDependencies {
  ensurePersistence?: () => void | Promise<void>;
  signInWithPopup: () => Promise<User>;
  signInWithRedirect: () => Promise<void>;
  getHostname?: () => string;
  getProjectId?: () => string;
  canAttemptRedirect?: () => boolean;
}

const KNOWN_AUTH_CODE_PATTERN = /auth\/[a-z0-9-]+/i;

export function validateFirebaseAuthConfig(config: {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
}): { valid: boolean; missingFields: string[] } {
  const missingFields: string[] = [];
  if (!config.apiKey?.trim()) missingFields.push('apiKey');
  if (!config.authDomain?.trim()) missingFields.push('authDomain');
  if (!config.projectId?.trim()) missingFields.push('projectId');
  return {
    valid: missingFields.length === 0,
    missingFields,
  };
}

export function buildUnauthorizedDomainHelp(hostname?: string, projectId?: string): string {
  const resolvedHost =
    hostname?.trim() ||
    (typeof window !== 'undefined' && window.location?.hostname ? window.location.hostname : '');
  const projectLabel = projectId?.trim() ? ` (project "${projectId.trim()}")` : '';

  if (!resolvedHost) {
    return `Google Sign-In is blocked because this domain is not listed under Firebase Console > Authentication > Settings > Authorized domains${projectLabel}.`;
  }

  if (resolvedHost === 'localhost' || resolvedHost === '127.0.0.1') {
    return `Google Sign-In is blocked on "${resolvedHost}" because it is not listed under Firebase Console > Authentication > Settings > Authorized domains${projectLabel}. Add "${resolvedHost}" there for local development.`;
  }

  if (resolvedHost.endsWith('.vercel.app') && resolvedHost !== 'promptwar-3.vercel.app') {
    return `Google Sign-In is blocked on Vercel preview domain "${resolvedHost}". Add "${resolvedHost}" under Firebase Console > Authentication > Settings > Authorized domains${projectLabel} (wildcards are not supported), or sign in from "promptwar-3.vercel.app".`;
  }

  return `Google Sign-In is blocked because "${resolvedHost}" is not authorized in Firebase Authentication${projectLabel}. Add "${resolvedHost}" under Firebase Console > Authentication > Settings > Authorized domains.`;
}

export function extractFirebaseAuthErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code.trim()) {
      return code.trim().toLowerCase();
    }
  }
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const match = message.match(KNOWN_AUTH_CODE_PATTERN);
  return match ? match[0].toLowerCase() : 'auth/unknown';
}

export function mapFirebaseAuthError(
  error: unknown,
  hostname?: string,
  projectId?: string
): MappedAuthError {
  const code = extractFirebaseAuthErrorCode(error);

  switch (code) {
    case 'auth/unauthorized-domain':
      return {
        code,
        message: buildUnauthorizedDomainHelp(hostname, projectId),
        shouldFallbackToRedirect: false,
        isUserCancellation: false,
      };
    case 'auth/popup-blocked':
      return {
        code,
        message:
          'Your browser blocked the Google Sign-In popup. Allow popups for this site or continue via redirect.',
        shouldFallbackToRedirect: true,
        isUserCancellation: false,
      };
    case 'auth/operation-not-supported-in-this-environment':
      return {
        code,
        message:
          'Popup sign-in is not supported in this browser environment. Redirecting to Google Sign-In...',
        shouldFallbackToRedirect: true,
        isUserCancellation: false,
      };
    case 'auth/popup-closed-by-user':
      return {
        code,
        message:
          'The Google Sign-In window closed before sign-in finished. Click Sign In with Google to try again.',
        shouldFallbackToRedirect: false,
        isUserCancellation: true,
      };
    case 'auth/cancelled-popup-request':
      return {
        code,
        message: 'A previous sign-in window was cancelled. Please click Sign In with Google again.',
        shouldFallbackToRedirect: false,
        isUserCancellation: true,
      };
    case 'auth/user-cancelled':
      return {
        code,
        message: 'Google account selection was cancelled before sign-in completed.',
        shouldFallbackToRedirect: false,
        isUserCancellation: true,
      };
    case 'auth/network-request-failed':
    case 'auth/timeout':
      return {
        code,
        message:
          'Network connection failed while reaching Google Sign-In. Check your connection and retry.',
        shouldFallbackToRedirect: false,
        isUserCancellation: false,
      };
    case 'auth/account-exists-with-different-credential':
      return {
        code,
        message: 'An account already exists with this email using a different sign-in provider.',
        shouldFallbackToRedirect: false,
        isUserCancellation: false,
      };
    case 'auth/user-disabled':
      return {
        code,
        message: 'This user account has been disabled. Contact a campus administrator.',
        shouldFallbackToRedirect: false,
        isUserCancellation: false,
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        message:
          'Google Sign-In is currently disabled in Firebase Authentication provider settings.',
        shouldFallbackToRedirect: false,
        isUserCancellation: false,
      };
    case 'auth/app-not-authorized':
    case 'auth/invalid-api-key':
      return {
        code,
        message:
          'Firebase client configuration is not authorized for Google Sign-In. Verify API key and project settings.',
        shouldFallbackToRedirect: false,
        isUserCancellation: false,
      };
    case 'auth/web-storage-unsupported':
      return {
        code,
        message:
          'Browser storage or third-party cookies are disabled. Enable cookies/storage and try signing in again.',
        shouldFallbackToRedirect: false,
        isUserCancellation: false,
      };
    case 'auth/too-many-requests':
      return {
        code,
        message: 'Too many sign-in attempts. Please wait a moment before trying again.',
        shouldFallbackToRedirect: false,
        isUserCancellation: false,
      };
    case 'auth/internal-error':
      return {
        code,
        message:
          'Google Sign-In encountered an internal configuration or network error. Verify OAuth client settings and try again.',
        shouldFallbackToRedirect: false,
        isUserCancellation: false,
      };
    default: {
      const rawMessage = error instanceof Error ? error.message.trim() : '';
      return {
        code,
        message: rawMessage || 'Google Sign-In could not be completed. Please try again.',
        shouldFallbackToRedirect: false,
        isUserCancellation: false,
      };
    }
  }
}

export function isTopLevelWindow(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.self === window.top;
  } catch {
    return false;
  }
}

export async function executeGoogleSignInFlow(
  deps: GoogleSignInDependencies
): Promise<GoogleSignInFlowResult> {
  const hostname = deps.getHostname ? deps.getHostname() : undefined;
  const projectId = deps.getProjectId ? deps.getProjectId() : undefined;

  if (deps.ensurePersistence) {
    try {
      void Promise.resolve(deps.ensurePersistence()).catch(() => {});
    } catch {
      // Persistence setup should never block an interactive sign-in attempt
    }
  }

  try {
    const user = await deps.signInWithPopup();
    return { status: 'signed_in', user };
  } catch (popupErr) {
    const mapped = mapFirebaseAuthError(popupErr, hostname, projectId);
    const allowRedirect = deps.canAttemptRedirect ? deps.canAttemptRedirect() : isTopLevelWindow();

    if (mapped.shouldFallbackToRedirect && allowRedirect) {
      try {
        await deps.signInWithRedirect();
        return { status: 'redirect_started' };
      } catch (redirectErr) {
        const mappedRedirect = mapFirebaseAuthError(redirectErr, hostname, projectId);
        return {
          status: 'error',
          code: mappedRedirect.code,
          message: mappedRedirect.message,
          isUserCancellation: mappedRedirect.isUserCancellation,
        };
      }
    }

    return {
      status: 'error',
      code: mapped.code,
      message: mapped.message,
      isUserCancellation: mapped.isUserCancellation,
    };
  }
}

export function resolveAuthorizedUserRole(params: {
  emailVerified: boolean;
  claims?: Record<string, unknown>;
  adminDocExists?: boolean;
}): 'student' | 'admin' {
  if (!params.emailVerified) {
    return 'student';
  }
  if (params.claims?.admin === true) {
    return 'admin';
  }
  if (params.adminDocExists === true) {
    return 'admin';
  }
  return 'student';
}
