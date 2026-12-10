// Helpers for the Test Case Reviewer screen. They only reshape what you typed or what
// the review returned; they never invent scores. Kept apart from the page for tests.

import { blockText } from './documentFormat.js'

export const MAX_TEST_CASE_CHARS = 20000
export const MAX_REQUIREMENT_CHARS = 10000

/** The three context boxes, joined into the one requirement field the server takes. */
export function buildReviewRequirement({ requirements = '', criteria = '', feature = '' }) {
  const parts = [
    requirements.trim() && `Related requirements:\n${requirements.trim()}`,
    criteria.trim() && `Acceptance criteria:\n${criteria.trim()}`,
    feature.trim() && `Feature description:\n${feature.trim()}`,
  ].filter(Boolean)
  return parts.join('\n\n')
}

/** Plain text of an extracted document (upload, or a Google Doc). */
export function documentToText(blocks) {
  return blocks.map(blockText).filter((text) => text.trim()).join('\n\n')
}

// ---------- Google Sheets: tab picker and column mapping ----------

export const CASE_FIELDS = [
  { key: 'id', label: 'ID', match: /^(test ?case ?)?(id|no\.?|#|number|tc)$/i },
  { key: 'title', label: 'Title', match: /title|scenario|name|summary|description/i },
  { key: 'preconditions', label: 'Preconditions', match: /pre-?condition|setup|prerequisite/i },
  { key: 'steps', label: 'Steps', match: /step|action|procedure/i },
  { key: 'testData', label: 'Test data', match: /data|input/i },
  { key: 'expected', label: 'Expected result', match: /expect|result|outcome/i },
]

/** The tabs of a fetched sheet: [{ name, header: [...], rows: [[...]] }]. */
export function sheetTabs(blocks) {
  const tabs = []
  for (const block of blocks) {
    if (!block.sheet) continue
    let tab = tabs.find((t) => t.name === block.sheet)
    if (!tab) { tab = { name: block.sheet, header: [], rows: [], rowNumbers: [] }; tabs.push(tab) }
    if (block.type !== 'table') continue
    if (block.rows.length === 2) {
      if (!tab.header.length) tab.header = block.rows[0]
      tab.rows.push(block.rows[1])
      tab.rowNumbers.push(block.rowNumbers?.[1] ?? null)
    } else if (!tab.header.length) {
      tab.header = block.rows[0] // a tab with only a header row
    }
  }
  return tabs
}

/** A first guess at which column holds each field, from the header names. -1 means not used. */
export function guessMapping(header) {
  const used = new Set()
  const mapping = {}
  for (const field of CASE_FIELDS) {
    const index = header.findIndex((name, i) => !used.has(i) && field.match.test(String(name).trim()))
    mapping[field.key] = index
    if (index !== -1) used.add(index)
  }
  return mapping
}

/** Each sheet row as one text test case, using only the columns you mapped. */
export function sheetToText(tab, mapping) {
  return tab.rows
    .map((row) => CASE_FIELDS
      .filter((field) => mapping[field.key] >= 0 && String(row[mapping[field.key]] ?? '').trim())
      .map((field) => `${field.label}: ${row[mapping[field.key]].trim()}`)
      .join('\n'))
    .filter(Boolean)
    .join('\n\n')
}

/** Sheet rows that hold a test case (a mapped column has text). */
export function mappedRowCount(tab, mapping) {
  return tab.rows.filter((row) => CASE_FIELDS.some((f) => mapping[f.key] >= 0 && String(row[mapping[f.key]] ?? '').trim())).length
}

/** Test case ID → its row in the sheet, when an ID column is mapped. */
export function sheetRowMap(tab, mapping) {
  const map = {}
  if (!(mapping.id >= 0)) return map
  tab.rows.forEach((row, i) => {
    const id = String(row[mapping.id] ?? '').trim()
    if (id && tab.rowNumbers?.[i] && !(id in map)) map[id] = tab.rowNumbers[i]
  })
  return map
}

// Ids such as TC-01, TC_7, LOGIN-12 or TC001 at the start of a line (after a bullet, # or "ID:").
const CASE_ID = /^[ \t]*(?:[-*#>]+[ \t]*)?(?:\*\*)?(?:(?:test case )?id[ \t]*[:.-][ \t]*)?([A-Za-z]{1,10}[-_]?\d{1,6})\b/gim

/** Test case ids found in text, each once, in order. */
export function detectCaseIds(text) {
  const ids = []
  for (const match of String(text).matchAll(CASE_ID)) if (!ids.includes(match[1])) ids.push(match[1])
  return ids
}

export function detectedLabel(count) {
  return count === 0
    ? 'No test case IDs detected. The review will split the cases itself.'
    : `${count} test case${count === 1 ? '' : 's'} detected`
}

/**
 * Where a reviewed case sits in what you gave: "Row 4" in a sheet, "Line 12" in text.
 * Empty when it can't be told (a suite-wide finding, or an id that isn't there).
 */
export function locateCase(caseId, sent) {
  if (!caseId || caseId === 'Suite') return ''
  if (sent.rowMap) return sent.rowMap[caseId] ? `Row ${sent.rowMap[caseId]}` : ''
  const escaped = caseId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(`(^|[^A-Za-z0-9_-])${escaped}(?![A-Za-z0-9_])`, 'i')
  const index = sent.testCases.split('\n').findIndex((line) => pattern.test(line))
  return index === -1 ? '' : `Line ${index + 1}`
}

/**
 * The test cases with the approved rewrites in place. Each rewrite replaces exactly the
 * original text the server found; everything else stays as it was.
 */
export function applyImprovements(text, cases, acceptedIds) {
  const chosen = cases
    .filter((c) => c.changed && c.found && acceptedIds.has(c.caseId))
    .map((c) => ({ ...c, start: text.indexOf(c.originalText) }))
    .filter((c) => c.start !== -1)
    .sort((a, b) => b.start - a.start) // from the end, so earlier positions stay right
  let result = text
  for (const c of chosen) result = result.slice(0, c.start) + c.improvedText + result.slice(c.start + c.originalText.length)
  return { text: result, applied: chosen.length }
}

export function columnName(index, header) {
  const letter = String.fromCharCode(65 + (index % 26))
  return header[index] ? `${letter} · ${header[index]}` : letter
}

// ---------- Results ----------

export const SEVERITIES = ['Major', 'Minor', 'Suggestion']

/** One table of issues: clarity issues per case, and missing scenarios for the whole suite. */
export function issueRows(review) {
  return [
    ...review.coverageGaps.map((gap) => ({
      id: gap.id,
      caseId: 'Suite',
      type: 'Missing scenario',
      description: gap.missingScenario,
      severity: gap.severity,
      recommendation: `Add a test case for this scenario.`,
      quote: gap.requirementQuote,
      quoteLabel: 'Requirement text',
      why: gap.why,
    })),
    ...review.clarityIssues.map((issue) => ({
      id: issue.id,
      caseId: issue.caseId,
      type: issue.area,
      description: issue.problem,
      severity: issue.severity,
      recommendation: issue.suggestedFix,
      quote: issue.quote,
      quoteLabel: 'Original text',
      why: '',
    })),
  ].sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity))
}

export function reviewMetrics(review) {
  return {
    reviewed: review.casesReviewed,
    issues: review.clarityIssues.length + review.coverageGaps.length,
    missing: review.coverageGaps.length,
    duplicates: new Set(review.duplicates.flatMap((d) => d.caseIds)).size,
  }
}

const AREA_BARS = [
  { label: 'Step clarity', area: 'Steps' },
  { label: 'Expected result quality', area: 'Expected result' },
  { label: 'Preconditions completeness', area: 'Preconditions' },
  { label: 'Test data completeness', area: 'Test data' },
]

/**
 * The quality panel, counted from the review itself (no made-up percentages):
 * for each area, how many reviewed cases have no issue there.
 */
export function qualityBars(review, coverageAssessed) {
  const total = Math.max(review.casesReviewed, 0)
  const casesWith = (issues) => new Set(issues.map((i) => i.caseId)).size
  const share = (clean) => (total ? Math.max(0, Math.min(1, clean / total)) : 0)

  const bars = [
    coverageAssessed
      ? {
          label: 'Requirement coverage',
          value: review.coverageGaps.length === 0 ? 1 : null,
          text: review.coverageGaps.length === 0 ? 'No missing scenarios found' : `${review.coverageGaps.length} missing scenario${review.coverageGaps.length === 1 ? '' : 's'}`,
        }
      : { label: 'Requirement coverage', value: null, text: 'Not assessed: no requirement given' },
    ...AREA_BARS.map(({ label, area }) => {
      const clean = total - casesWith(review.clarityIssues.filter((i) => i.area === area))
      return { label, value: share(clean), text: `${Math.max(clean, 0)} of ${total} cases have no issue` }
    }),
  ]
  const duplicated = new Set(review.duplicates.flatMap((d) => d.caseIds)).size
  bars.push({ label: 'Test case uniqueness', value: share(total - duplicated), text: `${Math.max(total - duplicated, 0)} of ${total} cases are not duplicated` })
  return bars
}

/** Share of reviewed cases with no clarity issue at all, for the ring. */
export function cleanShare(review) {
  const total = review.casesReviewed
  if (!total) return { clean: 0, total: 0, share: 0 }
  const clean = Math.max(0, total - new Set(review.clarityIssues.map((i) => i.caseId)).size)
  return { clean, total, share: clean / total }
}

/** The missing scenarios as Test Case Generator input. Returns null when there are none. */
export function missingScenariosHandoff(review, requirementText) {
  if (review.coverageGaps.length === 0) return null
  const gaps = review.coverageGaps.map((gap) => `- ${gap.id}: ${gap.missingScenario}\n  Requirement text: "${gap.requirementQuote}"`)
  const requirement = [
    requirementText.trim() || 'No requirement was given to the review.',
    `Missing scenarios found by the Test Case Reviewer:\n${gaps.join('\n')}`,
  ].join('\n\n')
  return {
    requirement,
    context: 'Write test cases only for the missing scenarios listed. Existing test cases already cover the rest.',
    featureName: '',
  }
}
