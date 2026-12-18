import { useEffect, useState } from 'react'
import { useAllProjects } from '../projects/useAllProjects.js'
import Icon from '../Icon.jsx'
import { LIMITS, MODULES, getActivity, normalizeTags } from '../../utils/historyStore.js'
import { NOT_RECORDED, formatDate, formatSize, shown } from '../../utils/historyView.js'
import { FavoriteButton, ModuleBadge, StatusBadge } from './parts.jsx'

// Everything saved is shown as plain text (React escapes it). Nothing is rendered as HTML.

const list = (v) => (Array.isArray(v) ? v : [])

function Field({ label, children }) {
  const value = shown(children)
  return (
    <div className="history-field">
      <dt>{label}</dt>
      <dd className={value === NOT_RECORDED ? 'hint' : ''}>{value}</dd>
    </div>
  )
}

function Section({ title, badge, children }) {
  return (
    <section className="card section history-section">
      <div className="item-head"><h3>{title}</h3>{badge}</div>
      {children}
    </section>
  )
}

const aiBadge = <span className="badge badge-violet">AI-generated</span>
const inputBadge = <span className="badge badge-teal">Your input</span>

function Items({ items, render, empty = NOT_RECORDED, max = 50 }) {
  const all = list(items)
  if (all.length === 0) return <p className="hint">{empty}</p>
  return (
    <ul className="history-items">
      {all.slice(0, max).map((item, i) => <li key={item?.id ?? i}>{render(item)}</li>)}
      {all.length > max && <li className="hint">and {all.length - max} more (see Export for all)</li>}
    </ul>
  )
}

function Sources({ sources }) {
  return (
    <Items items={sources} render={(s) => (
      <><strong>{s.name || s.url || 'Source'}</strong> <span className="hint">{[s.typeLabel, s.kind === 'url' ? s.url : '', formatSize(s.sizeBytes), s.characters ? `${s.characters.toLocaleString()} characters` : ''].filter(Boolean).join(' · ')}</span></>
    )} />
  )
}

function RequirementSections({ input, result, module }) {
  const analysis = result?.analysis ?? result?.consolidated?.analysis
  const assessment = result?.assessment
  const reqs = list(analysis?.functional_requirements)
  return (
    <>
      <Section title="Source" badge={inputBadge}>
        <dl className="history-fields">
          <Field label="Source type">{input?.sourceLabel}</Field>
          <Field label="Analysis options">{input?.options ? Object.entries(input.options).filter(([, on]) => on).map(([k]) => k).join(', ') : null}</Field>
        </dl>
        <Sources sources={input?.sources} />
      </Section>
      {module === 'requirement' && (
        <>
          <Section title="Analysis" badge={aiBadge}>
            {analysis ? (
              <dl className="history-fields">
                <Field label="Summary">{analysis.document_summary?.purpose}</Field>
                <Field label="Functional requirements">{reqs.length}</Field>
                <Field label="Acceptance criteria">{list(analysis.acceptance_criteria).length}</Field>
                <Field label="Ambiguities">{list(analysis.ambiguities).length}</Field>
                <Field label="Missing information">{list(analysis.missing_information).length}</Field>
                <Field label="Risks">{list(analysis.risks).length}</Field>
                <Field label="Conflicts and duplicates">{result?.findings ? `${list(result.findings.conflicts).length} conflicts, ${list(result.findings.duplicates).length} duplicates` : null}</Field>
              </dl>
            ) : <p className="hint">{NOT_RECORDED}</p>}
          </Section>
          <Section title="Requirements" badge={aiBadge}>
            <Items items={reqs} render={(r) => <><span className="item-id">{r.id}</span> {r.title} {r.source_ref && <span className="hint">· {r.source_ref}</span>}</>} />
          </Section>
        </>
      )}
      <Section title={module === 'automation' ? 'Automation assessment' : 'Test ideas and automation assessment'} badge={aiBadge}>
        {assessment?.scenarios ? (
          <>
            {assessment.strategySummary && <p>{assessment.strategySummary}</p>}
            <p className="hint">{['Automation', 'Hybrid', 'Manual'].map((k) => `${k}: ${assessment.scenarios.filter((s) => s.approach === k).length}`).join(' · ')}</p>
            <Items items={assessment.scenarios} render={(s) => <><span className="item-id">{s.id}</span> {s.title ?? s.scenario} <span className="hint">· {s.approach}{s.priority ? ` · ${s.priority}` : ''}</span></>} />
          </>
        ) : <p className="hint">{NOT_RECORDED}</p>}
      </Section>
    </>
  )
}

