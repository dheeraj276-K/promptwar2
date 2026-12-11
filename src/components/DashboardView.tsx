import { useMemo } from 'react';
import {
  ArrowRight,
  Bell,
  CheckCircle2,
  FilePlus2,
  GitCompare,
  MapPin,
  PackageSearch,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { ItemReport, MatchRecord, NotificationRecord, RecoveryRecord } from '../types/domain';
import { SmartImage } from './SmartImage';

interface DashboardViewProps {
  user: User | null;
  lostReports: ItemReport[];
  foundReports: ItemReport[];
  matches: MatchRecord[];
  notifications: NotificationRecord[];
  recoveries: RecoveryRecord[];
  onNavigate: (view: string) => void;
  onSelectReport: (report: ItemReport) => void;
  onOpenVerification: (match: MatchRecord) => void;
}

export function DashboardView({
  user,
  lostReports,
  foundReports,
  matches,
  notifications,
  recoveries,
  onNavigate,
  onSelectReport,
  onOpenVerification,
}: DashboardViewProps) {
  const {
    openLostCount,
    openFoundCount,
    activeMatches,
    completedRecoveries,
    unreadAlerts,
    recentReports,
    lostById,
    foundById,
  } = useMemo(() => {
    const openLost = lostReports.filter(
      (r) => r.status !== 'archived' && r.status !== 'recovered'
    ).length;
    const openFound = foundReports.filter(
      (r) => r.status !== 'archived' && r.status !== 'recovered'
    ).length;
    const active = matches.filter((m) => m.status !== 'rejected');
    const completed =
      recoveries.filter((r) => r.status === 'completed').length ||
      lostReports.filter((r) => r.status === 'recovered').length;
    const unread = notifications.filter((n) => !n.read).length;
    const recent = [...lostReports, ...foundReports]
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, 6);

    const lMap = new Map<string, ItemReport>();
    for (const r of lostReports) lMap.set(r.id, r);
    const fMap = new Map<string, ItemReport>();
    for (const r of foundReports) fMap.set(r.id, r);

    return {
      openLostCount: openLost,
      openFoundCount: openFound,
      activeMatches: active,
      completedRecoveries: completed,
      unreadAlerts: unread,
      recentReports: recent,
      lostById: lMap,
      foundById: fMap,
    };
  }, [lostReports, foundReports, matches, notifications, recoveries]);

  return (
    <section aria-labelledby="dashboard-heading" className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-blue-700">
            {user
              ? `Signed in as ${user.displayName || user.email}`
              : 'Interactive Campus Demo Sandbox'}
          </p>
          <h2
            id="dashboard-heading"
            className="text-2xl font-display font-semibold text-slate-900 mt-0.5"
          >
            Investigation Overview
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('report-lost')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-orange-700 text-white text-xs font-semibold rounded-lg hover:bg-orange-800 transition-colors whitespace-nowrap"
          >
            <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
            Report Lost Item
          </button>
          <button
            type="button"
            onClick={() => onNavigate('report-found')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 text-white text-xs font-semibold rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap"
          >
            <PackageSearch className="w-3.5 h-3.5" aria-hidden="true" />
            Report Found Item
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-600">Active Lost Reports</div>
          <div className="text-3xl font-display font-bold text-slate-900 mt-1 font-mono tabular-nums">
            {openLostCount}
          </div>
          <div className="text-xs text-slate-600 mt-1">{lostReports.length} total filed</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-600">Active Found Reports</div>
          <div className="text-3xl font-display font-bold text-slate-900 mt-1 font-mono tabular-nums">
            {openFoundCount}
          </div>
          <div className="text-xs text-slate-600 mt-1">{foundReports.length} total turned in</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-600">AI Candidate Matches</div>
          <div className="text-3xl font-display font-bold text-blue-700 mt-1 font-mono tabular-nums">
            {activeMatches.length}
          </div>
          <div className="text-xs text-slate-600 mt-1">
            {unreadAlerts} unread match alert{unreadAlerts === 1 ? '' : 's'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-600">Verified Recoveries</div>
          <div className="text-3xl font-display font-bold text-emerald-700 mt-1 font-mono tabular-nums">
            {completedRecoveries}
          </div>
          <div className="text-xs text-slate-600 mt-1">Authorized handovers</div>
        </div>
      </div>

      {/* Quick Workflows + Top Candidate Matches */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Top AI Candidate Matches</h3>
            <button
              type="button"
              onClick={() => onNavigate('matches')}
              className="text-xs font-medium text-blue-700 hover:underline inline-flex items-center gap-1"
            >
              Open Smart Matching
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {activeMatches.length === 0 ? (
            <div className="border border-slate-200 rounded-lg p-6 text-center text-xs text-slate-600">
              No active matches yet. Submit a lost or found report or run a Smart Match Scan.
            </div>
          ) : (
            <div className="space-y-3">
              {activeMatches.slice(0, 3).map((m) => {
                const lost = lostById.get(m.lostReportId);
                const found = foundById.get(m.foundReportId);
                return (
                  <div
                    key={m.id}
                    className="border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-mono text-slate-600 tabular-nums">
                        Score: <strong className="text-blue-700">{m.score}%</strong> ·{' '}
                        {m.confidence} confidence · {m.status}
                      </div>
                      <div className="text-sm font-semibold text-slate-900 truncate mt-0.5">
                        {lost?.itemName || m.lostReportId} ↔ {found?.itemName || m.foundReportId}
                      </div>
                      <p className="text-xs text-slate-600 line-clamp-1 mt-0.5">
                        {m.aiExplanation}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenVerification(m)}
                      className="px-3 py-1.5 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 whitespace-nowrap"
                    >
                      Verify Ownership
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Campus Detective Tools</h3>
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => onNavigate('matches')}
              className="w-full text-left p-3.5 rounded-lg border border-slate-200 hover:border-blue-300 hover:bg-slate-50 transition-colors flex items-center justify-between"
            >
              <div className="flex items-center gap-3">
                <GitCompare className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                <div>
                  <div className="text-sm font-medium text-slate-900">Run Multi-Agent Scan</div>
                  <div className="text-xs text-slate-600">
                    Compare lost and found clues with tunable weights
                  </div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-400" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('map')}
              className="w-full text-left p-3.5 rounded-lg border border-slate-200 hover:border-blue-300 hover:bg-slate-50 transition-colors flex items-center justify-between"
            >
              <div className="flex items-center gap-3">
                <MapPin className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                <div>
                  <div className="text-sm font-medium text-slate-900">Campus Map Explorer</div>
                  <div className="text-xs text-slate-600">
                    Inspect zone pins and proximity radii
                  </div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-400" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('notifications')}
              className="w-full text-left p-3.5 rounded-lg border border-slate-200 hover:border-blue-300 hover:bg-slate-50 transition-colors flex items-center justify-between"
            >
              <div className="flex items-center gap-3">
                <Bell className="w-4 h-4 text-orange-600 shrink-0" aria-hidden="true" />
                <div>
                  <div className="text-sm font-medium text-slate-900">
                    Notification Center ({unreadAlerts} unread)
                  </div>
                  <div className="text-xs text-slate-600">
                    Review match alerts &amp; handover status
                  </div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-400" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('my-reports')}
              className="w-full text-left p-3.5 rounded-lg border border-slate-200 hover:border-blue-300 hover:bg-slate-50 transition-colors flex items-center justify-between"
            >
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-4 h-4 text-slate-700 shrink-0" aria-hidden="true" />
                <div>
                  <div className="text-sm font-medium text-slate-900">Manage My Reports</div>
                  <div className="text-xs text-slate-600">
                    Edit open details or update recovery status
                  </div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-400" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Recent Campus Activity */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">Recent Campus Listings</h3>
          <button
            type="button"
            onClick={() => onNavigate('map')}
            className="text-xs font-medium text-blue-700 hover:underline"
          >
            Browse all on Map &amp; Directory
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {recentReports.map((report) => (
            <button
              key={report.id}
              type="button"
              onClick={() => onSelectReport(report)}
              className="text-left border border-slate-200 rounded-xl p-3.5 hover:border-blue-300 hover:bg-slate-50/70 transition-colors flex gap-3"
            >
              <SmartImage
                src={report.imageUrl}
                alt={report.itemName}
                className="w-16 h-16 rounded-lg object-cover shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-mono text-slate-600 tabular-nums">
                  {report.type.toUpperCase()} · {report.category}
                  {report.isDemo ? ' · Demo' : ''}
                </div>
                <div className="text-sm font-semibold text-slate-900 truncate mt-0.5">
                  {report.itemName}
                </div>
                <div className="text-xs text-slate-600 truncate mt-0.5">{report.campusArea}</div>
                <div className="text-xs text-blue-700 font-medium mt-1 capitalize">
                  Status: {report.status}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
