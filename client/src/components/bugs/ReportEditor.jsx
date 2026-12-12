import Icon from '../Icon.jsx'
import Origin from './Origin.jsx'
import { CATEGORIES, SEVERITIES, PRIORITIES, STATUSES, formatBytes } from '../../utils/bugReport.js'

const TEXT_FIELDS = [
  { key: 'title', label: 'Bug Title', rows: 0 },
  { key: 'description', label: 'Description', rows: 3 },
  { key: 'preconditions', label: 'Preconditions', rows: 2, hint: 'One per line' },
  { key: 'steps', label: 'Steps to Reproduce', rows: 4, hint: 'One step per line', empty: 'Not in your input. Add the steps here.' },
  { key: 'expected', label: 'Expected Result', rows: 2, empty: 'Not in your input. Describe what should happen.' },
  { key: 'actual', label: 'Actual Result', rows: 2, empty: 'Not in your input. Describe what happened.' },
  { key: 'environment', label: 'Environment', rows: 3, hint: 'One detail per line', empty: 'Not in your input. Add the browser or app version, OS and device.' },
]
const SELECTS = [
  { key: 'severity', label: 'Severity', values: SEVERITIES },
  { key: 'priority', label: 'Priority', values: PRIORITIES },
  { key: 'category', label: 'Category', values: CATEGORIES },
  { key: 'status', label: 'Status', values: STATUSES },
]

/**
 * Generated Bug Report: every field is editable and labeled with where it came from.
 * origins: { field: 'ai'|'input'|'edited' }. Edited fields count as your input.
 */
export default function ReportEditor({ report, origins, onEdit, onCopy, onSave, onExport, onRegenerate, canRegenerate, regenerating, saved, actionMessage, onOpenHistory }) {
  const from = (key) => (origins[key] === 'ai' ? 'ai' : 'input')
  return (
    <section className="card bug-report" aria-labelledby="bug-report-title">
      <div className="section-head">
        <h2 className="card-title" id="bug-report-title">Generated Bug Report</h2>
        <span className="hint">All fields are editable</span>
      </div>

      {saved && (
        <div className="status status-success" role="status">
          <p><strong><span aria-hidden="true">✓ </span>Saved as {saved.id}.</strong> {saved.updated ? 'Your changes are saved.' : 'It now appears in Bug Report History.'}</p>
          <button type="button" className="link-btn" onClick={onOpenHistory}>Open History</button>
        </div>
      )}

      <div className="bug-report-grid">
        <div className="field">
          <label htmlFor="bug-id">Bug ID</label>
          <input id="bug-id" className="input" value={report.id || 'Given when saved'} readOnly aria-describedby="bug-id-hint" />
          <span className="hint" id="bug-id-hint">Assigned by the app, such as BUG-0001.</span>
        </div>
        {SELECTS.map((s) => (
          <div className="field" key={s.key}>
            <div className="field-label-row">
              <label htmlFor={`bug-${s.key}`}>{s.label}</label>
              {s.key !== 'status' && <Origin from={from(s.key)} />}
            </div>
            <select id={`bug-${s.key}`} className="input" value={report[s.key]} onChange={(e) => onEdit(s.key, e.target.value)}>
              {!report[s.key] && <option value="">Not set</option>}
              {s.values.map((v) => <option key={v}>{v}</option>)}
            </select>
          </div>
        ))}
      </div>

      {TEXT_FIELDS.map((f) => (
        <div className="field" key={f.key}>
          <div className="field-label-row">
            <label htmlFor={`bug-${f.key}`}>{f.label}</label>
            {report[f.key].trim() ? <Origin from={from(f.key)} /> : <span className="badge badge-neutral">Empty</span>}
            {f.hint && <span className="hint">{f.hint}</span>}
          </div>
          {f.rows === 0 ? (
            <input id={`bug-${f.key}`} className="input" value={report[f.key]} maxLength={200} onChange={(e) => onEdit(f.key, e.target.value)} />
          ) : (
            <textarea id={`bug-${f.key}`} className="input" rows={f.rows} value={report[f.key]} placeholder={f.empty}
              onChange={(e) => onEdit(f.key, e.target.value)} />
          )}
        </div>
      ))}

      <div className="field">
        <span className="field-label">Attachments</span>
        {report.attachments.length === 0 ? <p className="hint">None attached.</p> : (
          <ul className="attach-list">
            {report.attachments.map((a) => (
              <li key={a.name} className="attach-item"><Icon name={a.kind === 'pdf' ? 'file' : 'paste'} /><span className="attach-name">{a.name}</span><span className="meta">{formatBytes(a.sizeBytes)}</span></li>
            ))}
          </ul>
        )}
        <span className="hint">Only names and sizes are saved. The files themselves are not stored.</span>
      </div>

      <div className="result-actions bug-actions">
        <button type="button" onClick={onCopy}>Copy Report</button>
        <button type="button" onClick={onExport}>Export Report (.md)</button>
        <button type="button" onClick={onRegenerate} disabled={!canRegenerate || regenerating}>
          <Icon name="refresh" /> {regenerating ? 'Regenerating…' : 'Regenerate with AI'}
        </button>
        <button type="button" className="btn-primary" onClick={onSave} disabled={!report.title.trim()}>
          <Icon name="check" /> Save Report
        </button>
        <span className="result-actions-message" role="status">{actionMessage}</span>
      </div>
    </section>
  )
}
