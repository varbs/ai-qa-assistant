import { AppError } from '../utils/AppError.js';
import { normalize, quoteIsInText, claimsVerification } from './aiChecks.js';
import { TEST_TYPES } from '../prompts/testCaseGenerator.js';

const VAGUE_EXPECTED = /\b(works? (correctly|properly|fine)|as expected|should work|behaves correctly)\b/i;

/**
 * Checks generated test cases. Returns a list of warnings for the tester.
 * Throws an AppError when the answer can't be shown at all.
 */
export function validateTestCases(result, requirementText) {
  if (!result || !Array.isArray(result.testCases)) {
    throw new AppError(502, 'The AI returned test cases in an unexpected format. Please try again.', 'testCases is not a list');
  }
  if (result.testCases.length === 0) {
    throw new AppError(502, 'The AI did not return any test cases. Try adding more detail to the requirement.');
  }

  const warnings = [];
  const seenIds = new Set();
  const seenContent = new Map();

  for (const tc of result.testCases) {
    // Unique ids, so testers can refer to a case without confusion.
    if (seenIds.has(tc.id)) warnings.push(`${tc.id}: this id is used more than once.`);
    seenIds.add(tc.id);

    // Every case needs steps and an expected result.
    if (!Array.isArray(tc.steps) || tc.steps.length === 0) warnings.push(`${tc.id}: has no test steps.`);
    if (!tc.expectedResult || !tc.expectedResult.trim()) warnings.push(`${tc.id}: has no expected result.`);

    // Expected results must be observable, not "works correctly".
    if (VAGUE_EXPECTED.test(tc.expectedResult)) {
      warnings.push(`${tc.id}: the expected result is vague ("${tc.expectedResult}"). Make it observable.`);
    }

    // Each case must be based on words that really are in the requirement.
    if (!quoteIsInText(tc.sourceQuote, requirementText)) {
      warnings.push(`${tc.id}: its source quote was not found in your requirement. Check the expected result is not invented.`);
    }

    // Same steps + same expected result = duplicate case.
    const fingerprint = normalize(`${(tc.steps || []).join('|')}=>${tc.expectedResult}`);
    if (seenContent.has(fingerprint)) {
      warnings.push(`${tc.id}: looks like a duplicate of ${seenContent.get(fingerprint)}.`);
    } else {
      seenContent.set(fingerprint, tc.id);
    }
  }

  // Coverage: a good set almost always has negative tests.
  const typesUsed = new Set(result.testCases.map((tc) => tc.type));
  if (!typesUsed.has('Negative')) {
    warnings.push('No negative test cases were generated. Consider what should happen with invalid input.');
  }

  if (claimsVerification(result)) {
    warnings.push('The test cases use words like "verified" or "passed". Nothing has been run yet.');
  }

  return warnings;
}

// Counts per test type, for a quick coverage overview on the page.
export function countByType(testCases) {
  const counts = Object.fromEntries(TEST_TYPES.map((type) => [type, 0]));
  for (const tc of testCases) counts[tc.type] = (counts[tc.type] ?? 0) + 1;
  return counts;
}