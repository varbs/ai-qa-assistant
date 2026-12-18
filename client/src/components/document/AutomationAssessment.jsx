import BatchPicker from './BatchPicker.jsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { download } from '../../utils/clipboard.js'
import { fileName as datedName } from '../../utils/exporters.js'
import {
  APPROACHES, RATINGS, EMPTY_FILTERS, withOverrides, assessmentCounts, filterScenarios,
  assessmentToCsv, scenarioHandoffInBatches, isOpportunity,
} from '../../utils/automationAssessment.js'

const APPROACH_ICON = { Automation: 'refresh', Manual: 'edit', Hybrid: 'link' }
const RATING_ICON = { High: '▲', Medium: '■', Low: '▼' }

/**
 * The Automation Assessment tab. The parent keeps `state` so it survives tab switches:
 * { status: idle | loading | error | done, data, warnings, error, overrides, selected }.
 */
export default function AutomationAssessment({
  state, setState, onRun, analysis, fileName, onGenerateTestCases, onViewRequirement, inputHidden, onToggleInput,
}) {
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [drawerId, setDrawerId] = useState(null)
  const opener = useRef(null) // the button that opened the drawer gets focus back when it closes

  function openDrawer(id, event) {
    opener.current = event.currentTarget
    setDrawerId(id)
  }
  function closeDrawer() {
    setDrawerId(null)
    setTimeout(() => opener.current?.focus(), 0)
  }
  const [exporting, setExporting] = useState(false)
  const [notice, setNotice] = useState('')
  const [batches, setBatches] = useState(null)

  const scenarios = useMemo(() => (state.data ? withOverrides(state.data.scenarios, state.overrides) : []), [state.data, state.overrides])
  const counts = assessmentCounts(scenarios)
  const visible = filterScenarios(scenarios, filters)
  const selected = state.selected
  const filtered = JSON.stringify(filters) !== JSON.stringify(EMPTY_FILTERS)

  const setOverride = (id, approach) => setState((s) => {
    const original = s.data.scenarios.find((x) => x.id === id)?.approach
    const overrides = { ...s.overrides }
    if (approach === original) delete overrides[id]; else overrides[id] = approach
    return { ...s, overrides }
  })
  const toggle = (ids, on) => setState((s) => ({
    ...s, selected: on ? [...new Set([...s.selected, ...ids])] : s.selected.filter((id) => !ids.includes(id)),
  }))

  function generate(ids) {
    const chosen = scenarios.filter((s) => ids.includes(s.id))
    const handoff = scenarioHandoffInBatches({ fileName, analysis, scenarios: chosen })
    setBatches(handoff.batches ? handoff : null)
    if (handoff.batches) setNotice('')
    else if (handoff.error) setNotice(handoff.error)
    else onGenerateTestCases?.(handoff)
  }

  async function exportCsv() {
    setExporting(true)
    await new Promise((resolve) => setTimeout(resolve, 0)) // lets "Exporting…" show first
    download(datedName('automation-assessment', 'csv'), assessmentToCsv(scenarios), 'text/csv')
    setExporting(false)
    setNotice(`Exported ${scenarios.length} scenarios${counts.adjusted ? `, including ${counts.adjusted} manual adjustment${counts.adjusted === 1 ? '' : 's'}` : ''}.`)
  }

  const header = (
    <div className="section-head assess-head">
      <div>
        <h2 className="card-title">Automation Assessment</h2>
        <p className="hint">Discover which test scenarios are best suited for automation, manual testing, or a combination of both.</p>
      </div>
      <div className="page-actions">
        {onToggleInput && (
          <button type="button" className="btn" onClick={onToggleInput} aria-pressed={!inputHidden}>
            {inputHidden ? 'Show input panel' : 'Hide input panel'}
          </button>
        )}
        {state.status === 'done' && (
          <>
            <button type="button" className="btn" onClick={exportCsv} disabled={exporting || scenarios.length === 0}>
              {exporting ? 'Exporting…' : 'Export CSV'}
            </button>
            {onGenerateTestCases && (
              <button type="button" className="btn btn-primary" onClick={() => generate(selected)} disabled={selected.length === 0}>
                Generate Selected Test Cases ({selected.length})
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )

  if (state.status === 'idle') {
    return <>{header}<div className="empty-state"><strong>No assessment yet</strong><p className="hint">Rate each scenario for approach and feasibility. This makes one AI call.</p><button type="button" className="btn btn-primary" onClick={onRun}>Assess automation</button></div></>
  }
  if (state.status === 'loading') {
    return (
      <>{header}
        <p className="loading" role="status">Evaluating requirements… Rating each scenario for approach and feasibility.</p>
        <div className="skeleton-grid" aria-hidden="true">{[0, 1, 2, 3].map((i) => <span key={i} className="skeleton skeleton-card" />)}</div>
        <div aria-hidden="true">{[0, 1, 2, 3, 4].map((i) => <span key={i} className="skeleton skeleton-row" />)}</div>
      </>
    )
  }
  if (state.status === 'error') {
    return (
      <>{header}
        <div className="status status-error" role="alert">
          <strong>Assessment failed</strong>
          <p>{state.error}</p>
          {!/analysis is kept/.test(state.error) && <p className="hint">Your analysis is kept.</p>}
          <button type="button" className="btn" onClick={onRun}>Try again</button>
        </div>
      </>
    )
  }
  if (scenarios.length === 0) {
    return <>{header}<div className="empty-state"><strong>No testable scenarios found</strong><p className="hint">Add expected behavior or acceptance criteria, then analyze again.</p></div></>
  }

  const drawer = scenarios.find((s) => s.id === drawerId)
  const visibleIds = visible.map((s) => s.id)

  return (
    <div className="assessment">
      {header}

      {state.warnings.length > 0 && (
        <div className="status status-warning">
          <strong>Check these before trusting the result:</strong>
          <ul>{state.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}
      {notice && <p className="status status-success" role="status">{notice}</p>}
      {batches && <BatchPicker key={batches.batches.map((b) => b.ids.join()).join('|')} result={batches} noun="scenarios" onSend={(h) => onGenerateTestCases?.(h)} onClose={() => setBatches(null)} />}

      <div className="metric-grid">
        <Metric label="Automation Recommended" value={counts.automation} tone="good" icon={APPROACH_ICON.Automation} />
        <Metric label="Manual Testing" value={counts.manual} tone="blue" icon={APPROACH_ICON.Manual} />
        <Metric label="Hybrid Testing" value={counts.hybrid} tone="orange" icon={APPROACH_ICON.Hybrid} />
        <Metric label="High-Priority Opportunities" value={counts.opportunities} tone="violet" icon="alert" note="High priority, not Manual" />
      </div>

      <div className="two-cards">
        <section className="card" aria-labelledby="assess-dist">
          <h3 id="assess-dist">Automation Feasibility Distribution</h3>
          <ul className="quality-bars">
            {RATINGS.map((r) => (
              <li key={r}>
                <div className="bar-head"><span>{RATING_ICON[r]} {r} feasibility</span><span className="hint">{counts.feasibility[r]} of {counts.total}</span></div>
                <div className={`bar bar-${r.toLowerCase()}`} role="meter" aria-label={`${r} feasibility`} aria-valuemin={0} aria-valuemax={counts.total} aria-valuenow={counts.feasibility[r]}>
                  <span style={{ width: `${(counts.feasibility[r] / counts.total) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
          {counts.needsInfo > 0 && <p className="hint"><Icon name="info" size={14} /> {counts.needsInfo} scenario{counts.needsInfo === 1 ? '' : 's'} need information before automating.</p>}
        </section>
        <section className="card" aria-labelledby="assess-summary">
          <div className="item-head"><h3 id="assess-summary">Strategy summary</h3><span className="badge badge-violet">AI-generated</span></div>
          <p>{state.data.strategySummary}</p>
          {counts.adjusted > 0 && <p className="hint">The counts include your {counts.adjusted} manual adjustment{counts.adjusted === 1 ? '' : 's'}; the summary is the AI&apos;s original.</p>}
        </section>
      </div>

      <section className="card" aria-labelledby="assess-table-title">
        <div className="section-head">
          <h3 id="assess-table-title">Scenarios</h3>
          <span className="hint">Showing {visible.length} of {scenarios.length}</span>
        </div>
        <div className="table-filters">
          <input className="input" type="search" aria-label="Search scenarios" placeholder="Search by ID, requirement or text"
            value={filters.query} onChange={(e) => setFilters((f) => ({ ...f, query: e.target.value }))} />
          {[['approach', 'All approaches', APPROACHES], ['feasibility', 'All feasibility', RATINGS], ['priority', 'All priorities', RATINGS]].map(([key, all, options]) => (
            <select key={key} className="input" aria-label={`Filter by ${key}`} value={filters[key]} onChange={(e) => setFilters((f) => ({ ...f, [key]: e.target.value }))}>
              <option value="All">{all}</option>
              {options.map((o) => <option key={o}>{o}</option>)}
            </select>
          ))}
          {filtered && <button type="button" className="btn" onClick={() => setFilters(EMPTY_FILTERS)}>Clear filters</button>}
        </div>

        {selected.length > 0 && (
          <div className="confirm-bar" role="region" aria-label="Selected scenarios">
            <span><strong>{selected.length}</strong> scenario{selected.length === 1 ? '' : 's'} selected: {selected.join(', ')}</span>
            <button type="button" className="btn btn-primary" onClick={() => generate(selected)}>Generate Selected Test Cases ({selected.length})</button>
            <button type="button" className="btn" onClick={() => toggle(selected, false)}>Clear selection</button>
          </div>
        )}

        <div className="table-wrap">
          <table className="table assess-table">
            <thead>
              <tr>
                <th scope="col"><SelectVisible ids={visibleIds} selected={selected} onToggle={toggle} /></th>
                <th scope="col">ID</th><th scope="col">Requirement</th><th scope="col">Test Scenario</th>
                <th scope="col">Approach</th><th scope="col">Feasibility</th><th scope="col">Priority</th><th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((s) => (
                <tr key={s.id} className={selected.includes(s.id) ? 'row-selected' : undefined}>
                  <td><input type="checkbox" aria-label={`Select ${s.id}`} checked={selected.includes(s.id)} onChange={(e) => toggle([s.id], e.target.checked)} /></td>
                  <td className="tc-id">{s.id}</td>
                  <td>{s.requirementRefs.join(', ') || <span className="hint">None</span>}</td>
                  <td>
                    {s.scenario}
                    <div className="chip-row">
                      {s.aiSuggested && <span className="badge badge-warn">AI-suggested</span>}
                      {s.missingInfo.length > 0 && <span className="badge badge-bad"><Icon name="info" size={13} /> Needs information</span>}
                      {isOpportunity(s) && <span className="badge badge-good">★ Opportunity</span>}
                    </div>
                  </td>
                  <td>
                    <select className={`input approach-select approach-${s.approach.toLowerCase()}`} aria-label={`Testing approach for ${s.id}`}
                      value={s.approach} onChange={(e) => setOverride(s.id, e.target.value)}>
                      {APPROACHES.map((a) => <option key={a}>{a}</option>)}
                    </select>
                    {s.adjusted && <span className="adjusted" title={`AI recommended ${s.aiApproach}`}>✎ Manually adjusted</span>}
                  </td>
                  <td><Rating value={s.feasibility} /></td>
                  <td><Rating value={s.priority} /></td>
                  <td className="row-actions">
                    <button type="button" className="btn btn-sm" onClick={(e) => openDrawer(s.id, e)}>Details</button>
                    {onGenerateTestCases && <button type="button" className="btn btn-sm" onClick={() => generate([s.id])}>Generate</button>}
                  </td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr><td colSpan={8} className="empty">No scenarios match these filters. <button type="button" className="link-btn" onClick={() => setFilters(EMPTY_FILTERS)}>Clear filters</button></td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {drawer && (
        <ScenarioDrawer scenario={drawer} onClose={closeDrawer}
          onRestore={() => setOverride(drawer.id, drawer.aiApproach)}
          onViewRequirement={(id) => { setDrawerId(null); onViewRequirement(id) }} />
      )}
    </div>
  )
}

function Metric({ label, value, note, tone, icon }) {
  return (
    <div className={`card metric tone-${tone}`}>
      <span className="metric-label"><Icon name={icon} size={14} /> {label}</span>
      <span className="metric-value">{value}</span>
      {note && <span className="hint metric-note">{note}</span>}
    </div>
  )
}

const APPROACH_TONE = { Automation: 'badge-good', Manual: 'badge-blue', Hybrid: 'badge-warn' }

// Automation green, Manual blue, Hybrid amber, always with an icon and the word.
export function ApproachBadge({ approach }) {
  return <span className={`badge ${APPROACH_TONE[approach]}`}><Icon name={APPROACH_ICON[approach]} size={13} /> {approach}</span>
}

export function Rating({ value }) {
  const tone = { High: 'badge-good', Medium: 'badge-warn', Low: 'badge-bad' }[value]
  return <span className={`badge ${tone}`}><span aria-hidden="true">{RATING_ICON[value]}</span> {value}</span>
}

function SelectVisible({ ids, selected, onToggle }) {
  const ref = useRef(null)
  const count = ids.filter((id) => selected.includes(id)).length
  const all = ids.length > 0 && count === ids.length
  useEffect(() => { if (ref.current) ref.current.indeterminate = count > 0 && !all }, [count, all])
  return <input ref={ref} type="checkbox" aria-label="Select all visible scenarios" checked={all} disabled={ids.length === 0} onChange={(e) => onToggle(ids, e.target.checked)} />
}

function ScenarioDrawer({ scenario: s, onClose, onRestore, onViewRequirement }) {
  const ref = useRef(null)
  useEffect(() => {
    const node = ref.current
    node?.showModal()
    return () => node?.close()
  }, [])
  const list = (label, items, empty) => (
    <div className="drawer-field">
      <dt>{label}</dt>
      <dd>{items.length ? <ul>{items.map((i) => <li key={i}>{i}</li>)}</ul> : <span className="hint">{empty}</span>}</dd>
    </div>
  )
  return (
    <dialog ref={ref} className="drawer" aria-labelledby="drawer-title" onCancel={onClose}>
      <div className="dialog-head">
        <h2 id="drawer-title" className="card-title">{s.id} · {s.scenario}</h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={16} /></button>
      </div>
      <div className="chip-row">
        <ApproachBadge approach={s.approach} />
        {s.adjusted && <span className="adjusted">✎ Manually adjusted · AI recommended {s.aiApproach}</span>}
        {s.aiSuggested ? <span className="badge badge-warn">AI-suggested, not stated in the document</span> : <span className="badge badge-good">From the document</span>}
      </div>
      {s.adjusted && <button type="button" className="btn btn-sm" onClick={onRestore}>Restore AI recommendation ({s.aiApproach})</button>}
      {s.missingInfo.length > 0 && (
        <div className="status status-warning"><strong>Needs information</strong><ul>{s.missingInfo.map((m) => <li key={m}>{m}</li>)}</ul></div>
      )}
      <dl className="drawer-fields">
        <div className="drawer-field"><dt>Requirement</dt><dd>
          {s.requirementRefs.length ? s.requirementRefs.map((ref) => (
            <button key={ref} type="button" className="link-btn" onClick={() => onViewRequirement(ref)}>View Original Requirement {ref}</button>
          )) : <span className="hint">Not linked to a stated requirement</span>}
        </dd></div>
        {s.sourceQuote && <div className="drawer-field"><dt>Source quote</dt><dd><blockquote>{s.sourceQuote}</blockquote></dd></div>}
        <div className="drawer-field"><dt>Feasibility</dt><dd><Rating value={s.feasibility} /></dd></div>
        <div className="drawer-field"><dt>Priority</dt><dd><Rating value={s.priority} /> {s.priorityReason}</dd></div>
        <div className="drawer-field"><dt>Automation level</dt><dd>{s.level}</dd></div>
        <div className="drawer-field"><dt>Reasoning</dt><dd>{s.reasoning}</dd></div>
        {list('Human intervention', s.humanIntervention, 'None needed')}
        {list('Preconditions', s.preconditions, 'None stated')}
        {list('Limitations', s.limitations, 'None noted')}
      </dl>
    </dialog>
  )
}
