import { useRef } from 'react'
import Icon from './Icon.jsx'

/**
 * An accessible tab row. The caller renders the panels, each with
 * id={`${idPrefix}-panel-${key}`} and aria-labelledby={`${idPrefix}-tab-${key}`}.
 * tabs: [{ key, label, icon?, count?, disabled?, note? }]. A disabled tab is shown with its note
 * (for example "Coming soon") and skipped by the arrow keys.
 */
export default function Tabs({ tabs, value, onChange, idPrefix, label, variant = 'pill', className = '' }) {
  const refs = useRef({})

  // Arrow keys, Home and End move between tabs, as screen reader users expect.
  function handleKeyDown(event) {
    const usable = tabs.filter((t) => !t.disabled)
    const index = usable.findIndex((t) => t.key === value)
    const target = {
      ArrowRight: (index + 1) % usable.length,
      ArrowLeft: (index - 1 + usable.length) % usable.length,
      Home: 0,
      End: usable.length - 1,
    }[event.key]
    if (target === undefined) return
    event.preventDefault()
    const next = usable[target].key
    onChange(next)
    refs.current[next]?.focus()
  }

  return (
    <div className={`${variant === 'line' ? 'tabs tabs-line' : 'tabs'} ${className}`.trim()} role="tablist" aria-label={label} onKeyDown={handleKeyDown}>
      {tabs.map((t) => (
        <button
          key={t.key}
          ref={(el) => { refs.current[t.key] = el }}
          type="button"
          role="tab"
          id={`${idPrefix}-tab-${t.key}`}
          aria-selected={value === t.key}
          aria-controls={t.disabled ? undefined : `${idPrefix}-panel-${t.key}`}
          aria-disabled={t.disabled || undefined}
          tabIndex={value === t.key ? 0 : -1}
          className={`${value === t.key ? 'tab tab-active' : 'tab'}${t.disabled ? ' tab-disabled' : ''}`}
          onClick={() => { if (!t.disabled) onChange(t.key) }}
        >
          {t.icon && <Icon name={t.icon} />}
          {t.label}
          {t.count !== undefined && t.count !== null && <span className="tab-count">{t.count}</span>}
          {t.note && <span className="tab-note">{t.note}</span>}
        </button>
      ))}
    </div>
  )
}
