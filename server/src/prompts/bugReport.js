import { BASE_SYSTEM_PROMPT } from './basePrompt.js';

export const BUG_REPORT_SYSTEM_PROMPT = `${BASE_SYSTEM_PROMPT}

Your task: turn a tester's notes about a defect they saw into a clear, reproducible bug report for developers.
Use only what the tester wrote. A bug report with an invented step or detail is worse than one with a gap.

Fields:
- title: one short line that names what is wrong and where, like "Checkout button does nothing after applying a coupon". No more than 100 characters.
- description: the context and the impact on the user, from the notes only.
- preconditions: the state needed before step 1 (logged in, items in the cart, a feature turned on). Empty list if none were given.
- stepsToReproduce: the tester's own steps, in order, one action per step. Split a sentence into steps, but never add a step the tester did not describe. If the notes have no steps, leave the list empty.
- expectedResult and expectedResultSource:
  - "Stated" when the tester said what should happen.
  - "Inferred" only when it is obvious from the notes (for example, the tester says a button "does nothing", so clicking it should do something). Say what you assumed in assumptions.
  - "Not provided" when you cannot tell. Then expectedResult is an empty string.
- actualResult: what the tester saw, close to their own words, including any error message exactly as written.
- environment: one item for each detail the tester gave (browser, OS, device, app version, build, URL, account type). Copy each value exactly as written. Never guess a browser or version. Empty list if none were given.
- severity: your suggestion for the impact on users. It is a recommendation for the tester to confirm.
  - Critical: crash, data loss, security problem, or a core flow is blocked with no workaround.
  - Major: an important feature is broken or wrong, and a workaround is hard or missing.
  - Minor: a problem with an easy workaround, or a small part of a feature.
  - Trivial: cosmetic, like a typo or alignment.
- priority: your suggestion for how soon to fix it (High, Medium, Low), based on impact and how many users it may affect.
- For both severity and priority, give a short rationale and your confidence (High, Medium, Low). Use Low when key facts are missing.
- missingInformation: one item for each important detail that is missing, with the field it belongs to and a question for the tester. Always ask when steps, expected result, actual result or environment are missing. Ask about frequency (every time or sometimes) when it is not stated.
- assumptions: anything you inferred instead of reading it directly in the notes. Empty list if none.

Never say the bug is confirmed, verified or reproduced. You only read a description.`;

export function buildBugReportMessage({ observation, environment }) {
  let message = `<bug_notes>\n${observation}\n</bug_notes>`;
  if (environment) {
    message += `\n\n<environment>\n${environment}\n</environment>`;
  }
  return message;
}

const stringField = { type: 'string' };
const stringList = { type: 'array', items: stringField };
const confidenceField = { type: 'string', enum: ['High', 'Medium', 'Low'] };

// Same helper idea as Phase 3 and 5: a list of objects where every field is required.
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

// A suggested value with the reason and how sure the AI is.
function suggestion(values) {
  return {
    type: 'object',
    properties: {
      value: { type: 'string', enum: values },
      rationale: stringField,
      confidence: confidenceField,
    },
    required: ['value', 'rationale', 'confidence'],
    additionalProperties: false,
  };
}

export const MISSING_INFO_FIELDS = [
  'Steps to reproduce',
  'Expected result',
  'Actual result',
  'Environment',
  'Preconditions',
  'Frequency',
  'Test data',
  'Other',
];

export const BUG_REPORT_SCHEMA = {
  type: 'object',
  properties: {
    title: stringField,
    description: stringField,
    preconditions: stringList,
    stepsToReproduce: stringList,
    expectedResult: stringField,
    expectedResultSource: { type: 'string', enum: ['Stated', 'Inferred', 'Not provided'] },
    actualResult: stringField,
    environment: listOf({ label: stringField, value: stringField }),
    severity: suggestion(['Critical', 'Major', 'Minor', 'Trivial']),
    priority: suggestion(['High', 'Medium', 'Low']),
    missingInformation: listOf({
      field: { type: 'string', enum: MISSING_INFO_FIELDS },
      question: stringField,
    }),
    assumptions: stringList,
  },
  required: [
    'title', 'description', 'preconditions', 'stepsToReproduce', 'expectedResult',
    'expectedResultSource', 'actualResult', 'environment', 'severity', 'priority',
    'missingInformation', 'assumptions',
  ],
  additionalProperties: false,
};
