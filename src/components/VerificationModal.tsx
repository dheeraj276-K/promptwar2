import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, Lock, ShieldCheck, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  ItemReport,
  MatchRecord,
  RecoveryRecord,
  ReportPrivateDetails,
  VerificationRequest,
} from '../types/domain';
import { authorizedApiRequest } from '../services/apiClient';
import { fetchReportPrivateDetails } from '../services/firestoreService';
import {
  buildVerificationQuestions,
  evaluateVerificationAnswers,
} from '../utils/verificationEngine';
import { applyHandoverConfirmation, generateHandoverCode } from '../utils/recoveryCoordinator';

interface VerificationModalProps {
  match: MatchRecord;
  lostReport?: ItemReport;
  foundReport?: ItemReport;
  foundPrivate?: ReportPrivateDetails | null;
  existingVerification?: VerificationRequest;
  existingRecovery?: RecoveryRecord;
  user: User | null;
  isAdmin: boolean;
  onSubmitVerification: (verification: VerificationRequest) => Promise<void>;
  onAdminDecision: (
    verification: VerificationRequest,
    decision: 'approved' | 'rejected',
    note: string,
    recovery?: RecoveryRecord
  ) => Promise<void>;
  onUpdateRecovery: (recovery: RecoveryRecord) => Promise<void>;
  onClose: () => void;
}

