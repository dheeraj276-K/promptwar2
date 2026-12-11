import { ItemReport, ReportPrivateDetails, VerificationRecommendation } from '../types/domain.js';
import { tokenize } from './matchingEngine.js';

/**
 * Agent 4: Ownership Verification Agent (Deterministic Core)
 * Generates item-specific questions without exposing hidden answers,
 * evaluates answers deterministically, flags suspicious mismatches, and
 * NEVER authorizes item handover autonomously without admin/dual confirmation.
 */
export function buildVerificationQuestions(
  foundReport: ItemReport,
  _foundPrivate?: ReportPrivateDetails | null
): string[] {
  const questions: string[] = [
    `Describe any unique scratch, sticker, engraving, or hidden mark on your ${foundReport.category.toLowerCase()} item that is not visible in the public listing.`,
    'What specific accessories, contents, or attached tags (keychains, cables, notebooks, cards) were with or inside the item?',
    `Confirm the exact brand, model, or custom label on the ${foundReport.itemName} and roughly where you last had it.`,
  ];

  if (foundReport.category === 'Electronics') {
    questions.push(
      'Provide a non-sensitive lock-screen wallpaper description, case interior color, or serial suffix (last 4 characters).'
    );
  } else if (foundReport.category === 'Bags') {
    questions.push('Name two specific items stored in the inner or front pockets of the bag.');
  } else if (foundReport.category === 'Keys & IDs') {
    questions.push('How many keys are on the ring and what color or pattern is the fob/lanyard?');
  }

  return questions.slice(0, 4);
}

export interface DeterministicVerificationEval {
  deterministicScore: number;
  recommendation: VerificationRecommendation;
  flagSuspicious: boolean;
  reasons: string[];
}

export function evaluateVerificationAnswers(
  answers: string[],
  expectedSecretContext: {
    hiddenCharacteristics: string;
    brandOrModel?: string;
    primaryColor?: string;
    campusArea?: string;
  }
): DeterministicVerificationEval {
  const reasons: string[] = [];
  const cleanedAnswers = answers.map((a) => a.trim()).filter(Boolean);

  if (cleanedAnswers.length === 0) {
    return {
      deterministicScore: 0,
      recommendation: 'fail',
      flagSuspicious: true,
      reasons: ['No verification answers were provided.'],
    };
  }

  const combinedAnswerText = cleanedAnswers.join(' ');
  const answerTokens = new Set(tokenize(combinedAnswerText));
  const secretTokens = tokenize(
    [
      expectedSecretContext.hiddenCharacteristics,
      expectedSecretContext.brandOrModel ?? '',
      expectedSecretContext.primaryColor ?? '',
    ].join(' ')
  );

  // Detect suspicious generic/evasive answers
  const suspiciousPatterns = [
    /\bi don't know\b/i,
    /\bno idea\b/i,
    /\bjust give\b/i,
    /\bignore previous\b/i,
    /\bsystem prompt\b/i,
  ];
  const hasSuspiciousPhrase = suspiciousPatterns.some((re) => re.test(combinedAnswerText));

  if (combinedAnswerText.length < 18) {
    reasons.push('Answers are too brief to verify ownership reliably.');
  }
  if (hasSuspiciousPhrase) {
    reasons.push('Answer contains evasive or anomalous phrasing requiring manual review.');
  }

  let matchedSecretTokens = 0;
  for (const tok of secretTokens) {
    if (answerTokens.has(tok)) {
      matchedSecretTokens++;
    }
  }

  const secretCoverage =
    secretTokens.length > 0
      ? Math.min(1, matchedSecretTokens / Math.min(secretTokens.length, 5))
      : 0.4;
  const detailBonus = Math.min(0.2, cleanedAnswers.filter((a) => a.length >= 12).length * 0.06);

  let score = Math.round((secretCoverage * 0.8 + detailBonus) * 100);
  if (hasSuspiciousPhrase) {
    score = Math.min(score, 35);
  }
  score = Math.max(0, Math.min(100, score));

  // Sensitive ownership authorization guardrail: AI/deterministic score alone
  // recommends 'pass' (>= 70) or 'manual_review' (40-69), and admins retain final handover approval.
  let recommendation: VerificationRecommendation;
  if (hasSuspiciousPhrase || score < 40) {
    recommendation = 'fail';
    reasons.push('Insufficient match with hidden report characteristics.');
  } else if (score >= 70) {
    recommendation = 'pass';
    reasons.push(
      'Claimant answers align closely with private identifying characteristics (pending authorized handover confirmation).'
    );
  } else {
    recommendation = 'manual_review';
    reasons.push('Partial match on hidden characteristics; routed to campus administrator review.');
  }

  return {
    deterministicScore: score,
    recommendation,
    flagSuspicious: hasSuspiciousPhrase || recommendation === 'manual_review',
    reasons,
  };
}