function TestCaseSections({ input, result, module }) {
  const cases = list(result?.testCases ?? input?.cases)
  const review = result?.review
  return (
    <>
      <Section title="Input requirements" badge={inputBadge}>
        <dl className="history-fields">
          <Field label="Feature">{input?.featureName}</Field>
          <Field label="Source">{input?.sourceLabel}</Field>
        </dl>
        {input?.requirement ? <pre className="history-text">{input.requirement}</pre> : <p className="hint">{NOT_RECORDED}</p>}
      </Section>
      {module === 'testcase-review' && (
        <Section title="Review" badge={aiBadge}>
          {review ? (
            <>
              <dl className="history-fields">
                <Field label="Verdict">{review.verdict}</Field>
                <Field label="Cases reviewed">{review.casesReviewed}</Field>
              </dl>
              {review.overallAssessment && <p>{review.overallAssessment}</p>}
              <h4>Coverage gaps</h4>
              <Items items={review.coverageGaps} empty="None found." render={(g) => <><span className="item-id">{g.id}</span> {g.missingScenario} <span className="hint">· {g.severity}</span></>} />
              <h4>Duplicates</h4>
              <Items items={review.duplicates} empty="None found." render={(d) => <><span className="item-id">{d.id}</span> {list(d.caseIds).join(', ')}: {d.explanation}</>} />
            </>
          ) : <p className="hint">{NOT_RECORDED}</p>}
        </Section>
      )}
      {module === 'testcase-review' && (
        <Section title="Suggested fixes" badge={<span className="badge badge-warn">Suggestions only</span>}>
          <p className="hint">Suggestions are never applied to your test cases automatically.</p>
          <Items items={result?.suggestions} empty="No suggested fixes were saved." render={(s) => <><span className="item-id">{s.caseId ?? s.id}</span> {s.changeSummary ?? s.text ?? ''}{s.accepted !== undefined && <span className="hint"> · {s.accepted ? 'Accepted by you' : 'Not accepted'}</span>}</>} />
        </Section>
      )}
      <Section title={module === 'testcase-review' ? 'Reviewed test cases' : 'Generated test cases'} badge={module === 'testcase-review' ? inputBadge : aiBadge}>
        {cases.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th scope="col">ID</th><th scope="col">Scenario</th><th scope="col">Type</th><th scope="col">Priority</th><th scope="col">Expected result</th></tr></thead>
              <tbody>{cases.slice(0, 200).map((c, i) => <tr key={c.id ?? i}><td className="mono">{shown(c.id)}</td><td>{shown(c.scenario ?? c.title)}</td><td>{shown(c.type)}</td><td>{shown(c.priority)}</td><td>{shown(c.expectedResult)}</td></tr>)}</tbody>
            </table>
          </div>
        ) : input?.casesText ? <pre className="history-text">{input.casesText}</pre> : <p className="hint">{NOT_RECORDED}</p>}
      </Section>
    </>
  )
}

const BUG_FIELDS = [['title', 'Title'], ['description', 'Description'], ['category', 'Category'], ['severity', 'Severity'], ['priority', 'Priority'], ['reproducibility', 'Reproducibility'], ['expected', 'Expected result'], ['actual', 'Actual result']]

