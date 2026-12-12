import { useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { domainsOf, looksLikeProduction } from '../../utils/liveUrls.js'

const MODE_LABEL = { page: 'Page Inspection', navigation: 'Navigation Inspection', functional: 'Functional Verification' }

/** The last check before a run: the exact domains, a production warning, and the permission box. */
export default function ConfirmInspection({ urls, settings, onCancel, onConfirm, starting, error }) {
  const ref = useRef(null)
  const [agreed, setAgreed] = useState(false)
  const [prodAgreed, setProdAgreed] = useState(false)
  useEffect(() => { ref.current?.showModal() }, [])
  const domains = domainsOf(urls)
  const production = urls.filter((u) => looksLikeProduction(u.url, u.category))
  const ready = agreed && (production.length === 0 || prodAgreed) && !starting

  return (
    <dialog ref={ref} className="dialog" aria-labelledby="confirm-live-title" onCancel={(e) => { e.preventDefault(); onCancel() }}>
      <div className="dialog-head">
        <h2 id="confirm-live-title">Start URL inspection?</h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onCancel}><Icon name="close" /></button>
      </div>
      <p>A real browser on the server will open {urls.length} URL{urls.length === 1 ? '' : 's'} on {domains.length === 1 ? 'this domain' : 'these domains'} only:</p>
      <ul className="live-domains">{domains.map((d) => <li key={d} className="mono">{d}</li>)}</ul>
      <p className="hint">{MODE_LABEL[settings.mode]} · read-only. It does not submit forms or change data unless you approve that one action. Pages on other domains are not opened.</p>

      {production.length > 0 && (
        <div className="status status-error" role="alert">
          <strong><span aria-hidden="true">⚠</span> Production warning</strong>
          <p>{production.map((u) => u.url).join(', ')} {production.length === 1 ? 'looks like a live production site' : 'look like live production sites'}. Inspection can show up in its logs and analytics, and any approved action would affect real data.</p>
          <label className="check-label"><input type="checkbox" checked={prodAgreed} onChange={(e) => setProdAgreed(e.target.checked)} /> I understand this is production and want to continue</label>
        </div>
      )}

      <label className="check-label live-agree">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        I have permission to inspect these websites.
      </label>
      {error && <p className="status status-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={!ready} onClick={() => onConfirm(domains)}>{starting ? 'Starting…' : 'Start URL Inspection'}</button>
      </div>
    </dialog>
  )
}
