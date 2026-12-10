import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { SAMPLE_BUG_NOTES, SAMPLE_BUG_ENVIRONMENT, cloneBugReport } from './fixtures/sampleBugReport.js';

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
        usage: { inputTokens: 1100, outputTokens: 900 },
        estimatedCostUsd: 0.0224,
      };
    },
  };
}

test('bug report returns the report, warnings and cost info', async () => {
  const ai = fakeAiService(cloneBugReport());
  const response = await request(createApp({ aiService: ai }))
    .post('/api/bug-reports')
    .send({ observation: SAMPLE_BUG_NOTES, environment: SAMPLE_BUG_ENVIRONMENT });

  assert.equal(response.status, 200);
  assert.equal(response.body.report.title, 'Checkout button does nothing after applying a coupon');
  assert.equal(response.body.complete, false);
  assert.deepEqual(response.body.warnings, []);
  assert.equal(response.body.meta.estimatedCostUsd, 0.0224);
});

test('bug report wraps the notes and environment in tags and sends the schema', async () => {
  const ai = fakeAiService(cloneBugReport());
  await request(createApp({ aiService: ai }))
    .post('/api/bug-reports')
    .send({ observation: SAMPLE_BUG_NOTES, environment: SAMPLE_BUG_ENVIRONMENT });

  const call = ai.calls[0];
  assert.ok(call.jsonSchema.required.includes('missingInformation'));
  assert.match(call.userMessage, /<bug_notes>[\s\S]*SAVE10[\s\S]*<\/bug_notes>/);
  assert.match(call.userMessage, /<environment>[\s\S]*Chrome 131[\s\S]*<\/environment>/);
});

test('bug report works without environment and leaves out the environment tag', async () => {
  const report = { ...cloneBugReport(), environment: [] };
  report.missingInformation.push({ field: 'Environment', question: 'Which browser and OS did you use?' });
  const ai = fakeAiService(report);
  const response = await request(createApp({ aiService: ai }))
    .post('/api/bug-reports')
    .send({ observation: SAMPLE_BUG_NOTES });

  assert.equal(response.status, 200);
  assert.deepEqual(response.body.warnings, []);
  assert.doesNotMatch(ai.calls[0].userMessage, /<environment>/);
});

test('bug report rejects empty notes without calling the AI', async () => {
  const ai = fakeAiService(cloneBugReport());
  const response = await request(createApp({ aiService: ai }))
    .post('/api/bug-reports')
    .send({ observation: '   ' });

  assert.equal(response.status, 400);
  assert.match(response.body.error, /observation/);
  assert.equal(ai.calls.length, 0);
});
