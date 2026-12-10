// Pure helpers for the Test Case Generator table: search, filters, pages, counts and status.
// Kept apart from the page so they can be tested without a browser.

export const CATEGORIES = [
  { value: 'Positive', label: 'Positive' },
  { value: 'Negative', label: 'Negative' },
  { value: 'Boundary', label: 'Boundary' },
  { value: 'Edge', label: 'Edge Case' },
  { value: 'Validation', label: 'Validation' },
  { value: 'Regression', label: 'Regression' },
]
export const DEFAULT_CATEGORIES = ['Positive', 'Negative', 'Boundary', 'Edge', 'Validation']
export const PRIORITIES = ['High', 'Medium', 'Low']
export const PAGE_SIZE = 10

export function typeLabel(type) {
  return CATEGORIES.find((c) => c.value === type)?.label ?? type
}

/** Ready, Needs clarification, or Based on assumption: what a tester must do before using the case. */
export function caseStatus(tc) {
  if (tc.needsClarification) return 'Needs clarification'
  if (tc.basedOnAssumption) return 'Based on assumption'
  return 'Ready'
}

export function summaryCounts(cases) {
  const count = (test) => cases.filter(test).length
  return {
    total: cases.length,
    positive: count((tc) => tc.type === 'Positive'),
    negative: count((tc) => tc.type === 'Negative'),
    boundaryEdge: count((tc) => tc.type === 'Boundary' || tc.type === 'Edge'),
    high: count((tc) => tc.priority === 'High'),
  }
}

// Text a search can match: every visible field of the case.
function searchText(tc) {
  return [tc.id, tc.scenario, tc.expectedResult, tc.type, tc.priority, ...tc.preconditions, ...tc.testData,
    ...tc.steps, ...(tc.requirementIds ?? []), ...(tc.criteriaIds ?? [])].join(' ').toLowerCase()
}

export function filterCases(cases, { query = '', type = 'All', priority = 'All' } = {}) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return cases.filter((tc) =>
    (type === 'All' || tc.type === type)
    && (priority === 'All' || tc.priority === priority)
    && words.every((word) => searchText(tc).includes(word)))
}

/** The rows for one page, and the page actually shown (a page past the end moves back). */
export function paginate(rows, page, size = PAGE_SIZE) {
  const pageCount = Math.max(1, Math.ceil(rows.length / size))
  const current = Math.min(Math.max(1, page), pageCount)
  return { rows: rows.slice((current - 1) * size, current * size), page: current, pageCount }
}

export const linesOf = (text) => text.split('\n').map((line) => line.trim()).filter(Boolean)

/** Plain text of some cases, for Copy Selected. */
export function casesToText(cases) {
  return cases.map((tc) => [
    `${tc.id} ${tc.scenario}`,
    `Type: ${typeLabel(tc.type)} · Priority: ${tc.priority} · Status: ${caseStatus(tc)}`,
    tc.preconditions.length ? `Preconditions: ${tc.preconditions.join('; ')}` : '',
    tc.testData.length ? `Test data: ${tc.testData.join('; ')}` : '',
    `Steps:\n${tc.steps.map((step, i) => `  ${i + 1}. ${step}`).join('\n')}`,
    `Expected result: ${tc.expectedResult}`,
    tc.needsClarification ? `Needs clarification: ${tc.clarificationNote}` : '',
    tc.basedOnAssumption ? `Based on assumption: ${tc.assumption}` : '',
    tc.requirementIds?.length || tc.criteriaIds?.length
      ? `Traces to: ${[...(tc.requirementIds ?? []), ...(tc.criteriaIds ?? [])].join(', ')}` : '',
  ].filter(Boolean).join('\n')).join('\n\n')
}

/** Joins two lists of text without repeats, for merging Generate More results. */
export function mergeLists(a = [], b = []) {
  return [...new Set([...a, ...b])]
}
