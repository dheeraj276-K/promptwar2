import { NotificationRecord, NotificationType } from '../types/domain';

/**
 * Agent 5: Notification Agent
 * Builds deduplicated in-app notifications and prevents duplicate alert spam.
 */
export function buildDedupeKey(
  recipientId: string,
  type: NotificationType,
  entityId: string
): string {
  return `${type}:${recipientId}:${entityId}`;
}

export function createNotificationDraft(params: {
  recipientId: string;
  type: NotificationType;
  title: string;
  message: string;
  entityId: string;
  relatedMatchId?: string;
  relatedReportId?: string;
  nowMs?: number;
}): Omit<NotificationRecord, 'id'> {
  const now = params.nowMs ?? Date.now();
  return {
    recipientId: params.recipientId,
    type: params.type,
    title: params.title.slice(0, 140),
    message: params.message.slice(0, 500),
    relatedMatchId: params.relatedMatchId,
    relatedReportId: params.relatedReportId,
    dedupeKey: buildDedupeKey(params.recipientId, params.type, params.entityId),
    read: false,
    createdAtMs: now,
    updatedAtMs: now,
  };
}

export function shouldSendNotification(
  existingNotifications: NotificationRecord[],
  dedupeKey: string
): boolean {
  return !existingNotifications.some((n) => n.dedupeKey === dedupeKey);
}