function BugSections({ input, result }) {
  const report = result?.report
  const env = input?.environment ?? {}
  return (
    <>
      <Section title="Your original notes" badge={inputBadge}>
        <dl className="history-fields">
          <Field label="Description">{input?.description}</Field>
          <Field label="Platform">{input?.platform}</Field>
          <Field label="Environment">{Object.entries(env).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(' · ')}</Field>
          <Field label="Preconditions">{input?.preconditions}</Field>
          <Field label="Steps">{input?.steps}</Field>
        </dl>
      </Section>
      <Section title="Attachments" badge={<span className="badge badge-neutral">Names and sizes only</span>}>
        <p className="hint">Files are not stored in History. Only their names and sizes were saved.</p>
        <Items items={input?.attachments} empty="No attachments." render={(a) => <>{a.name} <span className="hint">{[a.kind, formatSize(a.sizeBytes)].filter(Boolean).join(' · ')}</span></>} />
      </Section>
      <Section title="Generated bug report" badge={aiBadge}>
        {report ? (
          <dl className="history-fields">
            {result.reportId && <Field label="Bug ID">{result.reportId}</Field>}
            {BUG_FIELDS.map(([k, label]) => <Field key={k} label={label}>{report[k]}</Field>)}
            <Field label="Steps to reproduce">{list(report.steps).length ? list(report.steps).map((s, i) => `${i + 1}. ${s}`).join('\n') : report.steps}</Field>
            <Field label="Quality estimate">{result.quality?.score !== undefined ? `${result.quality.score}/100` : null}</Field>
          </dl>
        ) : <p className="hint">{NOT_RECORDED}</p>}
      </Section>
    </>
  )
}

function UrlSections({ input, result, activity, onRerun }) {
  const urls = list(result?.urls ?? input?.urls)
  const pages = list(result?.pages)
  const s = input?.settings
  return (
    <>
      {activity.status === 'failed' && (
        <section className="card status status-error history-failed" role="alert">
          <strong>Inspection failed</strong>
          <p>{activity.errorSummary || NOT_RECORDED}</p>
          {list(result?.log).filter((l) => l.status === 'failed').length > 0 && (
            <details className="source"><summary>Error details</summary>
              <ul>{list(result.log).filter((l) => l.status === 'failed').map((l) => <li key={l.id}>{l.text}</li>)}</ul>
            </details>
          )}
          <p className="hint">No data was changed. The inspection is read-only.</p>
          {onRerun && <button type="button" className="btn" onClick={onRerun}><Icon name="refresh" size={14} /> Rerun inspection</button>}
        </section>
      )}
      <Section title="URLs and scope" badge={inputBadge}>
        <dl className="history-fields">
          <Field label="Mode">{s?.mode}</Field>
          <Field label="Browser">{s ? `${s.browser} · ${s.viewport?.preset ?? ''}` : null}</Field>
          <Field label="Limits">{s ? `${s.maxPages} pages, depth ${s.depth}, ${s.timeoutSec} s per page` : null}</Field>
          <Field label="Sign-in">{s ? (s.auth === 'account' ? 'Test account (password not saved)' : 'Public pages only') : null}</Field>
          <Field label="Documents">{list(input?.documents).join(', ')}</Field>
        </dl>
        <Items items={urls} render={(u) => <><span className="mono">{u.url}</span> <span className="hint">· {u.category ?? ''}</span> {u.status && <span className="badge badge-neutral">{u.status}</span>}{(u.error || u.note) && <div className="hint">{u.error || u.note}</div>}</>} />
      </Section>
      <Section title="Findings" badge={aiBadge}>
        {result?.cross ? (
          <>
            <p>{result.cross.summary}</p>
            <Items items={result.cross.results} render={(r) => <><span className="item-id">{r.requirementId}</span> {r.status} <span className="hint">· confidence {r.confidence} (estimate)</span>{r.recommendedAction && <div className="hint">{r.recommendedAction}</div>}</>} />
          </>
        ) : <p className="hint">{NOT_RECORDED}</p>}
      </Section>
      <Section title="Evidence" badge={<span className="badge badge-teal">Observed in the browser</span>}>
        <p className="hint">Screenshots are not stored in History. Page details that were captured are listed below.</p>
        <Items items={pages} render={(p) => (
          <><strong>{p.title || p.url}</strong> <span className="hint mono">{p.url}</span>
            <div className="hint">{[list(p.fields).length && `fields: ${list(p.fields).map((f) => f.label || f.type).join(', ')}`, list(p.buttons).length && `buttons: ${list(p.buttons).join(', ')}`, list(p.consoleErrors).length && `${p.consoleErrors.length} console error(s)`, list(p.failedRequests).length && `${p.failedRequests.length} failed request(s)`].filter(Boolean).join(' · ') || 'No elements recorded.'}</div></>
        )} />
      </Section>
    </>
  )
}

