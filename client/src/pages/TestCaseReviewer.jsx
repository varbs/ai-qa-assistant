import { useEffect, useMemo, useRef, useState } from 'react'
import { postJson, uploadFile } from '../api/client.js'
import Icon from '../components/Icon.jsx'
import Tabs from '../components/Tabs.jsx'
import DocumentUpload from '../components/document/DocumentUpload.jsx'
import { download } from '../utils/clipboard.js'
import { fileName, reviewToMarkdown } from '../utils/exporters.js'
import { titleFrom, useHistoryRecord } from '../components/history/useHistoryRecord.js'
import ReopenBanner from '../components/history/ReopenBanner.jsx'
import HistorySaveBar from '../components/history/HistorySaveBar.jsx'
import ProjectScopeBar from '../components/projects/ProjectScopeBar.jsx'
import {
  checkFileBeforeUpload, googleLinkProblem, urlErrorKind, TEST_CASE_EXTENSIONS, TEST_CASE_FORMATS_TEXT,
} from '../utils/documentFormat.js'
import {
  MAX_TEST_CASE_CHARS, MAX_REQUIREMENT_CHARS, CASE_FIELDS, SEVERITIES,
  buildReviewRequirement, documentToText, sheetTabs, guessMapping, sheetToText, columnName,
  issueRows, reviewMetrics, qualityBars, cleanShare, missingScenariosHandoff,
  mappedRowCount, sheetRowMap, detectCaseIds, detectedLabel, locateCase, applyImprovements,
} from '../utils/reviewView.js'

const checkTestCaseFile = (file) => checkFileBeforeUpload(file, TEST_CASE_EXTENSIONS, TEST_CASE_FORMATS_TEXT)

const INPUT_TABS = [
  { key: 'upload', label: 'Upload Document', icon: 'upload' },
  { key: 'url', label: 'Paste URL', icon: 'link' },
  { key: 'paste', label: 'Paste Text', icon: 'paste' },
]

