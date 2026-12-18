import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  withOverrides, assessmentCounts, filterScenarios, EMPTY_FILTERS, assessmentToCsv, scenarioHandoff, scenarioHandoffInBatches,
} from '../src/utils/automationAssessment.js';
import { testCasesToCsv } from '../src/utils/exporters.js';
import { cloneAssessment } from '../../server/tests/fixtures/sampleAssessment.js';
import { cloneDocumentAnalysis } from '../../server/tests/fixtures/sampleDocument.js';

const scenarios = () => cloneAssessment().scenarios;

test('counts come from the scenarios, and follow overrides', () => {
  const plain = assessmentCounts(withOverrides(scenarios(), {}));
  assert.deepEqual(plain, {
    total: 4, automation: 2, manual: 1, hybrid: 1, opportunities: 2,
    feasibility: { High: 1, Medium: 2, Low: 1 }, needsInfo: 2, adjusted: 0,
  });
  // S-1 (High priority) moved to Manual: no longer an opportunity.
  const list = withOverrides(scenarios(), { 'S-1': 'Manual', 'S-4': 'Manual' });
  assert.equal(list[0].approach, 'Manual');
  assert.equal(list[0].aiApproach, 'Automation');
  assert.equal(list[0].adjusted, true);
  assert.equal(list[3].adjusted, false, 'an override equal to the AI value is not an adjustment');
  const after = assessmentCounts(list);
  assert.deepEqual([after.automation, after.manual, after.hybrid, after.opportunities, after.adjusted], [1, 2, 1, 1, 1]);
});

test('filters work together, search included', () => {
  const list = withOverrides(scenarios(), {});
  const ids = (f) => filterScenarios(list, { ...EMPTY_FILTERS, ...f }).map((s) => s.id);
  assert.deepEqual(ids({ approach: 'Automation' }), ['S-1', 'S-3']);
  assert.deepEqual(ids({ approach: 'Automation', feasibility: 'Medium' }), ['S-3']);
  assert.deepEqual(ids({ priority: 'High', feasibility: 'High' }), ['S-1']);
  assert.deepEqual(ids({ query: 'fr-2' }), ['S-2']);
  assert.deepEqual(ids({ query: 'exploratory', approach: 'Automation' }), []);
  assert.equal(ids({}).length, 4);
});

