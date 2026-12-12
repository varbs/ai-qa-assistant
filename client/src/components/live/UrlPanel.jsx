import { useState } from 'react'
import Icon from '../Icon.jsx'
import { URL_CATEGORIES, looksLikeProduction } from '../../utils/liveUrls.js'
import { UrlStatus } from './UrlStatus.jsx'

/**
 * Step 2: the URLs found in the documents. The user picks which ones to inspect,
 * fixes a category, removes or adds a URL, and re-checks them.
 */
export default function UrlPanel({ urls, setUrls, onRemove, sourceCount, busy, onInspect, onAddManual, onRefresh, notice }) {
  const [adding, setAdding] = useState(false)
  const [manual, setManual] = useState('')
  const [manualError, setManualError] = useState('')
  const [checking, setChecking] = useState(false)
  const selected = urls.filter((u) => u.selected)
  const inspectable = (u) => u.status !== 'Failed' || !u.blocked
  const all = urls.length > 0 && urls.every((u) => u.selected)

  const patch = (id, change) => setUrls((list) => list.map((u) => (u.id === id ? { ...u, ...change } : u)))
  function select(u, on) {
    const status = on && u.status === 'Detected' ? 'Ready for Inspection' : !on && u.status === 'Ready for Inspection' ? 'Detected' : u.status
    patch(u.id, { selected: on, status })
  }
  function selectAll(on) {
    setUrls((list) => list.map((u) => ({
      ...u, selected: on && inspectable(u),
      status: on && inspectable(u) && u.status === 'Detected' ? 'Ready for Inspection' : !on && u.status === 'Ready for Inspection' ? 'Detected' : u.status,
    })))
  }
  function removeSelected() {
    onRemove(selected.map((u) => u.id))
  }
  async function addManual(event) {
    event.preventDefault()
    setManualError('')
    setChecking(true)
    const error = await onAddManual(manual.trim())
    setChecking(false)
    if (error) { setManualError(error); return }
    setManual('')
    setAdding(false)
  }

  const label = urls.length === 0
    ? 'No URLs found yet'
    : `${urls.length} URL${urls.length === 1 ? '' : 's'} found${sourceCount ? ` in ${sourceCount} document${sourceCount === 1 ? '' : 's'}` : ''}`

  return (
    <section className="card section" aria-labelledby="urls-title">
      <div className="section-head">
        <div>
          <h2 id="urls-title" className="card-title">Step 2 · Detected URLs <span className="badge badge-neutral">{label}</span></h2>
          <p className="hint">Found in text, links, tables, lists and reference sections. Change a category if the guess is wrong.</p>
        </div>
      </div>

      <p className="status status-info live-permission"><Icon name="info" size={16} /> Only selected URLs will be accessed. Make sure you have permission to inspect the selected websites.</p>

      <div className="live-url-actions" role="group" aria-label="URL actions">
        <button type="button" className="btn btn-primary" disabled={busy || selected.length === 0} onClick={() => onInspect(selected)}>
          Inspect Selected URLs ({selected.length})
        </button>
        <button type="button" className="btn" disabled={busy || !urls.some(inspectable)} onClick={() => { selectAll(true); onInspect(urls.filter(inspectable)) }}>Inspect All URLs</button>
        <button type="button" className="btn" disabled={busy || selected.length === 0} onClick={removeSelected}><Icon name="trash" size={14} /> Remove</button>
        <button type="button" className="btn" disabled={busy} aria-expanded={adding} onClick={() => setAdding((v) => !v)}><Icon name="link" size={14} /> Add URL Manually</button>
        <button type="button" className="btn" disabled={busy || urls.length === 0} onClick={onRefresh}><Icon name="refresh" size={14} /> Refresh URL Status</button>
      </div>
      {notice && <p className={`status ${notice.tone === 'bad' ? 'status-error' : 'status-warning'}`} role="status">{notice.text}</p>}

      {adding && (
        <form className="live-add" onSubmit={addManual}>
          <label htmlFor="manual-url" className="visually-hidden">URL to add</label>
          <input id="manual-url" className="input" type="url" inputMode="url" required placeholder="https://staging.example.com/login" value={manual}
            onChange={(e) => { setManual(e.target.value); setManualError('') }} aria-invalid={Boolean(manualError)} aria-describedby={manualError ? 'manual-url-error' : undefined} />
          <button type="submit" className="btn btn-primary" disabled={checking || !manual.trim()}>{checking ? 'Checking…' : 'Add URL'}</button>
          <button type="button" className="btn" onClick={() => { setAdding(false); setManualError('') }}>Cancel</button>
          {manualError && <p id="manual-url-error" className="field-error" role="alert">{manualError}</p>}
        </form>
      )}

      {urls.length === 0 ? (
        <div className="empty-state">
          <strong>No URLs yet</strong>
          <p className="hint">Add a document that mentions web addresses, or add a URL by hand.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table live-url-table">
            <caption className="visually-hidden">Detected URLs</caption>
            <thead>
              <tr>
                <th scope="col"><input type="checkbox" aria-label="Select all URLs" checked={all} onChange={(e) => selectAll(e.target.checked)} disabled={busy} /></th>
                <th scope="col">URL</th>
                <th scope="col">Category</th>
                <th scope="col">Source and context</th>
                <th scope="col">Status</th>
                <th scope="col"><span className="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {urls.map((u) => {
                const prod = looksLikeProduction(u.url, u.category)
                return (
                  <tr key={u.id} className={u.selected ? 'row-selected' : ''}>
                    <td><input type="checkbox" aria-label={`Select ${u.url}`} checked={u.selected} disabled={busy || !inspectable(u)} onChange={(e) => select(u, e.target.checked)} /></td>
                    <td>
                      <div className="live-url-cell">
                        <span className="mono">{u.url}</span>
                        {prod && <span className="badge badge-bad"><span aria-hidden="true">⚠</span> Production</span>}
                        {u.origin === 'manual' && <span className="badge badge-neutral">Added by you</span>}
                      </div>
                    </td>
                    <td>
                      <label className="visually-hidden" htmlFor={`cat-${u.id}`}>Category for {u.url}</label>
                      <select id={`cat-${u.id}`} className="input input-sm" value={u.category} disabled={busy} onChange={(e) => patch(u.id, { category: e.target.value })}>
                        {URL_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                      {u.category !== u.guessed && u.guessed && <span className="hint live-guess">Guessed: {u.guessed}</span>}
                      {u.suggestedCategory && u.suggestedCategory !== u.category && (
                        <button type="button" className="link-btn live-guess" onClick={() => patch(u.id, { category: u.suggestedCategory, suggestedCategory: '' })}>
                          The page has a sign-in form. Use “{u.suggestedCategory}”?
                        </button>
                      )}
                    </td>
                    <td className="live-context">
                      {u.places.length ? <>
                        <strong>{u.places[0].sourceName}</strong> <span className="hint">{u.places[0].location}</span>
                        <div>{u.places[0].context}</div>
                        {u.places.length > 1 && (
                          <details className="live-more"><summary>{u.places.length - 1} more place{u.places.length > 2 ? 's' : ''}</summary>
                            {u.places.slice(1).map((p) => <div key={`${p.sourceId}${p.location}`}><strong>{p.sourceName}</strong> <span className="hint">{p.location}</span><div>{p.context}</div></div>)}
                          </details>
                        )}
                      </> : <span className="hint">Added manually</span>}
                    </td>
                    <td>
                      <UrlStatus status={u.status} />
                      {(u.error || u.note) && <div className="hint live-reason">{u.error || u.note}</div>}
                    </td>
                    <td>
                      <button type="button" className="btn btn-sm" disabled={busy} onClick={() => onRemove([u.id])} aria-label={`Remove ${u.url}`}>
                        <Icon name="trash" size={14} />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
