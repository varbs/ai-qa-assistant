import { useRef, useState } from 'react'
import { postJson, uploadFile } from '../api/client.js'
import Icon from '../components/Icon.jsx'
import SourceInput from '../components/sources/SourceInput.jsx'
import SourceTable from '../components/sources/SourceTable.jsx'
import AnalysisConfig from '../components/sources/AnalysisConfig.jsx'
import ConsolidatedResults from '../components/sources/ConsolidatedResults.jsx'
import LiveUrlAnalysis from '../components/live/LiveUrlAnalysis.jsx'
import Tabs from '../components/Tabs.jsx'
import { sourceSnapshot, titleFrom, useHistoryRecord } from '../components/history/useHistoryRecord.js'
import ReopenBanner from '../components/history/ReopenBanner.jsx'
import HistorySaveBar from '../components/history/HistorySaveBar.jsx'
import ProjectScopeBar from '../components/projects/ProjectScopeBar.jsx'
import { useProject } from '../components/projects/projectContext.js'
import { googleLinkKind } from '../utils/documentFormat.js'
import {
  DEFAULT_OPTIONS, EMPTY_FINDINGS, comparisonPayload, consolidate, sourceFileProblem, usableSources,
} from '../utils/multiSource.js'

const TYPE_LABELS = { PDF: 'PDF', DOCX: 'Word', TXT: 'Text', Markdown: 'Markdown', Excel: 'Excel' }
const LONG = { timeoutMs: 5 * 60 * 1000 }
const IDLE_ASSESSMENT = { status: 'idle', data: null, warnings: [], error: '', overrides: {}, selected: [] }
const PRIVATE_MESSAGE = 'This file is private. Signing in to Google is not supported yet. Share it as "Anyone with the link can view", then retry.'

/**
 * The Requirement Analyzer: add several sources (files, Google links, pasted text),
 * check what was extracted, then analyze them together.
 * Uploaded files are kept in this page's memory only, never stored on the server.
 */
const sourceKey = (list) => list.map((s) => `${s.kind}:${s.url ?? s.name}`).sort().join('|')

