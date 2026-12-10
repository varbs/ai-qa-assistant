import { AppError } from '../utils/AppError.js';
import { claimsVerification } from './aiChecks.js';

/**
 * Finds where a case's original text sits in the test cases that were sent.
 * Exact first, then allowing different spaces and line breaks. Returns [start, end] or null.
 */
export function locateText(needle, haystack) {
  const target = String(needle ?? '').trim();
  if (!target) return null;
  const exact = haystack.indexOf(target);
  if (exact !== -1) return [exact, exact + target.length];
  const words = target.split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (words.length > 400) return null;
  const match = new RegExp(words.join('\\s+')).exec(haystack);
  return match ? [match.index, match.index + match[0].length] : null;
}

/**
 * Checks the rewritten cases against what was sent. Each case gets its exact original
 * text from the input (so the browser can replace it) and found: false when it is not there.
 * Returns warnings the tester should see. Throws when the answer has the wrong shape.
 */
export function validateImprovement(data, { testCasesText, findingIds, issueCaseIds }) {
  if (!data || !Array.isArray(data.cases)) {
    throw new AppError(502, 'The AI answer did not have the expected shape. Please try again.', 'cases missing');
  }
  const warnings = [];
  const known = new Set(findingIds);
  const taken = [];
  const seen = new Set();

  data.cases = data.cases.map((raw) => {
    const item = {
      caseId: String(raw?.caseId ?? '').trim(),
      originalText: String(raw?.originalText ?? ''),
      improvedText: String(raw?.improvedText ?? ''),
      changed: raw?.changed === true,
      addressed: Array.isArray(raw?.addressed) ? raw.addressed.map(String) : [],
      changeSummary: String(raw?.changeSummary ?? '').trim(),
      found: false,
    };
    if (seen.has(item.caseId)) warnings.push(`${item.caseId}: more than one rewrite came back. Only the first can be applied.`);

    const span = locateText(item.originalText, testCasesText);
    const overlaps = span && taken.some(([s, e]) => span[0] < e && s < span[1]);
    if (span && !overlaps && !seen.has(item.caseId)) {
      item.originalText = testCasesText.slice(span[0], span[1]);
      item.found = true;
      taken.push(span);
    } else if (item.changed) {
      warnings.push(`${item.caseId || 'A case'}: its original text was not found in your test cases, so this rewrite cannot be applied.`);
    }
    seen.add(item.caseId);

    const unknown = item.addressed.filter((id) => !known.has(id));
    if (unknown.length) warnings.push(`${item.caseId}: ${unknown.join(', ')} not found in the review.`);
    item.addressed = item.addressed.filter((id) => known.has(id));

    if (item.changed && item.improvedText.trim() === item.originalText.trim()) item.changed = false;
    if (!item.changed) { item.improvedText = item.originalText; item.addressed = []; item.changeSummary = ''; }
    if (item.changed && !item.improvedText.trim()) {
      item.changed = false;
      warnings.push(`${item.caseId}: the rewrite was empty, so it was dropped.`);
    }
    return item;
  });

  const rewritten = new Set(data.cases.filter((c) => c.changed).map((c) => c.caseId));
  const missing = [...new Set(issueCaseIds)].filter((id) => !rewritten.has(id));
  if (missing.length) warnings.push(`No rewrite came back for ${missing.join(', ')}, although the review found issues there.`);
  if (claimsVerification(data)) warnings.push('The answer claims something was verified or tested. Nothing was run.');
  return warnings;
}
