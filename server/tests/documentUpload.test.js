import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { SAMPLE_MARKDOWN } from './fixtures/sampleDocument.js';
import { fakePdfjs, fakeMammoth, notInstalled } from './fixtures/fakeDocumentLoaders.js';

const PDF_HEADER = '%PDF-1.7\n';
const ZIP_HEADER = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);

function upload(app, { name, type = '', body }) {
  return request(app)
    .post('/api/requirements/extract')
    .set('Content-Type', 'application/octet-stream')
    .set('X-File-Name', encodeURIComponent(name))
    .set('X-File-Type', type)
    .send(Buffer.isBuffer(body) ? body : Buffer.from(body));
}

const noAi = { async askClaude() { throw new Error('Claude must not be called while extracting'); } };

// ---------- Valid files ----------

test('a valid Markdown file is extracted with headings, lists and tables in order', async () => {
  const response = await upload(createApp({ aiService: noAi }), { name: 'Login spec.md', type: 'text/markdown', body: SAMPLE_MARKDOWN });

  assert.equal(response.status, 200);
  const { document } = response.body;
  assert.equal(document.fileName, 'Login spec.md');
  assert.equal(document.format, 'md');
  assert.deepEqual(document.blocks.map((b) => b.type), [
    'heading', 'heading', 'paragraph', 'heading', 'list', 'heading', 'table', 'heading', 'paragraph',
  ]);
  assert.equal(document.blocks[4].items.length, 3);
  assert.deepEqual(document.blocks[6].rows[1], ['Valid email and password', 'Dashboard opens']);
  assert.equal(document.blocks[8].ref, '4. Security notes');
  assert.equal(document.stats.sections, 5);
  assert.equal(document.stats.tables, 1);
  assert.equal(document.tooLong, false);
});

test('a valid TXT file is extracted into paragraphs and lists', async () => {
  const text = 'Password reset\n\nUsers can reset their password by email.\nThe link expires after 30 minutes.\n\n1. Open the login page\n2. Click Forgot password';
  const response = await upload(createApp({ aiService: noAi }), { name: 'reset.txt', type: 'text/plain', body: text });

  assert.equal(response.status, 200);
  const blocks = response.body.document.blocks;
  assert.equal(blocks[1].text, 'Users can reset their password by email. The link expires after 30 minutes.');
  assert.equal(blocks[2].type, 'list');
  assert.equal(blocks[2].ordered, true);
});

test('a valid PDF is extracted with page numbers, headings and list items', async () => {
  const pdfjs = fakePdfjs([
    [
      { str: 'Login Specification', y: 760, size: 20 },
      { str: 'Users sign in with an email and a', y: 720 },
      { str: 'password.', y: 706 },
      { str: '• Lock the account after 5 failed attempts.', y: 670 },
    ],
    [
      { str: 'Security notes', y: 760, size: 16 },
      { str: 'Accounts are locked after 3 unsuccessful attempts.', y: 730 },
    ],
  ]);
  const app = createApp({ aiService: noAi, documentLoaders: { pdfjs, mammoth: notInstalled } });
  const response = await upload(app, { name: 'spec.pdf', type: 'application/pdf', body: `${PDF_HEADER}fake body` });

  assert.equal(response.status, 200);
  const blocks = response.body.document.blocks;
  assert.deepEqual(blocks.map((b) => [b.type, b.page]), [
    ['heading', 1], ['paragraph', 1], ['list', 1], ['heading', 2], ['paragraph', 2],
  ]);
  assert.equal(blocks[1].text, 'Users sign in with an email and a password.');
  assert.equal(blocks[4].ref, 'p.2 · Security notes');
  assert.equal(response.body.document.stats.pages, 2);
});

test('a valid DOCX is extracted with headings, nested lists and tables', async () => {
  const html = '<h1>Login</h1><p>Users sign in &amp; out.</p><ul><li>Email<ul><li>Format check</li></ul></li><li>Password</li></ul>'
    + '<table><tr><td><p>Input</p></td><td><p>Result</p></td></tr><tr><td>Wrong password</td><td>Error</td></tr></table>';
  const app = createApp({ aiService: noAi, documentLoaders: { pdfjs: notInstalled, mammoth: fakeMammoth(html) } });
  const response = await upload(app, {
    name: 'spec.docx',
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    body: Buffer.concat([ZIP_HEADER, Buffer.from('rest')]),
  });

  assert.equal(response.status, 200);
  const blocks = response.body.document.blocks;
  assert.deepEqual(blocks.map((b) => b.type), ['heading', 'paragraph', 'list', 'table']);
  assert.equal(blocks[1].text, 'Users sign in & out.');
  assert.deepEqual(blocks[2].items, ['Email', '– Format check', 'Password']);
  assert.deepEqual(blocks[3].rows, [['Input', 'Result'], ['Wrong password', 'Error']]);
});

// ---------- Invalid files ----------

