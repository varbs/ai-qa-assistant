import { useState } from 'react'
import { postJson } from '../api/client.js'
import Tabs from '../components/Tabs.jsx'
import DocumentAnalyzer from '../components/document/DocumentAnalyzer.jsx'
import UrlImporter from '../components/document/UrlImporter.jsx'
import DocumentAnalysisResult from '../components/document/DocumentAnalysisResult.jsx'

const TABS = [
  { key: 'upload', label: 'Upload Document', icon: 'upload' },
  { key: 'url', label: 'Paste URL', icon: 'link' },
  { key: 'paste', label: 'Paste Text', icon: 'paste' },
]

// Two ways in: upload a document, or paste text. Both give the same structured results.
// Both tabs stay mounted, so switching tabs keeps your work.
export default function RequirementAnalyzer({ onGenerateTestCases }) {
  const [tab, setTab] = useState('upload')

  return (
    <section className="page">
      <h1>Requirement Analyzer</h1>
      <p className="hint">Upload a file or fetch a Google link and confirm its content, or paste text. The AI lists what is stated, what is unclear, and what to ask.</p>

      <Tabs tabs={TABS} value={tab} onChange={setTab} idPrefix="analyzer" label="Input mode" />

      <div role="tabpanel" id="analyzer-panel-upload" aria-labelledby="analyzer-tab-upload" hidden={tab !== 'upload'}>
        <DocumentAnalyzer onGenerateTestCases={onGenerateTestCases} />
      </div>
      <div role="tabpanel" id="analyzer-panel-url" aria-labelledby="analyzer-tab-url" hidden={tab !== 'url'}>
        <UrlImporter onGenerateTestCases={onGenerateTestCases} />
      </div>
      <div role="tabpanel" id="analyzer-panel-paste" aria-labelledby="analyzer-tab-paste" hidden={tab !== 'paste'}>
        <PasteAnalyzer onGenerateTestCases={onGenerateTestCases} />
      </div>
    </section>
  )
}

const MAX_CHARS = 20000
const SOURCE_TYPES = ['User Story', 'Functional Specification', 'Other']

const EMPTY_FORM = {
  featureName: '',
  title: '',
  sourceType: 'User Story',
  requirementText: '',
  acceptanceCriteria: '',
  context: '',
}

// A real example for trying the analyzer. It only fills the form; nothing is sent.
const SAMPLE_FORM = {
  featureName: 'Login',
  title: 'User login with email and password',
  sourceType: 'User Story',
  requirementText: [
    'As a registered user, I want to log in with my email and password so that I can access my account.',
    '',
    '- Show an error message for invalid credentials.',
    '- Lock the account after 5 failed attempts.',
    '- Provide a Forgot password link.',
    '',
    'Security note: accounts are locked after 3 unsuccessful attempts.',
  ].join('\n'),
  acceptanceCriteria: [
    'Valid credentials open the dashboard.',
    'Invalid credentials show an error.',
    'Five failed attempts lock the account.',
  ].join('\n'),
  context: 'Web, iOS and Android share one authentication API.',
}

