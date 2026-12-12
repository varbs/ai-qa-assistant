import { config } from '../config.js';
import { AppError } from '../utils/AppError.js';

// What we accept. The extension is only a first hint: the file's own bytes decide.
export const FORMATS = {
  pdf: { label: 'PDF', extensions: ['.pdf'], mimeTypes: ['application/pdf'] },
  docx: {
    label: 'DOCX',
    extensions: ['.docx'],
    mimeTypes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  },
  txt: { label: 'TXT', extensions: ['.txt'], mimeTypes: ['text/plain'] },
  md: { label: 'Markdown', extensions: ['.md', '.markdown'], mimeTypes: ['text/markdown', 'text/x-markdown', 'text/plain'] },
  xlsx: {
    label: 'Excel',
    extensions: ['.xlsx'],
    mimeTypes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  },
};

// Browsers often send no type, or a generic one, for .md and sometimes .docx files.
const GENERIC_MIME_TYPES = ['', 'application/octet-stream'];

const SUPPORTED_TEXT = 'Upload a PDF, DOCX, TXT, Markdown or Excel (.xlsx) file.';

function extensionOf(fileName) {
  const match = /\.[^./\\]+$/.exec(fileName.toLowerCase());
  return match ? match[0] : '';
}

// A safe file name for messages and the UI: no folders, no control characters, not too long.
export function cleanFileName(rawName) {
  const name = String(rawName ?? '').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return name.slice(0, 200) || 'document';
}

export function startsWith(buffer, bytes) {
  return buffer.length >= bytes.length && bytes.every((byte, i) => buffer[i] === byte);
}

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"
export const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04]; // "PK\x03\x04": DOCX files are ZIP archives

// Text files must be valid UTF-8 and must not contain NUL bytes (a sign of a binary file).
export function decodeText(buffer) {
  if (buffer.includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^﻿/, '');
  } catch {
    return null;
  }
}

/**
 * Checks an uploaded file and works out its real format.
 * Throws an AppError with a message the tester can act on.
 * Returns { format, text } where text is set for TXT and Markdown files.
 */
export function validateUpload({ buffer, fileName, mimeType }) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError(400, 'The file is empty. Choose a file that has content.');
  }
  if (buffer.length > config.documents.maxFileBytes) {
    const limitMb = config.documents.maxFileBytes / (1024 * 1024);
    throw new AppError(413, `The file is too large. The limit is ${limitMb} MB.`);
  }

  const extension = extensionOf(fileName);
  const format = Object.keys(FORMATS).find((key) => FORMATS[key].extensions.includes(extension));
  if (!format) {
    throw new AppError(415, `This file type is not supported. ${SUPPORTED_TEXT}`, `extension=${extension}`);
  }

  const declared = String(mimeType ?? '').split(';')[0].trim().toLowerCase();
  if (!GENERIC_MIME_TYPES.includes(declared) && !FORMATS[format].mimeTypes.includes(declared)) {
    throw new AppError(415, `The file's type does not match its ${FORMATS[format].label} extension. ${SUPPORTED_TEXT}`, `mime=${declared}`);
  }

  // Never trust the name alone: check the bytes the file really starts with.
  if (format === 'pdf' && !startsWith(buffer, PDF_MAGIC)) {
    throw new AppError(422, 'This file is named .pdf but is not a valid PDF. It may be damaged.', 'missing %PDF- header');
  }
  if (format === 'docx' && !startsWith(buffer, ZIP_MAGIC)) {
    throw new AppError(422, 'This file is named .docx but is not a valid Word document. It may be damaged, or it may be an older .doc file.', 'missing ZIP header');
  }

  if (format === 'xlsx' && !startsWith(buffer, ZIP_MAGIC)) {
    throw new AppError(422, 'This file is named .xlsx but is not a valid Excel workbook. It may be damaged, or it may be an older .xls file.', 'missing ZIP header');
  }

  if (format === 'txt' || format === 'md') {
    if (startsWith(buffer, PDF_MAGIC) || startsWith(buffer, ZIP_MAGIC)) {
      throw new AppError(422, `This file is named ${extension} but contains binary data. ${SUPPORTED_TEXT}`);
    }
    const text = decodeText(buffer);
    if (text === null) {
      throw new AppError(422, `This file could not be read as text. Save it as UTF-8 text and try again.`, 'invalid UTF-8 or NUL bytes');
    }
    if (text.trim() === '') {
      throw new AppError(422, 'The file has no text in it. Choose a file that has content.');
    }
    return { format, text };
  }

  return { format, text: null };
}
