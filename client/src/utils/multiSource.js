// Helpers for the multi-source Requirement Analyzer. Each source is analyzed on its own;
// these functions combine the results. Every number on screen is counted here, from the
// results, never taken from the AI's own totals.

import { csvCell } from './exporters.js'
import { blockText, extensionOf, MAX_FILE_BYTES } from './documentFormat.js'
import { buildTestCaseHandoff, packBatches } from './documentHandoff.js'
import { scenarioHandoffInBatches } from './automationAssessment.js'

export const SOURCE_EXTENSIONS = ['.pdf', '.docx', '.txt', '.md', '.markdown', '.xlsx']
export const SOURCE_FORMATS_TEXT = 'PDF, DOCX, TXT, MD or XLSX'

// Each status has a symbol as well as a color, so it never depends on color alone.
export const STATUS = {
  pending: { label: 'Pending', symbol: '○', tone: 'badge-neutral' },
  processing: { label: 'Processing', symbol: '◐', tone: 'badge-blue' },
  extracted: { label: 'Extracted', symbol: '✓', tone: 'badge-good' },
  failed: { label: 'Failed', symbol: '✕', tone: 'badge-bad' },
  auth: { label: 'Requires Authorization', symbol: '!', tone: 'badge-warn' },
}

export const ANALYSIS_OPTIONS = [
  { key: 'crossDocument', label: 'Cross-document analysis', hint: 'Compare requirements between sources, not only within each one.' },
  { key: 'duplicates', label: 'Duplicate requirement detection', hint: 'Requirements that ask for the same behavior.' },
  { key: 'conflicts', label: 'Conflict detection', hint: 'Statements that cannot both be true. Never resolved by the AI.' },
  { key: 'dependencies', label: 'Dependency identification', hint: 'Which requirement needs another first.' },
  { key: 'missingCriteria', label: 'Missing acceptance criteria detection', hint: 'Requirements with no pass or fail rule in their source.' },
  { key: 'assessment', label: 'Automation feasibility assessment', hint: 'Rates each scenario for automation, manual or hybrid testing.' },
]
export const DEFAULT_OPTIONS = Object.fromEntries(ANALYSIS_OPTIONS.map((o) => [o.key, true]))

/** Returns an error message, or '' when the file can be uploaded as a source. */
export function sourceFileProblem(file) {
  if (!SOURCE_EXTENSIONS.includes(extensionOf(file.name))) {
    return `This file type is not supported. Upload a ${SOURCE_FORMATS_TEXT} file.`
  }
  if (file.size === 0) return 'The file is empty. Choose a file that has content.'
  if (file.size > MAX_FILE_BYTES) return 'The file is too large. The limit is 10 MB.'
  return ''
}

/** The sources the analysis will use: extracted, short enough, and in scope. */
export function usableSources(sources, scope) {
  return sources.filter((s) => s.status === 'extracted' && !s.document?.tooLong && (scope === 'all' || s.use))
}

/**
 * What the extraction preview shows before any AI call: the first heading as the title,
 * the opening text, the size, and the first few references. Nothing here is AI-generated.
 */
export function extractionPreview(source) {
  const { blocks, stats } = source.document
  // A spreadsheet's headings are its tab names, so its title is the file's own name.
  const heading = stats.sheets ? null : blocks.find((b) => b.type === 'heading' && b.text.trim())
  const firstText = blocks.find((b) => b.type !== 'heading' && blockText(b).trim())
  const refs = [...new Set(blocks.map((b) => b.ref).filter((ref) => ref && !/^Block \d+$/.test(ref)))]
  const opening = firstText ? blockText(firstText).replace(/\s+/g, ' ').trim() : ''
  return {
    title: heading?.text.trim() || source.name,
    titleFrom: heading ? 'first heading' : 'file name',
    opening: opening.length > 220 ? `${opening.slice(0, 217)}…` : opening,
    size: stats.sheets
      ? `${stats.sheets} sheet tab${stats.sheets === 1 ? '' : 's'}`
      : stats.pages ? `${stats.pages} page${stats.pages === 1 ? '' : 's'}`
        : stats.sections ? `${stats.sections} section${stats.sections === 1 ? '' : 's'}` : `${stats.characters.toLocaleString()} characters`,
    references: refs.slice(0, 4),
    moreReferences: Math.max(0, refs.length - 4),
  }
}

const prefix = (sourceId, id) => (id ? `${sourceId}-${id}` : id)

/**
 * Combines the per-source analyses into one, with ids such as "D1-FR-1" so every item
 * stays unique and traceable to its source. Block ids are prefixed the same way.
 * analyzed: [{ id, name, typeLabel, result: { analysis, flags, warnings, source: { blocks } } }]
 */
