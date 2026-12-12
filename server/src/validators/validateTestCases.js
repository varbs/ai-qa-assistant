import { AppError } from '../utils/AppError.js';
import { normalize, quoteIsInText, claimsVerification } from './aiChecks.js';
import { TEST_TYPES } from '../prompts/testCaseGenerator.js';

const VAGUE_EXPECTED = /\b(works? (correctly|properly|fine)|as expected|should work|behaves correctly)\b/i;

/**
 * Checks generated test cases. Returns a list of warnings for the tester.
 * Throws an AppError when the answer can't be shown at all.
 */
export function validateTestCases(result, requirementText, { categories } = {}) {
  if (!result || !Array.isArray(result.testCases)) {
    throw new AppError(502, 'The AI returned test cases in an unexpected format. Please try again.', 'testCases is not a list');
  }
  if (result.testCases.length === 0) {
    throw new AppError(502, 'The AI did not return any test cases. Try adding more detail to the requirement.');
  }

  const warnings = [];
  const seenIds = new Set();
  const seenContent = new Map();

  for (const tc of result.testCases) {
    // Unique ids, so testers can refer to a case without confusion.
    if (seenIds.has(tc.id)) warnings.push(`${tc.id}: this id is used more than once.`);
    seenIds.add(tc.id);

    // Every case needs steps and an expected result.
    if (!Array.isArray(tc.steps) || tc.steps.length === 0) warnings.push(`${tc.id}: has no test steps.`);
    if (!tc.expectedResult || !tc.expectedResult.trim()) warnings.push(`${tc.id}: has no expected result.`);

    // Expected results must be observable, not "works correctly".
    if (VAGUE_EXPECTED.test(tc.expectedResult)) {
      warnings.push(`${tc.id}: the expected result is vague ("${tc.expectedResult}"). Make it observable.`);
    }

    // Each case must be based on words that really are in the requirement.
    if (!quoteIsInText(tc.sourceQuote, requirementText)) {
      warnings.push(`${tc.id}: its source quote was not found in your requirement. Check the expected result is not invented.`);
    }

    // Same steps + same expected result = duplicate case.
    const fingerprint = normalize(`${(tc.steps || []).join('|')}=>${tc.expectedResult}`);
    if (seenContent.has(fingerprint)) {
      warnings.push(`${tc.id}: looks like a duplicate of ${seenContent.get(fingerprint)}.`);
    } else {
      seenContent.set(fingerprint, tc.id);
    }
  }

  // Coverage: a good set almost always has negative tests.
  const typesUsed = new Set(result.testCases.map((tc) => tc.type));
  if (!typesUsed.has('Negative') && (!categories || categories.includes('Negative'))) {
    warnings.push('No negative test cases were generated. Consider what should happen with invalid input.');
  }

  if (claimsVerification(result)) {
    warnings.push('The test cases use words like "verified" or "passed". Nothing has been run yet.');
  }

  return warnings;
}

// Counts per test type, for a quick coverage overview on the page.
export function countByType(testCases) {
  const counts = Object.fromEntries(TEST_TYPES.map((type) => [type, 0]));
  for (const tc of testCases) counts[tc.type] = (counts[tc.type] ?? 0) + 1;
  return counts;
}
const ID_PATTERN = /^TC-(\d+)$/;

/** Fills fields an older or sloppy answer left out, so the page can rely on them. */
export function normalizeTestCase(tc) {
  const list = (value) => (Array.isArray(value) ? value.filter((v) => typeof v === 'string' && v.trim()) : []);
  return {
    ...tc,
    type: TEST_TYPES.includes(tc.type) ? tc.type : 'Edge',
    priority: ['High', 'Medium', 'Low'].includes(tc.priority) ? tc.priority : 'Medium',
    preconditions: list(tc.preconditions),
    testData: list(tc.testData),
    steps: list(tc.steps),
    basedOnAssumption: tc.basedOnAssumption === true,
    assumption: typeof tc.assumption === 'string' ? tc.assumption : '',
    requirementIds: list(tc.requirementIds),
    criteriaIds: list(tc.criteriaIds),
    scenarioId: typeof tc.scenarioId === 'string' ? tc.scenarioId.trim() : '',
    automatedChecks: list(tc.automatedChecks),
    humanValidation: list(tc.humanValidation),
  };
}

