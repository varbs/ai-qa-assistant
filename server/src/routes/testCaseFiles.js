import express, { Router } from 'express';
import { config } from '../config.js';
import { cleanFileName, FORMATS } from '../documents/fileValidation.js';
import { extractDocument } from '../documents/extractDocument.js';
import { readTestCaseFile, validateOtherUpload } from '../documents/testCaseFiles.js';
import { finalizeBlocks, documentStats } from '../documents/structure.js';

// POST /api/test-cases/extract: reads a file of test cases for the Test Case Reviewer.
// Same body and headers as /api/requirements/extract, plus CSV, XLSX and JSON.
// The file stays in memory for this request only. Nothing is sent to the AI here.
export function createTestCaseFilesRouter({ loaders } = {}) {
  const router = Router();

  router.post('/extract', express.raw({ type: () => true, limit: config.documents.maxFileBytes }), async (req, res) => {
    let fileName;
    try {
      fileName = cleanFileName(decodeURIComponent(req.get('X-File-Name') ?? ''));
    } catch {
      fileName = cleanFileName(req.get('X-File-Name'));
    }
    const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

    let read = readTestCaseFile({ buffer, fileName });
    if (!read) {
      const { format, text } = validateOtherUpload({ buffer, fileName, mimeType: req.get('X-File-Type') });
      read = { format, formatLabel: FORMATS[format].label, rawBlocks: await extractDocument({ format, buffer, text }, { loaders }) };
    }
    const blocks = finalizeBlocks(read.rawBlocks);
    const stats = documentStats(blocks);
    res.json({
      document: {
        fileName, format: read.format, formatLabel: read.formatLabel, sizeBytes: buffer.length, stats,
        tooLong: stats.characters > config.documents.maxChars, maxChars: config.documents.maxChars, blocks,
      },
    });
  });

  return router;
}
