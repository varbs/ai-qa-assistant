import Icon from '../Icon.jsx'

/** "Saved to History as version 2", with a button to save edits as a new version. */
export default function HistorySaveBar({ history, dirty, onSave, label = 'Save changes to History' }) {
  if (!history.activityId && !history.saving && !history.error) return null
  return (
    <div className="history-savebar" role="status" aria-live="polite">
      <Icon name="history" size={16} />
      {history.saving ? <span>Saving to History…</span>
        : history.error ? <><span className="field-error">{history.error}</span><button type="button" className="link-btn" onClick={history.retry}>Retry</button></>
        : <span>{dirty ? `You have changes that are not in History yet. Saving adds a new version.`
          : history.opened ? `Opened version ${history.versionNumber} from History.` : `Saved to History as version ${history.versionNumber}.`}</span>}
      {dirty && !history.saving && !history.error && <button type="button" className="btn btn-sm" onClick={onSave}>{label}</button>}
    </div>
  )
}
