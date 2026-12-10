import { useRef } from 'react'
import Icon from './Icon.jsx'

/**
 * An accessible tab row. The caller renders the panels, each with
 * id={`${idPrefix}-panel-${key}`} and aria-labelledby={`${idPrefix}-tab-${key}`}.
 * tabs: [{ key, label, icon?, count? }]
 */
export default function Tabs({ tabs, value, onChange, idPrefix, label, variant = 'pill' }) {
  const refs = useRef({})

  // Arrow keys, Home and End move between tabs, as screen reader users expect.
  function handleKeyDown(event) {
    const index = tabs.findIndex((t) => t.key === value)
    const target = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key]
    if (target === undefined) return
    event.preventDefault()
    const next = tabs[target].key
    onChange(next)
    refs.current[next]?.focus()
  }

  return (
    <div className={variant === 'line' ? 'tabs tabs-line' : 'tabs'} role="tablist" aria-label={label} onKeyDown={handleKeyDown}>
      {tabs.map((t) => (
        <button
          key={t.key}
          ref={(el) => { refs.current[t.key] = el }}
          type="button"
          role="tab"
          id={`${idPrefix}-tab-${t.key}`}
          aria-selected={value === t.key}
          aria-controls={`${idPrefix}-panel-${t.key}`}
          tabIndex={value === t.key ? 0 : -1}
          className={value === t.key ? 'tab tab-active' : 'tab'}
          onClick={() => onChange(t.key)}
        >
          {t.icon && <Icon name={t.icon} />}
          {t.label}
          {t.count !== undefined && <span className="tab-count">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}
