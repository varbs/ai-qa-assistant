import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { SAMPLE_TEST_CASES, SAMPLE_REQUIREMENT_REVIEW, cloneReview } from './fixtures/sampleReview.js';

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
        usage: { inputTokens: 1300, outputTokens: 2000 },
        estimatedCostUsd: 0.0452,
      };
    },
  };
}

test('review returns the review, severity counts and cost info', async () => {
  const ai = fakeAiService(cloneReview());
  const response = await request(createApp({ aiService: ai }))
    .post('/api/test-cases/review')
    .send({ testCases: SAMPLE_TEST_CASES, requirement: SAMPLE_REQUIREMENT_REVIEW });

  assert.equal(response.status, 200);
  assert.equal(response.body.review.verdict, 'Rework needed');
  assert.equal(response.body.coverageAssessed, true);
  assert.deepEqual(response.body.severityCounts, { Major: 1, Minor: 1, Suggestion: 0 });
  assert.deepEqual(response.body.warnings, []);
  assert.equal(response.body.meta.estimatedCostUsd, 0.0452);
});

test('review wraps both inputs in tags and sends the schema', async () => {
  const ai = fakeAiService(cloneReview());
  await request(createApp({ aiService: ai }))
    .post('/api/test-cases/review')
    .send({ testCases: SAMPLE_TEST_CASES, requirement: SAMPLE_REQUIREMENT_REVIEW });

  const call = ai.calls[0];
  assert.ok(call.jsonSchema.required.includes('duplicates'));
  assert.match(call.userMessage, /<test_cases>[\s\S]*TC-02[\s\S]*<\/test_cases>/);
  assert.match(call.userMessage, /<requirement>[\s\S]*5 failed attempts[\s\S]*<\/requirement>/);
});

test('review without a requirement says coverage was not assessed', async () => {
  const review = { ...cloneReview(), coverageGaps: [], verdict: 'Approved with changes' };
  review.recommendations = review.recommendations.filter((r) => !r.relatedTo.includes('GAP-1'));
  const ai = fakeAiService(review);
  const response = await request(createApp({ aiService: ai }))
    .post('/api/test-cases/review')
    .send({ testCases: SAMPLE_TEST_CASES });

  assert.equal(response.status, 200);
  assert.equal(response.body.coverageAssessed, false);
  assert.deepEqual(response.body.warnings, []);
  assert.match(ai.calls[0].userMessage, /No requirement was given/);
});

test('review rejects missing test cases without calling the AI', async () => {
  const ai = fakeAiService(cloneReview());
  const response = await request(createApp({ aiService: ai }))
    .post('/api/test-cases/review')
    .send({ requirement: SAMPLE_REQUIREMENT_REVIEW });

  assert.equal(response.status, 400);
  assert.match(response.body.error, /testCases/);
  assert.equal(ai.calls.length, 0);
});