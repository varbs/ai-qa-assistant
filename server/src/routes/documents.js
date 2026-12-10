import express, { Router } from 'express';
import { config } from '../config.js';
import { AppError } from '../utils/AppError.js';
import { validateUpload, cleanFileName, FORMATS } from '../documents/fileValidation.js';
import { extractDocument } from '../documents/extractDocument.js';
import { importGoogleDocument } from '../documents/googleImport.js';
import { finalizeBlocks, documentStats, documentToPrompt, validateDocumentInput } from '../documents/structure.js';
import { DOCUMENT_ANALYZER_SYSTEM_PROMPT, buildDocumentAnalyzerMessage } from '../prompts/documentAnalyzer.js';
import { parseJsonAnswer } from '../validators/parseJsonAnswer.js';
import { validateDocumentAnalysis } from '../validators/validateDocumentAnalysis.js';

// Document-based requirement analysis. Mounted before the app's 100 kb JSON parser,
// because uploads and whole documents are bigger than a pasted requirement.
export function createDocumentsRouter(aiService, { loaders, fetchImpl, googleLimits } = {}) {
  const router = Router();

  function documentResponse({ fileName, format, formatLabel, sizeBytes, rawBlocks, source }) {
    const blocks = finalizeBlocks(rawBlocks);
    const stats = documentStats(blocks);
    return {
      document: {
        fileName,
        format,
        formatLabel,
        sizeBytes,
        stats,
        tooLong: stats.characters > config.documents.maxChars,
        maxChars: config.documents.maxChars,
        blocks,
        ...(source && { source }),
      },
    };
  }

  // POST /api/requirements/fetch-url  body: { url }
  // Fetches a Google Doc or Sheet that anyone with the link can view, and returns it
  // in the same shape as an uploaded file, for the same preview and analysis.
  // Nothing is analyzed here.
  router.post('/fetch-url', express.json({ limit: '10kb' }), async (req, res) => {
    const imported = await importGoogleDocument(req.body?.url, { fetchImpl, limits: googleLimits });
    res.json(documentResponse({ ...imported, rawBlocks: imported.blocks }));
  });

  // POST /api/requirements/extract
  // Body: the file's raw bytes (Content-Type: application/octet-stream).
  // Headers: X-File-Name (URI-encoded) and X-File-Type (the type the browser reported).
  // The file stays in memory for this request only. It is never written to disk.
  router.post(
    '/extract',
    express.raw({ type: () => true, limit: config.documents.maxFileBytes }),
    async (req, res) => {
      let fileName;
      try {
        fileName = cleanFileName(decodeURIComponent(req.get('X-File-Name') ?? ''));
      } catch {
        fileName = cleanFileName(req.get('X-File-Name'));
      }
      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

      const { format, text } = validateUpload({ buffer, fileName, mimeType: req.get('X-File-Type') });
      const rawBlocks = await extractDocument({ format, buffer, text }, { loaders });
      res.json(documentResponse({ fileName, format, formatLabel: FORMATS[format].label, sizeBytes: buffer.length, rawBlocks }));
    }
  );

  // POST /api/requirements/analyze-document
  // Body, for an uploaded document: { fileName, blocks } (only after the tester confirmed the preview).
  // Body, for pasted text: { requirementText, acceptanceCriteria: [], featureName, title, sourceType, context }.
  router.post(
    '/analyze-document',
    express.json({ limit: '1mb' }),
    async (req, res) => {
      const { fileName, blocks, details } = validateDocumentInput(req.body);

      const result = await aiService.askClaude({
        system: DOCUMENT_ANALYZER_SYSTEM_PROMPT,
        userMessage: buildDocumentAnalyzerMessage({ fileName, documentText: documentToPrompt(blocks), details }),
        effort: 'medium',
        // No strict schema here: it is too big for the API. The prompt asks for JSON,
        // and the answer is parsed and checked field by field below.
        maxTokens: config.documents.maxOutputTokens,
      });

      if (result.stopReason === 'max_tokens') {
        throw new AppError(502, 'The AI answer was too long and got cut off. Try a shorter document, or split it into parts.', 'stop_reason=max_tokens');
      }
      const { analysis, flags, warnings } = validateDocumentAnalysis(parseJsonAnswer(result.text), blocks);

      res.json({
        analysis,
        flags,
        warnings,
        // The analyzed text, so the page can show where each finding came from.
        source: { fileName, mode: details.mode, blocks },
        meta: {
          model: result.model,
          usage: result.usage,
          estimatedCostUsd: result.estimatedCostUsd,
        },
      });
    }
  );

  return router;
}

// Errors from the upload parser (a body over the size limit) get a clear message.
export function documentUploadErrors(err, req, res, next) {
  if (err?.type === 'entity.too.large' && req.path.endsWith('/extract')) {
    const limitMb = config.documents.maxFileBytes / (1024 * 1024);
    return next(new AppError(413, `The file is too large. The limit is ${limitMb} MB.`));
  }
  if (err?.type === 'entity.too.large' && req.path.endsWith('/analyze-document')) {
    return next(new AppError(413, 'The document is too large to analyze at once. Split it into smaller files.'));
  }
  return next(err);
}
