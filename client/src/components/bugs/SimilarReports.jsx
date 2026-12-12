import { DUPLICATE_THRESHOLD, SEVERITY_TONE, SEVERITY_ICON } from '../../utils/bugReport.js'

// Similar Bug Reports: compared with saved reports by shared wording. Never blocks saving.
export default function SimilarReports({ matches, savedCount, onView, storeError }) {
  const top = matches[0]
  return (
    <section className="card bug-similar" aria-labelledby="bug-similar-title">
      <div className="section-head">
        <h2 className="card-title" id="bug-similar-title">Similar Bug Reports</h2>
        <span className="hint">Match scores are estimates</span>
      </div>
      {storeError ? <p className="status status-error" role="alert">{storeError}</p>
        : savedCount === 0 ? <p className="hint">No saved reports to compare with yet.</p>
          : matches.length === 0 ? <p className="hint"><span aria-hidden="true">✓ </span>No similar reports among the {savedCount} saved.</p> : (
            <>
              {top.score >= DUPLICATE_THRESHOLD && (
                <p className="status status-warning" role="status">
                  <strong><span aria-hidden="true">! </span>Possible duplicate.</strong> Read {top.report.id} before you file this report. You can still save it.
                </p>
              )}
              <ul className="similar-list">
                {matches.map(({ report: r, score }) => (
                  <li key={r.id} className="similar-item">
                    <div className="similar-head">
                      <span className="tc-id">{r.id}</span>
                      <span className={score >= DUPLICATE_THRESHOLD ? 'badge badge-warn' : 'badge badge-neutral'}>
                        {score >= DUPLICATE_THRESHOLD && <span aria-hidden="true">! </span>}{score}% match<span className="visually-hidden">, an estimate</span>
                      </span>
                    </div>
                    <strong className="similar-title">{r.title}</strong>
                    <dl className="similar-facts">
                      <div><dt>Category</dt><dd>{r.category || '—'}</dd></div>
                      <div><dt>Severity</dt><dd><span className={`badge ${SEVERITY_TONE[r.severity] ?? 'badge-neutral'}`}><span aria-hidden="true">{SEVERITY_ICON[r.severity]}</span> {r.severity || '—'}</span></dd></div>
                      <div><dt>Status</dt><dd>{r.status}</dd></div>
                    </dl>
                    <button type="button" className="btn btn-sm" onClick={() => onView(r)}>View Existing Report<span className="visually-hidden"> {r.id}</span></button>
                  </li>
                ))}
              </ul>
            </>
          )}
    </section>
  )
}
