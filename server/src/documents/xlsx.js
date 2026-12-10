// Reads the cell text of every sheet in an XLSX workbook, with Node's built-in zlib only.
// An XLSX file is a ZIP of XML files. We read only the few parts we need, and every
// size is capped, so a hostile file can't use up memory ("zip bomb").

import { inflateRawSync } from 'node:zlib';
import { AppError } from '../utils/AppError.js';
import { decodeEntities } from './htmlToBlocks.js';

export const XLSX_LIMITS = {
  maxEntryBytes: 20 * 1024 * 1024, // one unpacked XML part
  maxTotalBytes: 50 * 1024 * 1024, // everything we unpack
  maxSheets: 20,
  maxCells: 20000,
};

const structureError = (details) => new AppError(
  422,
  'The spreadsheet could not be read as cells. Download it as a file and use Upload Document, or paste the text.',
  details,
);

/** Lists the files inside a ZIP: name → { method, compressedSize, size, offset }. */
function readZipDirectory(buffer) {
  // The end-of-central-directory record sits in the last 22 to 65,557 bytes.
  let end = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  }
  if (end === -1) throw structureError('zip: no end of central directory');

  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  if (count === 0xffff || offset === 0xffffffff) throw structureError('zip: zip64 is not supported');

  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) throw structureError('zip: bad central directory');
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    entries.set(name, {
      method: buffer.readUInt16LE(offset + 10),
      compressedSize: buffer.readUInt32LE(offset + 20),
      size: buffer.readUInt32LE(offset + 24),
      offset: buffer.readUInt32LE(offset + 42),
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function zipReader(buffer) {
  const entries = readZipDirectory(buffer);
  let unpacked = 0;

  return function read(name) {
    const entry = entries.get(name);
    if (!entry) return null;
    const local = entry.offset;
    if (local + 30 > buffer.length || buffer.readUInt32LE(local) !== 0x04034b50) throw structureError(`zip: bad local header for ${name}`);
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const data = buffer.subarray(start, start + entry.compressedSize);
    if (data.length !== entry.compressedSize) throw structureError(`zip: ${name} is cut off`);

    const room = Math.min(XLSX_LIMITS.maxEntryBytes, XLSX_LIMITS.maxTotalBytes - unpacked);
    let out;
    if (entry.method === 0) {
      out = data;
    } else if (entry.method === 8) {
      try {
        // maxOutputLength stops inflating as soon as the limit is passed.
        out = inflateRawSync(data, { maxOutputLength: room + 1 });
      } catch (err) {
        if (err?.code === 'ERR_BUFFER_TOO_LARGE' || /Cannot create a Buffer larger|maxOutputLength/i.test(err?.message)) out = { length: room + 1 };
        else throw structureError(`zip: cannot inflate ${name}: ${err?.message}`);
      }
    } else {
      throw structureError(`zip: unsupported compression ${entry.method}`);
    }
    if (out.length > room) {
      throw new AppError(413, 'The spreadsheet is too large to read. Split it, or fetch a smaller one.', `xlsx: ${name} unpacks past the limit`);
    }
    unpacked += out.length;
    return out.toString('utf8');
  };
}

const attr = (tag, name) => {
  const match = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return match ? decodeEntities(match[1]) : null;
};

// The text of all <t> elements inside a piece of XML (plain or rich text).
const textOf = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)]
  .map((m) => decodeEntities(m[1] ?? '')).join('');

