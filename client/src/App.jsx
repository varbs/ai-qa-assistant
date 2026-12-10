import { useState } from 'react'
import './App.css'
import RequirementAnalyzer from './pages/RequirementAnalyzer.jsx'
import TestCaseGenerator from './pages/TestCaseGenerator.jsx'
import TestCaseReviewer from './pages/TestCaseReviewer.jsx'
import BugReportAssistant from './pages/BugReportAssistant.jsx'

// Simple tabs for now. Phase 7 replaces this with a proper sidebar.
const PAGES = {
  analyzer: { label: 'Requirement Analyzer', component: RequirementAnalyzer },
  testCases: { label: 'Test Case Generator', component: TestCaseGenerator },
  review: { label: 'Test Case Reviewer', component: TestCaseReviewer },
  bugs: { label: 'Bug Report Assistant', component: BugReportAssistant },
}

function App() {
  const [current, setCurrent] = useState('analyzer')
  const Page = PAGES[current].component

  return (
    <main className="app">
      <nav className="tabs">
        {Object.entries(PAGES).map(([key, page]) => (
          <button
            key={key}
            type="button"
            className={key === current ? 'tab tab-active' : 'tab'}
            onClick={() => setCurrent(key)}
          >
            {page.label}
          </button>
        ))}
      </nav>
      <Page />
    </main>
  )
}

export default App