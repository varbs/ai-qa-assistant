import { config } from '../config.js';
import { AppError } from '../utils/AppError.js';

// Every extractor turns its file into the same list of blocks, in document order:
//   { type: 'heading', level, text }
//   { type: 'paragraph', text }
//   { type: 'list', ordered, items: [text] }
//   { type: 'table', rows: [[cell]] }
// Each block may also carry page (PDF only). finalizeBlocks adds id, section and ref.

const BLOCK_TYPES = ['heading', 'paragraph', 'list', 'table'];

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const LIST_ITEM = /^\s*([-*+•]|\d{1,3}[.)])\s+(.*)$/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_DIVIDER = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const FENCE = /^\s*(```|~~~)/;

function splitTableRow(line) {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
}

/** Reads plain text or Markdown into blocks. Markdown syntax is optional. */
export function parseTextDocument(text) {
  const blocks = [];
  let paragraph = [];
  let list = null;
  let table = null;
  let fence = null;

  const flush = () => {
    if (paragraph.length) blocks.push({ type: 'paragraph', text: paragraph.join(' ') });
    if (list) blocks.push(list);
    if (table) blocks.push(table);
    paragraph = [];
    list = null;
    table = null;
  };

  for (const rawLine of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = rawLine.replace(/\t/g, '    ');

    if (fence) {
      if (FENCE.test(line)) {
        blocks.push({ type: 'paragraph', text: fence.join('\n') });
        fence = null;
      } else {
        fence.push(line);
      }
      continue;
    }
    if (FENCE.test(line)) {
      flush();
      fence = [];
      continue;
    }

    if (line.trim() === '') {
      flush();
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      blocks.push({ type: 'heading', level: heading[1].length, text: heading[2].trim() });
      continue;
    }

    if (TABLE_ROW.test(line)) {
      if (!table) {
        flush();
        table = { type: 'table', rows: [] };
      }
      if (!TABLE_DIVIDER.test(line)) table.rows.push(splitTableRow(line));
      continue;
    }

    const item = LIST_ITEM.exec(line);
    if (item) {
      const ordered = /\d/.test(item[1]);
      if (!list || list.ordered !== ordered) {
        flush();
        list = { type: 'list', ordered, items: [] };
      }
      list.items.push(item[2].trim());
      continue;
    }

    // An indented line right after a list item continues that item.
    if (list && /^\s{2,}/.test(line)) {
      list.items[list.items.length - 1] += ` ${line.trim()}`;
      continue;
    }

    if (list || table) flush();
    paragraph.push(line.trim());
  }
  if (fence) blocks.push({ type: 'paragraph', text: fence.join('\n') });
  flush();

  return blocks.filter((block) => blockText(block).trim() !== '');
}

/** The plain text of one block, used for the AI prompt and for checking quotes. */
export function blockText(block) {
  if (block.type === 'list') {
    return block.items.map((item, i) => `${block.ordered ? `${i + 1}.` : '-'} ${item}`).join('\n');
  }
  if (block.type === 'table') return block.rows.map((row) => `| ${row.join(' | ')} |`).join('\n');
  return block.text ?? '';
}

/**
 * Gives every block an id (B1, B2...), the heading it sits under, and a short
 * human-readable reference such as "p.2 · 3. Functional requirements".
 */
export function finalizeBlocks(rawBlocks) {
  let section = '';
  return rawBlocks.map((block, index) => {
    if (block.type === 'heading') section = block.text;
    const page = Number.isInteger(block.page) ? block.page : null;
    const where = [page ? `p.${page}` : '', section].filter(Boolean).join(' · ');
    // Spreadsheet rows point at their cells, such as "Requirements!A3:B3".
    return { ...block, id: `B${index + 1}`, page, section, ref: block.cellRef || where || `Block ${index + 1}` };
  });
}

export function documentStats(blocks) {
  const pages = blocks.map((b) => b.page).filter(Boolean);
  return {
    blocks: blocks.length,
    sections: blocks.filter((b) => b.type === 'heading').length,
    lists: blocks.filter((b) => b.type === 'list').length,
    tables: blocks.filter((b) => b.type === 'table').length,
    pages: pages.length ? Math.max(...pages) : null,
    sheets: new Set(blocks.map((b) => b.sheet).filter(Boolean)).size,
    characters: blocks.reduce((sum, b) => sum + blockText(b).length, 0),
  };
}

/** The document as Claude sees it: each block tagged with its id and reference. */
export function documentToPrompt(blocks) {
  return blocks
    .map((block) => {
      const label = block.type === 'heading' ? `heading level ${block.level}` : block.type;
      return `[${block.id} | ${block.ref} | ${label}]\n${blockText(block)}`;
    })
    .join('\n\n');
}

function isText(value, max = config.documents.maxChars) {
  return typeof value === 'string' && value.length <= max;
}

export const SOURCE_TYPES = ['User Story', 'Functional Specification', 'Other'];

function optionalText(value, fieldName, max) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string') throw new AppError(400, `"${fieldName}" must be text.`);
  const text = value.trim();
  if (text.length > max) throw new AppError(400, `"${fieldName}" is too long (${text.length} characters). The limit is ${max}.`);
  return text;
}

/**
 * Turns the Paste Requirements form into blocks, so pasted text goes through the
 * same analysis and checks as an uploaded document.
 * The requirement text keeps its own headings and lists; the criteria become one list.
 */
export function pastedInputToBlocks({ title, requirementText, acceptanceCriteria }) {
  const blocks = [];
  if (title) blocks.push({ type: 'heading', level: 1, text: title });
  blocks.push({ type: 'heading', level: 2, text: 'Requirement' }, ...parseTextDocument(requirementText));
  if (acceptanceCriteria.length) {
    blocks.push({ type: 'heading', level: 2, text: 'Acceptance criteria' }, { type: 'list', ordered: false, items: acceptanceCriteria });
  }
  return blocks;
}

// The optional details from the Paste Requirements form, checked.
function validateInputDetails(body) {
  const details = {
    featureName: optionalText(body?.featureName, 'featureName', 200),
    title: optionalText(body?.title, 'title', 200),
    sourceType: optionalText(body?.sourceType, 'sourceType', 50),
    context: optionalText(body?.context, 'context', 2000),
  };
  if (details.sourceType && !SOURCE_TYPES.includes(details.sourceType)) {
    throw new AppError(400, `"sourceType" must be one of: ${SOURCE_TYPES.join(', ')}.`);
  }
  return details;
}

/**
 * Checks what the browser sends for analysis: either the blocks of an uploaded
 * document (after the tester confirmed the preview), or the Paste Requirements form
 * ({ requirementText, acceptanceCriteria, title, ... }).
 * We never stored the upload, so we check this as carefully as any other input.
 */
const CELL_REF = /^(?:[A-Za-z0-9_]{1,100}|'(?:[^']|''){1,100}')![A-Z]{1,3}\d{1,7}(?::[A-Z]{1,3}\d{1,7})?$/;

export function validateDocumentInput(body) {
  const details = validateInputDetails(body);

  if (body?.requirementText !== undefined) {
    if (typeof body.requirementText !== 'string' || body.requirementText.trim() === '') {
      throw new AppError(400, '"requirementText" cannot be empty.');
    }
    const criteria = body.acceptanceCriteria ?? [];
    if (!Array.isArray(criteria) || !criteria.every((c) => typeof c === 'string') || criteria.length > 200) {
      throw new AppError(400, '"acceptanceCriteria" must be a list of text lines.');
    }
    const pasted = pastedInputToBlocks({
      title: details.title,
      requirementText: body.requirementText,
      acceptanceCriteria: criteria.map((c) => c.trim()).filter(Boolean),
    });
    const result = validateDocumentInput({ blocks: pasted, fileName: details.title || 'Pasted requirement' });
    return { ...result, details: { ...details, mode: 'pasted' } };
  }

  const fileName = typeof body?.fileName === 'string' && body.fileName.trim() ? body.fileName.trim().slice(0, 200) : 'document';
  const blocks = body?.blocks;
  if (!Array.isArray(blocks) || blocks.length === 0) {
    throw new AppError(400, 'The document has no content to analyze. Upload it again.');
  }
  if (blocks.length > 5000) {
    throw new AppError(400, 'The document has too many parts to analyze at once. Split it into smaller files.');
  }

  const clean = [];
  for (const block of blocks) {
    if (!block || typeof block !== 'object' || !BLOCK_TYPES.includes(block.type)) {
      throw new AppError(400, 'The document content is not in the expected format. Upload it again.');
    }
    const page = Number.isInteger(block.page) && block.page > 0 ? block.page : undefined;
    // Where a spreadsheet row came from. Checked, because it is shown and sent to Claude.
    const sheetPart = typeof block.sheet === 'string' && block.sheet.length <= 100 && typeof block.cellRef === 'string' && CELL_REF.test(block.cellRef)
      ? { sheet: block.sheet, cellRef: block.cellRef, ...(Array.isArray(block.rowNumbers) && block.rowNumbers.every(Number.isInteger) && { rowNumbers: block.rowNumbers.slice(0, 2) }) }
      : {};
    if (block.type === 'heading' || block.type === 'paragraph') {
      if (!isText(block.text)) throw new AppError(400, 'The document content is not in the expected format. Upload it again.');
      const level = block.type === 'heading' ? Math.min(Math.max(Number(block.level) || 1, 1), 6) : undefined;
      clean.push({ type: block.type, text: block.text, ...(level && { level }), ...(page && { page }), ...sheetPart });
    } else if (block.type === 'list') {
      if (!Array.isArray(block.items) || !block.items.every((item) => isText(item))) {
        throw new AppError(400, 'The document content is not in the expected format. Upload it again.');
      }
      clean.push({ type: 'list', ordered: Boolean(block.ordered), items: block.items, ...(page && { page }) });
    } else {
      const rowsOk = Array.isArray(block.rows) && block.rows.every((row) => Array.isArray(row) && row.every((cell) => isText(cell)));
      if (!rowsOk) throw new AppError(400, 'The document content is not in the expected format. Upload it again.');
      clean.push({ type: 'table', rows: block.rows, ...(page && { page }), ...sheetPart });
    }
  }

  const finalized = finalizeBlocks(clean.filter((block) => blockText(block).trim() !== ''));
  if (finalized.length === 0) {
    throw new AppError(400, 'The document has no content to analyze. Upload it again.');
  }
  const characters = documentStats(finalized).characters;
  if (characters > config.documents.maxChars) {
    throw new AppError(413, `The text is too long to analyze at once (${characters} characters). The limit is ${config.documents.maxChars}. Split it into smaller parts.`);
  }
  return { fileName, blocks: finalized, details: { ...details, mode: 'document' } };
}
