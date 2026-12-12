import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { AppError } from '../utils/AppError.js';
import { startGuardProxy } from './proxy.js';
import { readAllowlist, isAllowlisted } from './netGuard.js';

// Runs a real browser (Playwright) over the URLs the user selected and confirmed.
// Read-only by default: anything that is not a GET is blocked unless the user approved
// that one action. Every request goes through the guard proxy (no internal addresses).
// Runs, screenshots and page text live in memory only and are removed an hour after the run.

export const LIMITS = { maxPages: 20, maxDepth: 3, minTimeoutSec: 5, maxTimeoutSec: 60, maxRunMinutes: 10, maxUrls: 15, maxActiveRuns: 2, keepMinutes: 60, maxRedirects: 5 };
const VIEWPORTS = { desktop: { width: 1280, height: 800 }, mobile: { width: 390, height: 844, isMobile: true } };
const DESTRUCTIVE = /\b(delete|remove|pay|purchase|buy|checkout|send|transfer|cancel|unsubscribe|deactivate|close account|place order|confirm order|submit order|factory reset|reset account)\b/i;
const SIGN_IN_HOST = /^(accounts\.|login\.|auth\.|sso\.|signin\.|id\.)|okta\.com$|auth0\.com$|microsoftonline\.com$/i;
const BROWSERS = ['chromium', 'firefox', 'webkit'];

class Stopped extends Error {}

async function loadPlaywright() {
  return import('playwright');
}

/** Which browsers are installed on this server. Only those can be picked. */
export async function availableBrowsers(load = loadPlaywright) {
  try {
    const pw = await load();
    return Object.fromEntries(BROWSERS.map((b) => [b, fs.existsSync(pw[b].executablePath())]));
  } catch {
    return { chromium: false, firefox: false, webkit: false };
  }
}

const clamp = (v, min, max, fallback) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Math.round(Number(v)))) : fallback);

export function normalizeSettings(raw = {}) {
  const mode = ['page', 'navigation', 'functional'].includes(raw.mode) ? raw.mode : 'page';
  const preset = ['desktop', 'mobile', 'custom'].includes(raw.viewport?.preset) ? raw.viewport.preset : 'desktop';
  const viewport = preset === 'custom'
    ? { width: clamp(raw.viewport.width, 320, 2560, 1280), height: clamp(raw.viewport.height, 480, 1600, 800) }
    : VIEWPORTS[preset];
  return {
    mode,
    browser: BROWSERS.includes(raw.browser) ? raw.browser : 'chromium',
    viewport: { preset, ...viewport },
    auth: raw.auth === 'account' ? 'account' : 'public',
    maxPages: clamp(raw.maxPages, 1, LIMITS.maxPages, 5),
    depth: mode === 'page' ? 0 : clamp(raw.depth, 0, LIMITS.maxDepth, 1),
    timeoutSec: clamp(raw.timeoutSec, LIMITS.minTimeoutSec, LIMITS.maxTimeoutSec, 20),
    capture: {
      screenshots: raw.capture?.screenshots !== false,
      console: raw.capture?.console !== false,
      network: raw.capture?.network !== false,
    },
  };
}

const clip = (text, max) => (text.length > max ? `${text.slice(0, max)}…` : text);

