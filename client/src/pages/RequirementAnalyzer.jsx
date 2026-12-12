import { useRef, useState } from 'react'
import { postJson, uploadFile } from '../api/client.js'
import Icon from '../components/Icon.jsx'
import SourceInput from '../components/sources/SourceInput.jsx'
import SourceTable from '../components/sources/SourceTable.jsx'
import AnalysisConfig from '../components/sources/AnalysisConfig.jsx'
import ConsolidatedResults from '../components/sources/ConsolidatedResults.jsx'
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
export default function RequirementAnalyzer({ onGenerateTestCases }) {
  const [project, setProject] = useState('')
  const [projects, setProjects] = useState([])
  const [sources, setSources] = useState([])
  const [scope, setScope] = useState('all')
  const [options, setOptions] = useState(DEFAULT_OPTIONS)
  const [view, setView] = useState('sources')
  const [run, setRun] = useState(null)
  const [removed, setRemoved] = useState(null) // { source, index } for Undo
  const nextNumber = useRef(1)
  const pasteCount = useRef(1)
  const aborts = useRef({})
  const cache = useRef(new Map()) // source id → { document, result }: unchanged sources are not analyzed twice

  const update = (id, patch) => setSources((list) => list.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  const newId = () => `D${nextNumber.current++}`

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

  async function analyzeAll() {
    const chosen = usable
    if (chosen.length === 0) return
    const opts = { ...options }
    if (project.trim() && !projects.includes(project.trim())) setProjects((list) => [...list, project.trim()])
    const progress = Object.fromEntries(chosen.map((s) => [s.id, 'waiting']))
    setRun((previous) => ({
      status: 'analyzing', progress, options: opts, sources: chosen.map(({ id, name, typeLabel }) => ({ id, name, typeLabel })),
      decisions: previous?.decisions ?? {}, findings: { status: 'loading', data: EMPTY_FINDINGS, warnings: [], error: '' },
      assessment: opts.assessment ? { ...IDLE_ASSESSMENT, status: 'loading' } : { ...IDLE_ASSESSMENT, status: 'off' },
    }))
    setView('results')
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
      setRun((r) => ({ ...r, status: 'failed', failed, error: failed[0]?.error ?? 'The analysis failed.' }))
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

  return (
    <section className="page analyzer">
      <div className="page-head">
        <div>
          <h1>Requirement Analyzer</h1>
          <p className="hint">Analyze requirements from multiple sources in one workspace.</p>
        </div>
        <div className="field project-field">
          <label htmlFor="project-name">Project</label>
          <input id="project-name" className="input" list="project-names" value={project} onChange={(e) => setProject(e.target.value)}
            maxLength={120} placeholder="Name this project" />
          <datalist id="project-names">{projects.map((p) => <option key={p} value={p} />)}</datalist>
        </div>
      </div>

      <div hidden={view !== 'sources'}>
        {run && (
          <p className="status status-info">
            You have results for {run.sources.length} source{run.sources.length === 1 ? '' : 's'}.{' '}
            <button type="button" className="link-btn" onClick={() => setView('results')}>View results</button>
          </p>
        )}
        <SourceInput onAddFiles={addFiles} onAddUrls={addUrls} onAddText={addText}
          existingUrls={sources.filter((s) => s.kind === 'url').map((s) => s.url)} />
        <SourceTable sources={sources} onRetry={retry} onRemove={remove}
          onToggleUse={(id, use) => update(id, { use })} onToggleAll={(use) => setSources((list) => list.map((s) => ({ ...s, use })))}
          removed={removed?.source} onUndo={undoRemove} onDismissRemoved={() => setRemoved(null)} scope={scope}
          requirementCounts={Object.fromEntries((run?.consolidated?.summaries ?? []).filter((x) => run.documents?.[x.source_id] === sources.find((s) => s.id === x.source_id)?.document).map((x) => [x.source_id, x.requirements]))} />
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
          <ConsolidatedResults
            run={run}
            setRun={setRun}
            project={project}
            onRetryFindings={retryFindings}
            onRetryAssessment={retryAssessment}
            onRetryAll={analyzeAll}
            canRetryAll={usable.length > 0}
            onGenerateTestCases={onGenerateTestCases}
          />
        </>
      )}
    </section>
  )
}
