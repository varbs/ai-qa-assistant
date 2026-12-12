import { AppError } from '../utils/AppError.js';
import { SIMILARITY } from '../prompts/crossDocument.js';
import { claimsVerification } from './aiChecks.js';

const invalid = (details) => new AppError(502, 'The AI returned cross-document findings that are not in the expected format. Your per-source analysis is kept. Please try again.', details);
const asText = (value, max = 400) => (typeof value === 'string' ? value.trim().slice(0, max) : null);

/**
 * Checks the AI's duplicates, conflicts and dependencies against the requirements it was given.
 * Shape errors throw. Unknown ids, self-pairs, repeats and pairs outside the chosen scope are
 * dropped with a warning. Both quotes come from the requirements, never from the AI.
 */
export function validateCrossDocument(data, { requirements, options }) {
  if (!data || typeof data !== 'object') throw invalid('not an object');
  for (const key of ['duplicates', 'conflicts', 'dependencies']) {
    if (!Array.isArray(data[key])) throw invalid(`${key} is not a list`);
  }
  const byId = new Map(requirements.map((r) => [r.id, r]));
  const warnings = [];
  const dropped = { unknown: new Set(), self: 0, scope: 0, repeat: 0 };

  function pair(item, a, b, kind) {
    if (!item || typeof item !== 'object') throw invalid(`${kind} item is not an object`);
    const first = asText(item[a], 80);
    const second = asText(item[b], 80);
    const explanation = asText(item.explanation, 600);
    if (first === null || second === null || explanation === null) throw invalid(`${kind} item has missing fields`);
    for (const id of [first, second]) if (!byId.has(id)) dropped.unknown.add(id);
    if (!byId.has(first) || !byId.has(second)) return null;
    if (first === second) { dropped.self += 1; return null; }
    const ra = byId.get(first);
    const rb = byId.get(second);
    if (!options.crossDocument && ra.sourceId !== rb.sourceId) { dropped.scope += 1; return null; }
    return { ra, rb, explanation };
  }

  const seen = new Set();
  const once = (kind, a, b, ordered = false) => {
    const key = `${kind}:${ordered ? `${a}>${b}` : [a, b].sort().join('|')}`;
    if (seen.has(key)) { dropped.repeat += 1; return false; }
    seen.add(key);
    return true;
  };
  const side = (r) => ({ id: r.id, sourceId: r.sourceId, sourceName: r.sourceName, sourceRef: r.sourceRef, quote: r.sourceQuote || r.description || r.title });

  const duplicates = [];
  if (options.duplicates) {
    for (const item of data.duplicates) {
      const p = pair(item, 'a', 'b', 'duplicate');
      if (!p) continue;
      if (!SIMILARITY.includes(item.similarity)) throw invalid(`similarity "${item.similarity}"`);
      if (!once('dup', p.ra.id, p.rb.id)) continue;
      duplicates.push({ id: `DUP-${duplicates.length + 1}`, a: side(p.ra), b: side(p.rb), similarity: item.similarity, explanation: p.explanation });
    }
  }

  const conflicts = [];
  if (options.conflicts) {
    for (const item of data.conflicts) {
      const p = pair(item, 'a', 'b', 'conflict');
      if (!p) continue;
      const topic = asText(item.topic, 80);
      if (topic === null) throw invalid('conflict without topic');
      if (!once('con', p.ra.id, p.rb.id)) continue;
      // Never resolved by the AI: every conflict starts as "Needs Human Review".
      conflicts.push({ id: `CON-${conflicts.length + 1}`, topic: topic || 'Conflicting statements', a: side(p.ra), b: side(p.rb), explanation: p.explanation, status: 'Needs Human Review' });
    }
  }

  const dependencies = [];
  if (options.dependencies) {
    for (const item of data.dependencies) {
      const p = pair(item, 'from', 'to', 'dependency');
      if (!p) continue;
      const relation = asText(item.relation, 30);
      if (relation === null) throw invalid('dependency without relation');
      if (!once('dep', p.ra.id, p.rb.id, true)) continue;
      dependencies.push({ id: `DEP-${dependencies.length + 1}`, from: side(p.ra), to: side(p.rb), relation: relation || 'requires', explanation: p.explanation });
    }
  }

  if (dropped.unknown.size) warnings.push(`Removed findings that point at ${[...dropped.unknown].slice(0, 5).join(', ')}, which ${dropped.unknown.size === 1 ? 'is' : 'are'} not in your requirements.`);
  if (dropped.self) warnings.push(`Removed ${dropped.self} finding${dropped.self === 1 ? '' : 's'} that paired a requirement with itself.`);
  if (dropped.scope) warnings.push(`Removed ${dropped.scope} finding${dropped.scope === 1 ? '' : 's'} across sources, because cross-document analysis is off.`);
  if (dropped.repeat) warnings.push(`Removed ${dropped.repeat} repeated finding${dropped.repeat === 1 ? '' : 's'}.`);
  if (conflicts.some((c) => /\b(correct|right|should (use|follow|win)|prefer|wins?)\b/i.test(c.explanation))) {
    warnings.push('A conflict explanation seems to pick a side. Decide conflicts with the product owner; the AI does not.');
  }
  if (claimsVerification({ duplicates, conflicts, dependencies })) {
    warnings.push('The findings use words like "verified". Nothing has been tested; treat them as unconfirmed.');
  }
  return { findings: { duplicates, conflicts, dependencies }, warnings };
}
