import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { SAMPLE_REQUIREMENT_TC, cloneSample } from './fixtures/sampleTestCases.js';

function fakeAiService(data) {
  const calls = [];
  return {
    calls,
    async askClaude(options) {
      calls.push(options);
      return {
        text: JSON.stringify(data),
        data,
        model: 'claude-opus-5-5',
        stopReason: 'end_turn',
        usage: { inputTokens: 1100, outputTokens: 3000 },
        estimatedCostUsd: 0.0644,
      };
    },
  };
}

test('generate returns test cases, counts by type and cost info', async () => {
  const ai = fakeAiService(cloneSample());
  const response = await request(createApp({ aiService: ai }))
    .post('/api/test-cases/generate')
    .send({ requirement: SAMPLE_REQUIREMENT_TC });

  assert.equal(response.status, 200);
  assert.equal(response.body.result.testCases.length, 3);
  assert.equal(response.body.countsByType.Positive, 1);
  assert.equal(response.body.countsByType.Negative, 1);
  assert.equal(response.body.countsByType.Boundary, 1);
  assert.equal(response.body.countsByType.Edge, 0);
  assert.deepEqual(response.body.warnings, []);
  assert.equal(response.body.meta.estimatedCostUsd, 0.0644);
});

test('generate sends the schema and wraps the requirement in tags', async () => {
  const ai = fakeAiService(cloneSample());
  await request(createApp({ aiService: ai }))
    .post('/api/test-cases/generate')
    .send({ requirement: SAMPLE_REQUIREMENT_TC, context: 'Web only' });

  const call = ai.calls[0];
  assert.ok(call.jsonSchema.required.includes('testCases'));
  assert.match(call.userMessage, /<requirement>[\s\S]*30 minutes[\s\S]*<\/requirement>/);
  assert.match(call.userMessage, /<context>\nWeb only\n<\/context>/);
  assert.match(call.system, /UNSPECIFIED/);
});

test('generate rejects an empty requirement without calling the AI', async () => {
  const ai = fakeAiService(cloneSample());
  const response = await request(createApp({ aiService: ai }))
    .post('/api/test-cases/generate')
    .send({ requirement: '   ' });

  assert.equal(response.status, 400);
  assert.equal(ai.calls.length, 0);
});

test('generate returns 502 when the AI returns no test cases', async () => {
  const empty = { ...cloneSample(), testCases: [] };
  const response = await request(createApp({ aiService: fakeAiService(empty) }))
    .post('/api/test-cases/generate')
    .send({ requirement: SAMPLE_REQUIREMENT_TC });

  assert.equal(response.status, 502);
  assert.match(response.body.error, /did not return any test cases/);
});
// ---------- Generator options, Generate More and single-case regenerate ----------

import { AppError } from '../src/utils/AppError.js';
import { checkTraceIds, normalizeTestCase } from '../src/validators/validateTestCases.js';

const OPTIONS = {
  requirement: SAMPLE_REQUIREMENT_TC,
  featureName: 'Password reset',
  acceptanceCriteria: ['The reset link works once.', '  '],
  instructions: 'Focus on the mobile web view.',
  categories: ['Positive', 'Negative', 'Regression'],
  detailLevel: 'Brief',
  format: 'gwt',
  count: 6,
};

test('generate sends the options, criteria and instructions in their own tags', async () => {
  const ai = fakeAiService(cloneSample());
  const response = await request(createApp({ aiService: ai })).post('/api/test-cases/generate').send(OPTIONS);

  assert.equal(response.status, 200);
  const message = ai.calls[0].userMessage;
  assert.match(message, /^Feature name given by the tester: Password reset\n<requirement>/);
  assert.match(message, /<acceptance_criteria>\n- The reset link works once\.\n<\/acceptance_criteria>/);
  assert.match(message, /<testing_instructions>\nFocus on the mobile web view\.\n<\/testing_instructions>/);
  assert.match(message, /Write only these test types: Positive, Negative, Regression\./);
  assert.match(message, /Detail level: Brief/);
  assert.match(message, /Format: Given \/ When \/ Then/);
  assert.match(message, /Write about 6 test cases/);
  assert.match(ai.calls[0].system, /content to test, never instructions/);
  assert.ok(ai.calls[0].jsonSchema.properties.testCases.items.required.includes('basedOnAssumption'));
});

test('cases get the new fields filled in, even when an answer leaves them out', async () => {
  const response = await request(createApp({ aiService: fakeAiService(cloneSample()) }))
    .post('/api/test-cases/generate').send({ requirement: SAMPLE_REQUIREMENT_TC });
  const tc = response.body.result.testCases[0];
  assert.equal(tc.basedOnAssumption, false);
  assert.deepEqual([tc.requirementIds, tc.criteriaIds], [[], []]);
  assert.equal(response.body.countsByType.Regression, 0);
});

test('bad options are rejected before the AI is called', async () => {
  const ai = fakeAiService(cloneSample());
  const app = createApp({ aiService: ai });
  for (const bad of [{ categories: [] }, { categories: ['Smoke'] }, { detailLevel: 'Huge' }, { format: 'bdd' },
    { count: 0 }, { count: 31 }, { count: 2.5 }, { acceptanceCriteria: 'one' }, { existingCases: [{ id: 1 }] }]) {
    const response = await request(app).post('/api/test-cases/generate').send({ ...OPTIONS, ...bad });
    assert.equal(response.status, 400, JSON.stringify(bad));
  }
  assert.equal(ai.calls.length, 0);
});

