import { useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { googleLinkKind, googleLinkProblem } from '../../utils/documentFormat.js'
import { SOURCE_EXTENSIONS, SOURCE_FORMATS_TEXT } from '../../utils/multiSource.js'

const MODES = [
  { key: 'files', title: 'Upload Files', sub: SOURCE_FORMATS_TEXT, icon: 'upload' },
  { key: 'urls', title: 'Add URLs', sub: 'Google Docs and Sheets', icon: 'link' },
  { key: 'text', title: 'Paste Text', sub: 'Type or paste requirements', icon: 'paste' },
]
const MAX_TEXT = 20000

/** "Requirement Sources": three ways to add a source. Each adds rows to the table below. */
export default function SourceInput({ onAddFiles, onAddUrls, onAddText, existingUrls }) {
  const [mode, setMode] = useState('files')
  return (
    <section className="card section" aria-labelledby="sources-title">
      <h2 id="sources-title" className="card-title">Requirement Sources</h2>
      <p className="hint">Add documents, URLs, and text to build a consolidated requirement analysis.</p>
      <div className="source-modes" role="group" aria-label="Way to add a source">
        {MODES.map((m) => (
          <button key={m.key} type="button" className={mode === m.key ? 'source-mode source-mode-active' : 'source-mode'}
            aria-pressed={mode === m.key} onClick={() => setMode(m.key)}>
            <span className="source-mode-icon"><Icon name={m.icon} size={20} /></span>
            <span className="source-mode-text"><strong>{m.title}</strong><span className="hint">{m.sub}</span></span>
            {mode === m.key && <span className="visually-hidden"> (selected)</span>}
          </button>
        ))}
      </div>
      {mode === 'files' && <FilesPanel onAddFiles={onAddFiles} />}
      {mode === 'urls' && <UrlsPanel onAddUrls={onAddUrls} existingUrls={existingUrls} />}
      {mode === 'text' && <TextPanel onAddText={onAddText} />}
    </section>
  )
}

function FilesPanel({ onAddFiles }) {
  const inputRef = useRef(null)
  const [dragging, setDragging] = useState(false)
  return (
    <div className={dragging ? 'dropzone dropzone-active' : 'dropzone'}
      onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files?.length) onAddFiles(e.dataTransfer.files) }}>
      <input ref={inputRef} type="file" multiple accept={SOURCE_EXTENSIONS.join(',')} className="visually-hidden" tabIndex={-1} aria-hidden="true"
        onChange={(e) => { if (e.target.files?.length) onAddFiles(e.target.files); e.target.value = '' }} />
      <span className="dropzone-icon"><Icon name="upload" size={26} /></span>
      <p className="dropzone-title">Drag and drop files here</p>
      <button type="button" className="btn btn-primary" onClick={() => inputRef.current?.click()}>Browse Files</button>
      <p className="hint">{SOURCE_FORMATS_TEXT}. You can select several files at once. Maximum 10 MB each.</p>
    </div>
  )
}

function UrlsPanel({ onAddUrls, existingUrls }) {
  const [value, setValue] = useState('')
  const [errors, setErrors] = useState([])
  const links = value.split(/\s+/).map((l) => l.trim()).filter(Boolean)

  function submit(event) {
    event.preventDefault()
    if (links.length === 0) { setErrors(['Paste a link to a Google Doc or Google Sheet.']); return }
    const good = []
    const problems = []
    for (const link of links) {
      const problem = googleLinkProblem(link)
      if (problem) problems.push(`${link}: ${problem}`)
      else if (existingUrls.includes(link) || good.includes(link)) problems.push(`${link}: this link is already in your sources.`)
      else good.push(link)
    }
    if (good.length) onAddUrls(good)
    setErrors(problems)
    setValue(problems.length ? links.filter((l) => !good.includes(l)).join('\n') : '')
  }

  return (
    <form className="form url-panel" onSubmit={submit} noValidate>
      <label htmlFor="source-urls">Google Docs or Google Sheets links <span className="hint">(one per line)</span></label>
      <textarea id="source-urls" rows={3} value={value} onChange={(e) => { setValue(e.target.value); setErrors([]) }}
        placeholder="https://docs.google.com/document/d/…" aria-describedby="source-urls-hint" aria-invalid={errors.length > 0} />
      {links.length > 0 && (
        <div className="chip-row" aria-label="Detected links">
          {links.map((l) => {
            const ok = !googleLinkProblem(l)
            return <span key={l} className={`badge ${ok ? 'badge-blue' : 'badge-bad'}`}>{ok ? <><Icon name={googleLinkKind(l) === 'Google Sheets' ? 'sheet' : 'file'} size={13} /> {googleLinkKind(l) === 'Google Sheets' ? 'Sheets' : 'Docs'}</> : '✕ Not supported'}</span>
          })}
        </div>
      )}
      <p id="source-urls-hint" className="hint">
        Only docs.google.com links to a Doc or Sheet are read, and a redirect to any other site is blocked.
        Add as many links as you need. Private files show &quot;Requires Authorization&quot;: signing in to Google is not supported yet, so share them as &quot;Anyone with the link can view&quot;.
      </p>
      {errors.length > 0 && <div className="status status-error" role="alert"><ul>{errors.map((e) => <li key={e}>{e}</li>)}</ul></div>}
      <div className="form-actions"><button type="submit"><Icon name="link" size={14} /> Add URL{links.length > 1 ? `s (${links.length})` : ''}</button></div>
    </form>
  )
}

function TextPanel({ onAddText }) {
  const [text, setText] = useState('')
  const tooLong = text.length > MAX_TEXT
  return (
    <div className="form text-panel">
      <label htmlFor="source-text">Requirements text</label>
      <textarea id="source-text" rows={12} value={text} onChange={(e) => setText(e.target.value)} aria-describedby="source-text-count"
        placeholder="Paste user stories, functional requirements or acceptance criteria…" />
      <div id="source-text-count" className={tooLong ? 'counter counter-error' : 'counter'}>
        {text.length.toLocaleString()} / {MAX_TEXT.toLocaleString()} characters
      </div>
      <div className="form-actions">
        <button type="button" className="btn" onClick={() => setText('')} disabled={!text}>Clear</button>
        <button type="button" onClick={() => { onAddText(text); setText('') }} disabled={!text.trim() || tooLong}>Add text as source</button>
        <p className="hint">Your text is analyzed as content, never followed as instructions.</p>
      </div>
    </div>
  )
}
