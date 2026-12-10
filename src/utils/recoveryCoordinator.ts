import { RecoveryRecord, RecoveryStatus } from '../types/domain';

/**
 * Agent 6: Recovery Coordinator Agent
 * Deterministic state machine for authorized recovery handovers.
 */
export function generateHandoverCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return `RCV-${code}`;
}

export function canTransitionRecoveryStatus(
  current: RecoveryStatus,
  next: RecoveryStatus,
  context: { ownerConfirmed: boolean; finderConfirmed: boolean; isAdmin: boolean }
): { allowed: boolean; reason?: string } {
  if (current === 'completed') {
    return { allowed: false, reason: 'Completed recovery cases are locked.' };
  }
  if (current === 'cancelled' && !context.isAdmin) {
    return { allowed: false, reason: 'Only an administrator can reopen a cancelled recovery.' };
  }
  if (next === 'completed') {
    if (!context.isAdmin && !(context.ownerConfirmed && context.finderConfirmed)) {
      return {
        allowed: false,
        reason:
          'Completion requires both owner and finder handover confirmation or administrator authorization.',
      };
    }
  }
  return { allowed: true };
}

export function applyHandoverConfirmation(
  record: RecoveryRecord,
  actorRole: 'owner' | 'finder' | 'admin',
  nowMs = Date.now()
): RecoveryRecord {
  const updated: RecoveryRecord = {
    ...record,
    ownerConfirmed: actorRole === 'owner' ? true : record.ownerConfirmed,
    finderConfirmed: actorRole === 'finder' ? true : record.finderConfirmed,
    updatedAtMs: nowMs,
  };

  if (actorRole === 'admin' || (updated.ownerConfirmed && updated.finderConfirmed)) {
    updated.status = 'completed';
  }
  return updated;
}
