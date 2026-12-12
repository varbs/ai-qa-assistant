import { AppError } from '../utils/AppError.js';
import { CROSS_STATUSES } from '../prompts/liveCrossReference.js';
import { isGrounded } from './validateBugAnalysis.js';

const bad = (details) => new AppError(502, 'The AI returned the cross-reference in an unexpected format. Your inspection results are kept. Please try again.', details);
// Words that describe the UI rather than its content. They are left out when checking
// that an observation is really on the page, so a fair paraphrase still counts.
const UI_WORDS = /\b(page|pages|has|have|shows?|shown|showing|displays?|displayed|there|is|are|visible|field|fields|button|buttons|label|labels|labelled|labeled|link|links|text|checkbox|option|input|form|contains?|includes?|section|heading|title|screen|called|named|which|top|bottom|left|right|below|above|under|next)\b/gi;
const VERIFIED = /\b(verified|proven|confirmed working|has been tested|tests? passed)\b/i;

/**
 * Checks the AI comparison of requirements and inspected pages.
 * An observation is kept only when the page it cites really contains it; otherwise it
 * becomes an assumption. A requirement with no remaining observation cannot be "Supported".
 */
export function validateLiveCross(data, { requirements, pages }) {
  if (!data || !Array.isArray(data.results) || typeof data.summary !== 'string') throw bad('missing results or summary');
  const warnings = [];
  const byId = new Map(pages.map((p) => [p.id, p]));
  const seen = new Set();
  const results = [];
  for (const r of data.results) {
    if (!r || typeof r.requirementId !== 'string' || !CROSS_STATUSES.includes(r.status) || !Array.isArray(r.observed)) throw bad('result shape');
    const req = requirements.find((q) => q.id === r.requirementId);
    if (!req) { warnings.push(`The AI answered about ${r.requirementId}, which is not one of your requirements. It was removed.`); continue; }
    if (seen.has(req.id)) continue;
    seen.add(req.id);
    const observed = [];
    const moved = [];
    for (const o of r.observed) {
      const page = byId.get(o?.pageId);
      const text = String(o?.text ?? '').trim();
      if (!text) continue;
      const content = text.replace(UI_WORDS, ' ');
      if (page && /[a-z0-9]{3,}/i.test(content.replace(/\b(the|and|a|an|of|to|for|with|on|in)\b/gi, '')) && isGrounded(content, `${page.title}\n${page.text}\n${page.aria}`, 0.6)) observed.push({ pageId: page.id, url: page.url, screenshotId: page.screenshotId, text });
      else moved.push(text);
    }
    if (moved.length) warnings.push(`${req.id}: ${moved.length} observation(s) were not found on the cited page and were moved to "AI assumption".`);
    let status = r.status;
    let confidence = ['High', 'Medium', 'Low'].includes(r.confidence) ? r.confidence : 'Low';
    if (observed.length === 0 && ['Supported by UI Evidence', 'Partially Verified'].includes(status)) {
      status = 'Not Observed';
      confidence = 'Low';
      warnings.push(`${req.id}: marked "${r.status}" without page evidence, so it is shown as "Not Observed".`);
    }
    const assumption = [String(r.assumption ?? '').trim(), ...moved.map((m) => `Not found on the page: ${m}`)].filter(Boolean).join(' ');
    if (VERIFIED.test(`${r.recommendedAction} ${assumption} ${observed.map((o) => o.text).join(' ')}`)) {
      warnings.push(`${req.id}: the AI used words like "verified". Nothing was tested; the browser only looked at pages.`);
    }
    results.push({
      requirementId: req.id, status, observed, assumption,
      confidence,
      recommendedAction: String(r.recommendedAction ?? '').trim(),
    });
  }
  for (const req of requirements) {
    if (!seen.has(req.id)) {
      results.push({ requirementId: req.id, status: pages.length ? 'Not Observed' : 'Unable to Inspect', observed: [], assumption: '', confidence: 'Low', recommendedAction: 'The AI gave no result for this requirement. Check it by hand.' });
    }
  }
  const ignoredInstructions = Array.isArray(data.ignoredInstructions) ? data.ignoredInstructions.filter((t) => typeof t === 'string' && t.trim()) : [];
  return { results, summary: data.summary.trim(), ignoredInstructions, warnings };
}
