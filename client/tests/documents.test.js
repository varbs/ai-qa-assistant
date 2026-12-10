import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkFileBeforeUpload, formatBytes, describeStats } from '../src/utils/documentFormat.js';
import { documentAnalysisToMarkdown } from '../src/utils/exporters.js';
import { cloneDocumentAnalysis } from '../../server/tests/fixtures/sampleDocument.js';

test('files are checked before upload: type, empty and size', () => {
  assert.equal(checkFileBeforeUpload({ name: 'spec.PDF', size: 2048 }), '');
  assert.match(checkFileBeforeUpload({ name: 'spec.doc', size: 2048 }), /not supported/);
  assert.match(checkFileBeforeUpload({ name: 'spec.md', size: 0 }), /empty/);
  assert.match(checkFileBeforeUpload({ name: 'spec.md', size: 11 * 1024 * 1024 }), /10 MB/);
});

test('sizes and document stats read naturally', () => {
  assert.equal(formatBytes(248 * 1024), '248 KB');
  assert.equal(formatBytes(2.1 * 1024 * 1024), '2.1 MB');
  assert.equal(describeStats({ pages: 4, sections: 5, lists: 1, tables: 1, characters: 1234 }), '4 pages · 5 sections · 1 list · 1 table · 1,234 characters');
});

test('the document analysis export labels AI-suggested criteria and keeps sources', () => {
  const md = documentAnalysisToMarkdown(cloneDocumentAnalysis(), 'Login.docx');
  assert.match(md, /^# Requirement analysis: Login\.docx/);
  assert.match(md, /\*\*AC-3\*\* \[AI-suggested, not in the document\]/);
  assert.match(md, /\*\*FR-1\*\* Sign in with email and password \(F-1\).*_\(source: 2\. Functional requirements\)_/);
  assert.match(md, /Given a registered user, when they enter a valid email and password, then the dashboard opens/);
});
