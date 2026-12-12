import { blockText } from './documentFormat.js'

// Document + Live URL Analysis: finding URLs in extracted documents, guessing their
// category, and the numbers on the results screen. All of this runs in the browser.

export const URL_CATEGORIES = ['Application URL', 'Login Page', 'Staging Environment', 'Production Environment', 'Documentation', 'API Reference', 'External Reference', 'Unknown URL']

// Each status has a symbol as well as a color, so color is never the only signal.
export const URL_STATUS = {
  Detected: ['badge-neutral', '○'],
  'Ready for Inspection': ['badge-blue', '●'],
  Inspecting: ['badge-blue', '◐'],
  Accessible: ['badge-good', '✓'],
  'Authentication Required': ['badge-warn', '!'],
  Failed: ['badge-bad', '✕'],
  Skipped: ['badge-neutral', '–'],
}

export const CROSS_STATUS = {
  'Supported by UI Evidence': ['badge-good', '✓'],
  'Partially Verified': ['badge-blue', '◐'],
  'Not Observed': ['badge-neutral', '○'],
  'Potential Inconsistency': ['badge-bad', '⚠'],
  'Requires Functional Verification': ['badge-warn', '?'],
  'Unable to Inspect': ['badge-neutral', '✕'],
}

const URL_RE = /\bhttps?:\/\/[^\s<>"'`()[\]{}|\\^]+/gi
const TRAILING = /[.,;:!?)\]}>'"’”]+$/
const TEST_LABEL = /(^|[.-])(staging|stage|stg|uat|qa|test|testing|dev|develop|sandbox|preview|demo|beta|int)([.-]|\d|$)/i

/** Cleans one address: drops trailing punctuation and the #fragment. Returns '' when it is not a usable URL. */
export function normalizeUrl(raw) {
  const text = String(raw ?? '').trim().replace(TRAILING, '')
  try {
    const url = new URL(text)
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) return ''
    url.hash = ''
    return url.href
  } catch {
    return ''
  }
}

const hostOf = (url) => new URL(url).hostname.toLowerCase()
/** The last two labels of a host (good enough to group a product's own sites). */
export const siteOf = (host) => host.split('.').slice(-2).join('.')

