import { useState } from 'react'
import { describeStats, groupSheetBlocks } from '../../utils/documentFormat.js'

// Shows the extracted text so the tester can check it before anything goes to the AI.
// Analyze stays off until the tester ticks that they reviewed it.
export default function DocumentPreview({ document, analyzing, analyzed, onAnalyze }) {
  const { stats, blocks, tooLong, maxChars } = document
  const [reviewed, setReviewed] = useState(false)
  const isSheet = Boolean(stats.sheets)

  return (
    <section className="card section" aria-labelledby="preview-title">
      <div className="section-head">
        <div>
          <h2 id="preview-title" className="card-title">Extracted content preview</h2>
          <p className="hint">{describeStats(stats)}</p>
        </div>
      </div>

      <div className="doc-preview" tabIndex={0} aria-label="Extracted document text">
        {isSheet
          ? groupSheetBlocks(blocks).map((sheet) => <SheetGrid key={sheet.name} sheet={sheet} />)
          : blocks.map((block) => <PreviewBlock key={block.id} block={block} />)}
      </div>

      {tooLong ? (
        <p className="status status-warning">
          This document has {stats.characters.toLocaleString()} characters of text, more than the {maxChars.toLocaleString()} that can be analyzed at once.
          Split it into smaller files, or paste the part you need in the Paste Text tab.
        </p>
      ) : (
        <div className="preview-confirm">
          <p className="hint">
            {isSheet
              ? 'Check every tab is here, with its rows and cells. '
              : 'Check the text matches your document: headings, lists and tables in the right order. '}
            Nothing is sent to the AI until you click Analyze. Document text is treated as content, never as instructions.
          </p>
          <label className="check-label review-check">
            <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} disabled={analyzing} />
            I reviewed the extracted content and it is correct.
          </label>
          <button type="button" className={analyzed ? 'btn' : 'btn btn-primary'} onClick={onAnalyze} disabled={analyzing || !reviewed}>
            {analyzing ? 'Analyzing…' : analyzed ? 'Analyze again' : 'Analyze Requirements'}
          </button>
        </div>
      )}
    </section>
  )
}

export function PreviewBlock({ block }) {
  const page = block.page ? <span className="block-ref">p.{block.page}</span> : null
  if (block.type === 'heading') {
    return <div className={`doc-block doc-heading doc-heading-${Math.min(block.level, 3)}`}>{block.text}{page}</div>
  }
  if (block.type === 'list') {
    const List = block.ordered ? 'ol' : 'ul'
    return (
      <div className="doc-block">
        <List>{block.items.map((item, i) => <li key={i}>{item}</li>)}</List>
        {page}
      </div>
    )
  }
  if (block.type === 'table') {
    const [head, ...rows] = block.rows
    return (
      <div className="doc-block">
        <div className="table-wrap">
          <table className="table">
            <thead><tr>{head.map((cell, i) => <th key={i} scope="col">{cell}</th>)}</tr></thead>
            <tbody>{rows.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c}>{cell}</td>)}</tr>)}</tbody>
          </table>
        </div>
        {page}
      </div>
    )
  }
  return <p className="doc-block">{block.text}{page}</p>
}

// One spreadsheet tab as a grid, with column letters and row numbers like the sheet itself.
export function SheetGrid({ sheet }) {
  return (
    <div className="doc-block sheet-block">
      <div className="sheet-title"><strong>{sheet.name}</strong><span className="block-ref">{sheet.range}</span></div>
      <div className="table-wrap">
        <table className="table sheet-grid">
          <thead>
            <tr><th scope="col" aria-label="Row" />{sheet.columns.map((letter) => <th key={letter} scope="col">{letter}</th>)}</tr>
          </thead>
          <tbody>
            {sheet.rows.map((row) => (
              <tr key={row.number}>
                <th scope="row">{row.number}</th>
                {row.cells.map((cell, i) => <td key={i}>{cell}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
