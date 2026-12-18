import { Router } from 'express';
import { config } from '../config.js';
import {
  TEST_CASE_GENERATOR_SYSTEM_PROMPT,
  TEST_CASES_SCHEMA,
  REGENERATE_CASE_SCHEMA,
  TEST_TYPES,
  DETAIL_LEVELS,
  CASE_FORMATS,
  TESTING_APPROACHES,
  AUTOMATION_LEVEL_NAMES,
  buildTestCaseGeneratorMessage,
  buildRegenerateCaseMessage,
} from '../prompts/testCaseGenerator.js';
import { validateText } from '../validators/validateText.js';
import {
  validateTestCases,
  countByType,
  normalizeTestCase,
  nextFreeId,
  assignUniqueIds,
  checkTraceIds,
  applyScenarioTags,
} from '../validators/validateTestCases.js';
import { AppError } from '../utils/AppError.js';
import { parseJsonAnswer } from '../validators/parseJsonAnswer.js';

const MAX_EXISTING_CASES = 300;

function optionalText(value, fieldName, maxChars) {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) return '';
  return validateText(value, { fieldName, maxChars });
}

function textList(value, fieldName, { maxItems, maxChars }) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
    throw new AppError(400, `"${fieldName}" must be a list of text lines.`);
  }
  const items = value.map((v) => v.trim()).filter(Boolean);
  if (items.length > maxItems) throw new AppError(400, `"${fieldName}" has too many lines. The limit is ${maxItems}.`);
  if (items.some((v) => v.length > maxChars)) throw new AppError(400, `A line in "${fieldName}" is too long. The limit is ${maxChars} characters.`);
  return items;
}

function caseSummaries(value, fieldName) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_EXISTING_CASES
    || value.some((c) => !c || typeof c.id !== 'string' || typeof c.scenario !== 'string')) {
    throw new AppError(400, `"${fieldName}" must be a list of up to ${MAX_EXISTING_CASES} cases, each with an id and a scenario.`);
  }
  return value.map((c) => ({ id: c.id.slice(0, 40), scenario: c.scenario.slice(0, 300) }));
}

/** Reads and checks everything the generator form sends. Old clients send only requirement and context. */
function readGeneratorInput(body = {}) {
  const input = {
    requirement: validateText(body.requirement, { fieldName: 'requirement', maxChars: config.maxInputChars }),
    context: optionalText(body.context, 'context', 4000),
    featureName: optionalText(body.featureName, 'featureName', 200),
    instructions: optionalText(body.instructions, 'instructions', 2000),
    acceptanceCriteria: textList(body.acceptanceCriteria, 'acceptanceCriteria', { maxItems: 50, maxChars: 1000 }),
    detailLevel: body.detailLevel ?? 'Standard',
    format: body.format ?? 'steps',
    categories: body.categories,
    count: body.count,
    scenarios: readScenarios(body.scenarios),
  };

  if (input.categories !== undefined) {
    if (!Array.isArray(input.categories) || input.categories.length === 0
      || input.categories.some((c) => !TEST_TYPES.includes(c))) {
      throw new AppError(400, `Pick at least one category: ${TEST_TYPES.join(', ')}.`);
    }
    input.categories = [...new Set(input.categories)];
  }
  if (!DETAIL_LEVELS.includes(input.detailLevel)) throw new AppError(400, `"detailLevel" must be one of ${DETAIL_LEVELS.join(', ')}.`);
  if (!CASE_FORMATS.includes(input.format)) throw new AppError(400, `"format" must be one of ${CASE_FORMATS.join(', ')}.`);
  if (input.count !== undefined && input.count !== null) {
    if (!Number.isInteger(input.count) || input.count < 1 || input.count > 30) {
      throw new AppError(400, '"count" must be a whole number from 1 to 30.');
    }
  } else {
    input.count = undefined;
  }
  return input;
}

// Scenarios picked on the Automation Assessment tab, with the tester's overrides applied.
function readScenarios(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 50) throw new AppError(400, '"scenarios" must be a list of up to 50 scenarios.');
  const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 20).map((x) => x.slice(0, 500)) : []);
  return value.map((s) => {
    if (!s || typeof s !== 'object' || !text(s.id, 40) || !text(s.scenario, 1000)) {
      throw new AppError(400, 'Each scenario needs an id and a description.');
    }
    if (!TESTING_APPROACHES.includes(s.approach)) throw new AppError(400, `"approach" must be one of ${TESTING_APPROACHES.join(', ')}.`);
    const level3 = (v) => (['High', 'Medium', 'Low'].includes(v) ? v : 'Medium');
    return {
      id: text(s.id, 40), scenario: text(s.scenario, 1000), requirementRefs: list(s.requirementRefs).map((r) => r.slice(0, 40)),
      approach: s.approach, priority: level3(s.priority), feasibility: level3(s.feasibility),
      level: AUTOMATION_LEVEL_NAMES.includes(s.level) ? s.level : 'Not Recommended', humanIntervention: list(s.humanIntervention),
    };
  });
}

// The text a case may quote from or link ids to: requirement, criteria and context.
function sourceTextOf(input) {
  return [input.requirement, ...input.acceptanceCriteria, input.context].join('\n');
}

function metaOf(result) {
  return { model: result.model, usage: result.usage, estimatedCostUsd: result.estimatedCostUsd };
}

