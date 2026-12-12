import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { crossRequirements, detectUrls, mergeDetected, normalizeUrl } from '../../utils/liveUrls.js'
import { ACTIVE, DEFAULT_SETTINGS, liveApi } from './liveApi.js'
import { sourceSnapshot, titleFrom, useHistoryRecord } from '../history/useHistoryRecord.js'
import ReopenBanner from '../history/ReopenBanner.jsx'
import HistorySaveBar from '../history/HistorySaveBar.jsx'
import { LiveSteps } from './UrlStatus.jsx'
import UrlPanel from './UrlPanel.jsx'
import InspectionSettings from './InspectionSettings.jsx'
import ConfirmInspection from './ConfirmInspection.jsx'
import LiveInspection from './LiveInspection.jsx'
import LiveResults from './LiveResults.jsx'

const EMPTY_CROSS = { status: 'idle', data: null, error: '', key: '' }
const NO_CREDENTIALS = { username: '', password: '' }

/**
 * Document + Live URL Analysis. Shares the documents with the multi-source analyzer.
 * Screen 1: documents, detected URLs and settings. Screen 2: the live inspection.
 * Screen 3: the results, compared with the requirements.
 */
export default function LiveUrlAnalysis({ sourcesSection, sources, project, run, setRun, onAnalyze, onRetryAssessment, onGenerateTestCases, reopen }) {
  const [screen, setScreenState] = useState('setup')
  const top = useRef(null)
  function setScreen(next) {
    setScreenState(next)
    setTimeout(() => top.current?.scrollIntoView({ block: 'start' }), 0)
  }
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  const [credentials, setCredentials] = useState(NO_CREDENTIALS)
  const [server, setServer] = useState({ browsers: null, limits: null })
  const [confirm, setConfirm] = useState(null)
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState('')
  const [notice, setNotice] = useState(null)
  const [liveRun, setLiveRun] = useState(null)
  const [controlBusy, setControlBusy] = useState(false)
  const [controlError, setControlError] = useState('')
  const [cross, setCross] = useState(EMPTY_CROSS)
  const manualCount = useRef(1)

  const extracted = useMemo(() => sources.filter((s) => s.status === 'extracted' && s.document), [sources])
  const [urls, setUrls] = useState(() => detectUrls(extracted))
  const [removedUrls, setRemovedUrls] = useState([]) // removed by the user: not added back by a new detection
  // When the documents change, URLs are detected again; the user's edits stay.
  const [seenExtracted, setSeenExtracted] = useState(extracted)
  if (seenExtracted !== extracted) {
    setSeenExtracted(extracted)
    setUrls((previous) => mergeDetected(previous, detectUrls(extracted)).filter((u) => !removedUrls.includes(u.url)))
  }
  const history = useHistoryRecord('url-inspection')
  const savedEnds = useRef(new Set()) // runs already saved, so a finished run is saved once
  const [opened, setOpened] = useState(null)
  const [seenReopen, setSeenReopen] = useState(null)

  // Opened from History: the URLs and settings come back on the first screen. Nothing is opened
  // until you start the inspection, which checks every URL again (blocked addresses stay blocked).
  if (reopen && reopen.id !== seenReopen) {
    setSeenReopen(reopen.id)
    const input = reopen.version?.inputSnapshot ?? {}
    setUrls((input.urls ?? []).filter((u) => u?.url).map((u, i) => ({
      id: u.id ?? `H${i + 1}`, url: u.url, category: u.category ?? 'Unknown URL', places: u.places ?? [], selected: true, status: 'Detected', manual: !u.places?.length,
    })))
    setRemovedUrls([])
    if (input.settings) setSettings({ ...DEFAULT_SETTINGS, ...input.settings })
    setCredentials(NO_CREDENTIALS)
    setLiveRun(null)
    setCross(EMPTY_CROSS)
    setNotice(input.settings?.auth === 'account' ? { tone: 'warn', text: 'Passwords are never stored. Enter the test account again, or choose "Public pages only".' } : null)
    setScreenState('setup')
    setOpened(reopen)
    history.adopt(reopen.activity, reopen.version, undefined, (input.urls ?? []).map((u) => u.url).sort().join('|'))
  }

  // Saves a finished inspection: the URLs, settings (never the password), statuses, page details and
  // the comparison. Screenshots are not kept: they live on the server for one hour only.
  function saveInspection(lr, crossState, label, changeNote) {
    const list = urls.filter((u) => lr.urls.some((x) => x.id === u.id))
    const failed = !lr.pages.some((p) => p.status === 'Accessible') && lr.urls.every((u) => u.status !== 'Accessible')
    const firstError = lr.urls.find((u) => u.error)?.error
    return history.save({
      title: titleFrom(project && `${project} URL inspection`, `Inspection of ${[...new Set(lr.urls.map((u) => { try { return new URL(u.url).host } catch { return u.url } }))].join(', ')}`),
      project, sourceType: 'url', status: failed ? 'failed' : 'completed',
      errorSummary: failed ? (firstError || (lr.status === 'stopped' ? 'The inspection was stopped before any page opened.' : 'No page could be opened.')) : null,
      input: { urls: list.map(({ id, url, category, places }) => ({ id, url, category, places })), settings: lr.settings, domains: lr.domains, documents: extracted.map((x) => x.name), sources: extracted.map(sourceSnapshot) },
      result: { status: lr.status, startedAt: lr.startedAt, endedAt: lr.endedAt, urls: lr.urls, pages: lr.pages, log: lr.log, cross: crossState?.status === 'done' ? crossState.data : null },
      label, changeNote,
    }, crossState, lr.urls.map((u) => u.url).sort().join('|'))
  }

  function removeUrls(ids) {
    setRemovedUrls((list) => [...list, ...urls.filter((u) => ids.includes(u.id)).map((u) => u.url)])
    setUrls((list) => list.filter((u) => !ids.includes(u.id)))
  }

  useEffect(() => {
    liveApi.browsers().then(setServer).catch(() => setServer({ browsers: { chromium: true, firefox: false, webkit: false }, limits: null }))
  }, [])

  // The timer below always calls the newest applyRun, so it saves with the current page state.
  const latestApplyRun = useRef(null)
  useEffect(() => { latestApplyRun.current = applyRun })

  // Follows the run once a second while it is active, and copies URL statuses into the list.
  const active = liveRun && ACTIVE.includes(liveRun.status)
  useEffect(() => {
    if (!active) return undefined
    const id = liveRun.id
    const timer = setInterval(async () => {
      try {
        const { run: next } = await liveApi.state(id)
        latestApplyRun.current(next)
      } catch (err) {
        setControlError(err.status === 404 ? 'The server no longer has this run (it may have restarted).' : err.message)
        if (err.status === 404) setLiveRun((r) => ({ ...r, status: 'failed' }))
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [active, liveRun?.id])

  // Every new state from the server also updates the statuses in the URL list.
  function applyRun(next) {
    setLiveRun(next)
    const endKey = `${next.id}|${next.endedAt}`
    if (!ACTIVE.includes(next.status) && next.endedAt && !savedEnds.current.has(endKey)) {
      savedEnds.current.add(endKey)
      const again = history.continues(next.urls.map((u) => u.url).sort().join('|'))
      saveInspection(next, null, again ? 'Inspected again' : 'Inspected', `Inspection ${next.status}.`)
    }
    const byId = new Map(next.urls.map((u) => [u.id, u]))
    setUrls((list) => list.map((u) => {
      const live = byId.get(u.id)
      if (!live) return u
      return { ...u, status: live.status, error: live.error, note: live.note, suggestedCategory: live.suggestedCategory ?? u.suggestedCategory }
    }))
  }

  // The cross-reference runs once both parts are ready: the documents and the inspection.
  const requirementsReady = run?.status === 'done' && run.consolidated
  const inspectionDone = liveRun && !ACTIVE.includes(liveRun.status)
  const crossKey = liveRun && requirementsReady ? `${liveRun.id}|${liveRun.endedAt}|${run.consolidated.analysis.functional_requirements.length}|${run.sources.map((s) => s.id).join(',')}` : ''
  useEffect(() => {
    if (!inspectionDone || !requirementsReady || cross.key === crossKey) return
    runCross()
  }, [inspectionDone, requirementsReady, crossKey]) // eslint-disable-line react-hooks/exhaustive-deps

  async function runCross() {
    const requirements = crossRequirements(run.consolidated, run.sources)
    if (requirements.length === 0) {
      setCross({ status: 'waiting', data: null, error: 'No functional requirements were found in the documents, so there is nothing to compare.', key: crossKey })
      return
    }
    // With no page opened there is nothing to compare: no AI call is made.
    if (!liveRun.pages.some((p) => p.status === 'Accessible')) {
      setCross({ status: 'done', key: crossKey, error: '', data: {
        summary: 'No website could be inspected, so no requirement could be compared with a live page.',
        results: requirements.map((r) => ({ requirementId: r.id, status: 'Unable to Inspect', observed: [], assumption: '', confidence: 'Low', recommendedAction: 'Fix access to the website (sign-in, network or address) and inspect it again.' })),
        ignoredInstructions: [], warnings: [],
      } })
      return
    }
    setCross({ status: 'loading', data: null, error: '', key: crossKey })
    try {
      const data = await liveApi.cross(liveRun.id, requirements)
      const done = { status: 'done', data, error: '', key: crossKey }
      setCross(done)
      saveInspection(liveRun, done, 'Compared', 'Compared the inspected pages with the requirements.')
    } catch (err) {
      setCross({ status: 'error', data: null, error: err.message, key: crossKey })
    }
  }

  // ---------- Screen 1 actions ----------

  async function inspect(list) {
    setNotice(null)
    setStartError('')
    if (list.length === 0) return
    let results
    try {
      results = (await liveApi.checkUrls(list.map((u) => u.url))).results
    } catch (err) {
      setNotice({ tone: 'bad', text: err.message })
      return
    }
    const blocked = new Map(list.map((u, i) => [u.id, results[i]]).filter(([, r]) => !r.ok))
    if (blocked.size) {
      setUrls((all) => all.map((u) => (blocked.has(u.id) ? { ...u, status: 'Failed', blocked: true, selected: false, error: blocked.get(u.id).reason } : u)))
      setNotice({ tone: 'warn', text: `${blocked.size} URL${blocked.size === 1 ? '' : 's'} will not be opened: ${[...blocked.values()].map((r) => r.reason).join(' ')}` })
    }
    const allowed = list.filter((u) => !blocked.has(u.id))
    if (allowed.length === 0) return
    if (settings.auth === 'account' && (!credentials.username.trim() || !credentials.password)) {
      setNotice({ tone: 'bad', text: 'Enter the test user name and password in the settings, or choose "Public pages only".' })
      return
    }
    setUrls((all) => all.map((u) => (allowed.some((a) => a.id === u.id) ? { ...u, selected: true, status: ['Detected', 'Failed', 'Skipped', 'Authentication Required', 'Accessible'].includes(u.status) ? 'Ready for Inspection' : u.status } : u)))
    setConfirm(allowed)
  }

  async function start(domains) {
    setStarting(true)
    setStartError('')
    try {
      const { run: started } = await liveApi.start({
        urls: confirm.map((u) => ({ id: u.id, url: u.url, category: u.category })),
        domains, confirmed: true, settings,
        ...(settings.auth === 'account' && { credentials }),
      })
      setCredentials((c) => ({ ...c, password: '' })) // the password is not kept in the page
      applyRun(started)
      setCross(EMPTY_CROSS)
      setControlError('')
      setConfirm(null)
      setScreen('inspect')
      // The documents are analyzed while the browser works, if they changed since the last analysis.
      const current = extracted.map((s) => s.id).join(',')
      if (!run || run.status === 'failed' || run.sources.map((s) => s.id).join(',') !== current) onAnalyze({ stay: true })
    } catch (err) {
      setStartError(err.message)
    } finally {
      setStarting(false)
    }
  }

  async function addManual(raw) {
    const url = normalizeUrl(raw)
    if (!url) return 'Enter a full web address that starts with http:// or https://.'
    if (urls.some((u) => u.url === url)) return 'This URL is already in the list.'
    let check
    try {
      check = (await liveApi.checkUrls([url])).results[0]
    } catch (err) {
      return err.message
    }
    if (!check.ok) return check.reason
    setUrls((list) => [...list, { id: `M${manualCount.current++}`, url, category: 'Unknown URL', guessed: '', places: [], status: 'Detected', selected: false, origin: 'manual', note: '' }])
    return ''
  }

  async function refresh() {
    setNotice(null)
    try {
      const { results } = await liveApi.checkUrls(urls.map((u) => u.url))
      const byUrl = new Map(results.map((r) => [r.url, r]))
      setUrls((list) => list.map((u) => {
        const r = byUrl.get(u.url)
        if (!r) return u
        if (!r.ok) { return { ...u, status: 'Failed', blocked: true, selected: false, error: r.reason } }
        if (u.blocked) return { ...u, status: 'Detected', blocked: false, error: '' }
        return u
      }))
      setNotice({ tone: 'warn', text: `Checked ${results.length} URL${results.length === 1 ? '' : 's'}: ${results.filter((r) => r.ok).length} can be inspected${results.some((r) => !r.ok) ? `, ${results.filter((r) => !r.ok).length} not allowed (private, local or invalid address)` : ''}. Nothing was opened.` })
    } catch (err) {
      setNotice({ tone: 'bad', text: err.message })
    }
  }

  // ---------- Screen 2 actions ----------

  async function control(action) {
    setControlBusy(true)
    setControlError('')
    try {
      const { run: next } = await liveApi[action](liveRun.id)
      applyRun(next)
    } catch (err) {
      setControlError(err.message)
    } finally {
      setControlBusy(false)
    }
  }
  async function answer(decision) {
    try {
      const { run: next } = await liveApi.answer(liveRun.id, liveRun.approval.id, decision)
      applyRun(next)
    } catch (err) {
      setControlError(err.message)
    }
  }
  async function retry(ids) {
    setControlError('')
    try {
      const { run: next } = await liveApi.retry(liveRun.id, ids)
      applyRun(next)
    } catch (err) {
      setControlError(err.message)
    }
  }

  const stepDone = screen === 'results' && cross.status === 'done' ? 4 : inspectionDone ? 3 : extracted.length ? 1 : 0
  const stepCurrent = screen === 'setup' ? (extracted.length ? 2 : 1) : screen === 'inspect' ? 3 : 4

  return (
    <div className="live" ref={top}>
      <div className="live-top">
        <LiveSteps current={stepCurrent} done={stepDone} />
        {liveRun && (
          <div className="live-screen-nav" role="group" aria-label="Screens">
            <button type="button" className={`btn btn-sm ${screen === 'setup' ? 'btn-primary' : ''}`} aria-pressed={screen === 'setup'} onClick={() => setScreen('setup')}>Documents and URLs</button>
            <button type="button" className={`btn btn-sm ${screen === 'inspect' ? 'btn-primary' : ''}`} aria-pressed={screen === 'inspect'} onClick={() => setScreen('inspect')}>Inspection</button>
            <button type="button" className={`btn btn-sm ${screen === 'results' ? 'btn-primary' : ''}`} aria-pressed={screen === 'results'} onClick={() => setScreen('results')}>Results</button>
          </div>
        )}
      </div>

      <ReopenBanner reopen={opened} canRerun={urls.some((u) => u.selected) && !active} busy={Boolean(active)} rerunLabel="Inspect again"
        onRerun={() => inspect(urls.filter((u) => u.selected))} onDismiss={() => setOpened(null)} />
      {liveRun && inspectionDone && <HistorySaveBar history={history} dirty={false} />}

      <div hidden={screen !== 'setup'}>
        {sourcesSection}
        <UrlPanel urls={urls} setUrls={setUrls} onRemove={removeUrls} sourceCount={new Set(urls.flatMap((u) => u.places.map((p) => p.sourceId))).size}
          busy={Boolean(active)} onInspect={inspect} onAddManual={addManual} onRefresh={refresh} notice={notice} />
        <InspectionSettings settings={settings} setSettings={setSettings} browsers={server.browsers} limits={server.limits}
          credentials={credentials} setCredentials={setCredentials} disabled={Boolean(active)} />
        {active && <p className="status status-info">An inspection is running. <button type="button" className="link-btn" onClick={() => setScreen('inspect')}>Open it</button></p>}
        <div className="live-start">
          <button type="button" className="btn btn-primary btn-lg" disabled={Boolean(active) || !urls.some((u) => u.selected)} onClick={() => inspect(urls.filter((u) => u.selected))}>
            <Icon name="sparkle" size={16} /> Start URL Inspection
          </button>
          {!urls.some((u) => u.selected) && <span className="hint">Select at least one URL.</span>}
        </div>
      </div>

      {screen === 'inspect' && liveRun && (
        <LiveInspection run={liveRun} onControl={control} onAnswer={answer} onRetry={retry} onViewResults={() => setScreen('results')}
          controlBusy={controlBusy} controlError={controlError} />
      )}
      {screen === 'results' && liveRun && (
        <LiveResults project={project} run={run} setRun={setRun} liveRun={liveRun} urls={urls}
          cross={cross} onRunCross={runCross} onRetryAssessment={onRetryAssessment} onAnalyze={() => onAnalyze({ stay: true })} onGenerateTestCases={onGenerateTestCases} />
      )}

      {confirm && (
        <ConfirmInspection urls={confirm} settings={settings} starting={starting} error={startError}
          onCancel={() => { setConfirm(null); setStartError('') }} onConfirm={start} />
      )}
    </div>
  )
}
