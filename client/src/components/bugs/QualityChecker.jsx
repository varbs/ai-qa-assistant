import { qualityCheck } from '../../utils/bugReport.js'

// Report Quality: worked out in code from the report and recalculated on every edit.
export default function QualityChecker({ report }) {
  const { score, checks } = qualityCheck(report)
  const tone = score >= 85 ? 'tone-good' : score >= 60 ? 'tone-orange' : 'tone-bad'
  const r = 54
  const c = 2 * Math.PI * r
  return (
    <section className="card bug-quality" aria-labelledby="bug-quality-title">
      <div className="section-head">
        <h2 className="card-title" id="bug-quality-title">Report Quality</h2>
        <span className="hint">An estimate, not a guarantee</span>
      </div>
      <figure className={`quality-ring ${tone}`}>
        <svg viewBox="0 0 150 150" role="img" aria-label={`Quality score ${score} out of 100, an estimate`}>
          <circle className="ring-track" cx="75" cy="75" r={r} />
          <circle className="ring-value" cx="75" cy="75" r={r} strokeDasharray={`${(score / 100) * c} ${c}`} transform="rotate(-90 75 75)" />
          <text className="ring-number" x="75" y="78" textAnchor="middle">{score}/100</text>
          <text className="ring-caption" x="75" y="98" textAnchor="middle">estimate</text>
        </svg>
      </figure>
      <ul className="quality-list">
        {checks.map((item) => (
          <li key={item.key} className={item.done ? 'quality-item' : 'quality-item quality-todo'}>
            <span className={item.done ? 'quality-icon tone-good' : 'quality-icon tone-orange'} aria-hidden="true">{item.done ? '✓' : '!'}</span>
            <div>
              <strong>{item.label}</strong>
              {!item.done && <p className="hint">{item.suggestion}</p>}
            </div>
            <span className={item.done ? 'badge badge-good' : 'badge badge-warn'}>{item.done ? 'Done' : 'Needs attention'}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
