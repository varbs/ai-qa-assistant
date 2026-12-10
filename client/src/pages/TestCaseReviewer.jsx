import { useState } from 'react'
import { postJson } from '../api/client.js'
import ResultActions from '../components/ResultActions.jsx'
import { reviewToMarkdown } from '../utils/exporters.js'

const MAX_TEST_CASE_CHARS = 20000
const MAX_REQUIREMENT_CHARS = 10000

export default function TestCaseReviewer() {
  const [testCases, setTestCases] = useState('')
  const [requirement, setRequirement] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const tooLong = testCases.length > MAX_TEST_CASE_CHARS || requirement.length > MAX_REQUIREMENT_CHARS
  const canSubmit = testCases.trim() !== '' && !tooLong && !loading

  async function handleSubmit(event) {
    event.preventDefault()
    setLoading(true)
    setError('')
    setResult(null)
    try {
      const data = await postJson('/api/test-cases/review', { testCases, requirement })
      setResult(data)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="page">
      <h1>Test Case Reviewer</h1>
      <p className="hint">Paste existing test cases, and the requirement they test. The AI looks for gaps, duplicates and unclear cases before you run them.</p>

      <form onSubmit={handleSubmit} className="form">
        <label htmlFor="rv-test-cases">Test cases</label>
        <textarea
          id="rv-test-cases"
          rows={10}
          value={testCases}
          onChange={(e) => setTestCases(e.target.value)}
          placeholder={'TC-01 Login with valid email and password\nSteps: ...\nExpected: ...'}
        />
        <div className={testCases.length > MAX_TEST_CASE_CHARS ? 'counter counter-error' : 'counter'}>
          {testCases.length} / {MAX_TEST_CASE_CHARS} characters
        </div>

        <label htmlFor="rv-requirement">Requirement or acceptance criteria (recommended)</label>
        <textarea
          id="rv-requirement"
          rows={4}
          value={requirement}
          onChange={(e) => setRequirement(e.target.value)}
          placeholder="Without it, the AI can review each case but cannot judge coverage."
        />
        <div className={requirement.length > MAX_REQUIREMENT_CHARS ? 'counter counter-error' : 'counter'}>
          {requirement.length} / {MAX_REQUIREMENT_CHARS} characters
        </div>

        <button type="submit" disabled={!canSubmit}>
          {loading ? 'Reviewing...' : 'Review test cases'}
        </button>
      </form>

      {loading && <p className="loading">Claude is reviewing the test cases. This can take 30 to 90 seconds.</p>}
      {error && <p className="status status-error">{error}</p>}
      {result && <ReviewResult result={result} />}
    </section>
  )
}

function ReviewResult({ result }) {
  const { review, coverageAssessed, severityCounts, warnings, meta } = result

  return (
    <div className="results">
      <p className="review-note">
        AI-generated review. Check every finding before changing your test cases. Nothing has been run.
      </p>
      <ResultActions baseName="test-case-review" markdown={reviewToMarkdown(review, coverageAssessed)} data={review} />

      {warnings.length > 0 && (
        <div className="status status-warning">
          <strong>Check these before trusting the result:</strong>
          <ul>{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}

      <h2>Overall assessment <span className={`badge verdict-${slug(review.verdict)}`}>{review.verdict}</span></h2>
      <p>{review.overallAssessment}</p>
      <p className="counts">
        <b>{review.casesReviewed} cases reviewed:</b>{' '}
        <span className="badge severity-major">Major {severityCounts.Major}</span>
        <span className="badge severity-minor">Minor {severityCounts.Minor}</span>
        <span className="badge">Suggestion {severityCounts.Suggestion}</span>
      </p>

      <h3>Coverage gaps</h3>
      {!coverageAssessed ? (
        <p className="empty">Not assessed: no requirement was given. Add the requirement to check coverage.</p>
      ) : review.coverageGaps.length === 0 ? (
        <p className="empty">No gaps found against the requirement you gave. This is not proof of complete coverage.</p>
      ) : (
        <ul>
          {review.coverageGaps.map((gap) => (
            <li key={gap.id}>
              <b>{gap.id}</b> <Severity value={gap.severity} /> {gap.missingScenario}
              <q>{gap.requirementQuote}</q>
              <em>Why: {gap.why}</em>
            </li>
          ))}
        </ul>
      )}

      <h3>Duplicates and overlap</h3>
      {review.duplicates.length === 0 ? <p className="empty">None found.</p> : (
        <ul>
          {review.duplicates.map((dup) => (
            <li key={dup.id}>
              <b>{dup.id}</b> <span className="badge">{dup.kind}</span> {dup.caseIds.join(', ')}
              <em>{dup.explanation}</em>
            </li>
          ))}
        </ul>
      )}

      <h3>Clarity issues</h3>
      {review.clarityIssues.length === 0 ? <p className="empty">None found.</p> : (
        <ul>
          {review.clarityIssues.map((issue) => (
            <li key={issue.id}>
              <b>{issue.id}</b> <Severity value={issue.severity} /> {issue.caseId} · {issue.area}: {issue.problem}
              <q>{issue.quote}</q>
              <em>Suggested fix: {issue.suggestedFix}</em>
            </li>
          ))}
        </ul>
      )}

      <h3>Recommendations</h3>
      {review.recommendations.length === 0 ? <p className="empty">None.</p> : (
        <ul>
          {review.recommendations.map((rec) => (
            <li key={rec.id}>
              <b>{rec.id}</b> {rec.recommendation} <span className="tc-technique">({rec.relatedTo.join(', ')})</span>
              <em>Why: {rec.why}</em>
            </li>
          ))}
        </ul>
      )}

      <h3>Questions</h3>
      {review.questions.length === 0 ? <p className="empty">None.</p> : (
        <ul>{review.questions.map((q) => <li key={q}>{q}</li>)}</ul>
      )}

      <p className="meta">
        Model: {meta.model} · Tokens: {meta.usage.inputTokens} in / {meta.usage.outputTokens} out
        {meta.estimatedCostUsd !== null && ` · Estimated cost: $${meta.estimatedCostUsd}`}
      </p>
    </div>
  )
}

function Severity({ value }) {
  return <span className={`badge severity-${value.toLowerCase()}`}>{value}</span>
}

// "Rework needed" -> "rework-needed", for CSS class names.
function slug(text) {
  return text.toLowerCase().replace(/\s+/g, '-')
}