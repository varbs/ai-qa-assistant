import { useEffect, useState } from 'react'
import './App.css'

function App() {
  const [health, setHealth] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function checkBackend() {
      try {
        const response = await fetch('/api/health')
        if (!response.ok) {
          throw new Error(`Server answered with status ${response.status}`)
        }
        const data = await response.json()
        setHealth(data)
      } catch (err) {
        setError(`Cannot reach the backend. Is it running? (${err.message})`)
      } finally {
        setLoading(false)
      }
    }

    checkBackend()
  }, [])

  return (
    <main className="setup-check">
      <h1>AI QA Assistant</h1>
      <p>Phase 1: checking that the frontend can talk to the backend.</p>

      {loading && <p>Checking backend...</p>}

      {error && <p className="status status-error">{error}</p>}

      {health && (
        <div className="status status-ok">
          <p>Backend status: <strong>{health.status}</strong></p>
          <p>Claude API key configured: {health.apiKeyConfigured ? 'yes' : 'not yet (that is fine for Phase 1)'}</p>
          <p>Checked at: {new Date(health.timestamp).toLocaleTimeString()}</p>
        </div>
      )}
    </main>
  )
}

export default App