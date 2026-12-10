import { AppError } from '../utils/AppError.js';

const LIST_FIELDS = [
  'functionalRequirements', 'acceptanceCriteria', 'ambiguities',
  'risks', 'clarificationQuestions', 'assumptions',
];

// Lowercase and squash spaces so small formatting differences don't matter.
function normalize(text) {
  return text.toLowerCase().replace(/[\s"'“”‘’]+/g, ' ').trim();
}

/**
 * Checks the AI's analysis after it arrives.
 * - Shape problems (missing fields) are errors: the result can't be shown.
 * - Grounding problems (a quote that isn't in the requirement) are warnings:
 *   the result is shown, but the tester is told what to double-check.
 */
export function validateAnalysis(analysis, requirementText) {
  if (!analysis || typeof analysis !== 'object') {
    throw new AppError(502, 'The AI returned an empty analysis. Please try again.');
  }
  for (const field of ['summary', 'readiness', ...LIST_FIELDS]) {
    if (!(field in analysis)) {
      throw new AppError(502, 'The AI returned an incomplete analysis. Please try again.', `missing field: ${field}`);
    }
  }
  for (const field of LIST_FIELDS) {
    if (!Array.isArray(analysis[field])) {
      throw new AppError(502, 'The AI returned an analysis in an unexpected format. Please try again.', `${field} is not a list`);
    }
  }

  const warnings = [];
  const source = normalize(requirementText);

  // Every requirement and criterion must quote words that really are in the input.
  for (const field of ['functionalRequirements', 'acceptanceCriteria']) {
    for (const item of analysis[field]) {
      if (!item.sourceQuote || !source.includes(normalize(item.sourceQuote))) {
        warnings.push(`${item.id}: its quote was not found in your requirement. Check it is not invented.`);
      }
    }
  }
  for (const item of analysis.ambiguities) {
    if (item.sourceQuote && !source.includes(normalize(item.sourceQuote))) {
      warnings.push(`${item.id}: its quote was not found in your requirement.`);
    }
  }

  // The assistant has tested nothing, so it must never claim something is verified.
  if (/\b(verified|has been tested|tests? passed)\b/i.test(JSON.stringify(analysis))) {
    warnings.push('The analysis uses words like "verified" or "passed". Nothing has been tested yet; treat those claims as unconfirmed.');
  }

  return warnings;
}