test('an unsupported file type is rejected', async () => {
  const response = await upload(createApp({ aiService: noAi }), { name: 'tool.exe', type: 'application/x-msdownload', body: 'MZ...' });
  assert.equal(response.status, 415);
  assert.match(response.body.error, /not supported/);
});

test('a type that does not match the extension is rejected', async () => {
  const response = await upload(createApp({ aiService: noAi }), { name: 'notes.txt', type: 'image/png', body: 'hello' });
  assert.equal(response.status, 415);
  assert.match(response.body.error, /does not match/);
});

test('a file over 10 MB is rejected with a clear message', async () => {
  const big = Buffer.alloc(10 * 1024 * 1024 + 1, 'a');
  const response = await upload(createApp({ aiService: noAi }), { name: 'big.txt', type: 'text/plain', body: big });
  assert.equal(response.status, 413);
  assert.match(response.body.error, /too large.*10 MB/);
});

test('an empty file is rejected', async () => {
  const response = await upload(createApp({ aiService: noAi }), { name: 'empty.md', body: Buffer.alloc(0) });
  assert.equal(response.status, 400);
  assert.match(response.body.error, /empty/);
});

test('a file with only blank lines is rejected as empty', async () => {
  const response = await upload(createApp({ aiService: noAi }), { name: 'blank.txt', body: '\n\n   \n' });
  assert.equal(response.status, 422);
  assert.match(response.body.error, /no text/);
});

test('a file named .pdf that is not a PDF is rejected, whatever its extension says', async () => {
  const response = await upload(createApp({ aiService: noAi }), { name: 'spec.pdf', type: 'application/pdf', body: 'just text' });
  assert.equal(response.status, 422);
  assert.match(response.body.error, /not a valid PDF/);
});

test('a file named .docx that is not a Word file is rejected', async () => {
  const response = await upload(createApp({ aiService: noAi }), { name: 'spec.docx', body: 'just text' });
  assert.equal(response.status, 422);
  assert.match(response.body.error, /not a valid Word document/);
});

test('binary data named .txt is rejected', async () => {
  const response = await upload(createApp({ aiService: noAi }), { name: 'notes.txt', body: Buffer.from([0x68, 0x00, 0xff, 0x10]) });
  assert.equal(response.status, 422);
  assert.match(response.body.error, /could not be read as text/);
});

test('a corrupted PDF gives a clear error', async () => {
  const pdfjs = fakePdfjs([], { openError: Object.assign(new Error('Invalid PDF structure'), { name: 'InvalidPDFException' }) });
  const app = createApp({ aiService: noAi, documentLoaders: { pdfjs, mammoth: notInstalled } });
  const response = await upload(app, { name: 'broken.pdf', body: `${PDF_HEADER}garbage` });
  assert.equal(response.status, 422);
  assert.match(response.body.error, /could not be opened/);
});

test('a password-protected PDF gets its own message', async () => {
  const pdfjs = fakePdfjs([], { openError: Object.assign(new Error('No password given'), { name: 'PasswordException' }) });
  const app = createApp({ aiService: noAi, documentLoaders: { pdfjs, mammoth: notInstalled } });
  const response = await upload(app, { name: 'locked.pdf', body: `${PDF_HEADER}x` });
  assert.equal(response.status, 422);
  assert.match(response.body.error, /password-protected/);
});

test('a scanned PDF with no text explains that OCR is not supported', async () => {
  const pdfjs = fakePdfjs([[], []]);
  const app = createApp({ aiService: noAi, documentLoaders: { pdfjs, mammoth: notInstalled } });
  const response = await upload(app, { name: 'scan.pdf', body: `${PDF_HEADER}x` });
  assert.equal(response.status, 422);
  assert.match(response.body.error, /scanned image.*OCR/);
});

test('a corrupted DOCX gives a clear error', async () => {
  const mammoth = fakeMammoth('', { error: new Error('Could not find main document part') });
  const app = createApp({ aiService: noAi, documentLoaders: { pdfjs: notInstalled, mammoth } });
  const response = await upload(app, { name: 'broken.docx', body: ZIP_HEADER });
  assert.equal(response.status, 422);
  assert.match(response.body.error, /could not be opened/);
});

test('when a reader is not installed, the error says which files still work', async () => {
  const app = createApp({ aiService: noAi, documentLoaders: { pdfjs: notInstalled, mammoth: notInstalled } });
  const response = await upload(app, { name: 'spec.pdf', body: `${PDF_HEADER}x` });
  assert.equal(response.status, 501);
  assert.match(response.body.error, /TXT or Markdown/);
});

test('the file name is cleaned: no folders or control characters', async () => {
  const response = await upload(createApp({ aiService: noAi }), { name: '../../etc/\u0007spec.md', body: '# Hi\n\nText' });
  assert.equal(response.status, 200);
  assert.equal(response.body.document.fileName, 'spec.md');
});
