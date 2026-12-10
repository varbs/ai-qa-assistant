import { createApp } from './app.js';
import { config } from './config.js';

if (!process.env.ANTHROPIC_API_KEY) {
  console.warn('Warning: ANTHROPIC_API_KEY is not set in server/.env. AI requests will fail.');
}

const app = createApp();

app.listen(config.port, () => {
  console.log(`API server running at http://localhost:${config.port} (model: ${config.claude.model})`);
});