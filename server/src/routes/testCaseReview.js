import { Router } from 'express';
import { config } from '../config.js';
import {
  TEST_CASE_REVIEWER_SYSTEM_PROMPT,
  TEST_CASE_REVIEW_SCHEMA,
  buildTestCaseReviewerMessage,
} from '../prompts/testCaseReviewer.js';
import { validateText } from '../validators/validateText.js';
import { validateReview, countBySeverity } from '../validators/validateReview.js';
import {
  TEST_CASE_IMPROVER_SYSTEM_PROMPT,
  TEST_CASE_IMPROVEMENT_SCHEMA,
  buildTestCaseImproverMessage,
} from '../prompts/testCaseImprover.js';
import { validateImprovement } from '../validators/validateImprovement.js';
import { askForJson } from './testCases.js';
import { AppError } from '../utils/AppError.js';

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

  // POST /api/test-cases/improve  body: { testCases, requirement?, review }
  // Rewrites the cases the review found issues in. Nothing is applied here: the tester
  // compares each rewrite with the original and approves it in the browser.
  router.post('/improve', async (req, res) => {
    const testCases = validateText(req.body?.testCases, { fieldName: 'testCases', maxChars: MAX_TEST_CASES_CHARS });
    const hasRequirement = typeof req.body?.requirement === 'string' && req.body.requirement.trim() !== '';
    const requirement = hasRequirement
      ? validateText(req.body.requirement, { fieldName: 'requirement', maxChars: config.maxInputChars })
      : '';
    const { findings, findingIds, issueCaseIds } = readFindings(req.body?.review);

    const result = await askForJson(aiService, {
      system: TEST_CASE_IMPROVER_SYSTEM_PROMPT,
      userMessage: buildTestCaseImproverMessage({ testCases, requirement, findings }),
      effort: 'medium',
      jsonSchema: TEST_CASE_IMPROVEMENT_SCHEMA,
      maxTokens: 16000,
    });

    const improvement = result.data;
    const warnings = validateImprovement(improvement, { testCasesText: testCases, findingIds, issueCaseIds });
    res.json({
      improvement,
      warnings,
      meta: { model: result.model, usage: result.usage, estimatedCostUsd: result.estimatedCostUsd },
    });
  });

  return router;
}

const MAX_FINDINGS = 100;
const clip = (value, max = 2000) => String(value ?? '').slice(0, max);

// Only the review's clarity issues and recommendations are sent back, as plain lines.
function readFindings(review) {
  const issues = Array.isArray(review?.clarityIssues) ? review.clarityIssues.slice(0, MAX_FINDINGS) : null;
  const recs = Array.isArray(review?.recommendations) ? review.recommendations.slice(0, MAX_FINDINGS) : [];
  if (!issues) throw new AppError(400, 'Send the review the improvements are for (review.clarityIssues).');
  const usable = issues.filter((i) => i && typeof i === 'object' && String(i.caseId ?? '').trim());
  if (usable.length === 0) throw new AppError(400, 'The review found no issues in individual test cases, so there is nothing to improve.');

  const lines = [
    ...usable.map((i) => `${clip(i.id, 40)} (${clip(i.caseId, 60)}, ${clip(i.area, 40)}, ${clip(i.severity, 20)}): ${clip(i.problem)} Quote: "${clip(i.quote)}" Suggested fix: ${clip(i.suggestedFix)}`),
    ...recs.filter((r) => r && typeof r === 'object').map((r) => `${clip(r.id, 40)}: ${clip(r.recommendation)}`),
  ];
  return {
    findings: lines.join('\n'),
    findingIds: [...usable.map((i) => clip(i.id, 40)), ...recs.map((r) => clip(r?.id, 40))],
    issueCaseIds: usable.map((i) => clip(i.caseId, 60)),
  };
}