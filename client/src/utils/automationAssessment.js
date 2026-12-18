// Helpers for the Automation Assessment tab. Every count is worked out here from
// the scenarios (with your overrides), never taken from the AI's own numbers.

import { csvCell } from './exporters.js'
import { buildTestCaseHandoff, GENERATOR_MAX_REQUIREMENT_CHARS, packBatches } from './documentHandoff.js'

export const APPROACHES = ['Automation', 'Manual', 'Hybrid']
export const RATINGS = ['High', 'Medium', 'Low']
export const LEVELS = ['Unit', 'API', 'Integration', 'UI', 'Not Recommended']

/** Scenarios with your overrides applied. aiApproach keeps the AI's original value. */
export function withOverrides(scenarios, overrides) {
  return scenarios.map((s) => {
    const override = overrides[s.id]
    const adjusted = Boolean(override) && override !== s.approach
    return { ...s, aiApproach: s.approach, approach: adjusted ? override : s.approach, adjusted }
  })
}

/** "High-priority opportunities": High priority and not Manual. */
export const isOpportunity = (s) => s.priority === 'High' && s.approach !== 'Manual'

export function assessmentCounts(scenarios) {
  const count = (test) => scenarios.filter(test).length
  return {
    total: scenarios.length,
    automation: count((s) => s.approach === 'Automation'),
    manual: count((s) => s.approach === 'Manual'),
    hybrid: count((s) => s.approach === 'Hybrid'),
    opportunities: count(isOpportunity),
    feasibility: Object.fromEntries(RATINGS.map((r) => [r, count((s) => s.feasibility === r)])),
    needsInfo: count((s) => s.missingInfo.length > 0),
    adjusted: count((s) => s.adjusted),
  }
}

export const EMPTY_FILTERS = { approach: 'All', feasibility: 'All', priority: 'All', query: '' }

/** All filters work together. Search looks at the id, references and description. */
export function filterScenarios(scenarios, filters) {
  const query = filters.query.trim().toLowerCase()
  return scenarios.filter((s) =>
    (filters.approach === 'All' || s.approach === filters.approach)
    && (filters.feasibility === 'All' || s.feasibility === filters.feasibility)
    && (filters.priority === 'All' || s.priority === filters.priority)
    && (!query || [s.id, s.scenario, ...s.requirementRefs].join(' ').toLowerCase().includes(query)))
}

/** CSV with the AI's value and your override side by side. Formula-like cells are neutralized by csvCell. */
export function assessmentToCsv(scenarios) {
  const header = ['Scenario ID', 'Requirement', 'Test Scenario', 'Testing Approach', 'AI Recommended Approach',
    'Manually Adjusted', 'Feasibility', 'Priority', 'Priority Reason', 'Automation Level', 'Reasoning',
    'Human Intervention', 'Preconditions', 'Limitations', 'Missing Information', 'Source', 'Source Quote']
  const rows = scenarios.map((s) => [
    s.id, s.requirementRefs.join(', '), s.scenario, s.approach, s.aiApproach ?? s.approach, s.adjusted ? 'Yes' : 'No',
    s.feasibility, s.priority, s.priorityReason, s.level, s.reasoning,
    s.humanIntervention, s.preconditions, s.limitations, s.missingInfo,
    s.aiSuggested ? 'AI-suggested' : 'From the document', s.sourceQuote,
  ])
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

/**
 * Test Case Generator input for the chosen scenarios: the requirements they point at
 * (with criteria and sources, as from the Requirements tab), plus the scenarios
 * themselves, so each case keeps its approach, priority, feasibility and human steps.
 */
// Each scenario gets one or two detailed cases. More than this in one request makes the
// AI's answer too long to finish, so larger selections are sent in batches.
export const MAX_SCENARIOS_PER_GENERATION = 8

export function scenarioHandoff({ fileName, analysis, scenarios }) {
  if (scenarios.length === 0) return { error: 'Select at least one scenario.' }
  if (scenarios.length > MAX_SCENARIOS_PER_GENERATION) {
    return { tooLong: true, error: `Up to ${MAX_SCENARIOS_PER_GENERATION} scenarios fit in one generation, and ${scenarios.length} are selected.` }
  }
  const requirementIds = [...new Set(scenarios.flatMap((s) => s.requirementRefs.filter((ref) => analysis.functional_requirements.some((r) => r.id === ref))))]
  const base = requirementIds.length
    ? buildTestCaseHandoff({ fileName, analysis, selectedIds: requirementIds })
    : { requirement: `Scenarios from "${fileName}" (AI-suggested, not linked to a stated requirement).`, context: '', featureName: '', origin: { fileName, requirementIds: [], featureIds: [], criteriaIds: [], aiSuggestedCriteriaIds: [], sourceRefs: {} } }
  if (base.error) return base

  const lines = scenarios.map((s) => `- ${s.id} (${s.approach}, priority ${s.priority}, feasibility ${s.feasibility}, level ${s.level}${s.aiSuggested ? ', AI-suggested' : ''}): ${s.scenario}`)
  const requirement = `${base.requirement}\n\nScenarios from the Automation Assessment:\n${lines.join('\n')}`
  if (requirement.length > GENERATOR_MAX_REQUIREMENT_CHARS) {
    return { tooLong: true, error: `The selected scenarios are too long for one generation (${requirement.length} of ${GENERATOR_MAX_REQUIREMENT_CHARS} characters).` }
  }
  return {
    ...base,
    requirement,
    context: [base.context, 'Write test cases only for the scenarios listed. Hybrid cases keep automated checks and human validation separate.'].filter(Boolean).join('\n'),
    scenarios: scenarios.map((s) => ({
      id: s.id, scenario: s.scenario, requirementRefs: s.requirementRefs, approach: s.approach,
      priority: s.priority, feasibility: s.feasibility, level: s.level, humanIntervention: s.humanIntervention,
    })),
    origin: { ...base.origin, scenarioIds: scenarios.map((s) => s.id) },
  }
}

/**
 * Like scenarioHandoff, but when the scenarios are too long for one generation it returns
 * { error, batches: [{ ids, handoff }] }: consecutive groups that each fit, to send one at a time.
 */
export function scenarioHandoffInBatches({ fileName, analysis, scenarios }) {
  const handoff = scenarioHandoff({ fileName, analysis, scenarios })
  if (!handoff.tooLong) return handoff
  const batches = packBatches(scenarios, (batch) => scenarioHandoff({ fileName, analysis, scenarios: batch }))
    .map(({ items, handoff: h }) => ({ ids: items.map((s) => s.id), handoff: h }))
  return { error: handoff.error, batches }
}
