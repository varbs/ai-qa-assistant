import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';

const app = createApp();

test('GET /api/health returns status ok', async () => {
  const response = await request(app).get('/api/health');

  assert.equal(response.status, 200);
  assert.equal(response.body.status, 'ok');
  assert.equal(typeof response.body.apiKeyConfigured, 'boolean');
});

test('the health response never contains the API key itself', async () => {
  process.env.ANTHROPIC_API_KEY = 'sk-ant-test-fake-key';
  const response = await request(app).get('/api/health');

  assert.ok(!JSON.stringify(response.body).includes('sk-ant-test-fake-key'));
  delete process.env.ANTHROPIC_API_KEY;
});

test('unknown /api route returns a JSON 404', async () => {
  const response = await request(app).get('/api/does-not-exist');

  assert.equal(response.status, 404);
  assert.match(response.body.error, /Route not found/);
});