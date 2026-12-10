import { useState } from 'react'
import { postJson } from '../api/client.js'
import ResultActions from '../components/ResultActions.jsx'
import { analysisToMarkdown } from '../utils/exporters.js'

const MAX_CHARS = 10000

export default function RequirementAnalyzer() {
  const [requirement, setRequirement] = useState('')
  const [context, setContext] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const tooLong = requirement.length > MAX_CHARS
  const canSubmit = requirement.trim() !== '' && !tooLong && !loading

  async function handleSubmit(event) {
    event.preventDefault() // stop the browser from reloading the page
    setLoading(true)
    setError('')
    setResult(null)
    try {
      const data = await postJson('/api/requirements/analyze', { requirement, context })
      setResult(data)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="page">
      <h1>Requirement Analyzer</h1>
      <p className="hint">Paste a requirement or user story. The AI lists what is stated, what is unclear, and what to ask.</p>

      <form onSubmit={handleSubmit} className="form">
        <label htmlFor="requirement">Requirement or user story</label>
        <textarea
          id="requirement"
          rows={8}
          value={requirement}
          onChange={(e) => setRequirement(e.target.value)}
          placeholder="As a registered user, I want to reset my password via email..."
        />
        <div className={tooLong ? 'counter counter-error' : 'counter'}>
          {requirement.length} / {MAX_CHARS} characters
        </div>

        <label htmlFor="context">Context (optional)</label>
        <textarea
          id="context"
          rows={2}
          value={context}
          onChange={(e) => setContext(e.target.value)}
          placeholder="Product, platform or notes that help explain the requirement"
        />

        <button type="submit" disabled={!canSubmit}>
          {loading ? 'Analyzing...' : 'Analyze requirement'}
        </button>
      </form>

      {loading && <p className="loading">Claude is analyzing the requirement. This can take 10 to 30 seconds.</p>}
      {error && <p className="status status-error">{error}</p>}
      {result && <AnalysisResult result={result} />}
    </section>
  )
}

function AnalysisResult({ result }) {
  const { analysis, warnings, meta } = result
  return (
    <div className="results">
      <p className="review-note">
        AI-generated draft. Review every item before using it. Nothing here has been tested or verified.
      </p>
      <ResultActions baseName="requirement-analysis" markdown={analysisToMarkdown(analysis)} data={analysis} />

      {warnings.length > 0 && (
        <div className="status status-warning">
          <strong>Check these before trusting the result:</strong>
          <ul>{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}

      <h2>Summary <span className="badge">{analysis.readiness}</span></h2>
      <p>{analysis.summary}</p>

      <ItemList title="Functional requirements (stated in the text)" items={analysis.functionalRequirements}
        render={(i) => <><b>{i.id}</b> {i.description} <q>{i.sourceQuote}</q></>} />
      <ItemList title="Acceptance criteria (stated in the text)" items={analysis.acceptanceCriteria}
        empty="No acceptance criteria were stated. Ask the product owner for them."
        render={(i) => <><b>{i.id}</b> {i.description} <q>{i.sourceQuote}</q></>} />
      <ItemList title="Ambiguities and gaps" items={analysis.ambiguities}
        render={(i) => <><b>{i.id}</b> [{i.category}] {i.problem} {i.sourceQuote && <q>{i.sourceQuote}</q>}</>} />
      <ItemList title="Potential risks" items={analysis.risks}
        render={(i) => <><b>{i.id}</b> <span className={`risk risk-${i.level.toLowerCase()}`}>{i.level}</span> {i.description} <em>Test focus: {i.testingFocus}</em></>} />
      <ItemList title="Clarification questions" items={analysis.clarificationQuestions}
        render={(i) => <><b>{i.id}</b> {i.question} <em>Why: {i.whyItMatters}</em></>} />
      <ItemList title="Assumptions made by the AI" items={analysis.assumptions}
        empty="None."
        render={(text) => text} />

      <p className="meta">
        Model: {meta.model} · Tokens: {meta.usage.inputTokens} in / {meta.usage.outputTokens} out
        {meta.estimatedCostUsd !== null && ` · Estimated cost: $${meta.estimatedCostUsd}`}
      </p>
    </div>
  )
}

function ItemList({ title, items, render, empty = 'None found.' }) {
  return (
    <>
      <h3>{title}</h3>
      {items.length === 0
        ? <p className="empty">{empty}</p>
        : <ul>{items.map((item, index) => <li key={item.id ?? index}>{render(item)}</li>)}</ul>}
    </>
  )
}