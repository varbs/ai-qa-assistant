import { createContext } from 'react'

// Lets the Automation Assessment tab hide the input panel so results use the full width.
// { inputHidden, setInputHidden }. Outside the Requirement Analyzer it does nothing.
export const AnalyzerLayout = createContext({ inputHidden: false, setInputHidden: () => {} })

// A stable key per result object, so a new analysis starts with a fresh results view.
const keys = new WeakMap()
let next = 0
export function resultKey(result) {
  if (!result) return 'none'
  if (!keys.has(result)) keys.set(result, `r${++next}`)
  return keys.get(result)
}