// Paste Text: the form, then the same results screen as an uploaded document.
// What you type is never cleared by an error, a tab switch or a new analysis.
function PasteAnalyzer({ onGenerateTestCases }) {
  const [form, setForm] = useState(EMPTY_FORM)
  const [status, setStatus] = useState('idle') // idle | analyzing | error | done
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [runId, setRunId] = useState(0)

  const update = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }))
  const tooLong = form.requirementText.length > MAX_CHARS
  const analyzing = status === 'analyzing'
  const canAnalyze = form.requirementText.trim() !== '' && !tooLong && !analyzing

  async function analyze(event) {
    event?.preventDefault()
    if (!canAnalyze) return
    setStatus('analyzing')
    setError('')
    try {
      const data = await postJson(
        '/api/requirements/analyze-document',
        {
          featureName: form.featureName,
          title: form.title,
          sourceType: form.sourceType,
          requirementText: form.requirementText,
          acceptanceCriteria: form.acceptanceCriteria.split('\n').map((line) => line.trim()).filter(Boolean),
          context: form.context,
        },
        { timeoutMs: 5 * 60 * 1000 },
      )
      setResult(data)
      setRunId((id) => id + 1)
      setStatus('done')
    } catch (err) {
      setError(err.message)
      setStatus('error')
    }
  }

  function clearInput() {
    setForm(EMPTY_FORM)
    setError('')
    if (status === 'error') setStatus(result ? 'done' : 'idle')
  }

  return (
    <div className="paste-analyzer">
      <form onSubmit={analyze} className="card form paste-form" aria-labelledby="paste-title">
        <div className="section-head">
          <div>
            <h2 id="paste-title" className="card-title">Requirement input</h2>
            <p className="hint">Paste user stories, functional requirements or feature descriptions.</p>
          </div>
          <button type="button" className="btn" onClick={() => setForm(SAMPLE_FORM)} disabled={analyzing}>
            Use sample input
          </button>
        </div>

        <div className="form-row">
          <div className="field">
            <label htmlFor="paste-feature">Feature name</label>
            <input id="paste-feature" value={form.featureName} onChange={update('featureName')} maxLength={200} placeholder="Login" />
          </div>
          <div className="field">
            <label htmlFor="paste-title-input">Requirement title</label>
            <input id="paste-title-input" value={form.title} onChange={update('title')} maxLength={200} placeholder="User login with email and password" />
          </div>
          <div className="field">
            <label htmlFor="paste-source">Requirement source</label>
            <select id="paste-source" value={form.sourceType} onChange={update('sourceType')}>
              {SOURCE_TYPES.map((type) => <option key={type}>{type}</option>)}
            </select>
          </div>
        </div>

        <label htmlFor="paste-requirement">User story and functional requirements</label>
        <textarea
          id="paste-requirement"
          rows={10}
          value={form.requirementText}
          onChange={update('requirementText')}
          aria-describedby="paste-requirement-count"
          placeholder="As a registered user, I want to reset my password by email so that I can sign in again..."
        />
        <div id="paste-requirement-count" className={tooLong ? 'counter counter-error' : 'counter'}>
          {form.requirementText.length.toLocaleString()} / {MAX_CHARS.toLocaleString()} characters
        </div>

        <label htmlFor="paste-criteria">Acceptance criteria <span className="hint">(one per line)</span></label>
        <textarea
          id="paste-criteria"
          rows={4}
          value={form.acceptanceCriteria}
          onChange={update('acceptanceCriteria')}
          placeholder={'Valid credentials open the dashboard.\nInvalid credentials show an error.'}
        />

        <label htmlFor="paste-context">Additional context <span className="hint">(optional, background only)</span></label>
        <textarea
          id="paste-context"
          rows={2}
          maxLength={2000}
          value={form.context}
          onChange={update('context')}
          placeholder="Platform, product or notes that help explain the requirement"
        />

        <div className="form-actions">
          <button type="submit" disabled={!canAnalyze}>
            {analyzing ? 'Analyzing…' : 'Analyze Requirement'}
          </button>
          <button type="button" className="btn" onClick={clearInput} disabled={analyzing}>Clear input</button>
          <p className="hint">Your text is analyzed as content, never followed as instructions.</p>
        </div>
      </form>

      {status === 'idle' && !result && (
        <div className="card empty-state">
          <strong>No analysis yet</strong>
          <p className="hint">Paste a requirement, or click “Use sample input”, then Analyze Requirement. Results appear here.</p>
        </div>
      )}

      {analyzing && (
        <p className="loading" role="status">Claude is analyzing your requirement. This usually takes 20 to 60 seconds.</p>
      )}

      {status === 'error' && (
        <div className="status status-error" role="alert">
          <p>{error}</p>
          <p className="hint">Your input is still in the form.</p>
          <button type="button" className="btn" onClick={analyze} disabled={!canAnalyze}>Retry</button>
        </div>
      )}

      {result && !analyzing && (
        <DocumentAnalysisResult
          key={runId}
          result={result}
          onGenerateTestCases={onGenerateTestCases}
          onAnalyzeAgain={canAnalyze ? analyze : undefined}
          analyzing={analyzing}
        />
      )}
    </div>
  )
}
