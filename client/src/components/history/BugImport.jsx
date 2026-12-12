import { useEffect, useState } from 'react'
import { importBugReports, pendingBugImports } from '../../utils/historyStore.js'
import { listReports } from '../../utils/bugStore.js'

/**
 * Offers to copy bug reports saved before History existed. Nothing is copied until you press the
 * button, and the original reports stay where they are.
 */
export default function BugImport({ onDone, notify }) {
  const [pending, setPending] = useState([])
  const [busy, setBusy] = useState(false)
  const [hidden, setHidden] = useState(false)
  useEffect(() => {
    let live = true
    let reports = []
    try { reports = listReports() } catch { /* damaged bug storage: the Bug Report Assistant shows that */ }
    pendingBugImports(reports).then((list) => { if (live) setPending(list) }, () => {})
    return () => { live = false }
  }, [])

  if (hidden || pending.length === 0) return null
  async function copy() {
    if (busy) return
    setBusy(true)
    try {
      const n = await importBugReports(pending)
      notify(`Copied ${n} bug report${n === 1 ? '' : 's'} into History. The originals are unchanged.`)
      setPending([])
      onDone()
    } catch (err) {
      notify(`Copying stopped: ${err.message} Reports already copied stay in History; press the button again to copy the rest.`, 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="card status status-info history-import" role="region" aria-label="Copy saved bug reports">
      <p><strong>{pending.length} saved bug report{pending.length === 1 ? '' : 's'}</strong> from before History {pending.length === 1 ? 'is' : 'are'} not in History yet.</p>
      <p className="hint">Copy {pending.length === 1 ? 'it' : 'them'} in as completed Bug Report activities. The originals in Bug Report History are not changed or removed, and each report is copied only once.</p>
      <div className="history-start">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={copy}>{busy ? 'Copying…' : `Copy ${pending.length} into History`}</button>
        <button type="button" className="btn" onClick={() => setHidden(true)}>Not now</button>
      </div>
    </div>
  )
}
