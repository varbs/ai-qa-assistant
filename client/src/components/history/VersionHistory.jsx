import { useEffect, useState } from 'react'
import { compareVersions, getActivity, listVersions } from '../../utils/historyStore.js'
import { formatDate } from '../../utils/historyView.js'

const KIND = { Added: ['+', 'badge-good'], Modified: ['~', 'badge-warn'], Removed: ['−', 'badge-bad'] }
const short = (v) => {
  const text = typeof v === 'string' ? v : JSON.stringify(v)
  return text && text.length > 300 ? `${text.slice(0, 300)}…` : text
}

/** The timeline of one activity's versions, with open, compare and restore. */
export default function VersionHistory({ id, actions, reloadKey, busy }) {
  const [state, setState] = useState({ key: '', activity: null, versions: [], error: '' })
  const [retry, setRetry] = useState(0)
  const [pair, setPair] = useState({ from: '', to: '' })
  const [diff, setDiff] = useState(null)
  const [diffError, setDiffError] = useState('')
  const [comparing, setComparing] = useState(false)
  const key = `${id}|${reloadKey}|${retry}`

  useEffect(() => {
    let live = true
    Promise.all([getActivity(id), listVersions(id)])
      .then(([{ activity }, versions]) => { if (live) setState({ key, activity, versions, error: '' }) })
      .catch((err) => { if (live) setState({ key, activity: null, versions: [], error: err.message }) })
    return () => { live = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  async function compare(from, to) {
    setPair({ from, to })
    setDiff(null)
    setDiffError('')
    if (!from || !to) return
    setComparing(true)
    try { setDiff(await compareVersions(id, from, to)) } catch (err) { setDiffError(err.message) } finally { setComparing(false) }
  }

  if (state.error) {
    return (
      <div className="card status status-error" role="alert">
        <strong>Versions could not be loaded</strong><p>{state.error}</p>
        <div className="history-start"><button type="button" className="btn" onClick={() => setRetry((n) => n + 1)}>Retry</button><button type="button" className="btn" onClick={actions.back}>Back to History</button></div>
      </div>
    )
  }
  if (!state.activity) return <div aria-busy="true" aria-label="Loading versions"><span className="skeleton skeleton-row" /><span className="skeleton skeleton-row" /></div>

  const { activity, versions } = state
  const newestFirst = [...versions].reverse()
  const archived = activity.status === 'archived'
  return (
    <div className="history-detail">
      <div className="results-nav">
        <button type="button" className="btn" onClick={() => actions.open(activity.id)}>Back to activity</button>
      </div>
      <section className="card section">
        <h2 className="history-detail-title">Version history</h2>
        <p className="hint">{activity.title} · {versions.length} version{versions.length === 1 ? '' : 's'}. Versions are never overwritten. Restoring an older version creates a new one.</p>
        <ol className="history-timeline">
          {newestFirst.map((v) => {
            const current = v.id === activity.currentVersionId
            const previous = versions.find((x) => x.versionNumber === v.versionNumber - 1)
            return (
              <li key={v.id} className={current ? 'history-timeline-current' : ''}>
                <div className="item-head">
                  <strong>Version {v.versionNumber}</strong>
                  <span className="badge badge-neutral">{v.label}</span>
                  {current && <span className="badge badge-blue">Current</span>}
                </div>
                <p className="hint">{formatDate(v.createdAt)} · {v.createdBy}</p>
                {v.changeNote && <p>{v.changeNote}</p>}
                <div className="history-start">
                  <button type="button" className="btn btn-sm" onClick={() => actions.openVersion(activity.id, v)}>Open version</button>
                  {previous && <button type="button" className="btn btn-sm" onClick={() => compare(previous.id, v.id)}>Compare with previous</button>}
                  {!current && !archived && <button type="button" className="btn btn-sm" disabled={busy} onClick={() => actions.restoreVersion(activity.id, v)}>Restore as new version</button>}
                </div>
              </li>
            )
          })}
        </ol>
      </section>

      {versions.length > 1 && (
        <section className="card section" aria-labelledby="compare-title">
          <h3 id="compare-title">Compare versions</h3>
          <div className="history-filters">
            <label>From (older)
              <select className="input input-sm" value={pair.from} onChange={(e) => compare(e.target.value, pair.to)}>
                <option value="">Choose…</option>
                {versions.map((v) => <option key={v.id} value={v.id}>Version {v.versionNumber}</option>)}
              </select>
            </label>
            <label>To (newer)
              <select className="input input-sm" value={pair.to} onChange={(e) => compare(pair.from, e.target.value)}>
                <option value="">Choose…</option>
                {versions.map((v) => <option key={v.id} value={v.id}>Version {v.versionNumber}</option>)}
              </select>
            </label>
          </div>
          <div aria-live="polite">
            {!pair.from || !pair.to ? <p className="hint">Choose an older version in From and a newer one in To.</p> : null}
            {comparing && <p className="hint">Comparing…</p>}
            {diffError && <p className="field-error" role="alert">{diffError}</p>}
            {diff && (
              <>
                <p><strong>{diff.counts.added} added · {diff.counts.modified} modified · {diff.counts.removed} removed</strong>{diff.truncated && ' (only the first 500 changes are shown)'}</p>
                {diff.changes.length === 0 ? <p className="hint">No changes between these versions.</p> : (
                  <ul className="history-diff">
                    {diff.changes.map((c, i) => (
                      <li key={i} className={`history-diff-${c.kind.toLowerCase()}`}>
                        <span className={`badge ${KIND[c.kind][1]}`}><span aria-hidden="true">{KIND[c.kind][0]}</span> {c.kind}</span>
                        <span className="mono history-diff-path">{c.path}</span>
                        {c.kind === 'Modified' ? <div><span>{short(c.to)}</span><div className="hint">Was: {short(c.from)}</div></div> : <div>{short(c.kind === 'Added' ? c.to : c.from)}</div>}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
          <p className="hint">Change markers use a symbol and a word as well as color.</p>
        </section>
      )}
    </div>
  )
}