test('CSV export includes overrides and neutralizes formula cells', () => {
  const data = scenarios();
  data[0].scenario = '=HYPERLINK("http://evil.example","click")';
  data[1].reasoning = '+1+1';
  data[2].priorityReason = '@SUM(A1)';
  data[3].limitations = ['-2+3', 'fine'];
  const csv = assessmentToCsv(withOverrides(data, { 'S-1': 'Hybrid' }));
  const lines = csv.split('\r\n');
  assert.match(lines[0], /^"Scenario ID","Requirement","Test Scenario","Testing Approach","AI Recommended Approach","Manually Adjusted"/);
  assert.match(lines[1], /^"S-1","FR-1, AC-1","'=HYPERLINK\(""http:\/\/evil.example"",""click""\)","Hybrid","Automation","Yes"/);
  assert.ok(csv.includes('"\'+1+1"'));
  assert.ok(csv.includes('"\'@SUM(A1)"'));
  assert.ok(csv.includes('"\'-2+3\nfine"'));
  assert.doesNotMatch(csv, /(^|,)"[=+@]/m, 'no cell starts with a formula character');
});

test('the handoff carries requirements, approach, priority, feasibility and human steps', () => {
  const list = withOverrides(scenarios(), { 'S-3': 'Hybrid' });
  const handoff = scenarioHandoff({ fileName: 'Login spec.md', analysis: cloneDocumentAnalysis(), scenarios: [list[1], list[2]] });
  assert.equal(handoff.error, undefined);
  assert.match(handoff.requirement, /^Requirements from "Login spec.md":/);
  assert.match(handoff.requirement, /FR-2: Error for invalid credentials/);
  assert.match(handoff.requirement, /- S-3 \(Hybrid, priority High, feasibility Medium, level Integration\)/);
  assert.deepEqual(handoff.origin.requirementIds, ['FR-2', 'FR-3']);
  assert.deepEqual(handoff.origin.scenarioIds, ['S-2', 'S-3']);
  assert.deepEqual(handoff.scenarios[0], {
    id: 'S-2', scenario: 'Wrong password shows an error that a user understands', requirementRefs: ['FR-2'], approach: 'Hybrid',
    priority: 'Medium', feasibility: 'Medium', level: 'UI', humanIntervention: ['Read the message and judge whether the next step is obvious'],
  });
  assert.equal(handoff.scenarios[1].approach, 'Hybrid', 'the override is what the generator gets');
  assert.deepEqual(scenarioHandoff({ fileName: 'x', analysis: cloneDocumentAnalysis(), scenarios: [] }), { error: 'Select at least one scenario.' });
});

test('test case CSV adds approach columns only for assessed cases', () => {
  const base = { id: 'TC-001', scenario: 'x', preconditions: [], steps: ['a'], testData: [], expectedResult: 'y', type: 'Positive', priority: 'High' };
  assert.doesNotMatch(testCasesToCsv([base]), /Testing Approach/);
  const csv = testCasesToCsv([{ ...base, scenarioId: 'S-2', testingApproach: 'Hybrid', automationLevel: 'UI', automatedChecks: ['Assert error'], humanValidation: ['Judge wording'] }]);
  assert.match(csv.split('\r\n')[0], /"Scenario ID","Testing Approach","Automation Level","Intended for Automation","Automated Checks","Human Validation"$/);
  assert.match(csv.split('\r\n')[1], /"S-2","Hybrid","UI","Yes","Assert error","Judge wording"$/);
});

test('a selection too long for one generation is split into batches that each fit, in order', () => {
  const analysis = cloneDocumentAnalysis();
  const base = withOverrides(scenarios(), {})[0];
  // 40 long scenarios: far more than one generation (10,000 characters) can take.
  const many = Array.from({ length: 40 }, (_, i) => ({ ...base, id: `S-${i + 1}`, scenario: `Scenario ${i + 1}: ${'checks the order total and the receipt email '.repeat(8)}` }));
  const result = scenarioHandoffInBatches({ fileName: 'Toolshop.md', analysis, scenarios: many });
  assert.match(result.error, /one generation/);
  assert.ok(result.batches.length > 1);
  assert.deepEqual(result.batches.flatMap((b) => b.ids), many.map((s) => s.id), 'every scenario is in exactly one batch, in order');
  for (const b of result.batches) {
    assert.equal(b.handoff.error, undefined);
    assert.ok(b.handoff.requirement.length <= 10000);
    assert.ok(b.ids.length <= 8, 'at most 8 scenarios per batch, so the answer can finish');
    assert.deepEqual(b.handoff.origin.scenarioIds, b.ids);
  }
  // A selection that fits is sent as one handoff, as before.
  const small = scenarioHandoffInBatches({ fileName: 'Toolshop.md', analysis, scenarios: many.slice(0, 2) });
  assert.equal(small.batches, undefined);
  assert.deepEqual(small.origin.scenarioIds, ['S-1', 'S-2']);
});

test('more than 8 short scenarios are still split, so the AI answer is not cut off', () => {
  const base = withOverrides(scenarios(), {})[0];
  const many = Array.from({ length: 23 }, (_, i) => ({ ...base, id: `S-${i + 1}`, scenario: `Short check ${i + 1}` }));
  const result = scenarioHandoffInBatches({ fileName: 'Toolshop.md', analysis: cloneDocumentAnalysis(), scenarios: many });
  assert.deepEqual(result.batches.map((b) => b.ids.length), [8, 8, 7]);
});
