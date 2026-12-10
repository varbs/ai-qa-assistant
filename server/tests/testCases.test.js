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