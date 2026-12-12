import express, { Router } from 'express';
import { config } from '../config.js';
import { AppError } from '../utils/AppError.js';
import { validateUpload, cleanFileName, FORMATS } from '../documents/fileValidation.js';
import { extractDocument } from '../documents/extractDocument.js';
import { importGoogleDocument } from '../documents/googleImport.js';
import { finalizeBlocks, documentStats, documentToPrompt, validateDocumentInput, blockText } from '../documents/structure.js';
import { DOCUMENT_ANALYZER_SYSTEM_PROMPT, buildDocumentAnalyzerMessage } from '../prompts/documentAnalyzer.js';
import { parseJsonAnswer } from '../validators/parseJsonAnswer.js';
import { validateDocumentAnalysis } from '../validators/validateDocumentAnalysis.js';
import {
  AUTOMATION_ASSESSMENT_SYSTEM_PROMPT,
  AUTOMATION_ASSESSMENT_SCHEMA,
  buildAutomationAssessmentMessage,
} from '../prompts/automationAssessment.js';
import { validateAutomationAssessment } from '../validators/validateAutomationAssessment.js';
import { askForJson } from './testCases.js';
import { CROSS_DOCUMENT_SYSTEM_PROMPT, CROSS_DOCUMENT_SCHEMA, buildCrossDocumentMessage } from '../prompts/crossDocument.js';
import { validateCrossDocument } from '../validators/validateCrossDocument.js';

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

  // POST /api/requirements/assess-automation
  // Body: { fileName, blocks, analysis } — the analyzed document and its analysis.
  // Returns which scenarios suit automation, manual testing or both. Changes nothing saved.
  // Several sources: body { sources, requirements, analysis } — the consolidated analysis with
  // ids such as "D1-FR-1". Only the requirements' quotes are sent, not the whole documents.
  router.post('/assess-automation', express.json({ limit: '1mb' }), async (req, res) => {
    let fileName;
    let documentText;
    let quoteText;
    if (Array.isArray(req.body?.sources)) {
      const { sources, requirements } = readMultiSource(req.body);
      fileName = `${sources.length} source${sources.length === 1 ? '' : 's'}: ${sources.map((s) => s.name).join(', ')}`;
      documentText = sources.map((source) => `<source id="${source.id}" name="${source.name.replace(/"/g, "'")}">\n${requirements.filter((r) => r.sourceId === source.id).map((r) => `[${r.id} | ${r.sourceRef || 'no reference'}]\n${r.sourceQuote || r.description}`).join('\n\n')}\n</source>`).join('\n\n');
      quoteText = requirements.map((r) => `${r.sourceQuote}\n${r.description}`).join('\n');
    } else {
      const doc = validateDocumentInput({ fileName: req.body?.fileName, blocks: req.body?.blocks });
      fileName = doc.fileName;
      documentText = documentToPrompt(doc.blocks);
      quoteText = doc.blocks.map(blockText).join('\n');
    }
    const analysis = readAnalysisForAssessment(req.body?.analysis);

    const result = await askForJson(aiService, {
      system: AUTOMATION_ASSESSMENT_SYSTEM_PROMPT,
      userMessage: buildAutomationAssessmentMessage({ fileName, documentText, analysis }),
      effort: 'medium',
      jsonSchema: AUTOMATION_ASSESSMENT_SCHEMA,
      maxTokens: config.documents.maxOutputTokens,
    });
    if (result.stopReason === 'max_tokens') {
      throw new AppError(502, 'The AI answer was too long and got cut off. Try a shorter document, or split it into parts.', 'stop_reason=max_tokens');
    }

    const knownIds = [...analysis.functional_requirements, ...analysis.acceptance_criteria].map((item) => item.id);
    const { assessment, warnings } = validateAutomationAssessment(result.data, { documentText: quoteText, knownIds });
    res.json({ assessment, warnings, meta: { model: result.model, usage: result.usage, estimatedCostUsd: result.estimatedCostUsd } });
  });

  // POST /api/requirements/cross-analyze
  // Body: { sources: [{ id, name }], requirements: [{ id, sourceId, title, description, sourceQuote, sourceRef }],
  //         options: { crossDocument, duplicates, conflicts, dependencies } }
  // Compares requirements that each source's own analysis found. Only the asked-for lists come back.
  router.post('/cross-analyze', express.json({ limit: '1mb' }), async (req, res) => {
    const { sources, requirements } = readMultiSource(req.body);
    const raw = req.body?.options ?? {};
    const options = Object.fromEntries(['crossDocument', 'duplicates', 'conflicts', 'dependencies'].map((key) => [key, raw[key] === true]));
    if (!options.duplicates && !options.conflicts && !options.dependencies) {
      throw new AppError(400, 'Switch on duplicate, conflict or dependency detection to compare requirements.');
    }
    if (requirements.length < 2) {
      return res.json({ findings: { duplicates: [], conflicts: [], dependencies: [] }, warnings: [], meta: null });
    }
    const result = await askForJson(aiService, {
      system: CROSS_DOCUMENT_SYSTEM_PROMPT,
      userMessage: buildCrossDocumentMessage({ sources, requirements, options }),
      effort: 'medium',
      jsonSchema: CROSS_DOCUMENT_SCHEMA,
      maxTokens: config.documents.maxOutputTokens,
    });
    if (result.stopReason === 'max_tokens') {
      throw new AppError(502, 'The AI answer was too long and got cut off. Compare fewer sources at once.', 'stop_reason=max_tokens');
    }
    const { findings, warnings } = validateCrossDocument(result.data, { requirements, options });
    res.json({ findings, warnings, meta: { model: result.model, usage: result.usage, estimatedCostUsd: result.estimatedCostUsd } });
  });

  return router;
}

