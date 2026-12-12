import { useEffect, useState } from 'react'
import './App.css'
import Sidebar from './components/Sidebar.jsx'
import TopBar from './components/TopBar.jsx'
import Dashboard from './pages/Dashboard.jsx'
import RequirementAnalyzer from './pages/RequirementAnalyzer.jsx'
import TestCaseGenerator from './pages/TestCaseGenerator.jsx'
import TestCaseReviewer from './pages/TestCaseReviewer.jsx'
import BugReportAssistant from './pages/BugReportAssistant.jsx'
import History from './pages/History.jsx'
import { MODULE_PAGE } from './utils/historyView.js'
import { applyTheme, initialTheme, saveTheme, savedTheme } from './utils/theme.js'

// One entry per feature. The sidebar and the dashboard cards are both built from this list.
// icon and tone only change how the feature looks; action is the label of its dashboard button.
const FEATURES = [
  {
    key: 'analyzer',
    label: 'Requirement Analyzer',
    description: 'Find what a requirement states, what is unclear, and what to ask before testing.',
    action: 'Analyze Requirements',
    icon: 'analyzer',
    tone: 'blue',
    component: RequirementAnalyzer,
  },
  {
    key: 'testCases',
    label: 'Test Case Generator',
    description: 'Draft positive, negative, boundary and edge test cases from a requirement.',
    action: 'Generate Test Cases',
    icon: 'generator',
    tone: 'violet',
    component: TestCaseGenerator,
  },
  {
    key: 'review',
    label: 'Test Case Reviewer',
    description: 'Check existing test cases for gaps, duplicates and unclear steps.',
    action: 'Review Test Cases',
    icon: 'reviewer',
    tone: 'teal',
    component: TestCaseReviewer,
  },
  {
    key: 'bugs',
    label: 'Bug Report Assistant',
    description: 'Turn notes about a bug into a clear report, with questions about what is missing.',
    action: 'Create Bug Report',
    icon: 'bug',
    tone: 'orange',
    component: BugReportAssistant,
  },
]

const NAV_ITEMS = [{ key: 'dashboard', label: 'Dashboard', icon: 'dashboard' }, ...FEATURES, { key: 'history', label: 'History', icon: 'history' }]

function App() {
  const [current, setCurrent] = useState('dashboard')
  const [theme, setTheme] = useState(initialTheme)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  // Requirements sent from a document analysis to the Test Case Generator.
  const [handoff, setHandoff] = useState(null)
  // Which History screen is open: the list, one activity, or its versions.
  const [historyScreen, setHistoryScreen] = useState({ name: 'list' })
  // A saved activity to reopen (or rerun) in its module. Each request gets a new id.
  const [reopen, setReopen] = useState(null)

  useEffect(() => {
    applyTheme(theme)
  }, [theme])

  // Follow the system theme until you pick one yourself.
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!media) return undefined
    const onChange = (event) => {
      if (!savedTheme()) setTheme(event.matches ? 'dark' : 'light')
    }
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark'
    saveTheme(next)
    setTheme(next)
  }

  function sendToGenerator(next) {
    setHandoff({ ...next, id: Date.now() })
    setCurrent('testCases')
  }

  function openFromHistory(activity, version, mode) {
    setReopen({ id: Date.now(), mode, activity, version })
    setCurrent(MODULE_PAGE[activity.module] ?? 'dashboard')
  }

  function selectPage(key) {
    if (key === 'history') setHistoryScreen({ name: 'list' })
    setCurrent(key)
  }

  // Extra props for pages that pass work to each other.
  // reopen goes only to the page of the saved activity's module.
  const reopenFor = (key) => (reopen && MODULE_PAGE[reopen.activity.module] === key ? reopen : null)
  const pageProps = {
    analyzer: { onGenerateTestCases: sendToGenerator, reopen: reopenFor('analyzer') },
    review: { onGenerateTestCases: sendToGenerator, reopen: reopenFor('review') },
    testCases: { handoff, onBackToAnalysis: handoff ? () => setCurrent('analyzer') : undefined, reopen: reopenFor('testCases') },
    bugs: { reopen: reopenFor('bugs') },
  }

  const currentLabel = NAV_ITEMS.find((item) => item.key === current)?.label ?? 'Dashboard'

  return (
    <div className="shell">
      <a className="skip-link" href="#main">Skip to content</a>

      <Sidebar items={NAV_ITEMS} current={current} onSelect={selectPage} collapsed={sidebarCollapsed} />

      <div className="shell-main">
        <TopBar
          pageLabel={currentLabel}
          onHome={current === 'dashboard' ? undefined : () => setCurrent('dashboard')}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={() => setSidebarCollapsed((value) => !value)}
          theme={theme}
          onToggleTheme={toggleTheme}
        />

        <main id="main" className="content" tabIndex={-1}>
          {current === 'dashboard' && <Dashboard features={FEATURES} onOpen={selectPage} onViewActivity={(id) => { setHistoryScreen({ name: 'detail', id }); setCurrent('history') }} />}
          {current === 'history' && (
            <History screen={historyScreen} onScreen={setHistoryScreen} onStartModule={selectPage}
              onContinue={(a, v) => openFromHistory(a, v, 'continue')} onRerun={(a, v) => openFromHistory(a, v, 'rerun')} />
          )}
          {/* Every feature page stays mounted and is only hidden, so your input and
              results are still there when you come back to a page. */}
          {FEATURES.map(({ key, component: Page }) => (
            <div key={key} hidden={current !== key}>
              {/* A new handoff gives the generator a new key, so it starts with the sent requirements. */}
              <Page key={key === 'testCases' ? handoff?.id ?? 'empty' : key} {...pageProps[key]} />
            </div>
          ))}
        </main>
      </div>
    </div>
  )
}

export default App
