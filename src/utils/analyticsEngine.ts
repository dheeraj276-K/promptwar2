import {
  ITEM_CATEGORIES,
  ItemReport,
  MatchRecord,
  RecoveryRecord,
  VerificationRequest,
} from '../types/domain';

export interface PlatformAnalytics {
  totalLost: number;
  totalFound: number;
  realRecordCount: number;
  demoRecordCount: number;
  potentialMatches: number;
  successfulRecoveries: number;
  pendingVerifications: number;
  recoverySuccessRate: number;
  categoryDistribution: Array<{ category: string; lost: number; found: number; total: number }>;
  monthlyTrends: Array<{ month: string; lost: number; found: number; recovered: number }>;
}

export function computePlatformAnalytics(
  lostReports: ItemReport[],
  foundReports: ItemReport[],
  matches: MatchRecord[],
  verifications: VerificationRequest[],
  recoveries: RecoveryRecord[]
): PlatformAnalytics {
  const allReports = [...lostReports, ...foundReports];
  const realRecordCount = allReports.filter((r) => !r.isDemo).length;
  const demoRecordCount = allReports.filter((r) => r.isDemo).length;

  const totalLost = lostReports.length;
  const totalFound = foundReports.length;
  const potentialMatches = matches.filter((m) => m.status !== 'rejected').length;
  const successfulRecoveries =
    recoveries.filter((r) => r.status === 'completed').length ||
    lostReports.filter((r) => r.status === 'recovered').length;
  const pendingVerifications = verifications.filter(
    (v) =>
      v.status === 'pending_answers' ||
      v.status === 'submitted' ||
      v.status === 'under_admin_review'
  ).length;

  const recoverySuccessRate =
    totalLost > 0 ? Math.round((successfulRecoveries / totalLost) * 100) : 0;

  const categoryDistribution = ITEM_CATEGORIES.map((category) => {
    const lost = lostReports.filter((r) => r.category === category).length;
    const found = foundReports.filter((r) => r.category === category).length;
    return { category, lost, found, total: lost + found };
  }).filter((row) => row.total > 0);

  const monthBuckets: Record<string, { lost: number; found: number; recovered: number }> = {};
  for (const report of allReports) {
    const ms = Date.parse(report.dateTime) || report.createdAtMs;
    const d = new Date(ms);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (!monthBuckets[key]) {
      monthBuckets[key] = { lost: 0, found: 0, recovered: 0 };
    }
    if (report.type === 'lost') {
      monthBuckets[key].lost += 1;
    } else {
      monthBuckets[key].found += 1;
    }
    if (report.status === 'recovered') {
      monthBuckets[key].recovered += 1;
    }
  }

  const monthlyTrends = Object.keys(monthBuckets)
    .sort()
    .map((month) => ({ month, ...monthBuckets[month] }));

  return {
    totalLost,
    totalFound,
    realRecordCount,
    demoRecordCount,
    potentialMatches,
    successfulRecoveries,
    pendingVerifications,
    recoverySuccessRate,
    categoryDistribution,
    monthlyTrends,
  };
}
