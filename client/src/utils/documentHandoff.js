// Builds the Test Case Generator input from the requirements you selected in a
// document analysis. The ids and source references go along, so every generated
// test case can be traced back to the requirement, its criteria and the document.

export const GENERATOR_MAX_REQUIREMENT_CHARS = 10000
export const GENERATOR_MAX_CONTEXT_CHARS = 4000

function criterionLine(c) {
  const body = c.given || c.when || c.then
    ? [c.given && `Given ${c.given}`, c.when && `when ${c.when}`, c.then && `then ${c.then}`].filter(Boolean).join(', ')
    : c.text
  const origin = c.origin === 'ai_suggested' ? 'AI-suggested, NOT in the document' : 'from the document'
  const where = c.source_ref ? `, source: ${c.source_ref}` : ''
  return `- ${c.id} (${origin}${where}): ${body}`
}

/**
 * Returns { requirement, context, origin } for the Test Case Generator,
 * or { error } when nothing is selected or the text would be too long.
 */
export function buildTestCaseHandoff({ fileName, analysis, selectedIds }) {
  const selected = analysis.functional_requirements.filter((r) => selectedIds.includes(r.id))
  if (selected.length === 0) return { error: 'Select at least one requirement.' }

  const features = new Map(analysis.features.map((f) => [f.id, f]))
  const parts = selected.map((r) => {
    const feature = features.get(r.feature_id)
    const criteria = analysis.acceptance_criteria.filter((c) => c.requirement_id === r.id)
    return [
      `${r.id}: ${r.title}`,
      feature && `Feature: ${feature.id} ${feature.name}`,
      (r.source_name || r.source_ref) && `Source: ${[r.source_name, r.source_ref].filter(Boolean).join(' · ')}`,
      r.priority && `Priority: ${r.priority}`,
      r.description,
      r.source_quote && `Document text: "${r.source_quote}"`,
      criteria.length ? `Acceptance criteria:\n${criteria.map(criterionLine).join('\n')}` : 'Acceptance criteria: none stated in the document.',
    ].filter(Boolean).join('\n')
  })
  const requirement = `Requirements from "${fileName}":\n\n${parts.join('\n\n')}`

  const context = [
    `These requirements were extracted from "${fileName}" by the Requirement Analyzer.`,
    'Start each test case scenario with the requirement id it covers, for example "FR-1: ...".',
    'Criteria marked "AI-suggested, NOT in the document" are not confirmed. Any test case based on one must set needsClarification and say so.',
  ].join('\n')

  if (requirement.length > GENERATOR_MAX_REQUIREMENT_CHARS) {
    return { tooLong: true, error: `The selected requirements are too long for one generation (${requirement.length} of ${GENERATOR_MAX_REQUIREMENT_CHARS} characters). Select fewer requirements and generate in batches.` }
  }

  const criteria = analysis.acceptance_criteria.filter((c) => selectedIds.includes(c.requirement_id))
  const featureIds = [...new Set(selected.map((r) => r.feature_id).filter(Boolean))]
  // Where each id is in the source, so every generated case can show it.
  const sourceRefs = Object.fromEntries(
    [...selected, ...criteria].filter((item) => item.source_ref).map((item) => [item.id, [item.source_name, item.source_ref].filter(Boolean).join(' · ')]),
  )

  return {
    requirement,
    context,
    featureName: featureIds.map((id) => features.get(id)?.name).filter(Boolean).join(', '),
    origin: {
      fileName,
      requirementIds: selected.map((r) => r.id),
      featureIds,
      criteriaIds: criteria.map((c) => c.id),
      aiSuggestedCriteriaIds: criteria.filter((c) => c.origin === 'ai_suggested').map((c) => c.id),
      sourceRefs,
    },
  }
}

/**
 * Splits items into consecutive batches whose generator input fits, keeping their order.
 * build(items) returns a handoff or { error }. Returns [{ items, handoff }]. A single item
 * that is too long on its own gets a batch of its own, with the error in its handoff.
 */
export function packBatches(items, build) {
  const batches = []
  let current = []
  for (const item of items) {
    const next = [...current, item]
    if (current.length && build(next).error) {
      batches.push(current)
      current = [item]
    } else {
      current = next
    }
  }
  if (current.length) batches.push(current)
  return batches.map((batch) => ({ items: batch, handoff: build(batch) }))
}
