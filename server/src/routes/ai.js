import { Router } from 'express';
import { config } from '../config.js';
import { BASE_SYSTEM_PROMPT } from '../prompts/basePrompt.js';
import { validateText } from '../validators/validateText.js';

// We receive the AI service as a parameter so tests can pass a fake one.
export function createAiRouter(aiService) {
  const router = Router();

  // POST /api/ai/test  body: { "prompt": "..." }
  // A simple endpoint to prove the backend can talk to Claude.
  router.post('/test', async (req, res) => {
    const prompt = validateText(req.body?.prompt, {
      fieldName: 'prompt',
      maxChars: config.maxInputChars,
    });

    const result = await aiService.askClaude({
      system: BASE_SYSTEM_PROMPT,
      userMessage: prompt,
      effort: 'low', // a quick test does not need deep thinking
    });

    res.json(result);
  });

  return router;
}