function DetailsEditor({ activity, onSave, busy }) {
  const { list: projects } = useAllProjects()
  const [title, setTitle] = useState(activity.title)
  const [projectId, setProjectId] = useState(activity.projectId ?? '')
  const [tagText, setTagText] = useState('')
  const [tags, setTags] = useState(activity.tags)
  const [error, setError] = useState('')
  function addTag(e) {
    e.preventDefault()
    try { setTags(normalizeTags([...tags, tagText])); setTagText(''); setError('') } catch (err) { setError(err.message) }
  }
  const changed = title !== activity.title || projectId !== (activity.projectId ?? '') || tags.join('|') !== activity.tags.join('|')
  return (
    <div className="history-editor">
      <label className="field">Title<input className="input" value={title} maxLength={LIMITS.titleLength} onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="field">Project
        <select className="input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">No project</option>
          {projects.filter((p) => !p.archived || p.id === activity.projectId).map((p) => <option key={p.id} value={p.id}>{p.name}{p.archived ? ' (archived)' : ''}</option>)}
        </select>
        <span className="hint">Moving it changes only which project it belongs to. Its versions stay as they are.</span>
      </label>
      <div className="field">
        <span>Tags</span>
        <div className="history-tags">
          {tags.map((t) => (
            <span key={t} className="badge badge-neutral">{t}
              <button type="button" className="icon-btn history-tag-x" aria-label={`Remove tag ${t}`} onClick={() => setTags(tags.filter((x) => x !== t))}><Icon name="close" size={12} /></button>
            </span>
          ))}
        </div>
        <form className="history-inline" onSubmit={addTag}>
          <label className="visually-hidden" htmlFor="new-tag">New tag</label>
          <input id="new-tag" className="input input-sm" value={tagText} maxLength={LIMITS.tagLength} placeholder="Add a tag" onChange={(e) => setTagText(e.target.value)} />
          <button type="submit" className="btn btn-sm" disabled={!tagText.trim()}>Add tag</button>
        </form>
        {error && <p className="field-error" role="alert">{error}</p>}
      </div>
      <button type="button" className="btn btn-primary" disabled={!changed || busy || !title.trim()} onClick={() => onSave({ title, tags, ...(projectId !== (activity.projectId ?? '') && { projectId: projectId || null }) })}>{busy ? 'Saving…' : 'Save details'}</button>
    </div>
  )
}

/**
 * One activity. version: show this version read-only instead of the current one.
 * actions: { back, versions, continueEditing, rerun, duplicate, exportItems, archive, restore, remove, toggleFavorite, update }
 */
