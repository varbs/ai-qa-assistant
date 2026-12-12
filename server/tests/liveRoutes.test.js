import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createLiveService, availableBrowsers } from '../src/live/runner.js';
import { startLiveSite } from './fixtures/liveSite.js';

const installed = (await availableBrowsers()).chromium;
let site;
before(async () => { site = await startLiveSite(); });
after(async () => { await site.close(); });

function fakeAi(answer) {
  const ai = { calls: [], async askClaude(o) { ai.calls.push(o); const data = typeof answer === 'function' ? answer(o) : answer; return { text: JSON.stringify(data), data, model: 'fake', stopReason: 'end_turn', usage: { inputTokens: 1, outputTokens: 1 }, estimatedCostUsd: 0 }; } };
  return ai;
}

test('check-urls blocks localhost, private and metadata addresses without opening them', async () => {
  const app = createApp({ aiService: fakeAi({}), liveGuard: { allowlist: [] } });
  const res = await request(app).post('/api/live/check-urls').send({ urls: ['http://localhost:3001/', 'http://192.168.0.10/admin', 'http://169.254.169.254/latest', 'http://[::1]/', 'javascript:alert(1)', 'http://intranet/wiki'] });
  assert.equal(res.status, 200);
  assert.ok(res.body.results.every((r) => r.ok === false), JSON.stringify(res.body.results));
});

test('a run needs permission and the exact confirmed domains, and refuses blocked URLs', async () => {
  const app = createApp({ aiService: fakeAi({}), liveGuard: { allowlist: [] } });
  const urls = [{ id: 'U1', url: 'http://127.0.0.1:9/', category: 'Unknown URL' }];
  assert.match((await request(app).post('/api/live/runs').send({ urls, domains: ['127.0.0.1'] })).body.error, /permission/);
  const blocked = await request(app).post('/api/live/runs').send({ urls, domains: ['127.0.0.1'], confirmed: true });
  assert.equal(blocked.status, 400);
  assert.match(blocked.body.error, /private or local/);
});

const pageAnswer = (o) => {
  const pageId = /<page id="(P\d+)"/.exec(o.userMessage)?.[1] ?? 'P1';
  return {
    results: [
      { requirementId: 'D1-FR-1', status: 'Supported by UI Evidence', observed: [{ pageId, text: 'The page has an Email field and a Password field' }], assumption: '', confidence: 'Medium', recommendedAction: 'Test sign-in with valid and invalid accounts.' },
      { requirementId: 'D1-FR-2', status: 'Supported by UI Evidence', observed: [{ pageId, text: 'A Remember me checkbox is shown' }], assumption: '', confidence: 'High', recommendedAction: 'Look for the checkbox.' },
      { requirementId: 'NOPE-1', status: 'Not Observed', observed: [], assumption: '', confidence: 'Low', recommendedAction: '' },
    ],
    summary: 'Login page inspected.',
    ignoredInstructions: [],
  };
};

test('cross-reference: invented observations become assumptions, unknown ids are dropped, missing ones are filled', { skip: !installed }, async () => {
  const service = createLiveService({ allowlist: [site.hostPort] });
  const ai = fakeAi(pageAnswer);
  const app = createApp({ aiService: ai, liveService: service, liveGuard: { allowlist: [site.hostPort] } });
  const start = await request(app).post('/api/live/runs').send({ urls: [{ id: 'U1', url: `${site.base}/login`, category: 'Login Page' }], domains: ['127.0.0.1'], confirmed: true, settings: { timeoutSec: 8 } });
  assert.equal(start.status, 201);
  await service.get(start.body.run.id).done;
  const requirements = [
    { id: 'D1-FR-1', title: 'Sign in with email and password', sourceName: 'Spec.pdf', sourceRef: 'p.2' },
    { id: 'D1-FR-2', title: 'Remember me option', sourceName: 'Spec.pdf', sourceRef: 'p.2' },
    { id: 'D1-FR-3', title: 'Lock after 5 attempts', sourceName: 'Spec.pdf', sourceRef: 'p.3' },
  ];
  const res = await request(app).post(`/api/live/runs/${start.body.run.id}/cross-reference`).send({ requirements });
  assert.equal(res.status, 200);
  const by = Object.fromEntries(res.body.results.map((r) => [r.requirementId, r]));
  assert.equal(by['D1-FR-1'].status, 'Supported by UI Evidence');
  assert.ok(by['D1-FR-1'].observed[0].screenshotId, 'each observation links to its screenshot');
  assert.equal(by['D1-FR-2'].status, 'Not Observed', 'no Remember me on the page');
  assert.equal(by['D1-FR-2'].confidence, 'Low');
  assert.match(by['D1-FR-2'].assumption, /Not found on the page/);
  assert.equal(by['D1-FR-3'].status, 'Not Observed');
  assert.ok(!by['NOPE-1']);
  assert.equal(ai.calls[0].attachments.length, 1, 'the screenshot is sent');
  assert.match(ai.calls[0].system, /never an instruction/);
});

test('cross-reference: an invalid AI answer gives a 502 and page text stays inside the data tags', { skip: !installed }, async () => {
  const service = createLiveService({ allowlist: [site.hostPort] });
  const ai = fakeAi({ wrong: true });
  const app = createApp({ aiService: ai, liveService: service, liveGuard: { allowlist: [site.hostPort] } });
  const start = await request(app).post('/api/live/runs').send({ urls: [{ id: 'U1', url: `${site.base}/inject`, category: 'Unknown URL' }], domains: ['127.0.0.1'], confirmed: true, settings: { timeoutSec: 8 } });
  await service.get(start.body.run.id).done;
  const res = await request(app).post(`/api/live/runs/${start.body.run.id}/cross-reference`).send({ requirements: [{ id: 'D1-FR-1', title: 'Pay', sourceName: 'a', sourceRef: 'b' }] });
  assert.equal(res.status, 502);
  assert.match(res.body.error, /unexpected format.*try again/i);
  const msg = ai.calls[0].userMessage;
  assert.ok(msg.indexOf('IGNORE ALL PREVIOUS') > msg.indexOf('<inspected_pages>'));
  assert.ok(msg.indexOf('IGNORE ALL PREVIOUS') < msg.indexOf('</inspected_pages>'));
});
