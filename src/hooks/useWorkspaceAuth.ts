import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, signInWithGoogle, signOutUser } from '../firebase';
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
    async (firebaseUser: User, role: 'student' | 'admin') => {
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

        setLostReports(liveLost);
        setFoundReports(liveFound);
        setMatches(liveMatches);
        setNotifications(liveNotifs);
        setVerifications(liveVerifs);
        setRecoveries(liveRecs);
        setAuditLogs(liveAudits);
      } catch (err) {
        showToast(
          err instanceof Error ? 'Loaded workspace with partial sync.' : 'Failed to sync Firestore.'
        );
      }
    },
    [showToast]
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        try {
          const role = await ensureUserProfile(nextUser);
          setUserRole(role);
          await hydrateLiveData(nextUser, role);
          onAuthenticatedEnter?.();
        } catch {
          setUserRole('student');
        }
      } else {
        resetToDemoSandbox();
      }
    });
    return () => unsubscribe();
  }, [hydrateLiveData, onAuthenticatedEnter, resetToDemoSandbox]);

  const handleGoogleSignIn = useCallback(async () => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Google Sign-In was cancelled or blocked by the browser.'
      );
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    await signOutUser();
    setDemoAdminActive(false);
    onSignedOut?.();
  }, [onSignedOut]);

  return {
    user,
    userRole,
    isSigningIn,
    authError,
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
