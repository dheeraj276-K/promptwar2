import type {
  ItemReport,
  MatchRecord,
  NotificationRecord,
  RecoveryRecord,
  VerificationRequest,
} from '../types/domain';
import type { DeterministicMatchResult } from './matchingEngine';
import { createNotificationDraft, shouldSendNotification } from './notificationEngine';

export function buildMatchRecordDraft(params: {
  lost: ItemReport;
  found: ItemReport;
  evalResult: Pick<
    DeterministicMatchResult,
    | 'score'
    | 'confidence'
    | 'breakdown'
    | 'matchingCharacteristics'
    | 'differences'
    | 'distanceMeters'
  >;
  aiExplanation: string;
  isDemo: boolean;
}): Omit<MatchRecord, 'id' | 'createdAtMs' | 'updatedAtMs'> {
  return {
    lostReportId: params.lost.id,
    foundReportId: params.found.id,
    lostReporterId: params.lost.reporterId,
    foundReporterId: params.found.reporterId,
    score: params.evalResult.score,
    confidence: params.evalResult.confidence,
    breakdown: params.evalResult.breakdown,
    matchingCharacteristics: params.evalResult.matchingCharacteristics,
    differences: params.evalResult.differences,
    distanceMeters: params.evalResult.distanceMeters,
    aiExplanation: params.aiExplanation,
    status: 'pending',
    isDemo: params.isDemo,
  };
}

export function collectNewNotifications(
  existing: NotificationRecord[],
  candidates: Array<Omit<NotificationRecord, 'id'>>
): Array<Omit<NotificationRecord, 'id'>> {
  const accepted: Array<Omit<NotificationRecord, 'id'>> = [];
  const runningPool: NotificationRecord[] = [...existing];
  for (const draft of candidates) {
    if (shouldSendNotification(runningPool, draft.dedupeKey)) {
      accepted.push(draft);
      runningPool.push({ ...draft, id: `pending-${accepted.length}` });
    }
  }
  return accepted;
}

export function buildVerificationSubmittedNotifications(params: {
  verification: VerificationRequest;
  lostItemName?: string;
  nowMs?: number;
}): Array<Omit<NotificationRecord, 'id'>> {
  const now = params.nowMs ?? Date.now();
  const label = params.lostItemName || 'matched campus item';
  return [
    createNotificationDraft({
      recipientId: params.verification.finderId,
      type: 'verification_requested',
      title: `Claim submitted for ${label}`,
      message: `A claimant submitted ownership verification answers (alignment score ${params.verification.deterministicScore}%). Campus Safety review is pending before any handover.`,
      entityId: `${params.verification.id}:finder`,
      relatedMatchId: params.verification.matchId,
      relatedReportId: params.verification.foundReportId,
      nowMs: now,
    }),
  ];
}

export function buildVerificationDecisionNotifications(params: {
  verification: VerificationRequest;
  decision: 'approved' | 'rejected';
  recovery?: RecoveryRecord;
  nowMs?: number;
}): Array<Omit<NotificationRecord, 'id'>> {
  const now = params.nowMs ?? Date.now();
  const isApproved = params.decision === 'approved';
  const drafts: Array<Omit<NotificationRecord, 'id'>> = [
    createNotificationDraft({
      recipientId: params.verification.claimantId,
      type: 'verification_result',
      title: isApproved
        ? `Ownership approved · Handover ${params.recovery?.handoverCode || 'ready'}`
        : 'Ownership claim was not approved',
      message: isApproved
        ? `Campus Safety approved your claim. Pick up at ${params.recovery?.handoverLocation || 'Campus Safety Desk'} using code ${params.recovery?.handoverCode || ''}.`
        : 'Your verification responses did not confirm ownership. Contact Campus Safety if you have additional proof.',
      entityId: `${params.verification.id}:${params.decision}:claimant`,
      relatedMatchId: params.verification.matchId,
      relatedReportId: params.verification.lostReportId,
      nowMs: now,
    }),
  ];

  if (isApproved && params.recovery) {
    drafts.push(
      createNotificationDraft({
        recipientId: params.verification.finderId,
        type: 'admin_review',
        title: `Handover authorized (${params.recovery.handoverCode})`,
        message: `Campus Safety approved the owner claim for pickup at ${params.recovery.handoverLocation}. Confirm release once the item is handed over.`,
        entityId: `${params.verification.id}:${params.decision}:finder`,
        relatedMatchId: params.verification.matchId,
        relatedReportId: params.verification.foundReportId,
        nowMs: now,
      })
    );
  }
  return drafts;
}

export function buildRecoveryCompletedNotifications(params: {
  recovery: RecoveryRecord;
  nowMs?: number;
}): Array<Omit<NotificationRecord, 'id'>> {
  const now = params.nowMs ?? Date.now();
  const recipients = Array.from(new Set([params.recovery.ownerId, params.recovery.finderId]));
  return recipients.map((recipientId) =>
    createNotificationDraft({
      recipientId,
      type: 'recovery_confirmed',
      title: `Recovery completed (${params.recovery.handoverCode})`,
      message:
        'Both parties or an administrator confirmed handover. Related lost and found listings are now closed as recovered.',
      entityId: `${params.recovery.id}:completed:${recipientId}`,
      relatedMatchId: params.recovery.matchId,
      relatedReportId:
        recipientId === params.recovery.ownerId
          ? params.recovery.lostReportId
          : params.recovery.foundReportId,
      nowMs: now,
    })
  );
}
