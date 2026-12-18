import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ProjectContext } from './projectContext.js'
import { Modal } from '../history/parts.jsx'
import { resolveCurrentProject, selectableProjects, setCurrentProjectId } from '../../utils/projectStore.js'

/**
 * Loads the projects you can choose and the current project (kept per user in this browser).
 * A current project that was archived or deleted is cleared, so no tool saves to it.
 * workspace changes when you switch projects; pages keyed by it start fresh in the new project.
 */
export default function ProjectProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', projects: [], current: null, error: '' })
  const [workspace, setWorkspace] = useState(0)
  const work = useRef(new Map())
  const currentRef = useRef(null)

  const refresh = useCallback(async () => {
    try {
      const [projects, current] = await Promise.all([selectableProjects(), resolveCurrentProject()])
      setState({ status: 'ready', projects, current, error: '' })
      currentRef.current = current
      return current
    } catch (err) {
      setState((s) => ({ ...s, status: 'error', error: err.message }))
      return null
    }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  const select = useCallback(async (id) => {
    const before = currentRef.current?.id ?? null
    setCurrentProjectId(id)
    const current = await refresh()
    if ((current?.id ?? null) !== before) setWorkspace((n) => n + 1)
    return current
  }, [refresh])

  // Pages tell the provider whether they hold open work, so switching can warn first.
  const registerWork = useCallback((key, open) => {
    if (open) work.current.set(key, true)
    else work.current.delete(key)
  }, [])
  const hasOpenWork = useCallback(() => work.current.size > 0, [])

  // Switching closes the open work in the QA tools (it is already saved in History), so ask first.
  const [pending, setPending] = useState(null) // { id, name, resolve }
  const projectsRef = useRef([])
  projectsRef.current = state.projects
  const requestSelect = useCallback((id, { force = false } = {}) => new Promise((resolve) => {
    if ((id ?? null) === (currentRef.current?.id ?? null)) { resolve(true); return }
    if (!force && work.current.size > 0) {
      setPending({ id, name: projectsRef.current.find((p) => p.id === id)?.name ?? 'the other project', resolve })
      return
    }
    work.current.clear()
    select(id).then(() => resolve(true))
  }), [select])

  function answer(yes) {
    const p = pending
    setPending(null)
    if (!yes) { p.resolve(false); return }
    work.current.clear()
    select(p.id).then(() => p.resolve(true))
  }

  const value = useMemo(() => ({
    ...state, currentId: state.current?.id ?? null, select, requestSelect, refresh, registerWork, hasOpenWork, workspace,
  }), [state, select, requestSelect, refresh, registerWork, hasOpenWork, workspace])

  return (
    <ProjectContext.Provider value={value}>
      {children}
      {pending && (
        <Modal title="Switch project?" narrow onClose={() => answer(false)}
          actions={<>
            <button type="button" className="btn" onClick={() => answer(false)}>Stay here</button>
            <button type="button" className="btn btn-primary" onClick={() => answer(true)}>Switch to <bdi>{pending.name}</bdi></button>
          </>}>
          <p>The QA tools have open results{state.current ? <> in <strong><bdi>{state.current.name}</bdi></strong></> : ''}. Switching closes them so every tool works on <strong><bdi>{pending.name}</bdi></strong>.</p>
          <p className="hint">Saved results stay in History. Edits you have not saved are lost.</p>
        </Modal>
      )}
    </ProjectContext.Provider>
  )
}