export function consolidate(analyzed) {
  const analysis = {
    features: [], functional_requirements: [], acceptance_criteria: [],
    ambiguities: [], missing_information: [], risks: [], assumptions: [],
  }
  const flags = {}
  const blocks = []
  const summaries = []
  const warnings = []
  for (const source of analyzed) {
    const { analysis: a, flags: f = {}, warnings: w = [], source: doc } = source.result
    const p = (id) => prefix(source.id, id)
    const tag = { source_id: source.id, source_name: source.name }
    const blockIds = (item) => (item.source_blocks ?? []).map(p)
    analysis.features.push(...a.features.map((x) => ({ ...x, ...tag, id: p(x.id), source_blocks: blockIds(x) })))
    analysis.functional_requirements.push(...a.functional_requirements.map((x) => ({
      ...x, ...tag, id: p(x.id), feature_id: p(x.feature_id), source_blocks: blockIds(x),
      category: x.category ?? '', priority: x.priority ?? '',
    })))
    analysis.acceptance_criteria.push(...a.acceptance_criteria.map((x) => ({ ...x, ...tag, id: p(x.id), requirement_id: p(x.requirement_id), source_blocks: blockIds(x) })))
    analysis.ambiguities.push(...a.ambiguities.map((x) => ({ ...x, ...tag, id: p(x.id), related_ids: x.related_ids.map(p), source_blocks: blockIds(x) })))
    analysis.missing_information.push(...a.missing_information.map((x) => ({ ...x, ...tag, id: p(x.id), related_ids: x.related_ids.map(p) })))
    analysis.risks.push(...a.risks.map((x) => ({ ...x, ...tag, id: p(x.id), related_ids: x.related_ids.map(p) })))
    analysis.assumptions.push(...(a.assumptions ?? []).map((text) => `${source.name}: ${text}`))
    for (const [id, messages] of Object.entries(f)) flags[p(id)] = messages
    blocks.push(...(doc?.blocks ?? []).map((b) => ({ ...b, id: p(b.id), ref: `${source.name} · ${b.ref}` })))
    summaries.push({ ...tag, typeLabel: source.typeLabel, summary: a.document_summary, readiness: a.readiness, requirements: a.functional_requirements.length })
    warnings.push(...w.map((text) => `${source.name}: ${text}`))
  }
  return { analysis, flags, blocks, summaries, warnings }
}

/** Requirements with no criterion stated in their source. AI-suggested criteria do not count. */
export function missingCriteria(analysis) {
  const stated = new Set(analysis.acceptance_criteria.filter((c) => c.origin === 'document').map((c) => c.requirement_id))
  return analysis.functional_requirements.filter((r) => !stated.has(r.id))
}

export const EMPTY_FINDINGS = { duplicates: [], conflicts: [], dependencies: [] }

/** A duplicate is "potential" until you keep the two separate. */
export const isOpenDuplicate = (d, decisions) => decisions[d.id] !== 'separate'

/**
 * A requirement's status, from the findings and your decisions:
 * Conflict > Duplicate (you marked it) > Possible duplicate > Needs review > No findings.
 */
export function requirementStatus(req, { findings, decisions, flags, missing }) {
  const has = (list) => list.some((x) => x.a.id === req.id || x.b.id === req.id)
  if (has(findings.conflicts)) return 'Conflict'
  if (has(findings.duplicates.filter((d) => decisions[d.id] === 'duplicate'))) return 'Duplicate'
  if (has(findings.duplicates.filter((d) => !decisions[d.id]))) return 'Possible duplicate'
  if (flags[req.id]?.length || missing.has(req.id)) return 'Needs review'
  return 'No findings'
}

/** The five summary cards. */
export function summaryCounts({ analysis, findings, decisions, options }) {
  return {
    requirements: analysis.functional_requirements.length,
    features: analysis.features.length,
    duplicates: findings.duplicates.filter((d) => isOpenDuplicate(d, decisions)).length,
    conflicts: findings.conflicts.length,
    missingCriteria: options.missingCriteria ? missingCriteria(analysis).length : null,
  }
}

/** Everything the results show about one requirement, for its details drawer. */
export function relatedTo(id, { analysis, findings, scenarios }) {
  const touches = (x) => x.a.id === id || x.b.id === id
  return {
    criteria: analysis.acceptance_criteria.filter((c) => c.requirement_id === id),
    duplicates: findings.duplicates.filter(touches),
    conflicts: findings.conflicts.filter(touches),
    dependencies: findings.dependencies.filter((d) => d.from.id === id || d.to.id === id),
    gaps: [...analysis.ambiguities, ...analysis.missing_information].filter((g) => g.related_ids?.includes(id)),
    scenarios: scenarios.filter((s) => s.requirementRefs.includes(id)),
  }
}

