import Icon from '../Icon.jsx'
import { APP_TYPES, COLORS, ENVIRONMENTS, ICONS, PLATFORMS, PROJECT_LIMITS, PROJECT_STATUSES } from '../../utils/projectStore.js'
import { ENV_NOTE, FIELD_LABEL, FIELD_ORDER, ICON_LABEL, PROJECT_COLOR, fieldId } from '../../utils/projectView.js'

/** Lists every problem with a link to its field. Focus moves here when you submit with errors. */
export function ErrorSummary({ errors, prefix, summaryRef, intro }) {
  const keys = FIELD_ORDER.filter((k) => errors[k])
  if (!keys.length) return null
  return (
    <div ref={summaryRef} className="status status-error error-summary" role="alert" tabIndex={-1}>
      <strong>{keys.length === 1 ? '1 problem needs attention' : `${keys.length} problems need attention`}</strong>
      <p>{intro}</p>
      <ul>
        {keys.map((k) => <li key={k}><a href={`#${fieldId(prefix, k)}`} onClick={(e) => { e.preventDefault(); document.getElementById(fieldId(prefix, k))?.focus() }}>{FIELD_LABEL[k]}: {errors[k]}</a></li>)}
      </ul>
    </div>
  )
}

function FieldError({ id, message }) {
  return message ? <span id={id} className="field-error"><span aria-hidden="true">✕ </span>{message}</span> : null
}

/** General information: name, description, type, status and platforms. */
export function GeneralFields({ value, onChange, errors, prefix, disabled }) {
  const set = (patch) => onChange({ ...value, ...patch })
  const id = (f) => fieldId(prefix, f)
  const err = (f) => (errors[f] ? { 'aria-invalid': true, 'aria-describedby': `${id(f)}-error` } : {})
  const togglePlatform = (p) => set({ platforms: value.platforms.includes(p) ? value.platforms.filter((x) => x !== p) : PLATFORMS.filter((x) => x === p || value.platforms.includes(x)) })
  return (
    <div className="project-fields">
      <div className="field project-field-wide">
        <label htmlFor={id('name')}>Project Name <span aria-hidden="true">*</span><span className="visually-hidden"> (required)</span></label>
        <input id={id('name')} className="input" value={value.name} maxLength={PROJECT_LIMITS.nameLength + 20} required disabled={disabled}
          onChange={(e) => set({ name: e.target.value })} {...err('name')} autoComplete="off" />
        <span className="hint">{value.name.trim().length}/{PROJECT_LIMITS.nameLength} characters</span>
        <FieldError id={`${id('name')}-error`} message={errors.name} />
      </div>
      <div className="field project-field-wide">
        <label htmlFor={id('description')}>Project Description</label>
        <textarea id={id('description')} className="input" rows={3} value={value.description} maxLength={PROJECT_LIMITS.descriptionLength} disabled={disabled}
          onChange={(e) => set({ description: e.target.value })} {...err('description')} />
        <FieldError id={`${id('description')}-error`} message={errors.description} />
      </div>
      <div className="field">
        <label htmlFor={id('applicationType')}>Application Type</label>
        <select id={id('applicationType')} className="input" value={value.applicationType} disabled={disabled} onChange={(e) => set({ applicationType: e.target.value })} {...err('applicationType')}>
          {APP_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <FieldError id={`${id('applicationType')}-error`} message={errors.applicationType} />
      </div>
      <div className="field">
        <label htmlFor={id('status')}>Project Status</label>
        <select id={id('status')} className="input" value={value.status} disabled={disabled} onChange={(e) => set({ status: e.target.value })} {...err('status')}>
          {PROJECT_STATUSES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>
      <fieldset className="field project-field-wide project-platforms" aria-describedby={errors.platforms ? `${id('platforms')}-error` : undefined} aria-invalid={errors.platforms ? true : undefined}>
        <legend>Platform <span className="hint">(select all that apply)</span></legend>
        <div className="chip-row">
          {PLATFORMS.map((p, i) => (
            <label key={p} className={`chip ${value.platforms.includes(p) ? 'chip-on' : ''}`}>
              <input id={i === 0 ? id('platforms') : undefined} type="checkbox" className="visually-hidden-input" checked={value.platforms.includes(p)} disabled={disabled} onChange={() => togglePlatform(p)} />
              <span aria-hidden="true">{value.platforms.includes(p) ? '✓' : '+'}</span> {p}
            </label>
          ))}
        </div>
        <FieldError id={`${id('platforms')}-error`} message={errors.platforms} />
      </fieldset>
    </div>
  )
}

/** Development, staging and production URLs. Saved only; nothing opens them. */
export function EnvironmentFields({ value, onChange, errors, prefix, disabled }) {
  const id = (f) => fieldId(prefix, f)
  return (
    <div className="project-fields">
      {ENVIRONMENTS.map(({ key, label }) => {
        const f = `environments.${key}`
        return (
          <div key={key} className="field project-field-wide">
            <label htmlFor={id(f)}>{label} URL {key === 'production' && <span className="badge badge-warn">Live users</span>}</label>
            <input id={id(f)} className="input" type="url" inputMode="url" placeholder="https://" value={value.environments[key]} disabled={disabled}
              onChange={(e) => onChange({ ...value, environments: { ...value.environments, [key]: e.target.value } })}
              aria-invalid={errors[f] ? true : undefined} aria-describedby={errors[f] ? `${id(f)}-error` : undefined} autoComplete="off" spellCheck={false} />
            <FieldError id={`${id(f)}-error`} message={errors[f]} />
          </div>
        )
      })}
      <p className="hint project-field-wide"><Icon name="info" size={14} /> {ENV_NOTE}</p>
    </div>
  )
}

/** Icon and color. Each choice has a name, so color is never the only difference. */
export function AppearanceFields({ value, onChange, prefix, disabled }) {
  return (
    <div className="project-fields">
      <fieldset className="field project-field-wide">
        <legend>Project icon</legend>
        <div className="project-swatches">
          {ICONS.map((icon) => (
            <label key={icon} className={`project-swatch ${value.icon === icon ? 'is-on' : ''}`} title={ICON_LABEL[icon]}>
              <input type="radio" name={`${prefix}-icon`} className="visually-hidden-input" value={icon} checked={value.icon === icon} disabled={disabled} onChange={() => onChange({ ...value, icon })} />
              <Icon name={icon} size={18} /><span className="visually-hidden">{ICON_LABEL[icon]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="field project-field-wide">
        <legend>Project color</legend>
        <div className="project-swatches">
          {COLORS.map((c) => (
            <label key={c} className={`project-swatch project-color ${value.color === c ? 'is-on' : ''}`} title={PROJECT_COLOR[c].label} style={{ '--swatch': PROJECT_COLOR[c].fg }}>
              <input type="radio" name={`${prefix}-color`} className="visually-hidden-input" value={c} checked={value.color === c} disabled={disabled} onChange={() => onChange({ ...value, color: c })} />
              <span aria-hidden="true">{value.color === c ? '✓' : ''}</span><span className="visually-hidden">{PROJECT_COLOR[c].label}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  )
}
