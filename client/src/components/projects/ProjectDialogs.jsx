import { useEffect, useId, useState } from 'react'
import { Modal } from '../history/parts.jsx'
import { deleteSummary } from '../../utils/projectStore.js'

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Archive keeps everything; it only hides the project from the dashboard, selector and QA tools. */
export function ArchiveProjectDialog({ project, busy, onCancel, onConfirm }) {
  return (
    <Modal narrow title="Archive this project?" onClose={onCancel}
      actions={<>
        <button type="button" className="btn" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="button" className="btn btn-primary" onClick={onConfirm} disabled={busy}>{busy ? 'Archiving…' : 'Archive project'}</button>
      </>}>
      <p><strong><bdi>{project.name}</bdi></strong> will be hidden from the Projects dashboard, the project selector and the QA tools.</p>
      <p>Its History activities, test cases and bug reports are kept. You can restore it at any time from the Archived filter.</p>
    </Modal>
  )
}

/**
 * Permanent delete. Lists exactly what goes, counted from the saved records now,
 * and stays disabled until the project name is typed exactly.
 */
export function DeleteProjectDialog({ project, busy, onCancel, onConfirm }) {
  const [summary, setSummary] = useState({ status: 'loading', counts: null, error: '' })
  const [typed, setTyped] = useState('')
  const inputId = useId()
  useEffect(() => {
    let live = true
    deleteSummary(project.id)
      .then(({ counts }) => { if (live) setSummary({ status: 'ready', counts, error: '' }) })
      .catch((err) => { if (live) setSummary({ status: 'error', counts: null, error: err.message }) })
    return () => { live = false }
  }, [project.id])
  const c = summary.counts
  const matches = typed === project.name
  return (
    <Modal narrow title="Delete this project?" onClose={onCancel}
      actions={<>
        <button type="button" className="btn" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="button" className="btn btn-danger" onClick={() => onConfirm(typed)} disabled={busy || !matches || summary.status !== 'ready'}>
          {busy ? 'Deleting…' : 'Delete project'}
        </button>
      </>}>
      <p>This permanently deletes <strong><bdi>{project.name}</bdi></strong> and everything saved in it, from this browser:</p>
      {summary.status === 'loading' && <p className="hint" role="status">Counting what will be deleted…</p>}
      {summary.status === 'error' && <p className="status status-error" role="alert">{summary.error}</p>}
      {c && (
        <ul className="project-delete-list">
          <li>{plural(c.requirements, 'requirement')} from {plural(c.historyActivities, 'History activity', 'History activities')} ({plural(c.historyVersions, 'version')})</li>
          <li>{plural(c.testCases, 'test case')}</li>
          <li>{plural(c.automationAssessments, 'automation assessment')}</li>
          <li>{plural(c.bugReports, 'saved bug report')}</li>
          <li>Test executions, documents and test suites: none, because QA Copilot does not record them yet</li>
        </ul>
      )}
      <p><strong>This cannot be undone.</strong> Archive the project instead if you may need it later.</p>
      <div className="field">
        <label htmlFor={inputId}>Type <strong><bdi>{project.name}</bdi></strong> to confirm</label>
        <input id={inputId} className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false}
          aria-describedby={`${inputId}-hint`} />
        <span id={`${inputId}-hint`} className="hint">{typed && !matches ? 'The name does not match yet. It must match exactly, including capital letters.' : 'The delete button turns on when the name matches exactly.'}</span>
      </div>
    </Modal>
  )
}
