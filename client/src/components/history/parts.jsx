import { useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { MODULES } from '../../utils/historyStore.js'
import { MODULE_TONE, STATUS_STYLE } from '../../utils/historyView.js'

/** Status with a symbol and a word, so it never depends on color alone. */
export function StatusBadge({ status }) {
  const [tone, symbol, label] = STATUS_STYLE[status] ?? STATUS_STYLE.draft
  return <span className={`badge ${tone}`}><span aria-hidden="true">{symbol}</span> {label}</span>
}

export function ModuleBadge({ module }) {
  return <span className={`badge badge-${MODULE_TONE[module] ?? 'neutral'}`}>{MODULES[module] ?? module}</span>
}

export function FavoriteButton({ activity, onToggle, disabled }) {
  return (
    <button type="button" className={`icon-btn history-star ${activity.favorite ? 'history-star-on' : ''}`} aria-pressed={activity.favorite}
      aria-label={activity.favorite ? `Remove "${activity.title}" from favorites` : `Add "${activity.title}" to favorites`}
      disabled={disabled} onClick={() => onToggle(activity)}>
      <Icon name={activity.favorite ? 'starFilled' : 'star'} size={18} />
    </button>
  )
}

/**
 * A menu button. items: [{ label, onSelect, danger?, disabled? }].
 * Arrow keys move, Escape closes and returns focus to the button.
 */
export function ActionsMenu({ label, items }) {
  const [open, setOpen] = useState(false)
  const [place, setPlace] = useState(null)
  const button = useRef(null)
  const menu = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    menu.current?.querySelector('[role=menuitem]:not([disabled])')?.focus()
    const close = (e) => { if (!menu.current?.contains(e.target) && !button.current?.contains(e.target)) setOpen(false) }
    const hide = () => setOpen(false)
    document.addEventListener('mousedown', close)
    window.addEventListener('resize', hide)
    window.addEventListener('scroll', hide, true)
    return () => {
      document.removeEventListener('mousedown', close)
      window.removeEventListener('resize', hide)
      window.removeEventListener('scroll', hide, true)
    }
  }, [open])
  // The list is fixed to the window, so a scrolling table cannot cut it off. Opens upward near the bottom.
  function toggle() {
    if (open) { setOpen(false); return }
    const r = button.current.getBoundingClientRect()
    const right = Math.max(8, window.innerWidth - r.right)
    setPlace(window.innerHeight - r.bottom < 300 ? { bottom: window.innerHeight - r.top + 4, right } : { top: r.bottom + 4, right })
    setOpen(true)
  }
  function onKey(e) {
    const entries = [...menu.current.querySelectorAll('[role=menuitem]:not([disabled])')]
    const i = entries.indexOf(document.activeElement)
    if (e.key === 'ArrowDown') { e.preventDefault(); entries[(i + 1) % entries.length]?.focus() }
    if (e.key === 'ArrowUp') { e.preventDefault(); entries[(i - 1 + entries.length) % entries.length]?.focus() }
    if (e.key === 'Home') { e.preventDefault(); entries[0]?.focus() }
    if (e.key === 'End') { e.preventDefault(); entries.at(-1)?.focus() }
    if (e.key === 'Escape' || e.key === 'Tab') { setOpen(false); if (e.key === 'Escape') button.current?.focus() }
  }
  return (
    <div className="history-menu">
      <button ref={button} type="button" className="icon-btn" aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={toggle}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); toggle() } }}>
        <Icon name="more" />
      </button>
      {open && (
        <div ref={menu} role="menu" className="history-menu-list" style={place} aria-label={label} onKeyDown={onKey}>
          {items.map((item) => (
            <button key={item.label} type="button" role="menuitem" tabIndex={-1} disabled={item.disabled} className={item.danger ? 'history-menu-danger' : ''}
              onClick={() => { setOpen(false); button.current?.focus(); item.onSelect() }}>
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * A modal dialog built on <dialog>: the browser traps focus inside it and Escape closes it.
 * Focus goes back to the element that opened it.
 */
export function Modal({ title, onClose, children, actions, narrow }) {
  const ref = useRef(null)
  useEffect(() => {
    const opener = document.activeElement
    ref.current?.showModal()
    return () => { if (opener instanceof HTMLElement) opener.focus() }
  }, [])
  return (
    <dialog ref={ref} className={`dialog ${narrow ? 'dialog-narrow' : ''}`} aria-labelledby="modal-title" onCancel={(e) => { e.preventDefault(); onClose() }}>
      <div className="dialog-head">
        <h2 id="modal-title">{title}</h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
      </div>
      {children}
      {actions && <div className="dialog-actions">{actions}</div>}
    </dialog>
  )
}

/** "Delete permanently?" with what will be removed, including every version. */
export function DeleteDialog({ activities, onCancel, onConfirm, busy }) {
  const versions = activities.reduce((n, a) => n + (a.versionCount || 1), 0)
  const what = activities.length === 1 ? `"${activities[0].title}"` : `${activities.length} activities`
  return (
    <Modal narrow title="Delete permanently?" onClose={onCancel}
      actions={<>
        <button type="button" className="btn" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="button" className="btn btn-danger" onClick={onConfirm} disabled={busy}>{busy ? 'Deleting…' : 'Delete permanently'}</button>
      </>}>
      <p>{what} and {versions === 1 ? 'its only version' : `all ${versions} versions`} will be deleted from this browser. This cannot be undone.</p>
      {activities.length > 1 && <ul className="history-delete-list">{activities.slice(0, 8).map((a) => <li key={a.id}>{a.title}</li>)}{activities.length > 8 && <li>and {activities.length - 8} more</li>}</ul>}
      <p className="hint">To keep {activities.length === 1 ? 'it' : 'them'} but hide {activities.length === 1 ? 'it' : 'them'}, use Archive instead.</p>
    </Modal>
  )
}

/** Success and error messages. Read out by screen readers. */
export function Toasts({ toasts, onDismiss }) {
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.tone === 'error' ? 'toast-error' : 'toast-success'}`}>
          <span aria-hidden="true">{t.tone === 'error' ? '✕' : '✓'}</span>
          <span>{t.text}</span>
          {t.action && <button type="button" className="link-btn" onClick={() => { t.action.onSelect(); onDismiss(t.id) }}>{t.action.label}</button>}
          <button type="button" className="icon-btn" aria-label="Dismiss message" onClick={() => onDismiss(t.id)}><Icon name="close" size={14} /></button>
        </div>
      ))}
    </div>
  )
}

export function Pagination({ page, pageCount, total, pageSize, pageSizes, onPage, onPageSize, label = 'activities' }) {
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1
  const to = Math.min(total, page * pageSize)
  return (
    <nav className="history-pagination" aria-label="Pages">
      <span className="hint" aria-live="polite">Showing {from}–{to} of {total} {label}</span>
      <label className="history-page-size">Per page
        <select className="input input-sm" value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
          {pageSizes.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      <div className="history-pages">
        <button type="button" className="btn btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        <span>Page {page} of {pageCount}</span>
        <button type="button" className="btn btn-sm" disabled={page >= pageCount} onClick={() => onPage(page + 1)}>Next</button>
      </div>
    </nav>
  )
}