// Longer answers for more or more detailed cases, within the configured limit.
// Assessed scenarios get at least one case each, often two, and each case carries
// automated checks or human validation, so they need more room per case.
export function tokensFor(input) {
  const scenarios = input.scenarios?.length ?? 0;
  const perCase = { Brief: 350, Standard: 600, Detailed: 1000 }[input.detailLevel] + (scenarios ? 250 : 0);
  const cases = Math.max(input.count ?? 15, scenarios * 2);
  // The extra 4,000 leaves room for the model's reasoning, which counts toward the limit.
  return Math.min(config.claude.generatorMaxTokens, Math.max(8000, cases * perCase + 4000));
}

const CUT_OFF = 'The AI answer was too long and got cut off. Ask for fewer test cases, choose a lower detail level, or send fewer requirements or scenarios at once.';
const cutOff = (err) => (err instanceof AppError && /max_tokens/.test(err.details ?? '') ? new AppError(502, CUT_OFF, err.details) : err);

/**
 * Asks with a strict JSON schema. If the API refuses the schema as too large
 * ("compiled grammar is too large"), asks again with the schema in the prompt and
 * reads the JSON from the text. The refused request is not charged.
 */
export async function askForJson(aiService, options) {
  try {
    return await aiService.askClaude(options);
  } catch (err) {
    if (!(err instanceof AppError) || !/grammar/i.test(err.details ?? '')) throw err;
    const { jsonSchema, ...rest } = options;
    const result = await askForJson(aiService, {
      ...rest,
      system: `${options.system}\n\nReply with one JSON object and nothing else. It must match this JSON schema:\n${JSON.stringify(jsonSchema)}`,
    });
    if (result.stopReason === 'max_tokens') {
      throw new AppError(502, 'The AI answer was too long and got cut off. Ask for fewer test cases.', 'stop_reason=max_tokens');
    }
    return { ...result, data: parseJsonAnswer(result.text) };
  }
}

export function createTestCasesRouter(aiService) {
  const router = Router();

  // POST /api/test-cases/generate
  // body: { requirement, context?, featureName?, acceptanceCriteria?, instructions?, categories?,
  //         detailLevel?, format?, count?, existingCases? }
  // With existingCases ("Generate More"), only new cases come back, with ids no existing case uses.
  router.post('/generate', async (req, res) => {
    const input = readGeneratorInput(req.body);
    const existingCases = caseSummaries(req.body?.existingCases, 'existingCases');
    const firstId = nextFreeId(existingCases.map((c) => c.id));

    const result = await askForJson(aiService, {
      system: TEST_CASE_GENERATOR_SYSTEM_PROMPT,
      userMessage: buildTestCaseGeneratorMessage({ ...input, existingCases, firstId }),
      effort: 'medium',
      jsonSchema: TEST_CASES_SCHEMA,
      maxTokens: tokensFor(input),
    }).catch((err) => { throw cutOff(err); });

    const sourceText = sourceTextOf(input);
    const data = result.data;
    if (data && Array.isArray(data.testCases)) data.testCases = data.testCases.map(normalizeTestCase);
    const warnings = validateTestCases(data, sourceText, { categories: input.categories });
    warnings.push(...assignUniqueIds(data.testCases, existingCases), ...checkTraceIds(data.testCases, sourceText));
    warnings.push(...applyScenarioTags(data.testCases, input.scenarios));

    res.json({
      result: data,
      countsByType: countByType(data.testCases),
      warnings,
      meta: metaOf(result),
    });
  });

  // POST /api/test-cases/regenerate
  // body: the generate fields, plus testCase (the case to redo) and otherCases [{ id, scenario }].
  // Returns one new case that keeps the old id.
  router.post('/regenerate', async (req, res) => {
    const input = readGeneratorInput(req.body);
    const testCase = req.body?.testCase;
    if (!testCase || typeof testCase.id !== 'string' || typeof testCase.scenario !== 'string') {
      throw new AppError(400, '"testCase" must be a test case with an id and a scenario.');
    }
    const otherCases = caseSummaries(req.body?.otherCases, 'otherCases').filter((c) => c.id !== testCase.id);

    const result = await askForJson(aiService, {
      system: TEST_CASE_GENERATOR_SYSTEM_PROMPT,
      userMessage: buildRegenerateCaseMessage({ ...input, testCase, otherCases }),
      effort: 'medium',
      jsonSchema: REGENERATE_CASE_SCHEMA,
      maxTokens: 6000,
    });

    if (!result.data?.testCase || typeof result.data.testCase !== 'object') {
      throw new AppError(502, 'The AI returned the test case in an unexpected format. Please try again.', 'testCase missing');
    }
    const replacement = { ...normalizeTestCase(result.data.testCase), id: testCase.id };
    const sourceText = sourceTextOf(input);
    // Checks for one case: skip the "no negative cases" note, which is about a whole set.
    const warnings = validateTestCases({ testCases: [replacement] }, sourceText, { categories: [] });
    warnings.push(...assignUniqueIds([{ ...replacement }], otherCases).filter((w) => /same scenario/.test(w)));
    warnings.push(...checkTraceIds([replacement], sourceText));
    if (input.scenarios.length) {
      warnings.push(...applyScenarioTags([replacement], input.scenarios).filter((w) => !/^No test case came back/.test(w)));
    }

    res.json({ testCase: replacement, warnings, meta: metaOf(result) });
  });

  return router;
}
