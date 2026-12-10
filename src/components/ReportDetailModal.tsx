import { useEffect, useRef, useState } from 'react';
import { Lock, MapPin, ShieldAlert, Sparkles, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { ItemReport, MatchRecord, ReportPrivateDetails } from '../types/domain';
import { fetchReportPrivateDetails } from '../services/firestoreService';
import { SmartImage } from './SmartImage';

interface ReportDetailModalProps {
  report: ItemReport;
  user: User | null;
  currentUid: string;
  isAdmin: boolean;
  demoPrivateDetails?: ReportPrivateDetails | null;
  relatedMatch?: MatchRecord;
  onOpenMatchVerification?: (match: MatchRecord) => void;
  onClose: () => void;
}

export function ReportDetailModal({
  report,
  user,
  currentUid,
  isAdmin,
  demoPrivateDetails,
  relatedMatch,
  onOpenMatchVerification,
  onClose,
}: ReportDetailModalProps) {
  const isAuthorizedPrivate = isAdmin || report.reporterId === currentUid;
  const [fetchedPrivate, setFetchedPrivate] = useState<{
    reportId: string;
    details: ReportPrivateDetails | null;
  } | null>(null);

  useEffect(() => {
    if (!isAuthorizedPrivate || report.isDemo || !user) return;
    let active = true;
    fetchReportPrivateDetails(report.type, report.id)
      .then((details) => {
        if (active) setFetchedPrivate({ reportId: report.id, details });
      })
      .catch(() => {
        if (active) setFetchedPrivate({ reportId: report.id, details: null });
      });
    return () => {
      active = false;
    };
  }, [report.id, report.type, report.isDemo, isAuthorizedPrivate, user]);

  const loadingPrivate = Boolean(
    isAuthorizedPrivate && !report.isDemo && user && fetchedPrivate?.reportId !== report.id
  );
  const privateDetails = !isAuthorizedPrivate
    ? null
    : report.isDemo
      ? demoPrivateDetails || null
      : fetchedPrivate?.reportId === report.id
        ? fetchedPrivate.details
        : null;

  const closeButtonRef = useRef<HTMLButtonElement>(null);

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

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-detail-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-5 my-8">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <div className="text-xs font-mono text-slate-600 tabular-nums">
              {report.type.toUpperCase()} · {report.reportCode} · {report.category} · Status:{' '}
              {report.status}
              {report.isDemo ? ' · Demo Sample' : ''}
            </div>
            <h3
              id="report-detail-title"
              className="text-lg font-display font-semibold text-slate-900 mt-1"
            >
              {report.itemName}
            </h3>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close report details"
            className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-5">
          <div className="sm:col-span-5">
            <SmartImage
              src={report.imageUrl}
              alt={report.itemName}
              className="w-full aspect-[4/3] rounded-lg object-cover border border-slate-200"
            />
          </div>
          <div className="sm:col-span-7 space-y-3 text-sm">
            <p className="text-slate-700 leading-relaxed">{report.description}</p>
            <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 pt-2 border-t border-slate-100">
              <div>
                <span className="text-slate-600">Campus Area:</span>{' '}
                <span className="font-medium text-slate-900 inline-flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-blue-700" aria-hidden="true" />
                  {report.campusArea}
                </span>
              </div>
              <div>
                <span className="text-slate-600">Reported Time:</span>{' '}
                <span className="font-mono tabular-nums text-slate-900">
                  {report.dateTime.replace('T', ' ')}
                </span>
              </div>
              {report.primaryColor && (
                <div>
                  <span className="text-slate-600">Primary Color:</span>{' '}
                  <span className="text-slate-900">{report.primaryColor}</span>
                </div>
              )}
              {report.brandOrModel && (
                <div>
                  <span className="text-slate-600">Brand / Model:</span>{' '}
                  <span className="text-slate-900">{report.brandOrModel}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {report.aiMetadata && (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                Image Detective AI Analysis
              </span>
              <span className="font-mono text-slate-600">
                Quality: {report.aiMetadata.imageQuality}
              </span>
            </div>
            <p className="text-slate-700">{report.aiMetadata.observedSummary}</p>
            {report.aiMetadata.distinguishingMarks.length > 0 && (
              <p className="text-slate-600">
                <strong className="text-slate-800">Observed marks:</strong>{' '}
                {report.aiMetadata.distinguishingMarks.join(' · ')}
              </p>
            )}
            {report.aiMetadata.uncertainPredictions &&
              report.aiMetadata.uncertainPredictions.length > 0 && (
                <p className="text-slate-600">
                  <strong>Uncertain predictions:</strong>{' '}
                  {report.aiMetadata.uncertainPredictions.join(' · ')}
                </p>
              )}
          </div>
        )}

        {isAuthorizedPrivate ? (
          <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-4 space-y-2 text-xs">
            <div className="font-semibold text-blue-950 inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
              Authorized Private Intake Details
            </div>
            {loadingPrivate ? (
              <p className="text-slate-600">Loading private details...</p>
            ) : privateDetails ? (
              <div className="space-y-1.5 text-slate-700">
                <p>
                  <strong>Hidden Traits:</strong> {privateDetails.hiddenCharacteristics}
                </p>
                {privateDetails.storageLocation && (
                  <p>
                    <strong>Private Storage Location:</strong> {privateDetails.storageLocation}
                  </p>
                )}
                <p>
                  <strong>Contact Preference:</strong> {privateDetails.contactPreference}
                  {privateDetails.contactValue ? ` (${privateDetails.contactValue})` : ''}
                </p>
              </div>
            ) : (
              <p className="text-slate-600">No private intake record attached to this listing.</p>
            )}
          </div>
        ) : (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs text-slate-600 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
            <span>
              Hidden verification marks, contact details, and found storage locations are protected
              until ownership verification is approved.
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-100">
          {relatedMatch && onOpenMatchVerification && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenMatchVerification(relatedMatch);
              }}
              className="px-4 py-2 bg-blue-700 text-white text-xs font-semibold rounded-lg hover:bg-blue-800 transition-colors"
            >
              Open Match Verification ({relatedMatch.score}%)
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
