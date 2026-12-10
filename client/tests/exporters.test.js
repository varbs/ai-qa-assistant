import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analysisToMarkdown,
  testCasesToMarkdown,
  testCasesToCsv,
  reviewToMarkdown,
  bugReportToMarkdown,
  fileName,
} from '../src/utils/exporters.js';
// The server tests already have realistic sample answers, so we reuse them here.
import { sampleAnalysis } from '../../server/tests/fixtures/sampleAnalysis.js';
import { cloneSample } from '../../server/tests/fixtures/sampleTestCases.js';
import { cloneReview } from '../../server/tests/fixtures/sampleReview.js';
import { cloneBugReport } from '../../server/tests/fixtures/sampleBugReport.js';

test('analysis markdown has every section and the review note', () => {
  const md = analysisToMarkdown(sampleAnalysis);
  for (const heading of ['Functional requirements', 'Acceptance criteria', 'Ambiguities and gaps',
    'Potential risks', 'Clarification questions', 'Assumptions']) {
    assert.match(md, new RegExp(`## ${heading}`));
  }
  assert.match(md, /FR-1/);
  assert.match(md, /Nothing here has been run or verified/);
});

test('test case markdown numbers the steps and flags cases that need clarification', () => {
  const md = testCasesToMarkdown(cloneSample());
  assert.match(md, /## TC-002 Use the reset link after 30 minutes/);
  assert.match(md, /1\. Request a reset link\n2\. Wait 31 minutes/);
  assert.match(md, /\*\*Needs clarification:\*\* Ask what message/);
});

test('test case CSV has the spec columns and one row per case', () => {
  const data = cloneSample();
  const lines = testCasesToCsv(data.testCases).trim().split('\r\n');
  assert.match(lines[0], /^"Test Case ID","Test Scenario","Preconditions","Test Steps","Test Data","Expected Result","Test Type","Priority"/);
  // Steps hold line breaks inside quotes, so count rows by their id instead of by lines.
  for (const tc of data.testCases) assert.ok(lines.some((line) => line.startsWith(`"${tc.id}"`)));
});

test('CSV escapes quotes and blocks spreadsheet formulas', () => {
  const tc = cloneSample().testCases[0];
  tc.scenario = 'Name with "quotes"';
  tc.expectedResult = '=HYPERLINK("http://example.com")';
  const csv = testCasesToCsv([tc]);
  assert.match(csv, /"Name with ""quotes"""/);
  assert.match(csv, /"'=HYPERLINK/);
});

test('review markdown never claims coverage when no requirement was given', () => {
  const review = { ...cloneReview(), coverageGaps: [] };
  assert.match(reviewToMarkdown(review, false), /Not assessed/);
  assert.match(reviewToMarkdown(review, true), /not proof of complete coverage/);
  assert.match(reviewToMarkdown(cloneReview(), true), /GAP-1/);
});

test('bug report markdown uses the edited fields and marks missing parts', () => {
  const report = cloneBugReport();
  report.title = 'Edited title';
  report.stepsToReproduce = [];
  report.environment = [];
  const md = bugReportToMarkdown(report);
  assert.match(md, /^# Edited title/);
  assert.match(md, /## Steps to reproduce\n_Not provided_/);
  assert.match(md, /## Environment\n_Not provided_/);
  assert.match(md, /Severity: Critical/);
  assert.match(md, /Frequency: Does this happen every time/);
});

test('file names include the date', () => {
  assert.equal(fileName('bug-report', 'md', new Date('2026-12-10T12:00:00Z')), 'bug-report-2026-12-10.md');
});
