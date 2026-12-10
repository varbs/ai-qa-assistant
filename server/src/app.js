import express from 'express';
import healthRouter from './routes/health.js';

export function createApp() {
  const app = express();

  // Lets Express read JSON request bodies (we need this from Phase 2 on).
  // The limit stops someone from sending a huge body to our server.
  app.use(express.json({ limit: '100kb' }));

  // Every URL that starts with /api/health is handled by healthRouter.
  app.use('/api/health', healthRouter);

  // Any other /api URL that no route handled: reply with a clear 404 in JSON.
  app.use('/api', (req, res) => {
    res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
  });

  // Error handler: catches anything that throws inside a route.
  // It must have 4 parameters (err, req, res, next) so Express knows it is an error
  // handler. We do not use the last one, so it is named _next.
  app.use((err, req, res, _next) => {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server.' });
  });

  return app;
}