import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  auth,
  getFirebaseProjectId,
  resolveGoogleRedirectSignIn,
  signInWithGoogle,
  signOutUser,
} from '../firebase';
import {
  AuditLog,
  ItemReport,
  MatchRecord,
  NotificationRecord,
  RecoveryRecord,
  ReportPrivateDetails,
  VerificationRequest,
} from '../types/domain';
import {
  createDemoMatches,
  DEMO_AUDIT_LOGS,
  DEMO_FOUND_REPORTS,
  DEMO_LOST_REPORTS,
  DEMO_NOTIFICATIONS,
  DEMO_PRIVATE_DETAILS,
  DEMO_RECOVERIES,
  DEMO_VERIFICATIONS,
} from '../data/demoSeed';
import {
  ensureUserProfile,
  fetchAuditLogs,
  fetchCampusReports,
  fetchRecoveryRecords,
  fetchUserMatches,
  fetchUserNotifications,
  fetchVerificationRequests,
} from '../services/firestoreService';
import { mapFirebaseAuthError } from '../utils/authHelpers';

export interface WorkspaceAuthOptions {
  showToast: (message: string) => void;
  onAuthenticatedEnter?: () => void;
  onSignedOut?: () => void;
}

export function useWorkspaceAuth({
  showToast,
  onAuthenticatedEnter,
  onSignedOut,
}: WorkspaceAuthOptions) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userRole, setUserRole] = useState<'student' | 'admin'>('student');
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [demoAdminActive, setDemoAdminActive] = useState(false);

  const [lostReports, setLostReports] = useState<ItemReport[]>(DEMO_LOST_REPORTS);
  const [foundReports, setFoundReports] = useState<ItemReport[]>(DEMO_FOUND_REPORTS);
  const [matches, setMatches] = useState<MatchRecord[]>(() => createDemoMatches());
  const [verifications, setVerifications] = useState<VerificationRequest[]>(DEMO_VERIFICATIONS);
  const [notifications, setNotifications] = useState<NotificationRecord[]>(DEMO_NOTIFICATIONS);
  const [recoveries, setRecoveries] = useState<RecoveryRecord[]>(DEMO_RECOVERIES);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(DEMO_AUDIT_LOGS);
  const [demoPrivateMap, setDemoPrivateMap] =
    useState<Record<string, ReportPrivateDetails>>(DEMO_PRIVATE_DETAILS);

  const signInInFlightRef = useRef(false);
  const showToastRef = useRef(showToast);
  const onAuthenticatedEnterRef = useRef(onAuthenticatedEnter);
  const onSignedOutRef = useRef(onSignedOut);

  useEffect(() => {
    showToastRef.current = showToast;
    onAuthenticatedEnterRef.current = onAuthenticatedEnter;
    onSignedOutRef.current = onSignedOut;
  }, [onAuthenticatedEnter, onSignedOut, showToast]);

  const resetToDemoSandbox = useCallback(() => {
    setUserRole('student');
    setLostReports(DEMO_LOST_REPORTS);
    setFoundReports(DEMO_FOUND_REPORTS);
    setMatches(createDemoMatches());
    setVerifications(DEMO_VERIFICATIONS);
    setNotifications(DEMO_NOTIFICATIONS);
    setRecoveries(DEMO_RECOVERIES);
    setAuditLogs(DEMO_AUDIT_LOGS);
    setDemoPrivateMap(DEMO_PRIVATE_DETAILS);
  }, []);

  const hydrateLiveData = useCallback(
    async (firebaseUser: User, role: 'student' | 'admin', isCurrent: () => boolean) => {
      try {
        const isAdmin = role === 'admin';
        const [liveLost, liveFound, liveMatches, liveNotifs, liveVerifs, liveRecs, liveAudits] =
          await Promise.all([
            fetchCampusReports('lost'),
            fetchCampusReports('found'),
            fetchUserMatches(firebaseUser.uid, isAdmin),
            fetchUserNotifications(firebaseUser.uid),
            fetchVerificationRequests(firebaseUser.uid, isAdmin),
            fetchRecoveryRecords(firebaseUser.uid, isAdmin),
            isAdmin ? fetchAuditLogs() : Promise.resolve([]),
          ]);

        if (!isCurrent()) return;
        setLostReports(liveLost);
        setFoundReports(liveFound);
        setMatches(liveMatches);
        setNotifications(liveNotifs);
        setVerifications(liveVerifs);
        setRecoveries(liveRecs);
        setAuditLogs(liveAudits);
      } catch (err) {
        if (!isCurrent()) return;
        showToastRef.current(
          err instanceof Error ? 'Loaded workspace with partial sync.' : 'Failed to sync Firestore.'
        );
      }
    },
    []
  );

  useEffect(() => {
    let isMounted = true;
    let authEventSeq = 0;

    void resolveGoogleRedirectSignIn().catch((err) => {
      if (!isMounted) return;
      const mapped = mapFirebaseAuthError(err, undefined, getFirebaseProjectId());
      if (!mapped.isUserCancellation) {
        setAuthError(mapped.message);
      }
    });

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      const seq = ++authEventSeq;
      const isCurrent = () => isMounted && seq === authEventSeq;
      if (!isMounted) return;

      setAuthReady(true);
      setUser(nextUser);
      if (nextUser) {
        setAuthError(null);
        onAuthenticatedEnterRef.current?.();
        let resolvedRole: 'student' | 'admin' = 'student';
        try {
          resolvedRole = await ensureUserProfile(nextUser);
          if (!isCurrent()) return;
          setUserRole(resolvedRole);
        } catch {
          if (!isCurrent()) return;
          setUserRole('student');
          showToastRef.current(
            'Signed in, but user profile sync encountered a permission or network issue.'
          );
        }
        await hydrateLiveData(nextUser, resolvedRole, isCurrent);
      } else {
        resetToDemoSandbox();
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [hydrateLiveData, resetToDemoSandbox]);

  const dismissAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const handleGoogleSignIn = useCallback(async () => {
    if (signInInFlightRef.current || auth.currentUser) {
      return;
    }
    signInInFlightRef.current = true;
    setAuthError(null);
    setIsSigningIn(true);

    try {
      const result = await signInWithGoogle();
      if (result.status === 'error') {
        setAuthError(result.message);
      } else if (result.status === 'redirect_started') {
        showToastRef.current('Redirecting to Google Sign-In...');
      }
    } catch (err) {
      const mapped = mapFirebaseAuthError(err, undefined, getFirebaseProjectId());
      setAuthError(mapped.message);
    } finally {
      signInInFlightRef.current = false;
      setIsSigningIn(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    try {
      await signOutUser();
      setAuthError(null);
      setDemoAdminActive(false);
      onSignedOutRef.current?.();
    } catch (err) {
      const mapped = mapFirebaseAuthError(err, undefined, getFirebaseProjectId());
      setAuthError(mapped.message);
    }
  }, []);

  return {
    user,
    authReady,
    userRole,
    isSigningIn,
    authError,
    dismissAuthError,
    demoAdminActive,
    setDemoAdminActive,
    handleGoogleSignIn,
    handleSignOut,
    lostReports,
    setLostReports,
    foundReports,
    setFoundReports,
    matches,
    setMatches,
    verifications,
    setVerifications,
    notifications,
    setNotifications,
    recoveries,
    setRecoveries,
    auditLogs,
    setAuditLogs,
    demoPrivateMap,
    setDemoPrivateMap,
  };
}
