import { Router } from 'express';
import { config } from '../config.js';
import { BUG_REPORT_SYSTEM_PROMPT, BUG_REPORT_SCHEMA, buildBugReportMessage } from '../prompts/bugReport.js';
import { validateText } from '../validators/validateText.js';
import { validateBugReport } from '../validators/validateBugReport.js';

// Environment details are short: browser, OS, version and so on.
const MAX_ENVIRONMENT_CHARS = 2000;

export function createBugReportsRouter(aiService) {
  const router = Router();

  // POST /api/bug-reports  body: { "observation": "...", "environment": "..." (optional) }
  router.post('/', async (req, res) => {
    // 1. Validate input
    const observation = validateText(req.body?.observation, {
      fieldName: 'observation',
      maxChars: config.maxInputChars,
    });
    const hasEnvironment = typeof req.body?.environment === 'string' && req.body.environment.trim() !== '';
    const environment = hasEnvironment
      ? validateText(req.body.environment, { fieldName: 'environment', maxChars: MAX_ENVIRONMENT_CHARS })
      : '';

    // 2. Ask Claude with a schema
    const result = await aiService.askClaude({
      system: BUG_REPORT_SYSTEM_PROMPT,
      userMessage: buildBugReportMessage({ observation, environment }),
      effort: 'medium',
      jsonSchema: BUG_REPORT_SCHEMA,
    });

    // 3. Validate output
    const report = result.data;
    const warnings = validateBugReport(report, { inputText: `${observation}\n${environment}` });

    // 4. Respond
    res.json({
      report,
      // Ready to file only when nothing important is missing.
      complete: report.missingInformation.length === 0,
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
