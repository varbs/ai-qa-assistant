import Icon from '../Icon.jsx'

/**
 * Shown on a module page that was opened from History.
 * A rerun never starts by itself: running the AI again costs money, so you press the button.
 */
export default function ReopenBanner({ reopen, onRerun, canRerun, busy, onDismiss, rerunLabel = 'Run again' }) {
  if (!reopen) return null
  const rerun = reopen.mode === 'rerun'
  return (
    <div className="card trace-banner history-reopen" role="status">
      <div>
        <span className="badge badge-blue"><Icon name="history" size={12} /> From History</span>
        <p><strong>{reopen.activity.title}</strong> · version {reopen.version?.versionNumber ?? '?'}</p>
        <p className="hint">
          {rerun
            ? 'The saved inputs are loaded. Run it again to save the new result as the next version. Earlier versions are kept.'
            : 'The saved inputs and result are loaded. Changes you save become a new version. Earlier versions are kept.'}
        </p>
      </div>
      <div className="history-start">
        {rerun && <button type="button" className="btn btn-primary" disabled={!canRerun || busy} onClick={onRerun}><Icon name="refresh" size={14} /> {rerunLabel}</button>}
        <button type="button" className="btn" onClick={onDismiss}>Dismiss</button>
      </div>
    </div>
  )
}
