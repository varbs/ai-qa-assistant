import express, { Router } from 'express';
import { AppError } from '../utils/AppError.js';
import { askForJson } from './testCases.js';
import { checkUrl } from '../live/netGuard.js';
import { createLiveService, normalizeSettings, availableBrowsers } from '../live/runner.js';
import { LIVE_CROSS_SYSTEM_PROMPT, LIVE_CROSS_SCHEMA, buildLiveCrossMessage } from '../prompts/liveCrossReference.js';
import { validateLiveCross } from '../validators/validateLiveCross.js';

const CATEGORIES = ['Application URL', 'Login Page', 'Staging Environment', 'Production Environment', 'Documentation', 'API Reference', 'External Reference', 'Unknown URL'];
const MAX_SCREENSHOTS_FOR_AI = 6;

function readCredentials(body) {
  const c = body?.credentials;
  if (!c) return null;
  if (typeof c.username !== 'string' || typeof c.password !== 'string' || !c.username.trim() || !c.password) {
    throw new AppError(400, 'Enter both the test user name and password, or choose "Public pages only".');
  }
  if (c.username.length > 200 || c.password.length > 200) throw new AppError(400, 'The test account details are too long.');
  return { username: c.username, password: c.password };
}

/**
 * Live URL inspection. Only URLs the user selected and confirmed are opened, after the
 * network guard checks them. Credentials stay in this server's memory for one run only.
 */
