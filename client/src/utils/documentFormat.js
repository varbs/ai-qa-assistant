// Helpers for uploaded requirement documents. The server checks everything again;
// these checks only give a faster, friendlier message before uploading.

export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const ACCEPTED_EXTENSIONS = ['.pdf', '.docx', '.txt', '.md', '.markdown']
export const ACCEPT_ATTRIBUTE = ACCEPTED_EXTENSIONS.join(',')
// The Test Case Reviewer also reads test case spreadsheets and JSON.
export const TEST_CASE_EXTENSIONS = ['.csv', '.xlsx', '.json', ...ACCEPTED_EXTENSIONS]
export const TEST_CASE_FORMATS_TEXT = 'CSV, XLSX, JSON, PDF, DOCX, TXT or Markdown'

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function extensionOf(name) {
  const match = /\.[^.]+$/.exec(String(name).toLowerCase())
  return match ? match[0] : ''
}

/** Returns an error message, or '' when the file can be uploaded. */
export function checkFileBeforeUpload(file, extensions = ACCEPTED_EXTENSIONS, formatsText = 'PDF, DOCX, TXT or Markdown') {
  if (!extensions.includes(extensionOf(file.name))) {
    return `This file type is not supported. Upload a ${formatsText} file.`
  }
  if (file.size === 0) return 'The file is empty. Choose a file that has content.'
  if (file.size > MAX_FILE_BYTES) return 'The file is too large. The limit is 10 MB.'
  return ''
}

/** Plain text of one extracted block (the same rule the server uses). */
export function blockText(block) {
  if (block.type === 'list') return block.items.map((item, i) => `${block.ordered ? `${i + 1}.` : '-'} ${item}`).join('\n')
  if (block.type === 'table') return block.rows.map((row) => `| ${row.join(' | ')} |`).join('\n')
  return block.text ?? ''
}

export function describeStats(stats) {
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
  if (stats.sheets) {
    // A spreadsheet: tabs and rows, where each row is one table block.
    return [plural(stats.sheets, 'sheet'), plural(stats.tables, 'row'), `${stats.characters.toLocaleString()} characters`].join(' · ')
  }
  return [
    stats.pages && plural(stats.pages, 'page'),
    plural(stats.sections, 'section'),
    stats.lists && plural(stats.lists, 'list'),
    stats.tables && plural(stats.tables, 'table'),
    `${stats.characters.toLocaleString()} characters`,
  ].filter(Boolean).join(' · ')
}

/**
 * A quick check of a pasted Google link, for a faster message. The server checks again.
 * Returns an error message, or '' when the link looks like a Google Doc or Sheet.
 */
export function googleLinkProblem(raw) {
  const text = String(raw ?? '').trim()
  if (!text) return 'Paste a link to a Google Doc or Google Sheet.'
  let url
  try {
    url = new URL(text)
  } catch {
    return "That isn't a valid link. Paste a full https://docs.google.com link."
  }
  const host = url.hostname.toLowerCase()
  if (host === 'drive.google.com' || (host === 'docs.google.com' && /^\/(presentation|forms|drawings|file)\//.test(url.pathname))) {
    return 'Only Google Docs and Google Sheets are supported, not Slides, Forms, Drive files or folders.'
  }
  if (url.protocol !== 'https:' || host !== 'docs.google.com' || url.username || url.password || url.port
    || !/^\/(document|spreadsheets)(\/u\/\d+)?\/d\/[A-Za-z0-9_-]{10,}/.test(url.pathname)) {
    return "That isn't a supported link. Paste a link that starts with https://docs.google.com/document/d/ or https://docs.google.com/spreadsheets/d/."
  }
  return ''
}

/** "Google Docs" or "Google Sheets" for a link that passed googleLinkProblem. */
export function googleLinkKind(raw) {
  return /\/spreadsheets\//.test(String(raw)) ? 'Google Sheets' : 'Google Docs'
}

/** The title and recovery for a failed link import, by the server's status code. */
export function urlErrorKind(status, message = '') {
  if (status === 400) {
    return /Slides|Forms|Drive/.test(message)
      ? { title: 'Unsupported Google link', action: 'edit' }
      : { title: 'Invalid URL', action: 'edit' }
  }
  if (status === 403) return { title: 'Restricted document', action: 'retry' }
  if (status === 404) return { title: 'Document unavailable', action: 'edit' }
  if (status === 413) return { title: 'Document is too large', action: 'edit' }
  if (status === 422) {
    return /empty/i.test(message)
      ? { title: 'Document is empty', action: 'edit' }
      : { title: 'Unsupported structure', action: 'edit' }
  }
  if (status === 504) return { title: 'Request timed out', action: 'retry' }
  return { title: 'The document could not be fetched', action: 'retry' }
}

function columnLetter(index) {
  let n = index + 1
  let out = ''
  while (n > 0) {
    out = String.fromCharCode(65 + ((n - 1) % 26)) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}

function columnNumber(letters) {
  return [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1
}

/**
 * Rebuilds each spreadsheet tab from its row blocks, for the preview grid:
 * [{ name, range, columns: ['A', 'B'], rows: [{ number, cells }] }].
 */
export function groupSheetBlocks(blocks) {
  const sheets = []
  for (const block of blocks) {
    if (!block.sheet) continue
    if (block.type === 'heading') {
      sheets.push({ name: block.sheet, range: block.ref.split('!').pop(), rows: [], columns: [] })
      continue
    }
    const sheet = sheets.at(-1)
    if (!sheet || block.type !== 'table') continue
    const start = /!([A-Z]+)\d+/.exec(block.cellRef ?? block.ref)?.[1] ?? 'A'
    const width = block.rows[0]?.length ?? 0
    if (!sheet.columns.length) sheet.columns = Array.from({ length: width }, (_, i) => columnLetter(columnNumber(start) + i))
    const numbers = block.rowNumbers ?? []
    // The first row block brings the header row; later ones add only their own row.
    if (sheet.rows.length === 0 && block.rows.length === 2) sheet.rows.push({ number: numbers[0] ?? 1, cells: block.rows[0] })
    const own = block.rows.at(-1)
    sheet.rows.push({ number: numbers.at(-1) ?? sheet.rows.length + 1, cells: own })
  }
  return sheets
}
