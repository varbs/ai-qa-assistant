import { useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { ACCEPT_ATTRIBUTE, formatBytes } from '../../utils/documentFormat.js'

/**
 * Drag-and-drop area plus the uploaded file's card.
 * The parent owns the upload; this component only shows it and reports the chosen file.
 */
// accept, title and formats let another screen take other file types (the Reviewer takes CSV, XLSX and JSON too).
export default function DocumentUpload({
  status, file, progress, document, error, onChoose, onRetry, onRemove,
  accept = ACCEPT_ATTRIBUTE, title = 'Drag and drop your requirement document here.', formats = 'PDF, DOCX, TXT or Markdown',
}) {
  const inputRef = useRef(null)
  const [dragging, setDragging] = useState(false)
  const busy = status === 'uploading' || status === 'extracting'

  function browse() {
    inputRef.current?.click()
  }

  function handleFiles(files) {
    if (files?.length) onChoose(files[0])
  }

  const fileInput = (
    <input
      ref={inputRef}
      type="file"
      accept={accept}
      className="visually-hidden"
      tabIndex={-1}
      aria-hidden="true"
      onChange={(e) => {
        handleFiles(e.target.files)
        e.target.value = '' // lets you choose the same file again
      }}
    />
  )

  if (!file) {
    return (
      <div
        className={dragging ? 'dropzone dropzone-active' : 'dropzone'}
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); handleFiles(e.dataTransfer.files) }}
      >
        {fileInput}
        <span className="dropzone-icon"><Icon name="upload" size={26} /></span>
        <p className="dropzone-title">{title}</p>
        <button type="button" className="btn btn-primary" onClick={browse}>Browse Files</button>
        <p className="hint">{formats} · Maximum 10 MB</p>
      </div>
    )
  }

  const statusText = {
    uploading: `Uploading ${progress}%`,
    extracting: 'Extracting text and structure…',
    extracted: 'Text extracted',
    'upload-error': 'Could not read this file',
  }[status] ?? 'Text extracted'

  return (
    <div className="file-card" aria-busy={busy}>
      {fileInput}
      <div className="file-card-row">
        <span className="file-icon"><Icon name="file" size={22} /></span>
        <div className="file-card-info">
          <strong className="file-name">{file.name}</strong>
          <span className="hint">
            {document?.formatLabel ?? (file.name.split('.').pop() || '').toUpperCase()} · {formatBytes(file.size)}
          </span>
        </div>
        <span
          className={`badge ${status === 'upload-error' ? 'badge-bad' : busy ? 'badge-blue' : 'badge-good'}`}
          role="status"
        >
          {statusText}
        </span>
      </div>

      {busy && (
        <div className="progress" role="progressbar" aria-label="Upload progress"
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={status === 'extracting' ? undefined : progress}>
          <span className={status === 'extracting' ? 'progress-bar progress-indeterminate' : 'progress-bar'}
            style={{ width: status === 'extracting' ? undefined : `${progress}%` }} />
        </div>
      )}

      {status === 'upload-error' && <p className="status status-error" role="alert">{error}</p>}

      <div className="file-card-actions">
        {status === 'upload-error' && onRetry && (
          <button type="button" className="btn" onClick={onRetry}>Try again</button>
        )}
        <button type="button" className="btn" onClick={browse} disabled={busy}>Replace file</button>
        <button type="button" className="btn" onClick={onRemove}>{busy ? 'Cancel' : 'Remove'}</button>
      </div>
    </div>
  )
}