function columnIndex(letters) {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function columnLetters(index) {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/**
 * Returns [{ name, rows: [{ number, cells: [{ column, text }] }] }] for every sheet, in tab order.
 * Cells are text as stored; numbers and dates come out as their stored value.
 */
export function readWorkbook(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4 || buffer.readUInt32LE(0) !== 0x04034b50) {
    throw structureError('xlsx: not a zip file');
  }
  const read = zipReader(buffer);

  const workbook = read('xl/workbook.xml');
  const rels = read('xl/_rels/workbook.xml.rels');
  if (!workbook || !rels) throw structureError('xlsx: workbook parts missing');

  const targets = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map(([tag]) => [attr(tag, 'Id'), attr(tag, 'Target')]));
  const sheetTags = [...workbook.matchAll(/<sheet\b[^>]*\/?>/g)].map(([tag]) => tag);
  if (sheetTags.length === 0) throw structureError('xlsx: no sheets');
  if (sheetTags.length > XLSX_LIMITS.maxSheets) {
    throw new AppError(413, `The spreadsheet has ${sheetTags.length} tabs. The limit is ${XLSX_LIMITS.maxSheets}. Split it, or fetch a smaller one.`);
  }

  const sharedXml = read('xl/sharedStrings.xml') ?? '';
  const shared = [...sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));

  let cellCount = 0;
  return sheetTags.map((tag) => {
    const name = attr(tag, 'name') ?? 'Sheet';
    const target = targets.get(attr(tag, 'r:id'));
    if (!target) throw structureError(`xlsx: no part for sheet ${name}`);
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    const xml = read(path);
    if (xml === null) throw structureError(`xlsx: missing ${path}`);

    const rows = [];
    for (const [, rowAttrs, rowXml] of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const number = Number(attr(rowAttrs, 'r')) || rows.length + 1;
      const cells = [];
      for (const [, cellAttrs, cellXml = ''] of rowXml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(cellAttrs, 'r');
        const type = attr(cellAttrs, 't');
        const value = /<v>([\s\S]*?)<\/v>/.exec(cellXml)?.[1];
        let text;
        if (type === 's') text = shared[Number(value)] ?? '';
        else if (type === 'inlineStr') text = textOf(cellXml);
        else if (type === 'b') text = value === '1' ? 'TRUE' : 'FALSE';
        else text = value === undefined ? '' : decodeEntities(value);
        text = text.replace(/\s+/g, ' ').trim();
        if (!text) continue;
        if (++cellCount > XLSX_LIMITS.maxCells) {
          throw new AppError(413, `The spreadsheet has more than ${XLSX_LIMITS.maxCells} filled cells. Split it, or fetch a smaller one.`);
        }
        const column = ref ? columnIndex(/^[A-Z]+/.exec(ref)?.[0] ?? 'A') : cells.length;
        cells.push({ column, text });
      }
      if (cells.length) rows.push({ number, cells });
    }
    return { name, rows };
  });
}

/**
 * Turns sheets into blocks: a heading per tab, then one block per row.
 * The first filled row of a tab is its header, and each later row repeats it,
 * so every row reads on its own and keeps a cell reference such as "Requirements!A3:B3".
 */
export function sheetsToBlocks(sheets) {
  const blocks = [];
  for (const sheet of sheets) {
    if (sheet.rows.length === 0) continue;
    const first = Math.min(...sheet.rows.flatMap((r) => r.cells.map((c) => c.column)));
    const last = Math.max(...sheet.rows.flatMap((r) => r.cells.map((c) => c.column)));
    const line = (row) => Array.from({ length: last - first + 1 }, (_, i) => row.cells.find((c) => c.column === first + i)?.text ?? '');
    const range = (row) => `${quoteSheet(sheet.name)}!${columnLetters(first)}${row.number}:${columnLetters(last)}${row.number}`;

    blocks.push({ type: 'heading', level: 2, text: sheet.name, sheet: sheet.name, cellRef: `${quoteSheet(sheet.name)}!${columnLetters(first)}${sheet.rows[0].number}:${columnLetters(last)}${sheet.rows.at(-1).number}` });
    const [header, ...rest] = sheet.rows;
    if (rest.length === 0) {
      blocks.push({ type: 'table', rows: [line(header)], sheet: sheet.name, cellRef: range(header), rowNumbers: [header.number] });
    }
    for (const row of rest) {
      blocks.push({ type: 'table', rows: [line(header), line(row)], sheet: sheet.name, cellRef: range(row), rowNumbers: [header.number, row.number] });
    }
  }
  return blocks;
}

// Sheet names with spaces or symbols are quoted, as in a spreadsheet formula.
function quoteSheet(name) {
  return /^[A-Za-z0-9_]+$/.test(name) ? name : `'${name.replace(/'/g, "''")}'`;
}
