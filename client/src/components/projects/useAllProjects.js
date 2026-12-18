import { useEffect, useState } from 'react'
import { allProjects } from '../../utils/projectStore.js'
import { useProject } from './projectContext.js'

/** All projects (archived too), reloaded when the selector's list changes. byId maps id to project. */
export function useAllProjects() {
  const { projects: selectable } = useProject()
  const [list, setList] = useState([])
  useEffect(() => {
    let live = true
    allProjects().then((all) => { if (live) setList(all) }).catch(() => { if (live) setList([]) })
    return () => { live = false }
  }, [selectable])
  return { list, byId: Object.fromEntries(list.map((p) => [p.id, p])) }
}
