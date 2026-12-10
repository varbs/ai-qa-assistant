import { Router } from 'express';

const router = Router();

// GET /api/health -> tells the frontend (and you) that the server is alive.
router.get('/', (req, res) => {
  res.json({
    status: 'ok',
    service: 'ai-qa-assistant-api',
    timestamp: new Date().toISOString(),
    apiKeyConfigured: Boolean(process.env.ANTHROPIC_API_KEY),
  });
});

export default router;