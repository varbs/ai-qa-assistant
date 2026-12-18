import { useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import { recentActivities } from '../../utils/historyStore.js'
import { formatDate, relativeTime } from '../../utils/historyView.js'
import { ModuleBadge, StatusBadge } from './parts.jsx'
import { useProject } from '../projects/projectContext.js'

/** The Dashboard card: the five latest activities that are not archived, in the current project (or all, with none chosen). */
export default function RecentActivity({ onView, onViewAll }) {
  const { currentId, current } = useProject()
  const [state, setState] = useState({ items: null, error: '' })
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let live = true
    recentActivities(5, currentId ?? 'all').then((items) => { if (live) setState({ items, error: '' }) }, (err) => { if (live) setState({ items: null, error: err.message }) })
    return () => { live = false }
  }, [retry, currentId])

  return (
    <section className="card section recent-activity" aria-labelledby="recent-title">
      <div className="section-head">
        <div>
          <h2 id="recent-title" className="card-title">Recent Activity</h2>
          <p className="hint">{current ? <>Project: <bdi>{current.name}</bdi></> : 'All projects'}</p>
        </div>
        <button type="button" className="btn btn-sm" onClick={onViewAll}><Icon name="history" size={14} /> View All History</button>
      </div>
      {state.error ? (
        <div className="status status-error" role="alert"><p>Recent activity could not be loaded. {state.error}</p><button type="button" className="btn btn-sm" onClick={() => setRetry((n) => n + 1)}>Retry</button></div>
      ) : !state.items ? (
        <div aria-busy="true" aria-label="Loading recent activity">{[1, 2, 3].map((i) => <span key={i} className="skeleton skeleton-row" />)}</div>
      ) : state.items.length === 0 ? (
        <p className="hint">Nothing yet. Analyses, test cases, reviews, bug reports and URL inspections appear here once you save or finish them.</p>
      ) : (
        <ul className="recent-list">
          {state.items.map((a) => (
            <li key={a.id}>
              <div className="recent-main">
                <strong className="recent-title">{a.title}</strong>
                <div className="history-card-meta"><ModuleBadge module={a.module} /> <StatusBadge status={a.status} /> <span className="hint" title={formatDate(a.updatedAt)}>{relativeTime(a.updatedAt)}</span></div>
              </div>
              <button type="button" className="btn btn-sm" aria-label={`View "${a.title}"`} onClick={() => onView(a.id)}>View</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
