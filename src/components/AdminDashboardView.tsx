import { useMemo, useState } from 'react';
import { BarChart3, CheckCircle2, ClipboardList, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  AuditLog,
  ItemReport,
  MatchRecord,
  RecoveryRecord,
  ReportStatus,
  VerificationRequest,
} from '../types/domain';
import { computePlatformAnalytics } from '../utils/analyticsEngine';

interface AdminDashboardViewProps {
  user: User | null;
  isAdmin: boolean;
  demoAdminActive: boolean;
  onToggleDemoAdmin: () => void;
  lostReports: ItemReport[];
  foundReports: ItemReport[];
  matches: MatchRecord[];
  verifications: VerificationRequest[];
  recoveries: RecoveryRecord[];
  auditLogs: AuditLog[];
  onSelectReport: (report: ItemReport) => void;
  onUpdateReportStatus: (report: ItemReport, status: ReportStatus) => Promise<void>;
  onOpenVerificationMatch: (match: MatchRecord) => void;
}

const ADMIN_PAGE_SIZE = 10;

export function AdminDashboardView({
  user,
  isAdmin,
  demoAdminActive,
  onToggleDemoAdmin,
  lostReports,
  foundReports,
  matches,
  verifications,
  recoveries,
  auditLogs,
  onSelectReport,
  onUpdateReportStatus,
  onOpenVerificationMatch,
}: AdminDashboardViewProps) {
  const [activeTab, setActiveTab] = useState<
    'analytics' | 'verifications' | 'moderation' | 'audit'
  >('analytics');
  const [statusFilter, setStatusFilter] = useState<'all' | ReportStatus>('all');
  const [modPage, setModPage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);

  const analytics = useMemo(
    () => computePlatformAnalytics(lostReports, foundReports, matches, verifications, recoveries),
    [lostReports, foundReports, matches, verifications, recoveries]
  );

  const allReports = useMemo(() => {
    return [...lostReports, ...foundReports]
      .filter((r) => (statusFilter === 'all' ? true : r.status === statusFilter))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [lostReports, foundReports, statusFilter]);

  const totalModPages = Math.max(1, Math.ceil(allReports.length / ADMIN_PAGE_SIZE));
  const currentModPage = Math.min(modPage, totalModPages);
  const pagedReports = allReports.slice(
    (currentModPage - 1) * ADMIN_PAGE_SIZE,
    currentModPage * ADMIN_PAGE_SIZE
  );

  const totalAuditPages = Math.max(1, Math.ceil(auditLogs.length / ADMIN_PAGE_SIZE));
  const currentAuditPage = Math.min(auditPage, totalAuditPages);
  const pagedAuditLogs = auditLogs.slice(
    (currentAuditPage - 1) * ADMIN_PAGE_SIZE,
    currentAuditPage * ADMIN_PAGE_SIZE
  );

  // If signed in with a non-admin student Firebase account, enforce strict role gate
  if (user && !isAdmin) {
    return (
      <section
        aria-labelledby="admin-restricted-heading"
        className="max-w-xl bg-white border border-slate-200 rounded-xl p-8 space-y-3"
      >
        <div className="flex items-center gap-2 text-red-700 font-semibold text-base">
          <ShieldAlert className="w-5 h-5" aria-hidden="true" />
          <h2 id="admin-restricted-heading">Campus Safety Administrator Access Required</h2>
        </div>
        <p className="text-sm text-slate-600">
          Your signed-in account ({user.email}) holds the standard student role. Verification
          approvals, moderation controls, and system audit logs are restricted to authorized Campus
          Safety administrators.
        </p>
      </section>
    );
  }

  // If unauthenticated and Demo Admin preview is off, let evaluator preview with clear Sandbox labeling
  if (!user && !demoAdminActive) {
    return (
      <section
        aria-labelledby="admin-sandbox-heading"
        className="max-w-xl bg-white border border-slate-200 rounded-xl p-8 space-y-4"
      >
        <div className="flex items-center gap-2 text-blue-700 font-semibold text-base">
          <ShieldCheck className="w-5 h-5" aria-hidden="true" />
          <h2 id="admin-sandbox-heading">Admin Console &amp; Analytics Preview</h2>
        </div>
        <p className="text-sm text-slate-600">
          Sign in with an authorized Campus Safety administrator Google account for live Firestore
          operations, or enable the Demo Admin Sandbox view to inspect analytics, verification
          approvals, and audit trails locally.
        </p>
        <button
          type="button"
          onClick={onToggleDemoAdmin}
          className="px-4 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800"
        >
          Enable Demo Admin Sandbox
        </button>
      </section>
    );
  }

  const maxCategoryTotal = Math.max(1, ...analytics.categoryDistribution.map((c) => c.total));

  return (
    <section aria-labelledby="admin-dashboard-heading" className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-xs font-mono text-blue-700">
            {user ? 'Live Admin Session' : 'Demo Admin Sandbox Mode (Local Preview)'} ·{' '}
            <span className="tabular-nums">
              {analytics.realRecordCount} live · {analytics.demoRecordCount} demo records
            </span>
          </div>
          <h2
            id="admin-dashboard-heading"
            className="text-2xl font-display font-semibold text-slate-900 mt-0.5"
          >
            Admin Console &amp; Recovery Analytics
          </h2>
        </div>

        <div
          className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-1"
          role="tablist"
          aria-label="Admin sections"
        >
          {(
            [
              { id: 'analytics', label: 'Analytics' },
              { id: 'verifications', label: `Verification Queue (${verifications.length})` },
              {
                id: 'moderation',
                label: `Report Moderation (${lostReports.length + foundReports.length})`,
              },
              { id: 'audit', label: `Audit Logs (${auditLogs.length})` },
            ] as const
          ).map((tab, idx, arr) => (
            <button
              key={tab.id}
              id={`admin-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              aria-controls={`admin-panel-${tab.id}`}
              tabIndex={activeTab === tab.id ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(e) => {
                let targetId: (typeof arr)[number]['id'] | null = null;
                if (e.key === 'ArrowRight') {
                  targetId = arr[(idx + 1) % arr.length].id;
                } else if (e.key === 'ArrowLeft') {
                  targetId = arr[(idx - 1 + arr.length) % arr.length].id;
                } else if (e.key === 'Home') {
                  targetId = arr[0].id;
                } else if (e.key === 'End') {
                  targetId = arr[arr.length - 1].id;
                }
                if (targetId) {
                  e.preventDefault();
                  setActiveTab(targetId);
                  document.getElementById(`admin-tab-${targetId}`)?.focus();
                }
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                activeTab === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {activeTab === 'analytics' && (
        <div
          id="admin-panel-analytics"
          role="tabpanel"
          aria-labelledby="admin-tab-analytics"
          className="space-y-6"
        >
          {/* Analytics KPI Grid */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            {[
              { label: 'Total Lost', val: analytics.totalLost, accent: 'text-orange-700' },
              { label: 'Total Found', val: analytics.totalFound, accent: 'text-emerald-700' },
              {
                label: 'Candidate Matches',
                val: analytics.potentialMatches,
                accent: 'text-blue-700',
              },
              {
                label: 'Pending Reviews',
                val: analytics.pendingVerifications,
                accent: 'text-amber-700',
              },
              {
                label: 'Recoveries',
                val: analytics.successfulRecoveries,
                accent: 'text-emerald-700',
              },
              {
                label: 'Recovery Rate',
                val: `${analytics.recoverySuccessRate}%`,
                accent: 'text-slate-900',
              },
            ].map((kpi) => (
              <div key={kpi.label} className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs font-medium text-slate-600">{kpi.label}</div>
                <div
                  className={`text-2xl font-display font-bold mt-1 font-mono tabular-nums ${kpi.accent}`}
                >
                  {kpi.val}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Category Distribution */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 inline-flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-blue-700" aria-hidden="true" />
                  Category Distribution (Derived from Stored Reports)
                </h3>
                <span className="text-xs text-slate-600">Lost vs Found</span>
              </div>

              {analytics.categoryDistribution.length === 0 ? (
                <p className="text-xs text-slate-600">No report data recorded yet.</p>
              ) : (
                <div className="space-y-3">
                  {analytics.categoryDistribution.map((row) => (
                    <div key={row.category} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium text-slate-800">{row.category}</span>
                        <span className="font-mono tabular-nums text-slate-600">
                          {row.lost} lost · {row.found} found ({row.total} total)
                        </span>
                      </div>
                      <div className="h-2 bg-slate-100 rounded-full overflow-hidden flex">
                        <div
                          className="h-full bg-orange-500"
                          style={{ width: `${(row.lost / maxCategoryTotal) * 100}%` }}
                        />
                        <div
                          className="h-full bg-emerald-600"
                          style={{ width: `${(row.found / maxCategoryTotal) * 100}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Monthly Trends */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-semibold text-slate-900">
                Monthly Filing &amp; Recovery Trends
              </h3>
              {analytics.monthlyTrends.length === 0 ? (
                <p className="text-xs text-slate-600">No monthly activity logged yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-600">
                        <th className="py-2 pr-3 font-medium">Month</th>
                        <th className="py-2 px-3 font-medium text-right">Lost</th>
                        <th className="py-2 px-3 font-medium text-right">Found</th>
                        <th className="py-2 pl-3 font-medium text-right">Recovered</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {analytics.monthlyTrends.map((m) => (
                        <tr key={m.month}>
                          <td className="py-2 pr-3 text-slate-900">{m.month}</td>
                          <td className="py-2 px-3 text-right text-orange-700">{m.lost}</td>
                          <td className="py-2 px-3 text-right text-emerald-700">{m.found}</td>
                          <td className="py-2 pl-3 text-right text-blue-700">{m.recovered}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'verifications' && (
        <div
          id="admin-panel-verifications"
          role="tabpanel"
          aria-labelledby="admin-tab-verifications"
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Ownership Verification &amp; Handover Queue
            </h3>
            <span className="text-xs text-slate-600">
              Human administrator approval required before releasing items
            </span>
          </div>

          {verifications.length === 0 ? (
            <p className="text-xs text-slate-600 py-6 text-center">
              No ownership verification requests submitted yet.
            </p>
          ) : (
            <div className="space-y-3">
              {verifications.map((verif) => {
                const match = matches.find((m) => m.id === verif.matchId);
                const recovery = recoveries.find((r) => r.matchId === verif.matchId);
                return (
                  <div
                    key={verif.id}
                    className="border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="text-xs font-mono text-slate-600 tabular-nums break-words">
                        ID: {verif.id} · Status: <strong>{verif.status.replace(/_/g, ' ')}</strong>{' '}
                        · Score: {verif.deterministicScore}% · Rec: {verif.recommendation}
                      </div>
                      <p className="text-xs text-slate-700 leading-relaxed">{verif.aiAssessment}</p>
                      {recovery && (
                        <div className="text-xs text-emerald-800 font-mono flex items-start gap-1.5 break-words">
                          <CheckCircle2
                            className="w-3.5 h-3.5 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <span>
                            Handover {recovery.handoverCode} · {recovery.status} (
                            {recovery.handoverLocation})
                          </span>
                        </div>
                      )}
                    </div>
                    {match && (
                      <button
                        type="button"
                        onClick={() => onOpenVerificationMatch(match)}
                        className="px-3.5 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 whitespace-nowrap self-start sm:self-center shrink-0"
                      >
                        Review &amp; Manage Handover
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'moderation' && (
        <div
          id="admin-panel-moderation"
          role="tabpanel"
          aria-labelledby="admin-tab-moderation"
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-slate-900">Campus Report Moderation</h3>
            <div>
              <label htmlFor="admin-status-filter" className="sr-only">
                Filter moderation table by status
              </label>
              <select
                id="admin-status-filter"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as 'all' | ReportStatus);
                  setModPage(1);
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                <option value="all">All Statuses</option>
                <option value="open">Open</option>
                <option value="matched">Matched</option>
                <option value="verifying">Verifying</option>
                <option value="recovered">Recovered</option>
                <option value="flagged">Flagged</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="py-3 px-4 font-medium">Report</th>
                  <th className="py-3 px-4 font-medium">Reporter</th>
                  <th className="py-3 px-4 font-medium">Campus Area</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedReports.map((report) => (
                  <tr key={report.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{report.itemName}</div>
                      <div className="text-slate-600 font-mono tabular-nums">
                        {report.type.toUpperCase()} · {report.reportCode}
                        {report.isDemo ? ' · Demo' : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{report.reporterName}</td>
                    <td className="py-3 px-4 text-slate-600">{report.campusArea}</td>
                    <td className="py-3 px-4">
                      <select
                        aria-label={`Change status for ${report.itemName}`}
                        value={report.status}
                        onChange={(e) =>
                          void onUpdateReportStatus(report, e.target.value as ReportStatus)
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        <option value="open">open</option>
                        <option value="matched">matched</option>
                        <option value="verifying">verifying</option>
                        <option value="recovered">recovered</option>
                        <option value="flagged">flagged</option>
                        <option value="archived">archived</option>
                      </select>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onSelectReport(report)}
                        className="text-blue-700 font-medium hover:underline"
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totalModPages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 bg-slate-50 text-xs text-slate-600">
              <span className="tabular-nums">
                Page {currentModPage} of {totalModPages} ({allReports.length} reports)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={currentModPage <= 1}
                  onClick={() => setModPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 border border-slate-300 bg-white rounded-lg disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={currentModPage >= totalModPages}
                  onClick={() => setModPage((p) => Math.min(totalModPages, p + 1))}
                  className="px-3 py-1.5 border border-slate-300 bg-white rounded-lg disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'audit' && (
        <div
          id="admin-panel-audit"
          role="tabpanel"
          aria-labelledby="admin-tab-audit"
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <ClipboardList className="w-4 h-4 text-blue-700" aria-hidden="true" />
            Security &amp; Action Audit Trail
          </div>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-slate-600">No audit events recorded yet.</p>
          ) : (
            <div className="space-y-3">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-600">
                      <th className="py-2 pr-3 font-medium">Timestamp</th>
                      <th className="py-2 px-3 font-medium">Action</th>
                      <th className="py-2 px-3 font-medium">Actor</th>
                      <th className="py-2 pl-3 font-medium">Summary</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pagedAuditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2 pr-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {new Date(log.createdAtMs).toLocaleString()}
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-800 whitespace-nowrap">
                          {log.action}
                        </td>
                        <td className="py-2 px-3 text-slate-600">
                          {log.actorEmail || log.actorId}
                        </td>
                        <td className="py-2 pl-3 text-slate-700">{log.summary}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {totalAuditPages > 1 && (
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs text-slate-600">
                  <span className="tabular-nums">
                    Page {currentAuditPage} of {totalAuditPages} ({auditLogs.length} entries)
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={currentAuditPage <= 1}
                      onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1.5 border border-slate-300 bg-white rounded-lg disabled:opacity-50"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={currentAuditPage >= totalAuditPages}
                      onClick={() => setAuditPage((p) => Math.min(totalAuditPages, p + 1))}
                      className="px-3 py-1.5 border border-slate-300 bg-white rounded-lg disabled:opacity-50"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
