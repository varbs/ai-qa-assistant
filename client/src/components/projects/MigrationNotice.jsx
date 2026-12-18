import { useEffect, useState } from 'react'
import { migrationBackup, migrationStatus, runMigration, DEFAULT_PROJECT_NAME } from '../../utils/projectStore.js'
import { download } from '../../utils/clipboard.js'
import { useProject } from './projectContext.js'

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * Work saved before projects existed has no project. This card says how much there is and moves it
 * into one project only when you choose to. A backup download is offered first.
 */
export default function MigrationNotice({ onDone }) {
  const { refresh } = useProject()
  const [status, setStatus] = useState(null)
  const [state, setState] = useState({ busy: false, error: '', result: null, backedUp: false })
  useEffect(() => {
    let live = true
    migrationStatus().then((s) => { if (live) setStatus(s) }).catch(() => {})
    return () => { live = false }
  }, [])

  async function backup() {
    try {
      download(`qa-copilot-backup-${new Date().toISOString().slice(0, 10)}.json`, await migrationBackup(), 'application/json')
      setState((s) => ({ ...s, backedUp: true, error: '' }))
    } catch (err) {
      setState((s) => ({ ...s, error: err.message }))
    }
  }
  async function run() {
    setState((s) => ({ ...s, busy: true, error: '' }))
    try {
      const result = await runMigration()
      setState((s) => ({ ...s, busy: false, result }))
      await refresh()
      onDone?.(result)
    } catch (err) {
      setState((s) => ({ ...s, busy: false, error: err.message }))
    }
  }

  if (state.result) {
    return (
      <p className="status status-success" role="status">
        Moved {plural(state.result.activities, 'History activity', 'History activities')} and {plural(state.result.bugReports, 'bug report')} into “{DEFAULT_PROJECT_NAME}”. Nothing was deleted.
      </p>
    )
  }
  if (!status?.needed) return null
  return (
    <section className="card project-migration" aria-labelledby="migration-title">
      <h2 id="migration-title" className="card-title">Earlier work has no project yet</h2>
      <p>
        You have {plural(status.activities, 'History activity', 'History activities')} and {plural(status.bugReports, 'saved bug report')} from before projects existed.
        They are still in History under All projects. You can move all of them into one project named “{DEFAULT_PROJECT_NAME}”, which you can rename later.
      </p>
      <p className="hint">Only the project link is added. Nothing is deleted or changed, and this runs once. Download a backup first if you want a copy.</p>
      {status.bugError && <p className="status status-error" role="alert">{status.bugError}</p>}
      {state.error && <p className="status status-error" role="alert">{state.error}</p>}
      <div className="history-start">
        <button type="button" className="btn" onClick={backup}>{state.backedUp ? 'Backup downloaded ✓' : 'Download backup (JSON)'}</button>
        <button type="button" className="btn btn-primary" onClick={run} disabled={state.busy || Boolean(status.bugError)}>
          {state.busy ? 'Moving…' : `Move into “${DEFAULT_PROJECT_NAME}”`}
        </button>
      </div>
    </section>
  )
}
