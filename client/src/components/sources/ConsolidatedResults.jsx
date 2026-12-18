import BatchPicker from '../document/BatchPicker.jsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import Tabs from '../Tabs.jsx'
import ResultActions from '../ResultActions.jsx'
import AutomationAssessment, { ApproachBadge, Rating } from '../document/AutomationAssessment.jsx'
import { Details, Flags, ItemHead, ItemList, SourceRef } from '../document/DocumentAnalysisResult.jsx'
import { withOverrides } from '../../utils/automationAssessment.js'
import {
  consolidatedToMarkdown, isOpenDuplicate, missingCriteria, relatedTo, requirementStatus, requirementsHandoff,
  sourcesLabel, summaryCounts, traceabilityToCsv,
} from '../../utils/multiSource.js'

// Each status has a symbol as well as a color.
const STATUS_STYLE = {
  Conflict: ['badge-bad', '⚠'],
  Duplicate: ['badge-neutral', '≡'],
  'Possible duplicate': ['badge-warn', '≈'],
  'Needs review': ['badge-warn', '?'],
  'No findings': ['badge-good', '✓'],
}
const PROGRESS = { waiting: ['○', 'Waiting'], analyzing: ['◐', 'Analyzing…'], done: ['✓', 'Analyzed'], failed: ['✕', 'Failed'] }

export function RequirementStatus({ status }) {
  const [tone, symbol] = STATUS_STYLE[status]
  return <span className={`badge ${tone}`}><span aria-hidden="true">{symbol}</span> {status}</span>
}

