// Fake Google answers for the link import tests. No real request is ever made.
import { deflateRawSync, crc32 } from 'node:zlib';

/** A minimal ZIP writer, enough to build test XLSX files. */
export function makeZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content);
    const packed = deflateRawSync(data);
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(data), 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc32(data), 16); central.writeUInt32LE(packed.length, 20); central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, packed);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(centrals.length / 2, 8); end.writeUInt16LE(centrals.length / 2, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

const esc = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Builds an XLSX file. sheets: { name: [[cell, ...], ...] }; strings go in shared strings. */
export function makeXlsx(sheets, { extraSheetXml } = {}) {
  const shared = [];
  const sharedIndex = (text) => {
    let i = shared.indexOf(text);
    if (i === -1) { shared.push(text); i = shared.length - 1; }
    return i;
  };
  const names = Object.keys(sheets);
  const files = {
    'xl/workbook.xml': `<?xml version="1.0"?><workbook xmlns:r="r"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0"?><Relationships>${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="ws" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`,
  };
  names.forEach((name, i) => {
    const rows = sheets[name].map((row, r) => `<row r="${r + 1}">${row.map((cell, c) => {
      const ref = `${String.fromCharCode(65 + c)}${r + 1}`;
      if (cell === '' || cell === null) return '';
      if (typeof cell === 'number') return `<c r="${ref}"><v>${cell}</v></c>`;
      if (typeof cell === 'object' && cell.inline) return `<c r="${ref}" t="inlineStr"><is><t>${esc(cell.inline)}</t></is></c>`;
      return `<c r="${ref}" t="s"><v>${sharedIndex(cell)}</v></c>`;
    }).join('')}</row>`).join('');
    files[`xl/worksheets/sheet${i + 1}.xml`] = extraSheetXml ?? `<?xml version="1.0"?><worksheet><sheetData>${rows}</sheetData></worksheet>`;
  });
  files['xl/sharedStrings.xml'] = `<?xml version="1.0"?><sst>${shared.map((s) => `<si><t>${esc(s)}</t></si>`).join('')}</sst>`;
  return makeZip(files);
}

export const SAMPLE_SHEETS = {
  Requirements: [['ID', 'Requirement'], ['R1', 'Registered users log in with email and password'], ['R3', 'Lock the account after 5 failed attempts']],
  Criteria: [['ID', 'Criterion'], ['C1', { inline: 'Valid credentials open the dashboard' }]],
  'Security notes': [['Topic', 'Note'], ['Security', 'Lock after 3 unsuccessful attempts'], ['Limit', 3]],
};

export const SAMPLE_DOC_HTML = `<html><head><meta content="text/html; charset=UTF-8" http-equiv="content-type"><title>Login Feature Specification</title>
<style type="text/css">.c1{color:#000} h1{font-size:20pt} p.should-not-appear{}</style></head>
<body class="c4 doc-content"><p class="title"><span>Login Feature Specification</span></p>
<h1 id="h.1"><span class="c1">1. Overview</span></h1><p><span>Sign-in for registered users on web, iOS and Android.</span></p>
<h1><span>3. Functional requirements</span></h1>
<ul class="lst-kix_a-0 start"><li class="c2"><span>Show an error message for invalid credentials.</span></li></ul>
<ul class="lst-kix_a-0"><li class="c2"><span>Lock the account after 5 failed attempts.</span></li></ul>
<h1><span>4. Acceptance criteria</span></h1>
<table><tr><td><p><span>Input</span></p></td><td><p><span>Result</span></p></td></tr><tr><td><p><span>Wrong password</span></p></td><td><p><span>Error message &amp; no sign-in</span></p></td></tr></table>
<script>alert('not content')</script></body></html>`;

export const SIGN_IN_HTML = '<html><head><title>Google Docs</title></head><body><form action="https://accounts.google.com/v3/signin/identifier"><input type="email" id="identifierId"><input type="password" name="Passwd"></form></body></html>';

export const DOC_URL = 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit?usp=sharing';
export const SHEET_URL = 'https://docs.google.com/spreadsheets/d/1ZyXwVuTsRqPoNmLkJiHgFeDcBa9876543210/edit#gid=0';

/**
 * A fake fetch. routes: { [urlPrefix]: (url, init) => Response }.
 * Records every url requested, and fails the test loudly for any other url.
 */
export function fakeFetch(routes) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const key = Object.keys(routes).find((prefix) => url.startsWith(prefix));
    if (!key) throw new Error(`unexpected fetch to ${url}`);
    return routes[key](url, init);
  };
  return { fetchImpl, calls };
}

export const redirect = (location, status = 307) => () => new Response(null, { status, headers: { location } });
export const ok = (body, headers = {}) => () => new Response(body, { status: 200, headers });
