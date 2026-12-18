import { useState } from 'react'
import Icon from '../Icon.jsx'

/**
 * Shown when the selection is too long for one generation: the selection split into
 * batches that each fit. Each button sends one batch to the Test Case Generator.
 * Sent batches are marked, so you can come back for the next one.
 */
export default function BatchPicker({ result, noun, onSend, onClose }) {
  const [sent, setSent] = useState([])
  const { batches } = result
  const total = batches.reduce((n, b) => n + b.ids.length, 0)
  const range = (ids) => (ids.length === 1 ? ids[0] : `${ids[0]} to ${ids.at(-1)}`)
  function send(i) {
    setSent((s) => [...new Set([...s, i])])
    onSend(batches[i].handoff)
  }
  return (
    <div className="status status-warning batch-picker" role="status">
      <p><strong>{total} {noun} are too many for one generation, so they are split into {batches.length} batches that each fit.</strong></p>
      <p>{"Generate one batch, then select “Back to analysis” in the Test Case Generator and send the next one. Each batch is saved to History on its own."}</p>
      <ol className="batch-list">
        {batches.map((b, i) => (
          <li key={b.ids.join()}>
            {b.handoff.error
              ? <span>Batch {i + 1}: {range(b.ids)}. Too long even on its own: {b.handoff.error} Shorten its text or generate it from the Test Case Generator.</span>
              : (
                <button type="button" className={`btn btn-sm ${sent.includes(i) ? '' : 'btn-primary'}`} onClick={() => send(i)}>
                  {sent.includes(i) && <><Icon name="check" size={14} /><span className="visually-hidden">Sent: </span></>}
                  Batch {i + 1}: {range(b.ids)} ({b.ids.length} {b.ids.length === 1 ? noun.replace(/s$/, '') : noun})
                </button>
              )}
          </li>
        ))}
      </ol>
      <button type="button" className="link-btn" onClick={onClose}>Close</button>
    </div>
  )
}
