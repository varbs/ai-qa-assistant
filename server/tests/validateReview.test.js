import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateReview } from '../src/validators/validateReview.js';
import { SAMPLE_TEST_CASES, SAMPLE_REQUIREMENT_REVIEW, cloneReview } from './fixtures/sampleReview.js';

const inputs = { testCasesText: SAMPLE_TEST_CASES, requirementText: SAMPLE_REQUIREMENT_REVIEW };

test('a good review has no warnings', () => {
  assert.deepEqual(validateReview(cloneReview(), inputs), []);
});

test('warns when a quote is not in the test cases or the requirement', () => {
  const review = cloneReview();
  review.clarityIssues[0].quote = 'Check that everything is fine';
  review.coverageGaps[0].requirementQuote = 'Users can log in with Google';
  const warnings = validateReview(review, inputs);
  assert.ok(warnings.some((w) => /CI-1: the quoted text was not found/.test(w)));
  assert.ok(warnings.some((w) => /GAP-1: its requirement quote was not found/.test(w)));
});

test('warns about unknown case ids and one-case duplicates', () => {
  const review = cloneReview();
  review.duplicates[0].caseIds = ['TC-01', 'TC-99'];
  review.duplicates.push({ id: 'DUP-2', caseIds: ['TC-02'], kind: 'Possible overlap', explanation: 'x' });
  const warnings = validateReview(review, inputs);
  assert.ok(warnings.some((w) => /DUP-1: TC-99 not found/.test(w)));
  assert.ok(warnings.some((w) => /DUP-2: a duplicate needs at least two/.test(w)));
});

test('warns when the verdict ignores a Major finding', () => {
  const review = cloneReview();
  review.verdict = 'Approved';
  const warnings = validateReview(review, inputs);
  assert.ok(warnings.some((w) => /should be "Rework needed"/.test(w)));
});

test('warns about coverage claims and gaps when no requirement was given', () => {
  const review = cloneReview();
  review.overallAssessment = 'These cases give full coverage.';
  const warnings = validateReview(review, { testCasesText: SAMPLE_TEST_CASES, requirementText: '' });
  assert.ok(warnings.some((w) => /Treat them as guesses/.test(w)));
  assert.ok(warnings.some((w) => /mentions complete coverage/.test(w)));
});

test('warns when a recommendation points to a finding that does not exist', () => {
  const review = cloneReview();
  review.recommendations[0].relatedTo = ['GAP-7'];
  const warnings = validateReview(review, inputs);
  assert.ok(warnings.some((w) => /REC-1: refers to GAP-7/.test(w)));
});

test('throws when a list is missing', () => {
  const review = cloneReview();
  delete review.duplicates;
  assert.throws(() => validateReview(review, inputs), { statusCode: 502 });
});