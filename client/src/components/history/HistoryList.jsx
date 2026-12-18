import { useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import { Metric } from '../document/DocumentAnalysisResult.jsx'
import { MODULES, PAGE_SIZES, STATUS_LABEL, SORTS, listActivities, listTags } from '../../utils/historyStore.js'
import { EMPTY_FILTERS, formatDate, hasFilters } from '../../utils/historyView.js'
import { ActionsMenu, FavoriteButton, ModuleBadge, Pagination, StatusBadge } from './parts.jsx'
import { useProject } from '../projects/projectContext.js'
import { useAllProjects } from '../projects/useAllProjects.js'

const RANGES = { any: 'Any date', '1d': 'Last 24 hours', '7d': 'Last 7 days', '30d': 'Last 30 days', '90d': 'Last 90 days' }

/**
 * The activity list: summary cards, module chips, filters, table (cards on narrow screens),
 * bulk actions and pagination. view: 'active' | 'favorites' | 'archived'.
 * actions: { open, continueEditing, duplicate, exportItems, archive, restore, remove, toggleFavorite }
 */
export default function HistoryList({ view, actions, reloadKey, busy, onStartModule, initialFilters }) {
  const { current } = useProject()
  const { byId, list: allProjectList } = useAllProjects()
  // History opens on the current project. "All projects" and the other projects are one choice away.
  const startScope = { ...EMPTY_FILTERS, projectId: current?.id ?? 'all' }
  const [filters, setFilters] = useState(() => ({ ...startScope, ...initialFilters }))
  const [searchInput, setSearchInput] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [selected, setSelected] = useState([])
  const [retry, setRetry] = useState(0)
  const [state, setState] = useState({ key: '', data: null, tags: [], error: '' })

  // Search waits until you stop typing for 300 ms.
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((f) => (f.search === searchInput ? f : { ...f, search: searchInput }))
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchInput])

  const query = { ...filters, view, page, pageSize }
  const key = JSON.stringify([query, reloadKey, retry])
  useEffect(() => {
    let live = true
    Promise.all([listActivities(query), listTags()])
      .then(([data, tags]) => { if (live) setState({ key, data, tags, error: '' }) })
      .catch((err) => { if (live) setState({ key, data: null, tags: [], error: err.message }) })
    return () => { live = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  // When the focused row was removed (archived, deleted), keep focus on the page instead of losing it.
  useEffect(() => {
    if (state.data && document.activeElement === document.body) document.getElementById('history-heading')?.focus()
  }, [state])

  const loading = state.key !== key && !state.error
  const data = state.data
  const items = data?.items ?? []
  const set = (patch) => { setFilters((f) => ({ ...f, ...patch })); setPage(1) }
  const clearFilters = () => { setFilters((f) => ({ ...EMPTY_FILTERS, projectId: f.projectId })); setSearchInput(''); setPage(1) }
  const projectName = (a) => (a.projectId ? byId[a.projectId]?.name ?? a.project : '')
  const scopeName = filters.projectId === 'all' ? '' : filters.projectId === 'none' ? 'No project' : byId[filters.projectId]?.name ?? current?.name ?? 'this project'
  const pageIds = items.map((a) => a.id)
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.includes(id))
  const toggle = (id, on) => setSelected((s) => (on ? [...new Set([...s, id])] : s.filter((x) => x !== id)))
  const chosen = () => selected
  const after = (promise) => promise.then((ok) => { if (ok) setSelected([]) })

  const rowItems = (a) => (view === 'archived'
    ? [
        { label: 'View', onSelect: () => actions.open(a.id) },
        { label: 'Restore', onSelect: () => actions.restore([a.id]) },
        { label: 'Export JSON', onSelect: () => actions.exportItems([a.id], 'json') },
        { label: 'Export CSV', onSelect: () => actions.exportItems([a.id], 'csv') },
        { label: 'Delete permanently…', danger: true, onSelect: () => actions.remove([a]) },
      ]
    : [
        { label: 'View', onSelect: () => actions.open(a.id) },
        { label: 'Continue Editing', onSelect: () => actions.continueEditing(a.id) },
        { label: 'Duplicate', onSelect: () => actions.duplicate(a.id) },
        { label: 'Export JSON', onSelect: () => actions.exportItems([a.id], 'json') },
        { label: 'Export CSV', onSelect: () => actions.exportItems([a.id], 'csv') },
        { label: 'Archive', onSelect: () => actions.archive([a.id]) },
        { label: 'Delete…', danger: true, onSelect: () => actions.remove([a]) },
      ])

  if (state.error && !data) {
    return (
      <div className="card status status-error" role="alert">
        <strong>History could not be loaded</strong>
        <p>{state.error}</p>
        <button type="button" className="btn" onClick={() => setRetry((n) => n + 1)}>Retry</button>
      </div>
    )
  }
  if (!data) return <ListSkeleton />

  const counts = data.counts
  const nothingSaved = counts.total === 0
  const empty = view === 'archived' ? 'Nothing is archived.' : view === 'favorites' ? 'No favorites yet. Use the star on an activity to add it here.' : ''

  return (
    <div className="history-list" aria-busy={loading}>
      <p className={`project-scope ${filters.projectId === 'all' ? '' : 'project-scope-on'}`} role="status">
        {filters.projectId === 'all'
          ? <><strong>Scope: All projects.</strong> <span className="project-scope-hint">Showing history for all projects. Use the Project filter to narrow it.</span></>
          : <><strong>Scope: <bdi>{scopeName}</bdi>.</strong> <span className="project-scope-hint">Showing {filters.projectId === 'none' ? 'activities saved before projects existed, or moved out of a project' : 'this project only'}.</span>{' '}
            <button type="button" className="link-btn" onClick={() => set({ projectId: 'all' })}>Show all projects</button></>}
      </p>
      {view === 'active' && (
        <div className="metric-grid history-metrics" aria-live="polite">
          <Metric label="Total Activities" value={counts.total} tone="blue" />
          <Metric label="Completed" value={counts.completed} tone="good" />
          <Metric label="Drafts" value={counts.draft} tone="violet" />
          <Metric label="Failed" value={counts.failed} tone="bad" />
          <Metric label="Archived" value={counts.archived} tone="orange" />
        </div>
      )}

      {nothingSaved && view === 'active' ? (
        <div className="card empty-state">
          <Icon name="history" size={28} />
          <strong>{filters.projectId === 'all' ? 'No saved activities yet' : 'No saved activities in this scope yet'}</strong>
          <p className="hint">Your analyses, generated test cases, reviews, bug reports and URL inspections appear here after you save or finish them.</p>
          <div className="history-start">
            <button type="button" className="btn btn-primary" onClick={() => onStartModule('analyzer')}>Analyze requirements</button>
            <button type="button" className="btn" onClick={() => onStartModule('testCases')}>Generate test cases</button>
            <button type="button" className="btn" onClick={() => onStartModule('bugs')}>Write a bug report</button>
          </div>
        </div>
      ) : (
        <section className="card section" aria-label="Activities">
          <div className="chip-row history-chips" role="group" aria-label="Filter by module">
            {[['all', 'All Activities'], ...Object.entries(MODULES)].map(([key, label]) => (
              <button key={key} type="button" className={`chip ${filters.module === key ? 'chip-on' : ''}`} aria-pressed={filters.module === key} onClick={() => set({ module: key })}>
                {label} <span className="badge badge-neutral">{data.moduleCounts[key] ?? 0}</span>
              </button>
            ))}
          </div>

          <div className="history-filters">
            <label className="history-search">
              <span className="visually-hidden">Search activities</span>
              <input className="input" type="search" placeholder="Search title, tag, project or module" value={searchInput} maxLength={200} onChange={(e) => setSearchInput(e.target.value)} />
            </label>
            <label><span className="visually-hidden">Date range</span>
              <select className="input input-sm" value={filters.range} onChange={(e) => set({ range: e.target.value })}>
                {Object.entries(RANGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label><span className="visually-hidden">Project</span>
              <select className="input input-sm" value={filters.projectId} onChange={(e) => set({ projectId: e.target.value })}>
                {current && <option value={current.id}>This project ({current.name})</option>}
                <option value="all">All projects</option>
                {allProjectList.filter((p) => p.id !== current?.id).map((p) => <option key={p.id} value={p.id}>{p.name}{p.archived ? ' (archived)' : ''}</option>)}
                <option value="none">No project</option>
              </select>
            </label>
            {view !== 'archived' && (
              <label><span className="visually-hidden">Status</span>
                <select className="input input-sm" value={filters.status} onChange={(e) => set({ status: e.target.value })}>
                  <option value="all">All statuses</option>
                  {['completed', 'draft', 'processing', 'failed'].map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                </select>
              </label>
            )}
            <label><span className="visually-hidden">Tag</span>
              <select className="input input-sm" value={filters.tag} onChange={(e) => set({ tag: e.target.value })}>
                <option value="">All tags</option>
                {state.tags.map((t) => <option key={t.name} value={t.name}>{t.name} ({t.count})</option>)}
              </select>
            </label>
            <label><span className="visually-hidden">Sort</span>
              <select className="input input-sm" value={filters.sort} onChange={(e) => set({ sort: e.target.value })}>
                {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>Sort: {v}</option>)}
              </select>
            </label>
            {view === 'active' && (
              <label className="check-label"><input type="checkbox" checked={filters.favorite} onChange={(e) => set({ favorite: e.target.checked })} /> Favorites only</label>
            )}
            {hasFilters({ ...filters, search: searchInput }) && <button type="button" className="link-btn" onClick={clearFilters}>Clear filters</button>}
          </div>

          {selected.length > 0 && (
            <div className="history-bulk" role="region" aria-label="Bulk actions">
              <strong aria-live="polite">{selected.length} selected</strong>
              {view === 'archived'
                ? <button type="button" className="btn btn-sm" disabled={busy} onClick={() => after(actions.restore(chosen()))}>Restore Selected</button>
                : <button type="button" className="btn btn-sm" disabled={busy} onClick={() => after(actions.archive(chosen()))}><Icon name="archive" size={14} /> Archive Selected</button>}
              <button type="button" className="btn btn-sm" disabled={busy} onClick={() => actions.exportItems(chosen(), 'json')}><Icon name="download" size={14} /> Export JSON</button>
              <button type="button" className="btn btn-sm" disabled={busy} onClick={() => actions.exportItems(chosen(), 'csv')}>Export CSV</button>
              <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => after(actions.removeIds(chosen()))}><Icon name="trash" size={14} /> Delete Selected</button>
              <button type="button" className="link-btn" onClick={() => setSelected([])}>Clear selection</button>
            </div>
          )}

          {items.length === 0 ? (
            <div className="empty-state">
              <strong>{hasFilters({ ...filters, search: searchInput }) ? 'No activities match your filters' : empty || 'No activities here yet'}</strong>
              {hasFilters({ ...filters, search: searchInput }) && <><p className="hint">Try another word, or clear the filters.</p><button type="button" className="btn" onClick={clearFilters}>Clear filters</button></>}
            </div>
          ) : (
            <>
              <div className="table-wrap history-table">
                <table className="table">
                  <caption className="visually-hidden">Saved activities</caption>
                  <thead>
                    <tr>
                      <th scope="col"><input type="checkbox" aria-label="Select all activities on this page" checked={allOnPage} onChange={(e) => setSelected((s) => (e.target.checked ? [...new Set([...s, ...pageIds])] : s.filter((id) => !pageIds.includes(id))))} /></th>
                      <th scope="col"><span className="visually-hidden">Favorite</span></th>
                      <th scope="col">Activity</th>
                      <th scope="col">Module</th>
                      <th scope="col">Project</th>
                      <th scope="col">Status</th>
                      <th scope="col">Version</th>
                      <th scope="col">{view === 'archived' ? 'Archived' : 'Last updated'}</th>
                      <th scope="col"><span className="visually-hidden">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((a) => (
                      <tr key={a.id} className={selected.includes(a.id) ? 'row-selected' : ''}>
                        <td><input type="checkbox" aria-label={`Select "${a.title}"`} checked={selected.includes(a.id)} onChange={(e) => toggle(a.id, e.target.checked)} /></td>
                        <td><FavoriteButton activity={a} onToggle={actions.toggleFavorite} disabled={busy} /></td>
                        <td>
                          <button type="button" className="link-btn history-title" onClick={() => actions.open(a.id)}>{a.title}</button>
                          {a.tags.length > 0 && <div className="history-tags">{a.tags.map((t) => <span key={t} className="badge badge-neutral"><Icon name="tag" size={11} /> {t}</span>)}</div>}
                        </td>
                        <td><ModuleBadge module={a.module} /></td>
                        <td>{projectName(a) || <span className="hint">No project</span>}</td>
                        <td><StatusBadge status={a.status} /></td>
                        <td>v{a.versionCount}</td>
                        <td><span title={formatDate(view === 'archived' ? a.archivedAt : a.updatedAt)}>{formatDate(view === 'archived' ? a.archivedAt : a.updatedAt, { short: true })}</span></td>
                        <td><ActionsMenu label={`Actions for "${a.title}"`} items={rowItems(a)} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <ul className="history-cards" aria-label="Saved activities">
                {items.map((a) => (
                  <li key={a.id} className={`card history-card ${selected.includes(a.id) ? 'row-selected' : ''}`}>
                    <div className="history-card-head">
                      <input type="checkbox" aria-label={`Select "${a.title}"`} checked={selected.includes(a.id)} onChange={(e) => toggle(a.id, e.target.checked)} />
                      <button type="button" className="link-btn history-title" onClick={() => actions.open(a.id)}>{a.title}</button>
                      <FavoriteButton activity={a} onToggle={actions.toggleFavorite} disabled={busy} />
                      <ActionsMenu label={`Actions for "${a.title}"`} items={rowItems(a)} />
                    </div>
                    <div className="history-card-meta">
                      <ModuleBadge module={a.module} /> <StatusBadge status={a.status} /> <span className="hint">v{a.versionCount} · {formatDate(a.updatedAt, { short: true })}{projectName(a) ? ` · ${projectName(a)}` : ' · No project'}</span>
                    </div>
                    {a.tags.length > 0 && <div className="history-tags">{a.tags.map((t) => <span key={t} className="badge badge-neutral">{t}</span>)}</div>}
                  </li>
                ))}
              </ul>

              <Pagination page={data.page} pageCount={data.pageCount} total={data.total} pageSize={data.pageSize} pageSizes={PAGE_SIZES}
                onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1) }} />
            </>
          )}
          {state.error && <p className="status status-error" role="alert">{state.error} <button type="button" className="link-btn" onClick={() => setRetry((n) => n + 1)}>Retry</button></p>}
        </section>
      )}
    </div>
  )
}

export function ListSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading history">
      <div className="skeleton-grid">{[1, 2, 3, 4, 5].map((i) => <span key={i} className="skeleton skeleton-card" />)}</div>
      <div className="card section">{[1, 2, 3, 4, 5, 6].map((i) => <span key={i} className="skeleton skeleton-row" />)}</div>
    </div>
  )
}
