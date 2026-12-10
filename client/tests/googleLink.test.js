import { test } from 'node:test';
import assert from 'node:assert/strict';
import { googleLinkProblem, googleLinkKind, urlErrorKind, groupSheetBlocks, describeStats } from '../src/utils/documentFormat.js';
// The server's own reader makes the blocks, so the preview is tested on real output.
import { sheetsToBlocks, readWorkbook } from '../../server/src/documents/xlsx.js';
import { finalizeBlocks, documentStats } from '../../server/src/documents/structure.js';
import { makeXlsx, SAMPLE_SHEETS } from '../../server/tests/fixtures/googleFixtures.js';

test('Google Docs and Sheets links pass the quick check; others say why', () => {
  assert.equal(googleLinkProblem('https://docs.google.com/document/d/1AbCdEfGhIjKlMnOp/edit?usp=sharing'), '');
  assert.equal(googleLinkProblem('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOp/edit#gid=0'), '');
  assert.match(googleLinkProblem(''), /Paste a link/);
  assert.match(googleLinkProblem('docs.google.com/document/d/1AbCdEfGhIjKlMnOp'), /isn't a valid link/);
  assert.match(googleLinkProblem('https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOp/edit'), /not Slides/);
  assert.match(googleLinkProblem('https://drive.google.com/drive/folders/1AbC'), /not Slides/);
  assert.match(googleLinkProblem('https://docs.google.com.evil.com/document/d/1AbCdEfGhIjKlMnOp'), /isn't a supported link/);
  assert.match(googleLinkProblem('http://docs.google.com/document/d/1AbCdEfGhIjKlMnOp'), /isn't a supported link/);
  assert.equal(googleLinkKind('https://docs.google.com/spreadsheets/d/x'), 'Google Sheets');
});

test('each import error gets the design title and the right recovery', () => {
  assert.deepEqual(urlErrorKind(403), { title: 'Restricted document', action: 'retry' });
  assert.deepEqual(urlErrorKind(404), { title: 'Document unavailable', action: 'edit' });
  assert.deepEqual(urlErrorKind(400, 'Only Google Docs and Google Sheets are supported, not Slides, Forms'), { title: 'Unsupported Google link', action: 'edit' });
  assert.equal(urlErrorKind(422, 'This document is empty.').title, 'Document is empty');
  assert.equal(urlErrorKind(422, 'could not be read as cells').title, 'Unsupported structure');
  assert.equal(urlErrorKind(413).title, 'Document is too large');
  assert.deepEqual(urlErrorKind(504), { title: 'Request timed out', action: 'retry' });
  assert.equal(urlErrorKind(undefined).action, 'retry');
});

test('the sheet preview rebuilds every tab as a grid with row numbers', () => {
  const blocks = finalizeBlocks(sheetsToBlocks(readWorkbook(makeXlsx(SAMPLE_SHEETS))));
  const sheets = groupSheetBlocks(blocks);
  assert.deepEqual(sheets.map((s) => [s.name, s.range]), [['Requirements', 'A1:B3'], ['Criteria', 'A1:B2'], ['Security notes', 'A1:B3']]);
  assert.deepEqual(sheets[0].columns, ['A', 'B']);
  assert.deepEqual(sheets[0].rows, [
    { number: 1, cells: ['ID', 'Requirement'] },
    { number: 2, cells: ['R1', 'Registered users log in with email and password'] },
    { number: 3, cells: ['R3', 'Lock the account after 5 failed attempts'] },
  ]);
  assert.equal(describeStats(documentStats(blocks)), `3 sheets · 5 rows · ${documentStats(blocks).characters.toLocaleString()} characters`);
});
