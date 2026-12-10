import { useState } from 'react'
import './App.css'
import Dashboard from './pages/Dashboard.jsx'
import RequirementAnalyzer from './pages/RequirementAnalyzer.jsx'
import TestCaseGenerator from './pages/TestCaseGenerator.jsx'
import TestCaseReviewer from './pages/TestCaseReviewer.jsx'
import BugReportAssistant from './pages/BugReportAssistant.jsx'

// One entry per feature. The sidebar and the dashboard cards are both built from this list.
const FEATURES = [
  {
    key: 'analyzer',
    label: 'Requirement Analyzer',
    description: 'Find what a requirement states, what is unclear, and what to ask before testing.',
    component: RequirementAnalyzer,
  },
  {
    key: 'testCases',
    label: 'Test Case Generator',
    description: 'Draft positive, negative, boundary and edge test cases from a requirement.',
    component: TestCaseGenerator,
  },
  {
    key: 'review',
    label: 'Test Case Reviewer',
    description: 'Check existing test cases for gaps, duplicates and unclear steps.',
    component: TestCaseReviewer,
  },
  {
    key: 'bugs',
    label: 'Bug Report Assistant',
    description: 'Turn notes about a bug into a clear report, with questions about what is missing.',
    component: BugReportAssistant,
  },
]

function App() {
  const [current, setCurrent] = useState('dashboard')

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">AI QA Assistant</div>
        <nav aria-label="Features">
          <button
            type="button"
            className={current === 'dashboard' ? 'nav-item nav-item-active' : 'nav-item'}
            aria-current={current === 'dashboard' ? 'page' : undefined}
            onClick={() => setCurrent('dashboard')}
          >
            Dashboard
          </button>
          {FEATURES.map((feature) => (
            <button
              key={feature.key}
              type="button"
              className={current === feature.key ? 'nav-item nav-item-active' : 'nav-item'}
              aria-current={current === feature.key ? 'page' : undefined}
              onClick={() => setCurrent(feature.key)}
            >
              {feature.label}
            </button>
          ))}
        </nav>
      </aside>

      <main className="content">
        {current === 'dashboard' && <Dashboard features={FEATURES} onOpen={setCurrent} />}
        {/* Every feature page stays mounted and is only hidden, so your input and
            results are still there when you come back to a page. */}
        {FEATURES.map(({ key, component: Page }) => (
          <div key={key} hidden={current !== key}>
            <Page />
          </div>
        ))}
      </main>
    </div>
  )
}

export default App
