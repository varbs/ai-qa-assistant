import { useEffect, useRef, useState } from 'react'
import Icon from '../components/Icon.jsx'
import Tabs from '../components/Tabs.jsx'
import { Metric } from '../components/document/DocumentAnalysisResult.jsx'
import { ActionsMenu, ModuleBadge, StatusBadge, Toasts } from '../components/history/parts.jsx'
import { useToasts } from '../components/history/useToasts.js'
import { useProject } from '../components/projects/projectContext.js'
import { ProjectAvatar, ProjectStatusBadge } from '../components/projects/ProjectParts.jsx'
import ProjectSettings from '../components/projects/ProjectSettings.jsx'
import { duplicateProject, exportProject, projectSummary, restoreProject } from '../utils/projectStore.js'
import { listActivities, MODULES } from '../utils/historyStore.js'
import { listReports } from '../utils/bugStore.js'
import { formatDate, relativeTime } from '../utils/historyView.js'
import { download } from '../utils/clipboard.js'

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const COMING_SOON = 'Coming soon'

// Tabs that open an existing tool's saved work for this project. module = History module key.
const MODULE_TABS = {
  requirements: { module: 'requirement', tool: 'analyzer', toolLabel: 'Analyze Requirements', empty: 'No requirement analyses in this project yet.' },
  testCases: { module: 'testcase-gen', tool: 'testCases', toolLabel: 'Generate Test Cases', empty: 'No generated test cases in this project yet.' },
  automation: { module: 'automation', tool: 'automation', toolLabel: 'Open Automation Assessment', empty: 'No automation assessments in this project yet. They are made as part of a requirement analysis.' },
  history: { module: null, tool: 'history', toolLabel: 'Open History', empty: 'No History activities in this project yet.' },
}

