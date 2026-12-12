import { AppError } from '../utils/AppError.js';
import { normalize, claimsVerification } from './aiChecks.js';
import { blockText } from '../documents/structure.js';

const LIST_FIELDS = [
  'features', 'functional_requirements', 'acceptance_criteria',
  'ambiguities', 'missing_information', 'risks',
];

// The answer is checked here rather than by a strict API schema (the schema is too big
// for that), so every field is checked and cleaned before anything is shown.
const ENUMS = {
  origin: { values: ['document', 'ai_suggested'], fallback: 'ai_suggested' },
  type: { values: ['unclear statement', 'missing business rule', 'conflict', 'incomplete workflow', 'undefined validation'], fallback: 'unclear statement' },
  category: { values: ['validation rules', 'error handling', 'boundary conditions', 'user permissions', 'failure scenarios', 'other'], fallback: 'other' },
  level: { values: ['High', 'Medium', 'Low'], fallback: 'Medium' },
};

const ITEM_FIELDS = {
  features: ['id', 'name', 'group', 'description', 'source_ref', 'source_blocks[]'],
  functional_requirements: ['id', 'title', 'description', 'feature_id', 'category', 'priority', 'source_quote', 'source_ref', 'source_blocks[]'],
  acceptance_criteria: ['id', 'requirement_id', 'origin', 'text', 'given', 'when', 'then', 'source_quote', 'source_ref', 'source_blocks[]'],
  ambiguities: ['id', 'type', 'description', 'source_quote', 'why_clarification_needed', 'suggested_question', 'related_ids[]', 'source_ref', 'source_blocks[]'],
  missing_information: ['id', 'category', 'description', 'why_it_matters', 'suggested_question', 'related_ids[]'],
  risks: ['id', 'description', 'impact', 'level', 'testing_focus', 'related_ids[]'],
};

// Fields that mean something different on one list. A requirement's category is free text
// (such as "Payment"), and its priority is optional: older answers have none.
const FIELD_RULES = {
  functional_requirements: {
    category: { free: true, max: 60 },
    priority: { values: ['High', 'Medium', 'Low'], optional: true },
  },
};

const asText = (value) => (typeof value === 'string' ? value : value == null ? '' : String(value));
const asTextList = (value) => (Array.isArray(value) ? value.map(asText).filter(Boolean) : []);

/**
 * Returns a clean copy of the AI's answer: only known fields, every field present,
 * text where text belongs. Throws when a whole section is missing.
 * fixes lists item ids whose label had to be replaced (for example an unknown risk level).
 */
export function normalizeDocumentAnalysis(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new AppError(502, 'The AI returned an empty analysis. Please try again.');
  }
  const summary = raw.document_summary;
  if (!summary || typeof summary !== 'object') throw incomplete('missing document_summary');

  const fixes = {};
  const analysis = {
    document_summary: {
      title: asText(summary.title),
      purpose: asText(summary.purpose),
      feature_overview: asText(summary.feature_overview),
      key_functional_areas: asTextList(summary.key_functional_areas),
    },
  };

  const READINESS = ['Ready', 'Ready with questions', 'Not ready'];
  analysis.readiness = READINESS.includes(raw.readiness) ? raw.readiness : 'Ready with questions';
  analysis.assumptions = asTextList(raw.assumptions);
  if (!READINESS.includes(raw.readiness)) fixes._readiness = 'The AI gave no valid readiness rating; it is shown as "Ready with questions".';

  for (const [field, keys] of Object.entries(ITEM_FIELDS)) {
    if (!Array.isArray(raw[field])) throw incomplete(`${field} is not a list`);
    analysis[field] = raw[field].map((item) => {
      if (!item || typeof item !== 'object') throw incomplete(`${field} has an item that is not an object`);
      const clean = {};
      for (const key of keys) {
        if (key.endsWith('[]')) {
          clean[key.slice(0, -2)] = asTextList(item[key.slice(0, -2)]);
        } else if (FIELD_RULES[field]?.[key]) {
          const rule = FIELD_RULES[field][key];
          const value = asText(item[key]).trim();
          if (rule.free) clean[key] = value.slice(0, rule.max);
          else if (rule.values.includes(value) || (rule.optional && value === '')) clean[key] = value;
          else {
            clean[key] = '';
            fixes[asText(item.id)] = `"${value}" is not a valid ${key}; it is left empty.`;
          }
        } else if (ENUMS[key]) {
          const { values, fallback } = ENUMS[key];
          const value = asText(item[key]);
          clean[key] = values.includes(value) ? value : fallback;
          if (!values.includes(value)) fixes[asText(item.id)] = `"${value || 'empty'}" is not a valid ${key}; shown as "${fallback}".`;
        } else {
          clean[key] = asText(item[key]).trim();
        }
      }
      return clean;
    });
  }
  return { analysis, fixes };
}

