import { Router } from 'express';
import { config } from '../config.js';
import {
  TEST_CASE_REVIEWER_SYSTEM_PROMPT,
  TEST_CASE_REVIEW_SCHEMA,
  buildTestCaseReviewerMessage,
} from '../prompts/testCaseReviewer.js';
import { validateText } from '../validators/validateText.js';
import { validateReview, countBySeverity } from '../validators/validateReview.js';

// Test cases are longer than a requirement, so they get a bigger limit.
const MAX_TEST_CASES_CHARS = 20000;

export function createTestCaseReviewRouter(aiService) {
  const router = Router();

  // POST /api/test-cases/review  body: { "testCases": "...", "requirement": "..." (optional) }
  router.post('/review', async (req, res) => {
    // 1. Validate input
    const testCases = validateText(req.body?.testCases, {
      fieldName: 'testCases',
      maxChars: MAX_TEST_CASES_CHARS,
    });
    const hasRequirement = typeof req.body?.requirement === 'string' && req.body.requirement.trim() !== '';
    const requirement = hasRequirement
      ? validateText(req.body.requirement, { fieldName: 'requirement', maxChars: config.maxInputChars })
      : '';

    // 2. Ask Claude with a schema
    const result = await aiService.askClaude({
      system: TEST_CASE_REVIEWER_SYSTEM_PROMPT,
      userMessage: buildTestCaseReviewerMessage({ testCases, requirement }),
      effort: 'medium',
      jsonSchema: TEST_CASE_REVIEW_SCHEMA,
    });

    // 3. Validate output
    const review = result.data;
    const warnings = validateReview(review, { testCasesText: testCases, requirementText: requirement });

    // 4. Respond
    res.json({
      review,
      coverageAssessed: hasRequirement,
      severityCounts: countBySeverity(review),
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