/** One project's workspace: overview, entry points to its saved work in each tool, and settings. */
export default function ProjectOverview({ id, tab, onTab, onLoaded, onBack, onOpenTool, onOpenProject, onViewHistory, onViewActivity }) {
  const { currentId, requestSelect, refresh } = useProject()
  const [state, setState] = useState({ status: 'loading', data: null, error: '' })
  const [reload, setReload] = useState(0)
  const [deleted, setDeleted] = useState(null)
  const { toasts, push, dismiss } = useToasts()
  const loadedRef = useRef(onLoaded)
  useEffect(() => { loadedRef.current = onLoaded })

  useEffect(() => {
    let live = true
    projectSummary(id)
      .then((data) => { if (live) { setState({ status: 'ready', data, error: '' }); loadedRef.current?.(data.project.name) } })
      .catch((err) => { if (live) setState((s) => ({ ...s, status: 'error', error: err.message })) })
    return () => { live = false }
  }, [id, reload])

  if (deleted) {
    return (
      <section className="page">
        <div className="card empty-state" role="status">
          <Icon name="trash" size={28} />
          <h1 className="project-created-title">Project deleted</h1>
          <p>“<bdi>{deleted.name}</bdi>” and its data were permanently deleted: {plural(deleted.activities, 'History activity', 'History activities')}, {plural(deleted.versions, 'version')} and {plural(deleted.bugReports, 'bug report')}.</p>
          {deleted.bugWarning && <p className="status status-error" role="alert">{deleted.bugWarning}</p>}
          <button type="button" className="btn btn-primary" onClick={onBack}>Back to Projects</button>
        </div>
      </section>
    )
  }
  if (state.status === 'loading' && !state.data) {
    return (
      <section className="page" aria-busy="true">
        <p className="hint" role="status">Loading project… Fetching requirements, test cases and results.</p>
        <span className="skeleton project-head-skeleton" />
        <div className="skeleton-grid">{[1, 2, 3, 4].map((i) => <span key={i} className="skeleton skeleton-card" />)}</div>
      </section>
    )
  }
  if (state.status === 'error' && !state.data) {
    return (
      <section className="page">
        <div className="card empty-state" role="alert">
          <Icon name="alert" size={28} />
          <strong>Project couldn't load</strong>
          <p className="hint">Nothing was lost. {state.error}</p>
          <div className="history-start">
            <button type="button" className="btn btn-primary" onClick={() => setReload((n) => n + 1)}><Icon name="refresh" size={16} /> Try again</button>
            <button type="button" className="btn" onClick={onBack}>Back to Projects</button>
          </div>
        </div>
      </section>
    )
  }

  const { project, counts } = state.data
  const isCurrent = project.id === currentId
  const reloadAll = () => setReload((n) => n + 1)

  // Quick actions make this the current project first, so the tool saves here.
  async function openTool(tool) {
    if (project.archived) return
    if (!isCurrent && !(await requestSelect(project.id))) return
    onOpenTool(tool)
  }
  async function exportAs(format) {
    try {
      download(`${project.name.replace(/[^A-Za-z0-9-]+/g, '-').toLowerCase() || 'project'}-export.${format}`, await exportProject(project.id, format), format === 'csv' ? 'text/csv' : 'application/json')
      push(`Exported this project's data as ${format.toUpperCase()}.`)
    } catch (err) { push(err.message, 'error') }
  }
  async function duplicate() {
    try {
      const copy = await duplicateProject(project.id)
      await refresh()
      push(`Created “${copy.name}” with the same settings. No data was copied.`, 'success', { label: 'Open it', onSelect: () => onOpenProject(copy.id) })
    } catch (err) { push(err.message, 'error') }
  }
  async function restore() {
    try { await restoreProject(project.id); await refresh(); reloadAll(); push(`“${project.name}” was restored.`) } catch (err) { push(err.message, 'error') }
  }

  const tabs = [
    { key: 'overview', label: 'Overview' },
    { key: 'requirements', label: 'Requirements', count: counts.requirements },
    { key: 'testCases', label: 'Test Cases', count: counts.testCases },
    { key: 'testSuites', label: 'Test Suites', disabled: true, note: COMING_SOON },
    { key: 'automation', label: 'Automation Assessment', count: counts.automationAssessments },
    { key: 'bugReports', label: 'Bug Reports', count: counts.bugReports },
    { key: 'executions', label: 'Test Executions', disabled: true, note: COMING_SOON },
    { key: 'documents', label: 'Documents', disabled: true, note: COMING_SOON },
    { key: 'history', label: 'History', count: counts.historyActivities },
    { key: 'settings', label: 'Settings' },
  ]
  const active = tabs.find((t) => t.key === tab && !t.disabled)?.key ?? 'overview'

  return (
    <section className="page project-overview">
      {project.archived && (
        <div className="status status-warning project-archived-banner" role="status">
          <span><span aria-hidden="true">▣ </span><strong>This project is archived.</strong> It is hidden from the dashboard, project selector and QA tools. Its data is kept.</span>
          <button type="button" className="btn btn-sm" onClick={restore}><Icon name="refresh" size={14} /> Restore project</button>
        </div>
      )}

      <header className="card project-header">
        <ProjectAvatar project={project} size={52} />
        <div className="project-header-text">
          <div className="project-header-title">
            <h1><bdi>{project.name}</bdi></h1>
            <ProjectStatusBadge project={project} />
            {isCurrent && <span className="badge badge-blue"><span aria-hidden="true">✓</span> Current project</span>}
          </div>
          {project.description && <p className="project-header-desc">{project.description}</p>}
          <p className="hint">{project.applicationType} · {project.platforms.join(', ')} · Updated <time dateTime={project.updatedAt} title={formatDate(project.updatedAt)}>{relativeTime(project.updatedAt)}</time></p>
        </div>
        <div className="page-actions">
          {!isCurrent && !project.archived && <button type="button" className="btn" onClick={() => requestSelect(project.id)}>Make current project</button>}
          <button type="button" className="btn btn-primary" onClick={() => onTab('settings')}><Icon name="edit" size={16} /> Edit Project</button>
          <ActionsMenu label={`More actions for ${project.name}`} items={[
            { label: 'Duplicate Project', onSelect: duplicate },
            { label: 'Export project data (JSON)', onSelect: () => exportAs('json') },
            { label: 'Export project data (CSV)', onSelect: () => exportAs('csv') },
            { label: 'Archive or delete in Settings', onSelect: () => onTab('settings') },
          ]} />
        </div>
      </header>

      <Tabs tabs={tabs} value={active} onChange={onTab} idPrefix="project" label="Project sections" variant="line" className="project-tabs" />
      <p className="hint project-scope-note"><span aria-hidden="true">◎ </span>Scope: <strong><bdi>{project.name}</bdi></strong> only. These tabs show this project's saved work and open your existing QA Copilot tools.</p>

      <div role="tabpanel" id={`project-panel-${active}`} aria-labelledby={`project-tab-${active}`}>
        {active === 'overview' && <OverviewTab data={state.data} archived={project.archived} openTool={openTool} onViewActivity={onViewActivity} onTab={onTab} />}
        {MODULE_TABS[active] && <ActivityTab key={active} projectId={project.id} config={MODULE_TABS[active]} archived={project.archived} openTool={openTool} onViewHistory={onViewHistory} onViewActivity={onViewActivity} />}
        {active === 'bugReports' && <BugTab projectId={project.id} archived={project.archived} openTool={openTool} />}
        {active === 'settings' && (
          <ProjectSettings key={project.updatedAt} project={project} toast={push} onChanged={() => reloadAll()} onDeleted={setDeleted} />
        )}
      </div>
      <Toasts toasts={toasts} onDismiss={dismiss} />
    </section>
  )
}

