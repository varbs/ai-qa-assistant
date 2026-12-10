import { useState } from 'react'
import { postJson } from '../api/client.js'
import ResultActions from '../components/ResultActions.jsx'
import { testCasesToMarkdown, testCasesToCsv } from '../utils/exporters.js'

const MAX_CHARS = 10000

export default function TestCaseGenerator() {
  const [requirement, setRequirement] = useState('')
  const [context, setContext] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const tooLong = requirement.length > MAX_CHARS
  const canSubmit = requirement.trim() !== '' && !tooLong && !loading

  async function handleSubmit(event) {
    event.preventDefault()
    setLoading(true)
    setError('')
    setResult(null)
    try {
      const data = await postJson('/api/test-cases/generate', { requirement, context })
      setResult(data)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="page">
      <h1>Test Case Generator</h1>
      <p className="hint">Paste a requirement or user story. The AI drafts manual test cases: positive, negative, boundary, edge and validation.</p>

      <form onSubmit={handleSubmit} className="form">
        <label htmlFor="tc-requirement">Requirement or user story</label>
        <textarea
          id="tc-requirement"
          rows={8}
          value={requirement}
          onChange={(e) => setRequirement(e.target.value)}
          placeholder="Users can reset their password from the login page..."
        />
        <div className={tooLong ? 'counter counter-error' : 'counter'}>
          {requirement.length} / {MAX_CHARS} characters
        </div>

        <label htmlFor="tc-context">Context (optional)</label>
        <textarea
          id="tc-context"
          rows={3}
          value={context}
          onChange={(e) => setContext(e.target.value)}
          placeholder="Acceptance criteria, platform, test data notes, answers to earlier questions"
        />

        <button type="submit" disabled={!canSubmit}>
          {loading ? 'Generating...' : 'Generate test cases'}
        </button>
      </form>

      {loading && <p className="loading">Claude is designing test cases. This can take 30 to 90 seconds.</p>}
      {error && <p className="status status-error">{error}</p>}
      {result && <TestCaseResult result={result} />}
    </section>
  )
}

function TestCaseResult({ result }) {
  const { result: data, countsByType, warnings, meta } = result
  const needClarification = data.testCases.filter((tc) => tc.needsClarification).length

  return (
    <div className="results">
      <p className="review-note">
        AI-generated draft. Review every test case before using it. None of these cases has been run.
      </p>
      <ResultActions
        baseName="test-cases"
        markdown={testCasesToMarkdown(data)}
        csv={testCasesToCsv(data.testCases)}
        data={data}
      />

      {warnings.length > 0 && (
        <div className="status status-warning">
          <strong>Check these before trusting the result:</strong>
          <ul>{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}

      <h2>Summary</h2>
      <p>{data.summary}</p>
      <p className="counts">
        <b>{data.testCases.length} test cases:</b>{' '}
        {Object.entries(countsByType).map(([type, count]) => (
          <span key={type} className="badge">{type} {count}</span>
        ))}
        {needClarification > 0 && <span className="badge badge-warn">{needClarification} need clarification</span>}
      </p>

      {data.testCases.map((tc) => <TestCaseCard key={tc.id} tc={tc} />)}

      <SimpleList title="Clarification questions" items={data.clarificationQuestions} />
      <SimpleList title="Not covered" items={data.notCovered} />
      <SimpleList title="Assumptions made by the AI" items={data.assumptions} />

      <p className="meta">
        Model: {meta.model} · Tokens: {meta.usage.inputTokens} in / {meta.usage.outputTokens} out
        {meta.estimatedCostUsd !== null && ` · Estimated cost: $${meta.estimatedCostUsd}`}
      </p>
    </div>
  )
}

function TestCaseCard({ tc }) {
  return (
    <article className={tc.needsClarification ? 'tc-card tc-unclear' : 'tc-card'}>
      <header>
        <b>{tc.id}</b> {tc.scenario}
        <div className="tc-tags">
          <span className="badge">{tc.type}</span>
          <span className={`risk risk-${tc.priority.toLowerCase()}`}>{tc.priority}</span>
          <span className="tc-technique">{tc.technique}</span>
          {tc.automationCandidate && <span className="badge">Automation candidate</span>}
        </div>
      </header>

      {tc.preconditions.length > 0 && (
        <><h4>Preconditions</h4><ul>{tc.preconditions.map((p) => <li key={p}>{p}</li>)}</ul></>
      )}
      {tc.testData.length > 0 && (
        <><h4>Test data</h4><ul>{tc.testData.map((d) => <li key={d}>{d}</li>)}</ul></>
      )}
      <h4>Steps</h4>
      <ol>{tc.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
      <h4>Expected result</h4>
      <p>{tc.expectedResult}</p>
      {tc.needsClarification && <p className="tc-note">Needs clarification: {tc.clarificationNote}</p>}
      <p className="tc-source">Based on: <q>{tc.sourceQuote}</q> · Priority reason: {tc.priorityReason}</p>
    </article>
  )
}

function SimpleList({ title, items }) {
  return (
    <>
      <h3>{title}</h3>
      {items.length === 0
        ? <p className="empty">None.</p>
        : <ul>{items.map((text) => <li key={text}>{text}</li>)}</ul>}
    </>
  )
}