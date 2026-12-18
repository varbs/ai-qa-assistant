import { useId, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { AppearanceFields, ErrorSummary, GeneralFields } from './ProjectForm.jsx'
import { ArchiveProjectDialog, DeleteProjectDialog } from './ProjectDialogs.jsx'
import { useProject } from './projectContext.js'
import {
  archiveProject, deleteProject, exportProject, restoreProject, updateProject, urlProblem,
  BROWSERS, ENVIRONMENTS, FRAMEWORKS, VIEWPORTS,
} from '../../utils/projectStore.js'
import { ENV_NOTE } from '../../utils/projectView.js'
import { download } from '../../utils/clipboard.js'

const GENERAL_KEYS = ['name', 'description', 'applicationType', 'status', 'platforms', 'icon', 'color']
const pickGeneral = (p) => Object.fromEntries(GENERAL_KEYS.map((k) => [k, p[k]]))
const SECTIONS = [['general', 'General Information'], ['environments', 'Environments'], ['preferences', 'Project Preferences'], ['data', 'Data Management']]
const safeName = (name) => name.replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'project'

/** Project Settings: general details, environment URLs, preferences, and export, archive or delete. */
export default function ProjectSettings({ project, onChanged, onDeleted, toast }) {
  const { refresh } = useProject()
  const sectionRefs = useRef({})
  const [dialog, setDialog] = useState(null)
  const [busy, setBusy] = useState(false)

  async function save(patch, message) {
    const next = await updateProject(project.id, patch)
    await refresh()
    onChanged(next)
    if (message) toast(message)
    return next
  }

  async function archiveOrRestore(kind) {
    setBusy(true)
    try {
      const next = kind === 'archive' ? await archiveProject(project.id) : await restoreProject(project.id)
      setDialog(null)
      await refresh()
      onChanged(next)
      toast(kind === 'archive' ? `“${project.name}” was archived. Its data is kept.` : `“${project.name}” was restored.`)
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  async function remove(typed) {
    setBusy(true)
    try {
      const result = await deleteProject(project.id, typed)
      setDialog(null)
      await refresh()
      onDeleted(result)
    } catch (err) {
      toast(err.message, 'error')
      setBusy(false)
    }
  }

  return (
    <div className="project-settings">
      <nav className="project-settings-nav" aria-label="Project settings sections">
        <div className="nav-group-label">Project settings</div>
        {SECTIONS.map(([key, label]) => (
          <button key={key} type="button" className="nav-item" onClick={() => { sectionRefs.current[key]?.scrollIntoView({ block: 'start' }); sectionRefs.current[key]?.querySelector('h2')?.focus() }}>{label}</button>
        ))}
      </nav>
      <div className="project-settings-body">
        <section ref={(el) => { sectionRefs.current.general = el }} className="card section" aria-labelledby="ps-general">
          <GeneralSection project={project} onSave={save} />
        </section>
        <section ref={(el) => { sectionRefs.current.environments = el }} className="card section" aria-labelledby="ps-env">
          <EnvironmentsSection project={project} onSave={save} />
        </section>
        <section ref={(el) => { sectionRefs.current.preferences = el }} className="card section" aria-labelledby="ps-prefs">
          <PreferencesSection project={project} onSave={save} />
        </section>
        <section ref={(el) => { sectionRefs.current.data = el }} className="card section" aria-labelledby="ps-data">
          <DataSection project={project} toast={toast} onArchive={() => setDialog('archive')} onRestore={() => archiveOrRestore('restore')} onDelete={() => setDialog('delete')} busy={busy} />
        </section>
      </div>
      {dialog === 'archive' && <ArchiveProjectDialog project={project} busy={busy} onCancel={() => setDialog(null)} onConfirm={() => archiveOrRestore('archive')} />}
      {dialog === 'delete' && <DeleteProjectDialog project={project} busy={busy} onCancel={() => setDialog(null)} onConfirm={remove} />}
    </div>
  )
}

function GeneralSection({ project, onSave }) {
  const [value, setValue] = useState(() => pickGeneral(project))
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const summaryRef = useRef(null)
  const dirty = JSON.stringify(value) !== JSON.stringify(pickGeneral(project))
  async function submit(e) {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    try {
      const next = await onSave(value, 'Project details saved.')
      setValue(pickGeneral(next))
      setErrors({})
    } catch (err) {
      setErrors(err.fieldErrors ?? { name: err.message })
      setTimeout(() => summaryRef.current?.focus(), 0)
    } finally {
      setSaving(false)
    }
  }
  return (
    <form onSubmit={submit} noValidate>
      <h2 id="ps-general" className="card-title" tabIndex={-1}>General Information</h2>
      <p className="hint">Basic details shown across the project workspace.</p>
      <ErrorSummary errors={errors} prefix="ps" summaryRef={summaryRef} intro="Fix the highlighted fields, then save." />
      <GeneralFields value={value} onChange={setValue} errors={errors} prefix="ps" disabled={saving} />
      <AppearanceFields value={value} onChange={setValue} prefix="ps" disabled={saving} />
      <div className="form-actions">
        <button type="button" className="btn" disabled={!dirty || saving} onClick={() => { setValue(pickGeneral(project)); setErrors({}) }}>Discard changes</button>
        <button type="submit" className="btn btn-primary" disabled={!dirty || saving}>{saving ? 'Saving…' : 'Save changes'}</button>
      </div>
    </form>
  )
}

function EnvironmentsSection({ project, onSave }) {
  const [editing, setEditing] = useState(null) // { key, value, error }
  const [busy, setBusy] = useState(false)
  const inputId = useId()
  const configured = ENVIRONMENTS.filter(({ key }) => project.environments?.[key])
  const missing = ENVIRONMENTS.filter(({ key }) => !project.environments?.[key])

  async function saveUrl(key, url) {
    setBusy(true)
    try {
      await onSave({ environments: { ...project.environments, [key]: url } }, url ? 'Environment URL saved.' : 'Environment URL removed.')
      setEditing(null)
    } catch (err) {
      setEditing((e) => e && { ...e, error: err.fieldErrors?.[`environments.${key}`] ?? err.message })
    } finally {
      setBusy(false)
    }
  }
  function submit(e) {
    e.preventDefault()
    const problem = urlProblem(editing.value) || (!editing.value.trim() ? 'Enter a full URL starting with http:// or https://.' : '')
    if (problem) { setEditing({ ...editing, error: problem }); return }
    saveUrl(editing.key, editing.value.trim())
  }

  const editor = (key, label) => (
    <form className="project-env-edit" onSubmit={submit} noValidate>
      <label htmlFor={inputId}>{label} URL</label>
      <input id={inputId} className="input" type="url" inputMode="url" autoFocus value={editing.value} placeholder="https://" spellCheck={false} autoComplete="off"
        onChange={(e) => setEditing({ ...editing, value: e.target.value, error: '' })} aria-invalid={editing.error ? true : undefined} aria-describedby={`${inputId}-msg`} />
      <span id={`${inputId}-msg`} className={editing.error ? 'field-error' : 'hint'}>{editing.error ? <><span aria-hidden="true">✕ </span>{editing.error}</> : 'Enter a full URL starting with http:// or https://. No user names or passwords.'}</span>
      <div className="form-actions">
        <button type="button" className="btn btn-sm" onClick={() => setEditing(null)} disabled={busy}>Cancel</button>
        <button type="submit" className="btn btn-sm btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save URL'}</button>
      </div>
    </form>
  )

  return (
    <>
      <h2 id="ps-env" className="card-title" tabIndex={-1}>Environments</h2>
      <p className="hint">Saved as project configuration. Edit or remove the ones you do not use.</p>
      {configured.length === 0 && !editing && <p className="hint">No environments configured.</p>}
      <ul className="project-env-list">
        {configured.map(({ key, label }) => (
          <li key={key} className="project-env-row">
            {editing?.key === key ? editor(key, label) : (
              <>
                <div className="project-env-info">
                  <strong>{label}</strong> {key === 'production' && <span className="badge badge-warn">Live users</span>}
                  {/* Shown as text, not a link: the app never opens these addresses. */}
                  <code className="project-env-url">{project.environments[key]}</code>
                </div>
                <div className="project-env-actions">
                  <button type="button" className="btn btn-sm" onClick={() => setEditing({ key, value: project.environments[key], error: '' })} aria-label={`Edit ${label} URL`}><Icon name="edit" size={14} /> Edit</button>
                  <button type="button" className="btn btn-sm" onClick={() => saveUrl(key, '')} disabled={busy} aria-label={`Remove ${label} URL`}><Icon name="trash" size={14} /> Remove</button>
                </div>
              </>
            )}
          </li>
        ))}
        {editing && !project.environments?.[editing.key] && <li className="project-env-row">{editor(editing.key, ENVIRONMENTS.find((e) => e.key === editing.key).label)}</li>}
      </ul>
      {missing.length > 0 && !editing && (
        <div className="history-start">
          {missing.map(({ key, label }) => (
            <button key={key} type="button" className="btn btn-sm" onClick={() => setEditing({ key, value: '', error: '' })}><Icon name="plus" size={14} /> Add {label}</button>
          ))}
        </div>
      )}
      <p className="hint"><Icon name="info" size={14} /> {ENV_NOTE}</p>
    </>
  )
}

function PreferencesSection({ project, onSave }) {
  const [value, setValue] = useState(project.preferences)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const id = useId()
  const dirty = JSON.stringify(value) !== JSON.stringify(project.preferences)
  const set = (patch) => setValue((v) => ({ ...v, ...patch }))
  async function submit(e) {
    e.preventDefault()
    setSaving(true)
    setError('')
    try { await onSave({ preferences: value }, 'Project preferences saved.') } catch (err) { setError(err.message) } finally { setSaving(false) }
  }
  return (
    <form onSubmit={submit}>
      <h2 id="ps-prefs" className="card-title" tabIndex={-1}>Project Preferences</h2>
      <p className="hint">Defaults for testing in this project. They are saved for later use; the Live URL check still asks for its own settings and your permission every time.</p>
      <div className="project-fields">
        <div className="field">
          <label htmlFor={`${id}-browser`}>Default browser</label>
          <select id={`${id}-browser`} className="input" value={value.defaultBrowser} onChange={(e) => set({ defaultBrowser: e.target.value })}>
            {BROWSERS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${id}-viewport`}>Default viewport</label>
          <select id={`${id}-viewport`} className="input" value={value.defaultViewport} onChange={(e) => set({ defaultViewport: e.target.value })}>
            {VIEWPORTS.map((v) => <option key={v.value} value={v.value}>{v.label} {v.width} × {v.height}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${id}-env`}>Default test execution environment</label>
          <select id={`${id}-env`} className="input" value={value.defaultExecutionEnvironment} onChange={(e) => set({ defaultExecutionEnvironment: e.target.value })}
            aria-describedby={value.defaultExecutionEnvironment === 'production' ? `${id}-prod` : undefined}>
            {ENVIRONMENTS.map((e) => <option key={e.key} value={e.key}>{e.label}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${id}-framework`}>Preferred testing framework</label>
          <select id={`${id}-framework`} className="input" value={value.preferredFramework} onChange={(e) => set({ preferredFramework: e.target.value })}>
            {FRAMEWORKS.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </div>
      </div>
      {value.defaultExecutionEnvironment === 'production' && (
        <p id={`${id}-prod`} className="status status-warning"><span aria-hidden="true">! </span><strong>Production is the default.</strong> Test runs could affect real customers, so choose Staging unless you are sure.</p>
      )}
      {error && <p className="status status-error" role="alert">{error}</p>}
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={!dirty || saving}>{saving ? 'Saving…' : 'Save preferences'}</button>
      </div>
    </form>
  )
}

function DataSection({ project, toast, onArchive, onRestore, onDelete, busy }) {
  const [format, setFormat] = useState('json')
  const [exporting, setExporting] = useState(false)
  const id = useId()
  async function exportData() {
    setExporting(true)
    try {
      const body = await exportProject(project.id, format)
      download(`${safeName(project.name)}-export.${format}`, body, format === 'csv' ? 'text/csv' : 'application/json')
      toast(`Exported this project's data as ${format.toUpperCase()}.`)
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setExporting(false)
    }
  }
  return (
    <>
      <h2 id="ps-data" className="card-title" tabIndex={-1}>Project Data Management</h2>
      <p className="hint">Export, archive or remove this project.</p>
      <div className="project-data-row">
        <div><strong>Export project data</strong><p className="hint">This project's History activities, test cases and bug reports only. Files and screenshots are never stored, so they are not included.</p></div>
        <div className="project-data-actions">
          <label htmlFor={`${id}-format`} className="visually-hidden">Export format</label>
          <select id={`${id}-format`} className="input input-sm" value={format} onChange={(e) => setFormat(e.target.value)}>
            <option value="json">JSON</option><option value="csv">CSV</option>
          </select>
          <button type="button" className="btn" onClick={exportData} disabled={exporting}><Icon name="download" size={16} /> {exporting ? 'Exporting…' : 'Export'}</button>
        </div>
      </div>
      {project.archived ? (
        <div className="project-data-row">
          <div><strong>Restore archived project</strong><p className="hint">Bring it back to the dashboard and project selector.</p></div>
          <button type="button" className="btn" onClick={onRestore} disabled={busy}><Icon name="refresh" size={16} /> Restore project</button>
        </div>
      ) : (
        <div className="project-data-row">
          <div><strong>Archive project</strong><p className="hint">Hide it from the dashboard and project selector. All data is kept.</p></div>
          <button type="button" className="btn" onClick={onArchive} disabled={busy}><Icon name="archive" size={16} /> Archive project</button>
        </div>
      )}
      <div className="project-data-row project-data-danger">
        <div><strong>Delete project</strong><p className="hint">Permanently deletes the project and everything in it. This cannot be undone.</p></div>
        <button type="button" className="btn btn-danger" onClick={onDelete} disabled={busy}><Icon name="trash" size={16} /> Delete project</button>
      </div>
    </>
  )
}
