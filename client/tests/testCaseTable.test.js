import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  caseStatus, summaryCounts, filterCases, paginate, casesToText, mergeLists, linesOf,
} from '../src/utils/testCaseTable.js';
import { testCasesToCsv, testCasesToMarkdown, csvCell } from '../src/utils/exporters.js';
import { buildTestCaseHandoff } from '../src/utils/documentHandoff.js';
import { cloneSample } from '../../server/tests/fixtures/sampleTestCases.js';
import { cloneDocumentAnalysis } from '../../server/tests/fixtures/sampleDocument.js';

function cases() {
  return cloneSample().testCases.map((tc) => ({ ...tc, basedOnAssumption: false, assumption: '', requirementIds: [], criteriaIds: [] }));
}

test('status says what a tester must do first', () => {
  const [ready, unclear] = cases();
  assert.equal(caseStatus(ready), 'Ready');
  assert.equal(caseStatus(unclear), 'Needs clarification');
  assert.equal(caseStatus({ ...ready, basedOnAssumption: true }), 'Based on assumption');
});

test('summary counts match the cards', () => {
  const list = cases();
  list.push({ ...list[0], id: 'TC-004', type: 'Edge', priority: 'Low' });
  assert.deepEqual(summaryCounts(list), { total: 4, positive: 1, negative: 1, boundaryEdge: 2, high: 3 });
});

test('search matches any field, and filters combine', () => {
  const list = cases();
  assert.deepEqual(filterCases(list, { query: '31 minutes' }).map((tc) => tc.id), ['TC-002']);
  assert.deepEqual(filterCases(list, { query: 'reset', type: 'Boundary' }).map((tc) => tc.id), ['TC-003']);
  assert.deepEqual(filterCases(list, { query: 'reset 31', type: 'Boundary' }).map((tc) => tc.id), []);
  assert.deepEqual(filterCases(list, { type: 'Boundary', priority: 'High' }).map((tc) => tc.id), ['TC-003']);
  assert.equal(filterCases(list, {}).length, 3);
});

test('pages hold 10 rows and a page past the end moves back', () => {
  const rows = Array.from({ length: 23 }, (_, i) => i);
  assert.deepEqual(paginate(rows, 3), { rows: [20, 21, 22], page: 3, pageCount: 3 });
  assert.equal(paginate(rows, 9).page, 3);
  assert.equal(paginate([], 1).pageCount, 1);
});

test('copy text and list helpers', () => {
  const text = casesToText([cases()[1]]);
  assert.match(text, /^TC-002 Use the reset link after 30 minutes\nType: Negative · Priority: High · Status: Needs clarification/);
  assert.match(text, / {2}2\. Wait 31 minutes/);
  assert.deepEqual(mergeLists(['a', 'b'], ['b', 'c']), ['a', 'b', 'c']);
  assert.deepEqual(linesOf(' one \n\n two'), ['one', 'two']);
});

test('CSV keeps commas and line breaks in one cell and blocks every formula start', () => {
  assert.equal(csvCell('a, b\nc'), '"a, b\nc"');
  for (const start of ['=', '+', '-', '@', '\t', '\r']) assert.equal(csvCell(`${start}1`), `"'${start}1"`);
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
});

test('CSV and markdown exports include edits, assumptions and trace links', () => {
  const [tc] = cases();
  const edited = { ...tc, scenario: 'Edited by the tester', basedOnAssumption: true, assumption: 'Links are single use.', requirementIds: ['FR-1'], criteriaIds: ['AC-1'] };
  const csv = testCasesToCsv([edited], { sourceRefs: { 'FR-1': 'p.1 · Login', 'AC-1': 'p.3' } });
  assert.match(csv, /"Based on Assumption","Requirement IDs","Criteria IDs","Source"\r\n/);
  assert.match(csv, /"Edited by the tester"/);
  assert.match(csv, /"Yes: Links are single use\.","FR-1","AC-1","p\.1 · Login; p\.3"\r\n$/);
  const md = testCasesToMarkdown({ ...cloneSample(), testCases: [edited], assumptions: ['X'] });
  assert.match(md, /\*\*Based on an assumption:\*\* Links are single use\./);
  assert.match(md, /\*\*Traces to:\*\* FR-1, AC-1/);
  assert.match(md, /## Assumptions made by the AI\n\n- X/);
});

test('the analyzer handoff carries source refs and AI-suggested criteria ids', () => {
  const analysis = cloneDocumentAnalysis();
  const ids = analysis.functional_requirements.map((r) => r.id);
  const { origin, featureName } = buildTestCaseHandoff({ fileName: 'Login.md', analysis, selectedIds: ids });
  assert.ok(featureName.length > 0);
  assert.deepEqual(origin.requirementIds, ids);
  assert.ok(origin.criteriaIds.length > 0);
  for (const id of origin.aiSuggestedCriteriaIds) assert.ok(origin.criteriaIds.includes(id));
  for (const r of analysis.functional_requirements) if (r.source_ref) assert.equal(origin.sourceRefs[r.id], r.source_ref);
});