// Reviews existing test cases. Upload, a Google link or pasted text all become the
// same test case text; the review call and its answer are unchanged.
// reopen: a review opened from History ({ id, mode: 'continue'|'rerun', activity, version }).
export default function TestCaseReviewer({ onGenerateTestCases, reopen, projectNav }) {
  const [mode, setMode] = useState('paste')
  const [pasted, setPasted] = useState('')
  const [uploadSource, setUploadSource] = useState(null) // { text, label, confirmed, rowMap? } from the upload tab
  const [urlSource, setUrlSource] = useState(null) // same, from the URL tab
  const [context, setContext] = useState({ requirements: '', criteria: '', feature: '' })
  const [status, setStatus] = useState('idle') // idle | reviewing | error | done
  const [error, setError] = useState('')
  const [result, setResult] = useState(null) // { data, sent: { testCases, requirement, label, rowMap? }, applied? }
  const [improve, setImprove] = useState(null) // null, or { status: loading | error | ready, error }
  const originalDialog = useRef(null)
  const history = useHistoryRecord('testcase-review')
  const [opened, setOpened] = useState(null)
  const [seenReopen, setSeenReopen] = useState(null)

  // Opened from History: the reviewed test cases go into the Paste Text tab, with the saved review.
  if (reopen && reopen.id !== seenReopen) {
    setSeenReopen(reopen.id)
    const input = reopen.version?.inputSnapshot ?? {}
    const saved = reopen.version?.resultSnapshot ?? {}
    setMode('paste')
    setPasted(String(input.casesText ?? ''))
    setContext({ requirements: '', criteria: '', feature: '', ...(input.context ?? {}) })
    const restored = saved.review ? {
      data: { ...(saved.data ?? {}), review: saved.review, coverageAssessed: saved.coverageAssessed },
      sent: { testCases: String(input.casesText ?? ''), requirement: String(input.requirement ?? ''), label: input.sourceLabel ?? 'saved test cases' },
      ...(saved.improvement && { improvement: saved.improvement }),
      ...(saved.applied && { applied: saved.applied }),
    } : null
    setResult(restored)
    setStatus(restored ? 'done' : 'idle')
    setError('')
    setImprove(null)
    setOpened(reopen)
    history.adopt(reopen.activity, reopen.version, restored, String(input.casesText ?? ''))
  }

  // The reviewed test cases are kept as you gave them. Suggestions are saved as suggestions,
  // and marked applied only for the ones you approved.
  function saveToHistory(next, label, changeNote, key = next.sent.testCases, options) {
    const accepted = new Set(next.appliedIds ?? [])
    return history.save({
      title: titleFrom(context.feature, context.requirements, `Review of ${next.sent.label}`), sourceType: mode === 'url' ? 'url' : mode === 'upload' ? 'document' : 'text',
      status: 'completed', label, changeNote,
      input: { casesText: next.sent.testCases, requirement: next.sent.requirement, context, sourceLabel: next.sent.label },
      result: {
        review: next.data.review, coverageAssessed: next.data.coverageAssessed, data: { warnings: next.data.warnings, meta: next.data.meta },
        ...(next.improvement && { improvement: next.improvement }),
        ...(next.applied && { applied: next.applied }),
        suggestions: (next.improvement?.cases ?? []).filter((c) => c.changed).map((c) => ({ caseId: c.caseId, changeSummary: c.changeSummary, accepted: accepted.has(c.caseId) })),
      },
    }, next, key, options)
  }

  // What the current tab would send.
  const source = mode === 'paste'
    ? { text: pasted, label: 'pasted text', confirmed: true }
    : (mode === 'upload' ? uploadSource : urlSource) ?? { text: '', label: '', confirmed: false }
  const requirement = buildReviewRequirement(context)
  const testCasesTooLong = source.text.length > MAX_TEST_CASE_CHARS
  const requirementTooLong = requirement.length > MAX_REQUIREMENT_CHARS
  const reviewing = status === 'reviewing'
  const canReview = source.text.trim() !== '' && source.confirmed && !testCasesTooLong && !requirementTooLong && !reviewing

  let blocker = ''
  if (!source.text.trim()) blocker = mode === 'paste' ? 'Paste the test cases to review.' : 'Load a file or link with the test cases first.'
  else if (!source.confirmed) blocker = 'Tick that you checked the detected test cases.'
  else if (testCasesTooLong) blocker = `The test cases are too long (${source.text.length.toLocaleString()} of ${MAX_TEST_CASE_CHARS.toLocaleString()} characters).`
  else if (requirementTooLong) blocker = `The context is too long (${requirement.length.toLocaleString()} of ${MAX_REQUIREMENT_CHARS.toLocaleString()} characters).`

  async function review(event) {
    event?.preventDefault()
    if (!canReview) return
    const sent = { testCases: source.text, requirement, label: source.label, rowMap: source.rowMap }
    setStatus('reviewing')
    setError('')
    try {
      const data = await postJson('/api/test-cases/review', { testCases: sent.testCases, requirement: sent.requirement }, { timeoutMs: 5 * 60 * 1000 })
      const next = { data, sent }
      setResult(next)
      setStatus('done')
      const again = history.continues(sent.testCases)
      saveToHistory(next, again ? 'Reviewed again' : 'Created', again ? 'Reviewed the same test cases again.' : '')
    } catch (err) {
      setError(err.message)
      setStatus('error') // the previous result, if any, stays on screen
    }
  }

  const handoff = result ? missingScenariosHandoff(result.data.review, result.sent.requirement) : null

  // The approved rewrites go into the Paste Text tab. The file, sheet or link you
  // reviewed is never changed, and this review stays on screen until you review again.
  function applyApproved(acceptedIds) {
    const { text, applied } = applyImprovements(result.sent.testCases, result.improvement.cases, acceptedIds)
    setImprove(null)
    if (!applied) return
    setPasted(text)
    setMode('paste')
    const next = { ...result, applied: { count: applied, text }, appliedIds: [...acceptedIds] }
    setResult(next)
    // Only the improvements you approved are recorded as applied.
    saveToHistory(next, 'Improvements applied', `You approved ${applied} suggested improvement${applied === 1 ? '' : 's'}. They were put in the Paste Text tab; the original test cases are unchanged.`, text, { sameActivity: true })
  }

  // Asks for rewrites only when you open the dialog. An answer already received is reused.
  async function startImprove() {
    if (result.improvement) { setImprove({ status: 'ready' }); return }
    setImprove({ status: 'loading' })
    try {
      const data = await postJson('/api/test-cases/improve', {
        testCases: result.sent.testCases, requirement: result.sent.requirement, review: result.data.review,
      }, { timeoutMs: 5 * 60 * 1000 })
      setResult((current) => ({ ...current, improvement: { ...data.improvement, warnings: data.warnings } }))
      setImprove((current) => current && { status: 'ready' })
    } catch (err) {
      setImprove((current) => current && { status: 'error', error: err.message })
    }
  }

  function exportReport(kind) {
    const { review, coverageAssessed } = result.data
    if (kind === 'md') download(fileName('test-case-review', 'md'), reviewToMarkdown(review, coverageAssessed), 'text/markdown')
    else download(fileName('test-case-review', 'json'), JSON.stringify({ reviewed: result.sent.label, review }, null, 2), 'application/json')
  }

  return (
    <section className="page reviewer">
      <div className="page-head">
        <div>
          <h1>Test Case Reviewer</h1>
          <p className="hint">Identify missing scenarios, improve test quality, and strengthen coverage.</p>
        </div>
        {result && (
          <div className="page-actions" aria-label="Review actions">
            <button type="button" className="btn" onClick={review} disabled={!canReview}>
              <Icon name="refresh" size={16} /> Review Again
            </button>
            <button type="button" className="btn" onClick={() => originalDialog.current?.showModal()}>View Original Test Cases</button>
            <ExportMenu onExport={exportReport} />
            {onGenerateTestCases && (
              <button type="button" className="btn" onClick={() => onGenerateTestCases(handoff)} disabled={!handoff}
                title={handoff ? undefined : 'The review found no missing scenarios.'}>
                Generate Missing Test Cases
              </button>
            )}
            <button type="button" className="btn btn-primary" onClick={startImprove}
              disabled={result.data.review.clarityIssues.length === 0 || Boolean(result.applied)}
              title={result.applied ? 'Already applied. Review Again to check the updated cases.'
                : result.data.review.clarityIssues.length === 0 ? 'The review found no issues in individual test cases.' : undefined}>
              Apply Suggested Improvements
            </button>
          </div>
        )}
      </div>

      <ProjectScopeBar what="New reviews" {...projectNav} />

      <form className="card reviewer-input" onSubmit={review} aria-labelledby="rv-input-title">
        <h2 id="rv-input-title" className="card-title">Test Cases to Review</h2>
        <div className="reviewer-columns">
          <div className="reviewer-source">
            <Tabs tabs={INPUT_TABS} value={mode} onChange={setMode} idPrefix="rv-source" label="Test case source" />
            {/* All three stay mounted, so switching tabs keeps what you loaded or typed. */}
            <div role="tabpanel" id="rv-source-panel-upload" aria-labelledby="rv-source-tab-upload" hidden={mode !== 'upload'}>
              <UploadSource onChange={setUploadSource} />
            </div>
            <div role="tabpanel" id="rv-source-panel-url" aria-labelledby="rv-source-tab-url" hidden={mode !== 'url'}>
              <UrlSource onChange={setUrlSource} />
            </div>
            <div role="tabpanel" id="rv-source-panel-paste" aria-labelledby="rv-source-tab-paste" hidden={mode !== 'paste'} className="field">
              <label htmlFor="rv-test-cases">Existing test cases</label>
              <textarea id="rv-test-cases" className="input" rows={12} value={pasted} onChange={(e) => setPasted(e.target.value)}
                aria-describedby="rv-test-cases-count"
                placeholder={'TC-01 Login with valid email and password\nSteps: ...\nExpected: ...'} />
              <div id="rv-test-cases-count" className={pasted.length > MAX_TEST_CASE_CHARS ? 'counter counter-error' : 'counter'}>
                {pasted.trim() && <>{detectedLabel(detectCaseIds(pasted).length)} · </>}
                {pasted.length.toLocaleString()} / {MAX_TEST_CASE_CHARS.toLocaleString()} characters
              </div>
            </div>
          </div>

          <div className="reviewer-context">
            <p className="field-label">Optional context <span className="hint">(needed to judge coverage)</span></p>
            {[
              ['requirements', 'Related requirements', 'Shoppers can check out as guest or member...', 4],
              ['criteria', 'Acceptance criteria', 'One per line', 3],
              ['feature', 'Feature description', 'What the feature is and where it runs', 2],
            ].map(([key, label, placeholder, rows]) => (
              <div className="field" key={key}>
                <label htmlFor={`rv-${key}`}>{label}</label>
                <textarea id={`rv-${key}`} className="input" rows={rows} value={context[key]} placeholder={placeholder}
                  onChange={(e) => setContext((current) => ({ ...current, [key]: e.target.value }))} />
                {key === 'requirements' && (
                  <RequirementAttach onText={(label, text) => setContext((current) => ({
                    ...current,
                    requirements: [current.requirements.trim(), `From ${label}:\n${text}`].filter(Boolean).join('\n\n'),
                  }))} />
                )}
              </div>
            ))}
            {requirementTooLong && <p className="field-error">The context is {requirement.length.toLocaleString()} characters. The limit is {MAX_REQUIREMENT_CHARS.toLocaleString()}.</p>}
            <button type="submit" className="btn btn-primary" disabled={!canReview} aria-describedby="rv-review-hint">
              {reviewing ? 'Reviewing…' : 'Review Test Cases'}
            </button>
            <p id="rv-review-hint" className="hint">
              {blocker || 'Your original test cases are never changed. File and link content is treated as data, not instructions.'}
            </p>
          </div>
        </div>
      </form>

      <ReopenBanner reopen={opened} canRerun={canReview} busy={reviewing} rerunLabel="Review again" onRerun={() => review()} onDismiss={() => setOpened(null)} />
      {result && <HistorySaveBar history={history} dirty={false} />}

      {status === 'idle' && !result && (
        <div className="card empty-state">
          <strong>No review yet</strong>
          <p className="hint">Add test cases on the left, and the requirement on the right to check coverage. Then Review Test Cases.</p>
        </div>
      )}

      {reviewing && <p className="loading" role="status">Claude is reviewing the test cases. This can take 30 to 90 seconds.</p>}

      {status === 'error' && (
        <div className="status status-error" role="alert">
          <p>{error}</p>
          <p className="hint">Your test cases and context are unchanged{result ? ', and the last review is still below' : ''}.</p>
          <button type="button" className="btn" onClick={review} disabled={!canReview}>Retry</button>
        </div>
      )}

      {result?.applied && (
        <div className="status status-success" role="status">
          <p><strong>{result.applied.count} improvement{result.applied.count === 1 ? '' : 's'} applied.</strong> The updated test cases are in the Paste Text tab. The results below are for the earlier version, so Review Again to check them. Your original file or link was not changed.</p>
          <button type="button" className="btn" onClick={() => download(fileName('test-cases-improved', 'txt'), result.applied.text, 'text/plain')}>
            Download updated test cases
          </button>
        </div>
      )}

      {result && <ReviewResults result={result} />}

      {improve && result && (
        <ImproveDialog status={improve.status} error={improve.error} improvement={result.improvement}
          onRetry={startImprove} onApply={applyApproved} onClose={() => setImprove(null)} />
      )}

      <dialog ref={originalDialog} className="dialog" aria-labelledby="rv-original-title">
        <div className="dialog-head">
          <h2 id="rv-original-title" className="card-title">Original test cases</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={() => originalDialog.current?.close()}><Icon name="close" size={16} /></button>
        </div>
        <p className="hint">Exactly what was reviewed, from {result?.sent.label}. It was not changed.</p>
        <pre className="original-text">{result?.sent.testCases}</pre>
        {result?.sent.requirement && <><h3>Context sent</h3><pre className="original-text">{result.sent.requirement}</pre></>}
      </dialog>
    </section>
  )
}

