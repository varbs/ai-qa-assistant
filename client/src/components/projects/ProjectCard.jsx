import { ActionsMenu } from '../history/parts.jsx'
import { ProjectAvatar, ProjectStatusBadge } from './ProjectParts.jsx'
import { relativeTime, formatDate } from '../../utils/historyView.js'

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function menuItems(project, actions) {
  return [
    { label: 'Open Project', onSelect: () => actions.open(project) },
    { label: 'Edit Project', onSelect: () => actions.edit(project) },
    { label: 'Duplicate Project', onSelect: () => actions.duplicate(project) },
    project.archived ? { label: 'Restore Project', onSelect: () => actions.restore(project) } : { label: 'Archive Project', onSelect: () => actions.archive(project) },
    { label: 'Delete Project', danger: true, onSelect: () => actions.remove(project) },
  ]
}

/**
 * Grid card. The name is the card's link and its click area covers the card; the menu sits above it,
 * so opening the menu never opens the project.
 */
export function ProjectCard({ project, isCurrent, actions, headingLevel = 3 }) {
  const Heading = `h${headingLevel}`
  return (
    <article className="card project-card">
      <div className="project-card-top">
        <ProjectAvatar project={project} size={40} />
        <div className="project-card-title">
          <Heading className="project-card-name">
            <button type="button" className="project-card-link" onClick={() => actions.open(project)}><bdi>{project.name}</bdi></button>
          </Heading>
          <span className="hint">{project.applicationType}</span>
        </div>
        <div className="project-card-menu">
          <ActionsMenu label={`Actions for ${project.name}`} items={menuItems(project, actions)} />
        </div>
      </div>
      <p className="project-card-desc">{project.description || <span className="hint">No description</span>}</p>
      <div className="project-card-badges">
        <ProjectStatusBadge project={project} />
        {project.platforms.map((p) => <span key={p} className="badge badge-neutral">{p}</span>)}
        {isCurrent && <span className="badge badge-blue"><span aria-hidden="true">✓</span> Current project</span>}
      </div>
      <dl className="project-card-stats">
        <div><dt>Test Cases</dt><dd>{project.counts.testCases}</dd></div>
        <div><dt>Bug Reports</dt><dd>{project.counts.bugReports}</dd></div>
        <div><dt>Updated</dt><dd><time dateTime={project.updatedAt} title={formatDate(project.updatedAt)}>{relativeTime(project.updatedAt)}</time></dd></div>
      </dl>
    </article>
  )
}

export function ProjectTable({ projects, currentId, actions }) {
  return (
    <div className="table-wrap">
      <table className="table project-table">
        <caption className="visually-hidden">Projects</caption>
        <thead>
          <tr><th scope="col">Project</th><th scope="col">Type and platform</th><th scope="col">Status</th><th scope="col">Tests</th><th scope="col">Bugs</th><th scope="col">Last updated</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr>
        </thead>
        <tbody>
          {projects.map((p) => (
            <tr key={p.id}>
              <td>
                <div className="project-table-name">
                  <ProjectAvatar project={p} />
                  <div>
                    <button type="button" className="link-btn project-table-link" onClick={() => actions.open(p)}><bdi>{p.name}</bdi></button>
                    {p.id === currentId && <span className="badge badge-blue"><span aria-hidden="true">✓</span> Current</span>}
                    {p.description && <div className="hint project-table-desc">{p.description}</div>}
                  </div>
                </div>
              </td>
              <td>{p.applicationType}<div className="hint">{p.platforms.join(', ')}</div></td>
              <td><ProjectStatusBadge project={p} /></td>
              <td>{plural(p.counts.testCases, 'case')}</td>
              <td>{plural(p.counts.bugReports, 'bug')}</td>
              <td><time dateTime={p.updatedAt} title={formatDate(p.updatedAt)}>{relativeTime(p.updatedAt)}</time></td>
              <td><ActionsMenu label={`Actions for ${p.name}`} items={menuItems(p, actions)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
