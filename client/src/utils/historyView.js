// Display helpers for History. Pure functions, so they can be tested without a browser.

export const STATUS_STYLE = {
  completed: ['badge-good', '✓', 'Completed'],
  draft: ['badge-neutral', '✎', 'Draft'],
  processing: ['badge-blue', '◐', 'Processing'],
  failed: ['badge-bad', '✕', 'Failed'],
  archived: ['badge-neutral', '▣', 'Archived'],
}

export const MODULE_TONE = { requirement: 'blue', automation: 'violet', 'testcase-gen': 'violet', 'testcase-review': 'teal', bug: 'warn', 'url-inspection': 'teal' }

/** Which page of the app reopens an activity from this module. */
export const MODULE_PAGE = { requirement: 'analyzer', automation: 'analyzer', 'url-inspection': 'analyzer', 'testcase-gen': 'testCases', 'testcase-review': 'review', bug: 'bugs' }

const MINUTE = 60000
/** "just now", "5 minutes ago", "3 hours ago", "2 days ago", then the date. */
export function relativeTime(iso, now = new Date()) {
  const diff = now.getTime() - Date.parse(iso)
  if (!Number.isFinite(diff)) return 'Not recorded'
  if (diff < MINUTE) return 'just now'
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'} ago`
  if (diff < 60 * MINUTE) return plural(Math.floor(diff / MINUTE), 'minute')
  if (diff < 24 * 60 * MINUTE) return plural(Math.floor(diff / (60 * MINUTE)), 'hour')
  if (diff < 7 * 24 * 60 * MINUTE) return plural(Math.floor(diff / (24 * 60 * MINUTE)), 'day')
  return formatDate(iso, { short: true })
}

export function formatDate(iso, { short = false } = {}) {
  const d = new Date(iso)
  if (!iso || Number.isNaN(d.getTime())) return 'Not recorded'
  return short
    ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
    : d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function formatSize(bytes) {
  if (!Number.isFinite(bytes)) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export const NOT_RECORDED = 'Not recorded'
/** A value to show, or "Not recorded" when it was not saved. Never guesses. */
export function shown(value) {
  if (value === null || value === undefined) return NOT_RECORDED
  if (typeof value === 'string' && !value.trim()) return NOT_RECORDED
  if (Array.isArray(value) && value.length === 0) return NOT_RECORDED
  return value
}

/** The default filters of the main list. Used by "Clear filters". */
export const EMPTY_FILTERS = { search: '', module: 'all', status: 'all', project: '', tag: '', range: 'any', favorite: false, sort: 'updated' }

// The project scope is not a filter to clear: it is shown and changed on its own.
export function hasFilters(filters) {
  return Object.entries(EMPTY_FILTERS).some(([k, v]) => k !== 'sort' && filters[k] !== v)
}
