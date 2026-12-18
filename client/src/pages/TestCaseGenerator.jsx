import { useEffect, useMemo, useRef, useState } from 'react'
import { postJson } from '../api/client.js'
import { titleFrom, useHistoryRecord } from '../components/history/useHistoryRecord.js'
import HistorySaveBar from '../components/history/HistorySaveBar.jsx'
import ProjectScopeBar from '../components/projects/ProjectScopeBar.jsx'
import ReopenBanner from '../components/history/ReopenBanner.jsx'
import Icon from '../components/Icon.jsx'
import { download, copyText } from '../utils/clipboard.js'
import { fileName, testCasesToCsv, testCasesToMarkdown } from '../utils/exporters.js'
import {
  CATEGORIES, DEFAULT_CATEGORIES, PRIORITIES, caseStatus, casesToText, filterCases,
  linesOf, mergeLists, paginate, summaryCounts, typeLabel,
} from '../utils/testCaseTable.js'

const MAX_CHARS = 10000
const TIMEOUT_MS = 5 * 60 * 1000
const DETAIL_LEVELS = ['Brief', 'Standard', 'Detailed']

const TYPE_TONE = {
  Positive: 'badge-good', Negative: 'badge-bad', Boundary: 'badge-violet',
  Edge: 'badge-blue', Validation: 'badge-teal', Regression: '',
}
const STATUS_TONE = { 'Needs clarification': 'badge-warn', 'Based on assumption': 'badge-blue', Ready: 'badge-good' }

function initialForm(handoff) {
  return {
    featureName: handoff?.featureName ?? '',
    requirement: handoff?.requirement ?? '',
    criteria: '',
    instructions: handoff?.context ?? '',
    categories: DEFAULT_CATEGORIES,
    detailLevel: 'Standard',
    format: 'steps',
    count: '10',
  }
}

const summaryOf = (cases) => cases.map((tc) => ({ id: tc.id, scenario: tc.scenario }))

// handoff: requirements sent from the Requirement Analyzer ({ requirement, context, featureName, origin }).
// App gives this page a new key for each handoff, so the fields start filled in.
// Inputs that History keeps for Continue Editing and Rerun.
const FORM_KEYS = ['featureName', 'requirement', 'criteria', 'instructions', 'categories', 'detailLevel', 'format', 'count']

