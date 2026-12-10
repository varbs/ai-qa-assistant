// Imports a Google Doc or Google Sheet that anyone with the link can view.
//
// Safety rules:
// - Only docs.google.com document and spreadsheet links are accepted. We take the
//   document id from the link and build the export address ourselves, so the
//   pasted address is never fetched as it is.
// - Redirects are followed by hand. Every hop must be https on docs.google.com or
//   *.googleusercontent.com. A hop to accounts.google.com means the document is
//   restricted; any other host stops the import.
// - A sign-in page is never treated as document content.
// - Time, download size and unpacked size are capped.

import { AppError } from '../utils/AppError.js';
import { htmlToBlocks, decodeEntities } from './htmlToBlocks.js';
import { readWorkbook, sheetsToBlocks } from './xlsx.js';
import { cleanFileName } from './fileValidation.js';

export const GOOGLE_LIMITS = { timeoutMs: 15000, maxBytes: 10 * 1024 * 1024, maxRedirects: 5 };

const KINDS = {
  document: { format: 'gdoc', label: 'Google Docs', exportFormat: 'html', fallbackName: 'Google Doc' },
  spreadsheets: { format: 'gsheet', label: 'Google Sheets', exportFormat: 'xlsx', fallbackName: 'Google Sheet' },
};

const RESTRICTED_MESSAGE = 'You don\'t have access to this document. Ask the owner to set sharing to "Anyone with the link can view", or download it and use Upload Document.';

/**
 * Checks a pasted link. Returns { kind, id, url } with a clean canonical url,
 * or throws a 400 with a message the tester can act on.
 */
export function parseGoogleUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) throw new AppError(400, 'Paste a link to a Google Doc or Google Sheet.');
  if (raw.length > 2000) throw new AppError(400, 'That link is too long. Paste a full https://docs.google.com link.');

  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new AppError(400, 'That isn\'t a valid link. Paste a full https://docs.google.com link.');
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) {
    throw new AppError(400, 'That isn\'t a supported link. Paste a full https://docs.google.com link.');
  }
  const host = url.hostname.toLowerCase();
  if (host === 'drive.google.com' || (host === 'docs.google.com' && /^\/(presentation|forms|drawings|file)\//.test(url.pathname))) {
    throw new AppError(400, 'Only Google Docs and Google Sheets are supported, not Slides, Forms, Drive files or folders.');
  }
  const match = host === 'docs.google.com' && /^\/(document|spreadsheets)(?:\/u\/\d+)?\/d\/([A-Za-z0-9_-]{10,100})(?:\/|$)/.exec(url.pathname);
  if (!match) {
    throw new AppError(400, 'That isn\'t a supported link. Paste a link that starts with https://docs.google.com/document/d/ or https://docs.google.com/spreadsheets/d/.');
  }
  const [, kind, id] = match;
  return { kind, id, url: `https://docs.google.com/${kind}/d/${id}` };
}

/** True for the hosts an export may come from. */
export function isAllowedGoogleHost(hostname) {
  const host = hostname.toLowerCase();
  return host === 'docs.google.com' || host.endsWith('.googleusercontent.com');
}

const isSignInHost = (hostname) => hostname.toLowerCase() === 'accounts.google.com';

