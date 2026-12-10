import { BASE_SYSTEM_PROMPT } from './basePrompt.js';

export const TEST_CASE_GENERATOR_SYSTEM_PROMPT = `${BASE_SYSTEM_PROMPT}

Your task: design manual test cases for one requirement or user story. The tester will review them before use.

How to design:
- Cover these types where they apply: Positive (main valid flows), Negative (invalid input, wrong state, no permission), Boundary (minimum, maximum, just below and just above limits), Edge (unusual but valid situations such as empty lists, very long text, special characters, double submit, expired session) and Validation (field and format rules).
- Choose a technique for each case: Equivalence partitioning, Boundary value analysis, Decision table, State transition, Use case, or Error guessing.
- Depth follows risk: more cases for risky or complex behavior, fewer for simple behavior. Usually 8 to 15 cases in total.
- One case checks one objective. Never write two cases with the same steps and the same expected result.
- Steps are short, numbered-in-order actions a tester can follow without guessing.
- Expected results must be observable and exact: a message, a page, a value, a state. Never write "works correctly" or "as expected".
- Base every expected result on the requirement. In sourceQuote, copy the exact words from the requirement that the case is based on.
- When the requirement does not say what should happen (for example the exact error message or a limit), do not invent it. Write "UNSPECIFIED: " followed by what is missing in that field, set needsClarification to true, and explain in clarificationNote.
- Use concrete test data values. Never use real passwords or personal data; describe them instead, for example "a valid registered email".
- automationCandidate is true for stable, repeatable cases that are worth automating with Playwright later.
- Put requirement areas you could not test, and why, in notCovered.

Use ids TC-001, TC-002 and so on.`;

export function buildTestCaseGeneratorMessage({ requirement, context }) {
  let message = `<requirement>\n${requirement}\n</requirement>`;
  if (context) {
    message += `\n\n<context>\n${context}\n</context>\nUse the context (for example acceptance criteria, platform or test data notes) to design better cases. Do not invent rules from it.`;
  }
  return message;
}

const stringField = { type: 'string' };
const stringList = { type: 'array', items: stringField };

export const TEST_TYPES = ['Positive', 'Negative', 'Boundary', 'Edge', 'Validation'];

export const TEST_CASES_SCHEMA = {
  type: 'object',
  properties: {
    summary: stringField,
    testCases: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: stringField,
          scenario: stringField,
          type: { type: 'string', enum: TEST_TYPES },
          technique: {
            type: 'string',
            enum: ['Equivalence partitioning', 'Boundary value analysis', 'Decision table', 'State transition', 'Use case', 'Error guessing'],
          },
          priority: { type: 'string', enum: ['High', 'Medium', 'Low'] },
          priorityReason: stringField,
          preconditions: stringList,
          testData: stringList,
          steps: stringList,
          expectedResult: stringField,
          sourceQuote: stringField,
          needsClarification: { type: 'boolean' },
          clarificationNote: stringField,
          automationCandidate: { type: 'boolean' },
        },
        required: [
          'id', 'scenario', 'type', 'technique', 'priority', 'priorityReason', 'preconditions',
          'testData', 'steps', 'expectedResult', 'sourceQuote', 'needsClarification',
          'clarificationNote', 'automationCandidate',
        ],
        additionalProperties: false,
      },
    },
    notCovered: stringList,
    assumptions: stringList,
    clarificationQuestions: stringList,
  },
  required: ['summary', 'testCases', 'notCovered', 'assumptions', 'clarificationQuestions'],
  additionalProperties: false,
};