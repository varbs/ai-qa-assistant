import { useEffect, useMemo, useRef, useState } from 'react'
import { postJson } from '../api/client.js'
import Tabs from '../components/Tabs.jsx'
import Icon from '../components/Icon.jsx'
import BugInput from '../components/bugs/BugInput.jsx'
import AnalysisPanel from '../components/bugs/AnalysisPanel.jsx'
import ReportEditor from '../components/bugs/ReportEditor.jsx'
import ScreenshotAnalyzer from '../components/bugs/ScreenshotAnalyzer.jsx'
import QualityChecker from '../components/bugs/QualityChecker.jsx'
import SimilarReports from '../components/bugs/SimilarReports.jsx'
import ImpactPanel from '../components/bugs/ImpactPanel.jsx'
import BugHistory from '../components/bugs/BugHistory.jsx'
import ReportDialog from '../components/bugs/ReportDialog.jsx'
import { checkAttachment, reportFromAnalysis, editedFields, findSimilar, bugReportMarkdown, emptyReport } from '../utils/bugReport.js'
import { listReports, saveReport, deleteReport, startFreshHistory } from '../utils/bugStore.js'
import { copyText, download } from '../utils/clipboard.js'
import { fileName } from '../utils/exporters.js'
import { titleFrom, useHistoryRecord } from '../components/history/useHistoryRecord.js'
import ReopenBanner from '../components/history/ReopenBanner.jsx'
import HistorySaveBar from '../components/history/HistorySaveBar.jsx'
import ProjectScopeBar from '../components/projects/ProjectScopeBar.jsx'
import { useProject } from '../components/projects/projectContext.js'

const EMPTY_INPUT = {
  description: '', platform: '', preconditions: '', steps: '',
  environment: { browser: '', os: '', device: '', appVersion: '', build: '' },
}
const TABS = [
  { key: 'workspace', label: 'Bug Report Workspace', icon: 'bug' },
  { key: 'history', label: 'Bug Report History', icon: 'file' },
]
const AI_FIELDS = ['category', 'severity', 'priority']
const FIELD_LABELS = {
  title: 'Title', description: 'Description', preconditions: 'Preconditions', steps: 'Steps to Reproduce', expected: 'Expected Result',
  actual: 'Actual Result', environment: 'Environment', severity: 'Severity', priority: 'Priority', category: 'Category',
}

// The file as base64, without the "data:...;base64," prefix.
function toBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(new Error(`${file.name} could not be read.`))
    reader.readAsDataURL(file)
  })
}

// An image that the browser cannot draw is damaged, whatever its name says.
async function imageOpens(file) {
  if (typeof createImageBitmap !== 'function') return true
  try {
    const bitmap = await createImageBitmap(file)
    bitmap.close?.()
    return true
  } catch {
    return false
  }
}

