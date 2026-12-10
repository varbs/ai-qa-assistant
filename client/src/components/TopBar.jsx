import Icon from './Icon.jsx'

// Top bar: sidebar toggle, breadcrumb and the light/dark theme switch.
export default function TopBar({ pageLabel, onHome, sidebarCollapsed, onToggleSidebar, theme, onToggleTheme }) {
  const isDashboard = !onHome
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
          <li>
            {isDashboard
              ? <span className="breadcrumb-parent">Workspace</span>
              : <button type="button" className="breadcrumb-link" onClick={onHome}>Dashboard</button>}
          </li>
          <li aria-current="page">{pageLabel}</li>
        </ol>
      </nav>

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
