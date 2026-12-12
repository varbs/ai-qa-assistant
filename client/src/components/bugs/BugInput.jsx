import { useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import Origin from './Origin.jsx'
import { PLATFORMS, ENV_FIELDS, MAX_FILES, formatBytes } from '../../utils/bugReport.js'

const MAX_DESCRIPTION = 10000

/**
 * "Bug Information": description, attachments, platform, environment, preconditions and steps.
 * files: [{ id, file, name, size, kind, url? }]. Problems with picked files are shown, not added.
 */
export default function BugInput({ input, onChange, files, onAddFiles, onRemoveFile, fileProblems, onAnalyze, analyzing }) {
  const [dragging, setDragging] = useState(false)
  const picker = useRef(null)
  const set = (key, value) => onChange({ ...input, [key]: value })
  const tooLong = input.description.length > MAX_DESCRIPTION
  const canAnalyze = input.description.trim() !== '' && !tooLong && !analyzing

  function drop(event) {
    event.preventDefault()
    setDragging(false)
    if (event.dataTransfer?.files?.length) onAddFiles([...event.dataTransfer.files])
  }

  return (
    <form className="card bug-input" aria-labelledby="bug-info-title" onSubmit={(e) => { e.preventDefault(); if (canAnalyze) onAnalyze() }}>
      <div className="section-head">
        <h2 className="card-title" id="bug-info-title">Bug Information</h2>
        <Origin from="input" />
      </div>

      <div className="field">
        <label htmlFor="bug-description-input">Describe the Bug</label>
        <textarea id="bug-description-input" className="input" rows={6} value={input.description}
          onChange={(e) => set('description', e.target.value)}
          placeholder="Describe what happened, what you expected, and what you observed..." aria-describedby="bug-description-count" />
        <div id="bug-description-count" className={tooLong ? 'counter counter-error' : 'counter'}>{input.description.length} / {MAX_DESCRIPTION}</div>
      </div>

      <div className="field">
        <span className="field-label" id="bug-files-label">Screenshots and attachments</span>
        <div className={dragging ? 'dropzone dropzone-sm dropzone-active' : 'dropzone dropzone-sm'}
          onDragOver={(e) => { e.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={drop}>
          <span className="dropzone-icon" aria-hidden="true"><Icon name="upload" /></span>
          <p className="dropzone-title">Drag and drop screenshots here, or{' '}
            <button type="button" className="link-btn" onClick={() => picker.current?.click()} aria-describedby="bug-files-hint">browse</button>
          </p>
          <p className="hint" id="bug-files-hint">PNG, JPG, JPEG or PDF. Up to {MAX_FILES} files, 5 MB each. Files are only sent for this analysis and never stored.</p>
          <input ref={picker} type="file" multiple hidden accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf"
            onChange={(e) => { onAddFiles([...e.target.files]); e.target.value = '' }} />
        </div>
        {fileProblems.length > 0 && (
          <ul className="file-problems" role="alert">
            {fileProblems.map((p) => <li key={p.name + p.problem}><span aria-hidden="true">✕</span> <strong>{p.name}</strong>: {p.problem}</li>)}
          </ul>
        )}
        {files.length > 0 && (
          <ul className="attach-list" aria-labelledby="bug-files-label">
            {files.map((f) => (
              <li key={f.id} className="attach-item">
                <Icon name={f.kind === 'pdf' ? 'file' : 'paste'} />
                <span className="attach-name">{f.name}</span>
                <span className="meta">{formatBytes(f.size)}</span>
                <span className="badge badge-good"><span aria-hidden="true">✓</span> Checked</span>
                <button type="button" className="icon-btn" aria-label={`Remove ${f.name}`} onClick={() => onRemoveFile(f.id)}><Icon name="close" size={16} /></button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <fieldset className="chip-field">
        <legend>Platform</legend>
        <div className="chip-row" role="radiogroup" aria-label="Platform">
          {PLATFORMS.map((p) => (
            <label key={p} className={input.platform === p ? 'chip chip-on' : 'chip'}>
              <input type="radio" className="visually-hidden" name="bug-platform" value={p} checked={input.platform === p}
                onChange={() => set('platform', p)} onClick={() => { if (input.platform === p) set('platform', '') }} />
              {input.platform === p && <span aria-hidden="true">✓</span>}{p}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="chip-field env-grid">
        <legend>Environment</legend>
        {ENV_FIELDS.map((f) => (
          <div className="field" key={f.key}>
            <label htmlFor={`bug-env-${f.key}`}>{f.label}</label>
            <input id={`bug-env-${f.key}`} className="input" value={input.environment[f.key]} maxLength={200} placeholder={f.placeholder}
              onChange={(e) => onChange({ ...input, environment: { ...input.environment, [f.key]: e.target.value } })} />
          </div>
        ))}
      </fieldset>

      <div className="field">
        <label htmlFor="bug-preconditions-input">Preconditions (optional)</label>
        <textarea id="bug-preconditions-input" className="input" rows={2} maxLength={4000} value={input.preconditions}
          onChange={(e) => set('preconditions', e.target.value)} placeholder="One per line, such as: A registered account exists." />
      </div>
      <div className="field">
        <label htmlFor="bug-steps-input">Steps to reproduce (optional)</label>
        <textarea id="bug-steps-input" className="input" rows={4} maxLength={4000} value={input.steps}
          onChange={(e) => set('steps', e.target.value)} placeholder={'One step per line\n1. Open the login page\n2. ...'} />
      </div>

      <button type="submit" className="btn btn-primary btn-lg" disabled={!canAnalyze} aria-describedby="bug-analyze-reason">
        <Icon name="sparkle" /> {analyzing ? 'Analyzing…' : 'Analyze Bug with AI'}
      </button>
      <p className="hint" id="bug-analyze-reason">
        {input.description.trim() === '' ? 'Describe the bug to start.' : tooLong ? 'The description is too long.' : `One AI call${files.length ? ` with ${files.length} attachment${files.length === 1 ? '' : 's'}` : ''}. The AI uses only what you give it.`}
      </p>
    </form>
  )
}