export default function ActivityDetail({ id, version: chosenVersion, actions, reloadKey, busy }) {
  const [state, setState] = useState({ key: '', data: null, error: '' })
  const [retry, setRetry] = useState(0)
  const [editing, setEditing] = useState(false)
  const key = `${id}|${reloadKey}|${retry}`
  useEffect(() => {
    let live = true
    getActivity(id).then((data) => { if (live) setState({ key, data, error: '' }) }, (err) => { if (live) setState({ key, data: null, error: err.message }) })
    return () => { live = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  if (state.error) {
    return (
      <div className="card status status-error" role="alert">
        <strong>This activity could not be loaded</strong><p>{state.error}</p>
        <div className="history-start"><button type="button" className="btn" onClick={() => setRetry((n) => n + 1)}>Retry</button><button type="button" className="btn" onClick={actions.back}>Back to History</button></div>
      </div>
    )
  }
  if (!state.data) return <div aria-busy="true" aria-label="Loading activity"><span className="skeleton skeleton-card" /><span className="skeleton skeleton-row" /><span className="skeleton skeleton-row" /></div>

  const { activity } = state.data
  const version = chosenVersion ?? state.data.version
  const readOnlyOld = chosenVersion && chosenVersion.id !== activity.currentVersionId
  const input = version?.inputSnapshot
  const result = version?.resultSnapshot
  const archived = activity.status === 'archived'
  const canRerun = !archived && ['requirement', 'automation', 'url-inspection', 'testcase-gen', 'testcase-review', 'bug'].includes(activity.module)

  return (
    <div className="history-detail">
      <div className="results-nav">
        <button type="button" className="btn" onClick={actions.back}><Icon name="arrow" size={14} /> Back to History</button>
      </div>
      {readOnlyOld && <p className="status status-info">You are viewing version {version.versionNumber} (read-only). The current version is v{activity.versionCount}.</p>}

      <section className="card section">
        <div className="history-detail-head">
          <div>
            <h2 className="history-detail-title">{activity.title}</h2>
            <div className="history-card-meta"><ModuleBadge module={activity.module} /> <StatusBadge status={activity.status} /></div>
          </div>
          <div className="history-detail-actions">
            <FavoriteButton activity={activity} onToggle={actions.toggleFavorite} disabled={busy} />
            {!archived && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => actions.continueEditing(activity.id, version)}>Continue Editing</button>}
            {canRerun && <button type="button" className="btn" disabled={busy} onClick={() => actions.rerun(activity.id, version)}><Icon name="refresh" size={14} /> Rerun</button>}
            <button type="button" className="btn" disabled={busy} onClick={() => actions.duplicate(activity.id)}><Icon name="copy" size={14} /> Duplicate</button>
            <button type="button" className="btn" disabled={busy} onClick={() => actions.exportItems([activity.id], 'json')}><Icon name="download" size={14} /> Export</button>
            {archived
              ? <button type="button" className="btn" disabled={busy} onClick={() => actions.restore([activity.id])}>Restore</button>
              : <button type="button" className="btn" disabled={busy} onClick={() => actions.archive([activity.id])}><Icon name="archive" size={14} /> Archive</button>}
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => actions.remove([activity])}><Icon name="trash" size={14} /> Delete</button>
          </div>
        </div>
        <dl className="history-fields">
          <Field label="Module">{MODULES[activity.module]}</Field>
          <Field label="Project"><ProjectName activity={activity} /></Field>
          <Field label="Tags">{activity.tags.join(', ')}</Field>
          <Field label="Created">{formatDate(activity.createdAt)}</Field>
          <Field label="Last modified">{formatDate(activity.updatedAt)}</Field>
          {archived && <Field label="Archived">{formatDate(activity.archivedAt)}</Field>}
          <div className="history-field"><dt>Version</dt><dd>Version {version?.versionNumber ?? '?'} of {activity.versionCount} · <button type="button" className="link-btn" onClick={() => actions.versions(activity.id)}>View version history</button></dd></div>
          {version?.changeNote && <Field label="Change note">{version.changeNote}</Field>}
        </dl>
        <button type="button" className="link-btn" aria-expanded={editing} onClick={() => setEditing((v) => !v)}><Icon name="edit" size={14} /> {editing ? 'Close details editor' : 'Edit title, project and tags'}</button>
        {editing && <DetailsEditor key={activity.updatedAt} activity={activity} busy={busy} onSave={async (changes) => { if (await actions.update(activity.id, changes)) setEditing(false) }} />}
      </section>

      {!version && <p className="status status-warning">The saved content of this activity was not found. {NOT_RECORDED}.</p>}
      {version && ['requirement', 'automation'].includes(activity.module) && <RequirementSections input={input} result={result} module={activity.module} />}
      {version && ['testcase-gen', 'testcase-review'].includes(activity.module) && <TestCaseSections input={input} result={result} module={activity.module} />}
      {version && activity.module === 'bug' && <BugSections input={input} result={result} />}
      {version && activity.module === 'url-inspection' && <UrlSections input={input} result={result} activity={activity} onRerun={canRerun ? () => actions.rerun(activity.id, version) : null} />}
      {version && activity.module !== 'url-inspection' && activity.status === 'failed' && (
        <section className="card status status-error" role="alert">
          <strong>This activity failed</strong><p>{activity.errorSummary || NOT_RECORDED}</p>
          {canRerun && <button type="button" className="btn" onClick={() => actions.rerun(activity.id, version)}><Icon name="refresh" size={14} /> Rerun</button>}
        </section>
      )}
      {version && (
        <details className="card section source">
          <summary>All saved data (plain text)</summary>
          <pre className="history-text">{JSON.stringify({ input, result }, null, 2)}</pre>
        </details>
      )}
    </div>
  )
}

function ProjectName({ activity }) {
  const { byId } = useAllProjects()
  const p = activity.projectId ? byId[activity.projectId] : null
  if (p) return <>{p.name}{p.archived ? ' (archived)' : ''}</>
  return <>No project{activity.project ? ` (saved with the name "${activity.project}")` : ''}</>
}
