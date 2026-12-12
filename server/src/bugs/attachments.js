import { AppError } from '../utils/AppError.js';
import { cleanFileName, startsWith } from '../documents/fileValidation.js';

export const MAX_ATTACHMENTS = 3;
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // Claude's limit for one image

const TYPES = {
  png: { mediaType: 'image/png', extensions: ['.png'], magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  jpeg: { mediaType: 'image/jpeg', extensions: ['.jpg', '.jpeg'], magic: [0xff, 0xd8, 0xff] },
  pdf: { mediaType: 'application/pdf', extensions: ['.pdf'], magic: [0x25, 0x50, 0x44, 0x46, 0x2d] },
};
const SUPPORTED = 'Attach a PNG, JPG, JPEG or PDF file.';

function bad(name, message, status = 422) {
  return new AppError(status, `${name}: ${message}`);
}

// A file is "whole" when its format's end marker is there: a cut-off upload is refused.
function looksComplete(kind, buffer) {
  if (kind === 'png') return buffer.includes(Buffer.from('IHDR')) && buffer.includes(Buffer.from('IEND'));
  if (kind === 'jpeg') return buffer.length > 4 && buffer.subarray(-64).includes(Buffer.from([0xff, 0xd9]));
  return buffer.subarray(-2048).includes(Buffer.from('%%EOF'));
}

/**
 * Checks screenshots and PDFs sent with a bug: type, size and the file's own bytes.
 * Returns [{ name, kind, mediaType, sizeBytes, data }] where data is base64 for Claude.
 * Nothing is written to disk.
 */
export function readAttachments(raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new AppError(400, '"attachments" must be a list.');
  if (raw.length > MAX_ATTACHMENTS) throw new AppError(400, `Attach at most ${MAX_ATTACHMENTS} files.`);
  return raw.map((item) => {
    const name = cleanFileName(item?.name);
    if (typeof item?.data !== 'string' || !/^[A-Za-z0-9+/=\s]+$/.test(item.data)) throw bad(name, 'the file data is missing or damaged.', 400);
    const buffer = Buffer.from(item.data, 'base64');
    if (buffer.length === 0) throw bad(name, 'the file is empty.');
    if (buffer.length > MAX_ATTACHMENT_BYTES) throw bad(name, `the file is too large. The limit is ${MAX_ATTACHMENT_BYTES / (1024 * 1024)} MB.`, 413);
    const extension = (/\.[^.]+$/.exec(name.toLowerCase()) ?? [''])[0];
    const kind = Object.keys(TYPES).find((k) => TYPES[k].extensions.includes(extension));
    if (!kind) throw bad(name, `this file type is not supported. ${SUPPORTED}`, 415);
    const declared = String(item.type ?? '').toLowerCase();
    if (declared && declared !== 'application/octet-stream' && declared !== TYPES[kind].mediaType && !(kind === 'jpeg' && declared === 'image/jpg')) {
      throw bad(name, `its type does not match its ${extension} extension. ${SUPPORTED}`, 415);
    }
    if (!startsWith(buffer, TYPES[kind].magic)) throw bad(name, `it is named ${extension} but its contents are not a valid ${kind.toUpperCase()} file.`);
    if (!looksComplete(kind, buffer)) throw bad(name, 'the file looks damaged or cut off. Save it again and re-attach it.');
    return { name, kind, mediaType: TYPES[kind].mediaType, sizeBytes: buffer.length, data: buffer.toString('base64') };
  });
}
