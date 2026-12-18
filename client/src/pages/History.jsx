import { useState } from 'react'
import Tabs from '../components/Tabs.jsx'
import HistoryList from '../components/history/HistoryList.jsx'
import ActivityDetail from '../components/history/ActivityDetail.jsx'
import VersionHistory from '../components/history/VersionHistory.jsx'
import TagManager from '../components/history/TagManager.jsx'
import BugImport from '../components/history/BugImport.jsx'
import { DeleteDialog, Toasts } from '../components/history/parts.jsx'
import { useToasts } from '../components/history/useToasts.js'
import { download } from '../utils/clipboard.js'
import { fileName } from '../utils/exporters.js'
import {
  archiveActivities, deleteActivities, duplicateActivity, exportActivities, getActivity, restoreActivities,
  restoreVersion, updateActivity,
} from '../utils/historyStore.js'

const VIEWS = [
  { key: 'active', label: 'Activities' },
  { key: 'favorites', label: 'Favorites' },
  { key: 'archived', label: 'Archive' },
  { key: 'tags', label: 'Tags' },
]

/**
 * History: every saved activity in this browser.
 * onContinue(activity, version) reopens the module with the saved inputs; onRerun runs it again
 * through the module's own logic (and, for URLs, the same SSRF checks). onStartModule opens a module.
 */
export default function History({ onContinue, onRerun, onStartModule, screen, onScreen }) {
  const [view, setView] = useState('active')
  const [reloadKey, setReloadKey] = useState(0)
  const [busy, setBusy] = useState(false)
  const [toDelete, setToDelete] = useState(null)
  const { toasts, push, dismiss } = useToasts()
  const reload = () => setReloadKey((n) => n + 1)
  const go = (next) => { onScreen(next); window.scrollTo?.({ top: 0 }) }

  // Runs one change at a time, so a double click cannot run it twice.
  async function run(work, message, { undo } = {}) {
    if (busy) return false
    setBusy(true)
    try {
      const out = await work()
      if (message) push(typeof message === 'function' ? message(out) : message, 'success', undo)
      reload()
      return out ?? true
    } catch (err) {
      push(err.message || 'Something went wrong. Try again.', 'error')
      return false
    } finally {
      setBusy(false)
    }
  }

  const plural = (n, word) => `${n} ${n === 1 ? word : word === 'activity' ? 'activities' : `${word}s`}`
  const actions = {
    open: (id) => go({ name: 'detail', id }),
    back: () => go({ name: 'list' }),
    versions: (id) => go({ name: 'versions', id }),
    openVersion: (id, version) => go({ name: 'detail', id, version }),
    toggleFavorite: (a) => run(() => updateActivity(a.id, { favorite: !a.favorite }), a.favorite ? 'Removed from favorites.' : 'Added to favorites.'),
    update: (id, changes) => run(() => updateActivity(id, changes), 'Details saved.'),
    duplicate: (id) => run(() => duplicateActivity(id), ({ activity }) => `Duplicated as "${activity.title}".`).then((out) => { if (out?.activity) go({ name: 'detail', id: out.activity.id }) }),
    archive: (ids) => run(() => archiveActivities(ids), (n) => `${plural(n, 'activity')} archived.`, { undo: { label: 'Undo', onSelect: () => run(() => restoreActivities(ids), 'Restored.') } }),
    restore: (ids) => run(() => restoreActivities(ids), (n) => `${plural(n, 'activity')} restored.`),
    exportItems: (ids, format) => run(async () => {
      const text = await exportActivities(ids, format)
      download(fileName('qa-history', format), text, format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json')
      return ids.length
    }, (n) => `Exported ${plural(n, 'activity')} as ${format.toUpperCase()}.`),
    remove: (activities) => setToDelete(activities),
    removeIds: async (ids) => {
      const found = []
      for (const id of ids) { try { found.push((await getActivity(id)).activity) } catch { /* already gone */ } }
      setToDelete(found)
      return false
    },
    restoreVersion: (id, version) => run(() => restoreVersion(id, version.id), ({ version: v }) => `Version ${version.versionNumber} restored as version ${v.versionNumber}.`),
    continueEditing: async (id, version) => {
      try {
        const data = await getActivity(id)
        onContinue(data.activity, version ?? data.version)
      } catch (err) { push(err.message, 'error') }
    },
    rerun: async (id, version) => {
      try {
        const data = await getActivity(id)
        onRerun(data.activity, version ?? data.version)
      } catch (err) { push(err.message, 'error') }
    },
  }

  async function confirmDelete() {
    const ids = toDelete.map((a) => a.id)
    const out = await run(() => deleteActivities(ids), (r) => `Deleted ${plural(r.activities, 'activity')} and ${plural(r.versions, 'version')}.`)
    setToDelete(null)
    if (out && screen.name !== 'list' && ids.includes(screen.id)) go({ name: 'list' })
  }

  return (
    <section className="page history-page">
      <div className="page-head">
        <div>
          <h1 id="history-heading" tabIndex={-1}>History</h1>
          <p className="hint">Your saved analyses, test cases, reviews, bug reports and URL inspections. History is kept in this browser only.</p>
        </div>
      </div>

      {screen.name === 'list' && (
        <>
          <BugImport onDone={reload} notify={push} />
          <Tabs idPrefix="history" variant="line" tabs={VIEWS} value={view} onChange={setView} label="History views" />
          <div id={`history-panel-${view}`} role="tabpanel" aria-labelledby={`history-tab-${view}`}>
            {view === 'tags'
              ? <TagManager reloadKey={reloadKey} onChanged={reload} notify={push} />
              : <HistoryList key={`${view}-${JSON.stringify(screen.filters ?? {})}`} view={view} actions={actions} reloadKey={reloadKey} busy={busy} onStartModule={onStartModule} initialFilters={screen.filters} />}
          </div>
        </>
      )}
      {screen.name === 'detail' && <ActivityDetail key={`${screen.id}-${screen.version?.id ?? 'current'}`} id={screen.id} version={screen.version} actions={actions} reloadKey={reloadKey} busy={busy} />}
      {screen.name === 'versions' && <VersionHistory id={screen.id} actions={actions} reloadKey={reloadKey} busy={busy} />}

      {toDelete && toDelete.length > 0 && <DeleteDialog activities={toDelete} busy={busy} onCancel={() => setToDelete(null)} onConfirm={confirmDelete} />}
      <Toasts toasts={toasts} onDismiss={dismiss} />
    </section>
  )
}
