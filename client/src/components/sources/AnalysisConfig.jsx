import Icon from '../Icon.jsx'
import { ANALYSIS_OPTIONS } from '../../utils/multiSource.js'

/** Scope, the six checks, and "Analyze All Requirements". Only checks that are on are run. */
export default function AnalysisConfig({ scope, onScope, options, onOptions, usable, sources, analyzing, onAnalyze }) {
  const skipped = sources.filter((s) => s.status === 'failed' || s.status === 'auth').length
  const waiting = sources.filter((s) => s.status === 'pending' || s.status === 'processing').length
  const compareOn = options.duplicates || options.conflicts || options.dependencies

  let reason = ''
  if (sources.length === 0) reason = 'Add a source to start.'
  else if (usable.length === 0 && waiting) reason = 'Wait for extraction to finish.'
  else if (usable.length === 0) reason = scope === 'selected' ? 'Tick Use on at least one extracted source.' : 'No source is ready. Fix or retry the failed ones.'

  return (
    <section className="card section" aria-labelledby="config-title">
      <h2 id="config-title" className="card-title">Analysis configuration</h2>
      <fieldset className="scope-field">
        <legend>Analyze</legend>
        {[['all', 'All sources'], ['selected', 'Selected sources']].map(([value, label]) => (
          <label key={value} className="check-label">
            <input type="radio" name="scope" value={value} checked={scope === value} onChange={() => onScope(value)} /> {label}
          </label>
        ))}
      </fieldset>
      <ul className="toggle-list">
        {ANALYSIS_OPTIONS.map((o) => (
          <li key={o.key}>
            <label className="toggle">
              <input type="checkbox" role="switch" checked={options[o.key]} onChange={(e) => onOptions({ ...options, [o.key]: e.target.checked })} />
              <span className="toggle-track" aria-hidden="true" />
              <span><strong>{o.label}</strong> <span className="toggle-state">{options[o.key] ? 'On' : 'Off'}</span><span className="hint">{o.hint}</span></span>
            </label>
          </li>
        ))}
      </ul>
      {options.crossDocument && !compareOn && <p className="hint">Cross-document analysis needs duplicate, conflict or dependency detection to be on.</p>}

      <div className="analyze-bar">
        <button type="button" className="btn btn-primary btn-lg" onClick={onAnalyze} disabled={usable.length === 0 || analyzing}
          aria-describedby="analyze-line analyze-reason">
          <Icon name="sparkle" /> {analyzing ? 'Analyzing…' : 'Analyze All Requirements'}
        </button>
        <div>
          <p id="analyze-line">Consolidate requirements and identify relationships, gaps, and inconsistencies across all selected sources.</p>
          <p id="analyze-reason" className="hint" role="status">
            {reason || `${usable.length} source${usable.length === 1 ? '' : 's'} will be analyzed, ${usable.length === 1 ? 'one AI call' : 'one AI call each'}${compareOn && usable.length ? ', plus one to compare them' : ''}${options.assessment ? ' and one for the assessment' : ''}.`}
            {skipped > 0 && ` ${skipped} source${skipped === 1 ? '' : 's'} that failed or need${skipped === 1 ? 's' : ''} authorization ${skipped === 1 ? 'is' : 'are'} skipped.`}
          </p>
        </div>
      </div>
    </section>
  )
}
