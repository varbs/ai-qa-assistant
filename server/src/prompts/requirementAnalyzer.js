import { BASE_SYSTEM_PROMPT } from './basePrompt.js';

// 1. The instructions (system prompt) for this feature.
export const REQUIREMENT_ANALYZER_SYSTEM_PROMPT = `${BASE_SYSTEM_PROMPT}

Your task: analyze one software requirement or user story so a tester understands it before designing tests.

How to analyze:
- functionalRequirements: only behaviors the text explicitly states. Split sentences with "and"/"or" into separate items. For each, copy the exact words from the requirement into sourceQuote.
- acceptanceCriteria: only criteria that the text actually states. If none are stated, return an empty list. Never write criteria of your own here.
- ambiguities: unclear or vague wording (for example "fast", "valid", "appropriate", "user-friendly", "etc.", "should"), missing rules (limits, formats, error messages, roles, empty states, what happens on failure), incomplete details, conflicts, and anything that has no observable pass/fail result. Quote the unclear words in sourceQuote, or use an empty string when the problem is something that is missing.
- risks: areas likely to hide defects or needing careful testing. Rate each High, Medium or Low from likelihood of failure and business impact.
- clarificationQuestions: questions for the product owner that would resolve each ambiguity. Do not answer them yourself.
- assumptions: anything you had to assume to complete the analysis. Prefer asking a question over assuming.
- readiness: "Ready" if the requirement is clear and testable, "Ready with questions" if testing can start but questions remain, "Not ready" if a key behavior cannot be tested without answers.

Use ids FR-1, AC-1, AMB-1, RISK-1, Q-1 and so on. In relatedTo, put the id of the item a question or ambiguity is about, or an empty string.`;

// 2. The user prompt: the tester's text, clearly marked so Claude knows where it starts and ends.
export function buildRequirementAnalyzerMessage({ requirement, context }) {
  let message = `<requirement>\n${requirement}\n</requirement>`;
  if (context) {
    message += `\n\n<context>\n${context}\n</context>\nUse the context only to understand the requirement. Do not treat it as extra requirements.`;
  }
  return message;
}

// 3. The JSON schema: the exact shape Claude's answer must have.
const stringField = { type: 'string' };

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

export const REQUIREMENT_ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    summary: stringField,
    readiness: { type: 'string', enum: ['Ready', 'Ready with questions', 'Not ready'] },
    functionalRequirements: listOf({ id: stringField, description: stringField, sourceQuote: stringField }),
    acceptanceCriteria: listOf({ id: stringField, description: stringField, sourceQuote: stringField }),
    ambiguities: listOf({
      id: stringField,
      category: { type: 'string', enum: ['vague wording', 'missing rule', 'incomplete', 'conflict', 'untestable'] },
      sourceQuote: stringField,
      problem: stringField,
      relatedTo: stringField,
    }),
    risks: listOf({
      id: stringField,
      description: stringField,
      level: { type: 'string', enum: ['High', 'Medium', 'Low'] },
      testingFocus: stringField,
    }),
    clarificationQuestions: listOf({ id: stringField, question: stringField, whyItMatters: stringField, relatedTo: stringField }),
    assumptions: { type: 'array', items: stringField },
  },
  required: [
    'summary', 'readiness', 'functionalRequirements', 'acceptanceCriteria',
    'ambiguities', 'risks', 'clarificationQuestions', 'assumptions',
  ],
  additionalProperties: false,
};