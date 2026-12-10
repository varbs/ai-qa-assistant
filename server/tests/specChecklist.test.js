// Section 8 of the spec, "Initial QA Test Checklist", run against every feature route.
// Each check runs once per feature, so a new feature only needs one new line in FEATURES.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import Anthropic from '@anthropic-ai/sdk';
import { createApp } from '../src/app.js';
import { AppError } from '../src/utils/AppError.js';
import { askClaude } from '../src/services/claudeClient.js';

const FEATURES = [
  { name: 'Requirement Analyzer', url: '/api/requirements/analyze', field: 'requirement', maxChars: 10000 },
  { name: 'Test Case Generator', url: '/api/test-cases/generate', field: 'requirement', maxChars: 10000 },
  { name: 'Test Case Reviewer', url: '/api/test-cases/review', field: 'testCases', maxChars: 20000 },
  { name: 'Bug Report Assistant', url: '/api/bug-reports', field: 'observation', maxChars: 10000 },
];

// A fake AI that fails the test if it is ever called.
function aiThatMustNotBeCalled() {
  return {
    async askClaude() {
      throw new Error('The AI should not be called for invalid input');
    },
  };
}

// A fake AI that always fails with the given error.
function failingAi(error) {
  return {
    async askClaude() {
      throw error;
    },
  };
}

for (const feature of FEATURES) {
  test(`${feature.name}: empty, missing and non-text input is rejected with a clear message`, async () => {
    const app = createApp({ aiService: aiThatMustNotBeCalled() });
    for (const body of [{ [feature.field]: '' }, {}, { [feature.field]: 42 }]) {
      const response = await request(app).post(feature.url).send(body);
      assert.equal(response.status, 400, JSON.stringify(body));
      assert.match(response.body.error, new RegExp(feature.field));
    }
  });

  test(`${feature.name}: input over the length limit is rejected`, async () => {
    const app = createApp({ aiService: aiThatMustNotBeCalled() });
    const response = await request(app)
      .post(feature.url)
      .send({ [feature.field]: 'a'.repeat(feature.maxChars + 1) });
    assert.equal(response.status, 400);
    assert.match(response.body.error, /too long/);
  });

  test(`${feature.name}: a provider or network failure shows a useful error`, async () => {
    const app = createApp({
      aiService: failingAi(new AppError(503, 'Could not reach the AI service. Check your internet connection.', 'ECONNRESET')),
    });
    const response = await request(app).post(feature.url).send({ [feature.field]: 'Some text' });
    assert.equal(response.status, 503);
    assert.match(response.body.error, /Could not reach the AI service/);
    // Internal details stay in the server log only.
    assert.doesNotMatch(JSON.stringify(response.body), /ECONNRESET/);
  });

  test(`${feature.name}: an unexpected error never leaks secrets to the browser`, async () => {
    const app = createApp({ aiService: failingAi(new Error('boom with key sk-ant-api03-SECRET')) });
    const originalError = console.error;
    console.error = () => {}; // keep the test output clean
    try {
      const response = await request(app).post(feature.url).send({ [feature.field]: 'Some text' });
      assert.equal(response.status, 500);
      assert.equal(response.body.error, 'Something went wrong on the server.');
      assert.doesNotMatch(JSON.stringify(response.body), /sk-ant|SECRET|boom/);
    } finally {
      console.error = originalError;
    }
  });
}

test('a request body over 100 kB is rejected with 413', async () => {
  const app = createApp({ aiService: aiThatMustNotBeCalled() });
  const response = await request(app)
    .post('/api/bug-reports')
    .set('Content-Type', 'application/json')
    .send(JSON.stringify({ observation: 'a'.repeat(120_000) }));
  assert.equal(response.status, 413);
  assert.match(response.body.error, /too large/);
});

// A fake SDK whose stream() always fails with the given error.
function throwingSdk(error) {
  return { beta: { messages: { stream() { return { finalMessage: async () => { throw error; } }; } } } };
}

test('provider errors become safe messages with the right status', async () => {
  const cases = [
    { error: new Anthropic.RateLimitError(429, { type: 'error' }, 'rate limited', new Headers()), status: 429, text: /busy or the spend limit/ },
    { error: new Anthropic.APIConnectionError({ message: 'socket hang up' }), status: 503, text: /Could not reach the AI service/ },
    { error: new Anthropic.AuthenticationError(401, { type: 'error' }, 'invalid x-api-key', new Headers()), status: 502, text: /rejected our API key/ },
  ];
  for (const { error, status, text } of cases) {
    await assert.rejects(
      askClaude({ system: 'rules', userMessage: 'q', client: throwingSdk(error) }),
      (err) => err.statusCode === status && text.test(err.publicMessage)
    );
  }
});
