import { useState } from 'react'
import { postJson } from '../api/client.js'
import ResultActions from '../components/ResultActions.jsx'
import { bugReportToMarkdown } from '../utils/exporters.js'

const MAX_NOTES_CHARS = 10000
const MAX_ENVIRONMENT_CHARS = 2000

export default function BugReportAssistant() {
  const [observation, setObservation] = useState('')
  const [environment, setEnvironment] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const tooLong = observation.length > MAX_NOTES_CHARS || environment.length > MAX_ENVIRONMENT_CHARS
  const canSubmit = observation.trim() !== '' && !tooLong && !loading

  async function handleSubmit(event) {
    event.preventDefault()
    setLoading(true)
    setError('')
    setResult(null)
    try {
      const data = await postJson('/api/bug-reports', { observation, environment })
      setResult(data)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="page">
      <h1>Bug Report Assistant</h1>
      <p className="hint">Describe a bug you saw. The AI turns your notes into a bug report and asks about anything that is missing. It never adds details you did not give.</p>

      <form className="form" onSubmit={handleSubmit}>
        <label htmlFor="observation">What happened?</label>
        <textarea
          id="observation"
          rows={8}
          value={observation}
          onChange={(e) => setObservation(e.target.value)}
          placeholder="What you did, what you expected, what happened instead, and any error message."
        />
        <div className={observation.length > MAX_NOTES_CHARS ? 'counter counter-error' : 'counter'}>
          {observation.length} / {MAX_NOTES_CHARS} characters
        </div>

        <label htmlFor="environment">Environment (recommended)</label>
        <textarea
          id="environment"
          rows={2}
          value={environment}
          onChange={(e) => setEnvironment(e.target.value)}
          placeholder="Browser, OS, device, app version or build"
        />
        <div className={environment.length > MAX_ENVIRONMENT_CHARS ? 'counter counter-error' : 'counter'}>
          {environment.length} / {MAX_ENVIRONMENT_CHARS} characters
        </div>

        <button type="submit" disabled={!canSubmit}>
          {loading ? 'Writing report...' : 'Create bug report'}
        </button>
      </form>

      {loading && <p className="loading">Claude is writing the bug report. This can take 20 to 60 seconds.</p>}
      {error && <div className="status status-error">{error}</div>}
      {result && <BugReportResult result={result} />}
    </section>
  )
}

// Lists are edited as plain text, one item per line.
const toLines = (list) => list.join('\n')
const fromLines = (text) => text.split('\n').map((line) => line.trim()).filter(Boolean)

function BugReportResult({ result }) {
  const { complete, warnings, meta } = result
  // The tester edits their own copy of the report. The AI answer is only a starting point.
  const [report, setReport] = useState(result.report)

  function update(field, value) {
    setReport((current) => ({ ...current, [field]: value }))
  }

  return (
    <div className="results">
      <p className="review-note">
        AI-drafted report. Check and edit every field before you file it. Severity and priority are only suggestions.
      </p>

      {warnings.length > 0 && (
        <div className="status status-warning">
          <strong>Check these before trusting the result:</strong>
          <ul>{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}

      <h2>
        Missing information{' '}
        <span className={complete ? 'badge verdict-approved' : 'badge verdict-approved-with-changes'}>
          {complete ? 'Nothing missing' : `${report.missingInformation.length} to answer`}
        </span>
      </h2>
      {complete ? (
        <p className="empty">The AI found nothing important missing. Still read the report before filing it.</p>
      ) : (
        <ul>
          {report.missingInformation.map((item) => (
            <li key={item.field + item.question}><strong>{item.field}:</strong> {item.question}</li>
          ))}
        </ul>
      )}

      <div className="bug-form">
        <label htmlFor="bug-title">Bug title</label>
        <input id="bug-title" value={report.title} onChange={(e) => update('title', e.target.value)} />

        <label htmlFor="bug-description">Description</label>
        <textarea id="bug-description" rows={3} value={report.description} onChange={(e) => update('description', e.target.value)} />

        <label htmlFor="bug-preconditions">Preconditions (one per line)</label>
        <textarea
          id="bug-preconditions"
          rows={2}
          defaultValue={toLines(report.preconditions)}
          onChange={(e) => update('preconditions', fromLines(e.target.value))}
        />

        <label htmlFor="bug-steps">Steps to reproduce (one per line)</label>
        <textarea
          id="bug-steps"
          rows={4}
          defaultValue={toLines(report.stepsToReproduce)}
          onChange={(e) => update('stepsToReproduce', fromLines(e.target.value))}
          placeholder="Not given in your notes. Add the steps here."
        />

        <label htmlFor="bug-expected">
          Expected result <span className="badge">{report.expectedResultSource}</span>
        </label>
        <textarea
          id="bug-expected"
          rows={2}
          value={report.expectedResult}
          onChange={(e) => update('expectedResult', e.target.value)}
          placeholder="Not given in your notes. What should have happened?"
        />

        <label htmlFor="bug-actual">Actual result</label>
        <textarea id="bug-actual" rows={2} value={report.actualResult} onChange={(e) => update('actualResult', e.target.value)} />

        <label htmlFor="bug-environment">Environment (one per line)</label>
        <textarea
          id="bug-environment"
          rows={3}
          defaultValue={report.environment.map((item) => `${item.label}: ${item.value}`).join('\n')}
          onChange={(e) =>
            update('environment', fromLines(e.target.value).map((line) => {
              const [label, ...rest] = line.split(':')
              return { label: label.trim(), value: rest.join(':').trim() }
            }))
          }
          placeholder="Not given in your notes. Add browser, OS, device or build."
        />

        <div className="bug-suggestions">
          <Suggestion
            label="Suggested severity"
            options={['Critical', 'Major', 'Minor', 'Trivial']}
            value={report.severity}
            onChange={(value) => update('severity', value)}
          />
          <Suggestion
            label="Suggested priority"
            options={['High', 'Medium', 'Low']}
            value={report.priority}
            onChange={(value) => update('priority', value)}
          />
        </div>
      </div>

      <h2>Copy or export your edited report</h2>
      <ResultActions baseName="bug-report" markdown={bugReportToMarkdown(report)} data={report} />

      {report.assumptions.length > 0 && (
        <>
          <h2>Assumptions the AI made</h2>
          <ul>{report.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
        </>
      )}

      <p className="meta">
        Model: {meta.model} · Tokens: {meta.usage.inputTokens} in / {meta.usage.outputTokens} out
        {meta.estimatedCostUsd !== null && ` · Estimated cost: $${meta.estimatedCostUsd}`}
      </p>
    </div>
  )
}

// A drop-down for severity or priority, with the AI's reason and how sure it is.
function Suggestion({ label, options, value, onChange }) {
  const id = label.toLowerCase().replace(/\s+/g, '-')
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value.value} onChange={(e) => onChange({ ...value, value: e.target.value })}>
        {options.map((option) => <option key={option}>{option}</option>)}
      </select>
      <em>{value.rationale} (confidence: {value.confidence})</em>
    </div>
  )
}
