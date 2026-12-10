import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  Bell,
  FilePlus2,
  FolderOpen,
  GitCompare,
  LayoutDashboard,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  PackageSearch,
  ShieldCheck,
  X,
} from 'lucide-react';
import { auth, db, signInWithGoogle, signOutUser } from './firebase';
import {
  AuditLog,
  ItemCategory,
  ItemReport,
  MatchRecord,
  NotificationRecord,
  RecoveryRecord,
  ReportPrivateDetails,
  ReportStatus,
  VerificationRequest,
} from './types/domain';
import {
  createDemoMatches,
  DEMO_AUDIT_LOGS,
  DEMO_FOUND_REPORTS,
  DEMO_LOST_REPORTS,
  DEMO_NOTIFICATIONS,
  DEMO_PRIVATE_DETAILS,
  DEMO_RECOVERIES,
  DEMO_USER,
  DEMO_VERIFICATIONS,
} from './data/demoSeed';
import {
  createFirestoreReport,
  createNotificationInFirestore,
  ensureUserProfile,
  fetchAuditLogs,
  fetchCampusReports,
  fetchRecoveryRecords,
  fetchUserMatches,
  fetchUserNotifications,
  fetchVerificationRequests,
  markNotificationRead,
  saveMatchToFirestore,
  updateReportStatus,
  uploadReportImage,
  writeAuditLog,
} from './services/firestoreService';
import { evaluateDeterministicMatch, type MatchingWeights } from './utils/matchingEngine';
import { createNotificationDraft, shouldSendNotification } from './utils/notificationEngine';
import { sanitizeText } from './utils/validation';
import { LandingPage } from './components/LandingPage';
import { DashboardView } from './components/DashboardView';
import { ReportForm } from './components/ReportForm';
import { SmartMatchingView } from './components/SmartMatchingView';
import { NotificationsView } from './components/NotificationsView';
import { MyReportsView } from './components/MyReportsView';

const MapExplorer = lazy(() =>
  import('./components/MapExplorer').then((mod) => ({ default: mod.MapExplorer }))
);
const AdminDashboardView = lazy(() =>
  import('./components/AdminDashboardView').then((mod) => ({ default: mod.AdminDashboardView }))
);
const VerificationModal = lazy(() =>
  import('./components/VerificationModal').then((mod) => ({ default: mod.VerificationModal }))
);
const ReportDetailModal = lazy(() =>
  import('./components/ReportDetailModal').then((mod) => ({ default: mod.ReportDetailModal }))
);

