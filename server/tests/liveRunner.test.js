import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createLiveService, normalizeSettings, availableBrowsers } from '../src/live/runner.js';
import { startLiveSite } from './fixtures/liveSite.js';

// These tests drive a real headless Chromium against local pages. They are skipped
// when Chromium is not installed (for example in CI without "npx playwright install chromium").
const installed = (await availableBrowsers()).chromium;
let site;
before(async () => { site = await startLiveSite(); });
after(async () => { await site.close(); });

const settings = (extra = {}) => normalizeSettings({ timeoutSec: 8, capture: { screenshots: true }, ...extra });
const waitFor = async (fn, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); }
  throw new Error('timed out');
};

test('page inspection: an accessible page and a failing one in the same run', { skip: !installed }, async () => {
  const service = createLiveService({ allowlist: [site.hostPort] });
  const run = service.start({ urls: [{ id: 'U1', url: `${site.base}/about`, category: 'Application URL' }, { id: 'U2', url: `${site.base}/missing-page-x`, category: 'Unknown URL' }, { id: 'U3', url: `${site.base}/forbidden`, category: 'Unknown URL' }], settings: settings() });
  await service.get(run.id).done;
  const state = service.state(run.id);
  assert.equal(state.status, 'done');
  assert.equal(state.urls[0].status, 'Accessible');
  assert.equal(state.urls[2].status, 'Authentication Required');
  const page = state.pages.find((p) => p.urlId === 'U1');
  assert.equal(page.title, 'About');
  assert.deepEqual(page.headings, ['About']);
  assert.ok(page.screenshotId);
  assert.equal(service.screenshot(run.id, page.screenshotId).subarray(1, 4).toString(), 'PNG');
  assert.ok(state.pages.find((p) => p.urlId === 'U2').failedRequests.some((f) => /HTTP 404/.test(f)));
  assert.equal(state.pages[0].text, undefined, 'page text stays on the server');
});

test('redirects: same host is followed, another host is blocked and a sign-in host is reported', { skip: !installed }, async () => {
  const service = createLiveService({ allowlist: [site.hostPort] });
  const run = service.start({ urls: [{ id: 'U1', url: `${site.base}/hop`, category: 'Unknown URL' }, { id: 'U2', url: `${site.base}/away`, category: 'Unknown URL' }], settings: settings() });
  await service.get(run.id).done;
  const state = service.state(run.id);
  assert.equal(state.urls[0].status, 'Accessible');
  assert.match(state.pages[0].url, /\/about$/);
  assert.equal(state.urls[1].status, 'Authentication Required');
  assert.match(state.urls[1].error, /sign-in page on accounts\.example\.com/);
});

test('read-only: a POST made by the page is blocked, and navigation skips other hosts and destructive links', { skip: !installed }, async () => {
  const service = createLiveService({ allowlist: [site.hostPort] });
  const run = service.start({ urls: [{ id: 'U1', url: `${site.base}/post-on-load`, category: 'Unknown URL' }, { id: 'U2', url: `${site.base}/`, category: 'Application URL' }], settings: settings({ mode: 'navigation', depth: 1, maxPages: 5 }) });
  await service.get(run.id).done;
  assert.ok(!site.hits.includes('POST /track'), 'the POST never reached the site');
  const state = service.state(run.id);
  assert.ok(state.pages[0].blocked.some((b) => /POST .*read-only/.test(b)));
  assert.ok(site.hits.includes('GET /about'));
  assert.ok(!site.hits.includes('GET /delete-account'));
});

test('sign-in asks first; approving signs in, and the password never appears in state', { skip: !installed }, async () => {
  const service = createLiveService({ allowlist: [site.hostPort] });
  const run = service.start({ urls: [{ id: 'U1', url: `${site.base}/login`, category: 'Login Page' }], settings: settings({ auth: 'account' }), credentials: { username: 'qa@example.com', password: 'S3cret-test-pw' } });
  const asked = await waitFor(() => service.state(run.id).approval);
  assert.equal(asked.kind, 'sign-in');
  assert.equal(service.state(run.id).status, 'waiting');
  service.answer(run.id, asked.id, 'approve');
  await service.get(run.id).done;
  const state = service.state(run.id);
  assert.ok(site.hits.includes('POST /login'));
  assert.ok(state.pages.some((p) => p.title === 'Dashboard'));
  assert.ok(!JSON.stringify(state).includes('S3cret-test-pw'));
  assert.ok(!JSON.stringify(service.pagesForAi(run.id)).includes('S3cret-test-pw'));
  assert.equal(service.get(run.id).credentials, null, 'credentials are dropped when the run ends');
});

test('a sign-in form on a normal page is reported as Authentication Required with public access', { skip: !installed }, async () => {
  const service = createLiveService({ allowlist: [site.hostPort] });
  const run = service.start({ urls: [{ id: 'U1', url: `${site.base}/secure`, category: 'Application URL' }], settings: settings() });
  await service.get(run.id).done;
  assert.equal(service.state(run.id).urls[0].status, 'Authentication Required');
});

test('pause holds the run, resume continues, stop ends it with partial results', { skip: !installed }, async () => {
  const service = createLiveService({ allowlist: [site.hostPort] });
  const run = service.start({ urls: [{ id: 'U1', url: `${site.base}/about`, category: 'Unknown URL' }, { id: 'U2', url: `${site.base}/`, category: 'Unknown URL' }, { id: 'U3', url: `${site.base}/slow`, category: 'Unknown URL' }], settings: settings({ timeoutSec: 30 }) });
  service.pause(run.id);
  assert.equal(service.state(run.id).status, 'paused');
  await new Promise((r) => setTimeout(r, 1500));
  const pausedPages = service.state(run.id).pages.length;
  assert.ok(pausedPages <= 1, 'nothing more happens while paused');
  service.resume(run.id);
  await waitFor(() => service.state(run.id).urls[2].status === 'Inspecting');
  const t = Date.now();
  const state = await service.stop(run.id);
  assert.ok(Date.now() - t < 5000, 'stop does not wait for the slow page');
  assert.equal(state.status, 'stopped');
  assert.equal(state.urls[0].status, 'Accessible');
  assert.equal(state.urls[2].status, 'Skipped', 'a page that never loaded is not counted as inspected');
  assert.ok(!state.log.some((l) => l.status === 'in_progress'));
  assert.ok(state.log.some((l) => /Stopped by you/.test(l.text)));
});
