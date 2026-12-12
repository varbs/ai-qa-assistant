import { Fragment, useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { PreviewBlock, SheetGrid } from '../document/DocumentPreview.jsx'
import { describeStats, formatBytes, groupSheetBlocks } from '../../utils/documentFormat.js'
import { STATUS, extractionPreview } from '../../utils/multiSource.js'

const KIND_ICON = { file: 'file', url: 'link', text: 'text' }

export function StatusBadge({ status }) {
  const s = STATUS[status]
  return <span className={`badge ${s.tone}`}><span aria-hidden="true">{s.symbol}</span> {s.label}</span>
}

function extractionInfo(source) {
  if (source.status === 'pending') return 'Waiting to be extracted'
  if (source.status === 'processing') return source.step || 'Working…'
  if (source.status === 'extracted') return describeStats(source.document.stats)
  return source.error
}

/** The added sources, with real extraction status, preview, retry and remove. */
export default function SourceTable({ sources, onRetry, onRemove, onToggleUse, onToggleAll, removed, onUndo, onDismissRemoved, scope, requirementCounts = {} }) {
  const [previewId, setPreviewId] = useState(null)
  const allRef = useRef(null)
  const used = sources.filter((s) => s.use).length
  useEffect(() => { if (allRef.current) allRef.current.indeterminate = used > 0 && used < sources.length }, [used, sources.length])
  const extracted = sources.filter((s) => s.status === 'extracted')

  return (
    <section className="card section" aria-labelledby="added-title">
      <div className="section-head">
        <h2 id="added-title" className="card-title">Added sources</h2>
        <span className="hint" role="status">{sources.length} source{sources.length === 1 ? '' : 's'} added</span>
      </div>

      {removed && (
        <p className="status status-info" role="status">
          Removed {removed.name}.{' '}
          <button type="button" className="link-btn" onClick={onUndo}>Undo</button>{' '}
          <button type="button" className="link-btn" onClick={onDismissRemoved}>Dismiss</button>
        </p>
      )}

      {sources.length === 0 ? (
        <div className="empty-state"><strong>No sources yet</strong><p className="hint">Add a file, URL or text above.</p></div>
      ) : (
        <div className="table-wrap">
          <table className="table source-table">
            <thead>
              <tr>
                <th scope="col">
                  <input ref={allRef} type="checkbox" aria-label="Use all sources" checked={used === sources.length} onChange={(e) => onToggleAll(e.target.checked)} />
                </th>
                <th scope="col">Source</th><th scope="col">Type</th><th scope="col">Status</th><th scope="col">Extraction</th><th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {sources.map((s) => (
                <Fragment key={s.id}>
                  <tr className={s.use ? undefined : 'row-muted'}>
                    <td><input type="checkbox" aria-label={`Use ${s.name}`} checked={s.use} onChange={(e) => onToggleUse(s.id, e.target.checked)} /></td>
                    <td>
                      <span className="source-name"><Icon name={KIND_ICON[s.kind]} size={16} /> <span className="file-name" title={s.name}>{s.name}</span></span>
                      <span className="hint source-id">{s.id}</span>
                    </td>
                    <td>
                      <span className="badge badge-neutral">{s.typeLabel}</span>
                      {s.sizeBytes ? <span className="hint"> · {formatBytes(s.sizeBytes)}</span> : null}
                    </td>
                    <td aria-live="polite"><StatusBadge status={s.status} /></td>
                    <td className={s.status === 'failed' || s.status === 'auth' ? 'extract-info extract-problem' : 'extract-info'}>
                      {s.status === 'processing' && <span className="spinner" aria-hidden="true" />}{extractionInfo(s)}
                      {s.status === 'extracted' && requirementCounts[s.id] !== undefined && <span className="hint"> · {requirementCounts[s.id]} requirements</span>}
                    </td>
                    <td className="row-actions">
                      {s.status === 'extracted' && (
                        <button type="button" className="btn btn-sm" aria-expanded={previewId === s.id} aria-controls={`preview-${s.id}`}
                          onClick={() => setPreviewId(previewId === s.id ? null : s.id)}>Preview</button>
                      )}
                      {(s.status === 'failed' || s.status === 'auth') && s.retryable && <button type="button" className="btn btn-sm" onClick={() => onRetry(s.id)}>Retry</button>}
                      <button type="button" className="btn btn-sm" onClick={() => onRemove(s.id)} aria-label={`Remove ${s.name}`}>Remove</button>
                    </td>
                  </tr>
                  {previewId === s.id && s.document && (
                    <tr className="preview-row"><td colSpan={6} id={`preview-${s.id}`}>
                      <div className="doc-preview" tabIndex={0} aria-label={`Extracted text of ${s.name}`}>
                        {s.document.stats.sheets
                          ? groupSheetBlocks(s.document.blocks).map((sheet) => <SheetGrid key={sheet.name} sheet={sheet} />)
                          : s.document.blocks.map((block) => <PreviewBlock key={block.id} block={block} />)}
                      </div>
                    </td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="status-key hint" aria-label="Status key">
        Status key: {Object.keys(STATUS).map((k) => <StatusBadge key={k} status={k} />)}
      </p>
      {scope === 'selected' && <p className="hint">Only sources with a tick in Use are analyzed.</p>}

      {extracted.length > 0 && (
        <details className="extraction-preview" open>
          <summary><strong>Extraction preview</strong> <span className="hint">Review what was read from each source before you analyze.</span></summary>
          <div className="preview-cards">
            {extracted.map((s) => {
              const p = extractionPreview(s)
              return (
                <article key={s.id} className="card preview-card" aria-label={`Extraction preview of ${s.name}`}>
                  <h3>{p.title}</h3>
                  <dl className="preview-facts">
                    <dt>Source</dt><dd>{s.id} · {s.name}</dd>
                    <dt>Title</dt><dd>From the {p.titleFrom}</dd>
                    <dt>Opening text</dt><dd>{p.opening || <span className="hint">No body text</span>}</dd>
                    <dt>Requirements</dt><dd>{requirementCounts[s.id] !== undefined ? `${requirementCounts[s.id]} found by the analysis` : <span className="hint">Counted after analysis</span>}</dd>
                    <dt>Size</dt><dd>{p.size}</dd>
                    <dt>References</dt><dd>{p.references.join(', ') || <span className="hint">None</span>}{p.moreReferences ? ` and ${p.moreReferences} more` : ''}</dd>
                  </dl>
                </article>
              )
            })}
          </div>
        </details>
      )}
    </section>
  )
}
