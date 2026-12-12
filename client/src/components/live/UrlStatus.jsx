import { CROSS_STATUS, URL_STATUS } from '../../utils/liveUrls.js'

/** A status badge with a symbol, so the status is never shown by color alone. */
export function UrlStatus({ status }) {
  const [tone, symbol] = URL_STATUS[status] ?? URL_STATUS.Detected
  return <span className={`badge ${tone}`}><span aria-hidden="true">{symbol}</span> {status}</span>
}

export function CrossStatus({ status }) {
  const [tone, symbol] = CROSS_STATUS[status] ?? CROSS_STATUS['Not Observed']
  return <span className={`badge ${tone}`}><span aria-hidden="true">{symbol}</span> {status}</span>
}

const STEP_LABELS = ['Upload documents', 'Detect URLs', 'Inspect websites', 'Cross-reference']

/** The four steps on top. done: how many are finished; current: the one in progress. */
export function LiveSteps({ current, done }) {
  return (
    <ol className="steps live-steps" aria-label="Steps">
      {STEP_LABELS.map((label, i) => {
        const n = i + 1
        const state = n <= done ? 'step-done' : n === current ? 'step-current' : ''
        return (
          <li key={label} className={`step ${state}`} aria-current={n === current ? 'step' : undefined}>
            <span className="step-dot" aria-hidden="true">{n <= done ? '✓' : n}</span>
            {label}
            {n <= done && <span className="visually-hidden"> (done)</span>}
          </li>
        )
      })}
    </ol>
  )
}
