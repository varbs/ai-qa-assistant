import { AppError } from '../utils/AppError.js';
import { readWorkbook, sheetsToBlocks } from './xlsx.js';
import { parseTextDocument, blockText } from './structure.js';
import { htmlToBlocks } from './htmlToBlocks.js';

const NO_TEXT_PDF =
  'No text could be extracted from this PDF. It may be a scanned image. Reading scanned documents (OCR) is not supported yet. Upload a text-based file, or paste the requirements instead.';

// The PDF and DOCX readers are loaded only when needed.
const defaultLoaders = {
  pdfjs: () => import('pdfjs-dist/legacy/build/pdf.mjs'),
  mammoth: () => import('mammoth').then((module) => module.default ?? module),
};

async function load(loaders, name, label) {
  try {
    return await loaders[name]();
  } catch (err) {
    throw new AppError(501, `Reading ${label} files is not available on this server yet. Upload a TXT or Markdown file, or paste the requirements.`, `${name} not installed: ${err?.message}`);
  }
}

// ---------- PDF ----------

const LIST_ITEM = /^\s*([-*•▪◦●]|\d{1,3}[.)])\s+(.*)$/;

// pdf.js gives positioned pieces of text. We join the pieces into lines by their
// vertical position, then lines into headings, list items and paragraphs.
function pageToLines(items) {
  const lines = [];
  for (const item of items) {
    if (typeof item.str !== 'string') continue;
    const y = Math.round(item.transform[5]);
    const size = Math.round(Math.hypot(item.transform[2], item.transform[3]) || item.height || 0);
    let line = lines.find((l) => Math.abs(l.y - y) <= 2);
    if (!line) {
      line = { y, size: 0, parts: [] };
      lines.push(line);
    }
    line.parts.push({ x: item.transform[4], str: item.str });
    if (item.str.trim()) line.size = Math.max(line.size, size);
  }
  return lines
    .sort((a, b) => b.y - a.y)
    .map((line) => ({
      y: line.y,
      size: line.size,
      text: line.parts.sort((a, b) => a.x - b.x).map((p) => p.str).join('').replace(/\s+/g, ' ').trim(),
    }))
    .filter((line) => line.text);
}

// The most common text size is the body text. Bigger, short lines are headings.
function bodySize(pages) {
  const counts = new Map();
  for (const lines of pages) for (const line of lines) counts.set(line.size, (counts.get(line.size) ?? 0) + line.text.length);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

export function pdfLinesToBlocks(pages) {
  const body = bodySize(pages);
  const headingSizes = [...new Set(pages.flat().filter((l) => l.size > body * 1.15).map((l) => l.size))].sort((a, b) => b - a);
  const blocks = [];

  pages.forEach((lines, pageIndex) => {
    const page = pageIndex + 1;
    let paragraph = null;
    let list = null;
    let lastY = null;
    const flush = () => {
      if (paragraph) blocks.push(paragraph);
      if (list) blocks.push(list);
      paragraph = null;
      list = null;
    };

    for (const line of lines) {
      const gap = lastY === null ? 0 : lastY - line.y;
      lastY = line.y;
      const bigGap = gap > Math.max(body, 1) * 1.8;

      if (line.size > body * 1.15 && line.text.length <= 120) {
        flush();
        const level = Math.min(headingSizes.indexOf(line.size) + 1, 6) || 1;
        blocks.push({ type: 'heading', level, text: line.text, page });
        continue;
      }
      const item = LIST_ITEM.exec(line.text);
      if (item) {
        const ordered = /\d/.test(item[1]);
        if (paragraph || !list || list.ordered !== ordered) {
          flush();
          list = { type: 'list', ordered, items: [], page };
        }
        list.items.push(item[2].trim());
        continue;
      }
      if (list && !bigGap) {
        list.items[list.items.length - 1] += ` ${line.text}`; // a wrapped list item
        continue;
      }
      if (paragraph && !bigGap) {
        paragraph.text += ` ${line.text}`;
        continue;
      }
      flush();
      paragraph = { type: 'paragraph', text: line.text, page };
    }
    flush();
  });

  return blocks;
}

async function extractPdf(buffer, loaders) {
  const pdfjs = await load(loaders, 'pdfjs', 'PDF');
  let pdf;
  try {
    pdf = await pdfjs.getDocument({
      data: new Uint8Array(buffer),
      isEvalSupported: false, // never run code from inside the file
      disableFontFace: true,
      useSystemFonts: false,
      verbosity: 0,
    }).promise;
  } catch (err) {
    if (err?.name === 'PasswordException') {
      throw new AppError(422, 'This PDF is password-protected. Remove the password and upload it again.', err.message);
    }
    throw new AppError(422, 'This PDF could not be opened. It may be damaged or not a real PDF.', err?.message);
  }

  try {
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      const lines = pageToLines(content.items);
      // Hyperlinks whose address is not printed on the page are added as a line, so their URLs can be found.
      const annotations = typeof page.getAnnotations === 'function' ? await page.getAnnotations().catch(() => []) : [];
      const pageText = lines.map((l) => l.text).join(' ');
      const hidden = [...new Set(annotations.map((a) => a.url).filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u) && !pageText.includes(u)))];
      const size = lines.length ? Math.min(...lines.map((l) => l.size)) : 0;
      lines.push(...hidden.map((u) => ({ y: -1, size, text: `Link: ${u}` })));
      pages.push(lines);
      page.cleanup();
    }
    return pdfLinesToBlocks(pages);
  } catch (err) {
    throw new AppError(422, 'Text could not be read from this PDF. It may be damaged.', err?.message);
  } finally {
    await pdf.destroy();
  }
}

// ---------- DOCX ----------

async function extractDocx(buffer, loaders) {
  const mammoth = await load(loaders, 'mammoth', 'Word');
  let html;
  try {
    // Images are dropped: we only need the text.
    const result = await mammoth.convertToHtml({ buffer }, { convertImage: mammoth.images.imgElement(() => ({ src: '' })) });
    html = result.value;
  } catch (err) {
    throw new AppError(422, 'This Word document could not be opened. It may be damaged, or it may be an older .doc file.', err?.message);
  }
  return htmlToBlocks(html);
}

// ---------- Excel ----------

// The same reader as Google Sheets: one heading per tab, one block per row, with cell references.
function extractWorkbook(buffer) {
  try {
    return sheetsToBlocks(readWorkbook(buffer));
  } catch (err) {
    if (err instanceof AppError && err.statusCode !== 422) throw err;
    throw new AppError(422, 'This Excel file could not be opened. It may be damaged, or it may be an older .xls file.', err?.details ?? err?.message);
  }
}

// ---------- All formats ----------

/** Returns the document's blocks in order. Throws an AppError the tester can act on. */
export async function extractDocument({ format, buffer, text }, { loaders = defaultLoaders } = {}) {
  let blocks;
  if (format === 'txt' || format === 'md') blocks = parseTextDocument(text);
  else if (format === 'pdf') blocks = await extractPdf(buffer, loaders);
  else if (format === 'docx') blocks = await extractDocx(buffer, loaders);
  else if (format === 'xlsx') blocks = extractWorkbook(buffer);
  else throw new AppError(415, 'This file type is not supported.');

  blocks = blocks.filter((block) => blockText(block).trim() !== '');
  if (blocks.length === 0) {
    throw new AppError(422, format === 'pdf' ? NO_TEXT_PDF : 'No text was found in this document. Check it is not empty.');
  }
  return blocks;
}
