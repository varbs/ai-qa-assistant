import { useState } from 'react'
import { fileName } from '../utils/exporters.js'
import { download, copyText } from '../utils/clipboard.js'

/**
 * Copy and export buttons for a result.
 * markdown: text for Copy and the .md file. data: saved as .json. csv: optional, saved as .csv.
 */
export default function ResultActions({ baseName, markdown, data, csv, copyLabel = 'Copy', markdownLabel = 'Download .md' }) {
  const [message, setMessage] = useState('')

  async function handleCopy() {
    setMessage(await copyText(markdown)
      ? 'Copied to the clipboard.'
      : 'Could not copy. Your browser blocked the clipboard, so use a download instead.')
    setTimeout(() => setMessage(''), 3000)
  }

  return (
    <div className="result-actions">
      <button type="button" onClick={handleCopy}>{copyLabel}</button>
      <button type="button" onClick={() => download(fileName(baseName, 'md'), markdown, 'text/markdown')}>
        {markdownLabel}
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
