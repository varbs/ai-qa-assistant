import { useEffect, useId, useRef, useState } from 'react'
import { saveActivity } from '../../utils/historyStore.js'
import { useProject } from '../projects/projectContext.js'

/**
 * Connects one module page to History.
 * save(data, marker, key) adds a version to this page's activity, or starts one. marker is the
 * value that was saved (for example the cases array), so a page can tell when there are unsaved edits.
 * key names what the activity is about (for example the requirement text): when it changes,
 * the save starts a new activity instead of adding a version to the old one.
 * adopt() continues an activity opened from History. reset() makes the next save a new activity.
 * A History failure never blocks the module: it is shown next to the result with a retry.
 * New activities go to the current project. With no project chosen nothing is saved: the bar
 * asks you to choose one, and Retry saves to it.
 */
export function useHistoryRecord(module) {
  const { currentId, registerWork } = useProject()
  const workKey = useId()
  const lastRef = useRef(null)
  const chainRef = useRef(Promise.resolve(null))
  // gen changes when the page opens another activity or starts over, so older saves still in flight
  // do not decide where the next save goes.
  const [record, setRecord] = useState({ gen: 0, activityId: null, versionNumber: 0, marker: undefined, key: undefined, opened: false })
  const [state, setState] = useState({ saving: false, error: '' })

  // Tells the project switcher that this page holds open work.
  const open = record.activityId !== null || state.saving || Boolean(state.error)
  useEffect(() => { registerWork(`${module}:${workKey}`, open) }, [registerWork, module, workKey, open])
  useEffect(() => () => registerWork(`${module}:${workKey}`, false), [registerWork, module, workKey])

  // Saves run one after another, so two quick saves (an inspection, then its comparison) go to
  // the same activity instead of starting two.
  // sameActivity: add a version even though the key changes (for example after applying approved edits).
  function save(data, marker, key = record.key, { sameActivity = false } = {}) {
    lastRef.current = { data, marker, key, sameActivity }
    const base = record
    setState({ saving: true, error: '' })
    const run = chainRef.current.then(async (last) => {
      const current = last && last.gen === base.gen ? last : base
      const same = current.activityId && (sameActivity || key === current.key)
      if (!same && !currentId) {
        setState({ saving: false, error: 'Not saved to History: no project is selected. Choose or create a project, then select Retry.' })
        return last
      }
      try {
        const { activity, version } = await saveActivity(same ? current.activityId : null, { module, projectId: currentId, ...data })
        setRecord((r) => (r.gen === base.gen ? { ...r, activityId: activity.id, versionNumber: version.versionNumber, marker, key, opened: false } : r))
        setState({ saving: false, error: '' })
        return { gen: base.gen, activityId: activity.id, key }
      } catch (err) {
        setState({ saving: false, error: `Not saved to History: ${err.message}` })
        return last
      }
    })
    chainRef.current = run
    return run
  }

  return {
    ...record,
    ...state,
    save,
    retry: () => lastRef.current && save(lastRef.current.data, lastRef.current.marker, lastRef.current.key, { sameActivity: lastRef.current.sameActivity }),
    /** True when saving with this key would add a version (not start a new activity). */
    continues: (key) => Boolean(record.activityId) && key === record.key,
    isDirty: (marker) => record.activityId !== null && marker !== record.marker,
    adopt(activity, version, marker, key) {
      setRecord((r) => ({ gen: r.gen + 1, activityId: activity.id, versionNumber: version?.versionNumber ?? activity.versionCount, marker, key, opened: true }))
      setState({ saving: false, error: '' })
    },
    reset() {
      setRecord((r) => ({ gen: r.gen + 1, activityId: null, versionNumber: 0, marker: undefined, key: undefined, opened: false }))
      setState({ saving: false, error: '' })
    },
  }
}

/** A short title from the first words of a text. */
export function titleFrom(...texts) {
  const text = texts.map((t) => String(t ?? '').trim()).find(Boolean) ?? ''
  const line = text.split('\n')[0].trim()
  return line.length > 80 ? `${line.slice(0, 77)}…` : line || 'Untitled'
}

/** What History keeps of a requirement source: its name, type and extracted text, never the file itself. */
export function sourceSnapshot(s) {
  return { id: s.id, kind: s.kind, name: s.name, url: s.url, typeLabel: s.typeLabel, sizeBytes: s.sizeBytes, use: s.use, document: s.document, characters: s.document?.stats?.characters }
}