export function VerificationModal({
  match,
  lostReport,
  foundReport,
  foundPrivate,
  existingVerification,
  existingRecovery,
  user,
  isAdmin,
  onSubmitVerification,
  onAdminDecision,
  onUpdateRecovery,
  onClose,
}: VerificationModalProps) {
  const questions =
    existingVerification?.questions && existingVerification.questions.length > 0
      ? existingVerification.questions
      : foundReport
        ? buildVerificationQuestions(foundReport, foundPrivate)
        : [
            'Describe a unique mark, sticker, or damage not visible in the public listing.',
            'Name any contents or attached accessories on the item.',
            'Confirm the brand, model, and approximate time you last had it.',
          ];

  const [answers, setAnswers] = useState<string[]>(
    existingVerification?.answers?.length ? existingVerification.answers : questions.map(() => '')
  );
  const [adminNote, setAdminNote] = useState(existingVerification?.reviewNote || '');
  const [handoverLocation, setHandoverLocation] = useState(
    existingRecovery?.handoverLocation || 'Campus Commons Security Desk'
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentUid = user?.uid || 'demo-student-01';
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [liveFoundPrivate, setLiveFoundPrivate] = useState<ReportPrivateDetails | null>(null);

  const effectiveFoundPrivate = foundPrivate ?? liveFoundPrivate;

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeButtonRef.current?.focus();
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [onClose]);

  useEffect(() => {
    if (
      foundPrivate ||
      !user ||
      !foundReport ||
      foundReport.isDemo ||
      (!isAdmin && foundReport.reporterId !== currentUid)
    ) {
      return;
    }
    let active = true;
    fetchReportPrivateDetails(foundReport.type, foundReport.id)
      .then((details) => {
        if (active) setLiveFoundPrivate(details);
      })
      .catch(() => {
        if (active) setLiveFoundPrivate(null);
      });
    return () => {
      active = false;
    };
  }, [foundPrivate, user, foundReport, isAdmin, currentUid]);

  const handleSubmitAnswers = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (answers.some((a) => a.trim().length < 3)) {
      setError('Please answer every verification question with at least 3 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const hiddenIntake = effectiveFoundPrivate?.hiddenCharacteristics?.trim() || '';
      const hasPrivateContext = hiddenIntake.length > 0;

      let deterministicScore = 0;
      let recommendation: VerificationRequest['recommendation'] = 'manual_review';
      let aiAssessment = '';

      if (hasPrivateContext) {
        const secretContext = {
          hiddenCharacteristics: hiddenIntake,
          brandOrModel: foundReport?.brandOrModel || foundReport?.aiMetadata?.brandOrModel,
          primaryColor: foundReport?.primaryColor || foundReport?.aiMetadata?.primaryColor,
        };

        if (user) {
          const result = await authorizedApiRequest<{
            deterministicScore: number;
            recommendation: VerificationRequest['recommendation'];
            aiAssessment: string;
          }>({
            url: '/api/agents/verify-ownership',
            method: 'POST',
            user,
            body: {
              questions,
              answers,
              ...secretContext,
            },
            timeoutMs: 18_000,
          });
          if (result.ok && result.data) {
            deterministicScore = result.data.deterministicScore;
            recommendation = result.data.recommendation;
            aiAssessment = result.data.aiAssessment;
          } else if (result.status === 401 || result.status === 403) {
            throw new Error(
              result.error || 'Authentication expired. Please sign in again to submit.'
            );
          }
        }

        if (!aiAssessment) {
          const localEval = evaluateVerificationAnswers(answers, secretContext);
          deterministicScore = localEval.deterministicScore;
          recommendation = localEval.recommendation;
          aiAssessment = localEval.reasons.join(' ');
        }
      } else {
        deterministicScore = 0;
        recommendation = 'manual_review';
        aiAssessment =
          'Answers sealed and submitted for administrator verification against private intake details.';
      }

      const nowMs = Date.now();
      const verification: VerificationRequest = {
        id: existingVerification?.id || `verif-${nowMs.toString(36)}`,
        matchId: match.id,
        lostReportId: match.lostReportId,
        foundReportId: match.foundReportId,
        claimantId: currentUid,
        finderId: match.foundReporterId,
        questions,
        answers: answers.map((a) => a.trim()),
        deterministicScore,
        aiAssessment,
        recommendation,
        // Never allow claimant self-approval: route to submitted / under_admin_review
        status:
          !hasPrivateContext || recommendation === 'manual_review' || recommendation === 'pass'
            ? 'under_admin_review'
            : 'submitted',
        isDemo: !user,
        createdAtMs: existingVerification?.createdAtMs || nowMs,
        updatedAtMs: nowMs,
      };

      await onSubmitVerification(verification);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit verification answers.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminAction = async (decision: 'approved' | 'rejected') => {
    if (!existingVerification) return;
    setSubmitting(true);
    try {
      const nowMs = Date.now();
      const recovery: RecoveryRecord | undefined =
        decision === 'approved'
          ? {
              id: `rec-${nowMs.toString(36)}`,
              matchId: match.id,
              lostReportId: match.lostReportId,
              foundReportId: match.foundReportId,
              ownerId: existingVerification.claimantId,
              finderId: existingVerification.finderId,
              verifiedByAdminId: currentUid,
              handoverLocation: handoverLocation.trim() || 'Campus Safety Desk',
              handoverCode: generateHandoverCode(),
              ownerConfirmed: false,
              finderConfirmed: false,
              status: 'scheduled',
              createdAtMs: nowMs,
              updatedAtMs: nowMs,
            }
          : undefined;

      await onAdminDecision(existingVerification, decision, adminNote.trim(), recovery);
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmParty = async (role: 'owner' | 'finder' | 'admin') => {
    if (!existingRecovery) return;
    setSubmitting(true);
    try {
      const updated = applyHandoverConfirmation(existingRecovery, role);
      await onUpdateRecovery(updated);
    } finally {
      setSubmitting(false);
    }
  };

  const adminPrivateEval =
    existingVerification &&
    (isAdmin || foundReport?.reporterId === currentUid) &&
    effectiveFoundPrivate?.hiddenCharacteristics
      ? evaluateVerificationAnswers(existingVerification.answers, {
          hiddenCharacteristics: effectiveFoundPrivate.hiddenCharacteristics,
          brandOrModel: foundReport?.brandOrModel || foundReport?.aiMetadata?.brandOrModel,
          primaryColor: foundReport?.primaryColor || foundReport?.aiMetadata?.primaryColor,
        })
      : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="verif-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-5 my-8">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <div className="text-xs font-medium text-blue-700 inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              Ownership Verification &amp; Recovery Protocol
            </div>
            <h3
              id="verif-modal-title"
              className="text-lg font-display font-semibold text-slate-900 mt-1"
            >
              {lostReport?.itemName || 'Item Claim Verification'}
            </h3>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close verification dialog"
            className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Recovery Handover Active Card */}
        {existingRecovery && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-emerald-900 font-semibold text-sm">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                Authorized Handover{' '}
                {existingRecovery.status === 'completed' ? 'Completed' : 'Scheduled'}
              </div>
              <span className="font-mono text-sm font-bold text-emerald-900 bg-white px-2.5 py-1 rounded border border-emerald-200">
                {existingRecovery.handoverCode}
              </span>
            </div>
            <p className="text-xs text-emerald-900">
              Pickup Location: <strong>{existingRecovery.handoverLocation}</strong>
            </p>
            <div className="grid grid-cols-2 gap-3 text-xs text-emerald-900">
              <div>Owner Confirmed: {existingRecovery.ownerConfirmed ? 'Yes' : 'Pending'}</div>
              <div>
                Finder/Desk Confirmed: {existingRecovery.finderConfirmed ? 'Yes' : 'Pending'}
              </div>
            </div>
            {existingRecovery.status === 'scheduled' && (
              <div className="flex flex-wrap gap-2 pt-2">
                {!existingRecovery.ownerConfirmed && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleConfirmParty('owner')}
                    className="px-3 py-1.5 bg-emerald-700 text-white text-xs font-medium rounded-lg hover:bg-emerald-800"
                  >
                    Confirm Item Received (Owner)
                  </button>
                )}
                {!existingRecovery.finderConfirmed && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleConfirmParty('finder')}
                    className="px-3 py-1.5 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800"
                  >
                    Confirm Handover Released (Finder)
                  </button>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleConfirmParty('admin')}
                    className="px-3 py-1.5 bg-blue-700 text-white text-xs font-medium rounded-lg hover:bg-blue-800"
                  >
                    Admin Finalize Recovery
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Existing Submitted Verification Review */}
        {existingVerification && existingVerification.status !== 'pending_answers' ? (
          <div className="space-y-4">
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">
                  Verification Status: {existingVerification.status.replace(/_/g, ' ')}
                </span>
                <span className="font-mono tabular-nums font-semibold text-blue-700">
                  {existingVerification.aiAssessment?.startsWith('Answers sealed')
                    ? `Private Intake Sealed · Rec: ${existingVerification.recommendation.replace(/_/g, ' ')}`
                    : `Score: ${existingVerification.deterministicScore}% · Rec: ${existingVerification.recommendation.replace(/_/g, ' ')}`}
                </span>
              </div>
              {existingVerification.aiAssessment && (
                <p className="text-slate-700">{existingVerification.aiAssessment}</p>
              )}
              {adminPrivateEval && (
                <div className="mt-2 pt-2 border-t border-slate-200 text-slate-800 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-blue-900">
                    <span>Isolated Private-Intake Alignment (Admin / Finder Check)</span>
                    <span className="font-mono tabular-nums">
                      {adminPrivateEval.deterministicScore}% · {adminPrivateEval.recommendation}
                    </span>
                  </div>
                  <p className="text-slate-600">{adminPrivateEval.reasons.join(' ')}</p>
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              {questions.map((q, idx) => (
                <div key={idx} className="border border-slate-200 rounded-lg p-3 text-xs space-y-1">
                  <div className="font-medium text-slate-800">{q}</div>
                  <div className="text-slate-600">
                    Claimant Answer: {existingVerification.answers[idx] || '—'}
                  </div>
                </div>
              ))}
            </div>

            {isAdmin &&
              existingVerification.status !== 'approved' &&
              existingVerification.status !== 'rejected' && (
                <div className="border-t border-slate-200 pt-4 space-y-3">
                  <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-blue-700" aria-hidden="true" />
                    Administrator Review &amp; Handover Authorization
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="admin-handover-loc"
                        className="block text-xs text-slate-600 mb-1"
                      >
                        Authorized Pickup Desk
                      </label>
                      <input
                        id="admin-handover-loc"
                        type="text"
                        value={handoverLocation}
                        onChange={(e) => setHandoverLocation(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="admin-review-note"
                        className="block text-xs text-slate-600 mb-1"
                      >
                        Review Note
                      </label>
                      <input
                        id="admin-review-note"
                        type="text"
                        value={adminNote}
                        onChange={(e) => setAdminNote(e.target.value)}
                        placeholder="Decision rationale for audit log..."
                        className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleAdminAction('approved')}
                      className="px-4 py-2 bg-emerald-700 text-white text-xs font-semibold rounded-lg hover:bg-emerald-800"
                    >
                      Approve &amp; Issue Handover Code
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleAdminAction('rejected')}
                      className="px-4 py-2 bg-red-700 text-white text-xs font-semibold rounded-lg hover:bg-red-800"
                    >
                      Reject Claim
                    </button>
                  </div>
                </div>
              )}
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmitAnswers(e)} className="space-y-4">
            <p className="text-xs text-slate-600">
              Answer these item-specific verification questions. Hidden reference details from the
              finder&apos;s private intake are never disclosed.
            </p>
            {questions.map((question, idx) => (
              <div key={idx}>
                <label
                  htmlFor={`verif-q-${idx}`}
                  className="block text-xs font-medium text-slate-800 mb-1.5"
                >
                  {idx + 1}. {question}
                </label>
                <textarea
                  id={`verif-q-${idx}`}
                  rows={2}
                  value={answers[idx] || ''}
                  aria-invalid={Boolean(error && (answers[idx] || '').trim().length < 3)}
                  aria-describedby={error ? 'verif-form-error' : undefined}
                  onChange={(e) => {
                    const next = [...answers];
                    next[idx] = e.target.value;
                    setAnswers(next);
                  }}
                  placeholder="Enter specific details only the true owner would know..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
            ))}

            {error && (
              <p id="verif-form-error" className="text-xs text-red-700" role="alert">
                {error}
              </p>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 bg-blue-700 text-white text-xs font-semibold rounded-lg hover:bg-blue-800 disabled:opacity-60"
              >
                {submitting ? 'Evaluating...' : 'Submit Verification Answers'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
