import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../firebase-applet-config.json';
import {
  executeGoogleSignInFlow,
  validateFirebaseAuthConfig,
  type GoogleSignInFlowResult,
} from './utils/authHelpers';

const configCheck = validateFirebaseAuthConfig(firebaseConfig);
if (!configCheck.valid) {
  console.warn('Incomplete Firebase Auth configuration:', configCheck.missingFields);
}

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
auth.useDeviceLanguage();
export const storage = getStorage(app);

export function getFirebaseProjectId(): string {
  return firebaseConfig.projectId;
}

export function isStorageConfigured(): boolean {
  return Boolean(firebaseConfig.storageBucket && firebaseConfig.storageBucket.trim());
}

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

let persistenceConfigured = false;
export async function ensureAuthPersistence(): Promise<void> {
  if (persistenceConfigured) return;
  try {
    await setPersistence(auth, browserLocalPersistence);
    persistenceConfigured = true;
  } catch {
    // Allow Firebase default persistence when browser storage is restricted
  }
}

void ensureAuthPersistence();

let activeGoogleSignInPromise: Promise<GoogleSignInFlowResult> | null = null;

export async function signInWithGoogle(): Promise<GoogleSignInFlowResult> {
  if (auth.currentUser) {
    return { status: 'signed_in', user: auth.currentUser };
  }
  if (activeGoogleSignInPromise) {
    return activeGoogleSignInPromise;
  }

  activeGoogleSignInPromise = executeGoogleSignInFlow({
    ensurePersistence: ensureAuthPersistence,
    signInWithPopup: async () => {
      const result = await signInWithPopup(auth, googleProvider);
      return result.user;
    },
    signInWithRedirect: async () => {
      await signInWithRedirect(auth, googleProvider);
    },
    getHostname: () => (typeof window !== 'undefined' ? window.location.hostname : ''),
    getProjectId: () => firebaseConfig.projectId,
  })
    .then((flowResult) => {
      if (flowResult.status === 'error' && flowResult.code === 'auth/unauthorized-domain') {
        console.warn('Firebase Auth Unauthorized Domain:', {
          code: flowResult.code,
          hostname: typeof window !== 'undefined' ? window.location.hostname : '',
          origin: typeof window !== 'undefined' ? window.location.origin : '',
          authDomain: firebaseConfig.authDomain,
          projectId: firebaseConfig.projectId,
        });
      }
      return flowResult;
    })
    .finally(() => {
      activeGoogleSignInPromise = null;
    });

  return activeGoogleSignInPromise;
}

export async function resolveGoogleRedirectSignIn(): Promise<User | null> {
  const result = await getRedirectResult(auth);
  return result?.user ?? null;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionChecked = false;
export async function testConnection(): Promise<boolean> {
  if (connectionChecked) return true;
  connectionChecked = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    // Permission denied on /test/connection is expected and confirms live server connectivity
    return true;
  }
}

void testConnection();
