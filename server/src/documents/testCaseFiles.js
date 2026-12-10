// Test case files for the Test Case Reviewer: CSV, XLSX and JSON, on top of the
// formats the requirement upload already reads. Each one becomes the same sheet
// blocks a Google Sheet does, so the browser can show one tab picker and column mapping.

import { AppError } from '../utils/AppError.js';
import { config } from '../config.js';
import { validateUpload, decodeText, startsWith, ZIP_MAGIC } from './fileValidation.js';
import { readWorkbook, sheetsToBlocks, XLSX_LIMITS } from './xlsx.js';

export const TEST_CASE_FORMATS = {
  csv: { label: 'CSV', extensions: ['.csv'] },
  xlsx: { label: 'Excel', extensions: ['.xlsx'] },
  json: { label: 'JSON', extensions: ['.json'] },
};

const SUPPORTED = 'Upload a CSV, XLSX, JSON, PDF, DOCX, TXT or Markdown file.';

function extensionOf(name) {
  const match = /\.[^.]+$/.exec(String(name).toLowerCase());
  return match ? match[0] : '';
}

/**
 * Reads an uploaded test case file. Returns { format, formatLabel, rawBlocks } for
 * CSV, XLSX and JSON, or null for the other formats (the caller reads those the usual way).
 */
export function readTestCaseFile({ buffer, fileName }) {
  const extension = extensionOf(fileName);
  const format = Object.keys(TEST_CASE_FORMATS).find((key) => TEST_CASE_FORMATS[key].extensions.includes(extension));
  if (!format) return null;

  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new AppError(400, 'The file is empty. Choose a file that has content.');
  if (buffer.length > config.documents.maxFileBytes) {
    throw new AppError(413, `The file is too large. The limit is ${config.documents.maxFileBytes / (1024 * 1024)} MB.`);
  }

  let sheets;
  if (format === 'xlsx') {
    if (!startsWith(buffer, ZIP_MAGIC)) {
      throw new AppError(422, 'This file is named .xlsx but is not a valid Excel workbook. It may be damaged, or it may be an older .xls file.', 'missing ZIP header');
    }
    try {
      sheets = readWorkbook(buffer);
    } catch (err) {
      if (err instanceof AppError && err.statusCode === 422) {
        throw new AppError(422, 'This Excel file could not be read as cells. Save it again as .xlsx, or export it as CSV.', err.details);
      }
      throw err;
    }
  } else {
    const text = decodeText(buffer);
    if (text === null || startsWith(buffer, ZIP_MAGIC)) {
      throw new AppError(422, `This file is named ${extension} but is not UTF-8 text. Save it as UTF-8 and try again.`);
    }
    if (text.trim() === '') throw new AppError(422, 'The file has no text in it. Choose a file that has content.');
    sheets = format === 'csv' ? [csvToSheet(text, fileName)] : jsonToSheets(text);
  }

  const rawBlocks = sheetsToBlocks(sheets.filter((sheet) => sheet.rows.length > 0));
  if (rawBlocks.length === 0) throw new AppError(422, 'No rows were found in this file.');
  return { format, formatLabel: TEST_CASE_FORMATS[format].label, rawBlocks };
}

/** Same as the requirement upload for PDF, DOCX, TXT and Markdown, with a message listing all formats. */
export function validateOtherUpload(input) {
  try {
    return validateUpload(input);
  } catch (err) {
    if (err instanceof AppError && err.statusCode === 415) throw new AppError(415, `This file type is not supported. ${SUPPORTED}`, err.details);
    throw err;
  }
}

// ---------- CSV ----------

/** RFC 4180 CSV: quoted fields may hold commas, quotes ("") and line breaks. */
export function parseCsv(text) {
  const delimiter = guessDelimiter(text);
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (quoted) throw new AppError(422, 'The CSV file has a quote that is never closed. Check the file and try again.');
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// Comma, semicolon (common in Europe) or tab, whichever the first line uses most.
function guessDelimiter(text) {
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const counts = [',', ';', '\t'].map((d) => [d, firstLine.split(d).length]);
  return counts.sort((a, b) => b[1] - a[1])[0][0];
}

function csvToSheet(text, fileName) {
  const rows = parseCsv(text);
  const name = String(fileName).replace(/\.csv$/i, '').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 31) || 'Sheet1';
  return toSheet(name, rows);
}

// ---------- JSON ----------

/**
 * Accepts a list of test case objects, or an object holding one: the Test Case
 * Generator's own JSON export ({ testCases: [...] } or { result: { testCases } }) works.
 */
function jsonToSheets(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new AppError(422, 'This JSON file could not be read. Check that it is valid JSON.', err.message);
  }
  const list = findCaseList(data);
  if (!list) {
    throw new AppError(422, 'No list of test cases was found in this JSON file. Use a list of objects, or an object with a "testCases" list.');
  }
  const header = [];
  for (const item of list) for (const key of Object.keys(item)) if (!header.includes(key)) header.push(key);
  const rows = [header, ...list.map((item) => header.map((key) => cellText(item[key])))];
  return [toSheet('Test cases', rows)];
}

function findCaseList(data, depth = 0) {
  const isList = (v) => Array.isArray(v) && v.length > 0 && v.every((item) => item && typeof item === 'object' && !Array.isArray(item));
  if (isList(data)) return data;
  if (!data || typeof data !== 'object' || depth > 2) return null;
  for (const key of ['testCases', 'test_cases', 'cases', 'items', 'result', 'data']) {
    const found = data[key] !== undefined && findCaseList(data[key], depth + 1);
    if (found) return found;
  }
  return null;
}

function cellText(value) {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) {
    const simple = value.every((v) => typeof v !== 'object' || v === null);
    // Steps read best numbered, one per line.
    return simple ? value.map((v, i) => (value.length > 1 ? `${i + 1}. ${v}` : String(v))).join('\n') : JSON.stringify(value);
  }
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

// ---------- shared ----------

/** Rows of strings to the sheet shape sheetsToBlocks takes, with the same cell cap as XLSX. */
function toSheet(name, rows) {
  // Blank rows are skipped, but every row keeps its real line number in the file.
  const kept = rows.map((row, i) => ({ row, number: i + 1 })).filter(({ row }) => row.some((cell) => String(cell).trim() !== ''));
  const cells = kept.reduce((sum, { row }) => sum + row.length, 0);
  if (cells > XLSX_LIMITS.maxCells) {
    throw new AppError(413, `This file has too many cells (${cells.toLocaleString()}). The limit is ${XLSX_LIMITS.maxCells.toLocaleString()}.`);
  }
  return {
    name,
    rows: kept.map(({ row, number }) => ({
      number,
      cells: row.map((text, column) => ({ column, text: String(text).trim() })).filter((cell) => cell.text !== ''),
    })),
  };
}

