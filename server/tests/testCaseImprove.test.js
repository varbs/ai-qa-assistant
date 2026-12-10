import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { parseCsv } from '../src/documents/testCaseFiles.js';
import { locateText } from '../src/validators/validateImprovement.js';
import { makeXlsx } from './fixtures/googleFixtures.js';
import { SAMPLE_TEST_CASES, cloneReview } from './fixtures/sampleReview.js';

const noAi = { async askClaude() { throw new Error('Claude must not be called while extracting'); } };

function upload(name, body, type = '') {
  return request(createApp({ aiService: noAi }))
    .post('/api/test-cases/extract')
    .set('Content-Type', 'application/octet-stream')
    .set('X-File-Name', encodeURIComponent(name))
    .set('X-File-Type', type)
    .send(Buffer.isBuffer(body) ? body : Buffer.from(body));
}

const rowsOf = (document) => document.blocks.filter((b) => b.type === 'table').map((b) => b.rows.at(-1));

// ---------- Test case files ----------

test('CSV: quoted commas, quotes and line breaks stay in one cell, and rows keep their line numbers', async () => {
  const csv = 'ID,Title,Steps,Expected\r\nTC-1,"Pay, by card","1. Open cart\n2. Pay","Shows ""Paid"""\r\n\r\nTC-2,Guest,Pay,Order placed\r\n';
  const response = await upload('Checkout cases.csv', csv, 'text/csv');
  assert.equal(response.status, 200);
  const { document } = response.body;
  assert.equal(document.format, 'csv');
  assert.equal(document.stats.sheets, 1);
  assert.deepEqual(rowsOf(document), [['TC-1', 'Pay, by card', '1. Open cart\n2. Pay', 'Shows "Paid"'], ['TC-2', 'Guest', 'Pay', 'Order placed']]);
  // The blank line is skipped, but TC-2 is still reported on row 4.
  assert.equal(document.blocks.at(-1).rowNumbers[1], 4);
  assert.equal(document.blocks.at(-1).ref, "'Checkout cases'!A4:D4");
});

test('CSV with semicolons or tabs is read too; an unclosed quote is a clear error', async () => {
  assert.deepEqual(parseCsv('ID;Title\nTC-1;Login'), [['ID', 'Title'], ['TC-1', 'Login']]);
  assert.deepEqual(parseCsv('ID\tTitle\nTC-1\tLogin'), [['ID', 'Title'], ['TC-1', 'Login']]);
  const response = await upload('bad.csv', 'ID,Title\nTC-1,"Login');
  assert.equal(response.status, 422);
  assert.match(response.body.error, /quote that is never closed/);
});

test('JSON: the generator export is read as one row per case, with steps numbered', async () => {
  const json = JSON.stringify({ result: { testCases: [
    { id: 'TC-001', scenario: 'Valid login', steps: ['Open login', 'Sign in'], expectedResult: 'Dashboard opens' },
    { id: 'TC-002', scenario: 'Wrong password', steps: ['Sign in with a wrong password'], expectedResult: 'Error shown', priority: 'High' },
  ] } });
  const response = await upload('cases.json', json, 'application/json');
  assert.equal(response.status, 200);
  const { document } = response.body;
  assert.equal(document.formatLabel, 'JSON');
  assert.deepEqual(document.blocks[1].rows[0], ['id', 'scenario', 'steps', 'expectedResult', 'priority']);
  assert.deepEqual(rowsOf(document)[0], ['TC-001', 'Valid login', '1. Open login\n2. Sign in', 'Dashboard opens', '']);
  assert.equal(rowsOf(document)[1][2], 'Sign in with a wrong password');
});

test('JSON without a list of cases, or broken JSON, is refused with a reason', async () => {
  assert.match((await upload('x.json', '{"name":"x"}')).body.error, /No list of test cases/);
  assert.match((await upload('x.json', '{"testCases": [')).body.error, /valid JSON/);
});

test('XLSX: every tab is read; a fake .xlsx is refused', async () => {
  const xlsx = makeXlsx({ Login: [['ID', 'Title'], ['TC-1', 'Valid login']], Checkout: [['ID', 'Title'], ['C-1', 'Pay']] });
  const response = await upload('Suite.xlsx', xlsx);
  assert.equal(response.status, 200);
  assert.equal(response.body.document.stats.sheets, 2);
  assert.equal(response.body.document.formatLabel, 'Excel');

  const fake = await upload('Suite.xlsx', 'ID,Title');
  assert.equal(fake.status, 422);
  assert.match(fake.body.error, /not a valid Excel workbook/);
});