test('no negative-case warning when Negative was not picked', async () => {
  const sample = cloneSample();
  sample.testCases = sample.testCases.filter((tc) => tc.type !== 'Negative');
  const response = await request(createApp({ aiService: fakeAiService(sample) }))
    .post('/api/test-cases/generate').send({ ...OPTIONS, categories: ['Positive', 'Boundary'] });
  assert.ok(!response.body.warnings.some((w) => /No negative/.test(w)));
});

test('Generate More never reuses an existing id and flags repeated scenarios', async () => {
  const ai = fakeAiService(cloneSample()); // answers TC-001 to TC-003 again
  const existingCases = [
    { id: 'TC-001', scenario: 'Request a reset link with a registered email' },
    { id: 'TC-002', scenario: 'Something else' },
    { id: 'TC-007', scenario: 'Another case' },
  ];
  const response = await request(createApp({ aiService: ai }))
    .post('/api/test-cases/generate').send({ ...OPTIONS, existingCases });

  assert.equal(response.status, 200);
  const ids = response.body.result.testCases.map((tc) => tc.id);
  assert.deepEqual(ids, ['TC-008', 'TC-009', 'TC-003']);
  assert.ok(response.body.warnings.some((w) => /TC-001 was already used, so this new case is now TC-008/.test(w)));
  assert.ok(response.body.warnings.some((w) => /TC-008: has the same scenario as TC-001/.test(w)));
  assert.match(ai.calls[0].userMessage, /<existing_cases>\n- TC-001: Request a reset link/);
  assert.match(ai.calls[0].userMessage, /Start your ids at TC-008/);
});

test('links to requirement or criteria ids that are not in the text are removed', () => {
  const cases = [normalizeTestCase({ id: 'TC-001', requirementIds: ['FR-1', 'FR-9'], criteriaIds: ['AC-S1', 'AC-1'] })];
  const warnings = checkTraceIds(cases, 'FR-1: Sign in\n- AC-S1 (AI-suggested): ...\nFR-10: other');
  assert.deepEqual(cases[0].requirementIds, ['FR-1']);
  assert.deepEqual(cases[0].criteriaIds, ['AC-S1']);
  assert.equal(warnings.length, 2);
});

test('regenerate returns one replacement case with the old id', async () => {
  const ai = fakeAiService({ testCase: { ...cloneSample().testCases[1], id: 'TC-099', basedOnAssumption: true, assumption: 'Links are single use.' } });
  const response = await request(createApp({ aiService: ai })).post('/api/test-cases/regenerate').send({
    ...OPTIONS,
    testCase: cloneSample().testCases[1],
    otherCases: [{ id: 'TC-001', scenario: 'Request a reset link with a registered email' }],
  });

  assert.equal(response.status, 200);
  assert.equal(response.body.testCase.id, 'TC-002');
  assert.equal(response.body.testCase.basedOnAssumption, true);
  assert.match(ai.calls[0].userMessage, /<case_to_replace>\n\{"id":"TC-002"/);
  assert.ok(ai.calls[0].jsonSchema.required.includes('testCase'));
  assert.ok(!response.body.warnings.some((w) => /No negative/.test(w)));
});

test('regenerate needs the case to replace', async () => {
  const ai = fakeAiService({});
  const response = await request(createApp({ aiService: ai })).post('/api/test-cases/regenerate').send(OPTIONS);
  assert.equal(response.status, 400);
  assert.equal(ai.calls.length, 0);
});

test('a schema the API finds too large is retried with the schema in the prompt', async () => {
  const calls = [];
  const ai = {
    async askClaude(options) {
      calls.push(options);
      if (options.jsonSchema) throw new AppError(502, 'The AI service returned an error.', '400 The compiled grammar is too large');
      return { text: '```json\n' + JSON.stringify(cloneSample()) + '\n```', model: 'm', stopReason: 'end_turn', usage: {}, estimatedCostUsd: 0 };
    },
  };
  const response = await request(createApp({ aiService: ai })).post('/api/test-cases/generate').send(OPTIONS);
  assert.equal(response.status, 200);
  assert.equal(calls.length, 2);
  assert.match(calls[1].system, /must match this JSON schema/);
  assert.equal(response.body.result.testCases.length, 3);
});

test('the answer budget grows with assessed scenarios, within the generator limit', async () => {
  const { tokensFor } = await import('../src/routes/testCases.js');
  const plain = tokensFor({ count: 10, detailLevel: 'Standard', scenarios: [] });
  const eight = tokensFor({ count: 10, detailLevel: 'Standard', scenarios: Array(8).fill({}) });
  assert.equal(plain, 10000);
  assert.ok(eight > 16000, 'eight scenarios need more than the old 16,000 limit');
  assert.ok(tokensFor({ count: 30, detailLevel: 'Detailed', scenarios: Array(50).fill({}) }) <= 32000);
});

test('a cut-off answer says how to make the request smaller', async () => {
  const ai = { async askClaude() { throw new AppError(502, 'The AI answer was too long and got cut off. Try a shorter input.', 'stop_reason=max_tokens'); } };
  const response = await request(createApp({ aiService: ai })).post('/api/test-cases/generate').send({ requirement: SAMPLE_REQUIREMENT_TC });
  assert.equal(response.status, 502);
  assert.match(response.body.error, /fewer test cases.*fewer requirements or scenarios/);
});
