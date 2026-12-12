import express from 'express';
import healthRouter from './routes/health.js';
import { createAiRouter } from './routes/ai.js';
import * as claudeService from './services/claudeClient.js';
import { createRequirementsRouter } from './routes/requirements.js';
import { createTestCasesRouter } from './routes/testCases.js';
import { createTestCaseReviewRouter } from './routes/testCaseReview.js';
import { createBugReportsRouter } from './routes/bugReports.js';
import { createBugAnalysisRouter } from './routes/bugAnalysis.js';
import { createLiveRouter } from './routes/live.js';
import { createDocumentsRouter, documentUploadErrors } from './routes/documents.js';
import { createTestCaseFilesRouter } from './routes/testCaseFiles.js';

export function createApp({ aiService = claudeService, documentLoaders, fetchImpl, googleLimits, liveService, liveGuard } = {}) {
  const app = express();

  // Document upload and analysis read their own, bigger bodies, so they come
  // before the small JSON limit below. Other /api/requirements routes fall through.
  app.use('/api/requirements', createDocumentsRouter(aiService, { loaders: documentLoaders, fetchImpl, googleLimits }));
  app.use('/api/requirements', documentUploadErrors);
  app.use('/api/test-cases', createTestCaseFilesRouter({ loaders: documentLoaders }));
  app.use('/api/test-cases', documentUploadErrors);

  // Live URL inspection (Playwright behind the network guard).
  app.use('/api/live', createLiveRouter(aiService, { service: liveService, guardOptions: liveGuard }));

  // Bug analysis reads screenshots in its own, bigger JSON body.
  app.use('/api/bug-reports', createBugAnalysisRouter(aiService));

  // Lets Express read JSON request bodies.
  // The limit stops someone from sending a huge body to our server.
  app.use(express.json({ limit: '100kb' }));

  app.use('/api/health', healthRouter);
  app.use('/api/ai', createAiRouter(aiService));
  app.use('/api/requirements', createRequirementsRouter(aiService));
  app.use('/api/test-cases', createTestCasesRouter(aiService));
  app.use('/api/test-cases', createTestCaseReviewRouter(aiService));
  app.use('/api/bug-reports', createBugReportsRouter(aiService));

  // Any other /api URL that no route handled: reply with a clear 404 in JSON.
  app.use('/api', (req, res) => {
    res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
  });

  // Error handler: catches anything that throws inside a route.
  // It must have 4 parameters (err, req, res, next) so Express knows it is an error
  // handler. We do not use the last one, so it is named _next.
  app.use((err, req, res, _next) => {
    // Errors from express.json(): broken JSON or a body that is too big.
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'The request body is not valid JSON.' });
    }
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'The request body is too large.' });
    }

    // Our own errors carry a status and a message that is safe to show.
    if (err.statusCode) {
      if (err.statusCode >= 500) console.error(`[error] ${err.publicMessage} | ${err.details ?? ''}`);
      return res.status(err.statusCode).json({ error: err.publicMessage });
    }

    // Anything else is a bug: log it, but never send internal details to the browser.
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server.' });
  });

  return app;
}