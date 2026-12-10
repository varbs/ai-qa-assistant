import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { AppError } from '../src/utils/AppError.js';

// A fake AI service: no network, no cost, always the same answer.
function fakeAiService(answer) {
  const calls = [];
  return {
    calls,
    async askClaude(options) {
      calls.push(options);
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
}

const okAnswer = {
  text: 'Hello tester!',
  model: 'claude-opus-5-5',
  stopReason: 'end_turn',
  usage: { inputTokens: 120, outputTokens: 40 },
  estimatedCostUsd: 0.00128,
};

test('POST /api/ai/test returns the AI answer and usage', async () => {
  const ai = fakeAiService(okAnswer);
  const response = await request(createApp({ aiService: ai }))
    .post('/api/ai/test')
    .send({ prompt: '  Say hello  ' });

  assert.equal(response.status, 200);
  assert.equal(response.body.text, 'Hello tester!');
  assert.equal(response.body.usage.inputTokens, 120);
  // The prompt was trimmed and a system prompt was sent with it.
  assert.equal(ai.calls[0].userMessage, 'Say hello');
  assert.match(ai.calls[0].system, /Never say a requirement, test, or bug is "verified"/);
});

test('empty prompt is rejected with 400 and the AI is not called', async () => {
  const ai = fakeAiService(okAnswer);
  const response = await request(createApp({ aiService: ai }))
    .post('/api/ai/test')
    .send({ prompt: '   ' });

  assert.equal(response.status, 400);
  assert.match(response.body.error, /cannot be empty/);
  assert.equal(ai.calls.length, 0);
});

test('missing or non-text prompt is rejected with 400', async () => {
  const app = createApp({ aiService: fakeAiService(okAnswer) });

  const missing = await request(app).post('/api/ai/test').send({});
  const number = await request(app).post('/api/ai/test').send({ prompt: 42 });

  assert.equal(missing.status, 400);
  assert.equal(number.status, 400);
});

test('prompt over the length limit is rejected with 400', async () => {
  const response = await request(createApp({ aiService: fakeAiService(okAnswer) }))
    .post('/api/ai/test')
    .send({ prompt: 'a'.repeat(10001) });

  assert.equal(response.status, 400);
  assert.match(response.body.error, /too long/);
});

test('broken JSON body returns 400', async () => {
  const response = await request(createApp({ aiService: fakeAiService(okAnswer) }))
    .post('/api/ai/test')
    .set('Content-Type', 'application/json')
    .send('{"prompt": ');

  assert.equal(response.status, 400);
  assert.match(response.body.error, /not valid JSON/);
});

test('AI service errors reach the user as a safe message', async () => {
  const failure = new AppError(429, 'The AI service is busy.', 'secret internal detail');
  const response = await request(createApp({ aiService: fakeAiService(failure) }))
    .post('/api/ai/test')
    .send({ prompt: 'Hi' });

  assert.equal(response.status, 429);
  assert.equal(response.body.error, 'The AI service is busy.');
  assert.ok(!JSON.stringify(response.body).includes('secret internal detail'));
});