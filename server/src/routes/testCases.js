import { Router } from 'express';
import { config } from '../config.js';
import {
  TEST_CASE_GENERATOR_SYSTEM_PROMPT,
  TEST_CASES_SCHEMA,
  buildTestCaseGeneratorMessage,
} from '../prompts/testCaseGenerator.js';
import { validateText } from '../validators/validateText.js';
import { validateTestCases, countByType } from '../validators/validateTestCases.js';

export function createTestCasesRouter(aiService) {
  const router = Router();

  // POST /api/test-cases/generate  body: { "requirement": "...", "context": "..." (optional) }
  router.post('/generate', async (req, res) => {
    // 1. Validate input
    const requirement = validateText(req.body?.requirement, {
      fieldName: 'requirement',
      maxChars: config.maxInputChars,
    });
    const hasContext = typeof req.body?.context === 'string' && req.body.context.trim() !== '';
    const context = hasContext
      ? validateText(req.body.context, { fieldName: 'context', maxChars: 4000 })
      : '';

    // 2. Ask Claude with a schema
    const result = await aiService.askClaude({
      system: TEST_CASE_GENERATOR_SYSTEM_PROMPT,
      userMessage: buildTestCaseGeneratorMessage({ requirement, context }),
      effort: 'medium',
      jsonSchema: TEST_CASES_SCHEMA,
    });

    // 3. Validate output
    const warnings = validateTestCases(result.data, requirement);

    // 4. Respond
    res.json({
      result: result.data,
      countsByType: countByType(result.data.testCases),
      warnings,
      meta: {
        model: result.model,
        usage: result.usage,
        estimatedCostUsd: result.estimatedCostUsd,
      },
    });
  });

  return router;
}