export function createLiveRouter(aiService, { service = createLiveService(), guardOptions } = {}) {
  const router = Router();
  router.use(express.json({ limit: '1mb' }));

  router.get('/browsers', async (req, res) => {
    res.json({ browsers: await availableBrowsers(), limits: service.LIMITS });
  });

  // Checks addresses without opening them: valid, http(s), public. Used by Add URL and Refresh URL Status.
  router.post('/check-urls', async (req, res) => {
    const urls = req.body?.urls;
    if (!Array.isArray(urls) || urls.length === 0 || urls.length > 100 || !urls.every((u) => typeof u === 'string' && u.length <= 2000)) {
      throw new AppError(400, 'Send "urls" as a list of up to 100 addresses.');
    }
    const results = await Promise.all(urls.map(async (url) => ({ url, ...(await checkUrl(url, guardOptions)) })));
    res.json({ results });
  });

  router.post('/runs', async (req, res) => {
    const list = req.body?.urls;
    if (!Array.isArray(list) || list.length === 0) throw new AppError(400, 'Select at least one URL to inspect.');
    if (list.length > service.LIMITS.maxUrls) throw new AppError(400, `Select at most ${service.LIMITS.maxUrls} URLs per run.`);
    if (req.body?.confirmed !== true) throw new AppError(400, 'Confirm that you have permission to inspect these websites.');
    const settings = normalizeSettings(req.body?.settings);
    const credentials = settings.auth === 'account' ? readCredentials(req.body) : null;
    if (settings.auth === 'account' && !credentials) throw new AppError(400, 'Enter the test account, or choose "Public pages only".');

    const urls = [];
    for (const item of list) {
      if (typeof item?.id !== 'string' || typeof item?.url !== 'string') throw new AppError(400, 'Each URL needs an id and an address.');
      const check = await checkUrl(item.url, guardOptions);
      if (!check.ok) throw new AppError(400, `${item.url}: ${check.reason}`);
      urls.push({ id: item.id.slice(0, 40), url: check.url, category: CATEGORIES.includes(item.category) ? item.category : 'Unknown URL' });
    }
    // The domains the user confirmed must be exactly the domains of the URLs.
    const domains = [...new Set(urls.map((u) => new URL(u.url).hostname.toLowerCase()))].sort();
    const confirmedDomains = Array.isArray(req.body?.domains) ? [...new Set(req.body.domains.map((d) => String(d).toLowerCase()))].sort() : [];
    if (domains.join(',') !== confirmedDomains.join(',')) throw new AppError(400, 'The confirmed domains do not match the selected URLs. Open the confirmation again.');
    // Checked after the URLs, so a blocked address is always reported as blocked.
    const browsers = await availableBrowsers();
    if (!browsers[settings.browser]) throw new AppError(400, `The ${settings.browser} browser is not installed on this server. Choose Chromium.`);
    res.status(201).json({ run: service.start({ urls, settings, credentials }) });
  });

  router.get('/runs/:id', (req, res) => res.json({ run: service.state(req.params.id) }));
  router.post('/runs/:id/pause', (req, res) => res.json({ run: service.pause(req.params.id) }));
  router.post('/runs/:id/resume', (req, res) => res.json({ run: service.resume(req.params.id) }));
  router.post('/runs/:id/stop', async (req, res) => res.json({ run: await service.stop(req.params.id) }));
  router.post('/runs/:id/answer', (req, res) => {
    const decision = req.body?.decision;
    if (!['approve', 'skip'].includes(decision)) throw new AppError(400, '"decision" must be approve or skip.');
    res.json({ run: service.answer(req.params.id, String(req.body?.approvalId ?? ''), decision) });
  });
  router.post('/runs/:id/retry', (req, res) => {
    const ids = Array.isArray(req.body?.urlIds) ? req.body.urlIds.map(String) : [];
    const run = service.get(req.params.id);
    // Without the test account again, a retry inspects the public parts only.
    const credentials = run.settings.auth === 'account' && req.body?.credentials ? readCredentials(req.body) : null;
    res.json({ run: service.retry(req.params.id, ids, credentials) });
  });
  router.get('/runs/:id/screenshots/:shot', (req, res) => {
    const png = service.screenshot(req.params.id, req.params.shot);
    res.set({ 'content-type': 'image/png', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).send(png);
  });

  // Compares requirements with what the browser saw. One AI call, with up to 6 screenshots.
  router.post('/runs/:id/cross-reference', async (req, res) => {
    const run = service.get(req.params.id);
    if (['running', 'paused', 'waiting'].includes(run.status)) throw new AppError(409, 'Wait for the inspection to finish first.');
    const requirements = req.body?.requirements;
    if (!Array.isArray(requirements) || requirements.length === 0 || requirements.length > 300) throw new AppError(400, 'Send between 1 and 300 requirements.');
    const reqs = requirements.map((r) => ({
      id: String(r?.id ?? '').slice(0, 40), title: String(r?.title ?? '').slice(0, 300), description: String(r?.description ?? '').slice(0, 1000),
      sourceName: String(r?.sourceName ?? '').slice(0, 200), sourceRef: String(r?.sourceRef ?? '').slice(0, 200),
    }));
    if (reqs.some((r) => !r.id) || new Set(reqs.map((r) => r.id)).size !== reqs.length) throw new AppError(400, 'Each requirement needs its own id.');
    const pages = service.pagesForAi(run.id);
    const failedUrls = run.urls.filter((u) => u.status !== 'Accessible');
    let budget = 40000;
    const trimmed = pages.map((p) => {
      const text = p.text.slice(0, Math.max(500, Math.min(5000, budget)));
      budget -= text.length;
      return { ...p, text, aria: p.aria.slice(0, 2500) };
    });
    const withShots = trimmed.filter((p) => p.screenshotId).slice(0, MAX_SCREENSHOTS_FOR_AI);
    const result = await askForJson(aiService, {
      system: LIVE_CROSS_SYSTEM_PROMPT,
      userMessage: buildLiveCrossMessage({ requirements: reqs, pages: trimmed.map((p) => ({ ...p, screenshotId: withShots.includes(p) ? p.screenshotId : null })), failedUrls }),
      attachments: withShots.map((p) => ({ mediaType: 'image/png', data: service.screenshot(run.id, p.screenshotId).toString('base64') })),
      effort: 'medium',
      jsonSchema: LIVE_CROSS_SCHEMA,
    });
    const checked = validateLiveCross(result.data, { requirements: reqs, pages: trimmed });
    res.json({ ...checked, meta: { model: result.model, usage: result.usage, estimatedCostUsd: result.estimatedCostUsd } });
  });

  return router;
}
