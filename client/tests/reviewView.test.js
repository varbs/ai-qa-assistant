import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReviewRequirement, sheetTabs, guessMapping, sheetToText, issueRows, reviewMetrics,
  qualityBars, cleanShare, missingScenariosHandoff, documentToText,
} from '../src/utils/reviewView.js';
import { cloneReview } from '../../server/tests/fixtures/sampleReview.js';
import { sheetsToBlocks, readWorkbook } from '../../server/src/documents/xlsx.js';
import { finalizeBlocks } from '../../server/src/documents/structure.js';
import { makeXlsx } from '../../server/tests/fixtures/googleFixtures.js';

test('the three context boxes become one labelled requirement, skipping empty ones', () => {
  assert.equal(buildReviewRequirement({ requirements: ' Users log in. ', criteria: '', feature: 'Login on web' }),
    'Related requirements:\nUsers log in.\n\nFeature description:\nLogin on web');
  assert.equal(buildReviewRequirement({}), '');
});

test('a sheet of test cases is split by tab, mapped by header, and sent row by row', () => {
  const blocks = finalizeBlocks(sheetsToBlocks(readWorkbook(makeXlsx({
    Checkout: [['ID', 'Title', 'Steps', 'Expected Result', 'Owner'], ['TC-1', 'Pay by card', 'Open cart · Pay', 'Order created', 'Ana'], ['TC-2', 'Guest pays', '', 'Guest order placed', 'Ben']],
    Promo: [['Test Case ID', 'Scenario'], ['P-1', 'Expired code']],
  }))));
  const tabs = sheetTabs(blocks);
  assert.deepEqual(tabs.map((t) => [t.name, t.rows.length]), [['Checkout', 2], ['Promo', 1]]);

  const mapping = guessMapping(tabs[0].header);
  assert.deepEqual(mapping, { id: 0, title: 1, preconditions: -1, steps: 2, testData: -1, expected: 3 });
  assert.equal(sheetToText(tabs[0], mapping),
    'ID: TC-1\nTitle: Pay by card\nSteps: Open cart · Pay\nExpected result: Order created\n\nID: TC-2\nTitle: Guest pays\nExpected result: Guest order placed');
  assert.deepEqual(guessMapping(tabs[1].header), { id: 0, title: 1, preconditions: -1, steps: -1, testData: -1, expected: -1 });
  // An unmapped column (Owner) is never sent.
  assert.doesNotMatch(sheetToText(tabs[0], mapping), /Ana/);
});

test('an uploaded document becomes plain text', () => {
  assert.equal(documentToText([{ type: 'heading', text: 'Cases' }, { type: 'list', items: ['TC-1', 'TC-2'] }, { type: 'paragraph', text: ' ' }]), 'Cases\n\n- TC-1\n- TC-2');
});

test('issues join missing scenarios and clarity issues, most severe first', () => {
  const rows = issueRows(cloneReview());
  assert.deepEqual(rows.map((r) => [r.caseId, r.type, r.severity]), [['Suite', 'Missing scenario', 'Major'], ['TC-02', 'Expected result', 'Minor']]);
  assert.equal(rows[1].quote, 'It works as expected');
  assert.deepEqual(reviewMetrics(cloneReview()), { reviewed: 3, issues: 2, missing: 1, duplicates: 2 });
});

test('the quality panel only counts what the review found, and never scores coverage it did not assess', () => {
  const review = cloneReview();
  const bars = qualityBars(review, true);
  assert.deepEqual(bars.map((b) => b.label), ['Requirement coverage', 'Step clarity', 'Expected result quality',
    'Preconditions completeness', 'Test data completeness', 'Test case uniqueness']);
  assert.deepEqual(bars[0], { label: 'Requirement coverage', value: null, text: '1 missing scenario' });
  assert.equal(bars[2].text, '2 of 3 cases have no issue');
  assert.equal(bars[5].text, '1 of 3 cases are not duplicated');
  assert.equal(qualityBars(review, false)[0].text, 'Not assessed: no requirement given');
  assert.deepEqual(cleanShare(review), { clean: 2, total: 3, share: 2 / 3 });
  assert.deepEqual(cleanShare({ ...review, casesReviewed: 0 }), { clean: 0, total: 0, share: 0 });
});

test('missing scenarios go to the generator with the requirement; none means no handoff', () => {
  const handoff = missingScenariosHandoff(cloneReview(), 'Users log in.');
  assert.match(handoff.requirement, /^Users log in\.\n\nMissing scenarios found by the Test Case Reviewer:\n- GAP-1: No case checks the lockout/);
  assert.match(handoff.context, /only for the missing scenarios/);
  assert.equal(missingScenariosHandoff({ ...cloneReview(), coverageGaps: [] }, ''), null);
});

import { detectCaseIds, locateCase, applyImprovements, sheetRowMap, mappedRowCount } from '../src/utils/reviewView.js';

test('test case ids are detected in pasted text, each once', () => {
  const text = 'TC-01 Login\nSteps: open\n\n- TC_02 Wrong password\n**TC-03** Locked\nID: LOGIN-7 Reset\nStep 1 open\nTC-01 again';
  assert.deepEqual(detectCaseIds(text), ['TC-01', 'TC_02', 'TC-03', 'LOGIN-7']);
  assert.deepEqual(detectCaseIds('Just some notes\nwith no ids'), []);
});

test('issues point at the sheet row, or the line in text; suite findings point nowhere', () => {
  const tab = { header: ['ID', 'Title'], rows: [['TC-1', 'A'], ['', ''], ['TC-2', 'B']], rowNumbers: [2, 3, 5] };
  const mapping = { id: 0, title: 1 };
  assert.deepEqual(sheetRowMap(tab, mapping), { 'TC-1': 2, 'TC-2': 5 });
  assert.equal(mappedRowCount(tab, mapping), 2);
  assert.equal(locateCase('TC-2', { rowMap: { 'TC-2': 5 }, testCases: '' }), 'Row 5');
  assert.equal(locateCase('TC-9', { rowMap: { 'TC-2': 5 }, testCases: 'TC-9' }), '');
  const sent = { testCases: 'TC-1 Login\nSteps: x\n\nTC-10 Other\nTC-2 Reset' };
  assert.equal(locateCase('TC-1', sent), 'Line 1');
  assert.equal(locateCase('TC-2', sent), 'Line 5', 'TC-2 is not matched inside TC-10');
  assert.equal(locateCase('Suite', sent), '');
});

test('only approved, found rewrites are applied, and the rest of the text is untouched', () => {
  const text = 'TC-1 A\nExpected: works\n\nTC-2 B\nExpected: fine\n\nTC-3 C';
  const cases = [
    { caseId: 'TC-1', changed: true, found: true, originalText: 'TC-1 A\nExpected: works', improvedText: 'TC-1 A\nExpected: Dashboard opens' },
    { caseId: 'TC-2', changed: true, found: true, originalText: 'TC-2 B\nExpected: fine', improvedText: 'TC-2 B\nExpected: Error shown' },
    { caseId: 'TC-3', changed: true, found: false, originalText: 'TC-3 X', improvedText: 'nope' },
  ];
  const { text: out, applied } = applyImprovements(text, cases, new Set(['TC-2', 'TC-3']));
  assert.equal(applied, 1);
  assert.equal(out, 'TC-1 A\nExpected: works\n\nTC-2 B\nExpected: Error shown\n\nTC-3 C');
  assert.equal(applyImprovements(text, cases, new Set(['TC-1', 'TC-2'])).text, 'TC-1 A\nExpected: Dashboard opens\n\nTC-2 B\nExpected: Error shown\n\nTC-3 C');
});
