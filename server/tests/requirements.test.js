import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { SAMPLE_REQUIREMENT, sampleAnalysis } from './fixtures/sampleAnalysis.js';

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
        usage: { inputTokens: 900, outputTokens: 1200 },
        estimatedCostUsd: 0.0276,
      };
    },
  };
}

test('analyze returns the analysis, warnings and cost info', async () => {
  const ai = fakeAiService(sampleAnalysis);
  const response = await request(createApp({ aiService: ai }))
    .post('/api/requirements/analyze')
    .send({ requirement: SAMPLE_REQUIREMENT });

  assert.equal(response.status, 200);
  assert.equal(response.body.analysis.readiness, 'Ready with questions');
  assert.equal(response.body.analysis.functionalRequirements.length, 2);
  assert.deepEqual(response.body.warnings, []);
  assert.equal(response.body.meta.estimatedCostUsd, 0.0276);
});

test('analyze sends the schema and wraps the requirement in tags', async () => {
  const ai = fakeAiService(sampleAnalysis);
  await request(createApp({ aiService: ai }))
    .post('/api/requirements/analyze')
    .send({ requirement: SAMPLE_REQUIREMENT, context: 'Web app only' });

  const call = ai.calls[0];
  assert.ok(call.jsonSchema, 'a JSON schema must be sent');
  assert.ok(call.jsonSchema.required.includes('clarificationQuestions'));
  assert.match(call.userMessage, /<requirement>[\s\S]*30 minutes[\s\S]*<\/requirement>/);
  assert.match(call.userMessage, /<context>\nWeb app only\n<\/context>/);
  assert.match(call.system, /Never write criteria of your own/);
});

test('empty requirement is rejected and Claude is not called', async () => {
  const ai = fakeAiService(sampleAnalysis);
  const response = await request(createApp({ aiService: ai }))
    .post('/api/requirements/analyze')
    .send({ requirement: '' });

  assert.equal(response.status, 400);
  assert.equal(ai.calls.length, 0);
});

test('an invented quote produces a warning for the tester', async () => {
  const invented = {
    ...sampleAnalysis,
    functionalRequirements: [
      ...sampleAnalysis.functionalRequirements,
      { id: 'FR-3', description: 'Account locks after 5 attempts.', sourceQuote: 'locks after 5 failed attempts' },
    ],
  };
  const response = await request(createApp({ aiService: fakeAiService(invented) }))
    .post('/api/requirements/analyze')
    .send({ requirement: SAMPLE_REQUIREMENT });

  assert.equal(response.status, 200);
  assert.equal(response.body.warnings.length, 1);
  assert.match(response.body.warnings[0], /FR-3/);
});