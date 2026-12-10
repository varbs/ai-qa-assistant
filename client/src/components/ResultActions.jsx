import { useState } from 'react'
import { fileName } from '../utils/exporters.js'

// Starts a download of text made in the browser. Nothing is sent to the server.
function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}

// Older copy method: put the text in a hidden box, select it, and copy.
function copyWithTextarea(text) {
  const box = document.createElement('textarea')
  box.value = text
  box.style.position = 'fixed'
  box.style.opacity = '0'
  document.body.appendChild(box)
  box.select()
  const ok = document.execCommand('copy')
  box.remove()
  return ok
}

/**
 * Copy and export buttons for a result.
 * markdown: text for Copy and the .md file. data: saved as .json. csv: optional, saved as .csv.
 */
export default function ResultActions({ baseName, markdown, data, csv }) {
  const [message, setMessage] = useState('')

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(markdown)
      setMessage('Copied to the clipboard.')
    } catch {
      // Some browsers block the modern clipboard API. Fall back to the older way.
      setMessage(copyWithTextarea(markdown)
        ? 'Copied to the clipboard.'
        : 'Could not copy. Your browser blocked the clipboard, so use a download instead.')
    }
    setTimeout(() => setMessage(''), 3000)
  }

  return (
    <div className="result-actions">
      <button type="button" onClick={handleCopy}>Copy</button>
      <button type="button" onClick={() => download(fileName(baseName, 'md'), markdown, 'text/markdown')}>
        Download .md
      </button>
      {csv && (
        <button type="button" onClick={() => download(fileName(baseName, 'csv'), csv, 'text/csv')}>
          Download .csv
        </button>
      )}
      <button
        type="button"
        onClick={() => download(fileName(baseName, 'json'), JSON.stringify(data, null, 2), 'application/json')}
      >
        Download .json
      </button>
      <span className="result-actions-message" role="status">{message}</span>
    </div>
  )
}
