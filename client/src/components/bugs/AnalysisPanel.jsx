import Icon from '../Icon.jsx'
import Origin from './Origin.jsx'
import { CATEGORIES, SEVERITIES, PRIORITIES } from '../../utils/bugReport.js'

const PICKS = [
  { key: 'category', label: 'Suggested category', values: CATEGORIES },
  { key: 'severity', label: 'Recommended severity', values: SEVERITIES },
  { key: 'priority', label: 'Recommended priority', values: PRIORITIES },
]

/**
 * AI Analysis: summary, the three suggestions (the user can change or accept them),
 * impact, reproducibility, missing information and the AI's reasoning.
 * run: { status: 'idle'|'analyzing'|'failed'|'done', error, result }
 */
export default function AnalysisPanel({ run, report, origins, onPick, onAccept, accepted, onRetry }) {
  if (run.status === 'idle') {
    return (
      <section className="card empty-state bug-panel" aria-labelledby="bug-analysis-title">
        <h2 className="card-title" id="bug-analysis-title">AI Analysis</h2>
        <p className="hint">Describe the bug and click Analyze Bug with AI. The analysis appears here.</p>
      </section>
    )
  }
  if (run.status === 'analyzing') {
    return (
      <section className="card bug-panel" aria-labelledby="bug-analysis-title" aria-busy="true">
        <h2 className="card-title" id="bug-analysis-title">AI Analysis</h2>
        <p className="status status-info" role="status"><span className="spinner" aria-hidden="true" /> Analyzing bug… Reading your notes{run.fileCount ? ' and attachments' : ''}. This usually takes 20 to 60 seconds.</p>
        {[1, 2, 3, 4].map((n) => <span key={n} className="skeleton skeleton-row" />)}
      </section>
    )
  }
  if (run.status === 'failed') {
    return (
      <section className="card bug-panel" aria-labelledby="bug-analysis-title">
        <h2 className="card-title" id="bug-analysis-title">AI Analysis</h2>
        <div className="status status-error" role="alert">
          <p><strong><span aria-hidden="true">✕ </span>Analysis failed.</strong> {run.error}</p>
          <button type="button" className="btn" onClick={onRetry}><Icon name="refresh" /> Try again</button>
        </div>
      </section>
    )
  }

  const { analysis, warnings, ignoredInstructions } = run.result
  return (
    <section className="card bug-panel" aria-labelledby="bug-analysis-title">
      <div className="section-head">
        <h2 className="card-title" id="bug-analysis-title">AI Analysis</h2>
        <Origin from="ai" />
      </div>

      {ignoredInstructions.length > 0 && (
        <div className="status status-warning">
          <strong><span aria-hidden="true">! </span>Instructions inside your input or attachments were ignored.</strong>
          <ul>{ignoredInstructions.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
      )}
      {warnings.length > 0 && (
        <details className="warnings-fold status status-warning">
          <summary><span aria-hidden="true">! </span>{warnings.length} check{warnings.length === 1 ? '' : 's'} on the AI answer</summary>
          <ul>{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </details>
      )}

      <div className="bug-fact"><h3>Issue summary</h3><p>{analysis.summary}</p></div>

      {PICKS.map((p) => (
        <div className="bug-pick" key={p.key}>
          <div className="bug-pick-head">
            <h3 id={`pick-${p.key}`}>{p.label}</h3>
            <Origin from={origins[p.key] === 'ai' ? 'ai' : 'input'} />
            {accepted && origins[p.key] === 'ai' && <span className="badge badge-good"><span aria-hidden="true">✓</span> Accepted</span>}
          </div>
          <div className="chip-row" role="radiogroup" aria-labelledby={`pick-${p.key}`}>
            {p.values.map((v) => (
              <label key={v} className={report[p.key] === v ? 'chip chip-on' : 'chip'}>
                <input type="radio" className="visually-hidden" name={`pick-${p.key}`} checked={report[p.key] === v} onChange={() => onPick(p.key, v)} />
                {report[p.key] === v && <span aria-hidden="true">✓</span>}{v}
                {analysis[p.key].value === v && report[p.key] !== v && <span className="meta"> (AI)</span>}
              </label>
            ))}
          </div>
          <p className="hint">{analysis[p.key].rationale}</p>
        </div>
      ))}

      <div className="bug-fact"><h3>Business and user impact</h3><p>{analysis.impact}</p></div>
      <div className="bug-fact"><h3>Reproducibility</h3><p><strong>{analysis.reproducibility.value}.</strong> {analysis.reproducibility.explanation}</p></div>

      <div className="bug-fact">
        <h3>Missing information {analysis.missingInformation.length > 0 && <span className="badge badge-warn"><span aria-hidden="true">!</span> {analysis.missingInformation.length}</span>}</h3>
        {analysis.missingInformation.length === 0 ? <p className="hint"><span aria-hidden="true">✓ </span>Nothing important is missing.</p> : (
          <ul className="missing-list">
            {analysis.missingInformation.map((m) => <li key={m.field + m.question}><strong>{m.field}:</strong> {m.question}</li>)}
          </ul>
        )}
      </div>

      <div className="bug-fact"><h3>AI reasoning</h3><p>{analysis.reasoning}</p></div>

      <div className="form-actions">
        <button type="button" className="btn btn-primary" onClick={onAccept} disabled={accepted}>
          <Icon name="check" /> {accepted ? 'Recommendations accepted' : 'Accept recommendations'}
        </button>
        <span className="hint">Or pick another value above. Your choice is marked "From your input".</span>
      </div>
    </section>
  )
}