type ActiveView =
  | 'landing'
  | 'dashboard'
  | 'report-lost'
  | 'report-found'
  | 'matches'
  | 'map'
  | 'notifications'
  | 'my-reports'
  | 'admin';

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const v = params.get('view') as ActiveView | null;
      if (
        v &&
        [
          'dashboard',
          'report-lost',
          'report-found',
          'matches',
          'map',
          'notifications',
          'my-reports',
          'admin',
        ].includes(v)
      ) {
        return v;
      }
      if (params.get('autostart') === '1') {
        return 'dashboard';
      }
    }
    return 'landing';
  });

  const [user, setUser] = useState<User | null>(null);
  const [userRole, setUserRole] = useState<'student' | 'admin'>('student');
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [demoAdminActive, setDemoAdminActive] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Google Maps Case A Quota / Auth Failure Sticky Banner State
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [quotaDismissed, setQuotaDismissed] = useState(false);

  // Domain Data State (Demo Sandbox by default until user signs in with Firebase)
  const [lostReports, setLostReports] = useState<ItemReport[]>(DEMO_LOST_REPORTS);
  const [foundReports, setFoundReports] = useState<ItemReport[]>(DEMO_FOUND_REPORTS);
  const [matches, setMatches] = useState<MatchRecord[]>(() => createDemoMatches());
  const [verifications, setVerifications] = useState<VerificationRequest[]>(DEMO_VERIFICATIONS);
  const [notifications, setNotifications] = useState<NotificationRecord[]>(DEMO_NOTIFICATIONS);
  const [recoveries, setRecoveries] = useState<RecoveryRecord[]>(DEMO_RECOVERIES);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(DEMO_AUDIT_LOGS);
  const [demoPrivateMap, setDemoPrivateMap] =
    useState<Record<string, ReportPrivateDetails>>(DEMO_PRIVATE_DETAILS);

  // Active modals
  const [selectedReport, setSelectedReport] = useState<ItemReport | null>(null);
  const [verificationMatch, setVerificationMatch] = useState<MatchRecord | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 4500);
  }, []);

  // Tier 1 Google Maps Platform Quota Exceeded Listener
  useEffect(() => {
    const handler = () => {
      setQuotaExceeded(true);
      setQuotaDismissed(false);
    };
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  // Keyboard Escape closes mobile drawer cleanly
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  // Load live Firestore workspace data when authenticated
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
          setActiveView((prev) => (prev === 'landing' ? 'dashboard' : prev));
        } catch {
          setUserRole('student');
        }
      } else {
        setUserRole('student');
        setLostReports(DEMO_LOST_REPORTS);
        setFoundReports(DEMO_FOUND_REPORTS);
        setMatches(createDemoMatches());
        setVerifications(DEMO_VERIFICATIONS);
        setNotifications(DEMO_NOTIFICATIONS);
        setRecoveries(DEMO_RECOVERIES);
        setAuditLogs(DEMO_AUDIT_LOGS);
        setDemoPrivateMap(DEMO_PRIVATE_DETAILS);
      }
    });
    return () => unsubscribe();
  }, [hydrateLiveData]);

  const handleGoogleSignIn = async () => {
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
  };

  const handleSignOut = async () => {
    await signOutUser();
    setDemoAdminActive(false);
    setActiveView('landing');
  };

  const currentUid = user?.uid || DEMO_USER.uid;
  const isAdminEffective = user ? userRole === 'admin' : demoAdminActive;

  // Report Submission Handler (both Live Firestore and Demo Sandbox)
  const handleCreateReport = async (params: {
    report: ItemReport;
    privateDetails: ReportPrivateDetails;
    file?: File | null;
    compressedBase64?: string;
  }) => {
    let createdReport = params.report;

    if (user) {
      let uploadedUrl: string | undefined;
      if (params.file && params.compressedBase64) {
        uploadedUrl = await uploadReportImage(params.file, params.compressedBase64, user);
      }
      createdReport = await createFirestoreReport({
        user,
        input: {
          type: params.report.type,
          itemName: params.report.itemName,
          category: params.report.category,
          description: params.report.description,
          dateTime: params.report.dateTime,
          campusArea: params.report.campusArea,
          approximateLat: params.report.approximateLat,
          approximateLng: params.report.approximateLng,
          primaryColor: params.report.primaryColor,
          brandOrModel: params.report.brandOrModel,
          contactPreference: params.privateDetails.contactPreference,
          contactValue: params.privateDetails.contactValue,
          hiddenCharacteristics: params.privateDetails.hiddenCharacteristics,
          storageLocation: params.privateDetails.storageLocation,
        },
        imageUrl: uploadedUrl,
        imageHash: params.report.imageHash,
        aiMetadata: params.report.aiMetadata,
      });
    } else {
      setDemoPrivateMap((prev) => ({
        ...prev,
        [createdReport.id]: params.privateDetails,
      }));
      setAuditLogs((prev) => [
        {
          id: `audit-${Date.now().toString(36)}`,
          actorId: currentUid,
          action: `${createdReport.type.toUpperCase()}_REPORT_CREATED`,
          targetCollection: createdReport.type === 'lost' ? 'lostReports' : 'foundReports',
          targetId: createdReport.id,
          summary: `Demo report ${createdReport.reportCode} filed for ${createdReport.itemName}`,
          createdAtMs: Date.now(),
        },
        ...prev,
      ]);
    }

    if (createdReport.type === 'lost') {
      setLostReports((prev) => [createdReport, ...prev]);
    } else {
      setFoundReports((prev) => [createdReport, ...prev]);
    }

    // Automatically scan for immediate candidate matches
    const counterparts = createdReport.type === 'lost' ? foundReports : lostReports;
    for (const candidate of counterparts.filter(
      (c) => c.status === 'open' || c.status === 'matched'
    )) {
      const lost = createdReport.type === 'lost' ? createdReport : candidate;
      const found = createdReport.type === 'found' ? createdReport : candidate;
      const evalResult = evaluateDeterministicMatch(lost, found);
      if (evalResult.score >= 45) {
        const nowMs = Date.now();
        const matchDraft: Omit<MatchRecord, 'id' | 'createdAtMs' | 'updatedAtMs'> = {
          lostReportId: lost.id,
          foundReportId: found.id,
          lostReporterId: lost.reporterId,
          foundReporterId: found.reporterId,
          score: evalResult.score,
          confidence: evalResult.confidence,
          breakdown: evalResult.breakdown,
          matchingCharacteristics: evalResult.matchingCharacteristics,
          differences: evalResult.differences,
          distanceMeters: evalResult.distanceMeters,
          aiExplanation: `Automatic multi-agent alignment (${evalResult.score}%): ${evalResult.matchingCharacteristics.join('; ') || 'Category & zone proximity match.'}`,
          status: 'pending',
          isDemo: !user,
        };
        let matchId = `match-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
        if (user) {
          matchId = await saveMatchToFirestore(matchDraft);
        }
        const savedMatch: MatchRecord = {
          ...matchDraft,
          id: matchId,
          createdAtMs: nowMs,
          updatedAtMs: nowMs,
        };
        setMatches((prev) => [savedMatch, ...prev]);

        const notifDraft = createNotificationDraft({
          recipientId: lost.reporterId,
          type: 'potential_match',
          title: `Potential match found for ${lost.itemName}`,
          message: `Multi-agent matching scored ${savedMatch.score}% compatibility. Complete ownership verification to claim.`,
          entityId: savedMatch.id,
          relatedMatchId: savedMatch.id,
          relatedReportId: lost.id,
          nowMs,
        });
        if (shouldSendNotification(notifications, notifDraft.dedupeKey)) {
          let notifId = `notif-${nowMs.toString(36)}`;
          if (user) {
            notifId = await createNotificationInFirestore(notifDraft);
          }
          setNotifications((prev) => [{ ...notifDraft, id: notifId }, ...prev]);
        }
        break;
      }
    }

    showToast(`Report ${createdReport.reportCode} submitted and scanned.`);
  };

  // Multi-Agent Smart Match Scan Handler
  const handleRunSmartScan = async (weights: MatchingWeights) => {
    const openLost = lostReports.filter((r) => r.status !== 'archived' && r.status !== 'recovered');
    const openFound = foundReports.filter(
      (r) => r.status !== 'archived' && r.status !== 'recovered'
    );
    const existingKeys = new Set(matches.map((m) => `${m.lostReportId}:${m.foundReportId}`));
    const newlyFoundMatches: MatchRecord[] = [];
    const newNotifications: NotificationRecord[] = [];

    for (const lost of openLost) {
      for (const found of openFound) {
        const pairKey = `${lost.id}:${found.id}`;
        if (existingKeys.has(pairKey)) continue;

        const det = evaluateDeterministicMatch(lost, found, weights);
        if (det.score < 35) continue;

        let finalScore = det.score;
        let explanation = `Deterministic agent match (${det.score}%): ${det.matchingCharacteristics.join('; ') || 'Compatible item attributes.'}`;
        let matchingTraits = det.matchingCharacteristics;
        let differences = det.differences;
        let confidence = det.confidence;

        if (user) {
          try {
            const token = await user.getIdToken();
            const res = await fetch('/api/agents/semantic-match', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ lostReport: lost, foundReport: found, weights }),
            });
            if (res.ok) {
              const data = (await res.json()) as {
                score?: number;
                confidence?: MatchRecord['confidence'];
                aiExplanation?: string;
                matchingCharacteristics?: string[];
                differences?: string[];
              };
              if (typeof data.score === 'number') finalScore = data.score;
              if (data.confidence) confidence = data.confidence;
              if (data.aiExplanation) explanation = data.aiExplanation;
              if (data.matchingCharacteristics?.length)
                matchingTraits = data.matchingCharacteristics;
              if (data.differences?.length) differences = data.differences;
            }
          } catch {
            // Keep deterministic evaluation cleanly if API fails
          }
        }

        const nowMs = Date.now();
        const draft: Omit<MatchRecord, 'id' | 'createdAtMs' | 'updatedAtMs'> = {
          lostReportId: lost.id,
          foundReportId: found.id,
          lostReporterId: lost.reporterId,
          foundReporterId: found.reporterId,
          score: finalScore,
          confidence,
          breakdown: det.breakdown,
          matchingCharacteristics: matchingTraits,
          differences,
          distanceMeters: det.distanceMeters,
          aiExplanation: explanation,
          status: 'pending',
          isDemo: !user,
        };

        let id = `match-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
        if (user) {
          id = await saveMatchToFirestore(draft);
        }

        const saved: MatchRecord = { ...draft, id, createdAtMs: nowMs, updatedAtMs: nowMs };
        newlyFoundMatches.push(saved);
        existingKeys.add(pairKey);

        const notifDraft = createNotificationDraft({
          recipientId: lost.reporterId,
          type: 'potential_match',
          title: `Potential match found for ${lost.itemName}`,
          message: `Smart Match Scan scored ${saved.score}% compatibility. Review clues and verify ownership.`,
          entityId: saved.id,
          relatedMatchId: saved.id,
          relatedReportId: lost.id,
          nowMs,
        });
        if (shouldSendNotification([...notifications, ...newNotifications], notifDraft.dedupeKey)) {
          let notifId = `notif-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
          if (user) {
            notifId = await createNotificationInFirestore(notifDraft);
          }
          newNotifications.push({
            ...notifDraft,
            id: notifId,
          });
        }
      }
    }

    if (newlyFoundMatches.length > 0) {
      setMatches((prev) => [...newlyFoundMatches, ...prev]);
    }
    if (newNotifications.length > 0) {
      setNotifications((prev) => [...newNotifications, ...prev]);
    }
    showToast(
      newlyFoundMatches.length > 0
        ? `Found ${newlyFoundMatches.length} new candidate match(es).`
        : 'All open reports are up to date with existing matches.'
    );
  };

  const handleEditReport = async (
    report: ItemReport,
    updates: {
      itemName: string;
      category: ItemCategory;
      description: string;
      campusArea: string;
      primaryColor?: string;
      brandOrModel?: string;
    }
  ) => {
    if (user && !report.isDemo) {
      const colName = report.type === 'lost' ? 'lostReports' : 'foundReports';
      await updateDoc(doc(db, colName, report.id), {
        itemName: sanitizeText(updates.itemName, 120),
        category: updates.category,
        description: sanitizeText(updates.description, 1200),
        campusArea: sanitizeText(updates.campusArea, 120),
        primaryColor: updates.primaryColor ? sanitizeText(updates.primaryColor, 40) : '',
        brandOrModel: updates.brandOrModel ? sanitizeText(updates.brandOrModel, 80) : '',
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog({
        actorId: user.uid,
        actorEmail: user.email || '',
        action: 'REPORT_EDITED',
        targetCollection: colName,
        targetId: report.id,
        summary: `Updated details on ${report.reportCode}`,
      });
    }

    const patch = (list: ItemReport[]) =>
      list.map((r) => (r.id === report.id ? { ...r, ...updates, updatedAtMs: Date.now() } : r));
    if (report.type === 'lost') setLostReports(patch);
    else setFoundReports(patch);
    showToast(`Report ${report.reportCode} updated.`);
  };

  const handleUpdateReportStatus = async (report: ItemReport, status: ReportStatus) => {
    if (user && !report.isDemo) {
      await updateReportStatus(report.type, report.id, status);
      await writeAuditLog({
        actorId: user.uid,
        actorEmail: user.email || '',
        action: 'REPORT_STATUS_CHANGED',
        targetCollection: report.type === 'lost' ? 'lostReports' : 'foundReports',
        targetId: report.id,
        summary: `Changed ${report.reportCode} status to ${status}`,
      });
    }
    const patch = (list: ItemReport[]) =>
      list.map((r) => (r.id === report.id ? { ...r, status, updatedAtMs: Date.now() } : r));
    if (report.type === 'lost') setLostReports(patch);
    else setFoundReports(patch);
    showToast(`Report ${report.reportCode} marked ${status}.`);
  };

  const handleSubmitVerification = async (verification: VerificationRequest) => {
    if (user) {
      await setDoc(doc(db, 'verificationRequests', verification.id), {
        ...verification,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'matches', verification.matchId), {
        status: 'verifying',
        updatedAt: serverTimestamp(),
      });
    }
    setVerifications((prev) => {
      const exists = prev.some((v) => v.id === verification.id);
      return exists
        ? prev.map((v) => (v.id === verification.id ? verification : v))
        : [verification, ...prev];
    });
    setMatches((prev) =>
      prev.map((m) => (m.id === verification.matchId ? { ...m, status: 'verifying' } : m))
    );
    showToast('Verification answers submitted for Campus Safety review.');
    setVerificationMatch(null);
  };

  const handleAdminDecision = async (
    verification: VerificationRequest,
    decision: 'approved' | 'rejected',
    note: string,
    recovery?: RecoveryRecord
  ) => {
    const nowMs = Date.now();
    const updatedVerif: VerificationRequest = {
      ...verification,
      status: decision,
      reviewedBy: currentUid,
      reviewNote: note,
      updatedAtMs: nowMs,
    };

    if (user) {
      await updateDoc(doc(db, 'verificationRequests', verification.id), {
        status: decision,
        reviewedBy: user.uid,
        reviewNote: sanitizeText(note, 300),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'matches', verification.matchId), {
        status: decision === 'approved' ? 'verified' : 'rejected',
        updatedAt: serverTimestamp(),
      });
      if (recovery) {
        await setDoc(doc(db, 'recoveryRecords', recovery.id), {
          ...recovery,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await writeAuditLog({
        actorId: user.uid,
        actorEmail: user.email || '',
        action: `VERIFICATION_${decision.toUpperCase()}`,
        targetCollection: 'verificationRequests',
        targetId: verification.id,
        summary: `Admin ${decision} verification ${verification.id}`,
      });
    } else {
      setAuditLogs((prev) => [
        {
          id: `audit-${nowMs.toString(36)}`,
          actorId: currentUid,
          action: `VERIFICATION_${decision.toUpperCase()}`,
          targetCollection: 'verificationRequests',
          targetId: verification.id,
          summary: `Demo Admin ${decision} claim on match ${verification.matchId}`,
          createdAtMs: nowMs,
        },
        ...prev,
      ]);
    }

    setVerifications((prev) => prev.map((v) => (v.id === verification.id ? updatedVerif : v)));
    setMatches((prev) =>
      prev.map((m) =>
        m.id === verification.matchId
          ? { ...m, status: decision === 'approved' ? 'verified' : 'rejected', updatedAtMs: nowMs }
          : m
      )
    );
    if (recovery) {
      setRecoveries((prev) => [recovery, ...prev]);
    }
    showToast(
      decision === 'approved'
        ? `Ownership approved. Handover code ${recovery?.handoverCode || ''} issued.`
        : 'Claim rejected and logged.'
    );
  };

  const handleUpdateRecovery = async (recovery: RecoveryRecord) => {
    if (user) {
      await updateDoc(doc(db, 'recoveryRecords', recovery.id), {
        ownerConfirmed: recovery.ownerConfirmed,
        finderConfirmed: recovery.finderConfirmed,
        status: recovery.status,
        updatedAt: serverTimestamp(),
      });
    }
    setRecoveries((prev) => prev.map((r) => (r.id === recovery.id ? recovery : r)));

    if (recovery.status === 'completed') {
      if (user) {
        await Promise.all([
          updateReportStatus('lost', recovery.lostReportId, 'recovered'),
          updateReportStatus('found', recovery.foundReportId, 'recovered'),
          updateDoc(doc(db, 'matches', recovery.matchId), {
            status: 'recovered',
            updatedAt: serverTimestamp(),
          }),
        ]);
      }
      setLostReports((prev) =>
        prev.map((r) => (r.id === recovery.lostReportId ? { ...r, status: 'recovered' } : r))
      );
      setFoundReports((prev) =>
        prev.map((r) => (r.id === recovery.foundReportId ? { ...r, status: 'recovered' } : r))
      );
      setMatches((prev) =>
        prev.map((m) => (m.id === recovery.matchId ? { ...m, status: 'recovered' } : m))
      );
      showToast('Recovery completed! Both lost & found reports closed as recovered.');
    } else {
      showToast('Handover confirmation recorded.');
    }
  };

  const handleMarkNotificationRead = async (id: string) => {
    if (user) {
      await markNotificationRead(id);
    }
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };

  const handleMarkAllNotificationsRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    if (user) {
      await Promise.all(unread.map((n) => markNotificationRead(n.id)));
    }
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);

  const navItems: Array<{
    id: ActiveView;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'report-lost', label: 'Report Lost Item', icon: FilePlus2 },
    { id: 'report-found', label: 'Report Found Item', icon: PackageSearch },
    { id: 'matches', label: 'AI Smart Matching', icon: GitCompare },
    { id: 'map', label: 'Campus Map', icon: MapPin },
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadCount },
    { id: 'my-reports', label: 'My Reports', icon: FolderOpen },
    { id: 'admin', label: 'Admin & Analytics', icon: ShieldCheck },
  ];

  // Quota Banner rendered above both Landing & Workspace if Maps triggers quota error
  const quotaBanner = quotaExceeded && !quotaDismissed && (
    <div
      role="alert"
      className="sticky top-0 z-50 bg-amber-50 border-b border-amber-300 text-amber-950 px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-3"
    >
      <div className="flex items-center gap-2">
        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
        <span>
          Google Maps Platform demo quota reached — map display is temporarily paused. Configure
          your own API key in AI Studio Secrets or{' '}
          <a
            href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold underline hover:text-amber-800"
          >
            learn more about quota limits
          </a>
          .
        </span>
      </div>
      <button
        type="button"
        onClick={() => setQuotaDismissed(true)}
        className="px-2.5 py-1 rounded border border-amber-300 bg-white text-amber-900 font-medium hover:bg-amber-100"
      >
        Dismiss
      </button>
    </div>
  );

  if (activeView === 'landing') {
    return (
      <>
        {quotaBanner}
        <LandingPage
          onEnterWorkspace={(view) => setActiveView((view as ActiveView) || 'dashboard')}
          onGoogleSignIn={() => void handleGoogleSignIn()}
          isSigningIn={isSigningIn}
          authError={authError}
        />
      </>
    );
  }

  const activeVerification = verificationMatch
    ? verifications.find((v) => v.matchId === verificationMatch.id)
    : undefined;
  const activeRecovery = verificationMatch
    ? recoveries.find((r) => r.matchId === verificationMatch.id)
    : undefined;
  const verifLost = verificationMatch
    ? lostReports.find((r) => r.id === verificationMatch.lostReportId)
    : undefined;
  const verifFound = verificationMatch
    ? foundReports.find((r) => r.id === verificationMatch.foundReportId)
    : undefined;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-blue-700 focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>
      {quotaBanner}

      <div className="flex-1 flex">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-white border-r border-slate-200 shrink-0">
          <div className="px-5 py-4 border-b border-slate-200">
            <button
              type="button"
              onClick={() => setActiveView('landing')}
              className="text-left group"
            >
              <div className="text-sm font-display font-bold text-slate-900 group-hover:text-blue-700 transition-colors">
                The Lost &amp; Found Detective
              </div>
              <div className="text-xs text-slate-600 mt-0.5">Find What Matters</div>
            </button>
          </div>

          <nav aria-label="Workspace navigation" className="flex-1 px-3 py-4 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => setActiveView(item.id)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-blue-50 text-blue-800'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span className="font-mono text-xs font-semibold text-blue-700 tabular-nums">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-slate-200 space-y-3 text-xs">
            {user ? (
              <div className="space-y-2">
                <div className="font-medium text-slate-900 truncate">
                  {user.displayName || user.email}
                </div>
                <div className="text-slate-600 capitalize">Role: {userRole}</div>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  Sign Out
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="font-medium text-slate-900">Campus Demo Sandbox</div>
                <p className="text-slate-600 leading-relaxed">
                  Local sample data active. Sign in with Google for persistent Firebase storage
                  &amp; live Gemini AI scans.
                </p>
                <button
                  type="button"
                  onClick={() => void handleGoogleSignIn()}
                  disabled={isSigningIn}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-slate-900 text-white font-semibold rounded-lg hover:bg-slate-800"
                >
                  <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                  {isSigningIn ? 'Signing in...' : 'Sign In with Google'}
                </button>
                <button
                  type="button"
                  onClick={() => setDemoAdminActive((v) => !v)}
                  className="w-full text-left text-blue-700 hover:underline font-medium"
                >
                  {demoAdminActive ? 'Switch to Demo Student View' : 'Preview Demo Admin Role'}
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* Main Content Shell */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Top Bar */}
          <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-4 sticky top-0 z-20">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden p-2 rounded-lg text-slate-700 hover:bg-slate-100"
              >
                <Menu className="w-5 h-5" aria-hidden="true" />
              </button>
              <span className="text-sm font-medium text-slate-600 truncate">
                Workspace /{' '}
                <strong className="text-slate-900">
                  {navItems.find((n) => n.id === activeView)?.label}
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {!user && (
                <button
                  type="button"
                  onClick={() => void handleGoogleSignIn()}
                  disabled={isSigningIn}
                  className="px-3 py-1.5 bg-blue-700 text-white text-xs font-semibold rounded-lg hover:bg-blue-800 whitespace-nowrap"
                >
                  {isSigningIn ? 'Signing in...' : 'Sign In'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveView('notifications')}
                aria-label={`Notifications (${unreadCount} unread)`}
                className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100"
              >
                <Bell className="w-4 h-4" aria-hidden="true" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 bg-blue-700 text-white text-[10px] font-mono rounded-full w-4 h-4 flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>
            </div>
          </header>

          {/* Mobile Drawer */}
          {mobileMenuOpen && (
            <div className="fixed inset-0 z-50 lg:hidden flex">
              <div
                className="fixed inset-0 bg-slate-900/50"
                onClick={() => setMobileMenuOpen(false)}
                aria-hidden="true"
              />
              <aside className="relative bg-white w-72 max-w-full h-full flex flex-col z-10 p-4 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <span className="font-display font-bold text-sm text-slate-900">
                    The Lost &amp; Found Detective
                  </span>
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    aria-label="Close navigation menu"
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                  >
                    <X className="w-5 h-5" aria-hidden="true" />
                  </button>
                </div>
                <nav aria-label="Mobile workspace navigation" className="space-y-1 flex-1">
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeView === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-current={isActive ? 'page' : undefined}
                        onClick={() => {
                          setActiveView(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium ${
                          isActive ? 'bg-blue-50 text-blue-800' : 'text-slate-700'
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon className="w-4 h-4" aria-hidden="true" />
                          {item.label}
                        </span>
                        {typeof item.badge === 'number' && item.badge > 0 && (
                          <span className="font-mono text-xs text-blue-700">{item.badge}</span>
                        )}
                      </button>
                    );
                  })}
                </nav>
              </aside>
            </div>
          )}

          {/* Active Page Content */}
          <main
            id="main-content"
            tabIndex={-1}
            className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto focus:outline-none"
          >
            {toastMessage && (
              <div
                role="status"
                aria-live="polite"
                className="mb-5 bg-slate-900 text-white text-xs font-medium px-4 py-3 rounded-xl flex items-center justify-between gap-4"
              >
                <span>{toastMessage}</span>
                <button
                  type="button"
                  onClick={() => setToastMessage(null)}
                  aria-label="Dismiss message"
                  className="text-slate-300 hover:text-white"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            )}

            {activeView === 'dashboard' && (
              <DashboardView
                user={user}
                lostReports={lostReports}
                foundReports={foundReports}
                matches={matches}
                notifications={notifications}
                recoveries={recoveries}
                onNavigate={(view) => setActiveView(view as ActiveView)}
                onSelectReport={setSelectedReport}
                onOpenVerification={setVerificationMatch}
              />
            )}

            {activeView === 'report-lost' && (
              <ReportForm
                mode="lost"
                user={user}
                existingReports={lostReports}
                onSubmitReport={handleCreateReport}
                onCancel={() => setActiveView('matches')}
              />
            )}

            {activeView === 'report-found' && (
              <ReportForm
                mode="found"
                user={user}
                existingReports={foundReports}
                onSubmitReport={handleCreateReport}
                onCancel={() => setActiveView('matches')}
              />
            )}

            {activeView === 'matches' && (
              <SmartMatchingView
                user={user}
                lostReports={lostReports}
                foundReports={foundReports}
                matches={matches}
                onRunScan={handleRunSmartScan}
                onRequestVerification={setVerificationMatch}
              />
            )}

            {activeView === 'map' && (
              <Suspense
                fallback={
                  <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-600">
                    Loading interactive campus map...
                  </div>
                }
              >
                <MapExplorer
                  user={user}
                  lostReports={lostReports}
                  foundReports={foundReports}
                  matches={matches}
                  onSelectReport={setSelectedReport}
                  quotaExceeded={quotaExceeded}
                />
              </Suspense>
            )}

            {activeView === 'notifications' && (
              <NotificationsView
                notifications={notifications}
                onMarkRead={handleMarkNotificationRead}
                onMarkAllRead={handleMarkAllNotificationsRead}
                onOpenRelatedMatch={(matchId) => {
                  const foundMatch = matches.find((m) => m.id === matchId);
                  if (foundMatch) setVerificationMatch(foundMatch);
                  else setActiveView('matches');
                }}
              />
            )}

            {activeView === 'my-reports' && (
              <MyReportsView
                reports={[...lostReports, ...foundReports]}
                currentUid={currentUid}
                onSelectReport={setSelectedReport}
                onEditReport={handleEditReport}
                onUpdateStatus={handleUpdateReportStatus}
                onNavigateReport={(type) =>
                  setActiveView(type === 'lost' ? 'report-lost' : 'report-found')
                }
              />
            )}

            {activeView === 'admin' && (
              <Suspense
                fallback={
                  <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-600">
                    Loading admin analytics console...
                  </div>
                }
              >
                <AdminDashboardView
                  user={user}
                  isAdmin={userRole === 'admin'}
                  demoAdminActive={demoAdminActive}
                  onToggleDemoAdmin={() => setDemoAdminActive((v) => !v)}
                  lostReports={lostReports}
                  foundReports={foundReports}
                  matches={matches}
                  verifications={verifications}
                  recoveries={recoveries}
                  auditLogs={auditLogs}
                  onSelectReport={setSelectedReport}
                  onUpdateReportStatus={handleUpdateReportStatus}
                  onOpenVerificationMatch={setVerificationMatch}
                />
              </Suspense>
            )}
          </main>
        </div>
      </div>

      {/* Report Detail Modal */}
      {selectedReport && (
        <Suspense fallback={null}>
          <ReportDetailModal
            report={selectedReport}
            user={user}
            currentUid={currentUid}
            isAdmin={isAdminEffective}
            demoPrivateDetails={demoPrivateMap[selectedReport.id] || null}
            relatedMatch={matches.find(
              (m) =>
                (m.lostReportId === selectedReport.id || m.foundReportId === selectedReport.id) &&
                m.status !== 'rejected'
            )}
            onOpenMatchVerification={(m) => setVerificationMatch(m)}
            onClose={() => setSelectedReport(null)}
          />
        </Suspense>
      )}

      {/* Ownership Verification & Handover Modal */}
      {verificationMatch && (
        <Suspense fallback={null}>
          <VerificationModal
            match={verificationMatch}
            lostReport={verifLost}
            foundReport={verifFound}
            foundPrivate={verifFound ? demoPrivateMap[verifFound.id] || null : null}
            existingVerification={activeVerification}
            existingRecovery={activeRecovery}
            user={user}
            isAdmin={isAdminEffective}
            onSubmitVerification={handleSubmitVerification}
            onAdminDecision={handleAdminDecision}
            onUpdateRecovery={handleUpdateRecovery}
            onClose={() => setVerificationMatch(null)}
          />
        </Suspense>
      )}
    </div>
  );
}
