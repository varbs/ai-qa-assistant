import { useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { useProject } from './projectContext.js'
import { ProjectAvatar, ProjectStatusBadge } from './ProjectParts.jsx'

/**
 * Top bar project selector: the current project, every project that is not archived,
 * "View all projects" and "Create Project". Arrow keys move, Escape closes.
 */
export default function ProjectSelector({ onViewAll, onCreate }) {
  const { projects, current, status, requestSelect } = useProject()
  const [open, setOpen] = useState(false)
  const button = useRef(null)
  const menu = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const items = menu.current?.querySelectorAll('[role^=menuitem]')
    ;(menu.current?.querySelector('[aria-checked=true]') ?? items?.[0])?.focus()
    const close = (e) => { if (!menu.current?.contains(e.target) && !button.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  function onKey(e) {
    const items = [...menu.current.querySelectorAll('[role^=menuitem]')]
    const i = items.indexOf(document.activeElement)
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus() }
    if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus() }
    if (e.key === 'Home') { e.preventDefault(); items[0]?.focus() }
    if (e.key === 'End') { e.preventDefault(); items.at(-1)?.focus() }
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); button.current?.focus() }
    if (e.key === 'Tab') setOpen(false)
  }

  function choose(fn) {
    setOpen(false)
    button.current?.focus()
    fn()
  }

  const label = current ? `Switch project. Current project: ${current.name}, ${current.status}` : 'Choose a project. No project selected'
  return (
    <div className="project-selector">
      <button ref={button} type="button" className="project-selector-button" aria-haspopup="menu" aria-expanded={open} aria-label={label}
        onClick={() => setOpen((v) => !v)} onKeyDown={(e) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setOpen(true) } }}>
        {current ? <ProjectAvatar project={current} size={26} /> : <span className="project-avatar project-avatar-empty" aria-hidden="true"><Icon name="folder" size={14} /></span>}
        <span className="project-selector-text">
          <span className="project-selector-kicker">Project</span>
          <span className="project-selector-name">{status === 'loading' ? 'Loading…' : current ? current.name : 'Choose a project'}</span>
        </span>
        <Icon name="chevronDown" size={16} />
      </button>
      {open && (
        <div ref={menu} role="menu" aria-label="Projects" className="project-selector-menu" onKeyDown={onKey}>
          <div className="project-selector-heading" aria-hidden="true">Switch project</div>
          {status === 'error' && <p className="project-selector-note" role="alert">Projects couldn't load. Open Projects to try again.</p>}
          {status !== 'error' && projects.length === 0 && <p className="project-selector-note">No projects yet.</p>}
          {projects.map((p) => (
            <button key={p.id} type="button" role="menuitemradio" aria-checked={p.id === current?.id} tabIndex={-1}
              className={p.id === current?.id ? 'project-selector-item is-current' : 'project-selector-item'}
              onClick={() => choose(() => requestSelect(p.id))}>
              <ProjectAvatar project={p} />
              <span className="project-selector-item-name">{p.name}</span>
              <ProjectStatusBadge project={p} />
              <span className="project-selector-check" aria-hidden="true">{p.id === current?.id ? '✓' : ''}</span>
            </button>
          ))}
          <div className="project-selector-sep" role="separator" />
          <button type="button" role="menuitem" tabIndex={-1} className="project-selector-action" onClick={() => choose(onViewAll)}>
            <Icon name="projects" size={16} /> View all projects
          </button>
          <button type="button" role="menuitem" tabIndex={-1} className="project-selector-action" onClick={() => choose(onCreate)}>
            <Icon name="plus" size={16} /> Create Project
          </button>
        </div>
      )}
    </div>
  )
}
