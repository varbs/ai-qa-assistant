import { useState } from 'react'

// Success and error messages that disappear after a few seconds.
export function useToasts() {
  const [toasts, setToasts] = useState([])
  const dismiss = (id) => setToasts((list) => list.filter((t) => t.id !== id))
  const push = (text, tone = 'success', action) => {
    const id = `${Date.now()}-${Math.random()}`
    setToasts((list) => [...list.slice(-2), { id, text, tone, action }])
    setTimeout(() => dismiss(id), tone === 'error' ? 8000 : 5000)
  }
  return { toasts, push, dismiss }
}