/**
 * Tags cases written from Automation Assessment scenarios. The approach, level and
 * feasibility come from the scenario (and the tester's override), never from the AI.
 */
export function applyScenarioTags(testCases, scenarios) {
  if (!scenarios.length) return [];
  const byId = new Map(scenarios.map((s) => [s.id, s]));
  const warnings = [];
  for (const tc of testCases) {
    const scenario = byId.get(tc.scenarioId);
    if (!scenario) {
      if (tc.scenarioId) warnings.push(`${tc.id}: scenario ${tc.scenarioId} was not one of the selected scenarios.`);
      tc.scenarioId = '';
      continue;
    }
    tc.testingApproach = scenario.approach;
    tc.automationLevel = scenario.level;
    tc.feasibility = scenario.feasibility;
    tc.automationCandidate = scenario.approach !== 'Manual';
    tc.requirementIds = [...new Set([...tc.requirementIds, ...scenario.requirementRefs.filter((r) => /(^|-)FR-/.test(r))])];
    tc.criteriaIds = [...new Set([...tc.criteriaIds, ...scenario.requirementRefs.filter((r) => /(^|-)AC-/.test(r))])];
    if (scenario.approach === 'Automation') tc.humanValidation = [];
    if (scenario.approach === 'Manual') tc.automatedChecks = [];
    if (scenario.approach === 'Hybrid' && (!tc.automatedChecks.length || !tc.humanValidation.length)) {
      warnings.push(`${tc.id}: a hybrid case needs both automated checks and human validation. Add the missing part.`);
    }
  }
  const covered = new Set(testCases.map((tc) => tc.scenarioId));
  const missing = scenarios.filter((s) => !covered.has(s.id)).map((s) => s.id);
  if (missing.length) warnings.push(`No test case came back for ${missing.join(', ')}.`);
  return warnings;
}

function idNumber(id) {
  const match = ID_PATTERN.exec(id ?? '');
  return match ? Number(match[1]) : 0;
}

/** The first free id after the existing ones, such as TC-013. */
export function nextFreeId(existingIds) {
  const highest = Math.max(0, ...existingIds.map(idNumber));
  return `TC-${String(highest + 1).padStart(3, '0')}`;
}

/**
 * Gives every new case an id that no existing or other new case uses.
 * Returns warnings for renumbered cases and for scenarios that repeat an existing one.
 */
export function assignUniqueIds(testCases, existingCases = []) {
  const warnings = [];
  const used = new Set(existingCases.map((c) => c.id));
  const existingScenarios = new Map(existingCases.map((c) => [normalize(c.scenario), c.id]));

  for (const tc of testCases) {
    if (!ID_PATTERN.test(tc.id ?? '') || used.has(tc.id)) {
      const old = tc.id;
      tc.id = nextFreeId([...used]);
      if (old) warnings.push(`${old} was already used, so this new case is now ${tc.id}.`);
    }
    used.add(tc.id);
    const twin = existingScenarios.get(normalize(tc.scenario));
    if (twin) warnings.push(`${tc.id}: has the same scenario as ${twin}. Delete one of them if they test the same thing.`);
  }
  return warnings;
}

/**
 * Keeps only requirement and criteria ids that really appear in the tester's text,
 * so a case can never be linked to a requirement that does not exist.
 */
export function checkTraceIds(testCases, sourceText) {
  const warnings = [];
  const known = (id) => new RegExp(`(^|[^A-Za-z0-9-])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`).test(sourceText);
  for (const tc of testCases) {
    for (const field of ['requirementIds', 'criteriaIds']) {
      const unknown = tc[field].filter((id) => !known(id));
      if (unknown.length) {
        tc[field] = tc[field].filter(known);
        warnings.push(`${tc.id}: removed link${unknown.length === 1 ? '' : 's'} to ${unknown.join(', ')}, which ${unknown.length === 1 ? 'is' : 'are'} not in your text.`);
      }
    }
  }
  return warnings;
}
