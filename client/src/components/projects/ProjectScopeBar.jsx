import { useId } from 'react'
import Icon from '../Icon.jsx'
import { useProject } from './projectContext.js'
import { ProjectAvatar } from './ProjectParts.jsx'

/**
 * One line at the top of each QA tool saying which project new work is saved to.
 * With no project it asks you to choose or create one, because nothing is saved without a project.
 */
export default function ProjectScopeBar({ what = 'New work', onCreate, onOpenProject }) {
  const { current, projects, status, requestSelect } = useProject()
  const selectId = useId()
  if (status === 'loading') return null
  if (current) {
    return (
      <div className="project-scope" role="note">
        <ProjectAvatar project={current} size={22} />
        <span><strong>Project: <bdi>{current.name}</bdi></strong> <span className="project-scope-hint">{what} is saved to this project.</span></span>
        {onOpenProject && <button type="button" className="link-btn" onClick={() => onOpenProject(current.id)}>Open project</button>}
      </div>
    )
  }
  return (
    <div className="project-scope project-scope-missing" role="note">
      <span className="project-scope-icon" aria-hidden="true">!</span>
      <span>
        <strong>No project selected.</strong> <span className="project-scope-hint">Choose or create a project first. Results are not saved to History without one.</span>
      </span>
      {projects.length > 0 && (
        <span className="project-scope-choose">
          <label htmlFor={selectId} className="visually-hidden">Choose a project</label>
          <select id={selectId} className="input input-sm" value="" onChange={(e) => e.target.value && requestSelect(e.target.value)}>
            <option value="">Choose a project…</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </span>
      )}
      {onCreate && <button type="button" className="btn btn-sm" onClick={onCreate}><Icon name="plus" size={14} /> Create Project</button>}
    </div>
  )
}
