import { AppError } from '../utils/AppError.js';
import { normalize, quoteIsInText, claimsVerification } from './aiChecks.js';

const LISTS = ['preconditions', 'stepsToReproduce', 'environment', 'missingInformation', 'assumptions'];
const MAX_TITLE_CHARS = 100;

function badFormat(details) {
  return new AppError(502, 'The AI returned the bug report in an unexpected format. Please try again.', details);
}

// True if the report asks the tester about this field.
function asksAbout(report, field) {
  return report.missingInformation.some((item) => normalize(item.field) === normalize(field));
}

/**
 * Checks a bug report. Returns warnings for the tester.
 * Throws an AppError when the answer can't be shown at all.
 */
export function validateBugReport(report, { inputText }) {
  if (!report || typeof report.title !== 'string' || typeof report.actualResult !== 'string') {
    throw badFormat('missing title or actualResult');
  }
  for (const list of LISTS) {
    if (!Array.isArray(report[list])) throw badFormat(`${list} is not a list`);
  }
  if (!report.severity?.value || !report.priority?.value) {
    throw badFormat('missing severity or priority');
  }

  const warnings = [];

  // Environment details must come from the tester, never from a guess.
  for (const item of report.environment) {
    if (!quoteIsInText(item.value, inputText)) {
      warnings.push(`Environment "${item.label}: ${item.value}" is not in your notes. It may be invented, so check it.`);
    }
  }

  // When a key part is empty, the report must ask for it instead of staying silent.
  if (report.stepsToReproduce.length === 0 && !asksAbout(report, 'Steps to reproduce')) {
    warnings.push('There are no steps to reproduce, and the report does not ask for them.');
  }
  if (report.expectedResultSource === 'Not provided' && !asksAbout(report, 'Expected result')) {
    warnings.push('The expected result is missing, and the report does not ask for it.');
  }
  if (report.actualResult.trim() === '' && !asksAbout(report, 'Actual result')) {
    warnings.push('The actual result is empty, and the report does not ask for it.');
  }
  if (report.environment.length === 0 && !asksAbout(report, 'Environment')) {
    warnings.push('No environment was given, and the report does not ask for it.');
  }

  if (report.title.length > MAX_TITLE_CHARS) {
    warnings.push(`The title is ${report.title.length} characters long. Shorten it to ${MAX_TITLE_CHARS} or less.`);
  }

  if (claimsVerification(report)) {
    warnings.push('The report uses words like "verified" or "passed". Nothing has been run or reproduced by the AI.');
  }

  return warnings;
}
