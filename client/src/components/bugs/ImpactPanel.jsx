const GROUPS = [
  ['affectedFeatures', 'Potentially affected features'],
  ['relatedWorkflows', 'Related user workflows'],
  ['regressionAreas', 'Possible regression areas'],
  ['regressionTests', 'Recommended regression tests'],
  ['dependencies', 'Dependencies'],
]

// Impact and regression analysis: optional and collapsed. Recommendations only.
export default function ImpactPanel({ impact }) {
  const empty = GROUPS.every(([k]) => impact[k].length === 0)
  return (
    <details className="card bug-impact">
      <summary>
        <span className="card-title">Impact and regression analysis (optional)</span>{' '}
        <span className="badge badge-violet"><span aria-hidden="true">✦</span> AI recommendations that need QA review</span>
      </summary>
      {empty ? <p className="hint">The AI could not tell the impact from the information given.</p> : (
        <div className="impact-grid">
          {GROUPS.map(([k, label]) => (
            <div key={k}>
              <h3>{label}</h3>
              {impact[k].length === 0 ? <p className="hint">None suggested.</p> : <ul>{impact[k].map((t) => <li key={t}>{t}</li>)}</ul>}
            </div>
          ))}
        </div>
      )}
    </details>
  )
}
