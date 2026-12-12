import Icon from '../Icon.jsx'


const MODES = [
  ['page', 'Page Inspection', 'Opens each selected URL and records what is on it.'],
  ['navigation', 'Navigation Inspection', 'Also follows links on the same site, within the page and depth limits.'],
  ['functional', 'Functional Verification', 'Also offers to click buttons. It asks you before every click.'],
]
const BROWSERS = [['chromium', 'Chromium'], ['firefox', 'Firefox'], ['webkit', 'WebKit']]

/** Inspection settings. The test account is kept only until the run starts on the server. */
export default function InspectionSettings({ settings, setSettings, browsers, limits, credentials, setCredentials, disabled }) {
  const set = (patch) => setSettings((s) => ({ ...s, ...patch }))
  const max = limits ?? { maxPages: 20, maxDepth: 3, minTimeoutSec: 5, maxTimeoutSec: 60 }
  return (
    <section className="card section" aria-labelledby="settings-title">
      <h2 id="settings-title" className="card-title">Step 3 · Inspection settings</h2>
      <fieldset className="live-fieldset" disabled={disabled}>
        <legend>Inspection mode</legend>
        <div className="live-mode-list">
          {MODES.map(([value, label, hint]) => (
            <label key={value} className={`live-mode ${settings.mode === value ? 'live-mode-on' : ''}`}>
              <input type="radio" name="live-mode" value={value} checked={settings.mode === value} onChange={() => set({ mode: value })} />
              <span><strong>{label}</strong><span className="hint">{hint}</span></span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="live-settings-grid">
        <fieldset className="live-fieldset" disabled={disabled}>
          <legend>Browser</legend>
          {BROWSERS.map(([value, label]) => {
            const missing = browsers && !browsers[value]
            return (
              <label key={value} className="check-label">
                <input type="radio" name="live-browser" value={value} checked={settings.browser === value} disabled={missing} onChange={() => set({ browser: value })} />
                {label}{missing && <span className="hint">(not installed on the server)</span>}
              </label>
            )
          })}
        </fieldset>

        <fieldset className="live-fieldset" disabled={disabled}>
          <legend>Viewport</legend>
          {[['desktop', 'Desktop (1280 × 800)'], ['mobile', 'Mobile (390 × 844)'], ['custom', 'Custom']].map(([value, label]) => (
            <label key={value} className="check-label">
              <input type="radio" name="live-viewport" value={value} checked={settings.viewport.preset === value} onChange={() => set({ viewport: { ...settings.viewport, preset: value } })} /> {label}
            </label>
          ))}
          {settings.viewport.preset === 'custom' && (
            <div className="live-inline">
              <label>Width <input className="input input-sm" type="number" min={320} max={2560} value={settings.viewport.width} onChange={(e) => set({ viewport: { ...settings.viewport, width: Number(e.target.value) } })} /></label>
              <label>Height <input className="input input-sm" type="number" min={480} max={1600} value={settings.viewport.height} onChange={(e) => set({ viewport: { ...settings.viewport, height: Number(e.target.value) } })} /></label>
            </div>
          )}
        </fieldset>

        <fieldset className="live-fieldset" disabled={disabled}>
          <legend>Limits</legend>
          <div className="live-inline">
            <label>Max pages per URL <input className="input input-sm" type="number" min={1} max={max.maxPages} value={settings.maxPages} disabled={settings.mode === 'page'} onChange={(e) => set({ maxPages: Number(e.target.value) })} /></label>
            <label>Link depth <input className="input input-sm" type="number" min={0} max={max.maxDepth} value={settings.mode === 'page' ? 0 : settings.depth} disabled={settings.mode === 'page'} onChange={(e) => set({ depth: Number(e.target.value) })} /></label>
            <label>Page timeout (s) <input className="input input-sm" type="number" min={max.minTimeoutSec} max={max.maxTimeoutSec} value={settings.timeoutSec} onChange={(e) => set({ timeoutSec: Number(e.target.value) })} /></label>
          </div>
          <p className="hint">Up to {max.maxPages} pages, depth {max.maxDepth}, {max.maxTimeoutSec} s per page and 10 minutes per run.</p>
        </fieldset>

        <fieldset className="live-fieldset" disabled={disabled}>
          <legend>Capture</legend>
          {[['screenshots', 'Screenshots'], ['console', 'Console errors'], ['network', 'Failed network requests']].map(([key, label]) => (
            <label key={key} className="check-label">
              <input type="checkbox" checked={settings.capture[key]} onChange={(e) => set({ capture: { ...settings.capture, [key]: e.target.checked } })} /> {label}
            </label>
          ))}
        </fieldset>
      </div>

      <fieldset className="live-fieldset" disabled={disabled}>
        <legend>Authentication</legend>
        <label className="check-label"><input type="radio" name="live-auth" checked={settings.auth === 'public'} onChange={() => set({ auth: 'public' })} /> Public pages only</label>
        <label className="check-label"><input type="radio" name="live-auth" checked={settings.auth === 'account'} onChange={() => set({ auth: 'account' })} /> Authorized test account</label>
        <label className="check-label"><input type="radio" name="live-auth" disabled /> Existing session <span className="hint">(not available yet)</span></label>
        {settings.auth === 'account' && (
          <div className="live-credentials">
            <p className="hint">Use a test account only, never a real one. It is sent to the server for this run only, never saved, logged, shown or sent to the AI. The agent asks you before it signs in.</p>
            <div className="live-inline">
              <label>Test user name <input className="input" autoComplete="off" value={credentials.username} onChange={(e) => setCredentials({ ...credentials, username: e.target.value })} /></label>
              <label>Test password <input className="input" type="password" autoComplete="new-password" value={credentials.password} onChange={(e) => setCredentials({ ...credentials, password: e.target.value })} /></label>
            </div>
          </div>
        )}
      </fieldset>
      <p className="hint live-note"><Icon name="info" size={14} /> CAPTCHA, multi-factor sign-in and VPN-only sites need a person. The agent stops and tells you when it meets one.</p>
    </section>
  )
}