// reopen: an analysis or automation assessment opened from History.
export default function RequirementAnalyzer({ onGenerateTestCases, reopen, projectNav, automationRequest }) {
  // New analyses are saved to the current project; its name titles them.
  const project = useProject().current?.name ?? ''
  const [automationNotice, setAutomationNotice] = useState(false)
  const [seenAutomation, setSeenAutomation] = useState(null)
  const [focusTab, setFocusTab] = useState(null)
  const [sources, setSources] = useState([])
  const [scope, setScope] = useState('all')
  const [options, setOptions] = useState(DEFAULT_OPTIONS)
  const [mode, setMode] = useState('multi') // 'multi' | 'live'
  const [view, setView] = useState('sources')
  const [run, setRun] = useState(null)
  const [removed, setRemoved] = useState(null) // { source, index } for Undo
  const nextNumber = useRef(1)
  const pasteCount = useRef(1)
  const aborts = useRef({})
  const cache = useRef(new Map()) // source id → { document, result }: unchanged sources are not analyzed twice
  const reqHistory = useHistoryRecord('requirement')
  const autoHistory = useHistoryRecord('automation')
  const [opened, setOpened] = useState(null)
  const [seenReopen, setSeenReopen] = useState(null)

  // Opened from History: the sources come back from their saved text (files are not stored),
  // with the saved results. Analyzing again uses that text, so nothing has to be uploaded.
  // A URL inspection brings back its documents here; the URLs and settings go to the live screen.
  // The Automation Assessment entry in the sidebar opens the assessment of the current results,
  // or explains how to get one. It is not a separate tool.
  if (automationRequest && automationRequest !== seenAutomation) {
    setSeenAutomation(automationRequest)
    setMode('multi')
    if (run?.status === 'done') {
      setView('results')
      setFocusTab({ id: automationRequest, tab: 'assessment' })
      setAutomationNotice(false)
    } else {
      setView('sources')
      setAutomationNotice(true)
    }
  }
  if (reopen && reopen.id !== seenReopen && reopen.activity.module === 'url-inspection') {
    setSeenReopen(reopen.id)
    const input = reopen.version?.inputSnapshot ?? {}
    setSources((input.sources ?? []).filter((x) => x?.document).map((x) => ({ ...x, use: x.use !== false, status: 'extracted', error: '', step: '' })))
    setRun(null)
    setView('sources')
    setMode('live')
    setOpened(null)
  }
  if (reopen && reopen.id !== seenReopen && ['requirement', 'automation'].includes(reopen.activity.module)) {
    setSeenReopen(reopen.id)
    const input = reopen.version?.inputSnapshot ?? {}
    const saved = reopen.version?.resultSnapshot ?? {}
    const restored = (input.sources ?? []).filter((x) => x?.document).map((x) => ({ ...x, use: x.use !== false, status: 'extracted', error: '', step: '' }))
    setSources(restored)
    if (input.options) setOptions({ ...DEFAULT_OPTIONS, ...input.options })
    setMode('multi')
    const restoredRun = saved.consolidated ? {
      status: 'done', progress: {}, options: input.options ?? DEFAULT_OPTIONS, decisions: saved.decisions ?? {},
      sources: restored.map(({ id, name, typeLabel }) => ({ id, name, typeLabel })), failed: saved.failed ?? [],
      consolidated: saved.consolidated, documents: Object.fromEntries(restored.map((x) => [x.id, x.document])),
      findings: saved.findingsState ?? { status: 'off', data: EMPTY_FINDINGS, warnings: [], error: '' },
      assessment: saved.assessmentState ?? { ...IDLE_ASSESSMENT, status: 'off' },
    } : null
    setRun(restoredRun)
    setView(restoredRun ? 'results' : 'sources')
    setOpened(reopen)
    const marker = restoredRun && { decisions: restoredRun.decisions, overrides: restoredRun.assessment.overrides }
    const key = sourceKey(restored)
    if (reopen.activity.module === 'automation') { autoHistory.adopt(reopen.activity, reopen.version, marker, key); reqHistory.reset() }
    else { reqHistory.adopt(reopen.activity, reopen.version, marker, key); autoHistory.reset() }
  }

  // The analysis is one activity; the automation assessment of it is another.
  function saveRunToHistory(r, chosen, { label, changeNote, onlyChanged = false } = {}) {
    const key = sourceKey(chosen)
    const input = { sources: chosen.map(sourceSnapshot), options: r.options, project, sourceLabel: `${chosen.length} source${chosen.length === 1 ? '' : 's'}` }
    const base = { title: titleFrom(project && `${project} requirements`, chosen.map((x) => x.name).join(', ')), project, sourceType: chosen.length > 1 ? 'multi' : chosen[0]?.kind === 'url' ? 'url' : chosen[0]?.kind === 'text' ? 'text' : 'document' }
    const marker = { decisions: r.decisions, overrides: r.assessment?.overrides }
    if (r.status === 'failed') {
      return reqHistory.save({ ...base, status: 'failed', errorSummary: r.error, input, result: { failed: r.failed }, label: 'Failed', changeNote: r.error }, marker, key)
    }
    const again = reqHistory.continues(key)
    if (!onlyChanged || r.decisions !== reqHistory.marker?.decisions) {
      reqHistory.save({
        ...base, status: 'completed', input, label: label ?? (again ? 'Analyzed again' : 'Created'), changeNote: changeNote ?? (again ? 'Analyzed the same sources again.' : ''),
        result: { consolidated: r.consolidated, findings: r.findings?.data, findingsState: r.findings, assessment: r.assessment?.data, assessmentState: r.assessment, decisions: r.decisions, failed: r.failed },
      }, marker, key)
    }
    if (r.assessment?.status === 'done' && r.assessment.data?.scenarios?.length && (!onlyChanged || r.assessment.overrides !== autoHistory.marker?.overrides)) {
      const autoAgain = autoHistory.continues(key)
      autoHistory.save({
        ...base, title: titleFrom(project && `${project} automation assessment`, `Automation assessment: ${chosen.map((x) => x.name).join(', ')}`), status: 'completed', input,
        label: label ?? (autoAgain ? 'Assessed again' : 'Created'), changeNote: changeNote ?? '',
        result: { consolidated: r.consolidated, assessment: r.assessment.data, assessmentState: r.assessment, overrides: r.assessment.overrides, decisions: r.decisions },
      }, marker, key)
    }
    return null
  }

  const update = (id, patch) => setSources((list) => list.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  // Skips ids already in use, such as those of sources reopened from History.
  const newId = () => {
    let id
    do { id = `D${nextNumber.current++}` } while (sources.some((x) => x.id === id))
    return id
  }

  // ---------- Adding sources: each is extracted on its own, with real progress ----------

  async function extract(source) {
    update(source.id, { status: 'processing', step: source.kind === 'url' ? 'Fetching from Google…' : 'Uploading…', error: '' })
    try {
      let document
      if (source.kind === 'url') {
        document = (await postJson('/api/requirements/fetch-url', { url: source.url }, { timeoutMs: 30000 })).document
      } else {
        const upload = uploadFile('/api/requirements/extract', source.file, {
          onProgress: (percent) => update(source.id, { step: `Uploading ${percent}%` }),
          onSent: () => update(source.id, { step: 'Reading text and structure…' }),
        })
        aborts.current[source.id] = upload.abort
        document = (await upload.promise).document
      }
      if (document.tooLong) {
        update(source.id, { status: 'failed', document, step: '', error: `Too long to analyze at once (${document.stats.characters.toLocaleString()} of ${document.maxChars.toLocaleString()} characters). Split it into smaller files.`, retryable: false })
        return
      }
      update(source.id, {
        status: 'extracted', document, step: '',
        // A Google link is shown by its document's title once read.
        ...(source.kind === 'url' && document.fileName && { name: document.fileName }),
        typeLabel: source.kind === 'file' ? TYPE_LABELS[document.formatLabel] ?? document.formatLabel : source.typeLabel,
      })
    } catch (err) {
      if (err.cancelled) return
      if (source.kind === 'url' && err.status === 403) {
        update(source.id, { status: 'auth', step: '', error: PRIVATE_MESSAGE, retryable: true })
      } else {
        update(source.id, { status: 'failed', step: '', error: err.message, retryable: true })
      }
    } finally {
      delete aborts.current[source.id]
    }
  }

  function add(list) {
    setSources((current) => [...current, ...list])
    setRemoved(null)
    for (const source of list) if (source.status === 'pending') extract(source)
  }

  function addFiles(files) {
    add([...files].map((file) => {
      const problem = sourceFileProblem(file)
      return {
        id: newId(), kind: 'file', name: file.name, file, sizeBytes: file.size, use: true,
        typeLabel: (file.name.split('.').pop() || '').toUpperCase(),
        status: problem ? 'failed' : 'pending', error: problem, retryable: false, step: '',
      }
    }))
  }

  function addUrls(urls) {
    add(urls.map((url) => ({ id: newId(), kind: 'url', name: url, url, use: true, typeLabel: googleLinkKind(url), status: 'pending', error: '', step: '' })))
  }

  function addText(text) {
    const name = `Pasted text ${pasteCount.current++}`
    const file = new File([text], `${name}.txt`, { type: 'text/plain' })
    add([{ id: newId(), kind: 'text', name, file, sizeBytes: file.size, use: true, typeLabel: 'Pasted text', status: 'pending', error: '', step: '' }])
  }

  function retry(id) {
    const source = sources.find((s) => s.id === id)
    if (source) extract(source)
  }

  function remove(id) {
    aborts.current[id]?.()
    const index = sources.findIndex((s) => s.id === id)
    if (index === -1) return
    setRemoved({ source: sources[index], index })
    setSources((list) => list.filter((s) => s.id !== id))
  }

  function undoRemove() {
    if (!removed) return
    setSources((list) => [...list.slice(0, removed.index), removed.source, ...list.slice(removed.index)])
    if (removed.source.status === 'processing') extract(removed.source)
    setRemoved(null)
  }

  // ---------- Analysis: each source on its own, then combined ----------

  const usable = usableSources(sources, scope)

  async function analyzeSource(source, setProgress) {
    const cached = cache.current.get(source.id)
    if (cached?.document === source.document) { setProgress(source.id, 'done'); return cached.result }
    setProgress(source.id, 'analyzing')
    const result = await postJson('/api/requirements/analyze-document', { fileName: source.name, blocks: source.document.blocks }, LONG)
    cache.current.set(source.id, { document: source.document, result })
    setProgress(source.id, 'done')
    return result
  }

  async function runFindings(consolidated, chosen, opts) {
    const wanted = opts.duplicates || opts.conflicts || opts.dependencies
    if (!wanted) return { status: 'off', data: EMPTY_FINDINGS, warnings: [], error: '' }
    if (consolidated.analysis.functional_requirements.length < 2) return { status: 'done', data: EMPTY_FINDINGS, warnings: [], error: '' }
    try {
      const data = await postJson('/api/requirements/cross-analyze', {
        ...comparisonPayload(consolidated, chosen),
        options: { crossDocument: opts.crossDocument, duplicates: opts.duplicates, conflicts: opts.conflicts, dependencies: opts.dependencies },
      }, LONG)
      // Decisions are kept by the pair of requirement ids, so they survive a new run.
      const duplicates = data.findings.duplicates.map((d) => ({ ...d, label: d.id, id: `${d.a.id}~${d.b.id}` }))
      return { status: 'done', data: { ...data.findings, duplicates }, warnings: data.warnings, error: '' }
    } catch (err) {
      return { status: 'error', data: EMPTY_FINDINGS, warnings: [], error: err.message }
    }
  }

  async function runAssessment(consolidated, chosen) {
    if (consolidated.analysis.functional_requirements.length === 0) return { ...IDLE_ASSESSMENT, status: 'done', data: { strategySummary: '', scenarios: [] } }
    try {
      const data = await postJson('/api/requirements/assess-automation', { ...comparisonPayload(consolidated, chosen), analysis: consolidated.analysis }, LONG)
      return { ...IDLE_ASSESSMENT, status: 'done', data: data.assessment, warnings: data.warnings }
    } catch (err) {
      return { ...IDLE_ASSESSMENT, status: 'error', error: err.message }
    }
  }

  // stay: true keeps the current screen (the live URL flow analyzes in the background).
  async function analyzeAll({ stay = false } = {}) {
    const chosen = usable
    if (chosen.length === 0) return
    const opts = { ...options }
    const progress = Object.fromEntries(chosen.map((s) => [s.id, 'waiting']))
    const decisions = run?.decisions ?? {} // kept by requirement pair, so they survive a new run
    setRun(() => ({
      status: 'analyzing', progress, options: opts, sources: chosen.map(({ id, name, typeLabel }) => ({ id, name, typeLabel })),
      decisions, findings: { status: 'loading', data: EMPTY_FINDINGS, warnings: [], error: '' },
      assessment: opts.assessment ? { ...IDLE_ASSESSMENT, status: 'loading' } : { ...IDLE_ASSESSMENT, status: 'off' },
    }))
    if (stay !== true) setView('results')
    const setProgress = (id, state) => setRun((r) => ({ ...r, progress: { ...r.progress, [id]: state } }))

    // Up to three sources at a time, so a large set does not wait on one slow file.
    const outcomes = new Array(chosen.length)
    let next = 0
    async function worker() {
      while (next < chosen.length) {
        const index = next++
        const source = chosen[index]
        try {
          outcomes[index] = { ok: true, source, result: await analyzeSource(source, setProgress) }
        } catch (err) {
          setProgress(source.id, 'failed')
          outcomes[index] = { ok: false, source, error: err.message }
        }
      }
    }
    await Promise.all([worker(), worker(), worker()])

    const analyzed = outcomes.filter((o) => o.ok).map((o) => ({ id: o.source.id, name: o.source.name, typeLabel: o.source.typeLabel, result: o.result }))
    const failed = outcomes.filter((o) => !o.ok).map((o) => ({ id: o.source.id, name: o.source.name, error: o.error }))
    if (analyzed.length === 0) {
      const error = failed[0]?.error ?? 'The analysis failed.'
      setRun((r) => ({ ...r, status: 'failed', failed, error }))
      saveRunToHistory({ status: 'failed', failed, error, options: opts }, chosen)
      return
    }
    const consolidated = consolidate(analyzed)
    const analyzedSources = chosen.filter((s) => analyzed.some((a) => a.id === s.id))
    const documents = Object.fromEntries(analyzedSources.map((s) => [s.id, s.document]))
    setRun((r) => ({ ...r, status: 'combining', failed, consolidated, documents, sources: analyzedSources.map(({ id, name, typeLabel }) => ({ id, name, typeLabel })) }))

    const [findings, assessment] = await Promise.all([
      runFindings(consolidated, analyzedSources, opts),
      opts.assessment ? runAssessment(consolidated, analyzedSources) : Promise.resolve({ ...IDLE_ASSESSMENT, status: 'off' }),
    ])
    setRun((r) => ({ ...r, status: 'done', findings, assessment }))
    saveRunToHistory({ status: 'done', options: opts, decisions, failed, consolidated, findings, assessment }, analyzedSources)
  }

  // Retries for one part of the results, without analyzing the sources again.
  async function retryFindings() {
    const chosen = run.sources
    setRun((r) => ({ ...r, findings: { ...r.findings, status: 'loading', error: '' } }))
    const findings = await runFindings(run.consolidated, chosen, run.options)
    setRun((r) => ({ ...r, findings }))
  }
  async function retryAssessment() {
    setRun((r) => ({ ...r, assessment: { ...IDLE_ASSESSMENT, status: 'loading' } }))
    const assessment = await runAssessment(run.consolidated, run.sources)
    setRun((r) => ({ ...r, assessment }))
  }

  const removedSinceRun = run?.sources?.filter((s) => !sources.some((x) => x.id === s.id)) ?? []

  const sourcesSection = (
    <>
      <SourceInput onAddFiles={addFiles} onAddUrls={addUrls} onAddText={addText}
        existingUrls={sources.filter((s) => s.kind === 'url').map((s) => s.url)} />
      <SourceTable sources={sources} onRetry={retry} onRemove={remove}
        onToggleUse={(id, use) => update(id, { use })} onToggleAll={(use) => setSources((list) => list.map((s) => ({ ...s, use })))}
        removed={removed?.source} onUndo={undoRemove} onDismissRemoved={() => setRemoved(null)} scope={scope}
        requirementCounts={Object.fromEntries((run?.consolidated?.summaries ?? []).filter((x) => run.documents?.[x.source_id] === sources.find((s) => s.id === x.source_id)?.document).map((x) => [x.source_id, x.requirements]))} />
    </>
  )

  return (
    <section className="page analyzer">
      <div className="page-head">
        <div>
          <h1>Requirement Analyzer</h1>
          <p className="hint">{mode === 'live' ? 'Analyze requirement documents and the live websites they reference.' : 'Analyze requirements from multiple sources in one workspace.'}</p>
        </div>
      </div>

      <ProjectScopeBar what="New analyses and assessments" {...projectNav} />

      {automationNotice && (
        <p className="status status-info" role="status">
          The Automation Assessment is part of an analysis. Add your requirement sources, keep "Automation feasibility assessment" selected, and analyze. The assessment then opens in its own tab of the results.{' '}
          <button type="button" className="link-btn" onClick={() => setAutomationNotice(false)}>Dismiss</button>
        </p>
      )}

      <Tabs tabs={[{ key: 'multi', label: 'Multi-source analysis' }, { key: 'live', label: 'Document + Live URL Analysis' }]} value={mode} onChange={setMode}
        idPrefix="analyzer-mode" label="Analysis type" variant="line" />

      <ReopenBanner reopen={opened} canRerun={usable.length > 0} busy={run?.status === 'analyzing' || run?.status === 'combining'} rerunLabel="Analyze again"
        onRerun={() => analyzeAll()} onDismiss={() => setOpened(null)} />

      <div role="tabpanel" id="analyzer-mode-panel-multi" aria-labelledby="analyzer-mode-tab-multi" hidden={mode !== 'multi'}>
      <div hidden={view !== 'sources'}>
        {run && (
          <p className="status status-info">
            You have results for {run.sources.length} source{run.sources.length === 1 ? '' : 's'}.{' '}
            <button type="button" className="link-btn" onClick={() => setView('results')}>View results</button>
          </p>
        )}
        {mode === 'multi' && sourcesSection}
        <AnalysisConfig scope={scope} onScope={setScope} options={options} onOptions={setOptions}
          usable={usable} sources={sources} analyzing={run?.status === 'analyzing' || run?.status === 'combining'} onAnalyze={analyzeAll} />
      </div>

      {view === 'results' && run && (
        <>
          <div className="results-nav">
            <button type="button" className="btn" onClick={() => setView('sources')}><Icon name="arrow" size={14} /> Back to sources</button>
          </div>
          {removedSinceRun.length > 0 && (
            <p className="status status-warning">
              {removedSinceRun.map((s) => s.name).join(', ')} {removedSinceRun.length === 1 ? 'was' : 'were'} removed from your sources after this analysis.
              Its requirements are still shown here. Analyze again to update the results.
            </p>
          )}
          {run.status === 'done' && (
            <HistorySaveBar history={reqHistory.activityId || !autoHistory.activityId ? reqHistory : autoHistory}
              dirty={(reqHistory.activityId && run.decisions !== reqHistory.marker?.decisions) || (autoHistory.activityId && run.assessment.overrides !== autoHistory.marker?.overrides)}
              onSave={() => saveRunToHistory(run, sources.filter((x) => run.sources.some((y) => y.id === x.id)), { label: 'Edited', changeNote: 'Saved your decisions and approach changes.', onlyChanged: true })} />
          )}
          <ConsolidatedResults
            run={run}
            setRun={setRun}
            project={project}
            onRetryFindings={retryFindings}
            onRetryAssessment={retryAssessment}
            onRetryAll={analyzeAll}
            canRetryAll={usable.length > 0}
            onGenerateTestCases={onGenerateTestCases}
            focusTab={focusTab}
          />
        </>
      )}
      </div>

      <div role="tabpanel" id="analyzer-mode-panel-live" aria-labelledby="analyzer-mode-tab-live" hidden={mode !== 'live'}>
        {(
          <LiveUrlAnalysis sourcesSection={mode === 'live' ? sourcesSection : null} sources={sources} project={project} run={run} setRun={setRun}
            reopen={reopen?.activity.module === 'url-inspection' ? reopen : null}
            onAnalyze={analyzeAll} onRetryAssessment={retryAssessment} onGenerateTestCases={onGenerateTestCases} />
        )}
      </div>
    </section>
  )
}
