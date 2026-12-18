import { useEffect, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { Metric } from '../components/document/DocumentAnalysisResult.jsx'
import { Toasts } from '../components/history/parts.jsx'
import { useToasts } from '../components/history/useToasts.js'
import { useProject } from '../components/projects/projectContext.js'
import { ProjectCard, ProjectTable } from '../components/projects/ProjectCard.jsx'
import { ArchiveProjectDialog, DeleteProjectDialog } from '../components/projects/ProjectDialogs.jsx'
import MigrationNotice from '../components/projects/MigrationNotice.jsx'
import { archiveProject, deleteProject, duplicateProject, listProjects, restoreProject, PROJECT_SORTS } from '../utils/projectStore.js'

const VIEW_KEY = 'qa-copilot.projects-view'
const STATUS_OPTIONS = [['all', 'All statuses'], ['Active', 'Active'], ['On Hold', 'On Hold'], ['Completed', 'Completed'], ['archived', 'Archived']]
const EMPTY_FILTERS = { search: '', status: 'all', sort: 'updated' }

function savedView() {
  try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid' } catch { return 'grid' }
}

/** Projects dashboard: every number on it comes from saved records. */
export default function Projects({ onOpen, onCreate }) {
  const { currentId, refresh, requestSelect } = useProject()
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [searchInput, setSearchInput] = useState('')
  const [view, setView] = useState(savedView)
  const [state, setState] = useState({ status: 'loading', data: null, error: '' })
  const [reload, setReload] = useState(0)
  const [dialog, setDialog] = useState(null) // { kind: 'archive'|'delete', project }
  const [busy, setBusy] = useState(false)
  const { toasts, push, dismiss } = useToasts()

  // Search waits until you stop typing for a moment.
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.search === searchInput ? f : { ...f, search: searchInput })), 300)
    return () => clearTimeout(t)
  }, [searchInput])

  useEffect(() => {
    let live = true
    listProjects({ ...filters, pageSize: 100 })
      .then((data) => { if (live) setState({ status: 'ready', data, error: '' }) })
      .catch((err) => { if (live) setState((s) => ({ ...s, status: 'error', error: err.message })) })
    return () => { live = false }
  }, [filters, reload])

  function changeView(next) {
    setView(next)
    try { localStorage.setItem(VIEW_KEY, next) } catch { /* only remembered until reload */ }
  }
  const clearFilters = () => { setSearchInput(''); setFilters(EMPTY_FILTERS) }
  const changed = async () => { setReload((n) => n + 1); await refresh() }

  async function act(fn, success) {
    setBusy(true)
    try {
      const result = await fn()
      setDialog(null)
      await changed()
      if (success) push(typeof success === 'function' ? success(result) : success)
    } catch (err) {
      push(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const actions = {
    open: (p) => onOpen(p.id),
    edit: (p) => onOpen(p.id, 'settings'),
    duplicate: (p) => act(() => duplicateProject(p.id), (copy) => `Created “${copy.name}” with the same settings. No test cases or reports were copied.`),
    archive: (p) => setDialog({ kind: 'archive', project: p }),
    restore: (p) => act(() => restoreProject(p.id), `“${p.name}” was restored.`),
    remove: (p) => setDialog({ kind: 'delete', project: p }),
  }

  const data = state.data
  const filtered = filters.search || filters.status !== 'all'
  const noProjectsAtAll = data && data.stats.total === 0 && data.archivedCount === 0

  return (
    <section className="page projects-page">
      <div className="page-head">
        <div>
          <h1>Projects</h1>
          <p className="hint">Organize and manage your software testing projects.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-primary" onClick={onCreate}><Icon name="plus" size={16} /> Create Project</button>
        </div>
      </div>

      <MigrationNotice onDone={changed} />

      {state.status === 'loading' && !data && (
        <div aria-busy="true" aria-label="Loading projects">
          <div className="skeleton-grid">{[1, 2, 3, 4].map((i) => <span key={i} className="skeleton skeleton-card" />)}</div>
          <div className="project-grid">{[1, 2, 3].map((i) => <span key={i} className="skeleton project-skeleton" />)}</div>
        </div>
      )}

      {state.status === 'error' && !data && (
        <div className="card empty-state" role="alert">
          <Icon name="alert" size={28} />
          <strong>Projects couldn't load</strong>
          <p className="hint">Nothing was lost. {state.error}</p>
          <button type="button" className="btn btn-primary" onClick={() => setReload((n) => n + 1)}><Icon name="refresh" size={16} /> Try again</button>
        </div>
      )}

      {data && (
        <>
          <div className="metric-grid" aria-live="polite">
            <Metric label="Total Projects" value={data.stats.total} note="Not counting archived" tone="blue" />
            <Metric label="Active Projects" value={data.stats.active} note="Status Active" tone="good" />
            <Metric label="Total Test Cases" value={data.stats.testCases} note="Latest saved version of each generation" tone="violet" />
            <Metric label="Total Bug Reports" value={data.stats.bugReports} note="Saved reports" tone="orange" />
          </div>
          {data.bugError && <p className="status status-warning" role="alert">Bug report counts are missing: {data.bugError}</p>}

          {noProjectsAtAll ? (
            <div className="card empty-state">
              <Icon name="projects" size={28} />
              <strong>No projects yet</strong>
              <p className="hint">Create your first project to organize requirements, test cases and bug reports.</p>
              <button type="button" className="btn btn-primary" onClick={onCreate}><Icon name="plus" size={16} /> Create Your First Project</button>
            </div>
          ) : (
            <section className="card section" aria-label="Project list">
              <div className="history-filters project-filters">
                <label className="history-search">
                  <span className="visually-hidden">Search projects</span>
                  <input className="input" type="search" placeholder="Search by name, description, type or platform" value={searchInput} maxLength={200} onChange={(e) => setSearchInput(e.target.value)} />
                </label>
                <label><span className="visually-hidden">Status</span>
                  <select className="input input-sm" value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}>
                    {STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}{v === 'archived' ? ` (${data.archivedCount})` : ''}</option>)}
                  </select>
                </label>
                <label><span className="visually-hidden">Sort by</span>
                  <select className="input input-sm" value={filters.sort} onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value }))}>
                    {Object.entries(PROJECT_SORTS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
                <div className="segmented" role="group" aria-label="Layout">
                  <button type="button" className="icon-btn" aria-pressed={view === 'grid'} aria-label="Grid view" title="Grid view" onClick={() => changeView('grid')}><Icon name="grid" size={16} /></button>
                  <button type="button" className="icon-btn" aria-pressed={view === 'list'} aria-label="List view" title="List view" onClick={() => changeView('list')}><Icon name="list" size={16} /></button>
                </div>
              </div>
              <p className="hint" aria-live="polite">
                {data.total === 0 ? 'No projects to show.' : `Showing ${data.total} ${filters.status === 'archived' ? 'archived ' : ''}project${data.total === 1 ? '' : 's'}.`}
              </p>

              {data.total === 0 ? (
                <div className="empty-state">
                  <strong>{filters.status === 'archived' && !filters.search ? 'No archived projects.' : 'No projects match your search.'}</strong>
                  <p className="hint">Try a different word or clear the filters.</p>
                  {filtered && <button type="button" className="btn" onClick={clearFilters}>Clear filters</button>}
                </div>
              ) : view === 'grid' ? (
                <div className="project-grid">
                  {data.items.map((p) => <ProjectCard key={p.id} project={p} isCurrent={p.id === currentId} actions={actions} />)}
                </div>
              ) : (
                <ProjectTable projects={data.items} currentId={currentId} actions={actions} />
              )}
              {state.status === 'error' && <p className="status status-error" role="alert">{state.error} <button type="button" className="link-btn" onClick={() => setReload((n) => n + 1)}>Retry</button></p>}
            </section>
          )}
        </>
      )}

      {dialog?.kind === 'archive' && (
        <ArchiveProjectDialog project={dialog.project} busy={busy} onCancel={() => setDialog(null)}
          onConfirm={() => act(() => archiveProject(dialog.project.id), `“${dialog.project.name}” was archived. Find it under the Archived filter.`)} />
      )}
      {dialog?.kind === 'delete' && (
        <DeleteProjectDialog project={dialog.project} busy={busy} onCancel={() => setDialog(null)}
          onConfirm={(typed) => act(async () => {
            const result = await deleteProject(dialog.project.id, typed)
            if (result.bugWarning) push(result.bugWarning, 'error')
            return result
          }, (r) => `“${r.name}” and its data were permanently deleted.`)} />
      )}
      {currentId === null && data && data.stats.total > 0 && (
        <p className="status status-info project-choose-hint">
          No project is selected, so the QA tools won't save new work. Open a project, or{' '}
          <button type="button" className="link-btn" onClick={() => requestSelect(data.items.find((p) => !p.archived)?.id)} disabled={!data.items.some((p) => !p.archived)}>use the first one in the list</button>.
        </p>
      )}
      <Toasts toasts={toasts} onDismiss={dismiss} />
    </section>
  )
}
