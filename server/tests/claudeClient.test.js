import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askClaude, estimateCostUsd } from '../src/services/claudeClient.js';

// A fake SDK client that returns a response shaped like the real Claude API.
function fakeSdk(response) {
  const requests = [];
  return {
    requests,
    beta: {
      messages: {
        stream(params) {
          requests.push(params);
          return { finalMessage: async () => response };
        },
      },
    },
  };
}

test('estimateCostUsd uses the price table', () => {
  // 1,000 input tokens at $4/M + 500 output tokens at $20/M = $0.004 + $0.01
  assert.equal(estimateCostUsd('claude-opus-5-5', 1000, 500), 0.014);
  assert.equal(estimateCostUsd('some-unknown-model', 1000, 500), null);
});

test('askClaude returns only the text blocks and the token usage', async () => {
  const sdk = fakeSdk({
    model: 'claude-opus-5-5',
    stop_reason: 'end_turn',
    content: [
      { type: 'thinking', thinking: '' },
      { type: 'text', text: 'Here is my answer.' },
    ],
    usage: { input_tokens: 100, output_tokens: 50 },
  });

  const result = await askClaude({ system: 'rules', userMessage: 'question', client: sdk });

  assert.equal(result.text, 'Here is my answer.');
  assert.deepEqual(result.usage, { inputTokens: 100, outputTokens: 50 });
  assert.equal(sdk.requests[0].system, 'rules');
  assert.equal(sdk.requests[0].messages[0].content, 'question');
});

test('a refusal becomes a 422 error, not an empty answer', async () => {
  const sdk = fakeSdk({
    model: 'claude-opus-5-5',
    stop_reason: 'refusal',
    stop_details: { type: 'refusal', category: null, explanation: 'declined' },
    content: [],
    usage: { input_tokens: 10, output_tokens: 0 },
  });

  await assert.rejects(
    askClaude({ system: 'rules', userMessage: 'question', client: sdk }),
    (err) => err.statusCode === 422
  );
});

test('missing API key gives a clear configuration error', async () => {
  const saved = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;

  await assert.rejects(
    askClaude({ system: 'rules', userMessage: 'question' }),
    (err) => err.statusCode === 500 && /not configured/.test(err.publicMessage)
  );

  if (saved) process.env.ANTHROPIC_API_KEY = saved;
});

test('with a JSON schema, the answer is parsed into data', async () => {
  const sdk = fakeSdk({
    model: 'claude-opus-5-5',
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: '{"summary":"ok"}' }],
    usage: { input_tokens: 100, output_tokens: 20 },
  });
  const schema = { type: 'object', properties: { summary: { type: 'string' } }, required: ['summary'], additionalProperties: false };

  const result = await askClaude({ system: 'rules', userMessage: 'q', jsonSchema: schema, client: sdk });

  assert.deepEqual(result.data, { summary: 'ok' });
  assert.deepEqual(sdk.requests[0].output_config.format, { type: 'json_schema', schema });
});

test('broken JSON from the AI becomes a clear 502 error', async () => {
  const sdk = fakeSdk({
    model: 'claude-opus-5-5',
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: '{"summary": "cut' }],
    usage: { input_tokens: 100, output_tokens: 20 },
  });

  await assert.rejects(
    askClaude({ system: 'rules', userMessage: 'q', jsonSchema: { type: 'object' }, client: sdk }),
    (err) => err.statusCode === 502 && /unexpected format/.test(err.publicMessage)
  );
});
test('askClaude sends screenshots and PDFs as content blocks before the text', async () => {
  const sdk = fakeSdk({ model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }], usage: { input_tokens: 1, output_tokens: 1 } });
  await askClaude({ system: 's', userMessage: 'notes', client: sdk, attachments: [{ mediaType: 'image/png', data: 'AAAA' }, { mediaType: 'application/pdf', data: 'BBBB' }] });
  assert.deepEqual(sdk.requests[0].messages[0].content, [
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
    { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'BBBB' } },
    { type: 'text', text: 'notes' },
  ]);
  await askClaude({ system: 's', userMessage: 'plain', client: sdk });
  assert.equal(sdk.requests[1].messages[0].content, 'plain', 'text-only calls are unchanged');
});
