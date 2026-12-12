// Turns the simple HTML that mammoth makes from a DOCX file into blocks.
// mammoth only writes a small set of tags, so a small tokenizer is enough here.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    if (code[0] === '#') {
      const value = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(value) && value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : '';
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

const squash = (text) => text.replace(/\s+/g, ' ').trim();

export function htmlToBlocks(html) {
  const blocks = [];
  const lists = []; // open lists, innermost last: { block, depth }
  let text = null; // text being collected for a heading, paragraph, list item or cell
  let current = null; // { kind: 'heading'|'paragraph'|'item'|'cell', level }
  let table = null;
  let row = null;

  const startText = (kind, level) => {
    current = { kind, level };
    text = '';
  };

  const endText = () => {
    if (!current) return;
    const value = squash(decodeEntities(text));
    if (current.kind === 'heading' && value) blocks.push({ type: 'heading', level: current.level, text: value });
    if (current.kind === 'paragraph' && value) blocks.push({ type: 'paragraph', text: value });
    if (current.kind === 'item' && lists.length) {
      const { block, depth } = lists[lists.length - 1];
      // Nested items stay in the same list, marked with a dash for each level.
      if (value) block.items.push(depth ? `${'– '.repeat(depth)}${value}` : value);
    }
    if (current.kind === 'cell' && row) row.push(value);
    current = null;
    text = null;
  };

  const links = []; // open <a> tags: a hyperlink's address is kept next to its text, so URLs can be found later
  const tokens = html.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/gi);
  for (const [, closing, rawTag, attrs, chunk] of tokens) {
    if (chunk !== undefined) {
      if (text !== null) text += chunk;
      continue;
    }
    const tag = rawTag.toLowerCase();
    if (tag === 'a') {
      if (!closing) {
        const href = /\bhref\s*=\s*"([^"]*)"/i.exec(attrs ?? '')?.[1];
        links.push(href ? decodeEntities(href) : '');
      } else {
        const href = links.pop();
        if (href && /^https?:\/\//i.test(href) && text !== null && !text.includes(href)) text += ` (${href})`;
      }
      continue;
    }
    const inCellOrItem = current && (current.kind === 'cell' || current.kind === 'item');

    if (/^h[1-6]$/.test(tag)) {
      if (!closing) { endText(); startText('heading', Number(tag[1])); } else endText();
    } else if (tag === 'p') {
      // Inside a table cell or list item, a <p> adds to that cell or item.
      if (inCellOrItem) { if (closing) text += ' '; continue; }
      if (!closing) { endText(); startText('paragraph'); } else endText();
    } else if (tag === 'br') {
      if (text !== null) text += ' ';
    } else if (tag === 'ul' || tag === 'ol') {
      if (!closing) {
        if (current?.kind === 'item') endText(); // the parent item's own text ends here
        if (lists.length === 0) {
          const block = { type: 'list', ordered: tag === 'ol', items: [] };
          blocks.push(block);
          lists.push({ block, depth: 0 });
        } else {
          lists.push({ block: lists[lists.length - 1].block, depth: lists.length });
        }
      } else {
        endText();
        lists.pop();
      }
    } else if (tag === 'li') {
      if (!closing) { endText(); startText('item'); } else endText();
    } else if (tag === 'table') {
      if (!closing) { endText(); table = { type: 'table', rows: [] }; } else {
        endText();
        if (table?.rows.length) blocks.push(table);
        table = null;
      }
    } else if (tag === 'tr') {
      if (!closing) row = []; else {
        endText();
        if (table && row?.some((cell) => cell)) table.rows.push(row);
        row = null;
      }
    } else if (tag === 'td' || tag === 'th') {
      if (!closing) { endText(); startText('cell'); } else endText();
    }
  }
  endText();

  return blocks.filter((block) => block.type !== 'list' || block.items.length > 0);
}
