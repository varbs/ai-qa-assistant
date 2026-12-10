import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateTestCases } from '../src/validators/validateTestCases.js';
import { SAMPLE_REQUIREMENT_TC, cloneSample } from './fixtures/sampleTestCases.js';

test('a good set of test cases has no warnings', () => {
  assert.deepEqual(validateTestCases(cloneSample(), SAMPLE_REQUIREMENT_TC), []);
});

test('warns when a source quote is not in the requirement', () => {
  const result = cloneSample();
  result.testCases[0].sourceQuote = 'Users get an SMS code';
  const warnings = validateTestCases(result, SAMPLE_REQUIREMENT_TC);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /TC-001: its source quote was not found/);
});

test('warns about duplicate cases and repeated ids', () => {
  const result = cloneSample();
  result.testCases.push({ ...result.testCases[0] }); // same id, steps and expected result
  const warnings = validateTestCases(result, SAMPLE_REQUIREMENT_TC);
  assert.ok(warnings.some((w) => /used more than once/.test(w)));
  assert.ok(warnings.some((w) => /duplicate of TC-001/.test(w)));
});

test('warns about vague expected results and missing negative cases', () => {
  const result = cloneSample();
  result.testCases = result.testCases.filter((tc) => tc.type !== 'Negative');
  result.testCases[0].expectedResult = 'The feature works correctly';
  const warnings = validateTestCases(result, SAMPLE_REQUIREMENT_TC);
  assert.ok(warnings.some((w) => /expected result is vague/.test(w)));
  assert.ok(warnings.some((w) => /No negative test cases/.test(w)));
});

test('warns when the AI claims something was verified', () => {
  const result = cloneSample();
  result.summary = 'All cases verified against the app.';
  const warnings = validateTestCases(result, SAMPLE_REQUIREMENT_TC);
  assert.ok(warnings.some((w) => /Nothing has been run yet/.test(w)));
});

test('throws when testCases is missing', () => {
  assert.throws(() => validateTestCases({ summary: 'x' }, SAMPLE_REQUIREMENT_TC), { statusCode: 502 });
});