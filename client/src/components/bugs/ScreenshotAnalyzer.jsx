import { useState } from 'react'
import Icon from '../Icon.jsx'
import Origin from './Origin.jsx'

const ZOOMS = [50, 75, 100, 125, 150, 200, 300]
const GROUPS = [
  ['Visual observation', 'Visual observations'],
  ['Error message', 'Detected error messages'],
  ['UI inconsistency', 'UI inconsistencies'],
]

/**
 * Screenshot Analyzer: preview with zoom, and the AI's results in two groups:
 * what is seen, and what the AI only suspects. Markers appear only where the model located something.
 * files: attached files ({ id, name, kind, url }); screenshot: the checked AI result, or null before analysis.
 */
export default function ScreenshotAnalyzer({ files, screenshot, onUse, used }) {
  const images = files.filter((f) => f.kind !== 'pdf')
  const [activeId, setActiveId] = useState(null)
  const [zoom, setZoom] = useState(100)
  const active = images.find((f) => f.id === activeId) ?? images[0]
  const observations = screenshot?.observations ?? []
  const numbered = observations.map((o, i) => ({ ...o, n: i + 1 }))
  const markers = active ? numbered.filter((o) => o.region && o.attachment === active.name) : []
  const step = (dir) => setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(z) + dir))])

  if (files.length === 0) return null
  return (
    <section className="card bug-shot" aria-labelledby="bug-shot-title">
      <div className="section-head">
        <h2 className="card-title" id="bug-shot-title">Screenshot Analyzer</h2>
        {active && (
          <div className="zoom-controls" role="group" aria-label="Zoom">
            <button type="button" className="btn btn-sm" onClick={() => step(-1)} disabled={zoom === ZOOMS[0]} aria-label="Zoom out">−</button>
            <span className="meta" aria-live="polite">{zoom}%</span>
            <button type="button" className="btn btn-sm" onClick={() => step(1)} disabled={zoom === ZOOMS.at(-1)} aria-label="Zoom in">+</button>
            <button type="button" className="btn btn-sm" onClick={() => setZoom(100)}>Reset</button>
          </div>
        )}
      </div>

      {images.length > 1 && (
        <div className="chip-row" role="radiogroup" aria-label="Screenshot to show">
          {images.map((f) => (
            <label key={f.id} className={f.id === active.id ? 'chip chip-on' : 'chip'}>
              <input type="radio" className="visually-hidden" name="shot-pick" checked={f.id === active.id} onChange={() => setActiveId(f.id)} />{f.name}
            </label>
          ))}
        </div>
      )}

      {active ? (
        <>
          <div className="shot-frame" tabIndex={0} aria-label={`${active.name} at ${zoom}%. Scroll to pan.`}>
            <div className="shot-canvas" style={{ width: `${zoom}%` }}>
              <img src={active.url} alt={`Attached screenshot ${active.name}`} />
              {markers.map((o) => (
                <span key={o.n} className="shot-marker" style={{ left: `${o.region.x}%`, top: `${o.region.y}%`, width: `${o.region.width}%`, height: `${o.region.height}%` }}>
                  <span className="shot-marker-n">{o.n}</span>
                </span>
              ))}
            </div>
          </div>
          <p className="hint">
            {active.name}.{' '}
            {markers.length > 0 ? 'Numbered boxes are approximate areas the AI points to.' : screenshot ? 'The AI did not locate any area in this image, so nothing is highlighted.' : 'Results appear after analysis.'}
          </p>
        </>
      ) : <p className="hint">Only PDFs are attached. The AI reads them during analysis; there is no image preview.</p>}

      {screenshot && (
        <>
          <div className="shot-group">
            <h3>Seen in the screenshot <Origin from="ai" /></h3>
            {GROUPS.map(([kind, label]) => {
              const items = numbered.filter((o) => o.kind === kind)
              return (
                <div key={kind}>
                  <h4>{label}</h4>
                  {items.length === 0 ? <p className="hint">None found.</p> : (
                    <ul>{items.map((o) => <li key={o.n}>{o.region && <span className="shot-n" aria-label={`Marker ${o.n}`}>{o.n}</span>} {o.text} <span className="meta">({o.attachment})</span></li>)}</ul>
                  )}
                </div>
              )
            })}
          </div>
          <div className="shot-group shot-suspect">
            <h3>AI suspects, not confirmed <span className="badge badge-warn"><span aria-hidden="true">?</span> Guess</span></h3>
            <h4>Possible causes</h4>
            {screenshot.suspectedCauses.length === 0 ? <p className="hint">No cause suggested. None is assumed.</p> : (
              <ul>{screenshot.suspectedCauses.map((c) => <li key={c.cause}>{c.cause}{c.basis && <span className="hint"> Clue: {c.basis}</span>}</li>)}</ul>
            )}
            <p className="hint">A guess from the attachments. Check the console, logs or code before you rely on it.</p>
          </div>
          {(screenshot.suggestedTitle || screenshot.suggestedDescription) && (
            <div className="shot-group">
              <h3>Suggested title and description <Origin from="ai" /></h3>
              {screenshot.suggestedTitle && <p><strong>{screenshot.suggestedTitle}</strong></p>}
              {screenshot.suggestedDescription && <p>{screenshot.suggestedDescription}</p>}
              <button type="button" className="btn" onClick={onUse} disabled={used}><Icon name="check" /> {used ? 'Used in report' : 'Use in report'}</button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