const incomplete = (details) =>
  new AppError(502, 'The AI returned an incomplete analysis. Please try again.', details);

/**
 * Checks the AI's document analysis before it is shown, and returns the cleaned analysis.
 * - Shape problems are errors: the result cannot be shown at all.
 * - Grounding problems become flags on the item (by id), so the tester sees exactly
 *   which finding to double-check, plus a short list of overall warnings.
 */
export function validateDocumentAnalysis(rawAnalysis, blocks) {
  const { analysis, fixes } = normalizeDocumentAnalysis(rawAnalysis);
  for (const field of LIST_FIELDS) {
    for (const item of analysis[field]) {
      if (item.id === '') throw incomplete(`${field} has an item without an id`);
    }
  }

  const flags = {};
  for (const [id, message] of Object.entries(fixes)) if (id !== '_readiness') flags[id] = [message];
  const flag = (id, message) => {
    flags[id] = [...(flags[id] ?? []), message];
  };

  const documentText = normalize(blocks.map(blockText).join('\n'));
  const quoteFound = (quote) => Boolean(quote) && documentText.includes(normalize(quote));
  const blockIds = new Set(blocks.map((block) => block.id));

  // Ids must be unique, or the tester cannot trace an item.
  const seen = new Set();
  for (const field of LIST_FIELDS) {
    for (const item of analysis[field]) {
      if (seen.has(item.id)) flag(item.id, 'This id is used more than once in the analysis.');
      seen.add(item.id);
    }
  }

  // Every cited block must exist in the document.
  for (const field of ['features', 'functional_requirements', 'acceptance_criteria', 'ambiguities']) {
    for (const item of analysis[field]) {
      const unknown = (item.source_blocks ?? []).filter((id) => !blockIds.has(id));
      if (unknown.length) flag(item.id, `Cites ${unknown.join(', ')}, which is not part of the document.`);
    }
  }

  const featureIds = new Set(analysis.features.map((f) => f.id));
  for (const item of analysis.functional_requirements) {
    if (!quoteFound(item.source_quote)) {
      flag(item.id, 'Its quote was not found in the source text. Check it is not invented.');
    }
    if (item.feature_id && !featureIds.has(item.feature_id)) {
      flag(item.id, `Belongs to ${item.feature_id}, which is not in the feature list.`);
    }
  }

  const requirementIds = new Set(analysis.functional_requirements.map((r) => r.id));
  for (const item of analysis.acceptance_criteria) {
    if (item.origin === 'document' && !quoteFound(item.source_quote)) {
      flag(item.id, 'Marked as stated in the document, but its quote was not found. Treat it as AI-suggested.');
    }
    if (item.requirement_id && !requirementIds.has(item.requirement_id)) {
      flag(item.id, `Linked to ${item.requirement_id}, which is not in the requirement list.`);
    }
  }

  for (const item of analysis.ambiguities) {
    if (item.source_quote && !quoteFound(item.source_quote)) {
      flag(item.id, 'Its quote was not found in the document.');
    }
  }

  // Missing information is an open question, never a confirmed defect.
  for (const item of analysis.missing_information) {
    if (/\b(defect|bug)s?\b/i.test(`${item.description} ${item.why_it_matters}`)) {
      flag(item.id, 'Calls missing information a defect. It is only an open question until the product owner answers.');
    }
  }

  const warnings = fixes._readiness ? [fixes._readiness] : [];
  const flagged = Object.keys(flags).length;
  if (flagged) warnings.push(`${flagged} finding${flagged === 1 ? ' needs' : 's need'} checking against the document. Look for the warning badges.`);
  if (claimsVerification(analysis)) {
    warnings.push('The analysis uses words like "verified" or "passed". Nothing has been tested yet; treat those claims as unconfirmed.');
  }
  if (analysis.functional_requirements.length === 0) {
    warnings.push('No functional requirements were found. Check the extracted preview has the right content.');
  }

  return { analysis, flags, warnings };
}
