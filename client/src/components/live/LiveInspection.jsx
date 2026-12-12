import { useState } from 'react'
import Icon from '../Icon.jsx'
import { liveApi } from './liveApi.js'
import { UrlStatus } from './UrlStatus.jsx'

const LOG_STATUS = {
  completed: ['✓', 'Completed', 'badge-good'],
  in_progress: ['◐', 'In Progress', 'badge-blue'],
  waiting: ['!', 'Waiting for User', 'badge-warn'],
  failed: ['✕', 'Failed', 'badge-bad'],
  skipped: ['–', 'Skipped', 'badge-neutral'],
}
const RUN_LABEL = { running: 'Running', paused: 'Paused', waiting: 'Waiting for you', done: 'Finished', stopped: 'Stopped', failed: 'Could not start' }

/** Screen 2: what the real browser is doing, with Pause, Resume, Stop and approvals. */
export default function LiveInspection({ run, onControl, onAnswer, onRetry, onViewResults, controlBusy, controlError }) {
  const [openShot, setOpenShot] = useState(null)
  const active = ['running', 'paused', 'waiting'].includes(run.status)
  const pages = run.pages
  const lastShot = [...pages].reverse().find((p) => p.screenshotId)
  // While a page loads, the last screenshot stays, marked as loading. After the run, the last captured page is shown.
  const live = run.current ?? {}
  const loading = active && !live.screenshotId && Boolean(lastShot)
  const current = live.screenshotId || !lastShot ? live : active ? { ...lastShot, url: live.url ?? lastShot.url } : lastShot
  const shotId = current.screenshotId
  const finished = run.urls.filter((u) => !['Ready for Inspection', 'Inspecting'].includes(u.status)).length
  const consoleErrors = pages.flatMap((p) => p.consoleErrors.map((e) => ({ page: p, text: e })))
  const failedRequests = pages.flatMap((p) => p.failedRequests.map((e) => ({ page: p, text: e })))
  const blocked = pages.flatMap((p) => p.blocked.map((e) => ({ page: p, text: e })))
  const failedUrls = run.urls.filter((u) => ['Failed', 'Authentication Required', 'Skipped'].includes(u.status))

  return (
    <div className="live-inspect">
      <p className="status status-info"><Icon name="info" size={16} /> Safe inspection. Read-only. Domain{run.domains.length === 1 ? '' : 's'}: <strong>{run.domains.join(', ')}</strong>. The agent asks before it submits a form or changes data.</p>

      <div className="live-inspect-grid">
        <section className="card live-browser" aria-labelledby="browser-title">
          <h2 id="browser-title" className="visually-hidden">Live browser</h2>
          <div className="live-browser-head">
            <span className={`badge ${active ? 'badge-good' : 'badge-neutral'}`}><span aria-hidden="true">●</span> {RUN_LABEL[run.status]}</span>
            <span className="hint">A real browser is performing these actions. This is not a simulation.</span>
          </div>
          <div className="live-address mono" aria-label="Current address">{current.url ?? run.urls[0]?.url}</div>
          <div className="live-screen">
            {shotId
              ? <><img src={liveApi.screenshotUrl(run.id, shotId)} alt={`Screenshot of ${current.title || current.url || 'the page'}`} className={loading ? 'live-dim' : ''} />
                {loading && <span className="live-loading badge badge-blue"><span className="spinner" aria-hidden="true" /> Loading {live.url}…</span>}</>
              : <div className="live-screen-empty hint">{active ? 'Waiting for the first screenshot…' : 'No screenshot was captured.'}</div>}
          </div>
          <dl className="live-facts">
            <div><dt>Page title</dt><dd>{loading ? 'Loading…' : current.title || '—'}</dd></div>
            <div><dt>Browser</dt><dd>{run.settings.browser} · {run.settings.viewport.preset}</dd></div>
            <div><dt>Progress</dt><dd>{finished} of {run.urls.length} URLs · {pages.length} page{pages.length === 1 ? '' : 's'}</dd></div>
          </dl>
          <div className="live-controls" role="group" aria-label="Run controls">
            <button type="button" className="btn" disabled={!active || run.status === 'paused' || controlBusy} onClick={() => onControl('pause')}>Pause</button>
            <button type="button" className="btn" disabled={run.status !== 'paused' || controlBusy} onClick={() => onControl('resume')}>Resume</button>
            <button type="button" className="btn btn-danger" disabled={!active || controlBusy} onClick={() => onControl('stop')}>Stop</button>
            {!active && <button type="button" className="btn btn-primary" onClick={onViewResults}>View results <Icon name="arrow" size={14} /></button>}
            {active && run.pages.length > 0 && <button type="button" className="link-btn" onClick={onViewResults}>View results so far</button>}
          </div>
          {controlError && <p className="status status-error" role="alert">{controlError}</p>}
          {run.notice && <p className="status status-warning">{run.notice}</p>}
          <p className="hint">Labels on the page show what the agent saw. They do not prove that a feature works.</p>
        </section>

        <section className="card" aria-labelledby="activity-title">
          <h2 id="activity-title" className="card-title">AI Agent Activity</h2>
          {run.approval && (
            <div className="status status-warning live-approval" role="alertdialog" aria-labelledby="approval-text">
              <strong id="approval-text">{run.approval.text}</strong>
              <p>{run.approval.detail}</p>
              <div className="live-controls">
                <button type="button" className="btn btn-primary" onClick={() => onAnswer('approve')}>Approve once</button>
                <button type="button" className="btn" onClick={() => onAnswer('skip')}>Skip this step</button>
              </div>
            </div>
          )}
          <ol className="live-log" aria-live="polite">
            {run.log.map((entry) => {
              const [symbol, label, tone] = LOG_STATUS[entry.status] ?? LOG_STATUS.completed
              return (
                <li key={entry.id}>
                  <span className="live-log-n">{entry.id}</span>
                  <span className="live-log-text">{entry.text}</span>
                  <span className={`badge ${tone}`}><span aria-hidden="true">{symbol}</span> {label}</span>
                </li>
              )
            })}
          </ol>
        </section>
      </div>

      <div className="live-inspect-grid">
        <section className="card" aria-labelledby="queue-title">
          <h2 id="queue-title" className="card-title">URL queue <span className="hint">One failure does not stop the rest</span></h2>
          <ul className="live-queue">
            {run.urls.map((u) => (
              <li key={u.id}>
                <span className="mono">{u.url}</span>
                <UrlStatus status={u.status} />
                {(u.error || u.note) && <p className="hint">{u.error || u.note}</p>}
              </li>
            ))}
          </ul>
          {!active && failedUrls.length > 0 && (
            <div className="live-retry">
              <p>Partial result: {run.urls.filter((u) => u.status === 'Accessible').length} of {run.urls.length} URLs were inspected. The others are still listed in your results.</p>
              <button type="button" className="btn" onClick={() => onRetry(failedUrls.map((u) => u.id))}><Icon name="refresh" size={14} /> Retry {failedUrls.length === 1 ? 'this URL' : `these ${failedUrls.length} URLs`}</button>
            </div>
          )}
        </section>

        <section className="card" aria-labelledby="evidence-title">
          <h2 id="evidence-title" className="card-title">Captured evidence</h2>
          <div className="live-thumbs">
            {pages.filter((p) => p.screenshotId).map((p) => (
              <button key={p.id} type="button" className="live-thumb" onClick={() => setOpenShot(p)}>
                <img src={liveApi.screenshotUrl(run.id, p.screenshotId)} alt="" />
                <span>{p.screenshotId} · {p.label || p.title || p.url}</span>
              </button>
            ))}
            {!pages.some((p) => p.screenshotId) && <p className="hint">No screenshots yet.</p>}
          </div>
          <EvidenceList title="Console errors" items={consoleErrors} />
          <EvidenceList title="Failed network requests" items={failedRequests} />
          <EvidenceList title="Blocked by the safety rules" items={blocked} />
        </section>
      </div>

      {openShot && <ScreenshotDialog runId={run.id} page={openShot} onClose={() => setOpenShot(null)} />}
    </div>
  )
}

function EvidenceList({ title, items }) {
  return (
    <details className="source live-evidence">
      <summary>{title} <span className="badge badge-neutral">{items.length}</span></summary>
      {items.length === 0 ? <p className="hint">None.</p> : (
        <ul>{items.map((item, i) => <li key={i}><span className="hint">{item.page.id}</span> <span className="mono">{item.text}</span></li>)}</ul>
      )}
    </details>
  )
}

export function ScreenshotDialog({ runId, page, onClose }) {
  return (
    <dialog className="dialog dialog-wide" aria-labelledby="shot-title" ref={(el) => { if (el && !el.open) el.showModal() }} onCancel={(e) => { e.preventDefault(); onClose() }}>
      <div className="dialog-head">
        <h2 id="shot-title">{page.screenshotId} · {page.title || page.url}</h2>
        <button type="button" className="icon-btn" aria-label="Close" autoFocus onClick={onClose}><Icon name="close" /></button>
      </div>
      <p className="hint mono">{page.url}</p>
      <img className="live-shot-full" src={liveApi.screenshotUrl(runId, page.screenshotId)} alt={`Screenshot of ${page.title || page.url}. Password fields are masked.`} />
    </dialog>
  )
}