// Signs that a 200 answer is a Google sign-in or "request access" page, not the document.
const SIGN_IN_PAGE = /accounts\.google\.com\/(ServiceLogin|v3\/signin|signin)|<input[^>]+type=["']?password|id=["']?identifierId|You need access|Request access/i;

async function readCapped(response, maxBytes) {
  const declared = Number(response.headers.get('content-length'));
  if (declared > maxBytes) throw tooLarge();
  if (!response.body) return Buffer.alloc(0);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxBytes) throw tooLarge();
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

const tooLarge = () => new AppError(413, `The document is too large. The limit is ${GOOGLE_LIMITS.maxBytes / (1024 * 1024)} MB. Split it, or fetch a smaller document.`);

function cancel(response) {
  try { response.body?.cancel?.(); } catch { /* nothing to free */ }
}

/**
 * Fetches an export address, following redirects only to allowed Google hosts.
 * Returns { buffer, contentType, contentDisposition }.
 */
export async function fetchGoogleExport(exportUrl, { fetchImpl = globalThis.fetch, limits = GOOGLE_LIMITS } = {}) {
  const signal = AbortSignal.timeout(limits.timeoutMs);
  let url = new URL(exportUrl);

  try {
    for (let hop = 0; ; hop++) {
      if (url.protocol !== 'https:' || !isAllowedGoogleHost(url.hostname)) {
        throw new AppError(502, 'Google sent the request somewhere we don\'t allow, so the import stopped.', `blocked host ${url.hostname}`);
      }
      const response = await fetchImpl(url.href, {
        redirect: 'manual',
        signal,
        headers: { Accept: '*/*', 'User-Agent': 'QA-Copilot document import' },
      });

      if (response.status >= 300 && response.status < 400) {
        cancel(response);
        const location = response.headers.get('location');
        if (!location) throw new AppError(502, 'Google returned a redirect without an address. Please try again.');
        const next = new URL(location, url);
        if (isSignInHost(next.hostname)) throw new AppError(403, RESTRICTED_MESSAGE, `redirect to ${next.hostname}${next.pathname}`);
        if (next.protocol !== 'https:' || !isAllowedGoogleHost(next.hostname)) {
          throw new AppError(502, 'Google sent the request somewhere we don\'t allow, so the import stopped.', `blocked redirect to ${next.protocol}//${next.hostname}`);
        }
        if (hop + 1 > limits.maxRedirects) throw new AppError(502, 'Google redirected too many times. Please try again later.', 'too many redirects');
        url = next;
        continue;
      }

      if (response.status === 401 || response.status === 403) { cancel(response); throw new AppError(403, RESTRICTED_MESSAGE, `status ${response.status}`); }
      if (response.status === 404 || response.status === 410) {
        cancel(response);
        throw new AppError(404, 'This document is unavailable. It may have been deleted, or the link is incomplete.', `status ${response.status}`);
      }
      if (response.status === 429) { cancel(response); throw new AppError(429, 'Google is limiting requests right now. Wait a minute and try again.'); }
      if (!response.ok) { cancel(response); throw new AppError(502, 'Google could not export this document. Please try again.', `status ${response.status}`); }

      const buffer = await readCapped(response, limits.maxBytes);
      return {
        buffer,
        contentType: (response.headers.get('content-type') ?? '').toLowerCase(),
        contentDisposition: response.headers.get('content-disposition') ?? '',
      };
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new AppError(504, 'Google took too long to respond. Please try again.', err.message);
    }
    throw new AppError(502, 'Could not reach Google. Check your internet connection and try again.', err?.message);
  }
}

// The document's name from the download header, or from the page title.
function exportName(contentDisposition, html, fallback, extension) {
  const star = /filename\*=UTF-8''([^;]+)/i.exec(contentDisposition)?.[1];
  const plain = /filename="([^"]+)"/i.exec(contentDisposition)?.[1];
  let name = '';
  try { name = star ? decodeURIComponent(star) : plain ?? ''; } catch { name = plain ?? ''; }
  if (!name && html) name = decodeEntities(/<title>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').trim();
  name = name.replace(new RegExp(`\\.${extension}$`, 'i'), '').trim();
  return cleanFileName(name || fallback);
}

// Google writes each list item of a Doc as its own list, so neighbours are joined.
function mergeLists(blocks) {
  const out = [];
  for (const block of blocks) {
    const previous = out.at(-1);
    if (block.type === 'list' && previous?.type === 'list' && previous.ordered === block.ordered) {
      previous.items.push(...block.items);
    } else {
      out.push(block.type === 'list' ? { ...block, items: [...block.items] } : block);
    }
  }
  return out;
}

/**
 * Fetches and reads a public Google Doc or Sheet.
 * Returns { fileName, format, formatLabel, sizeBytes, blocks, source }, where blocks are raw (not finalized).
 */
export async function importGoogleDocument(rawUrl, { fetchImpl, limits } = {}) {
  const link = parseGoogleUrl(rawUrl);
  const kind = KINDS[link.kind];
  const exportUrl = `${link.url}/export?format=${kind.exportFormat}`;
  const { buffer, contentType, contentDisposition } = await fetchGoogleExport(exportUrl, { fetchImpl, limits });

  const looksLikeHtml = contentType.includes('text/html') || /^\s*(<!doctype html|<html)/i.test(buffer.subarray(0, 200).toString('utf8'));
  let blocks;
  let fileName;
  let sheets;

  if (link.kind === 'spreadsheets') {
    // A workbook is a ZIP. An HTML page here is a sign-in or error page, never the sheet.
    if (looksLikeHtml) {
      if (SIGN_IN_PAGE.test(buffer.toString('utf8'))) throw new AppError(403, RESTRICTED_MESSAGE, 'sign-in page instead of xlsx');
      throw new AppError(422, 'Google did not return the spreadsheet. Download it as a file and use Upload Document.', `html instead of xlsx (${contentType})`);
    }
    const workbook = readWorkbook(buffer);
    sheets = workbook.map((s) => s.name);
    blocks = sheetsToBlocks(workbook);
    fileName = exportName(contentDisposition, '', kind.fallbackName, 'xlsx');
  } else {
    const html = buffer.toString('utf8');
    if (!looksLikeHtml) throw new AppError(422, 'Google did not return the document as text. Download it as a file and use Upload Document.', `unexpected ${contentType}`);
    if (SIGN_IN_PAGE.test(html)) throw new AppError(403, RESTRICTED_MESSAGE, 'sign-in page instead of the document');
    // Only the body is document content; the head holds styles and scripts.
    const body = /<body\b[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html;
    blocks = mergeLists(htmlToBlocks(body.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')));
    fileName = exportName(contentDisposition, html, kind.fallbackName, 'html');
  }

  if (blocks.length === 0) {
    throw new AppError(422, 'This document is empty. There is no text or cell data to analyze.');
  }
  return {
    fileName,
    format: kind.format,
    formatLabel: kind.label,
    sizeBytes: buffer.length,
    blocks,
    source: { kind: 'google', type: link.kind, url: link.url, ...(sheets && { sheets }) },
  };
}
