import { useEffect, useRef } from 'react'
import Icon from '../Icon.jsx'
import { toList, formatBytes, SEVERITY_TONE, SEVERITY_ICON } from '../../utils/bugReport.js'

// Read-only view of a saved report, used by History and Similar Bug Reports.
export default function ReportDialog({ report, onClose, onEdit }) {
  const ref = useRef(null)
  useEffect(() => {
    const node = ref.current
    if (report && node && !node.open) node.showModal()
    if (!report && node?.open) node.close()
  }, [report])
  const list = (text, ordered) => {
    const items = toList(text)
    if (items.length === 0) return <p className="hint">Not provided</p>
    return ordered ? <ol>{items.map((t, i) => <li key={i}>{t}</li>)}</ol> : <ul>{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
  }
  return (
    <dialog ref={ref} className="drawer" aria-labelledby="bug-view-title" onClose={onClose}>
      {report && (
        <>
          <div className="dialog-head">
            <h2 className="card-title" id="bug-view-title">{report.id}: {report.title}</h2>
            <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
          </div>
          <div className="chip-row">
            <span className={`badge ${SEVERITY_TONE[report.severity] ?? 'badge-neutral'}`}><span aria-hidden="true">{SEVERITY_ICON[report.severity]}</span> {report.severity || 'No severity'}</span>
            <span className="badge badge-neutral">{report.priority || 'No priority'}</span>
            <span className="badge badge-neutral">{report.category || 'No category'}</span>
            <span className="badge badge-neutral">{report.status}</span>
            {report.platform && <span className="badge badge-neutral">{report.platform}</span>}
          </div>
          <p className="meta">Created {new Date(report.createdAt).toLocaleString()}</p>
          <dl className="drawer-fields">
            <div className="drawer-field"><dt>Description</dt><dd>{report.description || 'Not provided'}</dd></div>
            <div className="drawer-field"><dt>Preconditions</dt><dd>{list(report.preconditions)}</dd></div>
            <div className="drawer-field"><dt>Steps to reproduce</dt><dd>{list(report.steps, true)}</dd></div>
            <div className="drawer-field"><dt>Expected result</dt><dd>{report.expected || 'Not provided'}</dd></div>
            <div className="drawer-field"><dt>Actual result</dt><dd>{report.actual || 'Not provided'}</dd></div>
            <div className="drawer-field"><dt>Environment</dt><dd>{list(report.environment)}</dd></div>
            <div className="drawer-field"><dt>Attachments</dt><dd>{report.attachments.length ? report.attachments.map((a) => `${a.name} (${formatBytes(a.sizeBytes)})`).join(', ') : 'None'}</dd></div>
          </dl>
          {onEdit && <div className="form-actions"><button type="button" className="btn" onClick={() => onEdit(report)}><Icon name="edit" /> Edit in workspace</button></div>}
        </>
      )}
    </dialog>
  )
}
