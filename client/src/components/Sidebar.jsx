import Icon from './Icon.jsx'

// Left navigation, in groups (Workspace, QA tools). On phones it turns into a scrolling row at the top (see App.css).
export default function Sidebar({ groups, current, onSelect, collapsed }) {
  return (
    <aside className={collapsed ? 'sidebar sidebar-collapsed' : 'sidebar'}>
      <div className="brand">
        <span className="brand-mark"><Icon name="logo" size={19} strokeWidth={2} /></span>
        <span className="brand-name">QA Copilot</span>
      </div>

      <nav aria-label="Main" className="sidebar-nav">
        {groups.map((group) => (
          <div key={group.label} className="nav-group" role="group" aria-labelledby={`nav-group-${group.label}`}>
            <div id={`nav-group-${group.label}`} className="nav-group-label">{group.label}</div>
            {group.items.map((item) => (
              <button
                key={item.key}
                type="button"
                className={current === item.key ? 'nav-item nav-item-active' : 'nav-item'}
                aria-current={current === item.key ? 'page' : undefined}
                title={collapsed ? item.label : undefined}
                onClick={() => onSelect(item.key)}
              >
                <Icon name={item.icon} />
                <span className="nav-label">{item.label}</span>
              </button>
            ))}
          </div>
        ))}
      </nav>

      <div className="sidebar-promo">
        <strong>Your AI QA companion</strong>
        <span>From requirement to bug report, in one workspace.</span>
      </div>
    </aside>
  )
}
