import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  consolidate, missingCriteria, requirementStatus, summaryCounts, usableSources, sourceFileProblem, extractionPreview,
  requirementsHandoff, traceabilityToCsv, relatedTo, EMPTY_FINDINGS, DEFAULT_OPTIONS,
} from '../src/utils/multiSource.js'
import { withOverrides } from '../src/utils/automationAssessment.js'
import { cloneDocumentAnalysis } from '../../server/tests/fixtures/sampleDocument.js'

const result = (analysis, blocks = [{ id: 'B1', type: 'heading', level: 1, text: 'Login', ref: 'Login' }]) => ({ analysis, flags: { 'FR-2': ['Check this'] }, warnings: ['One warning'], source: { blocks } })
const two = () => consolidate([
  { id: 'D1', name: 'Login spec.md', typeLabel: 'Markdown', result: result(cloneDocumentAnalysis()) },
  { id: 'D2', name: 'Rules.xlsx', typeLabel: 'Excel', result: result(cloneDocumentAnalysis()) },
])

test('sources are combined with unique, traceable ids', () => {
  const c = two()
  const ids = c.analysis.functional_requirements.map((r) => r.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.deepEqual(ids.slice(0, 2), ['D1-FR-1', 'D1-FR-2'])
  const r = c.analysis.functional_requirements.find((x) => x.id === 'D2-FR-1')
  assert.equal(r.source_name, 'Rules.xlsx')
  assert.equal(r.feature_id.startsWith('D2-'), true)
  assert.ok(c.analysis.acceptance_criteria.every((x) => !x.requirement_id || x.requirement_id.startsWith(x.source_id)))
  assert.deepEqual(c.flags['D2-FR-2'], ['Check this'])
  assert.equal(c.blocks[1].id, 'D2-B1')
  assert.equal(c.blocks[1].ref, 'Rules.xlsx · Login')
  assert.deepEqual(c.warnings, ['Login spec.md: One warning', 'Rules.xlsx: One warning'])
  assert.equal(c.summaries[1].requirements, cloneDocumentAnalysis().functional_requirements.length)
})

test('missing criteria counts only requirements with no stated criterion', () => {
  const c = two()
  const stated = new Set(c.analysis.acceptance_criteria.filter((x) => x.origin === 'document').map((x) => x.requirement_id))
  const expected = c.analysis.functional_requirements.filter((r) => !stated.has(r.id)).map((r) => r.id)
  assert.deepEqual(missingCriteria(c.analysis).map((r) => r.id), expected)
})

const side = (id) => ({ id, sourceId: id.split('-')[0], sourceName: 'x', sourceRef: 'y', quote: 'q' })
const findings = () => ({
  duplicates: [{ id: 'D1-FR-1~D2-FR-1', a: side('D1-FR-1'), b: side('D2-FR-1'), similarity: 'Very similar', explanation: '' }],
  conflicts: [{ id: 'CON-1', a: side('D1-FR-3'), b: side('D2-FR-3'), topic: 'Lockout', explanation: '', status: 'Needs Human Review' }],
  dependencies: [{ id: 'DEP-1', from: side('D1-FR-2'), to: side('D1-FR-1'), relation: 'requires', explanation: '' }],
})

test('status and summary counts follow the findings and your duplicate decisions', () => {
  const c = two()
  const f = findings()
  const ctx = (decisions) => ({ findings: f, decisions, flags: c.flags, missing: new Set() })
  const req = (id) => c.analysis.functional_requirements.find((r) => r.id === id)
  assert.equal(requirementStatus(req('D1-FR-3'), ctx({})), 'Conflict')
  assert.equal(requirementStatus(req('D1-FR-1'), ctx({})), 'Possible duplicate')
  assert.equal(requirementStatus(req('D1-FR-1'), ctx({ 'D1-FR-1~D2-FR-1': 'duplicate' })), 'Duplicate')
  assert.equal(requirementStatus(req('D1-FR-1'), ctx({ 'D1-FR-1~D2-FR-1': 'separate' })), 'No findings')
  assert.equal(requirementStatus(req('D2-FR-2'), ctx({})), 'Needs review', 'flagged by the validator')

  const base = { analysis: c.analysis, findings: f, options: DEFAULT_OPTIONS }
  const counts = summaryCounts({ ...base, decisions: {} })
  assert.deepEqual(counts, {
    requirements: c.analysis.functional_requirements.length, features: c.analysis.features.length,
    duplicates: 1, conflicts: 1, missingCriteria: missingCriteria(c.analysis).length,
  })
  assert.equal(summaryCounts({ ...base, decisions: { 'D1-FR-1~D2-FR-1': 'separate' } }).duplicates, 0, 'kept separate is no longer a potential duplicate')
  assert.equal(summaryCounts({ ...base, decisions: { 'D1-FR-1~D2-FR-1': 'duplicate' } }).duplicates, 1)
  assert.equal(summaryCounts({ ...base, findings: EMPTY_FINDINGS, decisions: {}, options: { ...DEFAULT_OPTIONS, missingCriteria: false } }).missingCriteria, null)
})

test('only extracted sources in scope are analyzed; failed and private ones never are', () => {
  const s = [
    { id: 'D1', status: 'extracted', use: true, document: {} },
    { id: 'D2', status: 'extracted', use: false, document: {} },
    { id: 'D3', status: 'failed', use: true },
    { id: 'D4', status: 'auth', use: true },
    { id: 'D5', status: 'processing', use: true },
    { id: 'D6', status: 'extracted', use: true, document: { tooLong: true } },
  ]
  assert.deepEqual(usableSources(s, 'all').map((x) => x.id), ['D1', 'D2'])
  assert.deepEqual(usableSources(s, 'selected').map((x) => x.id), ['D1'])
})

test('files are checked for type and size before upload', () => {
  assert.equal(sourceFileProblem({ name: 'a.xlsx', size: 10 }), '')
  assert.match(sourceFileProblem({ name: 'a.exe', size: 10 }), /not supported/)
  assert.match(sourceFileProblem({ name: 'a.pdf', size: 0 }), /empty/)
  assert.match(sourceFileProblem({ name: 'a.pdf', size: 11 * 1024 * 1024 }), /too large/)
})

test('the extraction preview uses only extracted text, never invented numbers', () => {
  const p = extractionPreview({ name: 'Rules.xlsx', document: { stats: { sheets: 2, pages: null, sections: 2 }, blocks: [
    { id: 'B1', type: 'heading', text: 'Rules', ref: 'Rules!A1:B3' },
    { id: 'B2', type: 'table', rows: [['ID', 'Rule'], ['R1', 'Refunds within 30 days']], ref: 'Rules!A2:B2' },
  ] } })
  assert.equal(p.title, 'Rules.xlsx')
  assert.equal(p.size, '2 sheet tabs')
  assert.match(p.opening, /Refunds within 30 days/)
  assert.deepEqual(p.references, ['Rules!A1:B3', 'Rules!A2:B2'])
})

test('the handoff carries ids, source and reference, priority, approach and human steps', () => {
  const c = two()
  c.analysis.functional_requirements.find((r) => r.id === 'D2-FR-1').priority = 'High'
  const sources = [{ id: 'D1', name: 'Login spec.md' }, { id: 'D2', name: 'Rules.xlsx' }]
  const plain = requirementsHandoff({ consolidated: c, sources, selectedIds: ['D2-FR-1'], scenarios: [], project: 'Checkout' })
  assert.match(plain.requirement, /D2-FR-1: /)
  assert.match(plain.requirement, /Source: Rules\.xlsx · /)
  assert.match(plain.requirement, /Priority: High/)
  assert.equal(plain.featureName, 'Checkout')
  assert.deepEqual(plain.origin.requirementIds, ['D2-FR-1'])
  assert.match(plain.origin.sourceRefs['D2-FR-1'], /^Rules\.xlsx · /)

  const scenarios = withOverrides([{ id: 'S-1', requirementRefs: ['D2-FR-1'], scenario: 'x', approach: 'Hybrid', priority: 'High', feasibility: 'Medium', level: 'UI', humanIntervention: ['Judge wording'], missingInfo: [], aiSuggested: false }], { 'S-1': 'Manual' })
  const withScenario = requirementsHandoff({ consolidated: c, sources, selectedIds: ['D2-FR-1'], scenarios, project: '' })
  assert.equal(withScenario.scenarios[0].approach, 'Manual', 'your override goes along')
  assert.deepEqual(withScenario.scenarios[0].humanIntervention, ['Judge wording'])
  assert.match(withScenario.requirement, /S-1 \(Manual, priority High/)
  assert.deepEqual(requirementsHandoff({ consolidated: c, sources, selectedIds: [], scenarios: [], project: '' }), { error: 'Select at least one requirement.' })
})

test('related findings and the traceability CSV, with formula cells neutralized', () => {
  const c = two()
  const rel = relatedTo('D1-FR-1', { analysis: c.analysis, findings: findings(), scenarios: [] })
  assert.equal(rel.duplicates.length, 1)
  assert.equal(rel.dependencies.length, 1)
  const csv = traceabilityToCsv([{ id: 'D1-FR-1', title: '=cmd()', description: '+1', category: '@x', source_name: 'a.pdf', source_ref: 'p.1', priority: 'High', status: 'Conflict', source_quote: '-2', approach: 'Hybrid' }])
  assert.match(csv.split('\r\n')[0], /^"ID","Requirement","Description","Category","Source Document","Source Reference","Priority","Status"/)
  assert.doesNotMatch(csv, /(^|,)"[=+@-]/m)
})

test('too many requirements for one generation come back as batches, in analysis order', () => {
  const c = two()
  const template = c.analysis.functional_requirements[0]
  c.analysis.functional_requirements = Array.from({ length: 30 }, (_, i) => ({ ...template, id: `FR-${i + 1}`, description: 'The order total includes tax and shipping. '.repeat(10) }))
  const sources = [{ id: 'D1', name: 'Toolshop.md' }]
  const ids = c.analysis.functional_requirements.map((r) => r.id)
  const out = requirementsHandoff({ consolidated: c, sources, selectedIds: [...ids].reverse(), scenarios: [], project: 'Toolshop' })
  assert.match(out.error, /too long for one generation/)
  assert.ok(out.batches.length > 1)
  assert.deepEqual(out.batches.flatMap((b) => b.ids), ids)
  for (const b of out.batches) {
    assert.ok(b.handoff.requirement.length <= 10000)
    assert.equal(b.handoff.featureName, 'Toolshop')
  }
})
