import { useRef, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { useProject } from '../components/projects/projectContext.js'
import { ProjectAvatar, ProjectStatusBadge } from '../components/projects/ProjectParts.jsx'
import { AppearanceFields, EnvironmentFields, ErrorSummary, GeneralFields } from '../components/projects/ProjectForm.jsx'
import { EMPTY_PROJECT, fieldId } from '../utils/projectView.js'
import { createProject, validateProject } from '../utils/projectStore.js'

const PREFIX = 'new-project'

/**
 * Create New Project. The same rules run before saving (here) and in the store (as a server would).
 * The button is disabled while saving, so one click makes one project.
 */
export default function CreateProject({ onCancel, onOpen, onBack }) {
  const { currentId, select, refresh } = useProject()
  const [value, setValue] = useState(EMPTY_PROJECT)
  const [errors, setErrors] = useState({})
  const [phase, setPhase] = useState({ name: 'editing' }) // editing | saving | created | failed
  const saving = useRef(false)
  const summaryRef = useRef(null)
  const successRef = useRef(null)

  function change(next) {
    setValue(next)
    // Once a field was flagged, its message updates as you fix it.
    if (Object.keys(errors).length) {
      const fresh = validateProject(next).errors
      setErrors((old) => Object.fromEntries(Object.keys(old).filter((k) => fresh[k]).map((k) => [k, fresh[k]])))
    }
  }

  async function submit(e) {
    e.preventDefault()
    if (saving.current) return
    const { errors: found } = validateProject(value)
    if (Object.keys(found).length) {
      setErrors(found)
      setTimeout(() => summaryRef.current?.focus(), 0)
      return
    }
    saving.current = true
    setPhase({ name: 'saving' })
    try {
      const project = await createProject(value)
      // The first project becomes the current one, so the QA tools can save right away.
      if (!currentId) await select(project.id)
      else await refresh()
      setPhase({ name: 'created', project })
      setTimeout(() => successRef.current?.focus(), 0)
    } catch (err) {
      if (err.fieldErrors) {
        setErrors(err.fieldErrors)
        setPhase({ name: 'editing' })
        setTimeout(() => summaryRef.current?.focus(), 0)
      } else {
        setPhase({ name: 'failed', error: err.message })
      }
    } finally {
      saving.current = false
    }
  }

  if (phase.name === 'created') {
    const p = phase.project
    return (
      <section className="page">
        <div ref={successRef} tabIndex={-1} className="card empty-state project-created" role="status">
          <ProjectAvatar project={p} size={48} />
          <h1 className="project-created-title">Project created</h1>
          <p>“<bdi>{p.name}</bdi>” is ready. Start by adding requirements, or open the project workspace.</p>
          {p.id === (currentId ?? p.id) && <p className="hint">It is now your current project, so new work in the QA tools is saved to it.</p>}
          <div className="history-start">
            <button type="button" className="btn btn-primary" onClick={() => onOpen(p.id)}>Open Project</button>
            <button type="button" className="btn" onClick={onBack}>Back to Projects</button>
          </div>
        </div>
      </section>
    )
  }

  const busy = phase.name === 'saving'
  const preview = { ...value, name: value.name.trim() || 'Project name' }
  return (
    <section className="page create-project">
      <div className="page-head">
        <div>
          <h1>Create New Project</h1>
          <p className="hint">Set up a workspace for your software testing activities.</p>
        </div>
      </div>

      <ErrorSummary errors={errors} prefix={PREFIX} summaryRef={summaryRef} intro="Fix the highlighted fields, then create the project." />
      {phase.name === 'failed' && (
        <div className="status status-error" role="alert">
          <strong>Project couldn't be created.</strong> Nothing was saved. {phase.error} Your details are still here.{' '}
          <button type="button" className="link-btn" onClick={submit}>Try again</button>
        </div>
      )}

      <form className="create-project-layout" onSubmit={submit} noValidate aria-busy={busy}>
        <div className="create-project-main">
          <section className="card section" aria-labelledby="cp-info">
            <h2 id="cp-info" className="card-title">Project Information</h2>
            <p className="hint">The basics shown across QA Copilot.</p>
            <GeneralFields value={value} onChange={change} errors={errors} prefix={PREFIX} disabled={busy} />
          </section>
          <section className="card section" aria-labelledby="cp-env">
            <h2 id="cp-env" className="card-title">Environment Configuration</h2>
            <p className="hint">Optional. Add the URLs your team tests against. Do not include user names or passwords.</p>
            <EnvironmentFields value={value} onChange={change} errors={errors} prefix={PREFIX} disabled={busy} />
          </section>
          <section className="card section" aria-labelledby="cp-look">
            <h2 id="cp-look" className="card-title">Project Appearance</h2>
            <p className="hint">Helps you spot this project in the sidebar and project selector.</p>
            <AppearanceFields value={value} onChange={change} prefix={PREFIX} disabled={busy} />
          </section>
          <div className="form-actions">
            <button type="button" className="btn" onClick={onCancel} disabled={busy}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Creating project…' : <><Icon name="plus" size={16} /> Create Project</>}
            </button>
          </div>
        </div>

        <aside className="card section create-project-preview" aria-labelledby="cp-preview">
          <h2 id="cp-preview" className="card-title">Preview</h2>
          <div className="project-preview">
            <ProjectAvatar project={preview} size={40} />
            <div>
              <strong className="project-preview-name"><bdi>{preview.name}</bdi></strong>
              <div className="hint">{value.applicationType}</div>
            </div>
          </div>
          <div className="project-card-badges">
            <ProjectStatusBadge project={{ ...preview, archived: false }} />
            {value.platforms.map((p) => <span key={p} className="badge badge-neutral">{p}</span>)}
          </div>
          <p className="hint">This is how the project appears in the project selector and on the Projects page.</p>
          <p className="hint"><a href={`#${fieldId(PREFIX, 'name')}`} onClick={(e) => { e.preventDefault(); document.getElementById(fieldId(PREFIX, 'name'))?.focus() }}>Edit the name</a></p>
        </aside>
      </form>
    </section>
  )
}