function ExportMenu({ onExport }) {
  return (
    <details className="menu">
      <summary className="btn">Export Review Report</summary>
      <div className="menu-list">
        <button type="button" className="btn" onClick={() => onExport('md')}>Markdown (.md)</button>
        <button type="button" className="btn" onClick={() => onExport('json')}>JSON (.json)</button>
      </div>
    </details>
  )
}

function Confirm({ checked, onChange, children }) {
  return (
    <label className="check-label review-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  )
}

// Upload tab: the app's file reader, with CSV, XLSX and JSON too. A spreadsheet or JSON
// file gets the tab picker and column mapping; any other file becomes plain text.
function UploadSource({ onChange }) {
  const [status, setStatus] = useState('idle')
  const [file, setFile] = useState(null)
  const [progress, setProgress] = useState(0)
  const [document, setDocument] = useState(null)
  const [error, setError] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [sheet, setSheet] = useState(null) // { text, label, rowMap } from the mapper
  const upload = useRef(null)

  const isSheet = Boolean(document?.stats.sheets)
  const text = useMemo(() => (document && !isSheet ? documentToText(document.blocks) : ''), [document, isSheet])
  useEffect(() => {
    if (!document) onChange(null)
    else if (isSheet) onChange(sheet && { ...sheet, label: `${document.fileName} (${document.formatLabel})${sheet.label}`, confirmed })
    else onChange({ text, label: document.fileName, confirmed })
  }, [document, isSheet, sheet, text, confirmed, onChange])

  function reset() {
    upload.current?.abort()
    upload.current = null
    setStatus('idle'); setFile(null); setProgress(0); setDocument(null); setError(''); setConfirmed(false); setSheet(null)
  }

  async function start(chosen) {
    upload.current?.abort()
    setFile(chosen); setDocument(null); setProgress(0); setError(''); setConfirmed(false); setSheet(null)
    const problem = checkTestCaseFile(chosen)
    if (problem) { setError(problem); setStatus('upload-error'); return }
    setStatus('uploading')
    const request = uploadFile('/api/test-cases/extract', chosen, { onProgress: setProgress, onSent: () => setStatus('extracting') })
    upload.current = request
    try {
      const data = await request.promise
      if (upload.current !== request) return
      setDocument(data.document)
      setStatus('extracted')
    } catch (err) {
      if (err.cancelled || upload.current !== request) return
      setError(err.message)
      setStatus('upload-error')
    } finally {
      if (upload.current === request) upload.current = null
    }
  }

  return (
    <div className="source-panel">
      <DocumentUpload status={status} file={file} progress={progress} document={document} error={error}
        onChoose={start} onRetry={file && !checkTestCaseFile(file) ? () => start(file) : undefined} onRemove={reset}
        accept={TEST_CASE_EXTENSIONS.join(',')} title="Drag and drop your test case file here." formats={TEST_CASE_FORMATS_TEXT} />
      {document && isSheet && (
        <SheetMapper key={`${document.fileName}-${document.sizeBytes}`} blocks={document.blocks} idPrefix="rv-up"
          onChange={(next) => { setSheet(next); setConfirmed(false) }}
          confirmed={confirmed} onConfirm={setConfirmed} />
      )}
      {document && !isSheet && (
        <>
          <TextPreview text={text} />
          <Confirm checked={confirmed} onChange={setConfirmed}>I checked the extracted test cases.</Confirm>
        </>
      )}
    </div>
  )
}

// URL tab: the app's existing Google Docs and Sheets import. For a sheet, you pick
// the tab and which column holds each field; each row becomes one test case.
function UrlSource({ onChange }) {
  const [url, setUrl] = useState('')
  const [status, setStatus] = useState('idle') // idle | fetching | error | fetched
  const [error, setError] = useState(null)
  const [document, setDocument] = useState(null)
  const [sheet, setSheet] = useState(null)
  const [confirmed, setConfirmed] = useState(false)
  const [fetchCount, setFetchCount] = useState(0)
  const inputRef = useRef(null)
  const requestId = useRef(0)

  const isSheet = Boolean(document?.stats.sheets)
  const text = useMemo(() => (document && !isSheet ? documentToText(document.blocks) : ''), [document, isSheet])

  useEffect(() => {
    if (!document) onChange(null)
    else if (isSheet) onChange(sheet && { ...sheet, label: `${document.fileName} (${document.formatLabel})${sheet.label}`, confirmed })
    else onChange({ text, label: `${document.fileName} (${document.formatLabel})`, confirmed })
  }, [document, isSheet, sheet, text, confirmed, onChange])

  async function fetchDocument(event) {
    event?.preventDefault()
    const problem = googleLinkProblem(url)
    if (problem) { setError({ message: problem, ...urlErrorKind(400, problem) }); setStatus('error'); return }
    const id = ++requestId.current
    setStatus('fetching'); setError(null); setConfirmed(false)
    try {
      const data = await postJson('/api/requirements/fetch-url', { url: url.trim() }, { timeoutMs: 30000 })
      if (id !== requestId.current) return
      setDocument(data.document)
      setSheet(null)
      setFetchCount((n) => n + 1)
      setStatus('fetched')
    } catch (err) {
      if (id !== requestId.current) return
      setError({ message: err.message, ...urlErrorKind(err.status, err.message) })
      setStatus('error')
    }
  }

  function remove() {
    requestId.current++
    setUrl(''); setDocument(null); setSheet(null); setError(null); setStatus('idle'); setConfirmed(false)
    inputRef.current?.focus()
  }

  return (
    <div className="source-panel">
      {/* A div, not a form: this sits inside the review form. Enter in the field fetches. */}
      <div className="url-form">
        <label htmlFor="rv-url">Google Docs or Sheets URL</label>
        <div className="url-row">
          <input id="rv-url" ref={inputRef} className="input" type="url" autoComplete="off" spellCheck={false}
            value={url} onChange={(e) => setUrl(e.target.value)} disabled={status === 'fetching'}
            onKeyDown={(e) => { if (e.key === 'Enter') fetchDocument(e) }}
            placeholder="https://docs.google.com/spreadsheets/d/…" aria-describedby="rv-url-hint" />
          <button type="button" className="btn btn-primary" onClick={fetchDocument} disabled={status === 'fetching' || !url.trim()}>
            {status === 'fetching' ? 'Fetching…' : 'Fetch Document'}
          </button>
        </div>
        <p id="rv-url-hint" className="hint">The link must allow anyone with it to view. Private documents are not supported yet.</p>
      </div>

      {status === 'fetching' && (
        <div className="fetch-progress" role="status">
          <div className="progress" aria-hidden="true"><span className="progress-bar progress-indeterminate" /></div>
          <p className="hint">Fetching the document and checking access.</p>
        </div>
      )}

      {status === 'error' && error && (
        <div className="status status-error url-error" role="alert">
          <div><strong>{error.title}</strong><p>{error.message}</p></div>
          {error.action === 'edit'
            ? <button type="button" className="btn" onClick={() => { inputRef.current?.focus(); inputRef.current?.select() }}>Edit URL</button>
            : <button type="button" className="btn" onClick={fetchDocument}>Try again</button>}
        </div>
      )}

      {document && status !== 'fetching' && (
        <>
          <div className="file-card">
            <div className="file-card-row">
              <span className="file-icon"><Icon name="file" size={22} /></span>
              <div className="file-card-info">
                <strong className="file-name">{document.fileName}</strong>
                <span className="hint">{document.formatLabel} · docs.google.com</span>
              </div>

            </div>
            <div className="file-card-actions">
              <button type="button" className="btn" onClick={remove}>Remove</button>
            </div>
          </div>

          {isSheet ? (
            <SheetMapper key={fetchCount} blocks={document.blocks} idPrefix="rv-url"
              onChange={(next) => { setSheet(next); setConfirmed(false) }}
              confirmed={confirmed} onConfirm={setConfirmed} />
          ) : (
            <>
              <TextPreview text={text} />
              <Confirm checked={confirmed} onChange={setConfirmed}>I checked the extracted test cases.</Confirm>
            </>
          )}
        </>
      )}
    </div>
  )
}

// Tab picker, column mapping, preview and confirmation for a spreadsheet, CSV or JSON
// file. Reports { text, label, rowMap, detected } whenever the choice changes.
function SheetMapper({ blocks, idPrefix, onChange, confirmed, onConfirm }) {
  const tabs = useMemo(() => sheetTabs(blocks), [blocks])
  const [tabName, setTabName] = useState(tabs[0]?.name ?? '')
  const tab = tabs.find((t) => t.name === tabName) ?? tabs[0]
  const [mapping, setMapping] = useState(() => (tab ? guessMapping(tab.header) : {}))
  const text = useMemo(() => (tab ? sheetToText(tab, mapping) : ''), [tab, mapping])
  const detected = tab ? mappedRowCount(tab, mapping) : 0

  useEffect(() => {
    if (!tab) return
    onChange({ text, label: tabs.length > 1 ? ` · Sheet ${tab.name}` : '', rowMap: sheetRowMap(tab, mapping) })
    // onChange is a new function each render of the parent; the choice is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, text, mapping])

  if (!tab) return <p className="field-error">No rows were found.</p>

  function chooseTab(name) {
    setTabName(name)
    setMapping(guessMapping(tabs.find((t) => t.name === name)?.header ?? []))
  }

  return (
    <>
      {tabs.length > 1 && (
        <div className="field">
          <label htmlFor={`${idPrefix}-sheet-tab`}>Sheet tab</label>
          <select id={`${idPrefix}-sheet-tab`} className="input" value={tab.name} onChange={(e) => chooseTab(e.target.value)}>
            {tabs.map((t) => <option key={t.name}>{t.name}</option>)}
          </select>
        </div>
      )}
      <fieldset className="mapping">
        <legend>Column mapping</legend>
        <div className="mapping-grid">
          {CASE_FIELDS.map((field) => (
            <div className="field" key={field.key}>
              <label htmlFor={`${idPrefix}-map-${field.key}`}>{field.label}</label>
              <select id={`${idPrefix}-map-${field.key}`} className="input" value={mapping[field.key] ?? -1}
                onChange={(e) => setMapping((m) => ({ ...m, [field.key]: Number(e.target.value) }))}>
                <option value={-1}>Not used</option>
                {tab.header.map((_, i) => <option key={i} value={i}>{columnName(i, tab.header)}</option>)}
              </select>
            </div>
          ))}
        </div>
      </fieldset>
      <p className="detected" role="status">
        <span className={detected ? 'badge badge-good' : 'badge badge-warn'}>
          <Icon name={detected ? 'check' : 'alert'} size={14} /> {detected} test case{detected === 1 ? '' : 's'} detected
        </span>
        <span className="hint">One per row with text in a mapped column{mapping.id >= 0 ? '' : '. Map the ID column so issues can point at their rows'}.</span>
      </p>
      <SheetPreview tab={tab} mapping={mapping} />
      {!text.trim() && <p className="field-error">The mapped columns are empty. Map at least one column that has text.</p>}
      <Confirm checked={confirmed} onChange={onConfirm}>I checked the detected test cases and column mapping.</Confirm>
    </>
  )
}

function TextPreview({ text }) {
  return (
    <div className="field">
      <span className="field-label">Preview · {detectedLabel(detectCaseIds(text).length)} · {text.length.toLocaleString()} characters</span>
      <pre className="original-text text-preview" tabIndex={0} aria-label="Extracted test case text">{text}</pre>
    </div>
  )
}

function SheetPreview({ tab, mapping }) {
  const shown = ['id', 'title', 'expected'].filter((key) => mapping[key] >= 0)
  const labels = Object.fromEntries(CASE_FIELDS.map((f) => [f.key, f.label]))
  if (!shown.length) return null
  return (
    <div className="field">
      <span className="field-label">Preview: first {Math.min(4, tab.rows.length)} of {tab.rows.length}</span>
      <div className="table-wrap">
        <table className="table">
          <thead><tr>{shown.map((key) => <th key={key} scope="col">{labels[key]}</th>)}</tr></thead>
          <tbody>
            {tab.rows.slice(0, 4).map((row, r) => <tr key={r}>{shown.map((key) => <td key={key}>{row[mapping[key]]}</td>)}</tr>)}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ---------- Results ----------

const SEVERITY_ICON = { Major: 'alert', Minor: 'info', Suggestion: 'edit' }

function SeverityBadge({ value }) {
  // An icon and the word, so severity never depends on color alone.
  return <span className={`badge severity-${value.toLowerCase()}`}><Icon name={SEVERITY_ICON[value] ?? 'info'} size={13} /> {value}</span>
}

function ReviewResults({ result }) {
  const { review, coverageAssessed, warnings, meta } = result.data
  const metrics = reviewMetrics(review)

  return (
    <div className="results">
      <p className="source-line"><strong>Reviewed:</strong> {result.sent.label} · {review.casesReviewed} test case{review.casesReviewed === 1 ? '' : 's'}</p>
      <p className="review-note">AI-generated review. Check every finding before changing your test cases. Nothing has been run, and your test cases were not changed.</p>

      {warnings.length > 0 && (
        <div className="status status-warning">
          <strong>Check these before trusting the result:</strong>
          <ul>{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}

      <div className="metric-grid">
        <Metric label="Test cases reviewed" value={metrics.reviewed} tone="blue" />
        <Metric label="Issues identified" value={metrics.issues} tone="orange" />
        <Metric label="Missing scenarios" value={coverageAssessed ? metrics.missing : '–'} tone="violet" note={coverageAssessed ? undefined : 'Not assessed'} />
        <Metric label="Duplicate test cases" value={metrics.duplicates} tone="teal" />
      </div>

      <QualityPanel review={review} coverageAssessed={coverageAssessed} />
      <IssuesTable review={review} sent={result.sent} />

      <div className="two-cards">
        <section className="card" aria-labelledby="rv-missing-title">
          <h2 id="rv-missing-title" className="card-title">Missing Coverage</h2>
          {!coverageAssessed ? (
            <p className="empty">Not assessed: no requirement was given. Add the related requirements to check coverage.</p>
          ) : review.coverageGaps.length === 0 ? (
            <p className="empty">No missing scenarios found against the requirement you gave. This is not proof of complete coverage.</p>
          ) : (
            <ul className="item-list">
              {review.coverageGaps.map((gap) => (
                <li key={gap.id} className="item">
                  <div className="item-head"><span className="item-id">{gap.id}</span><SeverityBadge value={gap.severity} /></div>
                  <p>{gap.missingScenario}</p>
                  <p className="hint">Requirement: <q>{gap.requirementQuote}</q></p>
                  <p className="hint">Why: {gap.why}</p>
                </li>
              ))}
            </ul>
          )}
          {review.duplicates.length > 0 && (
            <>
              <h3>Duplicates and overlap</h3>
              <ul className="item-list">
                {review.duplicates.map((dup) => (
                  <li key={dup.id} className="item">
                    <div className="item-head"><span className="item-id">{dup.id}</span><span className="badge">{dup.kind}</span><strong>{dup.caseIds.join(', ')}</strong></div>
                    <p className="hint">{dup.explanation}</p>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="card" aria-labelledby="rv-recs-title">
          <h2 id="rv-recs-title" className="card-title">Improvement Recommendations</h2>
          {review.recommendations.length === 0 ? <p className="empty">None.</p> : (
            <ol className="item-list">
              {review.recommendations.map((rec) => (
                <li key={rec.id} className="item">
                  <div className="item-head"><span className="item-id">{rec.id}</span>{rec.relatedTo.length > 0 && <span className="hint">{rec.relatedTo.join(', ')}</span>}</div>
                  <p>{rec.recommendation}</p>
                  <p className="hint">Why: {rec.why}</p>
                </li>
              ))}
            </ol>
          )}
          <h3>Questions to ask</h3>
          {review.questions.length === 0 ? <p className="empty">None.</p> : <ul>{review.questions.map((q) => <li key={q}>{q}</li>)}</ul>}
        </section>
      </div>

      <p className="meta">
        Model: {meta.model} · Tokens: {meta.usage.inputTokens} in / {meta.usage.outputTokens} out
        {meta.estimatedCostUsd !== null && meta.estimatedCostUsd !== undefined && ` · Estimated cost: $${meta.estimatedCostUsd}`}
      </p>
    </div>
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

const VERDICT_TONE = { Approved: 'good', 'Approved with changes': 'orange', 'Rework needed': 'bad' }

function QualityPanel({ review, coverageAssessed }) {
  const ring = cleanShare(review)
  const bars = qualityBars(review, coverageAssessed)
  const r = 52
  const circumference = 2 * Math.PI * r
  return (
    <section className="card quality" aria-labelledby="rv-quality-title">
      <h2 id="rv-quality-title" className="card-title">Quality Assessment</h2>
      <div className="quality-body">
        <figure className={`quality-ring tone-${VERDICT_TONE[review.verdict] ?? 'blue'}`}>
          <svg viewBox="0 0 120 120" role="img" aria-label={`${ring.clean} of ${ring.total} cases have no clarity issue`}>
            <circle cx="60" cy="60" r={r} className="ring-track" />
            <circle cx="60" cy="60" r={r} className="ring-value" strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - ring.share)} transform="rotate(-90 60 60)" />
            <text x="60" y="58" textAnchor="middle" className="ring-number">{ring.clean}/{ring.total}</text>
            <text x="60" y="76" textAnchor="middle" className="ring-caption">cases clear</text>
          </svg>
          <figcaption>
            <span className={`badge verdict-${review.verdict.toLowerCase().replace(/\s+/g, '-')}`}>{review.verdict}</span>
            <p className="hint">{review.overallAssessment}</p>
          </figcaption>
        </figure>
        <ul className="quality-bars">
          {bars.map((bar) => (
            <li key={bar.label}>
              <div className="bar-head"><span>{bar.label}</span><span className="hint">{bar.text}</span></div>
              {bar.value === null
                ? <div className="bar bar-empty" aria-hidden="true" />
                : <div className="bar" role="meter" aria-label={bar.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(bar.value * 100)}>
                    <span style={{ width: `${bar.value * 100}%` }} />
                  </div>}
            </li>
          ))}
        </ul>
      </div>
      <p className="hint">Counted from this review&apos;s findings, not a score from the AI.</p>
    </section>
  )
}

function IssuesTable({ review, sent }) {
  const rows = issueRows(review).map((row) => ({ ...row, where: locateCase(row.caseId, sent) }))
  const [severity, setSeverity] = useState('All')
  const [open, setOpen] = useState(() => new Set())
  const shown = rows.filter((row) => severity === 'All' || row.severity === severity)

  function toggle(id) {
    setOpen((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  return (
    <section className="card" aria-labelledby="rv-issues-title">
      <div className="section-head">
        <h2 id="rv-issues-title" className="card-title">Identified Issues</h2>
        <div className="table-filters">
          <span className="hint">Showing {shown.length} of {rows.length}</span>
          <select className="input" aria-label="Filter by severity" value={severity} onChange={(e) => setSeverity(e.target.value)}>
            <option value="All">All severities</option>
            {SEVERITIES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
      </div>
      {rows.length === 0 ? <p className="empty">No issues found.</p> : (
        <div className="table-wrap">
          <table className="table issues-table">
            <thead>
              <tr>
                <th scope="col">Row</th><th scope="col">Test Case ID</th><th scope="col">Issue Type</th><th scope="col">Description</th>
                <th scope="col">Severity</th><th scope="col">Recommendation</th><th scope="col">Details</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <IssueRow key={row.id} row={row} open={open.has(row.id)} onToggle={() => toggle(row.id)} />
              ))}
              {shown.length === 0 && <tr><td colSpan={7} className="empty">No {severity.toLowerCase()} issues.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function IssueRow({ row, open, onToggle }) {
  const detailId = `rv-issue-${row.id}`
  return (
    <>
      <tr className={open ? 'tc-row-open' : undefined}>
        <td className="row-ref">{row.where || <span className="hint" title={row.caseId === 'Suite' ? 'Applies to the whole suite' : 'Not found in what was reviewed'}>–</span>}</td>
        <td className="tc-id">{row.caseId}</td>
        <td>{row.type}</td>
        <td>{row.description}</td>
        <td><SeverityBadge value={row.severity} /></td>
        <td>{row.recommendation}</td>
        <td>
          <button type="button" className="icon-btn" onClick={onToggle} aria-expanded={open} aria-controls={detailId}
            aria-label={`${open ? 'Hide' : 'Show'} details for ${row.id}`}>
            <Icon name={open ? 'close' : 'info'} size={16} />
          </button>
        </td>
      </tr>
      {open && (
        <tr className="tc-detail-row" id={detailId}>
          <td colSpan={7}>
            <div className="issue-detail">
              {row.quote && <p><span className="hint">{row.quoteLabel}:</span> <q>{row.quote}</q></p>}
              {row.why && <p><span className="hint">Why it matters:</span> {row.why}</p>}
              <p className="hint">{row.id} · Your original test case stays unchanged.</p>
            </div>
          </td>
        </tr>
      )}
    </>
  )
}

// Loads a requirements file or Google link into the Related requirements box.
// It is read the same way as on the Requirement Analyzer, and treated as text only.
function RequirementAttach({ onText }) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [linkOpen, setLinkOpen] = useState(false)
  const [url, setUrl] = useState('')
  const fileRef = useRef(null)

  async function fromFile(file) {
    if (!file) return
    const problem = checkFileBeforeUpload(file)
    if (problem) { setError(problem); return }
    setBusy('file'); setError('')
    try {
      const data = await uploadFile('/api/requirements/extract', file).promise
      onText(data.document.fileName, documentToText(data.document.blocks))
    } catch (err) {
      if (!err.cancelled) setError(err.message)
    } finally {
      setBusy('')
    }
  }

  async function fromLink() {
    const problem = googleLinkProblem(url)
    if (problem) { setError(problem); return }
    setBusy('link'); setError('')
    try {
      const data = await postJson('/api/requirements/fetch-url', { url: url.trim() }, { timeoutMs: 30000 })
      onText(data.document.fileName, documentToText(data.document.blocks))
      setUrl(''); setLinkOpen(false)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="attach">
      <div className="attach-actions">
        <input ref={fileRef} type="file" className="visually-hidden" tabIndex={-1} aria-hidden="true" accept=".pdf,.docx,.txt,.md,.markdown"
          onChange={(e) => { fromFile(e.target.files?.[0]); e.target.value = '' }} />
        <button type="button" className="btn btn-sm" onClick={() => fileRef.current?.click()} disabled={Boolean(busy)}>
          <Icon name="upload" size={14} /> {busy === 'file' ? 'Reading…' : 'Attach file'}
        </button>
        <button type="button" className="btn btn-sm" onClick={() => setLinkOpen((o) => !o)} aria-expanded={linkOpen} disabled={Boolean(busy)}>
          <Icon name="link" size={14} /> Add from link
        </button>
      </div>
      {linkOpen && (
        <div className="url-row">
          <input className="input" type="url" aria-label="Google Docs or Sheets link with the requirements" value={url} spellCheck={false}
            placeholder="https://docs.google.com/document/d/…" onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); fromLink() } }} />
          <button type="button" className="btn" onClick={fromLink} disabled={!url.trim() || Boolean(busy)}>{busy === 'link' ? 'Fetching…' : 'Add'}</button>
        </div>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  )
}

// Shows each rewrite before and after. Nothing changes until you approve,
// and you can leave out any rewrite.
function ImproveDialog({ status, error, improvement, onRetry, onApply, onClose }) {
  const dialog = useRef(null)

  useEffect(() => {
    const node = dialog.current
    node?.showModal()
    return () => node?.close()
  }, [])

  return (
    <dialog ref={dialog} className="dialog dialog-wide" aria-labelledby="rv-improve-title" onCancel={onClose}>
      <div className="dialog-head">
        <h2 id="rv-improve-title" className="card-title">Apply Suggested Improvements</h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={16} /></button>
      </div>

      {status === 'loading' && <p className="loading" role="status">Claude is rewriting the cases with issues. This can take 30 to 90 seconds.</p>}
      {status === 'error' && (
        <div className="status status-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn" onClick={onRetry}>Retry</button>
        </div>
      )}

      {status === 'ready' && improvement
        ? <ImproveChoices improvement={improvement} onApply={onApply} onClose={onClose} />
        : <div className="dialog-actions"><button type="button" className="btn" onClick={onClose}>Cancel</button></div>}
    </dialog>
  )
}

function ImproveChoices({ improvement, onApply, onClose }) {
  const changed = improvement.cases.filter((c) => c.changed)
  const [accepted, setAccepted] = useState(() => new Set(changed.filter((c) => c.found).map((c) => c.caseId)))

  function toggle(id, on) {
    setAccepted((current) => {
      const next = new Set(current)
      if (on) next.add(id); else next.delete(id)
      return next
    })
  }

  return (
    <>
      <p className="hint">Compare each rewrite with your original and untick any you don&apos;t want. The approved ones go into the Paste Text tab; your original file or link is not changed. These are AI suggestions: check every fact before using them.</p>
      {improvement.warnings?.length > 0 && (
        <div className="status status-warning"><strong>Check these first:</strong><ul>{improvement.warnings.map((w) => <li key={w}>{w}</li>)}</ul></div>
      )}
      {changed.length === 0 ? <p className="empty">No rewrites came back.</p> : (
        <ul className="compare-list">
          {changed.map((c) => (
            <li key={c.caseId} className="compare">
              <label className="check-label">
                <input type="checkbox" checked={accepted.has(c.caseId)} disabled={!c.found} onChange={(e) => toggle(c.caseId, e.target.checked)} />
                <strong>{c.caseId}</strong>
                {c.addressed.length > 0 && <span className="hint">fixes {c.addressed.join(', ')}</span>}
              </label>
              {c.changeSummary && <p className="hint">{c.changeSummary}</p>}
              {!c.found && <p className="field-error">Its original text was not found in your test cases, so it can&apos;t be applied.</p>}
              <div className="compare-grid">
                <div><span className="field-label">Before</span><pre className="original-text compare-before">{c.originalText}</pre></div>
                <div><span className="field-label">After</span><pre className="original-text compare-after">{c.improvedText}</pre></div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={accepted.size === 0} onClick={() => onApply(accepted)}>
          Approve and apply {accepted.size || ''} change{accepted.size === 1 ? '' : 's'}
        </button>
      </div>
    </>
  )
}
