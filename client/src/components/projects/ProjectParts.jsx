import Icon from '../Icon.jsx'
import { PROJECT_COLOR, PROJECT_STATUS_STYLE, projectStatusOf } from '../../utils/projectView.js'

/** The project's icon on its color. Decorative: the name is always written next to it. */
export function ProjectAvatar({ project, size = 28 }) {
  const color = PROJECT_COLOR[project?.color] ?? PROJECT_COLOR.blue
  return (
    <span className="project-avatar" aria-hidden="true" style={{ width: size, height: size, color: color.fg, background: color.bg }}>
      <Icon name={project?.icon || 'folder'} size={Math.round(size * 0.55)} strokeWidth={2} />
    </span>
  )
}

export function ProjectStatusBadge({ project, status = projectStatusOf(project) }) {
  const style = PROJECT_STATUS_STYLE[status] ?? PROJECT_STATUS_STYLE.Active
  return <span className={`badge ${style.tone}`}><span aria-hidden="true">{style.symbol}</span> {status}</span>
}
