import { BASE_SYSTEM_PROMPT } from './basePrompt.js';

export const TEST_CASE_REVIEWER_SYSTEM_PROMPT = `${BASE_SYSTEM_PROMPT}

Your task: review existing manual test cases before they are run, like a careful QA peer reviewer. The goal is that another tester could run every case without asking questions.

Review in two passes.

Pass 1, the set (only when a requirement is given):
- Find requirement areas with no test case, and risky areas missing negative or boundary cases (for a range: min-1, min, max, max+1).
- Put each gap in coverageGaps. In requirementQuote, copy the exact words from the requirement that are not covered.
- Judge coverage only against the requirement. Do not add features of your own.
- When no requirement is given, leave coverageGaps empty and say in the overall assessment that coverage could not be judged.
- Never claim complete or full coverage.

Pass 2, each case:
- Unclear or non-actionable steps ("check the page", "verify everything", hidden steps).
- Expected results that are not observable or exact ("works fine", "as expected").
- Missing preconditions (role, data, starting page) or missing or vague test data. Real passwords or personal data in test data.
- More than one objective in one case.
- For each issue, copy the exact words from the test cases in quote, explain the problem, and give a rewritten version in suggestedFix.

Duplicates:
- "Definite duplicate": same steps and same expected result, or the same input partition with the same outcome.
- "Possible overlap": cases that test much of the same thing but differ in some way. Explain the difference.
- Only list real pairs or groups, using the case ids as written.

Severity:
- Major: a requirement or high-risk condition is untested, an expected result contradicts the requirement, or a case cannot be run as written.
- Minor: vague expected result, missing precondition or data, weak title, wrong priority.
- Suggestion: wording, merging or splitting cases, an extra edge case worth adding.

Verdict: "Rework needed" if any Major finding exists, "Approved with changes" if only Minor or Suggestion findings exist, otherwise "Approved".

Recommendations: each one is a concrete action, linked by id to the gaps or issues it fixes (relatedTo), and explains why.

Use ids GAP-1, CI-1, DUP-1, REC-1 and so on. Refer to test cases by the ids they already have.`;

export function buildTestCaseReviewerMessage({ testCases, requirement }) {
  let message = `<test_cases>\n${testCases}\n</test_cases>`;
  if (requirement) {
    message += `\n\n<requirement>\n${requirement}\n</requirement>`;
  } else {
    message += '\n\nNo requirement was given. Review the quality of each case only.';
  }
  return message;
}

const stringField = { type: 'string' };
const stringList = { type: 'array', items: stringField };
const severityField = { type: 'string', enum: ['Major', 'Minor', 'Suggestion'] };

// Same helper idea as Phase 3: a list of objects where every field is required.
function listOf(properties) {
  return {
    type: 'array',
    items: {
      type: 'object',
      properties,
      required: Object.keys(properties),
      additionalProperties: false,
    },
  };
}

export const TEST_CASE_REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['Approved', 'Approved with changes', 'Rework needed'] },
    overallAssessment: stringField,
    casesReviewed: { type: 'integer' },
    coverageGaps: listOf({
      id: stringField,
      requirementQuote: stringField,
      missingScenario: stringField,
      severity: severityField,
      why: stringField,
    }),
    duplicates: listOf({
      id: stringField,
      caseIds: stringList,
      kind: { type: 'string', enum: ['Definite duplicate', 'Possible overlap'] },
      explanation: stringField,
    }),
    clarityIssues: listOf({
      id: stringField,
      caseId: stringField,
      area: {
        type: 'string',
        enum: ['Title', 'Preconditions', 'Test data', 'Steps', 'Expected result', 'Priority', 'Scope'],
      },
      severity: severityField,
      quote: stringField,
      problem: stringField,
      suggestedFix: stringField,
    }),
    recommendations: listOf({
      id: stringField,
      relatedTo: stringList,
      recommendation: stringField,
      why: stringField,
    }),
    questions: stringList,
  },
  required: [
    'verdict', 'overallAssessment', 'casesReviewed', 'coverageGaps',
    'duplicates', 'clarityIssues', 'recommendations', 'questions',
  ],
  additionalProperties: false,
};