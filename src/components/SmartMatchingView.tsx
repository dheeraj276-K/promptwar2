import { useMemo, useState } from 'react';
import { GitCompare, ShieldAlert, Sparkles } from 'lucide-react';
import type { User } from 'firebase/auth';
import { ITEM_CATEGORIES, ItemReport, MatchRecord } from '../types/domain';
import {
  DEFAULT_MATCHING_WEIGHTS,
  evaluateDeterministicMatch,
  isMatchWithinTimeWindow,
  type MatchTimeWindow,
  type MatchingWeights,
} from '../utils/matchingEngine';
import { formatDistance } from '../utils/locationIntelligence';
import { SmartImage } from './SmartImage';

interface SmartMatchingViewProps {
  user: User | null;
  lostReports: ItemReport[];
  foundReports: ItemReport[];
  matches: MatchRecord[];
  onRunScan: (weights: MatchingWeights) => Promise<void>;
  onRequestVerification: (match: MatchRecord) => void;
}

const MATCHES_PAGE_SIZE = 8;

export function SmartMatchingView({
  lostReports,
  foundReports,
  matches,
  onRunScan,
  onRequestVerification,
}: SmartMatchingViewProps) {
  const [weights, setWeights] = useState<MatchingWeights>(DEFAULT_MATCHING_WEIGHTS);
  const [scanning, setScanning] = useState(false);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [minScoreFilter, setMinScoreFilter] = useState<number>(0);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [timeWindowFilter, setTimeWindowFilter] = useState<MatchTimeWindow>('all');
  const [currentPage, setCurrentPage] = useState<number>(1);

  const reportById = useMemo(() => {
    const dict: Record<string, ItemReport> = {};
    for (const r of lostReports) dict[r.id] = r;
    for (const r of foundReports) dict[r.id] = r;
    return dict;
  }, [lostReports, foundReports]);

  // Memoize deterministic scoring separately so changing filter controls does not re-score every pair
  const scoredMatches = useMemo(() => {
    return matches.map((m) => {
      const lost = reportById[m.lostReportId];
      const found = reportById[m.foundReportId];
      if (!lost || !found) return { match: m, lost, found };
      const liveEval = evaluateDeterministicMatch(lost, found, weights);
      return {
        match: {
          ...m,
          score: liveEval.score,
          confidence: liveEval.confidence,
          breakdown: liveEval.breakdown,
          matchingCharacteristics:
            m.matchingCharacteristics.length > 0
              ? m.matchingCharacteristics
              : liveEval.matchingCharacteristics,
          differences: m.differences.length > 0 ? m.differences : liveEval.differences,
          distanceMeters: liveEval.distanceMeters,
        },
        lost,
        found,
      };
    });
  }, [matches, reportById, weights]);

  const enrichedMatches = useMemo(() => {
    return scoredMatches
      .filter((entry) => entry.match.score >= minScoreFilter)
      .filter((entry) => {
        if (categoryFilter === 'all') return true;
        return entry.lost?.category === categoryFilter || entry.found?.category === categoryFilter;
      })
      .filter((entry) =>
        isMatchWithinTimeWindow(
          entry.lost?.dateTime,
          entry.found?.dateTime,
          entry.match.createdAtMs,
          timeWindowFilter
        )
      )
      .sort((a, b) => b.match.score - a.match.score);
  }, [scoredMatches, minScoreFilter, categoryFilter, timeWindowFilter]);

  const totalPages = Math.max(1, Math.ceil(enrichedMatches.length / MATCHES_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedMatches = useMemo(() => {
    const start = (safePage - 1) * MATCHES_PAGE_SIZE;
    return enrichedMatches.slice(start, start + MATCHES_PAGE_SIZE);
  }, [enrichedMatches, safePage]);

  const handleScanClick = async () => {
    setScanning(true);
    setScanNote(null);
    try {
      await onRunScan(weights);
      setScanNote('Multi-agent matching scan completed across open lost and found reports.');
    } catch (err) {
      setScanNote(err instanceof Error ? err.message : 'Matching scan encountered an issue.');
    } finally {
      setScanning(false);
    }
  };

  const weightEntries: Array<{ key: keyof MatchingWeights; label: string }> = [
    { key: 'image', label: 'Image Similarity' },
    { key: 'description', label: 'Description' },
    { key: 'category', label: 'Category' },
    { key: 'distinguishing', label: 'Distinguishing Traits' },
    { key: 'location', label: 'Location Proximity' },
    { key: 'time', label: 'Time Compatibility' },
  ];

  return (
    <section aria-labelledby="smart-matching-heading" className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2
            id="smart-matching-heading"
            className="text-2xl font-display font-semibold text-slate-900"
          >
            AI Smart Matching Engine
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Explainable multi-agent comparison across visual metadata, semantics, campus distance,
            and reporting time. AI assists ranking; ownership always requires verification.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleScanClick()}
          disabled={scanning}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-700 text-white text-sm font-semibold rounded-lg hover:bg-blue-800 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          <Sparkles className="w-4 h-4" aria-hidden="true" />
          {scanning ? 'Running Agents...' : 'Run Smart Match Scan'}
        </button>
      </div>

      {scanNote && (
        <div
          className="bg-blue-50 border border-blue-200 text-blue-900 rounded-xl px-4 py-3 text-sm"
          role="status"
          aria-live="polite"
        >
          {scanNote}
        </div>
      )}

      {/* Configurable Initial Weights & Match Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Configurable Matching Weights (Initial Heuristic Model)
            </h3>
            <p className="text-xs text-slate-600">
              Adjust relative factor importance, category, or timeframe to inspect how candidate
              scores respond.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <label htmlFor="match-category-filter" className="sr-only">
                Filter matches by category
              </label>
              <select
                id="match-category-filter"
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="all">All Categories</option>
                {ITEM_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="match-time-filter" className="sr-only">
                Filter matches by timeframe
              </label>
              <select
                id="match-time-filter"
                value={timeWindowFilter}
                onChange={(e) => {
                  setTimeWindowFilter(e.target.value as MatchTimeWindow);
                  setCurrentPage(1);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="all">All Dates</option>
                <option value="24h">Last 24 Hours</option>
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="min-score-filter" className="text-xs font-medium text-slate-600">
                Min Score: <span className="font-mono tabular-nums">{minScoreFilter}%</span>
              </label>
              <input
                id="min-score-filter"
                type="range"
                min={0}
                max={80}
                step={5}
                value={minScoreFilter}
                aria-valuetext={`${minScoreFilter} percent minimum`}
                onChange={(e) => {
                  setMinScoreFilter(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="w-24"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setWeights(DEFAULT_MATCHING_WEIGHTS);
                setCategoryFilter('all');
                setTimeWindowFilter('all');
                setMinScoreFilter(0);
                setCurrentPage(1);
              }}
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              Reset Filters &amp; Weights
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {weightEntries.map(({ key, label }) => {
            const pct = Math.round(weights[key] * 100);
            const sliderId = `weight-slider-${key}`;
            return (
              <div key={key} className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label htmlFor={sliderId} className="font-medium text-slate-700 truncate">
                    {label}
                  </label>
                  <span className="font-mono tabular-nums text-slate-900 font-semibold">
                    {pct}%
                  </span>
                </div>
                <input
                  id={sliderId}
                  type="range"
                  aria-valuetext={`${pct} percent`}
                  min={0}
                  max={50}
                  step={5}
                  value={pct}
                  onChange={(e) => {
                    const val = Number(e.target.value) / 100;
                    setWeights((prev) => ({ ...prev, [key]: val }));
                  }}
                  className="w-full"
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Match Cards */}
      {enrichedMatches.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <GitCompare className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
          <div className="text-sm font-medium text-slate-900">
            No matching pairs meet the current threshold
          </div>
          <p className="text-xs text-slate-600 max-w-md mx-auto">
            Click &ldquo;Run Smart Match Scan&rdquo; above or lower the minimum score filter to
            inspect candidate comparisons.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {paginatedMatches.map(({ match, lost, found }) => (
            <article
              key={match.id}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="space-y-1">
                  <div className="text-xs text-slate-600 font-mono tabular-nums">
                    {lost?.reportCode || match.lostReportId} ↔{' '}
                    {found?.reportCode || match.foundReportId} · Distance:{' '}
                    {formatDistance(match.distanceMeters)} · Status: {match.status}
                  </div>
                  <h3 className="text-lg font-semibold text-slate-900">
                    {lost?.itemName || 'Lost Item'} ↔ {found?.itemName || 'Found Item'}
                  </h3>
                </div>

                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <div className="text-2xl font-display font-bold text-blue-700 font-mono tabular-nums">
                      {match.score}%
                    </div>
                    <div className="text-xs text-slate-600 capitalize">
                      {match.confidence} confidence
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRequestVerification(match)}
                    className="px-4 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    {match.status === 'pending' ? 'Verify Ownership' : 'View Verification'}
                  </button>
                </div>
              </div>

              {/* Side-by-side item comparison */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {lost && (
                  <div className="flex gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <SmartImage
                      src={lost.imageUrl}
                      alt={lost.itemName}
                      className="w-20 h-20 rounded-md object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-orange-700">
                        LOST · {lost.campusArea}
                      </div>
                      <div className="text-sm font-medium text-slate-900 truncate">
                        {lost.itemName}
                      </div>
                      <p className="text-xs text-slate-600 line-clamp-2 mt-1">{lost.description}</p>
                    </div>
                  </div>
                )}
                {found && (
                  <div className="flex gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <SmartImage
                      src={found.imageUrl}
                      alt={found.itemName}
                      className="w-20 h-20 rounded-md object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-emerald-700">
                        FOUND · {found.campusArea}
                      </div>
                      <div className="text-sm font-medium text-slate-900 truncate">
                        {found.itemName}
                      </div>
                      <p className="text-xs text-slate-600 line-clamp-2 mt-1">
                        {found.description}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Breakdown bars */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                {[
                  { label: 'Visual', val: match.breakdown.image },
                  { label: 'Description', val: match.breakdown.description },
                  { label: 'Category', val: match.breakdown.category },
                  { label: 'Traits', val: match.breakdown.distinguishing },
                  { label: 'Proximity', val: match.breakdown.location },
                  { label: 'Timeline', val: match.breakdown.time },
                ].map((metric) => (
                  <div key={metric.label} className="space-y-1">
                    <div className="flex justify-between text-slate-600">
                      <span>{metric.label}</span>
                      <span className="font-mono tabular-nums font-medium text-slate-900">
                        {metric.val}%
                      </span>
                    </div>
                    <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-600 rounded-full"
                        style={{ width: `${metric.val}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs pt-1">
                <div>
                  <div className="font-semibold text-slate-800 mb-1">Matching Characteristics</div>
                  <ul className="list-disc pl-4 space-y-0.5 text-slate-600">
                    {match.matchingCharacteristics.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <div className="font-semibold text-slate-800 mb-1">Observed Differences</div>
                  {match.differences.length === 0 ? (
                    <p className="text-slate-600">No major conflicts flagged.</p>
                  ) : (
                    <ul className="list-disc pl-4 space-y-0.5 text-slate-600">
                      {match.differences.map((d, idx) => (
                        <li key={idx}>{d}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-700 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{match.aiExplanation}</span>
              </div>
            </article>
          ))}

          {totalPages > 1 && (
            <nav
              aria-label="Match results pagination"
              className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-700"
            >
              <span>
                Showing {(safePage - 1) * MATCHES_PAGE_SIZE + 1}–
                {Math.min(safePage * MATCHES_PAGE_SIZE, enrichedMatches.length)} of{' '}
                {enrichedMatches.length} candidate matches
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Previous
                </button>
                <span className="font-mono tabular-nums px-2">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </nav>
          )}
        </div>
      )}
    </section>
  );
}