/** Guesses a category from the address and the sentence around it. The user can change it. */
export function guessCategory(url, context = '', ownSites = new Set()) {
  const u = new URL(url)
  const host = u.hostname.toLowerCase()
  const path = u.pathname.toLowerCase()
  const text = context.toLowerCase()
  if (/(^|\/)(log-?in|sign-?in|signin|auth|sso)(\/|$|\?|\.)/.test(path) || /^(login|auth|sso|signin|accounts)\./.test(host)) return 'Login Page'
  if (/^\d+\.\d+\.\d+\.\d+$|^\[/.test(host)) return 'Unknown URL'
  if (/^api\.|^developer\.|^developers\./.test(host) || /(^|\/)(api|swagger|openapi|graphql|redoc)(\/|$)|api-reference|\/reference(\/|$)/.test(path)) return 'API Reference'
  if (/^(docs?|help|support|wiki|kb|confluence)\./.test(host) || /(^|\/)(docs?|help|wiki|guide|guides|manual|kb|faq)(\/|$)/.test(path)) return ownSites.has(siteOf(host)) || ownSites.size === 0 ? 'Documentation' : 'External Reference'
  if (TEST_LABEL.test(host)) return 'Staging Environment'
  if (ownSites.size && !ownSites.has(siteOf(host))) return 'External Reference'
  if (/\b(production|prod|live (site|app|environment)|the live app)\b/.test(text)) return 'Production Environment'
  if (/^(app|portal|dashboard|my|admin|console|www)\./.test(host) || /\b(application|app|portal|dashboard)\b/.test(text)) return 'Application URL'
  return 'Unknown URL'
}

/** True when the address looks like a live production site (no test label in its host). */
export function looksLikeProduction(url, category) {
  if (category === 'Production Environment') return true
  if (category === 'Staging Environment' || category === 'Documentation' || category === 'API Reference' || category === 'External Reference') return false
  try {
    const host = hostOf(url)
    return !/^\d+\.\d+\.\d+\.\d+$|^\[/.test(host) && !TEST_LABEL.test(host)
  } catch { return false }
}

function placeOf(block, where) {
  const parts = []
  if (block.page) parts.push(`p.${block.page}`)
  if (block.section && block.section !== block.text) parts.push(block.section)
  if (where) parts.push(where)
  return parts.join(' · ') || block.ref || block.id
}

/**
 * The words around one URL: from the end of the previous URL or sentence to the end of
 * this one's sentence (or the next URL), at most about 160 characters.
 */
function contextAround(text, matches, k) {
  const m = matches[k]
  const prevEnd = k > 0 ? matches[k - 1].index + matches[k - 1][0].length : 0
  const dot = text.lastIndexOf('. ', m.index)
  const sentenceStart = Math.max(dot === -1 ? 0 : dot + 2, text.lastIndexOf('\n', m.index) + 1)
  const start = Math.max(prevEnd, sentenceStart, m.index - 120)
  const nextStart = k + 1 < matches.length ? matches[k + 1].index : text.length
  const after = text.slice(m.index + m[0].length, nextStart)
  const stop = after.search(/[.!?](\s|$)|\n/)
  // With another URL next and no sentence end, the words before it belong to that URL.
  const keep = stop !== -1 ? stop + 1 : k + 1 < matches.length ? (after.trim().length <= 20 ? after.length : 0) : Math.min(after.length, 60)
  const end = m.index + m[0].length + keep
  const piece = text.slice(start, end).replace(/\s+/g, ' ').trim()
  return `${start > 0 && start !== prevEnd && start !== sentenceStart ? '…' : ''}${piece}`
}

/**
 * Finds every http(s) URL in the extracted sources, with where it was found.
 * The same URL in several places is listed once, with all its places.
 * sources: [{ id, name, document: { blocks } }]
 */
export function detectUrls(sources) {
  const found = new Map()
  for (const source of sources) {
    for (const block of source.document?.blocks ?? []) {
      // A table row or list item is its own context; a paragraph is cut around each URL.
      const pieces = block.type === 'table'
        ? block.rows.map((row, i) => ({ text: row.join(' · '), where: i === 0 ? 'Table header' : `Table, row ${i}` }))
        : block.type === 'list' ? block.items.map((item, i) => ({ text: item, where: `List item ${i + 1}` }))
          : [{ text: blockText(block), where: block.type === 'heading' ? 'Heading' : '' }]
      for (const piece of pieces) {
        const matches = [...piece.text.matchAll(URL_RE)]
        matches.forEach((match, k) => {
          const url = normalizeUrl(match[0])
          if (!url) return
          const place = { sourceId: source.id, sourceName: source.name, location: placeOf(block, piece.where), context: contextAround(piece.text, matches, k) }
          const entry = found.get(url)
          if (entry) { if (!entry.places.some((p) => p.sourceId === place.sourceId && p.location === place.location)) entry.places.push(place) }
          else found.set(url, { url, places: [place] })
        })
      }
    }
  }
  const list = [...found.values()]
  // The product's "own" sites: sites that appear with a test label or as an app/login page.
  const own = new Set(list.map((e) => hostOf(e.url)).filter((h) => TEST_LABEL.test(h) || /^(app|login|auth|portal|www)\./.test(h)).map(siteOf))
  return list.map((e, i) => {
    const category = guessCategory(e.url, e.places.map((p) => p.context).join(' '), own)
    return { id: `URL${i + 1}`, url: e.url, category, guessed: category, places: e.places, status: 'Detected', selected: false, origin: 'document', note: '' }
  })
}

/** Merges a fresh detection with the list the user already edited: their category, selection and status stay. */
export function mergeDetected(previous, detected) {
  const byUrl = new Map(previous.map((u) => [u.url, u]))
  const merged = detected.map((d) => {
    const old = byUrl.get(d.url)
    return old ? { ...d, id: old.id, category: old.category, selected: old.selected, status: old.status, note: old.note, error: old.error } : d
  })
  const manual = previous.filter((u) => u.origin === 'manual' && !merged.some((m) => m.url === u.url))
  // Ids stay unique even when new URLs appear later.
  const used = new Set(previous.map((u) => u.id))
  let n = previous.length + 1
  for (const m of merged) {
    if (!byUrl.has(m.url)) {
      while (used.has(`URL${n}`)) n += 1
      m.id = `URL${n}`
      used.add(m.id)
    }
  }
  return [...merged, ...manual]
}

export function domainsOf(urls) {
  return [...new Set(urls.map((u) => hostOf(u.url)))].sort()
}

/** The six numbers on top of the results, counted from the data (not by the AI). */
export function liveSummary({ requirementsCount, urls, cross }) {
  const results = cross?.results ?? []
  return {
    requirements: requirementsCount,
    detected: urls.length,
    inspected: urls.filter((u) => u.status === 'Accessible').length,
    withEvidence: results.filter((r) => ['Supported by UI Evidence', 'Partially Verified'].includes(r.status)).length,
    inconsistencies: results.filter((r) => r.status === 'Potential Inconsistency').length,
    further: results.filter((r) => ['Partially Verified', 'Requires Functional Verification', 'Not Observed', 'Unable to Inspect'].includes(r.status)).length,
  }
}

/** The requirements sent to the cross-reference: id, words and where each came from. */
export function crossRequirements(consolidated, sources) {
  const names = new Map(sources.map((s) => [s.id, s.name]))
  return consolidated.analysis.functional_requirements.map((r) => ({
    id: r.id, title: r.title, description: r.description ?? '', sourceName: names.get(r.source_id) ?? '', sourceRef: r.source_ref ?? '',
  }))
}

/** The cross-reference table as Markdown, for export. */
export function crossToMarkdown({ project, cross, requirements, urls }) {
  const byId = new Map(requirements.map((r) => [r.id, r]))
  const esc = (t) => String(t ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ')
  const lines = [`# ${project || 'Requirement'} cross-reference with live pages`, '', cross.summary, '',
    'Observed in the browser shows what was visible on the pages. It does not prove backend or functional behavior. Confidence is an estimate.', '',
    '## URLs', '', '| URL | Category | Status |', '| --- | --- | --- |',
    ...urls.map((u) => `| ${esc(u.url)} | ${u.category} | ${u.status} |`), '',
    '## Requirements', '', '| ID | Requirement | Source | Observed in the browser | AI assumption | Status | Confidence (estimate) | Recommended action |', '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...cross.results.map((r) => {
      const q = byId.get(r.requirementId) ?? {}
      return `| ${r.requirementId} | ${esc(q.title)} | ${esc([q.sourceName, q.sourceRef].filter(Boolean).join(' · '))} | ${esc(r.observed.map((o) => `${o.text} (${o.pageId})`).join('; ') || '—')} | ${esc(r.assumption || '—')} | ${r.status} | ${r.confidence} | ${esc(r.recommendedAction)} |`
    })]
  return lines.join('\n')
}
