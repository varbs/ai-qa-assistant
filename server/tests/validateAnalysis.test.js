import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateAnalysis } from '../src/validators/validateAnalysis.js';
import { SAMPLE_REQUIREMENT, sampleAnalysis } from './fixtures/sampleAnalysis.js';

test('a grounded analysis has no warnings', () => {
  assert.deepEqual(validateAnalysis(sampleAnalysis, SAMPLE_REQUIREMENT), []);
});

test('quotes match even with different case and spacing', () => {
  const analysis = {
    ...sampleAnalysis,
    functionalRequirements: [{ id: 'FR-1', description: 'x', sourceQuote: 'THE RESET   LINK expires' }],
  };
  assert.deepEqual(validateAnalysis(analysis, SAMPLE_REQUIREMENT), []);
});

test('a missing field is an error, not a warning', () => {
  const { risks: _removed, ...incomplete } = sampleAnalysis;
  assert.throws(
    () => validateAnalysis(incomplete, SAMPLE_REQUIREMENT),
    (err) => err.statusCode === 502 && /incomplete/.test(err.publicMessage)
  );
});

test('claiming something is verified produces a warning', () => {
  const analysis = { ...sampleAnalysis, summary: 'The reset flow has been verified.' };
  const warnings = validateAnalysis(analysis, SAMPLE_REQUIREMENT);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /verified/);
});