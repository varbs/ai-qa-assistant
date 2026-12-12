// Compares two saved snapshots and lists what was Added, Modified and Removed.
// Lists of objects that have an "id" are matched by id, so reordering is not a change.

const MAX_CHANGES = 500

function label(path) {
  return path.join(' › ')
}

// One line for a whole listed item: "FR-2: Reset password".
function summary(item) {
  const text = item.title ?? item.name ?? item.text ?? item.scenario ?? item.statement ?? item.description ?? item.url
  return text ? `${item.id}: ${text}` : String(item.id)
}

function flatten(value, path, out, items) {
  if (Array.isArray(value)) {
    const keyed = value.length > 0 && value.every((v) => v && typeof v === 'object' && !Array.isArray(v) && (typeof v.id === 'string' || typeof v.id === 'number'))
    if (keyed) {
      for (const item of value) {
        items?.set(label([...path, String(item.id)]), summary(item))
        flatten(item, [...path, String(item.id)], out, items)
      }
    } else if (value.every((v) => v === null || typeof v !== 'object')) {
      // A list of plain values: each value is an item, so adding one tag is one change.
      for (const v of value) out.set(label([...path, String(v)]), { path: [...path, String(v)], value: v, item: true })
      if (value.length === 0) out.set(label(path), { path, value: '(empty)' })
    } else {
      value.forEach((v, i) => flatten(v, [...path, `#${i + 1}`], out, items))
    }
    return
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value)
    if (keys.length === 0) out.set(label(path), { path, value: '(empty)' })
    for (const key of keys) flatten(value[key], [...path, key], out, items)
    return
  }
  out.set(label(path), { path, value })
}

const show = (v) => (v === null || v === undefined || v === '' ? '(empty)' : String(v))

/**
 * Returns [{ kind: 'Added'|'Modified'|'Removed', path, from?, to? }] for two snapshots.
 * Changes inside one listed item (same id) are reported per field as Modified.
 */
export function diffSnapshots(before, after) {
  const a = new Map()
  const b = new Map()
  const aItems = new Map()
  const bItems = new Map()
  flatten(before ?? {}, [], a, aItems)
  flatten(after ?? {}, [], b, bItems)
  const changes = []
  // A listed item that is new or gone is one change, not one per field.
  const added = [...bItems.keys()].filter((k) => !aItems.has(k))
  const removed = [...aItems.keys()].filter((k) => !bItems.has(k))
  const inside = (key, roots) => roots.some((r) => key === r || key.startsWith(`${r} › `))
  for (const key of added) if (!inside(key, added.filter((r) => r !== key))) changes.push({ kind: 'Added', path: key, to: bItems.get(key) })
  for (const key of removed) if (!inside(key, removed.filter((r) => r !== key))) changes.push({ kind: 'Removed', path: key, from: aItems.get(key) })
  for (const [key, entry] of b) {
    if (inside(key, added)) continue
    if (!a.has(key)) {
      if (entry.value !== '(empty)') changes.push({ kind: 'Added', path: key, to: show(entry.value) })
    } else if (show(a.get(key).value) !== show(entry.value)) {
      changes.push({ kind: 'Modified', path: key, from: show(a.get(key).value), to: show(entry.value) })
    }
  }
  for (const [key, entry] of a) {
    if (inside(key, removed)) continue
    if (!b.has(key) && entry.value !== '(empty)') changes.push({ kind: 'Removed', path: key, from: show(entry.value) })
  }
  const order = { Added: 0, Modified: 1, Removed: 2 }
  changes.sort((x, y) => order[x.kind] - order[y.kind] || x.path.localeCompare(y.path))
  return { changes: changes.slice(0, MAX_CHANGES), truncated: changes.length > MAX_CHANGES, counts: {
    added: changes.filter((c) => c.kind === 'Added').length,
    modified: changes.filter((c) => c.kind === 'Modified').length,
    removed: changes.filter((c) => c.kind === 'Removed').length,
  } }
}
