import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import ProjectProvider from './components/projects/ProjectProvider.jsx'
import { applyTheme, initialTheme } from './utils/theme.js'

// Set the theme before the first paint so the page doesn't flash the wrong colors.
applyTheme(initialTheme())

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ProjectProvider>
      <App />
    </ProjectProvider>
  </StrictMode>,
)
