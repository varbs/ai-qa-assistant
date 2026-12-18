import { createContext, useContext } from 'react'

/**
 * The project the QA tools work in, shared by every page.
 * { projects, current, currentId, status: 'loading'|'ready'|'error', error, select(id), requestSelect(id) (asks first
 * when tools hold open work), refresh(), registerWork(key, open), workspace (changes on every switch) }
 */
export const ProjectContext = createContext({
  projects: [], current: null, currentId: null, status: 'ready', error: '',
  select: async () => null, requestSelect: async () => true, refresh: async () => null, registerWork: () => {}, hasOpenWork: () => false, workspace: 0,
})

export const useProject = () => useContext(ProjectContext)
