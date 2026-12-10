import { useRef, useState } from 'react'
import { postJson } from '../../api/client.js'
import { describeStats, googleLinkKind, googleLinkProblem, urlErrorKind } from '../../utils/documentFormat.js'
import Icon from '../Icon.jsx'
import DocumentPreview from './DocumentPreview.jsx'
import DocumentAnalysisResult from './DocumentAnalysisResult.jsx'

const STEPS = ['Fetch', 'Access', 'Extract', 'Preview', 'Analyze']

// Paste URL: fetch a public Google Doc or Sheet → preview → (you confirm) → analyze → results.
// status: idle | fetching | fetch-error | fetched | analyzing | analysis-error | analyzed
export default function UrlImporter({ onGenerateTestCases }) {
  const [url, setUrl] = useState('')
  const [status, setStatus] = useState('idle')
  const [error, setError] = useState(null) // { message, title, action }
  const [document, setDocument] = useState(null)
  const [result, setResult] = useState(null)
  const [analysisError, setAnalysisError] = useState('')
  const inputRef = useRef(null)
  const requestId = useRef(0)

  const fetching = status === 'fetching'
  const analyzing = status === 'analyzing'

  async function fetchDocument(event) {
    event?.preventDefault()
    const problem = googleLinkProblem(url)
    if (problem) {
      setError({ message: problem, ...urlErrorKind(400, problem) })
      setStatus('fetch-error')
      return
    }
    const id = ++requestId.current
    setStatus('fetching')
    setError(null)
    setDocument(null)
    setResult(null)
    try {
      // Google can redirect and the export can be large; the server gives up after 15 seconds.
      const data = await postJson('/api/requirements/fetch-url', { url: url.trim() }, { timeoutMs: 30000 })
      if (id !== requestId.current) return
      setDocument(data.document)
      setStatus('fetched')
    } catch (err) {
      if (id !== requestId.current) return
      setError({ message: err.message, ...urlErrorKind(err.status, err.message) })
      setStatus('fetch-error')
    }
  }

  async function analyze() {
    setStatus('analyzing')
    setAnalysisError('')
    setResult(null)
    try {
      const data = await postJson(
        '/api/requirements/analyze-document',
        { fileName: document.fileName, blocks: document.blocks },
        { timeoutMs: 5 * 60 * 1000 },
      )
      setResult(data)
      setStatus('analyzed')
    } catch (err) {
      setAnalysisError(err.message)
      setStatus('analysis-error')
    }
  }

  function editUrl() {
    setStatus(document ? 'fetched' : 'idle')
    setError(null)
    inputRef.current?.focus()
    inputRef.current?.select()
  }

  function remove() {
    requestId.current++
    setUrl('')
    setDocument(null)
    setResult(null)
    setError(null)
    setStatus('idle')
    inputRef.current?.focus()
  }

  const showPreview = document && ['fetched', 'analyzing', 'analysis-error', 'analyzed'].includes(status)

  return (
    <div className="doc-analyzer">
      <section className="card section" aria-labelledby="url-title">
        <h2 id="url-title" className="card-title">Google document</h2>
        <UrlSteps status={status} failedAt={error?.title === 'Restricted document' ? 1 : error?.action === 'retry' ? 0 : ['Invalid URL', 'Unsupported Google link', 'Document unavailable'].includes(error?.title) ? 0 : 2} />

        <form className="url-form" onSubmit={fetchDocument}>
          <label htmlFor="doc-url">Document URL</label>
          <div className="url-row">
            <input
              id="doc-url"
              ref={inputRef}
              className="input"
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://docs.google.com/document/d/…"
              aria-describedby="doc-url-hint"
              aria-invalid={status === 'fetch-error' && error?.action === 'edit'}
              disabled={fetching}
            />
            <button type="submit" className="btn btn-primary" disabled={fetching || analyzing || !url.trim()}>
              {fetching ? 'Fetching…' : 'Fetch Document'}
            </button>
          </div>
          <p id="doc-url-hint" className="hint">
            Supports Google Docs and Google Sheets that anyone with the link can view. Private documents are not
            supported yet. Never share your Google password.
          </p>
        </form>

        {fetching && (
          <div className="fetch-progress" role="status">
            <div className="progress" aria-hidden="true"><span className="progress-bar progress-indeterminate" /></div>
            <p className="hint">Fetching the document: checking the link and access, then reading its {googleLinkKind(url) === 'Google Sheets' ? 'tabs and cells' : 'headings, lists and tables'}.</p>
          </div>
        )}

        {status === 'fetch-error' && error && (
          <div className="status status-error url-error" role="alert">
            <div>
              <strong>{error.title}</strong>
              <p>{error.message}</p>
            </div>
            {error.action === 'edit'
              ? <button type="button" className="btn" onClick={editUrl}>Edit URL</button>
              : <button type="button" className="btn" onClick={fetchDocument}>Try again</button>}
          </div>
        )}

        {document && status !== 'fetching' && (
          <div className="file-card">
            <div className="file-card-row">
              <span className="file-icon"><Icon name="file" size={22} /></span>
              <div className="file-card-info">
                <strong className="file-name">{document.fileName}</strong>
                <span className="hint">{document.formatLabel} · docs.google.com</span>
              </div>
              <span className="badge badge-good"><Icon name="check" size={14} /> Extracted: {describeStats(document.stats)}</span>
            </div>
            <div className="file-card-actions">
              <button type="button" className="btn" onClick={editUrl} disabled={analyzing}>Replace URL</button>
              <button type="button" className="btn" onClick={remove} disabled={analyzing}>Remove</button>
            </div>
          </div>
        )}
      </section>

      {showPreview && (
        <DocumentPreview
          key={`${document.source?.url}-${document.blocks.length}-${document.stats.characters}`}
          document={document}
          analyzing={analyzing}
          analyzed={status === 'analyzed'}
          onAnalyze={analyze}
        />
      )}

      {analyzing && (
        <p className="loading" role="status">
          Claude is analyzing {document.fileName}. Longer documents can take one to three minutes.
        </p>
      )}

      {status === 'analysis-error' && (
        <div className="status status-error" role="alert">
          <p>{analysisError}</p>
          <button type="button" className="btn" onClick={analyze}>Retry analysis</button>
        </div>
      )}

      {status === 'analyzed' && result && (
        <DocumentAnalysisResult result={result} onGenerateTestCases={onGenerateTestCases} onAnalyzeAgain={analyze} />
      )}
    </div>
  )
}

// failedAt: the step an import error belongs to (0 Fetch, 1 Access, 2 Extract).
function UrlSteps({ status, failedAt = 1 }) {
  // Fetch and Access happen in one request, so both show as current while fetching.
  const reached = { idle: 0, fetching: 3, 'fetch-error': 2, fetched: 4, analyzing: 5, 'analysis-error': 5, analyzed: 5 }[status]
  const done = status === 'analyzed' ? 5 : status === 'fetching' ? 0 : status === 'fetch-error' ? failedAt : reached - 1
  return (
    <ol className="steps" aria-label="Workflow">
      {STEPS.map((step, i) => {
        const failed = status === 'fetch-error' && i === failedAt
        const current = status === 'fetching' ? i < 3 : i === reached - 1
        const state = failed ? 'error' : i < done ? 'done' : current ? 'current' : 'todo'
        return (
          <li key={step} className={`step step-${state}`} aria-current={state === 'current' ? 'step' : undefined}>
            <span className="step-dot">{state === 'done' ? '✓' : state === 'error' ? '!' : i + 1}</span>{step}
          </li>
        )
      })}
    </ol>
  )
}