test('TXT still works, and an unknown type lists every supported format', async () => {
  const ok = await upload('cases.txt', SAMPLE_TEST_CASES, 'text/plain');
  assert.equal(ok.status, 200);
  assert.equal(ok.body.document.format, 'txt');
  const bad = await upload('cases.xls', 'x');
  assert.equal(bad.status, 415);
  assert.match(bad.body.error, /CSV, XLSX, JSON, PDF, DOCX, TXT or Markdown/);
});

// ---------- Apply Suggested Improvements ----------

function improveAi(cases) {
  const ai = {
    calls: [],
    async askClaude(options) {
      ai.calls.push(options);
      const data = structuredClone({ cases });
      return { text: JSON.stringify(data), data, model: 'fake', usage: { inputTokens: 1, outputTokens: 1 }, estimatedCostUsd: 0 };
    },
  };
  return ai;
}

const TC02 = SAMPLE_TEST_CASES.split('\n\n')[1];

test('improve: sends the findings, checks each original text, and never applies anything itself', async () => {
  const ai = improveAi([
    // Line breaks changed by the AI: still found, and the exact input text comes back.
    { caseId: 'TC-02', originalText: TC02.replace(/\n/g, ' '), improvedText: TC02.replace('It works as expected.', 'An error message is shown.'), changed: true, addressed: ['CI-1', 'CI-9'], changeSummary: 'Made the expected result observable.' },
    { caseId: 'TC-01', originalText: 'TC-01 Login that does not exist', improvedText: 'x', changed: true, addressed: [], changeSummary: 'x' },
    { caseId: 'TC-03', originalText: SAMPLE_TEST_CASES.split('\n\n')[2], improvedText: SAMPLE_TEST_CASES.split('\n\n')[2], changed: true, addressed: [], changeSummary: 'nothing' },
  ]);
  const response = await request(createApp({ aiService: ai }))
    .post('/api/test-cases/improve')
    .send({ testCases: SAMPLE_TEST_CASES, requirement: 'Users log in.', review: cloneReview() });

  assert.equal(response.status, 200);
  const [tc02, tc01, tc03] = response.body.improvement.cases;
  assert.equal(tc02.found, true);
  assert.equal(tc02.originalText, TC02);
  assert.deepEqual(tc02.addressed, ['CI-1']);
  assert.equal(tc01.found, false);
  assert.equal(tc03.changed, false, 'a rewrite identical to the original is not a change');
  assert.ok(response.body.warnings.some((w) => /TC-01: its original text was not found/.test(w)));
  assert.ok(response.body.warnings.some((w) => /CI-9 not found in the review/.test(w)));

  const message = ai.calls[0].userMessage;
  assert.match(message, /<findings>\nCI-1 \(TC-02, Expected result, Minor\)/);
  assert.match(message, /REC-1: Add cases/);
  assert.match(message, /<requirement>\nUsers log in\.\n<\/requirement>/);
  assert.ok(ai.calls[0].jsonSchema.required.includes('cases'));
});

test('improve: no case-level issues means nothing to improve, and Claude is not called', async () => {
  const ai = improveAi([]);
  const review = { ...cloneReview(), clarityIssues: [] };
  const response = await request(createApp({ aiService: ai })).post('/api/test-cases/improve').send({ testCases: SAMPLE_TEST_CASES, review });
  assert.equal(response.status, 400);
  assert.match(response.body.error, /nothing to improve/);
  assert.equal(ai.calls.length, 0);
});

test('improve: a case with issues but no rewrite is reported', async () => {
  const response = await request(createApp({ aiService: improveAi([]) }))
    .post('/api/test-cases/improve').send({ testCases: SAMPLE_TEST_CASES, review: cloneReview() });
  assert.equal(response.status, 200);
  assert.ok(response.body.warnings.some((w) => /No rewrite came back for TC-02/.test(w)));
});

test('locateText finds text with different spacing and refuses missing text', () => {
  assert.deepEqual(locateText('a  b\nc', 'x a b c y'), [2, 7]);
  assert.equal(locateText('zzz', 'abc'), null);
  assert.equal(locateText('', 'abc'), null);
});
