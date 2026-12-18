import { useState } from 'react'
import Icon from '../Icon.jsx'
import Tabs from '../Tabs.jsx'
import ResultActions from '../ResultActions.jsx'
import AutomationAssessment from '../document/AutomationAssessment.jsx'
import { ItemHead, ItemList, Metric } from '../document/DocumentAnalysisResult.jsx'
import { withOverrides } from '../../utils/automationAssessment.js'
import { requirementsHandoff, sourcesLabel } from '../../utils/multiSource.js'
import { CROSS_STATUS, crossToMarkdown, liveSummary } from '../../utils/liveUrls.js'
import { CrossStatus, UrlStatus } from './UrlStatus.jsx'
import { ScreenshotDialog } from './LiveInspection.jsx'
import BatchPicker from '../document/BatchPicker.jsx'

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'requirements', label: 'Requirements' },
  { key: 'urls', label: 'URL Inspection' },
  { key: 'cross', label: 'Cross-Reference' },
  { key: 'assessment', label: 'Automation Assessment' },
  { key: 'gaps', label: 'Risks & Gaps' },
]

/** Screen 3: requirements, inspected pages and how they compare. */
export default function LiveResults({ project, run, setRun, liveRun, urls, cross, onRunCross, onRetryAssessment, onAnalyze, onGenerateTestCases }) {
  const [tab, setTab] = useState('overview')
  const [filter, setFilter] = useState('All')
  const [shot, setShot] = useState(null)
  const [selected, setSelected] = useState([])
  const [notice, setNotice] = useState('')
  const [batches, setBatches] = useState(null)

  const consolidated = run?.consolidated
  const analysis = consolidated?.analysis
  const names = new Map((run?.sources ?? []).map((s) => [s.id, s.name]))
  const requirements = consolidated ? consolidated.analysis.functional_requirements.map((r) => ({ ...r, sourceName: names.get(r.source_id) ?? '' })) : []
  const byReq = new Map((cross.data?.results ?? []).map((r) => [r.requirementId, r]))
  const pagesById = new Map((liveRun?.pages ?? []).map((p) => [p.id, p]))
  const counts = liveSummary({ requirementsCount: requirements.length, urls, cross: cross.data })
  const scenarios = run?.assessment?.data ? withOverrides(run.assessment.data.scenarios, run.assessment.overrides) : []
  const rows = (cross.data?.results ?? []).filter((r) => filter === 'All' || r.status === filter)
  const analyzing = run && ['analyzing', 'combining'].includes(run.status)

  const setAssessment = (next) => setRun((r) => ({ ...r, assessment: typeof next === 'function' ? next(r.assessment) : next }))
  function send(ids) {
    const handoff = requirementsHandoff({ consolidated, sources: run.sources, selectedIds: ids, scenarios, project })
    setBatches(handoff.batches ? handoff : null)
    if (handoff.batches) setNotice('')
    else if (handoff.error) setNotice(handoff.error)
    else onGenerateTestCases?.(handoff)
  }
  function openShot(pageId) {
    const page = pagesById.get(pageId)
    if (page?.screenshotId) setShot(page)
  }

  const panel = (key, children) => (
    <div role="tabpanel" id={`live-panel-${key}`} aria-labelledby={`live-tab-${key}`} hidden={tab !== key} tabIndex={0}>{tab === key && children}</div>
  )

  const crossState = (
    <>
      {cross.status === 'loading' && <p className="status status-info" role="status"><span className="spinner" aria-hidden="true" /> Comparing requirements with the inspected pages (one AI call)…</p>}
      {cross.status === 'error' && (
        <div className="status status-error" role="alert">
          <strong>The cross-reference failed</strong>
          <p>{cross.error}</p>
          <button type="button" className="btn" onClick={onRunCross}>Try again</button>
        </div>
      )}
      {cross.status === 'waiting' && <p className="status status-info">{cross.error}</p>}
    </>
  )

  return (
    <div className="live-results">
      <div className="result-toolbar">
        <p className="hint">Sources: {run?.sources?.length ?? 0} document{run?.sources?.length === 1 ? '' : 's'} and {counts.inspected} inspected URL{counts.inspected === 1 ? '' : 's'}.{urls.some((u) => u.status === 'Failed') && ' A failed URL did not stop the analysis.'}</p>
        <div className="result-toolbar-right">
          {cross.data && <ResultActions baseName={`${project || 'live'}-cross-reference`} markdown={crossToMarkdown({ project, cross: cross.data, requirements, urls })} data={{ urls, cross: cross.data }} copyLabel="Copy" markdownLabel="Export Analysis" />}
          <button type="button" className="btn btn-primary" disabled={!consolidated || requirements.length === 0 || !onGenerateTestCases} onClick={() => send(selected.length ? selected : requirements.map((r) => r.id))}>
            Send {selected.length ? `${selected.length} selected` : 'all'} to Test Case Generator
          </button>
        </div>
      </div>
      {notice && <p className="status status-warning" role="status">{notice}</p>}
      {batches && <BatchPicker key={batches.batches.map((b) => b.ids.join()).join('|')} result={batches} noun={batches.batches[0].handoff.scenarios ? 'scenarios' : 'requirements'} onSend={(h) => onGenerateTestCases?.(h)} onClose={() => setBatches(null)} />}

      <div className="metric-grid live-metrics">
        <Metric label="Total requirements" value={consolidated ? counts.requirements : '—'} tone="blue" />
        <Metric label="URLs detected" value={counts.detected} tone="teal" />
        <Metric label="URLs successfully inspected" value={counts.inspected} tone="good" />
        <Metric label="Requirements with UI evidence" value={cross.data ? counts.withEvidence : '—'} tone="violet" />
        <Metric label="Potential inconsistencies" value={cross.data ? counts.inconsistencies : '—'} tone="bad" />
        <Metric label="Requiring further verification" value={cross.data ? counts.further : '—'} tone="orange" />
      </div>

      <Tabs tabs={TABS} value={tab} onChange={setTab} idPrefix="live" label="Result sections" variant="line" />

      {panel('overview', (
        <div className="card section">
          <div className="item-head"><h3>Analysis summary</h3>{cross.data && <span className="badge badge-violet">AI-generated</span>}</div>
          <dl className="live-facts">
            <div><dt>Documents</dt><dd>{analyzing ? 'Analyzing…' : run?.status === 'failed' ? 'The analysis failed.' : `${run?.sources?.length ?? 0} analyzed${run?.failed?.length ? `, ${run.failed.length} failed` : ''}`}</dd></div>
            <div><dt>URL inspection</dt><dd>{counts.inspected} of {urls.length} URLs inspected. {['Failed', 'Authentication Required', 'Skipped'].map((s) => { const n = urls.filter((u) => u.status === s).length; return n ? `${n} ${s.toLowerCase()}. ` : '' })}{urls.filter((u) => u.status === 'Detected').length ? `${urls.filter((u) => u.status === 'Detected').length} not selected.` : ''}</dd></div>
          </dl>
          {run?.status === 'failed' && <button type="button" className="btn" onClick={onAnalyze}>Analyze the documents again</button>}
          {crossState}
          {cross.data && <p>{cross.data.summary}</p>}
          {cross.data?.ignoredInstructions?.length > 0 && (
            <div className="status status-warning">
              <strong>Instructions found in page or document text were ignored</strong>
              <ul>{cross.data.ignoredInstructions.map((t) => <li key={t}>{t}</li>)}</ul>
            </div>
          )}
          {cross.data?.warnings?.length > 0 && (
            <details className="source"><summary>Checks on the AI answer ({cross.data.warnings.length})</summary><ul>{cross.data.warnings.map((w) => <li key={w}>{w}</li>)}</ul></details>
          )}
        </div>
      ))}

      {panel('requirements', (
        <div className="card section">
          {!consolidated ? <p className="hint">{analyzing ? 'The documents are being analyzed…' : 'No requirements yet.'}</p> : (
            <div className="table-wrap">
              <table className="table">
                <caption className="visually-hidden">Requirements</caption>
                <thead><tr><th scope="col"><input type="checkbox" aria-label="Select all requirements" checked={selected.length === requirements.length && requirements.length > 0} onChange={(e) => setSelected(e.target.checked ? requirements.map((r) => r.id) : [])} /></th><th scope="col">ID</th><th scope="col">Requirement</th><th scope="col">Source</th><th scope="col">Website check</th></tr></thead>
                <tbody>
                  {requirements.map((r) => (
                    <tr key={r.id}>
                      <td><input type="checkbox" aria-label={`Select ${r.id}`} checked={selected.includes(r.id)} onChange={(e) => setSelected((s) => (e.target.checked ? [...s, r.id] : s.filter((x) => x !== r.id)))} /></td>
                      <td className="mono">{r.id}</td>
                      <td><strong>{r.title}</strong><div className="hint">{r.description}</div></td>
                      <td>{r.sourceName}<div className="hint">{r.source_ref}</div></td>
                      <td>{byReq.get(r.id) ? <CrossStatus status={byReq.get(r.id).status} /> : <span className="hint">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}

      {panel('urls', (
        <div className="card section">
          <div className="table-wrap">
            <table className="table">
              <caption className="visually-hidden">Inspected websites</caption>
              <thead><tr><th scope="col">Website</th><th scope="col">Category</th><th scope="col">Status</th><th scope="col">Detected UI components and observations</th><th scope="col">Evidence</th></tr></thead>
              <tbody>
                {urls.map((u) => {
                  const pages = (liveRun?.pages ?? []).filter((p) => p.urlId === u.id)
                  const shots = pages.filter((p) => p.screenshotId)
                  return (
                    <tr key={u.id}>
                      <td className="mono">{u.url}</td>
                      <td>{u.category}</td>
                      <td><UrlStatus status={u.status} />{(u.error || u.note) && <div className="hint">{u.error || u.note}</div>}</td>
                      <td>
                        {pages.length === 0 ? <span className="hint">Not inspected.</span> : pages.map((p) => (
                          <div key={p.id} className="live-page-facts">
                            <strong>{p.title || p.url}</strong>{p.label && p.label !== 'Start page' && <span className="hint"> · {p.label}</span>}
                            <div className="hint">
                              {[p.headings?.length && `${p.headings.length} heading${p.headings.length === 1 ? '' : 's'}`, p.fields?.length && `fields: ${p.fields.map((f) => f.label || f.type).join(', ')}`, p.buttons?.length && `buttons: ${p.buttons.join(', ')}`].filter(Boolean).join(' · ') || p.error || 'No elements recorded.'}
                            </div>
                          </div>
                        ))}
                      </td>
                      <td>
                        {shots.length ? shots.map((p) => <button key={p.id} type="button" className="link-btn" onClick={() => setShot(p)}>{p.screenshotId}</button>) : <span className="hint">None</span>}
                        {pages.some((p) => p.consoleErrors.length) && <div className="hint">{pages.reduce((n, p) => n + p.consoleErrors.length, 0)} console error(s)</div>}
                        {pages.some((p) => p.failedRequests.length) && <div className="hint">{pages.reduce((n, p) => n + p.failedRequests.length, 0)} failed request(s)</div>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      {panel('cross', (
        <div className="card section">
          <div className="table-filters">
            <label htmlFor="cross-filter">Status</label>
            <select id="cross-filter" className="input input-sm" value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="All">All statuses</option>
              {Object.keys(CROSS_STATUS).map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            {cross.data && <span className="hint">{rows.length} of {cross.data.results.length}</span>}
          </div>
          <p className="status status-info"><Icon name="info" size={16} /> Visible UI elements do not prove that backend or functional behavior works. Only a functional test can show that. Confidence is an estimate.</p>
          {crossState}
          {cross.data && (
            <div className="table-wrap">
              <table className="table live-cross-table">
                <caption className="visually-hidden">Requirement cross-reference</caption>
                <thead><tr><th scope="col">ID</th><th scope="col">Documented requirement</th><th scope="col">Source and location</th><th scope="col">Browser observation</th><th scope="col">Screenshot</th><th scope="col">Status</th><th scope="col">Confidence (estimate)</th><th scope="col">Recommended QA action</th></tr></thead>
                <tbody>
                  {rows.map((r) => {
                    const q = requirements.find((x) => x.id === r.requirementId) ?? {}
                    const shots = [...new Set(r.observed.map((o) => o.pageId))].filter((id) => pagesById.get(id)?.screenshotId)
                    return (
                      <tr key={r.requirementId}>
                        <td className="mono">{r.requirementId}</td>
                        <td>{q.title}{q.description && <div className="hint">{q.description}</div>}</td>
                        <td>{q.sourceName}<div className="hint">{q.source_ref}</div></td>
                        <td>
                          <div className="live-observed"><span className="badge badge-teal">Observed in the browser</span>
                            {r.observed.length ? <ul>{r.observed.map((o, i) => <li key={i}>{o.text} <span className="hint">({o.pageId})</span></li>)}</ul> : <p className="hint">Nothing related was seen.</p>}
                          </div>
                          {r.assumption && <div className="live-assumption"><span className="badge badge-violet">AI assumption</span><p>{r.assumption}</p></div>}
                        </td>
                        <td>{shots.length ? shots.map((id) => <button key={id} type="button" className="link-btn" onClick={() => openShot(id)}>{pagesById.get(id).screenshotId}</button>) : <span className="hint">None</span>}</td>
                        <td><CrossStatus status={r.status} /></td>
                        <td>{r.confidence}</td>
                        <td>{r.recommendedAction}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {rows.length === 0 && <p className="empty">No requirement has this status.</p>}
            </div>
          )}
        </div>
      ))}

      {panel('assessment', !consolidated ? <p className="hint">The automation assessment appears when the documents are analyzed.</p> : (
        <AutomationAssessment state={run.assessment} setState={setAssessment} onRun={onRetryAssessment} analysis={analysis}
          fileName={sourcesLabel(run.sources)} onGenerateTestCases={onGenerateTestCases} onViewRequirement={() => setTab('requirements')} />
      ))}

      {panel('gaps', (
        <div className="card section">
          <h3>Differences between the documents and the website</h3>
          <ItemList items={(cross.data?.results ?? []).filter((r) => ['Potential Inconsistency', 'Unable to Inspect'].includes(r.status)).map((r) => ({ ...r, id: r.requirementId }))}
            empty={cross.data ? 'No inconsistencies were found on the inspected pages.' : 'Shown after the cross-reference.'}
            render={(r) => (<><ItemHead id={r.id} title={requirements.find((q) => q.id === r.id)?.title ?? ''}><CrossStatus status={r.status} /></ItemHead><p>{r.assumption || r.observed.map((o) => o.text).join(' ')}</p><p><span className="hint">Next:</span> {r.recommendedAction}</p></>)} />
          {analysis && <>
            <h3>Risks</h3>
            <ItemList items={analysis.risks} empty="No risks were identified." render={(r) => (<><ItemHead id={r.id} title={r.description}><span className={`risk risk-${r.level.toLowerCase()}`}>{r.level}</span></ItemHead><p><span className="hint">Testing focus:</span> {r.testing_focus}</p></>)} />
            <h3>Ambiguities</h3>
            <ItemList items={analysis.ambiguities} empty="No ambiguities were found." render={(a) => (<><ItemHead id={a.id} title={a.description}><span className="badge badge-warn">{a.type}</span></ItemHead><p className="ask">Ask: {a.suggested_question}</p></>)} />
            <h3>Missing information</h3>
            <ItemList items={analysis.missing_information} empty="Nothing missing was found." render={(m) => (<><ItemHead id={m.id} title={m.description}><span className="badge badge-blue">{m.category}</span></ItemHead><p className="ask">Ask: {m.suggested_question}</p></>)} />
          </>}
        </div>
      ))}

      {shot && <ScreenshotDialog runId={liveRun.id} page={shot} onClose={() => setShot(null)} />}
    </div>
  )
}