/** The body for the comparison and the multi-source assessment: only what they need. */
export function comparisonPayload(consolidated, sources) {
  return {
    sources: sources.map((s) => ({ id: s.id, name: s.name })),
    requirements: consolidated.analysis.functional_requirements.map((r) => ({
      id: r.id, sourceId: r.source_id, title: r.title, description: r.description, sourceQuote: r.source_quote, sourceRef: r.source_ref,
    })),
  }
}

export const sourcesLabel = (sources) => (sources.length === 1 ? sources[0].name : `${sources.length} sources`)

/**
 * Test Case Generator input for selected requirements. When the assessment has scenarios
 * for them, those go along too, with approach, priority and human steps.
 */
export function requirementsHandoff({ consolidated, sources, selectedIds, scenarios, project }) {
  const fileName = sourcesLabel(sources)
  const chosen = scenarios.filter((s) => s.requirementRefs.some((ref) => selectedIds.includes(ref)))
  const withName = (h) => (h.error ? h : { ...h, featureName: project || h.featureName })
  if (chosen.length) {
    const handoff = scenarioHandoffInBatches({ fileName, analysis: consolidated.analysis, scenarios: chosen })
    return handoff.batches ? { ...handoff, batches: handoff.batches.map((b) => ({ ...b, handoff: withName(b.handoff) })) } : withName(handoff)
  }
  const build = (ids) => buildTestCaseHandoff({ fileName, analysis: consolidated.analysis, selectedIds: ids })
  const handoff = build(selectedIds)
  if (!handoff.tooLong) return withName(handoff)
  // Keep the analysis order, so each batch is a run of neighbouring requirements.
  const ordered = consolidated.analysis.functional_requirements.map((r) => r.id).filter((id) => selectedIds.includes(id))
  const batches = packBatches(ordered, build).map(({ items, handoff: h }) => ({ ids: items, handoff: withName(h) }))
  return { error: handoff.error, batches }
}

/** The traceability table as CSV. Formula-like cells are neutralized by csvCell. */
export function traceabilityToCsv(rows) {
  const header = ['ID', 'Requirement', 'Description', 'Category', 'Source Document', 'Source Reference', 'Priority', 'Status', 'Source Quote', 'Approach']
  const lines = rows.map((r) => [r.id, r.title, r.description, r.category, r.source_name, r.source_ref, r.priority, r.status, r.source_quote, r.approach ?? ''])
  return [header, ...lines].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

/** Markdown of the consolidated analysis, findings and your decisions. */
export function consolidatedToMarkdown({ project, sources, consolidated, findings, decisions, rows }) {
  const lines = [`# Requirement analysis${project ? `: ${project}` : ''}`, '', `Sources: ${sources.map((s) => `${s.id} ${s.name}`).join('; ')}`, '',
    'AI-generated draft. Nothing here has been tested or verified.', '', '## Requirements', '']
  for (const r of rows) lines.push(`- **${r.id}** ${r.title} (${r.category || 'no category'}, priority ${r.priority || 'not given'}, ${r.status}). Source: ${r.source_name} · ${r.source_ref}`)
  lines.push('', '## Duplicates', '')
  if (!findings.duplicates.length) lines.push('None found.')
  for (const d of findings.duplicates) lines.push(`- ${d.a.id} / ${d.b.id} (${d.similarity}): ${d.explanation} Decision: ${{ duplicate: 'marked as duplicate', separate: 'kept separate' }[decisions[d.id]] ?? 'not decided'}.`)
  lines.push('', '## Conflicts (need human review)', '')
  if (!findings.conflicts.length) lines.push('None found.')
  for (const c of findings.conflicts) lines.push(`- ${c.topic}: ${c.a.id} "${c.a.quote}" vs ${c.b.id} "${c.b.quote}". ${c.explanation}`)
  lines.push('', '## Dependencies', '')
  if (!findings.dependencies.length) lines.push('None found.')
  for (const d of findings.dependencies) lines.push(`- ${d.from.id} ${d.relation} ${d.to.id}: ${d.explanation}`)
  const missing = missingCriteria(consolidated.analysis)
  lines.push('', '## Missing acceptance criteria', '', missing.length ? missing.map((r) => `- ${r.id} ${r.title}`).join('\n') : 'None.')
  return `${lines.join('\n')}\n`
}
