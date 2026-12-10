import { AppError } from '../utils/AppError.js';
import { normalize, quoteIsInText, claimsVerification } from './aiChecks.js';

const LISTS = ['coverageGaps', 'duplicates', 'clarityIssues', 'recommendations', 'questions'];
const COVERAGE_CLAIM = /\b(complete|full|100\s?%)\s+coverage\b/i;

/**
 * Checks a test case review. Returns warnings for the tester.
 * Throws an AppError when the answer can't be shown at all.
 */
export function validateReview(review, { testCasesText, requirementText }) {
  if (!review || typeof review.overallAssessment !== 'string') {
    throw new AppError(502, 'The AI returned the review in an unexpected format. Please try again.', 'missing overallAssessment');
  }
  for (const list of LISTS) {
    if (!Array.isArray(review[list])) {
      throw new AppError(502, 'The AI returned the review in an unexpected format. Please try again.', `${list} is not a list`);
    }
  }

  const warnings = [];

  // Coverage can only be judged against a requirement.
  if (!requirementText && review.coverageGaps.length > 0) {
    warnings.push('Coverage gaps were listed, but no requirement was given. Treat them as guesses.');
  }
  if (!requirementText && COVERAGE_CLAIM.test(JSON.stringify(review))) {
    warnings.push('The review mentions complete coverage, but no requirement was given to measure it against.');
  }

  // Each gap must point to words that really are in the requirement.
  if (requirementText) {
    for (const gap of review.coverageGaps) {
      if (!quoteIsInText(gap.requirementQuote, requirementText)) {
        warnings.push(`${gap.id}: its requirement quote was not found in your requirement.`);
      }
    }
  }

  // Each clarity issue must quote words that really are in the test cases,
  // and point at a case id that exists in the text.
  for (const issue of review.clarityIssues) {
    if (!quoteIsInText(issue.quote, testCasesText)) {
      warnings.push(`${issue.id}: the quoted text was not found in your test cases.`);
    }
    if (!quoteIsInText(issue.caseId, testCasesText)) {
      warnings.push(`${issue.id}: test case "${issue.caseId}" was not found in your test cases.`);
    }
  }

  // A duplicate needs at least two cases, and they must exist.
  for (const dup of review.duplicates) {
    if (dup.caseIds.length < 2) {
      warnings.push(`${dup.id}: a duplicate needs at least two test cases.`);
    }
    const missing = dup.caseIds.filter((id) => !quoteIsInText(id, testCasesText));
    if (missing.length > 0) {
      warnings.push(`${dup.id}: ${missing.join(', ')} not found in your test cases.`);
    }
  }

  // Recommendations should link to findings that exist.
  const findingIds = new Set(
    [...review.coverageGaps, ...review.duplicates, ...review.clarityIssues].map((f) => normalize(f.id))
  );
  for (const rec of review.recommendations) {
    const unknown = rec.relatedTo.filter((id) => !findingIds.has(normalize(id)));
    if (unknown.length > 0) {
      warnings.push(`${rec.id}: refers to ${unknown.join(', ')}, which is not a finding in this review.`);
    }
  }

  // The verdict must follow the severity rule.
  const counts = countBySeverity(review);
  if (counts.Major > 0 && review.verdict !== 'Rework needed') {
    warnings.push(`The verdict is "${review.verdict}" but there are ${counts.Major} Major findings. It should be "Rework needed".`);
  }

  if (claimsVerification(review)) {
    warnings.push('The review uses words like "verified" or "passed". Nothing has been run yet.');
  }

  return warnings;
}

// How many findings of each severity, for a quick overview on the page.
export function countBySeverity(review) {
  const counts = { Major: 0, Minor: 0, Suggestion: 0 };
  for (const finding of [...review.coverageGaps, ...review.clarityIssues]) {
    counts[finding.severity] = (counts[finding.severity] ?? 0) + 1;
  }
  return counts;
}