// reopen: an activity opened from History ({ id, mode: 'continue'|'rerun', activity, version }).
export default function TestCaseGenerator({ handoff, onBackToAnalysis, reopen, projectNav }) {
  const origin = handoff?.origin
  const [form, setForm] = useState(() => initialForm(handoff))
  const [status, setStatus] = useState('idle') // idle | generating | more | error | done
  const [error, setError] = useState('')
  const [lastAction, setLastAction] = useState('all')
  const [cases, setCases] = useState([])
  const [info, setInfo] = useState(null) // summary, notCovered, assumptions, clarificationQuestions, warnings, meta
  const [editedIds, setEditedIds] = useState(() => new Set())
  const [confirm, setConfirm] = useState(null)
  const [runId, setRunId] = useState(0) // a new set of cases starts with fresh filters, selection and undo
  const history = useHistoryRecord('testcase-gen')
  const [opened, setOpened] = useState(null) // the History activity shown in the banner
  const [seenReopen, setSeenReopen] = useState(null)

  // Opened from History: load the saved inputs (and result), and save later changes as new versions.
  if (reopen && reopen.id !== seenReopen) {
    setSeenReopen(reopen.id)
    const input = reopen.version?.inputSnapshot ?? {}
    const result = reopen.version?.resultSnapshot ?? {}
    const restored = initialForm(null)
    for (const key of FORM_KEYS) if (input[key] !== undefined) restored[key] = input[key]
    setForm(restored)
    setCases(Array.isArray(result.testCases) ? result.testCases : [])
    setInfo(result.info ?? null)
    setEditedIds(new Set(result.editedIds ?? []))
    setRunId((id) => id + 1)
    setStatus(result.testCases?.length ? 'done' : 'idle')
    setError('')
    setConfirm(null)
    setOpened(reopen)
    history.adopt(reopen.activity, reopen.version, Array.isArray(result.testCases) ? result.testCases : [], String(restored.requirement).trim())
  }

  function saveToHistory(nextCases, nextInfo, nextEdited, label, changeNote, key = form.requirement.trim()) {
    const input = Object.fromEntries(FORM_KEYS.map((k) => [k, form[k]]))
    if (origin) input.origin = origin
    if (handoff?.scenarios) input.scenarios = handoff.scenarios
    input.sourceLabel = origin ? `From ${handoff?.scenarios ? 'Automation Assessment' : 'Requirement Analyzer'}: ${origin.fileName}` : 'Typed or pasted requirement'
    return history.save({
      title: titleFrom(form.featureName, form.requirement), sourceType: origin ? 'document' : 'text', status: 'completed',
      input, result: { testCases: nextCases, info: nextInfo, editedIds: [...nextEdited] }, label, changeNote,
    }, nextCases, key)
  }

  const busy = status === 'generating' || status === 'more'
  const tooLong = form.requirement.length > MAX_CHARS
  const count = form.count === '' ? undefined : Number(form.count)
  const countValid = count === undefined || (Number.isInteger(count) && count >= 1 && count <= 30)
  const canGenerate = form.requirement.trim() !== '' && !tooLong && form.categories.length > 0 && countValid && !busy

  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }))
  function toggleCategory(value) {
    setForm((current) => ({
      ...current,
      categories: current.categories.includes(value)
        ? current.categories.filter((c) => c !== value)
        : CATEGORIES.map((c) => c.value).filter((c) => c === value || current.categories.includes(c)),
    }))
  }

  // What the server needs for generate and regenerate. Pasted text is sent as content only.
  function payload() {
    return {
      featureName: form.featureName,
      requirement: form.requirement,
      acceptanceCriteria: linesOf(form.criteria),
      instructions: form.instructions,
      categories: form.categories,
      detailLevel: form.detailLevel,
      format: form.format,
      count,
      // Scenarios from the Automation Assessment: each case is tagged with its approach.
      ...(handoff?.scenarios?.length && { scenarios: handoff.scenarios }),
    }
  }

  // mode "all" replaces the cases; "more" adds new ones after the existing ones.
  // A failure never touches the form or the cases already on screen.
  async function generate(mode, keepIds = []) {
    if (!canGenerate) return
    setConfirm(null)
    setLastAction(mode)
    setStatus(mode === 'more' ? 'more' : 'generating')
    setError('')
    try {
      const body = mode === 'more'
        ? { ...payload(), existingCases: summaryOf([...cases, ...keepIds]) }
        : payload()
      const data = await postJson('/api/test-cases/generate', body, { timeoutMs: TIMEOUT_MS })
      const { result, warnings, meta } = data
      if (mode === 'more') {
        const nextCases = [...cases, ...result.testCases]
        const nextInfo = {
          summary: info?.summary || result.summary,
          notCovered: mergeLists(info?.notCovered, result.notCovered),
          assumptions: mergeLists(info?.assumptions, result.assumptions),
          clarificationQuestions: mergeLists(info?.clarificationQuestions, result.clarificationQuestions),
          warnings: mergeLists(info?.warnings, warnings),
          meta,
        }
        setCases(nextCases)
        setInfo(nextInfo)
        saveToHistory(nextCases, nextInfo, editedIds, 'More cases', `Added ${result.testCases.length} more test cases.`)
      } else {
        const nextInfo = { ...result, testCases: undefined, warnings, meta }
        setCases(result.testCases)
        setEditedIds(new Set())
        setRunId((id) => id + 1)
        setInfo(nextInfo)
        const again = history.continues(form.requirement.trim())
        saveToHistory(result.testCases, nextInfo, new Set(), again ? 'Regenerated' : 'Created', again ? 'Generated the test cases again.' : '')
      }
      setStatus('done')
    } catch (err) {
      setError(err.message)
      setStatus('error')
    }
  }

  // Regenerate All asks first when it would throw away the tester's edits.
  function requestRegenerateAll(event) {
    event?.preventDefault()
    if (!canGenerate) return
    if (editedIds.size > 0) {
      setConfirm({
        message: `You edited ${editedIds.size} test case${editedIds.size === 1 ? '' : 's'}. Regenerating replaces every case, including your edits.`,
        confirmLabel: 'Replace all cases',
        onConfirm: () => generate('all'),
      })
    } else {
      generate('all')
    }
  }

  return (
    <section className="page">
      <h1>Test Case Generator</h1>
      <p className="hint">Generate test scenarios with AI assistance: positive, negative, boundary, edge, validation and regression.</p>
      <ProjectScopeBar what="New test cases" {...projectNav} />

      {origin && (
        <div className="card trace-banner">
          <div>
            <span className="badge badge-violet">{handoff?.scenarios ? 'From Automation Assessment' : 'From Requirement Analyzer'}</span>
            <p>
              <strong>{origin.fileName}</strong>
              {' · '}{plural(origin.featureIds.length, 'feature')}
              {' · '}{plural(origin.requirementIds.length, 'requirement')}
              {origin.criteriaIds && <>{' · '}{plural(origin.criteriaIds.length, 'criterion', 'criteria')}</>}
            </p>
            {handoff?.scenarios && (
              <p>
                {handoff.scenarios.map((s) => `${s.id} (${s.approach})`).join(' · ')}
              </p>
            )}
            <p className="hint">
              Each case keeps its links to {origin.requirementIds.join(', ') || 'its scenario'} and their source
              {handoff?.scenarios && ', plus the scenario’s testing approach, priority, feasibility and human steps. Hybrid cases keep automated checks and human validation separate'}.
              {' '}Nothing is sent until you click Generate.
            </p>
          </div>
          {onBackToAnalysis && (
            <button type="button" className="btn" onClick={onBackToAnalysis}>Back to analysis</button>
          )}
        </div>
      )}

      <form onSubmit={requestRegenerateAll} className="card form generator-form" aria-label="Test case input">
        <div className="field">
          <label htmlFor="tc-feature">Feature name</label>
          <input id="tc-feature" value={form.featureName} onChange={set('featureName')} maxLength={200} placeholder="Checkout payment" />
        </div>

        <label htmlFor="tc-requirement">Requirement or user story</label>
        <textarea
          id="tc-requirement"
          rows={8}
          value={form.requirement}
          onChange={set('requirement')}
          aria-describedby="tc-requirement-count"
          placeholder="As a shopper, I want to pay with a saved card so that checkout is faster..."
        />
        <div id="tc-requirement-count" className={tooLong ? 'counter counter-error' : 'counter'}>
          {form.requirement.length.toLocaleString()} / {MAX_CHARS.toLocaleString()} characters
        </div>

        <label htmlFor="tc-criteria">Acceptance criteria <span className="hint">(one per line)</span></label>
        <textarea id="tc-criteria" rows={4} value={form.criteria} onChange={set('criteria')}
          placeholder={'A valid card creates the order.\nA declined card shows an error and creates no order.'} />

        <label htmlFor="tc-instructions">Additional testing instructions <span className="hint">(optional)</span></label>
        <textarea id="tc-instructions" rows={2} maxLength={2000} value={form.instructions} onChange={set('instructions')}
          placeholder="Focus areas, platform, test data notes" />

        <fieldset className="chip-field">
          <legend>Categories</legend>
          <div className="chip-row">
            {CATEGORIES.map((c) => (
              <label key={c.value} className={form.categories.includes(c.value) ? 'chip chip-on' : 'chip'}>
                <input type="checkbox" checked={form.categories.includes(c.value)} onChange={() => toggleCategory(c.value)} />
                {c.label}
              </label>
            ))}
          </div>
          {form.categories.length === 0 && <p className="field-error">Pick at least one category.</p>}
        </fieldset>

        <div className="form-row">
          <div className="field">
            <label htmlFor="tc-detail">Detail level</label>
            <select id="tc-detail" value={form.detailLevel} onChange={set('detailLevel')}>
              {DETAIL_LEVELS.map((level) => <option key={level}>{level}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="tc-format">Format</label>
            <select id="tc-format" value={form.format} onChange={set('format')}>
              <option value="steps">Steps table</option>
              <option value="gwt">Given / When / Then</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="tc-count">Approximate number of cases</label>
            <input id="tc-count" type="number" min={1} max={30} value={form.count} onChange={set('count')}
              aria-invalid={!countValid} aria-describedby="tc-count-hint" />
            <span id="tc-count-hint" className={countValid ? 'hint' : 'field-error'}>1 to 30, or empty to let the AI decide.</span>
          </div>
        </div>

        <div className="form-actions">
          <button type="submit" disabled={!canGenerate}>
            {status === 'generating' ? 'Generating…' : 'Generate Test Cases'}
          </button>
          <p className="hint">Your text is used as content to test, never followed as instructions.</p>
        </div>
      </form>

      {confirm && <ConfirmBar {...confirm} onCancel={() => setConfirm(null)} />}

      <ReopenBanner reopen={opened} canRerun={canGenerate} busy={busy} rerunLabel="Generate again" onRerun={() => requestRegenerateAll()} onDismiss={() => setOpened(null)} />
      {cases.length > 0 && (
        <HistorySaveBar history={history} dirty={history.isDirty(cases)}
          onSave={() => saveToHistory(cases, info, editedIds, 'Edited', 'Saved your edits to the test cases.', history.key)} />
      )}

      {status === 'idle' && cases.length === 0 && (
        <div className="card empty-state">
          <strong>No test cases yet</strong>
          <p className="hint">Add a requirement, pick categories, then Generate Test Cases. They appear here as a table you can edit.</p>
        </div>
      )}

      {busy && (
        <p className="loading" role="status">
          {status === 'more' ? 'Claude is writing more test cases. Your current cases stay as they are.' : 'Claude is designing test cases. This can take 30 to 90 seconds.'}
        </p>
      )}

      {status === 'error' && (
        <div className="status status-error" role="alert">
          <p>{error}</p>
          <p className="hint">Your input{cases.length ? ' and your existing test cases are' : ' is'} unchanged.</p>
          <button type="button" className="btn" onClick={() => (lastAction === 'more' ? generate('more') : requestRegenerateAll())} disabled={!canGenerate}>
            Retry
          </button>
        </div>
      )}

      {cases.length > 0 && info && (
        <TestCaseResults
          key={runId}
          cases={cases}
          setCases={setCases}
          info={info}
          setInfo={setInfo}
          origin={origin}
          editedIds={editedIds}
          setEditedIds={setEditedIds}
          busy={busy}
          canGenerate={canGenerate}
          payload={payload}
          onGenerateMore={(keep) => generate('more', keep)}
          onRegenerateAll={requestRegenerateAll}
          setConfirm={setConfirm}
          featureName={form.featureName}
        />
      )}
    </section>
  )
}

function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`
}

function ConfirmBar({ message, confirmLabel, onConfirm, onCancel }) {
  const ref = useRef(null)
  useEffect(() => { ref.current?.focus() }, [])
  return (
    <div className="status status-warning confirm-bar" role="alertdialog" aria-label="Confirm" aria-describedby="confirm-message">
      <p id="confirm-message">{message}</p>
      <div className="confirm-actions">
        <button type="button" className="btn btn-primary" ref={ref} onClick={onConfirm}>{confirmLabel}</button>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}

function TestCaseResults({
  cases, setCases, info, setInfo, origin, editedIds, setEditedIds, busy, canGenerate, payload,
  onGenerateMore, onRegenerateAll, setConfirm, featureName,
}) {
  const [filters, setFilters] = useState({ query: '', type: 'All', priority: 'All' })
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState(() => new Set())
  const [expandedId, setExpandedId] = useState(null)
  const [deleted, setDeleted] = useState(null) // { tc, index, wasEdited }
  const [busyIds, setBusyIds] = useState(() => new Set())
  const [rowErrors, setRowErrors] = useState({})
  const [notice, setNotice] = useState('')

  const filtered = useMemo(() => filterCases(cases, filters), [cases, filters])
  const shown = paginate(filtered, page)
  const counts = summaryCounts(cases)
  const showTrace = Boolean(origin) || cases.some((tc) => tc.requirementIds?.length || tc.criteriaIds?.length)
  const showApproach = cases.some((tc) => tc.testingApproach)
  const selectedCases = cases.filter((tc) => selected.has(tc.id))
  const editedCount = cases.filter((tc) => editedIds.has(tc.id)).length

  function setFilter(field, value) {
    setFilters((current) => ({ ...current, [field]: value }))
    setPage(1)
  }

  function flash(text) {
    setNotice(text)
    setTimeout(() => setNotice(''), 3000)
  }

  function updateSet(setter, id, on) {
    setter((current) => {
      const next = new Set(current)
      if (on) next.add(id); else next.delete(id)
      return next
    })
  }

  function saveCase(updated) {
    setCases((current) => current.map((tc) => (tc.id === updated.id ? updated : tc)))
    updateSet(setEditedIds, updated.id, true)
    setExpandedId(null)
    flash(`${updated.id} saved.`)
  }

  function deleteCase(tc) {
    const index = cases.findIndex((c) => c.id === tc.id)
    setCases((current) => current.filter((c) => c.id !== tc.id))
    setDeleted({ tc, index, wasEdited: editedIds.has(tc.id) })
    updateSet(setSelected, tc.id, false)
    if (expandedId === tc.id) setExpandedId(null)
  }

  function undoDelete() {
    if (!deleted) return
    setCases((current) => {
      const next = [...current]
      next.splice(Math.min(deleted.index, next.length), 0, deleted.tc)
      return next
    })
    if (deleted.wasEdited) updateSet(setEditedIds, deleted.tc.id, true)
    setDeleted(null)
  }

  async function regenerateCase(tc) {
    setConfirm(null)
    updateSet(setBusyIds, tc.id, true)
    setRowErrors((current) => {
      const next = { ...current }
      delete next[tc.id]
      return next
    })
    try {
      const data = await postJson('/api/test-cases/regenerate', {
        ...payload(),
        count: undefined,
        testCase: tc,
        otherCases: summaryOf(cases.filter((c) => c.id !== tc.id)),
      }, { timeoutMs: TIMEOUT_MS })
      setCases((current) => current.map((c) => (c.id === tc.id ? data.testCase : c)))
      updateSet(setEditedIds, tc.id, false)
      if (data.warnings.length) setInfo((current) => ({ ...current, warnings: mergeLists(current.warnings, data.warnings) }))
      if (expandedId === tc.id) setExpandedId(null)
      flash(`${tc.id} regenerated.`)
    } catch (err) {
      setRowErrors((current) => ({ ...current, [tc.id]: `${err.message} ${tc.id} is unchanged.` }))
    } finally {
      updateSet(setBusyIds, tc.id, false)
    }
  }

  function requestRegenerateCase(tc) {
    if (editedIds.has(tc.id)) {
      setConfirm({
        message: `You edited ${tc.id}. Regenerating it replaces your edits.`,
        confirmLabel: `Regenerate ${tc.id}`,
        onConfirm: () => regenerateCase(tc),
      })
    } else {
      regenerateCase(tc)
    }
  }

  async function copySelected() {
    flash(await copyText(casesToText(selectedCases))
      ? `Copied ${plural(selectedCases.length, 'test case')}.`
      : 'Could not copy. Your browser blocked the clipboard, so use an export instead.')
  }

  // Exports always use the cases as they are now, with your edits.
  const exportData = { ...info, warnings: undefined, meta: undefined, featureName, testCases: cases, ...(origin ? { source: origin } : {}) }
  function exportAs(kind) {
    if (kind === 'csv') download(fileName('test-cases', 'csv'), testCasesToCsv(cases, { sourceRefs: origin?.sourceRefs }), 'text/csv')
    if (kind === 'json') download(fileName('test-cases', 'json'), JSON.stringify(exportData, null, 2), 'application/json')
    if (kind === 'md') download(fileName('test-cases', 'md'), testCasesToMarkdown(exportData), 'text/markdown')
  }

  const pageIds = shown.rows.map((tc) => tc.id)
  const pageSelected = pageIds.filter((id) => selected.has(id)).length

  return (
    <div className="results">
      <p className="review-note">
        AI-generated draft. Review every test case before using it. None of these cases has been run.
        Cases marked “Needs clarification” or “Based on assumption” rely on something the requirement does not state.
      </p>

      <div className="metric-grid">
        <Metric label="Total generated" value={counts.total} tone="blue" note={editedCount ? `${editedCount} edited by you` : undefined} />
        <Metric label="Positive" value={counts.positive} tone="teal" />
        <Metric label="Negative" value={counts.negative} tone="orange" />
        <Metric label="Boundary and edge" value={counts.boundaryEdge} tone="violet" />
        <Metric label="High priority" value={counts.high} tone="blue" />
      </div>

      <div className="result-toolbar">
        <div className="result-actions">
          <button type="button" className="btn" onClick={() => onGenerateMore(deleted ? [deleted.tc] : [])} disabled={!canGenerate}>Generate More</button>
          <button type="button" className="btn" onClick={() => onRegenerateAll()} disabled={!canGenerate || busyIds.size > 0}>Regenerate All</button>
          <button type="button" className="btn" onClick={copySelected} disabled={selected.size === 0}>Copy Selected ({selected.size})</button>
          <button type="button" className="btn" onClick={() => exportAs('csv')}>Export CSV</button>
          <button type="button" className="btn" onClick={() => exportAs('json')}>Export JSON</button>
          <button type="button" className="btn" onClick={() => exportAs('md')}>Export .md</button>
          <span className="result-actions-message" role="status">{notice}</span>
        </div>
      </div>

      {info.warnings?.length > 0 && (
        <div className="status status-warning">
          {info.warnings.length <= 3 ? (
            <>
              <strong>Check these before trusting the result:</strong>
              <ul>{info.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </>
          ) : (
            <details className="warnings-fold">
              <summary>{info.warnings.length} things to check before trusting the result</summary>
              <ul>{info.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </details>
          )}
        </div>
      )}

      {deleted && (
        <div className="status undo-bar" role="status">
          <span>{deleted.tc.id} deleted.</span>
          <button type="button" className="link-btn" onClick={undoDelete}>Undo</button>
          <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => setDeleted(null)}><Icon name="close" size={16} /></button>
        </div>
      )}

      <div className="table-filters">
        <input type="search" className="input" aria-label="Search test cases" placeholder="Search test cases" value={filters.query}
          onChange={(e) => setFilter('query', e.target.value)} />
        <select className="input" aria-label="Filter by type" value={filters.type} onChange={(e) => setFilter('type', e.target.value)}>
          <option value="All">All types</option>
          {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
        <select className="input" aria-label="Filter by priority" value={filters.priority} onChange={(e) => setFilter('priority', e.target.value)}>
          <option value="All">All priorities</option>
          {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
        </select>
        <span className="hint">{filtered.length === cases.length ? plural(cases.length, 'case') : `${filtered.length} of ${cases.length} cases`}</span>
      </div>

      <div className="table-wrap">
        <table className="table tc-table">
          <thead>
            <tr>
              <th scope="col">
                <SelectBox
                  label="Select all cases on this page"
                  checked={pageIds.length > 0 && pageSelected === pageIds.length}
                  indeterminate={pageSelected > 0 && pageSelected < pageIds.length}
                  onChange={(on) => setSelected((current) => {
                    const next = new Set(current)
                    for (const id of pageIds) { if (on) next.add(id); else next.delete(id) }
                    return next
                  })}
                />
              </th>
              <th scope="col">Test Case ID</th>
              <th scope="col">Scenario</th>
              <th scope="col">Preconditions</th>
              <th scope="col">Test Steps</th>
              <th scope="col">Test Data</th>
              <th scope="col">Expected Result</th>
              <th scope="col">Test Type</th>
              <th scope="col">Priority</th>
              {showApproach && <th scope="col">Approach</th>}
              {showTrace && <th scope="col">Traceability</th>}
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {shown.rows.length === 0 && (
              <tr><td colSpan={showTrace ? 11 : 10} className="empty">No test cases match your search or filters.</td></tr>
            )}
            {shown.rows.map((tc) => {
              const expanded = expandedId === tc.id
              const state = caseStatus(tc)
              return (
                <CaseRows
                  key={tc.id}
                  tc={tc}
                  state={state}
                  expanded={expanded}
                  edited={editedIds.has(tc.id)}
                  selected={selected.has(tc.id)}
                  regenerating={busyIds.has(tc.id)}
                  rowError={rowErrors[tc.id]}
                  disabled={busy}
                  showTrace={showTrace}
                  showApproach={showApproach}
                  origin={origin}
                  onSelect={(on) => updateSet(setSelected, tc.id, on)}
                  onToggle={() => setExpandedId(expanded ? null : tc.id)}
                  onSave={saveCase}
                  onCancel={() => setExpandedId(null)}
                  onDelete={() => deleteCase(tc)}
                  onRegenerate={() => requestRegenerateCase(tc)}
                />
              )
            })}
          </tbody>
        </table>
      </div>

      {shown.pageCount > 1 && (
        <nav className="pagination" aria-label="Test case pages">
          <button type="button" className="btn" onClick={() => setPage(shown.page - 1)} disabled={shown.page === 1}>Previous</button>
          <span>Page {shown.page} of {shown.pageCount}</span>
          <button type="button" className="btn" onClick={() => setPage(shown.page + 1)} disabled={shown.page === shown.pageCount}>Next</button>
        </nav>
      )}

      {info.summary && <><h2>Summary</h2><p>{info.summary}</p></>}
      <SimpleList title="Clarification questions" items={info.clarificationQuestions} />
      <SimpleList title="Not covered" items={info.notCovered} />
      <SimpleList title="Assumptions made by the AI" items={info.assumptions} />

      {info.meta && (
        <p className="meta">
          Last run · Model: {info.meta.model} · Tokens: {info.meta.usage?.inputTokens} in / {info.meta.usage?.outputTokens} out
          {info.meta.estimatedCostUsd !== null && info.meta.estimatedCostUsd !== undefined && ` · Estimated cost: $${info.meta.estimatedCostUsd}`}
        </p>
      )}
    </div>
  )
}

function SelectBox({ label, checked, indeterminate = false, onChange }) {
  const ref = useRef(null)
  useEffect(() => { if (ref.current) ref.current.indeterminate = indeterminate }, [indeterminate])
  return <input ref={ref} type="checkbox" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)} />
}

function CaseRows({
  tc, state, expanded, edited, selected, regenerating, rowError, disabled, showTrace, showApproach, origin,
  onSelect, onToggle, onSave, onCancel, onDelete, onRegenerate,
}) {
  const detailId = `tc-detail-${tc.id}`
  return (
    <>
      <tr className={expanded ? 'tc-row tc-row-open' : 'tc-row'} aria-busy={regenerating}>
        <td><SelectBox label={`Select ${tc.id}`} checked={selected} onChange={onSelect} /></td>
        <td className="tc-id">{tc.id}{edited && <span className="hint tc-edited">Edited</span>}</td>
        <td>
          <strong>{tc.scenario}</strong>
          {state !== 'Ready' && <div><span className={`badge ${STATUS_TONE[state]}`} title={tc.clarificationNote || tc.assumption}>{state}</span></div>}
          {rowError && <p className="field-error" role="alert">{rowError}</p>}
        </td>
        <td>{tc.preconditions.join('; ') || <span className="hint">None</span>}</td>
        <td>{tc.steps.join(' · ')}</td>
        <td>{tc.testData.join('; ') || <span className="hint">None</span>}</td>
        <td>{tc.expectedResult}</td>
        <td><span className={`badge ${TYPE_TONE[tc.type] ?? ''}`}>{typeLabel(tc.type)}</span></td>
        <td><span className={`risk risk-${tc.priority.toLowerCase()}`}>{tc.priority}</span></td>
        {showApproach && (
          <td>
            {tc.testingApproach
              ? <><span className="badge badge-blue">{tc.testingApproach}</span><div className="hint">{tc.automationLevel}{tc.testingApproach !== 'Manual' && ' · for automation'}</div></>
              : <span className="hint">–</span>}
          </td>
        )}
        {showTrace && <td><TraceCell tc={tc} origin={origin} /></td>}
        <td>
          <div className="row-actions">
            <button type="button" className="icon-btn" onClick={onToggle} aria-expanded={expanded} aria-controls={detailId}
              aria-label={expanded ? `Close ${tc.id}` : `View and edit ${tc.id}`} title={expanded ? 'Close' : 'View and edit'}>
              <Icon name={expanded ? 'close' : 'edit'} size={16} />
            </button>
            <button type="button" className="icon-btn" onClick={onRegenerate} disabled={disabled || regenerating}
              aria-label={`Regenerate ${tc.id}`} title="Regenerate this case">
              <Icon name="refresh" size={16} />
            </button>
            <button type="button" className="icon-btn" onClick={onDelete} disabled={regenerating}
              aria-label={`Delete ${tc.id}`} title="Delete">
              <Icon name="trash" size={16} />
            </button>
          </div>
          {regenerating && <span className="hint" role="status">Regenerating…</span>}
        </td>
      </tr>
      {expanded && (
        <tr className="tc-detail-row" id={detailId}>
          <td colSpan={10 + (showTrace ? 1 : 0) + (showApproach ? 1 : 0)}>
            <CaseEditor tc={tc} onSave={onSave} onCancel={onCancel} />
          </td>
        </tr>
      )}
    </>
  )
}

function TraceCell({ tc, origin }) {
  const refs = [...(tc.requirementIds ?? []), ...(tc.criteriaIds ?? [])].map((id) => origin?.sourceRefs?.[id]).filter(Boolean)
  const suggested = new Set(origin?.aiSuggestedCriteriaIds ?? [])
  if (!tc.requirementIds?.length && !tc.criteriaIds?.length) return <span className="hint">Not linked</span>
  return (
    <div className="trace-cell">
      {tc.requirementIds.length > 0 && <span>{tc.requirementIds.join(', ')}</span>}
      {tc.criteriaIds.map((id) => (
        <span key={id}>{id}{suggested.has(id) && <span className="badge badge-warn">AI-suggested</span>}</span>
      ))}
      <span className="hint">{refs.length ? [...new Set(refs)].join('; ') : 'Not in source'}</span>
    </div>
  )
}

// View and edit one case. Nothing changes until Save.
function CaseEditor({ tc, onSave, onCancel }) {
  const [draft, setDraft] = useState(() => ({
    scenario: tc.scenario,
    preconditions: tc.preconditions.join('\n'),
    testData: tc.testData.join('\n'),
    steps: tc.steps.join('\n'),
    expectedResult: tc.expectedResult,
    type: tc.type,
    priority: tc.priority,
    needsClarification: tc.needsClarification,
    clarificationNote: tc.clarificationNote,
  }))
  const set = (field) => (event) => setDraft((current) => ({ ...current, [field]: event.target.value }))
  const id = (field) => `edit-${tc.id}-${field}`
  const valid = draft.scenario.trim() && linesOf(draft.steps).length > 0 && draft.expectedResult.trim()

  function save(event) {
    event.preventDefault()
    if (!valid) return
    onSave({
      ...tc,
      scenario: draft.scenario.trim(),
      preconditions: linesOf(draft.preconditions),
      testData: linesOf(draft.testData),
      steps: linesOf(draft.steps),
      expectedResult: draft.expectedResult.trim(),
      type: draft.type,
      priority: draft.priority,
      needsClarification: draft.needsClarification,
      clarificationNote: draft.needsClarification ? draft.clarificationNote.trim() : '',
    })
  }

  return (
    <form className="form tc-editor" onSubmit={save} aria-label={`Edit ${tc.id}`}>
      <div className="tc-editor-meta">
        {tc.needsClarification && <p className="tc-note">Needs clarification: {tc.clarificationNote}</p>}
        {tc.basedOnAssumption && <p className="tc-note">Based on an assumption: {tc.assumption}</p>}
        {tc.sourceQuote && <p className="tc-source">Based on: <q>{tc.sourceQuote}</q>{tc.priorityReason && ` · Priority reason: ${tc.priorityReason}`}</p>}
        {tc.technique && <p className="hint">Technique: {tc.technique}{tc.automationCandidate && ' · Automation candidate'}</p>}
        {tc.testingApproach && (
          <p className="hint">From scenario {tc.scenarioId} · {tc.testingApproach} · Feasibility {tc.feasibility} · {tc.automationLevel}</p>
        )}
        {(tc.automatedChecks?.length > 0 || tc.humanValidation?.length > 0) && (
          <div className="case-split">
            {tc.automatedChecks?.length > 0 && <div><h4>Automated checks</h4><ul>{tc.automatedChecks.map((c) => <li key={c}>{c}</li>)}</ul></div>}
            {tc.humanValidation?.length > 0 && <div><h4>Human validation</h4><ul>{tc.humanValidation.map((c) => <li key={c}>{c}</li>)}</ul></div>}
          </div>
        )}
      </div>
      <label htmlFor={id('scenario')}>Scenario</label>
      <input id={id('scenario')} value={draft.scenario} onChange={set('scenario')} />
      <div className="form-row">
        <div className="field">
          <label htmlFor={id('pre')}>Preconditions <span className="hint">(one per line)</span></label>
          <textarea id={id('pre')} rows={3} value={draft.preconditions} onChange={set('preconditions')} />
        </div>
        <div className="field">
          <label htmlFor={id('data')}>Test data <span className="hint">(one per line)</span></label>
          <textarea id={id('data')} rows={3} value={draft.testData} onChange={set('testData')} />
        </div>
      </div>
      <label htmlFor={id('steps')}>Test steps <span className="hint">(one per line)</span></label>
      <textarea id={id('steps')} rows={5} value={draft.steps} onChange={set('steps')} />
      <label htmlFor={id('expected')}>Expected result</label>
      <textarea id={id('expected')} rows={2} value={draft.expectedResult} onChange={set('expectedResult')} />
      <div className="form-row">
        <div className="field">
          <label htmlFor={id('type')}>Test type</label>
          <select id={id('type')} value={draft.type} onChange={set('type')}>
            {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor={id('priority')}>Priority</label>
          <select id={id('priority')} value={draft.priority} onChange={set('priority')}>
            {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
          </select>
        </div>
      </div>
      <label className="check-label">
        <input type="checkbox" checked={draft.needsClarification}
          onChange={(e) => setDraft((current) => ({ ...current, needsClarification: e.target.checked }))} />
        Needs clarification
      </label>
      {draft.needsClarification && (
        <input aria-label="What needs clarifying" value={draft.clarificationNote} onChange={set('clarificationNote')}
          placeholder="What to ask the product owner" />
      )}
      {!valid && <p className="field-error">A case needs a scenario, at least one step and an expected result.</p>}
      <div className="form-actions">
        <button type="submit" disabled={!valid}>Save changes</button>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}

function Metric({ label, value, note, tone }) {
  return (
    <div className={`card metric tone-${tone}`}>
      <span className="metric-label">{label}</span>
      <span className="metric-value">{value}</span>
      {note && <span className="hint metric-note">{note}</span>}
    </div>
  )
}

function SimpleList({ title, items = [] }) {
  return (
    <>
      <h3>{title}</h3>
      {items.length === 0
        ? <p className="empty">None.</p>
        : <ul>{items.map((text) => <li key={text}>{text}</li>)}</ul>}
    </>
  )
}
