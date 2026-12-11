import { ItemReport, MatchBreakdown, MatchConfidence } from '../types/domain.js';
import { calculateDistanceMeters, calculateLocationCompatibility } from './locationIntelligence.js';

export interface MatchingWeights {
  image: number;
  description: number;
  category: number;
  distinguishing: number;
  location: number;
  time: number;
}

export const DEFAULT_MATCHING_WEIGHTS: MatchingWeights = {
  image: 0.3,
  description: 0.2,
  category: 0.15,
  distinguishing: 0.15,
  location: 0.1,
  time: 0.1,
};

const STOP_WORDS = new Set([
  'the',
  'a',
  'an',
  'and',
  'or',
  'of',
  'in',
  'on',
  'at',
  'to',
  'with',
  'near',
  'my',
  'lost',
  'found',
  'item',
  'was',
  'is',
  'it',
  'around',
  'left',
  'inside',
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
}

export function jaccardSimilarity(tokensA: string[], tokensB: string[]): number {
  if (tokensA.length === 0 || tokensB.length === 0) return 0;
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : Math.round((intersection / union) * 100);
}

export function calculateTimeCompatibility(lostIso: string, foundIso: string): number {
  const lostMs = Date.parse(lostIso);
  const foundMs = Date.parse(foundIso);
  if (Number.isNaN(lostMs) || Number.isNaN(foundMs)) return 40;

  const diffHours = (foundMs - lostMs) / (1000 * 60 * 60);
  // Found long before lost (> 24h) lowers compatibility
  if (diffHours < -24) return 10;
  if (diffHours < 0) return 55;
  if (diffHours <= 6) return 100;
  if (diffHours <= 24) return 90;
  if (diffHours <= 72) return 75;
  if (diffHours <= 168) return 55;
  return 25;
}

export interface DeterministicMatchResult {
  score: number;
  confidence: MatchConfidence;
  breakdown: MatchBreakdown;
  matchingCharacteristics: string[];
  differences: string[];
  distanceMeters: number;
  explanation: string;
}

export function normalizeMatchingWeights(
  weights?: Partial<MatchingWeights> | null
): MatchingWeights {
  if (!weights || typeof weights !== 'object') {
    return { ...DEFAULT_MATCHING_WEIGHTS };
  }
  const candidate: MatchingWeights = {
    image:
      typeof weights.image === 'number' && Number.isFinite(weights.image) && weights.image >= 0
        ? weights.image
        : DEFAULT_MATCHING_WEIGHTS.image,
    description:
      typeof weights.description === 'number' &&
      Number.isFinite(weights.description) &&
      weights.description >= 0
        ? weights.description
        : DEFAULT_MATCHING_WEIGHTS.description,
    category:
      typeof weights.category === 'number' &&
      Number.isFinite(weights.category) &&
      weights.category >= 0
        ? weights.category
        : DEFAULT_MATCHING_WEIGHTS.category,
    distinguishing:
      typeof weights.distinguishing === 'number' &&
      Number.isFinite(weights.distinguishing) &&
      weights.distinguishing >= 0
        ? weights.distinguishing
        : DEFAULT_MATCHING_WEIGHTS.distinguishing,
    location:
      typeof weights.location === 'number' &&
      Number.isFinite(weights.location) &&
      weights.location >= 0
        ? weights.location
        : DEFAULT_MATCHING_WEIGHTS.location,
    time:
      typeof weights.time === 'number' && Number.isFinite(weights.time) && weights.time >= 0
        ? weights.time
        : DEFAULT_MATCHING_WEIGHTS.time,
  };
  const total =
    candidate.image +
    candidate.description +
    candidate.category +
    candidate.distinguishing +
    candidate.location +
    candidate.time;
  if (total <= 0) {
    return { ...DEFAULT_MATCHING_WEIGHTS };
  }
  return {
    image: candidate.image / total,
    description: candidate.description / total,
    category: candidate.category / total,
    distinguishing: candidate.distinguishing / total,
    location: candidate.location / total,
    time: candidate.time / total,
  };
}

/**
 * Agent 2: Semantic Matching Agent (Deterministic Weighted Engine)
 * Computes explainable weighted compatibility across visual metadata, description,
 * category, distinguishing traits, proximity, and time compatibility.
 */
export function evaluateDeterministicMatch(
  lost: ItemReport,
  found: ItemReport,
  weights: MatchingWeights = DEFAULT_MATCHING_WEIGHTS
): DeterministicMatchResult {
  const effectiveWeights = normalizeMatchingWeights(weights);
  const matchingCharacteristics: string[] = [];
  const differences: string[] = [];

  // 1. Category compatibility (15%)
  let categoryScore = 0;
  if (lost.category === found.category) {
    categoryScore = 100;
    matchingCharacteristics.push(`Same category: ${lost.category}`);
  } else if (
    (lost.category === 'Electronics' && found.category === 'Accessories') ||
    (lost.category === 'Accessories' && found.category === 'Electronics')
  ) {
    categoryScore = 45;
    differences.push(`Related categories (${lost.category} vs ${found.category})`);
  } else {
    differences.push(`Different categories (${lost.category} vs ${found.category})`);
  }

  // 2. Image / visual metadata similarity (30%)
  let imageScore: number;
  const lostMeta = lost.aiMetadata;
  const foundMeta = found.aiMetadata;
  if (lostMeta && foundMeta) {
    let visualPts = 0;
    if (lostMeta.objectType.toLowerCase() === foundMeta.objectType.toLowerCase()) {
      visualPts += 40;
      matchingCharacteristics.push(`AI visual object match: ${lostMeta.objectType}`);
    } else if (
      jaccardSimilarity(tokenize(lostMeta.objectType), tokenize(foundMeta.objectType)) >= 50
    ) {
      visualPts += 25;
    } else {
      differences.push(
        `Visual object type differs (${lostMeta.objectType} vs ${foundMeta.objectType})`
      );
    }

    if (lostMeta.primaryColor.toLowerCase() === foundMeta.primaryColor.toLowerCase()) {
      visualPts += 35;
      matchingCharacteristics.push(`Primary color match: ${lostMeta.primaryColor}`);
    } else {
      differences.push(
        `Primary color differs (${lostMeta.primaryColor} vs ${foundMeta.primaryColor})`
      );
    }

    const markOverlap = jaccardSimilarity(
      tokenize([...lostMeta.distinguishingMarks, ...lostMeta.visibleAccessories].join(' ')),
      tokenize([...foundMeta.distinguishingMarks, ...foundMeta.visibleAccessories].join(' '))
    );
    visualPts += Math.round(markOverlap * 0.25);
    imageScore = Math.min(100, visualPts);
  } else {
    // Fallback to declared color & itemName visual tokens when one or both lack photos
    const lostColor = (lost.primaryColor || lostMeta?.primaryColor || '').toLowerCase().trim();
    const foundColor = (found.primaryColor || foundMeta?.primaryColor || '').toLowerCase().trim();
    if (lostColor && foundColor) {
      if (lostColor === foundColor) {
        imageScore = 70;
        matchingCharacteristics.push(`Color match: ${lostColor}`);
      } else {
        imageScore = 15;
        differences.push(`Color differs (${lostColor} vs ${foundColor})`);
      }
    } else {
      imageScore = 40; // neutral prior when image unavailable
    }
  }

  // 3. Description semantic/token similarity (20%)
  const lostTokens = tokenize(
    `${lost.itemName} ${lost.description} ${lost.aiMetadata?.observedSummary ?? ''}`
  );
  const foundTokens = tokenize(
    `${found.itemName} ${found.description} ${found.aiMetadata?.observedSummary ?? ''}`
  );
  const descriptionScore = Math.min(
    100,
    Math.round(jaccardSimilarity(lostTokens, foundTokens) * 1.6)
  );
  if (descriptionScore >= 40) {
    matchingCharacteristics.push('Overlapping item & description terminology');
  } else {
    differences.push('Limited textual overlap between descriptions');
  }

  // 4. Distinguishing characteristics & brand/model (15%)
  let distinguishingScore = 0;
  const lostBrand = (lost.brandOrModel || lostMeta?.brandOrModel || '').toLowerCase().trim();
  const foundBrand = (found.brandOrModel || foundMeta?.brandOrModel || '').toLowerCase().trim();
  if (lostBrand && foundBrand && lostBrand !== 'unknown' && foundBrand !== 'unknown') {
    if (
      lostBrand === foundBrand ||
      lostBrand.includes(foundBrand) ||
      foundBrand.includes(lostBrand)
    ) {
      distinguishingScore += 65;
      matchingCharacteristics.push(
        `Brand/model match: ${lost.brandOrModel || lostMeta?.brandOrModel}`
      );
    } else {
      differences.push(`Brand/model mismatch (${lostBrand} vs ${foundBrand})`);
    }
  } else {
    distinguishingScore += 25;
  }

  const lostMarksText = [
    ...(lostMeta?.distinguishingMarks ?? []),
    ...(lostMeta?.visibleAccessories ?? []),
  ].join(' ');
  const foundMarksText = [
    ...(foundMeta?.distinguishingMarks ?? []),
    ...(foundMeta?.visibleAccessories ?? []),
  ].join(' ');
  const marksTokenScore = jaccardSimilarity(
    tokenize(`${lostMarksText} ${lost.description}`),
    tokenize(`${foundMarksText} ${found.description}`)
  );
  distinguishingScore = Math.min(100, distinguishingScore + Math.round(marksTokenScore * 0.55));

  // 5. Location proximity (10%)
  const distanceMeters = calculateDistanceMeters(
    { lat: lost.approximateLat, lng: lost.approximateLng },
    { lat: found.approximateLat, lng: found.approximateLng }
  );
  const locationScore = calculateLocationCompatibility(distanceMeters);
  if (distanceMeters <= 300) {
    matchingCharacteristics.push(`Reported within ${distanceMeters}m (${lost.campusArea})`);
  } else {
    differences.push(
      `Reported ${distanceMeters}m apart (${lost.campusArea} vs ${found.campusArea})`
    );
  }

  // 6. Time compatibility (10%)
  const timeScore = calculateTimeCompatibility(lost.dateTime, found.dateTime);
  if (timeScore >= 75) {
    matchingCharacteristics.push('Timeline consistent with lost-then-found sequence');
  } else if (timeScore <= 25) {
    differences.push('Time gap or sequence lowers likelihood');
  }

  const breakdown: MatchBreakdown = {
    image: imageScore,
    description: descriptionScore,
    category: categoryScore,
    distinguishing: distinguishingScore,
    location: locationScore,
    time: timeScore,
  };

  const weighted =
    breakdown.image * effectiveWeights.image +
    breakdown.description * effectiveWeights.description +
    breakdown.category * effectiveWeights.category +
    breakdown.distinguishing * effectiveWeights.distinguishing +
    breakdown.location * effectiveWeights.location +
    breakdown.time * effectiveWeights.time;

  const score = Math.round(Math.min(100, Math.max(0, weighted)));
  const confidence: MatchConfidence = score >= 72 ? 'high' : score >= 48 ? 'medium' : 'low';

  const explanation =
    `Computed ${score}% weighted compatibility (${confidence} confidence): ` +
    `category ${breakdown.category}%, visual ${breakdown.image}%, description ${breakdown.description}%, ` +
    `distinguishing traits ${breakdown.distinguishing}%, proximity ${distanceMeters}m (${breakdown.location}%), timeline ${breakdown.time}%.`;

  return {
    score,
    confidence,
    breakdown,
    matchingCharacteristics,
    differences,
    distanceMeters,
    explanation,
  };
}

export type MatchTimeWindow = 'all' | '24h' | '7d' | '30d';

export function isMatchWithinTimeWindow(
  lostDateTime: string | undefined,
  foundDateTime: string | undefined,
  fallbackCreatedAtMs: number,
  windowFilter: MatchTimeWindow,
  nowMs: number = Date.now()
): boolean {
  if (windowFilter === 'all') return true;
  const maxAgeMs =
    windowFilter === '24h'
      ? 24 * 60 * 60 * 1000
      : windowFilter === '7d'
        ? 7 * 24 * 60 * 60 * 1000
        : 30 * 24 * 60 * 60 * 1000;

  const timestamps = [lostDateTime, foundDateTime]
    .map((val) => (val ? Date.parse(val) : Number.NaN))
    .filter((ms) => !Number.isNaN(ms));

  const latestMs = timestamps.length > 0 ? Math.max(...timestamps) : fallbackCreatedAtMs;
  return nowMs - latestMs <= maxAgeMs;
}