// reopen: a bug report opened from History ({ id, mode: 'continue'|'rerun', activity, version }).
export default function BugReportAssistant({ reopen, projectNav }) {
  const { currentId } = useProject()
  const [tab, setTab] = useState('workspace')
  const [input, setInput] = useState(EMPTY_INPUT)
  const [files, setFiles] = useState([])
  const [fileProblems, setFileProblems] = useState([])
  const [run, setRun] = useState({ status: 'idle' })
  const [draft, setDraft] = useState(null) // { report, origins }
  const [accepted, setAccepted] = useState(false)
  const [usedSuggestion, setUsedSuggestion] = useState(false)
  const [saved, setSaved] = useState(null)
  const [message, setMessage] = useState('')
  const [notice, setNotice] = useState('')
  const [regenerating, setRegenerating] = useState(false)
  const [pendingRegen, setPendingRegen] = useState(null)
  const [store, setStore] = useState({ status: 'loading', reports: [], error: '' })
  const [viewing, setViewing] = useState(null)
  const regenDialog = useRef(null)
  const nextFileId = useRef(1)
  const filesRef = useRef(files)
  filesRef.current = files
  const history = useHistoryRecord('bug')
  const [opened, setOpened] = useState(null)
  const [seenReopen, setSeenReopen] = useState(null)

  // Opened from History: your notes and the report come back. Attachments were never stored.
  if (reopen && reopen.id !== seenReopen) {
    setSeenReopen(reopen.id)
    const saved = reopen.version?.inputSnapshot ?? {}
    const result = reopen.version?.resultSnapshot ?? {}
    setInput({ ...EMPTY_INPUT, ...Object.fromEntries(['description', 'platform', 'preconditions', 'steps'].map((k) => [k, String(saved[k] ?? '')])), environment: { ...EMPTY_INPUT.environment, ...(saved.environment ?? {}) } })
    setFiles([])
    setFileProblems([])
    setRun(result.analysis ? { status: 'done', result: result.analysis } : { status: 'idle' })
    setDraft(result.report ? { report: { ...emptyReport(), ...result.report }, origins: result.origins ?? {} } : null)
    setSaved(null)
    setAccepted(false)
    setUsedSuggestion(false)
    setNotice(saved.attachments?.length ? `Attachments are not stored in History (${saved.attachments.map((a) => a.name).join(', ')}). Attach them again if you analyze again.` : '')
    setTab('workspace')
    setOpened(reopen)
    history.adopt(reopen.activity, reopen.version)
  }

  // Your notes, the names and sizes of attachments (never the files), and the report.
  function saveToHistory({ report, origins, analysis }, { status, label, changeNote }) {
    return history.save({
      title: titleFrom(report?.title, input.description), sourceType: 'text', status, label, changeNote,
      input: { ...input, attachments: files.map((f) => ({ name: f.name, sizeBytes: f.size, kind: f.kind })) },
      result: { report, origins, reportId: report?.id || null, analysis },
    })
  }

  function reload() {
    try {
      // Bug Report History shows the current project's reports only.
      setStore({ status: 'ready', reports: currentId ? listReports().filter((r) => r.projectId === currentId) : [], error: '' })
    } catch (err) {
      setStore({ status: 'error', reports: [], error: err.message })
    }
  }
  useEffect(() => {
    let live = true
    Promise.resolve().then(() => { if (live) reload() })
    return () => { live = false }
    // Runs once: the page starts fresh (a new key) whenever the current project changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // Free the image previews when the page closes.
  useEffect(() => () => filesRef.current.forEach((f) => f.url && URL.revokeObjectURL(f.url)), [])

  function flash(text) {
    setMessage(text)
    setTimeout(() => setMessage(''), 4000)
  }

  async function addFiles(list) {
    const problems = []
    const added = []
    for (const file of list) {
      const head = new Uint8Array(await file.slice(0, 8).arrayBuffer())
      const check = checkAttachment(file, head, [...files, ...added])
      if (check.problem) { problems.push({ name: file.name, problem: check.problem }); continue }
      if (check.kind !== 'pdf' && !(await imageOpens(file))) {
        problems.push({ name: file.name, problem: 'The image could not be opened. It may be damaged.' })
        continue
      }
      added.push({ id: nextFileId.current++, file, name: file.name, size: file.size, kind: check.kind, url: check.kind === 'pdf' ? null : URL.createObjectURL(file) })
    }
    setFileProblems(problems)
    if (added.length) setFiles((current) => [...current, ...added])
  }

  function removeFile(id) {
    const file = files.find((f) => f.id === id)
    if (file?.url) URL.revokeObjectURL(file.url)
    setFiles((current) => current.filter((f) => f.id !== id))
    setFileProblems([])
  }

  async function requestAnalysis() {
    const attachments = await Promise.all(files.map(async (f) => ({ name: f.name, type: f.file.type, data: await toBase64(f.file) })))
    return postJson('/api/bug-reports/analyze', { ...input, attachments }, { timeoutMs: 180000 })
  }

  function applyResult(result, keep = {}) {
    const next = reportFromAnalysis(result, input)
    const base = draft?.report
    const report = { ...next.report, id: base?.id ?? '', status: base?.status ?? 'Open', createdAt: base?.createdAt }
    const origins = { ...next.origins }
    for (const key of Object.keys(keep)) { report[key] = keep[key]; origins[key] = 'edited' }
    setRun({ status: 'done', result })
    setDraft({ report, origins })
    setAccepted(false)
    setUsedSuggestion(false)
    setSaved(null)
    const again = Boolean(history.activityId)
    saveToHistory({ report, origins, analysis: result }, { status: 'draft', label: again ? 'Analyzed again' : 'Draft', changeNote: again ? 'New AI draft from your notes.' : 'AI draft. Not saved as a bug report yet.' })
  }

  async function analyze() {
    setRun({ status: 'analyzing', fileCount: files.length })
    setNotice('')
    try {
      applyResult(await requestAnalysis())
    } catch (err) {
      setRun({ status: 'failed', error: err.message })
    }
  }

  async function regenerate() {
    setRegenerating(true)
    try {
      const result = await requestAnalysis()
      if (draft && editedFields(draft.origins).length > 0) {
        setPendingRegen(result)
        regenDialog.current?.showModal()
      } else {
        applyResult(result)
        flash('Report regenerated.')
      }
    } catch (err) {
      flash(`Regenerate failed: ${err.message} Your report is unchanged.`)
    } finally {
      setRegenerating(false)
    }
  }

  function finishRegen(choice) {
    regenDialog.current?.close()
    const result = pendingRegen
    setPendingRegen(null)
    if (!result || choice === 'cancel') return flash('Regenerate cancelled. Your report is unchanged.')
    if (choice === 'replace') applyResult(result)
    else applyResult(result, Object.fromEntries(editedFields(draft.origins).map((k) => [k, draft.report[k]])))
    flash(choice === 'replace' ? 'Report regenerated. Your edits were replaced.' : 'Report regenerated. Your edits were kept.')
  }

  function edit(key, value) {
    setDraft((d) => ({ report: { ...d.report, [key]: value }, origins: key in d.origins ? { ...d.origins, [key]: 'edited' } : d.origins }))
    setSaved(null)
  }

  function accept() {
    const a = run.result.analysis
    setDraft((d) => ({
      report: { ...d.report, ...Object.fromEntries(AI_FIELDS.map((k) => [k, a[k].value])) },
      origins: { ...d.origins, ...Object.fromEntries(AI_FIELDS.map((k) => [k, 'ai'])) },
    }))
    setAccepted(true)
  }

  function useSuggestion() {
    const s = run.result.screenshot
    setDraft((d) => ({
      report: { ...d.report, title: s.suggestedTitle || d.report.title, description: s.suggestedDescription || d.report.description },
      origins: { ...d.origins, title: s.suggestedTitle ? 'ai' : d.origins.title, description: s.suggestedDescription ? 'ai' : d.origins.description },
    }))
    setUsedSuggestion(true)
  }

  function save() {
    try {
      const wasSaved = Boolean(draft.report.id)
      if (!wasSaved && !currentId) { flash('Choose or create a project first. The report is not saved yet.'); return }
      // A report keeps the project it was first saved to.
      const result = saveReport(wasSaved ? draft.report : { ...draft.report, projectId: currentId })
      setDraft((d) => ({ ...d, report: { ...d.report, id: result.id, createdAt: result.createdAt, status: result.status } }))
      setSaved({ id: result.id, updated: wasSaved })
      reload()
      saveToHistory({ report: { ...draft.report, id: result.id, createdAt: result.createdAt, status: result.status }, origins: draft.origins, analysis: run.status === 'done' ? run.result : undefined },
        { status: 'completed', label: wasSaved ? 'Updated' : 'Saved', changeNote: `${wasSaved ? 'Updated' : 'Saved'} as ${result.id}.` })
    } catch (err) {
      flash(err.message)
    }
  }

  async function copy() {
    flash(await copyText(bugReportMarkdown(draft.report)) ? 'Report copied to the clipboard.' : 'Could not copy. Use Export instead.')
  }
  const exportReport = (report) => download(fileName(report.id || 'bug-report', 'md'), bugReportMarkdown(report), 'text/markdown')

  function clearForm() {
    files.forEach((f) => f.url && URL.revokeObjectURL(f.url))
    setInput(EMPTY_INPUT)
    setFiles([])
    setFileProblems([])
    setRun({ status: 'idle' })
    setDraft(null)
    setSaved(null)
    setNotice('')
    setOpened(null)
    history.reset() // the next report is a new History activity
  }

  // Opens a saved report in the workspace. Attachments were never stored, so only their names come back.
  function openInWorkspace(report, { copy: asCopy = false } = {}) {
    clearForm()
    const body = asCopy ? { ...report, id: '', title: `${report.title} (copy)`, status: 'Open', createdAt: undefined } : report
    setDraft({ report: { ...emptyReport(), ...body }, origins: Object.fromEntries(['title', 'description', 'preconditions', 'steps', 'expected', 'actual', 'environment', ...AI_FIELDS].map((k) => [k, 'input'])) })
    setInput({ ...EMPTY_INPUT, description: [report.description, report.actual].filter(Boolean).join('\n\n'), platform: report.platform || '', preconditions: report.preconditions, steps: report.steps })
    setNotice(asCopy ? `This is a copy of ${report.id}. Save it to give it a new Bug ID.` : `Editing ${report.id}. Saving updates it. Attachments are not stored, so attach them again if you re-analyze.`)
    setViewing(null)
    setTab('workspace')
  }

  function remove(id) {
    try {
      deleteReport(id)
      if (draft?.report.id === id) setDraft((d) => ({ ...d, report: { ...d.report, id: '' } }))
      reload()
    } catch (err) {
      setStore((s) => ({ ...s, status: 'error', error: err.message }))
    }
  }

  const matches = useMemo(() => (draft ? findSimilar(draft.report, store.reports) : []), [draft, store.reports])
  const hasInput = input.description || files.length || draft

  return (
    <section className="page bug-page">
      <div className="page-head">
        <div>
          <h1>Bug Report Assistant</h1>
          <p className="hint">Create structured bug reports that developers can reproduce and resolve.</p>
        </div>
        {tab === 'workspace' && <div className="page-actions"><button type="button" className="btn" onClick={clearForm} disabled={!hasInput}><Icon name="close" /> Clear Form</button></div>}
      </div>

      <ProjectScopeBar what="New bug reports" {...projectNav} />

      <Tabs tabs={TABS.map((t) => (t.key === 'history' && store.status === 'ready' ? { ...t, count: store.reports.length } : t))} value={tab} onChange={setTab} idPrefix="bug" label="Bug Report Assistant" variant="line" />

      <div id="bug-panel-workspace" role="tabpanel" aria-labelledby="bug-tab-workspace" hidden={tab !== 'workspace'}>
        <ReopenBanner reopen={opened} canRerun={input.description.trim() !== ''} busy={run.status === 'analyzing'} rerunLabel="Analyze again" onRerun={analyze} onDismiss={() => setOpened(null)} />
        {notice && <p className="status status-info" role="status">{notice}</p>}
        {draft && <HistorySaveBar history={history} dirty={false} />}
        <div className="bug-columns">
          <BugInput input={input} onChange={setInput} files={files} onAddFiles={addFiles} onRemoveFile={removeFile}
            fileProblems={fileProblems} onAnalyze={analyze} analyzing={run.status === 'analyzing'} />
          <div className="bug-side">
            <AnalysisPanel run={run} report={draft?.report ?? emptyReport()} origins={draft?.origins ?? {}} onPick={edit}
              onAccept={accept} accepted={accepted} onRetry={analyze} />
            <ScreenshotAnalyzer files={files} screenshot={run.status === 'done' ? run.result.screenshot : null} onUse={useSuggestion} used={usedSuggestion} />
          </div>
        </div>

        {draft ? (
          <div className="bug-columns bug-results">
            <ReportEditor report={draft.report} origins={draft.origins} onEdit={edit} onCopy={copy} onSave={save}
              onExport={() => exportReport(draft.report)} onRegenerate={regenerate} canRegenerate={input.description.trim() !== '' && run.status !== 'analyzing'}
              regenerating={regenerating} saved={saved} actionMessage={message} onOpenHistory={() => setTab('history')} />
            <div className="bug-side">
              <QualityChecker report={draft.report} />
              <SimilarReports matches={matches} savedCount={store.reports.filter((r) => r.id !== draft.report.id).length} onView={setViewing}
                storeError={store.status === 'error' ? store.error : ''} />
            </div>
          </div>
        ) : run.status !== 'analyzing' && (
          <section className="card empty-state">
            <span className="dropzone-icon" aria-hidden="true"><Icon name="bug" /></span>
            <h2 className="card-title">Your report preview appears here</h2>
            <p className="hint">Fill in what you observed, then analyze.</p>
          </section>
        )}
        {run.status === 'done' && <ImpactPanel impact={run.result.impactAnalysis} />}
      </div>

      <div id="bug-panel-history" role="tabpanel" aria-labelledby="bug-tab-history" hidden={tab !== 'history'}>
        <BugHistory state={store} onRetry={reload} onStartFresh={() => { try { startFreshHistory() } catch { /* reload shows the error */ } reload() }} onCreate={() => { clearForm(); setTab('workspace') }} onView={setViewing}
          onEdit={(r) => openInWorkspace(r)} onDuplicate={(r) => openInWorkspace(r, { copy: true })} onExport={exportReport} onDelete={remove} />
      </div>

      <ReportDialog report={viewing} onClose={() => setViewing(null)} onEdit={(r) => openInWorkspace(r)} />

      <dialog ref={regenDialog} className="dialog dialog-narrow" aria-labelledby="regen-title" onCancel={(e) => { e.preventDefault(); finishRegen('cancel') }}>
        <h2 className="card-title" id="regen-title">Replace your edits?</h2>
        <p>You changed {draft ? editedFields(draft.origins).map((k) => FIELD_LABELS[k] ?? k).join(', ') : ''}. A new AI draft is ready. Keep your edits and update only the other fields, or replace everything?</p>
        <div className="confirm-actions">
          <button type="button" className="btn" onClick={() => finishRegen('cancel')}>Cancel</button>
          <button type="button" className="btn" onClick={() => finishRegen('replace')}>Replace everything</button>
          <button type="button" className="btn btn-primary" onClick={() => finishRegen('keep')}>Keep my edits</button>
        </div>
      </dialog>
    </section>
  )
}
