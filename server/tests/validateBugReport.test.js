import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateBugReport } from '../src/validators/validateBugReport.js';
import { SAMPLE_BUG_NOTES, SAMPLE_BUG_ENVIRONMENT, cloneBugReport } from './fixtures/sampleBugReport.js';

const inputs = { inputText: `${SAMPLE_BUG_NOTES}\n${SAMPLE_BUG_ENVIRONMENT}` };

test('a grounded bug report has no warnings', () => {
  assert.deepEqual(validateBugReport(cloneBugReport(), inputs), []);
});

test('warns about an environment detail that is not in the notes', () => {
  const report = cloneBugReport();
  report.environment.push({ label: 'Device', value: 'iPhone 15' });
  const warnings = validateBugReport(report, inputs);
  assert.ok(warnings.some((w) => /"Device: iPhone 15" is not in your notes/.test(w)));
});

test('warns when steps are missing and the report does not ask for them', () => {
  const report = cloneBugReport();
  report.stepsToReproduce = [];
  const warnings = validateBugReport(report, inputs);
  assert.ok(warnings.some((w) => /no steps to reproduce/.test(w)));

  report.missingInformation.push({ field: 'Steps to reproduce', question: 'What did you click first?' });
  assert.deepEqual(validateBugReport(report, inputs), []);
});

test('warns when the expected result or environment is missing without a question', () => {
  const report = cloneBugReport();
  report.expectedResult = '';
  report.expectedResultSource = 'Not provided';
  report.missingInformation = report.missingInformation.filter((m) => m.field !== 'Expected result');
  report.environment = [];
  const warnings = validateBugReport(report, inputs);
  assert.ok(warnings.some((w) => /expected result is missing/.test(w)));
  assert.ok(warnings.some((w) => /No environment was given/.test(w)));
});

test('warns about a long title and claims of verification', () => {
  const report = cloneBugReport();
  report.title = 'Checkout '.repeat(15).trim();
  report.description = 'This bug has been verified on staging.';
  const warnings = validateBugReport(report, inputs);
  assert.ok(warnings.some((w) => /Shorten it to 100/.test(w)));
  assert.ok(warnings.some((w) => /"verified"/.test(w)));
});

test('throws when a list is missing', () => {
  const report = cloneBugReport();
  delete report.stepsToReproduce;
  assert.throws(() => validateBugReport(report, inputs), { statusCode: 502 });
});
