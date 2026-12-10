import { useMemo, useState } from 'react';
import { GitCompare, ShieldAlert, Sparkles } from 'lucide-react';
import type { User } from 'firebase/auth';
import { ItemReport, MatchRecord } from '../types/domain';
import {
  DEFAULT_MATCHING_WEIGHTS,
  evaluateDeterministicMatch,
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

  const reportById = useMemo(() => {
    const dict: Record<string, ItemReport> = {};
    for (const r of [...lostReports, ...foundReports]) {
      dict[r.id] = r;
    }
    return dict;
  }, [lostReports, foundReports]);

  // Live re-evaluate scores when configurable weights change
  const enrichedMatches = useMemo(() => {
    return matches
      .map((m) => {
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
      })
      .filter((entry) => entry.match.score >= minScoreFilter)
      .sort((a, b) => b.match.score - a.match.score);
  }, [matches, reportById, weights, minScoreFilter]);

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

      {/* Configurable Initial Weights */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Configurable Matching Weights (Initial Heuristic Model)
            </h3>
            <p className="text-xs text-slate-600">
              Adjust relative factor importance to inspect how candidate scores respond.
            </p>
          </div>
          <div className="flex items-center gap-3">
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
              onChange={(e) => setMinScoreFilter(Number(e.target.value))}
              className="w-28"
            />
            <button
              type="button"
              onClick={() => setWeights(DEFAULT_MATCHING_WEIGHTS)}
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              Reset Weights
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {weightEntries.map(({ key, label }) => (
            <div key={key} className="bg-slate-50 border border-slate-200 rounded-lg p-3">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-medium text-slate-700 truncate">{label}</span>
                <span className="font-mono tabular-nums text-slate-900 font-semibold">
                  {Math.round(weights[key] * 100)}%
                </span>
              </div>
              <input
                type="range"
                aria-label={`${label} weight`}
                min={0}
                max={50}
                step={5}
                value={Math.round(weights[key] * 100)}
                onChange={(e) => {
                  const val = Number(e.target.value) / 100;
                  setWeights((prev) => ({ ...prev, [key]: val }));
                }}
                className="w-full"
              />
            </div>
          ))}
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
          {enrichedMatches.map(({ match, lost, found }) => (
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
        </div>
      )}
    </section>
  );
}