export function createLiveService({ load = loadPlaywright, allowlist = readAllowlist(), lookup } = {}) {
  const runs = new Map();

  function publicState(run) {
    return {
      id: run.id, status: run.status, settings: run.settings, domains: run.domains, startedAt: run.startedAt, endedAt: run.endedAt ?? null,
      current: run.current, approval: run.approval, notice: run.notice ?? '',
      urls: run.urls.map(({ id, url, category, status, error, note, pageIds, suggestedCategory }) => ({ id, url, category, status, error, note, pageIds, suggestedCategory })),
      pages: run.pages.map(({ text, aria, ...rest }) => rest),
      log: run.log, progress: { pages: run.pages.length, limit: run.settings.maxPages * run.urls.length },
      hasCredentials: Boolean(run.credentials),
    };
  }

  function log(run, text, status = 'completed', urlId = null) {
    const entry = { id: run.log.length + 1, at: new Date().toISOString(), text, status, urlId };
    run.log.push(entry);
    return entry;
  }
  const finishLog = (entry, status, text) => { entry.status = status; if (text) entry.text = text; };

  // Waits while paused, and stops at the next step when Stop was pressed.
  async function checkpoint(run) {
    if (run.stopRequested) throw new Stopped();
    if (Date.now() - run.startedMs > LIMITS.maxRunMinutes * 60000) {
      run.notice = `The run reached its ${LIMITS.maxRunMinutes}-minute limit and stopped.`;
      throw new Stopped();
    }
    while (run.paused) {
      await new Promise((resolve) => { run.wake = resolve; });
      if (run.stopRequested) throw new Stopped();
    }
  }

  // Pauses the run and asks the user. Resolves to 'approve' or 'skip'.
  async function ask(run, { kind, text, detail, urlId }) {
    const id = randomUUID();
    const entry = log(run, text, 'waiting', urlId);
    run.approval = { id, kind, text, detail, urlId };
    run.status = 'waiting';
    const decision = await new Promise((resolve) => { run.answer = { id, resolve }; });
    run.approval = null;
    run.answer = null;
    if (run.stopRequested) { finishLog(entry, 'skipped'); throw new Stopped(); }
    run.status = 'running';
    finishLog(entry, decision === 'approve' ? 'completed' : 'skipped', `${text} ${decision === 'approve' ? '(approved once)' : '(skipped)'}`);
    return decision;
  }

  const hostAllowed = (run, url) => {
    try {
      const u = new URL(url);
      return run.domains.includes(u.hostname.toLowerCase()) || isAllowlisted(u.hostname, u.port || (u.protocol === 'https:' ? '443' : '80'), allowlist);
    } catch {
      return false;
    }
  };

  // Every main-frame navigation is fetched hop by hop, so each redirect is checked.
  // Anything that would change data (not GET/HEAD) is blocked unless an approved action is running.
  async function guardPage(run, page) {
    await page.route('**', async (route) => {
      const req = route.request();
      const method = req.method();
      if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && !run.writeAllowed) {
        run.blockedWrites += 1;
        if (run.currentPage) run.currentPage.blocked.push(`${method} ${clip(req.url(), 120)} (read-only mode)`);
        return route.abort('blockedbyclient');
      }
      if (!req.isNavigationRequest() || req.frame() !== page.mainFrame()) return route.continue();
      let url = req.url();
      for (let hop = 0; hop <= LIMITS.maxRedirects; hop += 1) {
        if (!hostAllowed(run, url)) {
          run.lastBlock = { url, reason: 'other-host' };
          return route.abort('blockedbyclient');
        }
        let response;
        try {
          response = await route.fetch({ url, maxRedirects: 0, timeout: run.settings.timeoutSec * 1000 });
        } catch {
          return route.abort('failed');
        }
        const location = response.status() >= 300 && response.status() < 400 ? response.headers().location : null;
        if (!location) {
          if (url === req.url()) return route.fulfill({ response });
          return route.fulfill({ status: 302, headers: { location: url } });
        }
        url = new URL(location, url).href;
      }
      run.lastBlock = { url, reason: 'too-many-redirects' };
      return route.abort('blockedbyclient');
    });
  }

  async function capturePage(run, page, { urlId, depth, label }) {
    const record = run.currentPage;
    // Never keep a typed password: clear password fields before reading or capturing the page.
    await page.evaluate(() => document.querySelectorAll('input[type=password]').forEach((el) => { el.value = '' })).catch(() => {});
    const facts = await page.evaluate(() => {
      const textOf = (el) => (el.innerText || el.value || el.getAttribute('aria-label') || el.title || '').replace(/\s+/g, ' ').trim();
      const labelFor = (el) => {
        if (el.id) { const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`); if (l) return textOf(l); }
        return el.getAttribute('aria-label') || el.placeholder || el.name || '';
      };
      return {
        headings: [...document.querySelectorAll('h1,h2,h3')].map(textOf).filter(Boolean).slice(0, 20),
        buttons: [...document.querySelectorAll('button,[role=button],input[type=submit],input[type=button]')].map(textOf).filter(Boolean).slice(0, 30),
        fields: [...document.querySelectorAll('input:not([type=hidden]),select,textarea')].map((el) => ({ label: labelFor(el), type: el.type || el.tagName.toLowerCase() })).slice(0, 30),
        links: [...document.querySelectorAll('a[href]')].map((a) => ({ text: textOf(a), href: a.href })).filter((l) => /^https?:/.test(l.href)).slice(0, 200),
        text: (document.body?.innerText ?? '').replace(/\n{3,}/g, '\n\n').trim(),
        hasPassword: Boolean(document.querySelector('input[type=password]')),
      };
    }).catch(() => ({ headings: [], buttons: [], fields: [], links: [], text: '', hasPassword: false }));
    const aria = await page.locator('body').ariaSnapshot({ timeout: 3000 }).catch(() => '');
    let screenshotId = null;
    if (run.settings.capture.screenshots) {
      const png = await page.screenshot({ fullPage: false, mask: [page.locator('input[type=password]')], timeout: 10000 }).catch(() => null);
      if (png) {
        screenshotId = `S${run.screenshots.size + 1}`;
        run.screenshots.set(screenshotId, png);
      }
    }
    Object.assign(record, {
      url: page.url(), title: await page.title().catch(() => ''), depth, label, screenshotId,
      headings: facts.headings, buttons: facts.buttons, fields: facts.fields,
      linkCount: facts.links.length, hasPassword: facts.hasPassword,
      text: clip(facts.text, 12000), aria: clip(aria.replace(/(textbox "[^"]*password[^"]*"):.*$/gim, '$1'), 6000),
    });
    record.captured = true;
    run.current = { urlId, url: record.url, title: record.title, screenshotId };
    return facts;
  }

  function newPageRecord(run, urlId, url) {
    const record = { id: `P${run.pages.length + 1}`, urlId, url, title: '', status: 'Accessible', httpStatus: null, consoleErrors: [], failedRequests: [], blocked: [], screenshotId: null };
    run.pages.push(record);
    run.currentPage = record;
    run.urls.find((u) => u.id === urlId).pageIds.push(record.id);
    return record;
  }

  async function open(run, page, url, urlId) {
    const record = newPageRecord(run, urlId, url);
    run.lastBlock = null;
    run.current = { urlId, url, title: '', screenshotId: null };
    const entry = log(run, `Opening ${url}`, 'in_progress', urlId);
    try {
      const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: run.settings.timeoutSec * 1000 });
      await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
      record.httpStatus = response?.status() ?? null;
      finishLog(entry, 'completed', `Opened ${page.url()}${record.httpStatus ? ` (HTTP ${record.httpStatus})` : ''}`);
      if (!hostAllowed(run, page.url())) throw Object.assign(new Error('other-host'), { host: new URL(page.url()).hostname });
      return { record, response };
    } catch (err) {
      const block = run.lastBlock;
      let message;
      if (block?.reason === 'other-host' || err.message === 'other-host') {
        const host = err.host ?? new URL(block.url).hostname;
        message = SIGN_IN_HOST.test(host) ? `auth:Redirected to a sign-in page on ${host}. Sign-in is needed, and that site was not confirmed.` : `Redirected to ${host}, which you did not confirm, so it was not opened.`;
      } else if (block?.reason === 'too-many-redirects') {
        message = `More than ${LIMITS.maxRedirects} redirects, so the page was not opened.`;
      } else if (/ERR_TUNNEL_CONNECTION_FAILED|ERR_PROXY|403 Forbidden|blocked/i.test(err.message) && run.guardBlocks.some((b) => url.includes(new URL(b.url.startsWith('http') ? b.url : `https://${b.url}`).hostname))) {
        message = 'Blocked: the address points to a private or internal network.';
      } else if (/Timeout/i.test(err.message)) {
        message = `The page did not load within ${run.settings.timeoutSec} seconds.`;
      } else if (err instanceof Stopped || run.stopRequested) {
        throw new Stopped();
      } else {
        message = `The page could not be opened (${clip(err.message.split('\n')[0].replace(/^page\.goto: /, ''), 120)}).`;
      }
      record.status = message.startsWith('auth:') ? 'Authentication Required' : 'Failed';
      record.error = message.replace(/^auth:/, '');
      finishLog(entry, 'failed', `${url}: ${record.error}`);
      return { record, failed: message };
    }
  }

  async function inspectUrl(run, context, item) {
    item.status = 'Inspecting';
    item.error = '';
    item.note = '';
    item.pageIds = [];
    const page = await context.newPage();
    run.activePage = page;
    page.setDefaultTimeout(run.settings.timeoutSec * 1000);
    if (run.settings.capture.console) {
      page.on('console', (m) => { if (m.type() === 'error' && run.currentPage) run.currentPage.consoleErrors.push(clip(m.text(), 300)) });
      page.on('pageerror', (e) => { if (run.currentPage) run.currentPage.consoleErrors.push(clip(String(e.message), 300)) });
    }
    if (run.settings.capture.network) {
      page.on('requestfailed', (r) => { if (run.currentPage && !/blockedbyclient/i.test(r.failure()?.errorText ?? '')) run.currentPage.failedRequests.push(`${r.method()} ${clip(r.url(), 150)}: ${r.failure()?.errorText ?? 'failed'}`) });
      page.on('response', (r) => { if (r.status() >= 400 && run.currentPage) run.currentPage.failedRequests.push(`${r.request().method()} ${clip(r.url(), 150)}: HTTP ${r.status()}`) });
    }
    await guardPage(run, page);
    try {
      await checkpoint(run);
      const first = await open(run, page, item.url, item.id);
      if (first.failed) {
        item.status = first.record.status;
        item.error = first.record.error;
        return;
      }
      await checkpoint(run);
      const status = first.record.httpStatus;
      let facts = await capturePage(run, page, { urlId: item.id, depth: 0, label: 'Start page' });
      log(run, `Inspected page content: ${first.record.title || page.url()}`, 'completed', item.id);

      if (/captcha|verification code|one-time (pass)?code|two-factor|2fa/i.test(facts.text)) {
        item.status = 'Authentication Required';
        item.note = 'The page asks for a CAPTCHA or a verification code. A person needs to do this step.';
        log(run, item.note, 'skipped', item.id);
        return;
      }
      if (status === 401 || status === 403) {
        item.status = 'Authentication Required';
        item.note = `The site answered HTTP ${status}: sign-in or permission is needed.`;
        return;
      }

      if (facts.hasPassword) {
        if (item.category === 'Unknown URL' || item.category === 'Application URL') item.suggestedCategory = 'Login Page';
        if (run.settings.auth === 'account' && run.credentials) {
          await checkpoint(run);
          const host = new URL(page.url()).hostname;
          const decision = await ask(run, { kind: 'sign-in', text: `Sign in to ${host} with the test account?`, detail: 'The agent will type the test user name and password (never shown or logged) and press the sign-in button.', urlId: item.id });
          if (decision === 'approve') {
            await signIn(run, page, item);
            await checkpoint(run);
            newPageRecord(run, item.id, page.url());
            facts = await capturePage(run, page, { urlId: item.id, depth: 0, label: 'After sign-in' });
          } else {
            item.note = 'Sign-in was skipped. Only the sign-in page was inspected.';
          }
        } else if (!/login|sign-?in|log-?in/i.test(item.url) && item.category !== 'Login Page') {
          item.status = 'Authentication Required';
          item.note = 'The page shows a sign-in form. Choose "Authorized test account" to let the agent sign in, or inspect it as a login page.';
          log(run, `${item.url} needs sign-in, so only its first page was inspected`, 'skipped', item.id);
          return;
        }
      }

      if (run.settings.mode !== 'page') await crawl(run, page, item, facts);
      if (run.settings.mode === 'functional') await tryActions(run, page, item);
      item.status = 'Accessible';
    } catch (err) {
      if (err instanceof Stopped) {
        item.status = run.pages.some((p) => p.urlId === item.id && p.captured) ? 'Accessible' : 'Skipped';
        item.note = 'Stopped by you.';
        throw err;
      }
      item.status = 'Failed';
      item.error = `The inspection failed: ${clip(String(err.message).split('\n')[0], 160)}`;
      log(run, `${item.url}: ${item.error}`, 'failed', item.id);
    } finally {
      run.currentPage = null;
      run.activePage = null;
      await page.close().catch(() => {});
    }
  }

  async function signIn(run, page, item) {
    const entry = log(run, 'Signing in with the test account', 'in_progress', item.id);
    run.writeAllowed = true;
    try {
      const user = page.locator('input[type=email], input[autocomplete=username], input[name*=user i], input[name*=email i], input[type=text]').first();
      await user.fill(run.credentials.username, { timeout: 5000 });
      await page.locator('input[type=password]').first().fill(run.credentials.password, { timeout: 5000 });
      const submit = page.locator('button[type=submit], input[type=submit], button:has-text("Log in"), button:has-text("Sign in")').first();
      await Promise.all([page.waitForLoadState('domcontentloaded').catch(() => {}), submit.click({ timeout: 5000 })]);
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
      const stillLogin = await page.locator('input[type=password]').count();
      finishLog(entry, stillLogin ? 'failed' : 'completed', stillLogin ? 'Sign-in did not leave the sign-in page. Check the test account.' : `Signed in. Now on ${page.url()}`);
    } catch (err) {
      finishLog(entry, 'failed', `Sign-in failed: ${clip(String(err.message).split('\n')[0], 120)}`);
    } finally {
      run.writeAllowed = false;
      await page.evaluate(() => document.querySelectorAll('input[type=password]').forEach((el) => { el.value = '' })).catch(() => {});
    }
  }

  // Navigation inspection: follow same-site links (GET only), breadth first, within the limits.
  async function crawl(run, page, item, startFacts) {
    const start = new URL(page.url());
    const seen = new Set([start.href.split('#')[0]]);
    let queue = startFacts.links.map((l) => ({ href: l.href, depth: 1, text: l.text }));
    let count = 1;
    while (queue.length && count < run.settings.maxPages) {
      const next = queue.shift();
      const href = next.href.split('#')[0];
      if (seen.has(href) || next.depth > run.settings.depth) continue;
      seen.add(href);
      let u;
      try { u = new URL(href); } catch { continue; }
      if (u.hostname !== start.hostname || DESTRUCTIVE.test(`${next.text} ${u.pathname}`) || /logout|log-out|sign-?out/i.test(`${next.text} ${u.pathname}`)) continue;
      await checkpoint(run);
      log(run, `Following link "${clip(next.text || u.pathname, 60)}"`, 'completed', item.id);
      const opened = await open(run, page, href, item.id);
      if (opened.failed) continue;
      const facts = await capturePage(run, page, { urlId: item.id, depth: next.depth, label: next.text || u.pathname });
      count += 1;
      if (next.depth < run.settings.depth) queue = queue.concat(facts.links.map((l) => ({ href: l.href, depth: next.depth + 1, text: l.text })));
    }
  }

  // Functional verification: each click is approved by the user first.
  async function tryActions(run, page, item) {
    const first = run.pages.find((p) => p.id === item.pageIds[0]);
    if (!first) return;
    await page.goto(first.url, { waitUntil: 'domcontentloaded' }).catch(() => {});
    const candidates = (first.buttons ?? []).filter((b) => b && !/^(log ?in|sign ?in)$/i.test(b)).slice(0, 3);
    for (const label of candidates) {
      await checkpoint(run);
      const risky = DESTRUCTIVE.test(label);
      const decision = await ask(run, {
        kind: risky ? 'risky-action' : 'action',
        text: `Click "${label}" on ${new URL(first.url).hostname}?`,
        detail: risky ? 'This looks like it could change or delete data. Approve only on a test environment.' : 'The agent will click this once and record what appears.',
        urlId: item.id,
      });
      if (decision !== 'approve') continue;
      run.writeAllowed = true;
      try {
        await page.getByRole('button', { name: label }).first().click({ timeout: 5000 });
        await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
      } catch (err) {
        log(run, `Could not click "${label}": ${clip(String(err.message).split('\n')[0], 100)}`, 'failed', item.id);
        continue;
      } finally {
        run.writeAllowed = false;
      }
      newPageRecord(run, item.id, page.url());
      await capturePage(run, page, { urlId: item.id, depth: 0, label: `After clicking "${label}"` });
      log(run, `Clicked "${label}" and captured the result`, 'completed', item.id);
    }
  }

  async function execute(run, urlIds) {
    run.status = 'running';
    run.stopRequested = false;
    run.paused = false;
    let browser;
    let proxy;
    try {
      proxy = await startGuardProxy({ allowlist, lookup, onBlocked: (b) => { run.guardBlocks.push(b); if (run.currentPage) run.currentPage.blocked.push(`${clip(b.url, 120)}: ${b.reason}`) } });
      const pw = await load();
      const proxyConfig = { server: `http://127.0.0.1:${proxy.port}`, bypass: '<-loopback>' };
      log(run, `Starting a fresh ${run.settings.browser} browser (disposable profile, read-only mode)`);
      browser = await pw[run.settings.browser].launch({
        headless: true, proxy: proxyConfig,
        args: run.settings.browser === 'chromium' ? ['--proxy-bypass-list=<-loopback>', '--disable-quic', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--webrtc-ip-handling-policy=disable_non_proxied_udp'] : [],
      });
      run.browser = browser;
      const { preset, ...size } = run.settings.viewport;
      const context = await browser.newContext({
        viewport: { width: size.width, height: size.height }, isMobile: Boolean(size.isMobile), hasTouch: Boolean(size.isMobile),
        acceptDownloads: false, serviceWorkers: 'block', proxy: proxyConfig, javaScriptEnabled: true,
      });
      void preset;
      for (const id of urlIds) {
        const item = run.urls.find((u) => u.id === id);
        try {
          await checkpoint(run);
          await inspectUrl(run, context, item);
        } catch (err) {
          if (err instanceof Stopped) break;
        }
      }
      for (const item of run.urls) if (urlIds.includes(item.id) && ['Ready for Inspection', 'Inspecting'].includes(item.status)) { item.status = 'Skipped'; item.note = item.note || 'Not inspected because the run was stopped.'; }
      for (const entry of run.log) if (entry.status === 'in_progress' || (entry.status === 'waiting' && run.stopRequested)) entry.status = 'skipped';
      run.status = run.stopRequested ? 'stopped' : 'done';
      log(run, run.stopRequested ? 'Stopped by you. Partial results are kept.' : 'Inspection finished.', run.stopRequested ? 'skipped' : 'completed');
    } catch (err) {
      run.status = 'failed';
      run.notice = /Executable doesn't exist|browserType\.launch/i.test(err.message) ? `The ${run.settings.browser} browser is not installed on the server.` : `The browser could not start: ${clip(String(err.message).split('\n')[0], 160)}`;
      log(run, run.notice, 'failed');
      for (const item of run.urls) if (urlIds.includes(item.id) && item.status !== 'Accessible') { item.status = 'Failed'; item.error = run.notice; }
    } finally {
      run.current = { ...run.current, title: run.current?.title ?? '' };
      run.credentials = null; // the test account is forgotten as soon as the run ends
      await browser?.close().catch(() => {});
      await proxy?.close().catch(() => {});
      run.browser = null;
      run.endedAt = new Date().toISOString();
      const timer = setTimeout(() => runs.delete(run.id), LIMITS.keepMinutes * 60000);
      timer.unref?.();
    }
  }

  return {
    LIMITS,
    /** Starts a run. urls: [{ id, url, category }], already checked by checkUrl. */
    start({ urls, settings, credentials }) {
      const active = [...runs.values()].filter((r) => ['running', 'paused', 'waiting'].includes(r.status)).length;
      if (active >= LIMITS.maxActiveRuns) throw new AppError(429, 'Another inspection is still running. Wait for it to finish or stop it.');
      const run = {
        id: randomUUID(), status: 'running', settings, startedAt: new Date().toISOString(), startedMs: Date.now(),
        domains: [...new Set(urls.map((u) => new URL(u.url).hostname.toLowerCase()))],
        urls: urls.map((u) => ({ ...u, status: 'Ready for Inspection', error: '', note: '', pageIds: [] })),
        pages: [], log: [], screenshots: new Map(), approval: null, current: null, guardBlocks: [], blockedWrites: 0,
        credentials: settings.auth === 'account' ? credentials : null,
      };
      runs.set(run.id, run);
      run.done = execute(run, run.urls.map((u) => u.id));
      return publicState(run);
    },
    get(id) {
      const run = runs.get(id);
      if (!run) throw new AppError(404, 'This inspection was not found. Runs are kept for one hour.');
      return run;
    },
    state(id) {
      return publicState(this.get(id));
    },
    pause(id) {
      const run = this.get(id);
      if (run.status === 'running') { run.paused = true; run.status = 'paused'; run.pauseEntry = log(run, 'Paused by you', 'waiting'); }
      return publicState(run);
    },
    resume(id) {
      const run = this.get(id);
      if (run.paused) { run.paused = false; run.status = run.approval ? 'waiting' : 'running'; if (run.pauseEntry) finishLog(run.pauseEntry, 'completed', 'Paused by you, then resumed'); run.pauseEntry = null; run.wake?.(); }
      return publicState(run);
    },
    async stop(id) {
      const run = this.get(id);
      if (!['running', 'paused', 'waiting'].includes(run.status)) return publicState(run);
      run.stopRequested = true;
      run.paused = false;
      run.wake?.();
      run.answer?.resolve('skip');
      await run.activePage?.close().catch(() => {}); // ends a slow page load at once
      await run.done;
      return publicState(run);
    },
    answer(id, approvalId, decision) {
      const run = this.get(id);
      if (!run.answer || run.answer.id !== approvalId) throw new AppError(409, 'This question was already answered.');
      run.answer.resolve(decision === 'approve' ? 'approve' : 'skip');
      return publicState(run);
    },
    retry(id, urlIds, credentials) {
      const run = this.get(id);
      if (['running', 'paused', 'waiting'].includes(run.status)) throw new AppError(409, 'Wait for the inspection to finish before retrying.');
      const ids = urlIds.filter((u) => run.urls.some((x) => x.id === u));
      if (!ids.length) throw new AppError(400, 'Choose at least one URL from this run to retry.');
      for (const u of run.urls) if (ids.includes(u.id)) { u.status = 'Ready for Inspection'; u.error = ''; }
      run.pages = run.pages.filter((p) => !ids.includes(p.urlId));
      run.startedMs = Date.now();
      run.endedAt = null;
      run.credentials = run.settings.auth === 'account' ? credentials : null;
      run.done = execute(run, ids);
      return publicState(run);
    },
    screenshot(id, shotId) {
      const png = this.get(id).screenshots.get(shotId);
      if (!png) throw new AppError(404, 'Screenshot not found.');
      return png;
    },
    pagesForAi(id) {
      return this.get(id).pages.filter((p) => p.status === 'Accessible' && p.title !== undefined && p.text !== undefined);
    },
  };
}
