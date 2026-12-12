import { useEffect, useState } from 'react'
import { LIMITS, createTag, deleteTag, listTags, renameTag } from '../../utils/historyStore.js'
import { Modal } from './parts.jsx'

/** Create, rename and remove tags. Removing a tag keeps the activities. */
export default function TagManager({ onChanged, notify, reloadKey }) {
  const [tags, setTags] = useState(null)
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [renaming, setRenaming] = useState(null)
  const [removing, setRemoving] = useState(null)
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let live = true
    listTags().then((t) => { if (live) { setTags(t); setError('') } }, (err) => { if (live) setError(err.message) })
    return () => { live = false }
  }, [reloadKey, retry])

  async function run(work, message) {
    if (busy) return false
    setBusy(true)
    try { const out = await work(); notify(typeof message === 'function' ? message(out) : message); onChanged(); return true } catch (err) { notify(err.message, 'error'); return false } finally { setBusy(false) }
  }

  if (error) return <div className="card status status-error" role="alert"><p>{error}</p><button type="button" className="btn" onClick={() => setRetry((n) => n + 1)}>Retry</button></div>
  if (!tags) return <span className="skeleton skeleton-row" aria-label="Loading tags" />
  return (
    <section className="card section" aria-labelledby="tags-title">
      <h2 id="tags-title" className="history-detail-title">Tags</h2>
      <p className="hint">Tags are case-insensitive, up to {LIMITS.tagLength} characters, and up to {LIMITS.tagsPerActivity} per activity.</p>
      <form className="history-inline" onSubmit={async (e) => { e.preventDefault(); if (await run(() => createTag(name), (tag) => `Tag "${tag}" created.`)) setName('') }}>
        <label className="visually-hidden" htmlFor="tag-create">New tag name</label>
        <input id="tag-create" className="input input-sm" value={name} maxLength={LIMITS.tagLength} placeholder="New tag" onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn btn-sm btn-primary" disabled={busy || !name.trim()}>Create tag</button>
      </form>
      {tags.length === 0 ? <p className="hint">No tags yet.</p> : (
        <ul className="history-tag-list">
          {tags.map((t) => (
            <li key={t.name}>
              <span className="badge badge-neutral">{t.name}</span>
              <span className="hint">{t.count} activit{t.count === 1 ? 'y' : 'ies'}</span>
              <button type="button" className="btn btn-sm" onClick={() => setRenaming({ from: t.name, to: t.name })}>Rename</button>
              <button type="button" className="btn btn-sm" onClick={() => setRemoving(t)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      {renaming && (
        <Modal narrow title={`Rename tag "${renaming.from}"`} onClose={() => setRenaming(null)}
          actions={<><button type="button" className="btn" onClick={() => setRenaming(null)}>Cancel</button>
            <button type="button" className="btn btn-primary" disabled={busy || !renaming.to.trim()} onClick={async () => { if (await run(() => renameTag(renaming.from, renaming.to), 'Tag renamed.')) setRenaming(null) }}>Rename</button></>}>
          <label className="field">New name<input className="input" autoFocus value={renaming.to} maxLength={LIMITS.tagLength} onChange={(e) => setRenaming({ ...renaming, to: e.target.value })} /></label>
          <p className="hint">If a tag with this name already exists, the two are merged.</p>
        </Modal>
      )}
      {removing && (
        <Modal narrow title={`Remove tag "${removing.name}"?`} onClose={() => setRemoving(null)}
          actions={<><button type="button" className="btn" onClick={() => setRemoving(null)}>Cancel</button>
            <button type="button" className="btn btn-danger" disabled={busy} onClick={async () => { if (await run(() => deleteTag(removing.name), 'Tag removed.')) setRemoving(null) }}>Remove tag</button></>}>
          <p>The tag is removed from {removing.count} activit{removing.count === 1 ? 'y' : 'ies'}. The activities themselves are kept.</p>
        </Modal>
      )}
    </section>
  )
}
