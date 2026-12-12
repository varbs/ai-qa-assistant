import express, { Router } from 'express';
import { AppError } from '../utils/AppError.js';
import { askForJson } from './testCases.js';
import { readAttachments } from '../bugs/attachments.js';
import { BUG_ANALYSIS_SYSTEM_PROMPT, BUG_ANALYSIS_SCHEMA, buildBugAnalysisMessage } from '../prompts/bugAnalysis.js';
import { validateBugAnalysis } from '../validators/validateBugAnalysis.js';

const PLATFORMS = ['Web', 'iOS', 'Android', 'Desktop'];
const ENV_KEYS = ['browser', 'os', 'device', 'appVersion', 'build'];
const MAX_DESCRIPTION = 10000;
const MAX_FIELD = 4000;
const MAX_ENV = 200;

function text(value, name, max, required = false) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new AppError(400, `Please describe the bug: "${name}" is empty.`);
    return '';
  }
  if (typeof value !== 'string') throw new AppError(400, `"${name}" must be text.`);
  const trimmed = value.trim();
  if (required && !trimmed) throw new AppError(400, `Please describe the bug: "${name}" is empty.`);
  if (trimmed.length > max) throw new AppError(400, `"${name}" is too long. The limit is ${max} characters.`);
  return trimmed;
}

export function readBugInput(body) {
  const platform = body?.platform ?? '';
  if (platform && !PLATFORMS.includes(platform)) throw new AppError(400, `"platform" must be one of ${PLATFORMS.join(', ')}.`);
  const env = body?.environment ?? {};
  if (typeof env !== 'object' || Array.isArray(env)) throw new AppError(400, '"environment" must be an object.');
  return {
    description: text(body?.description, 'description', MAX_DESCRIPTION, true),
    platform,
    environment: Object.fromEntries(ENV_KEYS.map((k) => [k, text(env[k], k, MAX_ENV)])),
    preconditions: text(body?.preconditions, 'preconditions', MAX_FIELD),
    steps: text(body?.steps, 'steps', MAX_FIELD),
    attachments: readAttachments(body?.attachments),
  };
}

/**
 * POST /api/bug-reports/analyze
 * body: { description, platform?, environment?: {browser, os, device, appVersion, build},
 *         preconditions?, steps?, attachments?: [{ name, type, data (base64) }] }
 * Attachments are checked, sent to Claude in this one request, and never stored.
 */
export function createBugAnalysisRouter(aiService) {
  const router = Router();
  // Up to 3 files of 5 MB grow by a third in base64.
  router.post('/analyze', express.json({ limit: '22mb' }), async (req, res) => {
    const input = readBugInput(req.body);
    const result = await askForJson(aiService, {
      system: BUG_ANALYSIS_SYSTEM_PROMPT,
      userMessage: buildBugAnalysisMessage(input),
      attachments: input.attachments.map((a) => ({ mediaType: a.mediaType, data: a.data })),
      effort: 'medium',
      jsonSchema: BUG_ANALYSIS_SCHEMA,
    });
    const checked = validateBugAnalysis(result.data, input);
    res.json({
      ...checked,
      attachments: input.attachments.map(({ name, kind, sizeBytes }) => ({ name, kind, sizeBytes })),
      meta: { model: result.model, usage: result.usage, estimatedCostUsd: result.estimatedCostUsd },
    });
  });
  return router;
}
