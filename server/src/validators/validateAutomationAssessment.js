import { AppError } from '../utils/AppError.js';
import { quoteIsInText, claimsVerification } from './aiChecks.js';
import { APPROACHES, LEVELS3, AUTOMATION_LEVELS } from '../prompts/automationAssessment.js';

const invalid = (details) => new AppError(502, 'The AI returned an assessment that is not in the expected format. Your analysis is kept. Please try again.', details);

const isText = (v) => typeof v === 'string';
const isTextList = (v) => Array.isArray(v) && v.every(isText);

/**
 * Checks the AI's assessment before it is used. A wrong shape is an error (nothing is shown);
 * content problems become warnings and flags on the scenario. Returns { assessment, warnings }.
 */
export function validateAutomationAssessment(data, { documentText, knownIds }) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw invalid('not an object');
  if (!isText(data.strategySummary)) throw invalid('strategySummary missing');
  if (!Array.isArray(data.scenarios)) throw invalid('scenarios is not a list');

  const warnings = [];
  const known = new Set(knownIds);
  const usedIds = new Set();

  const scenarios = data.scenarios.map((s, index) => {
    const where = `scenario ${index + 1}`;
    if (!s || typeof s !== 'object') throw invalid(`${where} is not an object`);
    for (const key of ['id', 'sourceQuote', 'scenario', 'priorityReason', 'reasoning']) if (!isText(s[key])) throw invalid(`${where}.${key} is not text`);
    for (const key of ['requirementRefs', 'humanIntervention', 'preconditions', 'limitations', 'missingInfo']) if (!isTextList(s[key])) throw invalid(`${where}.${key} is not a list of text`);
    if (typeof s.aiSuggested !== 'boolean') throw invalid(`${where}.aiSuggested is not true or false`);
    if (!APPROACHES.includes(s.approach)) throw invalid(`${where}.approach "${s.approach}"`);
    if (!LEVELS3.includes(s.feasibility)) throw invalid(`${where}.feasibility "${s.feasibility}"`);
    if (!LEVELS3.includes(s.priority)) throw invalid(`${where}.priority "${s.priority}"`);
    if (!AUTOMATION_LEVELS.includes(s.level)) throw invalid(`${where}.level "${s.level}"`);
    if (!s.scenario.trim()) throw invalid(`${where} has no description`);

    let id = s.id.trim();
    if (!id || usedIds.has(id)) {
      const fresh = `S-${index + 1}${usedIds.has(`S-${index + 1}`) ? `-${index + 1}` : ''}`;
      warnings.push(`${id || where}: the id was ${id ? 'used twice' : 'missing'}, so it is now ${fresh}.`);
      id = fresh;
    }
    usedIds.add(id);

    const unknown = s.requirementRefs.filter((ref) => !known.has(ref));
    if (unknown.length) warnings.push(`${id}: ${unknown.join(', ')} not found in the analysis, so ${unknown.length === 1 ? 'it was' : 'they were'} removed.`);
    const requirementRefs = s.requirementRefs.filter((ref) => known.has(ref));

    let aiSuggested = s.aiSuggested;
    const quoteFound = s.sourceQuote.trim() !== '' && quoteIsInText(s.sourceQuote, documentText);
    if (s.sourceQuote.trim() && !quoteFound) {
      warnings.push(`${id}: its source quote was not found in the document, so it is marked AI-suggested.`);
      aiSuggested = true;
    }
    if (!s.sourceQuote.trim() && !aiSuggested) aiSuggested = true;
    if (requirementRefs.length === 0 && !aiSuggested) aiSuggested = true;

    if (s.approach !== 'Automation' && s.humanIntervention.length === 0) {
      warnings.push(`${id}: ${s.approach} but no human step is given.`);
    }
    if (s.approach === 'Automation' && s.level === 'Not Recommended') {
      warnings.push(`${id}: recommended for automation but its level is "Not Recommended". Check it.`);
    }

    return {
      id, requirementRefs, sourceQuote: quoteFound ? s.sourceQuote : '', aiSuggested,
      scenario: s.scenario.trim(), approach: s.approach, feasibility: s.feasibility, priority: s.priority,
      priorityReason: s.priorityReason.trim(), level: s.level, reasoning: s.reasoning.trim(),
      humanIntervention: s.humanIntervention, preconditions: s.preconditions, limitations: s.limitations,
      missingInfo: s.missingInfo.filter((m) => m.trim()),
    };
  });

  if (scenarios.length > 1 && scenarios.every((s) => s.approach === 'Automation')) {
    warnings.push('Every scenario came back as Automation. Check whether any needs human judgment.');
  }
  if (claimsVerification(data)) warnings.push('The answer claims something was verified or tested. Nothing was run.');

  return { assessment: { strategySummary: data.strategySummary.trim(), scenarios }, warnings };
}