// The sources and their requirements, as the page sends them for comparison or assessment.
// Every requirement must name a listed source. Text is capped; nothing else is kept.
const SOURCE_ID = /^D\d{1,3}$/;
function readMultiSource(body) {
  const clip = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const rawSources = body?.sources;
  if (!Array.isArray(rawSources) || rawSources.length === 0 || rawSources.length > 30) {
    throw new AppError(400, 'Send between 1 and 30 sources.');
  }
  const sources = rawSources.map((s) => {
    if (!s || !SOURCE_ID.test(s.id)) throw new AppError(400, 'Each source needs an id such as "D1".');
    return { id: s.id, name: clip(s.name, 200) || s.id };
  });
  if (new Set(sources.map((s) => s.id)).size !== sources.length) throw new AppError(400, 'Source ids must be unique.');
  const names = new Map(sources.map((s) => [s.id, s.name]));
  const rawReqs = body?.requirements;
  if (!Array.isArray(rawReqs) || rawReqs.length > 400) throw new AppError(400, 'Send a list of at most 400 requirements.');
  const seen = new Set();
  const requirements = rawReqs.map((r) => {
    const id = clip(r?.id, 40);
    if (!id || seen.has(id)) throw new AppError(400, 'Each requirement needs its own id.');
    if (!names.has(r?.sourceId)) throw new AppError(400, `Requirement ${id} names a source that is not in the list.`);
    seen.add(id);
    return { id, sourceId: r.sourceId, sourceName: names.get(r.sourceId), title: clip(r.title, 300), description: clip(r.description), sourceQuote: clip(r.sourceQuote), sourceRef: clip(r.sourceRef, 120) };
  });
  return { sources, requirements };
}

// Only the parts of the analysis the assessment needs, each checked and capped.
function readAnalysisForAssessment(analysis) {
  const list = (key, max = 300) => {
    const value = analysis?.[key];
    if (!Array.isArray(value)) throw new AppError(400, 'Analyze the document first, then run the assessment.', `${key} missing`);
    return value.slice(0, max).filter((item) => item && typeof item === 'object' && typeof item.id === 'string' && item.id.trim());
  };
  const clip = (v) => String(v ?? '').slice(0, 2000);
  const ids = (v) => (Array.isArray(v) ? v.slice(0, 50).map((x) => clip(x).slice(0, 40)) : []);
  const functional_requirements = list('functional_requirements').map((r) => ({ id: clip(r.id).slice(0, 40), title: clip(r.title), description: clip(r.description) }));
  if (functional_requirements.length === 0) {
    throw new AppError(422, 'The analysis found no functional requirements, so there are no scenarios to assess.');
  }
  return {
    functional_requirements,
    acceptance_criteria: list('acceptance_criteria').map((c) => ({ id: clip(c.id).slice(0, 40), requirement_id: clip(c.requirement_id).slice(0, 40), origin: c.origin === 'ai_suggested' ? 'ai_suggested' : 'document', text: clip(c.text), given: clip(c.given), when: clip(c.when), then: clip(c.then) })),
    ambiguities: list('ambiguities').map((a) => ({ id: clip(a.id).slice(0, 40), type: clip(a.type).slice(0, 40), description: clip(a.description), related_ids: ids(a.related_ids) })),
    missing_information: list('missing_information').map((m) => ({ id: clip(m.id).slice(0, 40), category: clip(m.category).slice(0, 40), description: clip(m.description), related_ids: ids(m.related_ids) })),
  };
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