/** Screen 2: the consolidated results of every analyzed source. */
export default function ConsolidatedResults({ run, setRun, project, onRetryFindings, onRetryAssessment, onRetryAll, canRetryAll, onGenerateTestCases, focusTab }) {
  const [tab, setTab] = useState(focusTab?.tab ?? 'overview')
  const [seenFocus, setSeenFocus] = useState(focusTab?.id ?? null)
  // Another screen asked for a tab (the Automation Assessment entry in the sidebar).
  if (focusTab && focusTab.id !== seenFocus) {
    setSeenFocus(focusTab.id)
    setTab(focusTab.tab)
  }
  const [drawerId, setDrawerId] = useState(null)
  const [query, setQuery] = useState('')
  const [sourceFilter, setSourceFilter] = useState('All')
  const [statusFilter, setStatusFilter] = useState('All')
  const [notice, setNotice] = useState('')
  const [batches, setBatches] = useState(null)
  const opener = useRef(null)

  const busy = run.status === 'analyzing' || run.status === 'combining'
  const consolidated = run.consolidated
  const findings = run.findings.data
  const decisions = run.decisions
  const selected = run.selected ?? []
  const scenarios = useMemo(
    () => (run.assessment.data ? withOverrides(run.assessment.data.scenarios, run.assessment.overrides) : []),
    [run.assessment.data, run.assessment.overrides],
  )

  const rows = useMemo(() => {
    if (!consolidated) return []
    const missing = new Set(run.options.missingCriteria ? missingCriteria(consolidated.analysis).map((r) => r.id) : [])
    return consolidated.analysis.functional_requirements.map((r) => ({
      ...r,
      status: requirementStatus(r, { findings, decisions, flags: consolidated.flags, missing }),
      approach: [...new Set(scenarios.filter((s) => s.requirementRefs.includes(r.id)).map((s) => s.approach))].join(', '),
    }))
  }, [consolidated, findings, decisions, scenarios, run.options.missingCriteria])

  if (busy && !consolidated) return <Analyzing run={run} />
  if (run.status === 'failed') {
    return (
      <div className="card status status-error" role="alert">
        <strong>The analysis failed</strong>
        <p>No source could be analyzed. Your sources are kept.</p>
        <ul>{run.failed.map((f) => <li key={f.id}>{f.name}: {f.error}</li>)}</ul>
        <button type="button" className="btn" onClick={onRetryAll} disabled={!canRetryAll}>Try again</button>
      </div>
    )
  }

  const { analysis, flags, blocks, summaries } = consolidated
  const blocksById = new Map(blocks.map((b) => [b.id, b]))
  const counts = summaryCounts({ analysis, findings, decisions, options: run.options })
  const label = sourcesLabel(run.sources)
  const setAssessment = (next) => setRun((r) => ({ ...r, assessment: typeof next === 'function' ? next(r.assessment) : next }))
  const setDecision = (id, value) => setRun((r) => {
    const next = { ...r.decisions }
    if (value) next[id] = value; else delete next[id]
    return { ...r, decisions: next }
  })
  const toggle = (ids, on) => setRun((r) => {
    const current = r.selected ?? []
    return { ...r, selected: on ? [...new Set([...current, ...ids])] : current.filter((id) => !ids.includes(id)) }
  })

  function sendSelected() {
    const handoff = requirementsHandoff({ consolidated, sources: run.sources, selectedIds: selected, scenarios, project })
    setBatches(handoff.batches ? handoff : null)
    if (handoff.batches) setNotice('')
    else if (handoff.error) setNotice(handoff.error)
    else onGenerateTestCases?.(handoff)
  }

  function openRequirement(id, event) {
    if (event) opener.current = event.currentTarget
    setDrawerId(id)
  }
  function closeDrawer() {
    setDrawerId(null)
    setTimeout(() => opener.current?.focus(), 0)
  }
  function viewRequirement(id) {
    if (/(^|-)AC-/.test(id)) {
      setTab('criteria')
      setTimeout(() => { const node = document.getElementById(`item-${id}`); node?.scrollIntoView({ block: 'center' }); node?.focus() }, 50)
    } else {
      setTab('requirements')
      opener.current = null
      setTimeout(() => setDrawerId(id), 50)
    }
  }

  const query2 = query.trim().toLowerCase()
  const visibleRows = rows.filter((r) => (sourceFilter === 'All' || r.source_id === sourceFilter)
    && (statusFilter === 'All' || r.status === statusFilter)
    && (!query2 || [r.id, r.title, r.description, r.category, r.source_name, r.source_ref].join(' ').toLowerCase().includes(query2)))
  const missing = run.options.missingCriteria ? missingCriteria(analysis) : []

  const findingsCount = run.findings.status === 'done' ? findings.duplicates.length + findings.conflicts.length + findings.dependencies.length : undefined
  const tabs = [
    { key: 'overview', label: 'Overview' },
    { key: 'requirements', label: 'Requirements', count: analysis.functional_requirements.length },
    { key: 'criteria', label: 'Acceptance Criteria', count: analysis.acceptance_criteria.length },
    { key: 'findings', label: 'Cross-Document Findings', count: findingsCount },
    { key: 'assessment', label: 'Automation Assessment', count: run.assessment.data?.scenarios.length },
    { key: 'gaps', label: 'Risks & Gaps', count: analysis.ambiguities.length + analysis.missing_information.length + analysis.risks.length },
  ]
  const panel = (key, children) => (
    <div role="tabpanel" id={`multi-panel-${key}`} aria-labelledby={`multi-tab-${key}`} hidden={tab !== key} className="card result-panel">{children}</div>
  )
  const sourceBadge = (item) => <span className="badge badge-neutral" title={item.source_name}>{item.source_id} · {item.source_name}</span>
  const findingsPending = run.findings.status === 'loading'
  const cardValue = (value, off) => (off ? 'Off' : findingsPending ? '…' : run.findings.status === 'error' ? '—' : value)
  const compareOff = run.findings.status === 'off'

  return (
    <div className="results multi-results" aria-busy={busy}>
      <div className="section-head">
        <div>
          <h2 className="card-title">Consolidated results{project ? `: ${project}` : ''}</h2>
          <p className="hint">Consolidated from {run.sources.length} source{run.sources.length === 1 ? '' : 's'}: {run.sources.map((s) => s.name).join(', ')}.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-primary" disabled={selected.length === 0 || !onGenerateTestCases} onClick={sendSelected}>
            <Icon name="generator" /> Send to Test Case Generator ({selected.length})
          </button>
        </div>
      </div>
      <ResultActions
        baseName={project ? `requirement-analysis-${project.replace(/[^A-Za-z0-9-]+/g, '-').toLowerCase()}` : 'requirement-analysis'}
        markdown={consolidatedToMarkdown({ project, sources: run.sources, consolidated, findings, decisions, rows })}
        csv={traceabilityToCsv(rows)}
        data={{ project, sources: run.sources, analysis, flags, findings, duplicateDecisions: decisions, approachOverrides: run.assessment.overrides }}
        copyLabel="Copy Analysis"
        markdownLabel="Export Analysis (.md)"
      />
      <p className="review-note">AI-generated draft. Every requirement cites its source. Nothing here has been tested or verified.</p>
      {notice && <p className="status status-error" role="alert">{notice}</p>}
      {batches && <BatchPicker key={batches.batches.map((b) => b.ids.join()).join('|')} result={batches} noun={batches.batches[0].handoff.scenarios ? 'scenarios' : 'requirements'} onSend={(h) => onGenerateTestCases?.(h)} onClose={() => setBatches(null)} />}

      {run.failed?.length > 0 && (
        <div className="status status-warning" role="status">
          <strong>Partial result: {run.failed.length} source{run.failed.length === 1 ? '' : 's'} could not be analyzed.</strong>
          <ul>{run.failed.map((f) => <li key={f.id}>✕ {f.name}: {f.error}</li>)}</ul>
          <p className="hint">The results below come from the other sources.</p>
          <button type="button" className="btn" onClick={onRetryAll} disabled={busy}>Retry failed sources</button>
        </div>
      )}
      {consolidated.warnings.length + run.findings.warnings.length > 0 && (
        <details className="status status-warning">
          <summary><strong>{consolidated.warnings.length + run.findings.warnings.length} things to check before trusting the result</strong></summary>
          <ul>{[...consolidated.warnings, ...run.findings.warnings].map((w) => <li key={w}>{w}</li>)}</ul>
        </details>
      )}

      <div className="metric-grid metric-grid-5">
        <Metric label="Total Requirements" value={counts.requirements} tone="violet" icon="file" />
        <Metric label="Features Identified" value={counts.features} tone="blue" icon="dashboard" />
        <Metric label="Potential Duplicates" value={cardValue(counts.duplicates, compareOff || !run.options.duplicates)} tone="orange" icon="paste" />
        <Metric label="Potential Conflicts" value={cardValue(counts.conflicts, compareOff || !run.options.conflicts)} tone="bad" icon="alert" />
        <Metric label="Missing Criteria" value={counts.missingCriteria ?? 'Off'} tone="teal" icon="info" />
      </div>

      {analysis.functional_requirements.length === 0 ? (
        <div className="card empty-state">
          <strong>No requirements found</strong>
          <p className="hint">The sources were read, but the AI found no stated requirement in them. Check the extraction preview, add a source with requirements, then analyze again.</p>
        </div>
      ) : (
        <>
          <Tabs tabs={tabs} value={tab} onChange={setTab} idPrefix="multi" label="Consolidated results" variant="line" />

          {panel('overview', (
            <Overview summaries={summaries} sources={run.sources} conflicts={findings.conflicts} assumptions={analysis.assumptions}
              onShowFindings={() => setTab('findings')} />
          ))}

          {panel('requirements', <>
            <p className="hint">Select a requirement name to see its original source, related findings and assessment.</p>
            <div className="table-filters">
              <input className="input" type="search" aria-label="Search requirements" placeholder="Search by ID, text, category or source"
                value={query} onChange={(e) => setQuery(e.target.value)} />
              <select className="input" aria-label="Filter by source" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
                <option value="All">All sources</option>
                {run.sources.map((s) => <option key={s.id} value={s.id}>{s.id} · {s.name}</option>)}
              </select>
              <select className="input" aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="All">All statuses</option>
                {Object.keys(STATUS_STYLE).map((s) => <option key={s}>{s}</option>)}
              </select>
              <span className="hint">Showing {visibleRows.length} of {rows.length}</span>
            </div>
            <div className="table-wrap">
              <table className="table trace-table">
                <thead>
                  <tr>
                    <th scope="col"><SelectAll ids={visibleRows.map((r) => r.id)} selected={selected} onToggle={toggle} /></th>
                    <th scope="col">ID</th><th scope="col">Requirement</th><th scope="col">Category</th><th scope="col">Source document</th>
                    <th scope="col">Source reference</th><th scope="col">Priority</th><th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((r) => (
                    <tr key={r.id} className={selected.includes(r.id) ? 'row-selected' : undefined}>
                      <td><input type="checkbox" aria-label={`Select ${r.id}`} checked={selected.includes(r.id)} onChange={(e) => toggle([r.id], e.target.checked)} /></td>
                      <td className="tc-id">{r.id}</td>
                      <td>
                        <button type="button" className="link-btn row-title" onClick={(e) => openRequirement(r.id, e)}>{r.title}</button>
                        <Flags messages={flags[r.id]} />
                      </td>
                      <td>{r.category || <span className="hint">—</span>}</td>
                      <td>{r.source_name}</td>
                      <td>{r.source_ref || <span className="hint">—</span>}</td>
                      <td>{r.priority ? <Rating value={r.priority} /> : <span className="hint">Not given</span>}</td>
                      <td><RequirementStatus status={r.status} /></td>
                    </tr>
                  ))}
                  {visibleRows.length === 0 && <tr><td colSpan={8} className="empty">No requirements match these filters.</td></tr>}
                </tbody>
              </table>
            </div>
          </>)}

          {panel('criteria', <>
            {run.options.missingCriteria && (
              <section aria-labelledby="missing-title">
                <h3 id="missing-title">Missing criteria <span className="badge badge-warn">{missing.length}</span></h3>
                <p className="hint">Requirements with no pass or fail rule stated in their source. AI-suggested criteria do not count.</p>
                {missing.length === 0 ? <p className="empty">Every requirement has a stated criterion.</p> : (
                  <ul className="item-list">
                    {missing.map((r) => (
                      <li key={r.id} className="item">
                        <ItemHead id={r.id} title={r.title}><span className="badge badge-warn">? Missing</span>{sourceBadge(r)}</ItemHead>
                        <p className="ask"><Icon name="info" size={16} /> Ask the product owner: what must happen for {r.id} to pass?</p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
            <h3>Acceptance criteria</h3>
            <ItemList items={analysis.acceptance_criteria} anchor empty="No acceptance criteria were found." render={(c) => (
              <>
                <ItemHead id={c.id} title={c.requirement_id ? `For ${c.requirement_id}` : 'Not linked to a requirement'}>
                  {c.origin === 'ai_suggested' ? <span className="badge badge-warn">AI-suggested · not in the source</span> : <span className="badge badge-good">✓ From the source</span>}
                  {sourceBadge(c)}<Flags messages={flags[c.id]} />
                </ItemHead>
                {c.given || c.when || c.then ? (
                  <dl className="gwt">
                    {c.given && <><dt>Given</dt><dd>{c.given}</dd></>}
                    {c.when && <><dt>When</dt><dd>{c.when}</dd></>}
                    {c.then && <><dt>Then</dt><dd>{c.then}</dd></>}
                  </dl>
                ) : <p>{c.text}</p>}
                <SourceRef item={c} blocksById={blocksById} />
              </>
            )} />
          </>)}

          {panel('findings', (
            <Findings run={run} analysis={analysis} decisions={decisions} onDecide={setDecision} onRetry={onRetryFindings} onOpen={(id) => viewRequirement(id)} />
          ))}

          {panel('assessment', run.assessment.status === 'off' ? (
            <div className="empty-state">
              <strong>Automation assessment is switched off</strong>
              <p className="hint">It was off in the analysis configuration. You can run it now; it makes one AI call.</p>
              <button type="button" className="btn btn-primary" onClick={onRetryAssessment}>Assess automation</button>
            </div>
          ) : (
            <AutomationAssessment state={run.assessment} setState={setAssessment} onRun={onRetryAssessment} analysis={analysis}
              fileName={label} onGenerateTestCases={onGenerateTestCases} onViewRequirement={viewRequirement} />
          ))}

          {panel('gaps', <>
            <h3>Risks</h3>
            <ItemList items={analysis.risks} empty="No risks were identified." render={(r) => (
              <>
                <ItemHead id={r.id} title={r.description}><span className={`risk risk-${r.level.toLowerCase()}`}>{r.level}</span>{sourceBadge(r)}</ItemHead>
                <p><span className="hint">Testing focus:</span> {r.testing_focus}</p>
                <Details><p><span className="hint">Impact:</span> {r.impact}</p>{r.related_ids.length > 0 && <p className="hint">Related: {r.related_ids.join(', ')}</p>}</Details>
              </>
            )} />
            <h3>Ambiguities</h3>
            <ItemList items={analysis.ambiguities} empty="No ambiguities were found." render={(a) => (
              <>
                <ItemHead id={a.id} title={a.description}><span className="badge badge-warn">{a.type}</span>{sourceBadge(a)}</ItemHead>
                <p className="ask"><Icon name="info" size={16} /> Ask: {a.suggested_question}</p>
                <SourceRef item={a} blocksById={blocksById} />
              </>
            )} />
            <h3>Missing information</h3>
            <p className="hint">Open questions for the product owner, not defects.</p>
            <ItemList items={analysis.missing_information} empty="Nothing missing was found." render={(m) => (
              <>
                <ItemHead id={m.id} title={m.description}><span className="badge badge-blue">{m.category}</span>{sourceBadge(m)}</ItemHead>
                <p className="ask"><Icon name="info" size={16} /> Ask: {m.suggested_question}</p>
              </>
            )} />
          </>)}
        </>
      )}

      {drawerId && rows.some((r) => r.id === drawerId) && (
        <RequirementDrawer
          req={rows.find((r) => r.id === drawerId)}
          related={relatedTo(drawerId, { analysis, findings, scenarios })}
          flags={flags[drawerId]}
          blocksById={blocksById}
          selected={selected.includes(drawerId)}
          onSelect={(on) => toggle([drawerId], on)}
          onClose={closeDrawer}
          assessmentStatus={run.assessment.status}
        />
      )}
    </div>
  )
}

function Metric({ label, value, tone, icon }) {
  return (
    <div className={`card metric tone-${tone}`}>
      <span className="metric-label"><Icon name={icon} size={14} /> {label}</span>
      <span className="metric-value">{value}</span>
    </div>
  )
}

function SelectAll({ ids, selected, onToggle }) {
  const ref = useRef(null)
  const count = ids.filter((id) => selected.includes(id)).length
  const all = ids.length > 0 && count === ids.length
  useEffect(() => { if (ref.current) ref.current.indeterminate = count > 0 && !all }, [count, all])
  return <input ref={ref} type="checkbox" aria-label="Select all visible requirements" checked={all} disabled={ids.length === 0} onChange={(e) => onToggle(ids, e.target.checked)} />
}

// While the sources are analyzed: real per-source progress, then skeletons.
function Analyzing({ run }) {
  return (
    <div className="results" aria-busy="true">
      <p className="loading" role="status">Analyzing {run.sources.length} source{run.sources.length === 1 ? '' : 's'}. Each one usually takes 20 to 60 seconds.</p>
      <ul className="progress-list">
        {run.sources.map((s) => {
          const [symbol, text] = PROGRESS[run.progress[s.id]] ?? PROGRESS.waiting
          return <li key={s.id}><span aria-hidden="true">{symbol}</span> {s.name} <span className="hint">{text}</span></li>
        })}
      </ul>
      <div className="skeleton-grid" aria-hidden="true">{[0, 1, 2, 3, 4].map((i) => <span key={i} className="skeleton skeleton-card" />)}</div>
      <div aria-hidden="true">{[0, 1, 2, 3, 4, 5].map((i) => <span key={i} className="skeleton skeleton-row" />)}</div>
    </div>
  )
}

function Overview({ summaries, sources, conflicts, assumptions, onShowFindings }) {
  const byType = sources.reduce((acc, s) => ({ ...acc, [s.typeLabel]: (acc[s.typeLabel] ?? 0) + 1 }), {})
  const areas = [...new Set(summaries.flatMap((s) => s.summary.key_functional_areas))]
  return (
    <div className="overview">
      <div className="item-head"><h3>Consolidated summary</h3><span className="badge badge-violet">AI-generated</span></div>
      <p><span className="hint">Sources:</span> {sources.length} ({Object.entries(byType).map(([type, n]) => `${n} ${type}`).join(', ')})</p>
      {areas.length > 0 && <div className="chip-row" aria-label="Key areas">{areas.map((a) => <span key={a} className="badge badge-blue">{a}</span>)}</div>}
      {conflicts.length > 0 && (
        <div className="status status-warning">
          <strong>⚠ {conflicts.length} conflict{conflicts.length === 1 ? '' : 's'} need{conflicts.length === 1 ? 's' : ''} human review.</strong> The AI does not pick a side.{' '}
          <button type="button" className="link-btn" onClick={onShowFindings}>See Cross-Document Findings</button>
        </div>
      )}
      <ul className="item-list">
        {summaries.map((s) => (
          <li key={s.source_id} className="item">
            <ItemHead id={s.source_id} title={s.summary.title || s.source_name}>
              <span className="badge badge-neutral">{s.typeLabel}</span>
              {s.readiness && <span className="badge badge-blue">{s.readiness}</span>}
              <span className="hint">{s.requirements} requirement{s.requirements === 1 ? '' : 's'}</span>
            </ItemHead>
            <p className="hint">{s.source_name}</p>
            <p><span className="hint">Purpose:</span> {s.summary.purpose}</p>
          </li>
        ))}
      </ul>
      <div className="item-head"><h3>Assumptions made by the AI</h3><span className="badge badge-warn">Not confirmed</span></div>
      {assumptions.length ? <ul className="assumptions">{assumptions.map((a) => <li key={a}>{a}</li>)}</ul> : <p className="empty">The AI made no assumptions.</p>}
    </div>
  )
}

function Side({ side, analysis }) {
  const req = analysis.functional_requirements.find((r) => r.id === side.id)
  return (
    <div className="finding-side">
      <span className="hint">{side.sourceName} · {side.sourceRef || 'no reference'}</span>
      <strong>{side.id}{req ? ` · ${req.title}` : ''}</strong>
      <blockquote>{side.quote}</blockquote>
    </div>
  )
}

const DECISION_TEXT = { duplicate: 'Marked as duplicate', separate: 'Kept separate' }

function Findings({ run, analysis, decisions, onDecide, onRetry, onOpen }) {
  const { status, error } = run.findings
  const { duplicates, conflicts, dependencies } = run.findings.data
  const title = (id) => analysis.functional_requirements.find((r) => r.id === id)?.title ?? ''
  if (status === 'off') return <div className="empty-state"><strong>Not run</strong><p className="hint">Duplicate, conflict and dependency detection were switched off in the analysis configuration.</p></div>
  if (status === 'loading') return <><p className="loading" role="status">Comparing requirements across sources…</p><div aria-hidden="true">{[0, 1, 2].map((i) => <span key={i} className="skeleton skeleton-card" />)}</div></>
  if (status === 'error') {
    return (
      <div className="status status-error" role="alert">
        <strong>Comparison failed</strong><p>{error}</p>
        <button type="button" className="btn" onClick={onRetry}>Try again</button>
      </div>
    )
  }
  const opts = run.options
  const open = duplicates.filter((d) => isOpenDuplicate(d, decisions)).length
  return (
    <div className="findings">
      <p className="hint">AI-detected findings. {opts.crossDocument ? 'Requirements were compared across all sources.' : 'Cross-document analysis was off, so only requirements within the same source were compared.'}</p>

      <section aria-labelledby="dup-title">
        <h3 id="dup-title">Duplicate requirements <span className="badge badge-warn">{open} open</span></h3>
        {!opts.duplicates ? <p className="empty">Duplicate detection was off.</p> : duplicates.length === 0 ? <p className="empty">No duplicates found.</p> : duplicates.map((d) => (
          <article key={d.id} className="card finding" aria-label={`Possible duplicate: ${d.a.id} and ${d.b.id}`}>
            <div className="item-head">
              <span className="badge badge-warn">≈ {d.similarity}</span>
              {decisions[d.id] && <span className="badge badge-neutral" role="status">✓ {DECISION_TEXT[decisions[d.id]]}</span>}
            </div>
            <div className="finding-pair"><Side side={d.a} analysis={analysis} /><Side side={d.b} analysis={analysis} /></div>
            <p>{d.explanation}</p>
            <div className="form-actions">
              <button type="button" className="btn" aria-pressed={decisions[d.id] === 'duplicate'} onClick={() => onDecide(d.id, 'duplicate')}>Mark as duplicate</button>
              <button type="button" className="btn" aria-pressed={decisions[d.id] === 'separate'} onClick={() => onDecide(d.id, 'separate')}>Keep separate</button>
              {decisions[d.id] && <button type="button" className="link-btn" onClick={() => onDecide(d.id, null)}>Undo decision</button>}
            </div>
          </article>
        ))}
      </section>

      <section aria-labelledby="con-title">
        <h3 id="con-title">Potential conflicts <span className="badge badge-bad">{conflicts.length}</span></h3>
        {!opts.conflicts ? <p className="empty">Conflict detection was off.</p> : conflicts.length === 0 ? <p className="empty">No conflicts found.</p> : conflicts.map((c) => (
          <article key={c.id} className="card finding finding-conflict" aria-label={`Conflict: ${c.topic}`}>
            <div className="item-head"><strong>{c.topic}</strong><span className="badge badge-bad">⚠ {c.status}</span></div>
            <div className="finding-pair"><Side side={c.a} analysis={analysis} /><Side side={c.b} analysis={analysis} /></div>
            <p>{c.explanation}</p>
            <p className="hint">The AI does not pick a side. Decide with the product owner.</p>
          </article>
        ))}
      </section>

      <section aria-labelledby="dep-title">
        <h3 id="dep-title">Dependencies <span className="badge badge-blue">{dependencies.length}</span></h3>
        {!opts.dependencies ? <p className="empty">Dependency identification was off.</p> : dependencies.length === 0 ? <p className="empty">No dependencies found.</p> : (
          <ul className="dependency-list">
            {dependencies.map((d) => (
              <li key={d.id} className="dependency">
                <button type="button" className="dep-node" onClick={() => onOpen(d.from.id)}><span className="item-id">{d.from.id}</span> {title(d.from.id)}</button>
                <span className="dep-link"><span aria-hidden="true">→</span> {d.relation} <span aria-hidden="true">→</span></span>
                <button type="button" className="dep-node" onClick={() => onOpen(d.to.id)}><span className="item-id">{d.to.id}</span> {title(d.to.id)}</button>
                <p className="hint dep-why">{d.explanation}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function RequirementDrawer({ req, related, flags, blocksById, selected, onSelect, onClose, assessmentStatus }) {
  const ref = useRef(null)
  useEffect(() => {
    const node = ref.current
    node?.showModal()
    return () => node?.close()
  }, [])
  return (
    <dialog ref={ref} className="drawer" aria-labelledby="req-drawer-title" onCancel={onClose}>
      <div className="dialog-head">
        <h2 id="req-drawer-title" className="card-title">{req.id} · {req.title}</h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={16} /></button>
      </div>
      <div className="chip-row">
        <RequirementStatus status={req.status} />
        {req.priority && <Rating value={req.priority} />}
        {req.category && <span className="badge badge-blue">{req.category}</span>}
      </div>
      <label className="check-label"><input type="checkbox" checked={selected} onChange={(e) => onSelect(e.target.checked)} /> Select for the Test Case Generator</label>
      {flags?.length > 0 && <div className="status status-warning"><ul>{flags.map((f) => <li key={f}>{f}</li>)}</ul></div>}
      <dl className="drawer-fields">
        <div className="drawer-field"><dt>Description</dt><dd>{req.description}</dd></div>
        <div className="drawer-field"><dt>Source</dt><dd>{req.source_name} · {req.source_ref || 'no reference'}</dd></div>
        <div className="drawer-field"><dt>Original source quote</dt><dd>{req.source_quote ? <blockquote>{req.source_quote}</blockquote> : <span className="hint">No quote</span>}<SourceRef item={req} blocksById={blocksById} /></dd></div>
        <div className="drawer-field"><dt>Acceptance criteria</dt><dd>
          {related.criteria.length ? <ul>{related.criteria.map((c) => <li key={c.id}>{c.id}{c.origin === 'ai_suggested' ? ' (AI-suggested)' : ''}: {c.text || [c.given, c.when, c.then].filter(Boolean).join(' / ')}</li>)}</ul> : <span className="hint">None stated</span>}
        </dd></div>
        <div className="drawer-field"><dt>Related findings</dt><dd>
          {related.duplicates.length + related.conflicts.length + related.dependencies.length + related.gaps.length === 0 ? <span className="hint">None</span> : (
            <ul>
              {related.conflicts.map((c) => <li key={c.id}>⚠ Conflict ({c.topic}) with {c.a.id === req.id ? c.b.id : c.a.id}: needs human review</li>)}
              {related.duplicates.map((d) => <li key={d.id}>≈ {d.similarity} to {d.a.id === req.id ? d.b.id : d.a.id}</li>)}
              {related.dependencies.map((d) => <li key={d.id}>{d.from.id === req.id ? `${d.relation} ${d.to.id}` : `${d.from.id} ${d.relation} this`}</li>)}
              {related.gaps.map((g) => <li key={g.id}>? {g.id}: {g.description}</li>)}
            </ul>
          )}
        </dd></div>
        <div className="drawer-field"><dt>Automation assessment</dt><dd>
          {related.scenarios.length ? related.scenarios.map((s) => (
            <div key={s.id} className="drawer-scenario">
              <div className="chip-row"><strong>{s.id}</strong> <ApproachBadge approach={s.approach} />{s.adjusted && <span className="adjusted">✎ Manually adjusted</span>}<span className="hint">Feasibility</span> <Rating value={s.feasibility} /><span className="hint">Level: {s.level}</span></div>
              <p>{s.scenario}</p>
              <p><span className="hint">AI reasoning:</span> {s.reasoning}</p>
              <p><span className="hint">Human intervention:</span> {s.humanIntervention.join('; ') || 'None'}</p>
            </div>
          )) : <span className="hint">{assessmentStatus === 'off' ? 'The assessment was switched off.' : assessmentStatus === 'done' ? 'No scenario covers this requirement.' : 'Not available yet.'}</span>}
        </dd></div>
      </dl>
    </dialog>
  )
}