function OverviewTab({ data, archived, openTool, onViewActivity, onTab }) {
  const { counts, recentActivity, recentTestCases, recentBugReports, bugError } = data
  const nothingYet = recentActivity.length === 0 && counts.bugReports === 0
  const action = (tool, label, icon, primary) => (
    <button type="button" className={`btn ${primary ? 'btn-primary' : ''}`} onClick={() => openTool(tool)} disabled={archived}><Icon name={icon} size={16} /> {label}</button>
  )
  return (
    <div className="project-overview-grid">
      <div className="metric-grid project-stats">
        <Metric label="Total Requirements" value={counts.requirements} note="From the latest version of each analysis" tone="blue" />
        <Metric label="Total Test Cases" value={counts.testCases} note="From the latest version of each generation" tone="violet" />
        <Metric label="Total Bug Reports" value={counts.bugReports} note={`${counts.openBugReports} not closed`} tone="orange" />
        <Metric label="Total Test Executions" value="—" note="No data source yet: QA Copilot does not record test runs" tone="teal" />
      </div>
      {bugError && <p className="status status-warning" role="alert">Bug reports could not be read: {bugError}</p>}

      <section className="card section" aria-labelledby="po-quick">
        <h2 id="po-quick" className="card-title">Quick Actions</h2>
        <p className="hint">{archived ? 'Restore the project to work in it.' : 'Opens the tool with this project selected.'}</p>
        <div className="history-start">
          {action('analyzer', 'Analyze Requirements', 'analyzer', true)}
          {action('testCases', 'Generate Test Cases', 'generator')}
          {action('bugs', 'Create Bug Report', 'bug')}
          <button type="button" className="btn" disabled aria-describedby="po-exec-soon"><Icon name="check" size={16} /> Execute Test Cases</button>
          <span id="po-exec-soon" className="badge badge-neutral">{COMING_SOON}</span>
        </div>
      </section>

      {nothingYet ? (
        <div className="card empty-state">
          <Icon name="projects" size={28} />
          <strong>This project has no activity yet</strong>
          <p className="hint">Analyze requirements or generate test cases to get started.</p>
          {!archived && <button type="button" className="btn btn-primary" onClick={() => openTool('analyzer')}>Analyze Requirements</button>}
        </div>
      ) : (
        <div className="project-overview-cols">
          <section className="card section" aria-labelledby="po-exec">
            <h2 id="po-exec" className="card-title">Test Execution Summary</h2>
            <div className="empty-state project-exec-empty">
              <span aria-hidden="true" className="project-donut-empty" />
              <strong>No test executions yet</strong>
              <p className="hint">QA Copilot does not record test runs yet, so there are no Passed, Failed, Blocked or Not Executed results to show.</p>
            </div>
          </section>

          <section className="card section" aria-labelledby="po-activity">
            <div className="section-head">
              <h2 id="po-activity" className="card-title">Recent Activity</h2>
              <button type="button" className="link-btn" onClick={() => onTab('history')}>View all</button>
            </div>
            {recentActivity.length === 0 ? <p className="hint">No History activities yet.</p> : (
              <ul className="recent-list">
                {recentActivity.map((a) => (
                  <li key={a.id}>
                    <button type="button" className="link-btn" onClick={() => onViewActivity(a.id)}>{a.title}</button>
                    <div className="recent-meta"><ModuleBadge module={a.module} /> <StatusBadge status={a.status} /> <time dateTime={a.updatedAt} title={formatDate(a.updatedAt)}>{relativeTime(a.updatedAt)}</time></div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card section project-wide" aria-labelledby="po-cases">
            <div className="section-head">
              <h2 id="po-cases" className="card-title">Recent Test Cases</h2>
              <button type="button" className="link-btn" onClick={() => onTab('testCases')}>View all</button>
            </div>
            {recentTestCases.length === 0 ? <p className="hint">No generated test cases yet.</p> : (
              <div className="table-wrap">
                <table className="table">
                  <caption className="visually-hidden">Recent test cases</caption>
                  <thead><tr><th scope="col">ID</th><th scope="col">Title</th><th scope="col">Priority</th><th scope="col">From</th><th scope="col">Saved</th></tr></thead>
                  <tbody>
                    {recentTestCases.map((tc) => (
                      <tr key={`${tc.activityId}-${tc.id}`}>
                        <td><code>{tc.id}</code></td>
                        <td>{tc.scenario}</td>
                        <td>{tc.priority || '—'}</td>
                        <td><button type="button" className="link-btn" onClick={() => onViewActivity(tc.activityId)}>{tc.activityTitle}</button></td>
                        <td><time dateTime={tc.savedAt}>{formatDate(tc.savedAt, { short: true })}</time></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="hint">Test cases have no Passed or Failed status, because test runs are not recorded yet.</p>
          </section>

          <section className="card section project-wide" aria-labelledby="po-bugs">
            <div className="section-head">
              <h2 id="po-bugs" className="card-title">Recent Bug Reports</h2>
              <button type="button" className="link-btn" onClick={() => onTab('bugReports')}>View all</button>
            </div>
            <BugTable reports={recentBugReports} empty="No saved bug reports yet." />
          </section>
        </div>
      )}
    </div>
  )
}

function ActivityTab({ projectId, config, archived, openTool, onViewHistory, onViewActivity }) {
  const [state, setState] = useState({ status: 'loading', data: null, error: '' })
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let live = true
    listActivities({ projectId, module: config.module ?? 'all', sort: 'updated', pageSize: 25 })
      .then((data) => { if (live) setState({ status: 'ready', data, error: '' }) })
      .catch((err) => { if (live) setState({ status: 'error', data: null, error: err.message }) })
    return () => { live = false }
  }, [projectId, config.module, reload])
  return (
    <section className="card section">
      <div className="section-head">
        <p className="hint">{config.module ? `${MODULES[config.module]} activities saved in this project.` : 'Everything saved in this project.'}{state.data && state.data.total > 25 ? ` Showing the latest 25 of ${state.data.total}.` : ''}</p>
        <div className="history-start">
          <button type="button" className="btn" onClick={() => onViewHistory({ module: config.module ?? 'all', projectId })}>View in History</button>
          {config.tool !== 'history' && <button type="button" className="btn btn-primary" onClick={() => openTool(config.tool)} disabled={archived}>{config.toolLabel}</button>}
        </div>
      </div>
      {state.status === 'loading' && <div aria-busy="true">{[1, 2, 3].map((i) => <span key={i} className="skeleton skeleton-row" />)}</div>}
      {state.status === 'error' && <p className="status status-error" role="alert">{state.error} <button type="button" className="link-btn" onClick={() => setReload((n) => n + 1)}>Retry</button></p>}
      {state.data && (state.data.total === 0 ? <p className="hint">{config.empty}</p> : (
        <div className="table-wrap">
          <table className="table">
            <caption className="visually-hidden">Saved activities</caption>
            <thead><tr><th scope="col">Title</th>{!config.module && <th scope="col">Module</th>}<th scope="col">Status</th><th scope="col">Versions</th><th scope="col">Last updated</th></tr></thead>
            <tbody>
              {state.data.items.map((a) => (
                <tr key={a.id}>
                  <td><button type="button" className="link-btn" onClick={() => onViewActivity(a.id)}>{a.title}</button></td>
                  {!config.module && <td><ModuleBadge module={a.module} /></td>}
                  <td><StatusBadge status={a.status} /></td>
                  <td>{a.versionCount}</td>
                  <td><time dateTime={a.updatedAt} title={formatDate(a.updatedAt)}>{relativeTime(a.updatedAt)}</time></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </section>
  )
}

function BugTab({ projectId, archived, openTool }) {
  let reports = []
  let error = ''
  try { reports = listReports().filter((r) => r.projectId === projectId) } catch (err) { error = err.message }
  return (
    <section className="card section">
      <div className="section-head">
        <p className="hint">Bug reports saved in this project, newest first.</p>
        <button type="button" className="btn btn-primary" onClick={() => openTool('bugs')} disabled={archived}>Create Bug Report</button>
      </div>
      {error ? <p className="status status-error" role="alert">{error}</p> : <BugTable reports={reports} empty="No saved bug reports in this project yet." />}
    </section>
  )
}

function BugTable({ reports, empty }) {
  if (reports.length === 0) return <p className="hint">{empty}</p>
  return (
    <div className="table-wrap">
      <table className="table">
        <caption className="visually-hidden">Bug reports</caption>
        <thead><tr><th scope="col">ID</th><th scope="col">Title</th><th scope="col">Severity</th><th scope="col">Priority</th><th scope="col">Status</th><th scope="col">Updated</th></tr></thead>
        <tbody>
          {reports.map((r) => (
            <tr key={r.id}>
              <td><code>{r.id}</code></td>
              <td>{r.title || <span className="hint">Untitled</span>}</td>
              <td>{r.severity || '—'}</td>
              <td>{r.priority || '—'}</td>
              <td>{r.status || 'Open'}</td>
              <td>{r.updatedAt ? <time dateTime={r.updatedAt}>{formatDate(r.updatedAt, { short: true })}</time> : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
