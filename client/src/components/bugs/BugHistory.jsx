import { useMemo, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { CATEGORIES, SEVERITIES, PRIORITIES, PLATFORMS, SEVERITY_TONE, SEVERITY_ICON, filterReports, sortReports } from '../../utils/bugReport.js'

const NO_FILTERS = { query: '', severity: '', priority: '', category: '', platform: '', since: '' }

/**
 * Bug Report History: search, filters, sorting and a table of saved reports.
 * state: { status: 'loading'|'ready'|'error', error, reports }
 */
export default function BugHistory({ state, onRetry, onStartFresh, onCreate, onView, onEdit, onDuplicate, onExport, onDelete }) {
  const [filters, setFilters] = useState(NO_FILTERS)
  const [sort, setSort] = useState('newest')
  const [pending, setPending] = useState(null)
  const confirmRef = useRef(null)
  const shown = useMemo(() => sortReports(filterReports(state.reports, filters), sort), [state.reports, filters, sort])
  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }))
  const filtered = Object.values(filters).some(Boolean)

  function askDelete(report) {
    setPending(report)
    confirmRef.current?.showModal()
  }
  function confirmDelete() {
    onDelete(pending.id)
    confirmRef.current?.close()
  }

  if (state.status === 'loading') {
    return <section className="card" aria-busy="true" aria-label="Loading bug report history">{[1, 2, 3, 4].map((n) => <span key={n} className="skeleton skeleton-row" />)}</section>
  }
  if (state.status === 'error') {
    return (
      <div className="status status-error" role="alert">
        <p><strong><span aria-hidden="true">✕ </span>History could not be loaded.</strong> {state.error}</p>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onRetry}><Icon name="refresh" /> Try again</button>
          {/damaged/.test(state.error) && <button type="button" className="btn" onClick={onStartFresh}>Start a new history</button>}
        </div>
        {/damaged/.test(state.error) && <p className="hint">Starting a new history keeps a backup copy of the damaged data in this browser.</p>}
      </div>
    )
  }
  if (state.reports.length === 0) {
    return (
      <section className="card empty-state">
        <span className="dropzone-icon" aria-hidden="true"><Icon name="bug" /></span>
        <h2 className="card-title">No saved bug reports yet</h2>
        <p className="hint">Reports you save appear here. They are kept in this browser.</p>
        <button type="button" className="btn btn-primary" onClick={onCreate}>Create a bug report</button>
      </section>
    )
  }

  return (
    <section className="card bug-history" aria-labelledby="bug-history-title">
      <div className="section-head">
        <h2 className="card-title" id="bug-history-title">Bug Report History</h2>
        <span className="hint">{state.reports.length} saved in this browser</span>
      </div>
      <div className="table-filters">
        <label className="visually-hidden" htmlFor="bug-search">Search reports</label>
        <input id="bug-search" type="search" className="input" placeholder="Search by ID, title or text" value={filters.query} onChange={set('query')} />
        {[
          ['severity', 'All severities', SEVERITIES],
          ['priority', 'All priorities', PRIORITIES],
          ['category', 'All categories', CATEGORIES],
          ['platform', 'All platforms', PLATFORMS],
        ].map(([key, all, values]) => (
          <select key={key} className="input" aria-label={`Filter by ${key}`} value={filters[key]} onChange={set(key)}>
            <option value="">{all}</option>
            {values.map((v) => <option key={v}>{v}</option>)}
          </select>
        ))}
        <select className="input" aria-label="Filter by date created" value={filters.since} onChange={set('since')}>
          <option value="">Any date</option>
          <option value="1">Last 24 hours</option>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
        </select>
        <select className="input" aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="severity">Severity</option>
          <option value="priority">Priority</option>
          <option value="title">Title A to Z</option>
        </select>
        {filtered && <button type="button" className="btn btn-sm" onClick={() => setFilters(NO_FILTERS)}>Clear filters</button>}
        <span className="meta" role="status">Showing {shown.length} of {state.reports.length}</span>
      </div>

      {shown.length === 0 ? (
        <div className="empty-state">
          <p><strong>No reports match these filters.</strong></p>
          <button type="button" className="btn" onClick={() => setFilters(NO_FILTERS)}>Clear filters</button>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table bug-history-table">
            <thead>
              <tr><th scope="col">Bug ID</th><th scope="col">Title</th><th scope="col">Category</th><th scope="col">Severity</th><th scope="col">Priority</th><th scope="col">Platform</th><th scope="col">Date created</th><th scope="col">Actions</th></tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td className="tc-id">{r.id}</td>
                  <td><button type="button" className="link-btn" onClick={() => onView(r)}>{r.title}</button></td>
                  <td>{r.category || '—'}</td>
                  <td><span className={`badge ${SEVERITY_TONE[r.severity] ?? 'badge-neutral'}`}><span aria-hidden="true">{SEVERITY_ICON[r.severity]}</span> {r.severity || '—'}</span></td>
                  <td>{r.priority || '—'}</td>
                  <td>{r.platform || '—'}</td>
                  <td><time dateTime={r.createdAt}>{new Date(r.createdAt).toLocaleDateString()}</time></td>
                  <td className="row-actions">
                    <button type="button" className="icon-btn" aria-label={`View ${r.id}`} title="View" onClick={() => onView(r)}><Icon name="file" size={16} /></button>
                    <button type="button" className="icon-btn" aria-label={`Edit ${r.id}`} title="Edit" onClick={() => onEdit(r)}><Icon name="edit" size={16} /></button>
                    <button type="button" className="icon-btn" aria-label={`Duplicate ${r.id}`} title="Duplicate" onClick={() => onDuplicate(r)}><Icon name="paste" size={16} /></button>
                    <button type="button" className="icon-btn" aria-label={`Export ${r.id}`} title="Export .md" onClick={() => onExport(r)}><Icon name="upload" size={16} /></button>
                    <button type="button" className="icon-btn" aria-label={`Delete ${r.id}`} title="Delete" onClick={() => askDelete(r)}><Icon name="trash" size={16} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <dialog ref={confirmRef} className="dialog dialog-narrow" aria-labelledby="bug-delete-title" onClose={() => setPending(null)}>
        <h2 className="card-title" id="bug-delete-title">Delete {pending?.id}?</h2>
        <p>“{pending?.title}” will be removed from this browser. This cannot be undone.</p>
        <div className="confirm-actions">
          <button type="button" className="btn" onClick={() => confirmRef.current?.close()}>Cancel</button>
          <button type="button" className="btn btn-danger" onClick={confirmDelete}><Icon name="trash" /> Delete report</button>
        </div>
      </dialog>
    </section>
  )
}
