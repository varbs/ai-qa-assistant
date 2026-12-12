import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { postJson } from '../../api/client.js'
import AutomationAssessment from './AutomationAssessment.jsx'
import { AnalyzerLayout } from './analyzerLayout.js'
import ResultActions from '../ResultActions.jsx'
import Icon from '../Icon.jsx'
import Tabs from '../Tabs.jsx'
import { documentAnalysisToMarkdown } from '../../utils/exporters.js'
import { buildTestCaseHandoff } from '../../utils/documentHandoff.js'
import { blockText } from '../../utils/documentFormat.js'

/**
 * Structured results of an analysis, for an uploaded document or pasted text:
 * summary cards, five tabs (with the Automation Assessment), source references,
 * requirement selection and actions.
 */
export default function DocumentAnalysisResult({ result, onGenerateTestCases, onAnalyzeAgain, analyzing }) {
  const { analysis, flags, warnings, meta, source: document } = result
  const [tab, setTab] = useState('overview')
  const [selected, setSelected] = useState([])
  const [handoffError, setHandoffError] = useState('')
  const [assessment, setAssessment] = useState({ status: 'idle', data: null, warnings: [], error: '', overrides: {}, selected: [] })
  const { inputHidden, setInputHidden } = useContext(AnalyzerLayout)

  // Leaving this result (a new analysis, or another input tab) brings the input back.
  useEffect(() => () => setInputHidden(false), [setInputHidden])

  // Runs once, the first time the tab opens; a failed run can be retried. Your analysis is never changed.
  async function runAssessment() {
    setAssessment((s) => ({ ...s, status: 'loading', error: '' }))
    try {
      const data = await postJson('/api/requirements/assess-automation', {
        fileName: document.fileName, blocks: document.blocks, analysis,
      }, { timeoutMs: 5 * 60 * 1000 })
      setAssessment({ status: 'done', data: data.assessment, warnings: data.warnings, error: '', overrides: {}, selected: [] })
    } catch (err) {
      setAssessment((s) => ({ ...s, status: 'error', error: err.message }))
    }
  }

  function changeTab(next) {
    setTab(next)
    setInputHidden(next === 'assessment')
    if (next === 'assessment' && assessment.status === 'idle') runAssessment()
  }

  // "View Original Requirement": opens the Requirements tab at that requirement (or criterion).
  function viewRequirement(id) {
    const target = /(^|-)AC-/.test(id) ? 'criteria' : 'requirements'
    changeTab(target)
    // After the drawer has closed and handed focus back, move it to the requirement.
    setTimeout(() => {
      const node = window.document.getElementById(`item-${id}`)
      node?.scrollIntoView({ block: 'center' })
      node?.focus()
    }, 50)
  }

  const blocksById = useMemo(() => new Map(document.blocks.map((b) => [b.id, b])), [document.blocks])
  const requirementIds = analysis.functional_requirements.map((r) => r.id)
  const pasted = document.mode === 'pasted'

  function toggle(ids, on) {
    setHandoffError('')
    setSelected((current) => (on ? [...new Set([...current, ...ids])] : current.filter((id) => !ids.includes(id))))
  }

  function generate() {
    const handoff = buildTestCaseHandoff({ fileName: document.fileName, analysis, selectedIds: selected })
    if (handoff.error) setHandoffError(handoff.error)
    else onGenerateTestCases?.(handoff)
  }

  const source = (item) => <SourceRef item={item} blocksById={blocksById} />
  const flagged = (id) => <Flags messages={flags[id]} />

  const suggested = analysis.acceptance_criteria.filter((c) => c.origin === 'ai_suggested').length
  const conflicts = analysis.ambiguities.filter((a) => a.type === 'conflict')
  const tabs = [
    { key: 'overview', label: 'Overview' },
    { key: 'requirements', label: 'Requirements', count: analysis.functional_requirements.length },
    { key: 'criteria', label: 'Acceptance Criteria', count: analysis.acceptance_criteria.length },
    { key: 'assessment', label: 'Automation Assessment', count: assessment.data?.scenarios.length },
    { key: 'gaps', label: 'Risks & Gaps', count: analysis.ambiguities.length + analysis.missing_information.length + analysis.risks.length },
  ]
  const panel = (key, children) => (
    <div role="tabpanel" id={`results-panel-${key}`} aria-labelledby={`results-tab-${key}`} hidden={tab !== key} className="card result-panel">
      {children}
    </div>
  )

  return (
    <div className="results doc-results">
      <p className="review-note">
        AI-generated draft from {pasted ? 'your pasted text' : <strong>{document.fileName}</strong>}. Labels show what
        came from {pasted ? 'your text' : 'the document'} and what the AI suggested. Check each finding against its source
        before using it. Nothing here has been tested or verified.
      </p>

      <div className="result-toolbar">
        <ResultActions
          baseName={pasted ? 'requirement-analysis' : 'document-analysis'}
          markdown={documentAnalysisToMarkdown(analysis, document.fileName)}
          data={{ fileName: document.fileName, analysis, flags }}
          copyLabel="Copy Results"
          markdownLabel="Export Analysis (.md)"
        />
        {onAnalyzeAgain && (
          <button type="button" className="btn" onClick={onAnalyzeAgain} disabled={analyzing}>
            {analyzing ? 'Analyzing…' : 'Analyze Again'}
          </button>
        )}
      </div>

      {warnings.length > 0 && (
        <div className="status status-warning">
          <strong>Check these before trusting the result:</strong>
          <ul>{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}

      <div className="metric-grid">
        <Metric label="Features identified" value={analysis.features.length} tone="blue" />
        <Metric label="Functional requirements" value={analysis.functional_requirements.length} tone="violet" />
        <Metric label="Acceptance criteria" value={analysis.acceptance_criteria.length}
          note={suggested ? `${suggested} AI-suggested` : `All from ${pasted ? 'your text' : 'the document'}`} tone="teal" />
        <Metric label="Ambiguities detected" value={analysis.ambiguities.length}
          note={`${analysis.missing_information.length} missing details`} tone="orange" />
      </div>

      <Tabs tabs={tabs} value={tab} onChange={changeTab} idPrefix="results" label="Analysis results" variant="line" />

      {panel('overview', <>
        <Overview analysis={analysis} conflicts={conflicts} onShowGaps={() => changeTab('gaps')} />
        <h3>Features</h3>
        <ItemList items={analysis.features} empty="No features were identified." render={(f) => (
          <>
            <ItemHead id={f.id} title={f.name}>{f.group && <span className="badge badge-blue">{f.group}</span>}{flagged(f.id)}</ItemHead>
            <p>{f.description}</p>
            {source(f)}
          </>
        )} />
      </>)}

      {panel('assessment', (
        <AutomationAssessment
          state={assessment}
          setState={setAssessment}
          onRun={runAssessment}
          analysis={analysis}
          fileName={document.fileName}
          onGenerateTestCases={onGenerateTestCases}
          onViewRequirement={viewRequirement}
          inputHidden={inputHidden}
          onToggleInput={() => setInputHidden(!inputHidden)}
        />
      ))}

      {panel('requirements', <>
        <RequirementSelection
          analysis={analysis}
          selected={selected}
          allIds={requirementIds}
          onToggle={toggle}
          renderSource={source}
          renderFlags={flagged}
        />
      </>)}

      {panel('criteria', <>
        <ItemList items={analysis.acceptance_criteria} anchor empty="No acceptance criteria were found." render={(c) => (
          <>
            <ItemHead id={c.id} title={c.requirement_id ? `For ${c.requirement_id}` : 'Not linked to a requirement'}>
              {c.origin === 'ai_suggested'
                ? <span className="badge badge-warn">AI-suggested · not in {pasted ? 'your text' : 'the document'}</span>
                : <span className="badge badge-good">From {pasted ? 'your text' : 'the document'}</span>}
              {flagged(c.id)}
            </ItemHead>
            {c.given || c.when || c.then ? (
              <dl className="gwt">
                {c.given && <><dt>Given</dt><dd>{c.given}</dd></>}
                {c.when && <><dt>When</dt><dd>{c.when}</dd></>}
                {c.then && <><dt>Then</dt><dd>{c.then}</dd></>}
              </dl>
            ) : <p>{c.text}</p>}
            {source(c)}
          </>
        )} />
      </>)}

      {panel('gaps', <>
        <h3>Risks</h3>
        <ItemList items={analysis.risks} empty="No risks were identified." render={(r) => (
          <>
            <ItemHead id={r.id} title={r.description}>
              <span className={`risk risk-${r.level.toLowerCase()}`}>{r.level}</span>{flagged(r.id)}
            </ItemHead>
            <p><span className="hint">Testing focus:</span> {r.testing_focus}</p>
            <Details>
              <p><span className="hint">Impact:</span> {r.impact}</p>
              {r.related_ids.length > 0 && <p className="hint">Related: {r.related_ids.join(', ')}</p>}
            </Details>
          </>
        )} />
        <h3>Ambiguities</h3>
        <ItemList items={analysis.ambiguities} empty="No ambiguities were found." render={(a) => (
          <>
            <ItemHead id={a.id} title={a.description}><span className="badge badge-warn">{a.type}</span>{flagged(a.id)}</ItemHead>
            <p className="ask"><Icon name="info" size={16} /> Ask: {a.suggested_question}</p>
            <Details>
              <p><span className="hint">Why it needs clarifying:</span> {a.why_clarification_needed}</p>
              {a.related_ids.length > 0 && <p className="hint">Related: {a.related_ids.join(', ')}</p>}
            </Details>
            {source(a)}
          </>
        )} />
        <h3>Missing information</h3>
        <p className="hint">Details a tester needs that the text does not give. These are open questions for the product owner, not defects.</p>
        <ItemList items={analysis.missing_information} empty="Nothing missing was found." render={(m) => (
          <>
            <ItemHead id={m.id} title={m.description}><span className="badge badge-blue">{m.category}</span>{flagged(m.id)}</ItemHead>
            <p className="ask"><Icon name="info" size={16} /> Ask: {m.suggested_question}</p>
            <Details>
              <p><span className="hint">Why it matters:</span> {m.why_it_matters}</p>
              {m.related_ids.length > 0 && <p className="hint">Related: {m.related_ids.join(', ')}</p>}
            </Details>
          </>
        )} />
      </>)}

      <div hidden={tab === 'assessment'} className="generate-bar" role="region" aria-label="Generate test cases">
        <span>
          <strong>{selected.length}</strong> of {requirementIds.length} requirements selected
        </span>
        {handoffError && <span className="counter-error" role="alert">{handoffError}</span>}
        <button type="button" className="btn btn-primary" disabled={selected.length === 0} onClick={generate}>
          <Icon name="generator" /> Generate Test Cases
        </button>
      </div>

      <p className="meta">
        Model: {meta.model} · Tokens: {meta.usage.inputTokens} in / {meta.usage.outputTokens} out
        {meta.estimatedCostUsd !== null && ` · Estimated cost: $${meta.estimatedCostUsd}`}
      </p>
    </div>
  )
}

export function Metric({ label, value, note, tone }) {
  return (
    <div className={`card metric tone-${tone}`}>
      <span className="metric-label">{label}</span>
      <span className="metric-value">{value}</span>
      {note && <span className="hint metric-note">{note}</span>}
    </div>
  )
}

export function Overview({ analysis, conflicts, onShowGaps }) {
  const summary = analysis.document_summary
  const readinessTone = { Ready: 'badge-good', 'Ready with questions': 'badge-warn', 'Not ready': 'badge-bad' }[analysis.readiness]
  return (
    <div className="overview">
      <div className="item-head">
        <h3>Summary</h3>
        <span className="badge badge-violet">AI summary</span>
        {analysis.readiness && <span className={`badge ${readinessTone}`}>{analysis.readiness}</span>}
      </div>
      {summary.title && <p><span className="hint">Title:</span> <strong>{summary.title}</strong></p>}
      <p><span className="hint">Purpose:</span> {summary.purpose}</p>
      <p>{summary.feature_overview}</p>
      {summary.key_functional_areas.length > 0 && (
        <div className="chip-row">
          {summary.key_functional_areas.map((area) => <span key={area} className="badge badge-blue">{area}</span>)}
        </div>
      )}

      {conflicts.length > 0 && (
        <div className="status status-warning">
          <strong>{conflicts.length} conflict{conflicts.length === 1 ? '' : 's'} found.</strong>{' '}
          {conflicts[0].description} The AI has not picked a side.{' '}
          <button type="button" className="link-btn" onClick={onShowGaps}>See Risks &amp; Gaps</button>
        </div>
      )}

      <div className="item-head">
        <h3>Assumptions made by the AI</h3>
        <span className="badge badge-warn">Not confirmed</span>
      </div>
      {analysis.assumptions?.length
        ? <ul className="assumptions">{analysis.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
        : <p className="empty">The AI made no assumptions.</p>}
    </div>
  )
}

// More about one finding, closed until you open it.
export function Details({ children }) {
  return (
    <details className="source">
      <summary>Details</summary>
      <div className="details-body">{children}</div>
    </details>
  )
}

// anchor: each item gets an id so "View Original Requirement" can jump to it.
export function ItemList({ items, render, empty, anchor }) {
  if (items.length === 0) return <p className="empty">{empty}</p>
  return (
    <ul className="item-list">
      {items.map((item) => <li key={item.id} className="item" {...(anchor && { id: `item-${item.id}`, tabIndex: -1 })}>{render(item)}</li>)}
    </ul>
  )
}

export function ItemHead({ id, title, children }) {
  return (
    <div className="item-head">
      <span className="item-id">{id}</span>
      <strong className="item-title">{title}</strong>
      {children}
    </div>
  )
}

export function Flags({ messages }) {
  if (!messages?.length) return null
  return (
    <span className="badge badge-bad" title={messages.join(' ')}>
      <Icon name="alert" size={13} /> Check
      <span className="visually-hidden">: {messages.join(' ')}</span>
    </span>
  )
}

// "Source: p.2 · Login". Opens to show the exact quote and the document text it came from.
export function SourceRef({ item, blocksById }) {
  const blocks = (item.source_blocks ?? []).map((id) => blocksById.get(id)).filter(Boolean)
  const label = item.source_ref || blocks.map((b) => b.ref).join('; ')
  if (!label && !item.source_quote) return <p className="source-none">No source: suggested by the AI</p>
  return (
    <details className="source">
      <summary>Source: {label || 'see quote'}</summary>
      {item.source_quote && <blockquote>{item.source_quote}</blockquote>}
      {blocks.map((block) => (
        <div key={block.id} className="source-block">
          <span className="block-ref">{block.id} · {block.ref}</span>
          <pre>{blockText(block)}</pre>
        </div>
      ))}
    </details>
  )
}

function SelectAll({ ids, selected, onToggle, label }) {
  const ref = useRef(null)
  const count = ids.filter((id) => selected.includes(id)).length
  const all = ids.length > 0 && count === ids.length
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = count > 0 && !all
  }, [count, all])
  return (
    <label className="check">
      <input ref={ref} type="checkbox" checked={all} disabled={ids.length === 0} onChange={(e) => onToggle(ids, e.target.checked)} />
      {label}
    </label>
  )
}

// Requirements grouped by feature, each with a checkbox, plus "select all".
function RequirementSelection({ analysis, selected, allIds, onToggle, renderSource, renderFlags }) {
  if (allIds.length === 0) return <p className="empty">No functional requirements were found.</p>

  const featureIds = new Set(analysis.features.map((f) => f.id))
  const groups = [
    ...analysis.features.map((f) => ({ key: f.id, title: `${f.id} ${f.name}`, items: analysis.functional_requirements.filter((r) => r.feature_id === f.id) })),
    { key: 'none', title: 'Not linked to a feature', items: analysis.functional_requirements.filter((r) => !featureIds.has(r.feature_id)) },
  ].filter((g) => g.items.length > 0)

  return (
    <div className="requirement-selection">
      <SelectAll ids={allIds} selected={selected} onToggle={onToggle} label={<strong>Select all requirements</strong>} />
      {groups.map((group) => (
        <fieldset key={group.key} className="requirement-group">
          <legend>
            <SelectAll ids={group.items.map((r) => r.id)} selected={selected} onToggle={onToggle} label={group.title} />
          </legend>
          <ul className="item-list">
            {group.items.map((r) => (
              <li key={r.id} className="item item-selectable" id={`item-${r.id}`} tabIndex={-1}>
                <input
                  type="checkbox"
                  id={`select-${r.id}`}
                  checked={selected.includes(r.id)}
                  onChange={(e) => onToggle([r.id], e.target.checked)}
                />
                <div>
                  <label htmlFor={`select-${r.id}`} className="item-head">
                    <span className="item-id">{r.id}</span>
                    <strong className="item-title">{r.title}</strong>
                    {renderFlags(r.id)}
                  </label>
                  <p>{r.description}</p>
                  {renderSource(r)}
                </div>
              </li>
            ))}
          </ul>
        </fieldset>
      ))}
    </div>
  )
}
