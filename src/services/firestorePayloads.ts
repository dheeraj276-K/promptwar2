import type {
  AiImageMetadata,
  ItemCategory,
  MatchRecord,
  NotificationRecord,
  RecoveryRecord,
  VerificationRequest,
} from '../types/domain';
import { sanitizeText } from '../utils/validation';

export function buildAiMetadataPayload(meta: AiImageMetadata) {
  return {
    category: sanitizeText(meta.category, 60),
    objectType: sanitizeText(meta.objectType, 80),
    primaryColor: sanitizeText(meta.primaryColor, 40),
    secondaryColor: sanitizeText(meta.secondaryColor || '', 40),
    shape: sanitizeText(meta.shape || '', 80),
    brandOrModel: sanitizeText(meta.brandOrModel || 'Unknown', 80),
    brandConfidence: meta.brandConfidence,
    distinguishingMarks: (meta.distinguishingMarks || [])
      .slice(0, 10)
      .map((s) => sanitizeText(s, 120)),
    visibleAccessories: (meta.visibleAccessories || [])
      .slice(0, 10)
      .map((s) => sanitizeText(s, 120)),
    imageQuality: meta.imageQuality,
    observedSummary: sanitizeText(meta.observedSummary, 400),
  };
}

export function buildReportUpdatePayload(updates: {
  itemName: string;
  category: ItemCategory;
  description: string;
  campusArea: string;
  primaryColor?: string;
  brandOrModel?: string;
}): Record<string, unknown> {
  return {
    itemName: sanitizeText(updates.itemName, 120),
    category: updates.category,
    description: sanitizeText(updates.description, 1200),
    campusArea: sanitizeText(updates.campusArea, 120),
    primaryColor: updates.primaryColor ? sanitizeText(updates.primaryColor, 40) : '',
    brandOrModel: updates.brandOrModel ? sanitizeText(updates.brandOrModel, 80) : '',
  };
}

export function buildMatchFirestorePayload(
  match: Omit<MatchRecord, 'id' | 'createdAtMs' | 'updatedAtMs'>
): Record<string, unknown> {
  return {
    lostReportId: match.lostReportId,
    foundReportId: match.foundReportId,
    lostReporterId: match.lostReporterId,
    foundReporterId: match.foundReporterId,
    score: Math.max(0, Math.min(100, Math.round(match.score))),
    confidence: match.confidence,
    breakdown: match.breakdown,
    matchingCharacteristics: (match.matchingCharacteristics || [])
      .slice(0, 12)
      .map((s) => sanitizeText(s, 160)),
    differences: (match.differences || []).slice(0, 12).map((s) => sanitizeText(s, 160)),
    distanceMeters: Math.max(0, Math.round(match.distanceMeters)),
    aiExplanation: sanitizeText(match.aiExplanation || 'Candidate match evaluated.', 800),
    status: match.status,
  };
}

export function buildVerificationFirestorePayload(
  verification: VerificationRequest
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    matchId: verification.matchId,
    lostReportId: verification.lostReportId,
    foundReportId: verification.foundReportId,
    claimantId: verification.claimantId,
    finderId: verification.finderId,
    questions: (verification.questions || []).slice(0, 8).map((q) => sanitizeText(q, 240)),
    answers: (verification.answers || []).slice(0, 8).map((a) => sanitizeText(a, 400)),
    deterministicScore: Math.max(0, Math.min(100, Math.round(verification.deterministicScore))),
    aiAssessment: sanitizeText(verification.aiAssessment || '', 600),
    recommendation: verification.recommendation,
    status:
      verification.status === 'approved' || verification.status === 'rejected'
        ? 'under_admin_review'
        : verification.status,
  };
  return payload;
}

export function buildNotificationFirestorePayload(
  draft: Omit<NotificationRecord, 'id' | 'createdAtMs' | 'updatedAtMs'> & {
    createdAtMs?: number;
    updatedAtMs?: number;
  }
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    recipientId: draft.recipientId,
    type: draft.type,
    title: sanitizeText(draft.title, 140),
    message: sanitizeText(draft.message, 500),
    dedupeKey: sanitizeText(draft.dedupeKey, 160),
    read: Boolean(draft.read),
  };
  if (draft.relatedMatchId) {
    payload.relatedMatchId = sanitizeText(draft.relatedMatchId, 128);
  }
  if (draft.relatedReportId) {
    payload.relatedReportId = sanitizeText(draft.relatedReportId, 128);
  }
  return payload;
}

export function buildRecoveryFirestorePayload(recovery: RecoveryRecord): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    matchId: recovery.matchId,
    lostReportId: recovery.lostReportId,
    foundReportId: recovery.foundReportId,
    ownerId: recovery.ownerId,
    finderId: recovery.finderId,
    handoverLocation: sanitizeText(recovery.handoverLocation, 160),
    handoverCode: sanitizeText(recovery.handoverCode, 16),
    ownerConfirmed: Boolean(recovery.ownerConfirmed),
    finderConfirmed: Boolean(recovery.finderConfirmed),
    status: recovery.status,
  };
  if (recovery.verifiedByAdminId) {
    payload.verifiedByAdminId = sanitizeText(recovery.verifiedByAdminId, 128);
  }
  return payload;
}
