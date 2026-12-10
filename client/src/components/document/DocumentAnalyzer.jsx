import { useRef, useState } from 'react'
import { postJson, uploadFile } from '../../api/client.js'
import { checkFileBeforeUpload } from '../../utils/documentFormat.js'
import DocumentUpload from './DocumentUpload.jsx'
import DocumentPreview from './DocumentPreview.jsx'
import DocumentAnalysisResult from './DocumentAnalysisResult.jsx'

// Upload → validate → extract → preview → (you confirm) → analyze → results.
// status: idle | uploading | extracting | upload-error | extracted | analyzing | analysis-error | analyzed
export default function DocumentAnalyzer({ onGenerateTestCases }) {
  const [status, setStatus] = useState('idle')
  const [file, setFile] = useState(null)
  const [progress, setProgress] = useState(0)
  const [document, setDocument] = useState(null)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const upload = useRef(null)

  function reset() {
    upload.current?.abort()
    upload.current = null
    setStatus('idle')
    setFile(null)
    setProgress(0)
    setDocument(null)
    setError('')
    setResult(null)
  }

  async function start(chosen) {
    upload.current?.abort()
    setFile(chosen)
    setDocument(null)
    setResult(null)
    setProgress(0)
    setError('')

    const problem = checkFileBeforeUpload(chosen)
    if (problem) {
      setError(problem)
      setStatus('upload-error')
      return
    }

    setStatus('uploading')
    const request = uploadFile('/api/requirements/extract', chosen, {
      onProgress: setProgress,
      onSent: () => setStatus('extracting'),
    })
    upload.current = request
    try {
      const data = await request.promise
      if (upload.current !== request) return // a newer file replaced this one
      setDocument(data.document)
      setStatus('extracted')
    } catch (err) {
      if (err.cancelled || upload.current !== request) return
      setError(err.message)
      setStatus('upload-error')
    } finally {
      if (upload.current === request) upload.current = null
    }
  }

  async function analyze() {
    setStatus('analyzing')
    setError('')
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
      setError(err.message)
      setStatus('analysis-error')
    }
  }

  const showPreview = document && ['extracted', 'analyzing', 'analysis-error', 'analyzed'].includes(status)

  return (
    <div className="doc-analyzer">
      <section className="card section" aria-labelledby="upload-title">
        <h2 id="upload-title" className="card-title">Requirement document</h2>
        <Steps status={status} />
        <DocumentUpload
          status={status}
          file={file}
          progress={progress}
          document={document}
          error={error}
          onChoose={start}
          onRetry={file && !checkFileBeforeUpload(file) ? () => start(file) : undefined}
          onRemove={reset}
        />
      </section>

      {showPreview && (
        <DocumentPreview document={document} analyzing={status === 'analyzing'} analyzed={status === 'analyzed'} onAnalyze={analyze} />
      )}

      {status === 'analyzing' && (
        <p className="loading" role="status">
          Claude is analyzing {document.fileName}. Longer documents can take one to three minutes.
        </p>
      )}

      {status === 'analysis-error' && (
        <div className="status status-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn" onClick={analyze}>Retry analysis</button>
        </div>
      )}

      {status === 'analyzed' && result && (
        <DocumentAnalysisResult result={result} onGenerateTestCases={onGenerateTestCases} onAnalyzeAgain={analyze} />
      )}
    </div>
  )
}

const STEPS = ['Upload', 'Validate', 'Extract', 'Preview', 'Analyze']

// Where you are in the workflow, as a row of numbered steps.
function Steps({ status }) {
  const reached = {
    idle: 0, uploading: 1, extracting: 3, 'upload-error': 1,
    extracted: 4, analyzing: 5, 'analysis-error': 5, analyzed: 5,
  }[status]
  const done = status === 'analyzed' ? 5 : reached - 1
  return (
    <ol className="steps" aria-label="Workflow">
      {STEPS.map((step, i) => {
        const state = i < done ? 'done' : i === reached - 1 ? 'current' : 'todo'
        return (
          <li key={step} className={`step step-${state}`} aria-current={state === 'current' ? 'step' : undefined}>
            <span className="step-dot">{state === 'done' ? '✓' : i + 1}</span>{step}
          </li>
        )
      })}
    </ol>
  )
}
