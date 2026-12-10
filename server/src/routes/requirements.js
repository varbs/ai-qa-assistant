import { Router } from 'express';
import { config } from '../config.js';
import {
  REQUIREMENT_ANALYZER_SYSTEM_PROMPT,
  REQUIREMENT_ANALYSIS_SCHEMA,
  buildRequirementAnalyzerMessage,
} from '../prompts/requirementAnalyzer.js';
import { validateText } from '../validators/validateText.js';
import { validateAnalysis } from '../validators/validateAnalysis.js';

export function createRequirementsRouter(aiService) {
  const router = Router();

  // POST /api/requirements/analyze  body: { "requirement": "...", "context": "..." (optional) }
  router.post('/analyze', async (req, res) => {
    // Step 1: validate the input before spending any money.
    const requirement = validateText(req.body?.requirement, {
      fieldName: 'requirement',
      maxChars: config.maxInputChars,
    });
    const hasContext = typeof req.body?.context === 'string' && req.body.context.trim() !== '';
    const context = hasContext
      ? validateText(req.body.context, { fieldName: 'context', maxChars: 2000 })
      : '';

    // Step 2: ask Claude, requiring an answer that matches our JSON schema.
    const result = await aiService.askClaude({
      system: REQUIREMENT_ANALYZER_SYSTEM_PROMPT,
      userMessage: buildRequirementAnalyzerMessage({ requirement, context }),
      effort: 'medium',
      jsonSchema: REQUIREMENT_ANALYSIS_SCHEMA,
    });

    // Step 3: check the answer before we trust it.
    const warnings = validateAnalysis(result.data, requirement);

    res.json({
      analysis: result.data,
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