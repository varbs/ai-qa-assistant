import Icon from './Icon.jsx'
import ProjectSelector from './projects/ProjectSelector.jsx'

// Top bar: sidebar toggle, breadcrumb, project selector and the light/dark theme switch.
// trail: [{ label, onClick? }]; the last entry is the current page.
export default function TopBar({ trail, onViewProjects, onCreateProject, sidebarCollapsed, onToggleSidebar, theme, onToggleTheme }) {
  const nextTheme = theme === 'dark' ? 'light' : 'dark'

  return (
    <header className="topbar">
      <button
        type="button"
        className="icon-btn sidebar-toggle"
        aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        aria-expanded={!sidebarCollapsed}
        onClick={onToggleSidebar}
      >
        <Icon name="sidebar" />
      </button>

      <nav aria-label="Breadcrumb" className="breadcrumb">
        <ol>
          {trail.map((item, i) => (
            <li key={i} aria-current={i === trail.length - 1 ? 'page' : undefined}>
              {i === trail.length - 1 ? <bdi>{item.label}</bdi>
                : item.onClick ? <button type="button" className="breadcrumb-link" onClick={item.onClick}><bdi>{item.label}</bdi></button>
                  : <span className="breadcrumb-parent">{item.label}</span>}
            </li>
          ))}
        </ol>
      </nav>

      <ProjectSelector onViewAll={onViewProjects} onCreate={onCreateProject} />

      <div className="topbar-spacer" />

      <button
        type="button"
        className="icon-btn"
        aria-label={`Switch to ${nextTheme} theme`}
        title={`Switch to ${nextTheme} theme`}
        onClick={onToggleTheme}
      >
        <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
      </button>
    </header>
  )
}
