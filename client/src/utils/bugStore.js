// Saved bug reports, kept in this browser's localStorage.
// Every read and write goes through this file, so a database can replace it later
// without changing the screens. Screenshots and PDFs are never stored: only their names and sizes.

const KEY = 'qa-copilot.bug-reports.v1'

function storage(custom) {
  return custom ?? globalThis.localStorage
}

function read(custom) {
  const raw = storage(custom).getItem(KEY)
  if (!raw) return { nextNumber: 1, reports: [] }
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    throw new Error('Saved bug reports could not be read. The stored data is damaged.')
  }
  if (!data || !Array.isArray(data.reports)) throw new Error('Saved bug reports could not be read. The stored data is damaged.')
  return { nextNumber: Number(data.nextNumber) || data.reports.length + 1, reports: data.reports }
}

function write(data, custom) {
  try {
    storage(custom).setItem(KEY, JSON.stringify(data))
  } catch {
    throw new Error('The report could not be saved. Browser storage is full or turned off.')
  }
}

export const bugId = (n) => `BUG-${String(n).padStart(4, '0')}`

// All saved reports, newest first.
export function listReports(custom) {
  return [...read(custom).reports].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
}

export function getReport(id, custom) {
  return read(custom).reports.find((r) => r.id === id) ?? null
}

// Saves a new report (gives it the next Bug ID) or updates an existing one. Returns the saved report.
export function saveReport(report, custom, now = new Date()) {
  const data = read(custom)
  const stamp = now.toISOString()
  const index = report.id ? data.reports.findIndex((r) => r.id === report.id) : -1
  let saved
  if (index >= 0) {
    saved = { ...data.reports[index], ...report, updatedAt: stamp }
    data.reports[index] = saved
  } else {
    let n = data.nextNumber
    while (data.reports.some((r) => r.id === bugId(n))) n += 1
    saved = { ...report, id: bugId(n), status: report.status || 'Open', createdAt: stamp, updatedAt: stamp }
    data.reports.push(saved)
    data.nextNumber = n + 1
  }
  write(data, custom)
  return saved
}

// When the stored data is damaged: move it to a backup key and start an empty history.
// Nothing is deleted, so the old data can still be recovered by hand.
export function startFreshHistory(custom, now = new Date()) {
  const s = storage(custom)
  const raw = s.getItem(KEY)
  if (raw) s.setItem(`${KEY}.backup-${now.toISOString()}`, raw)
  write({ nextNumber: 1, reports: [] }, custom)
}

export function deleteReport(id, custom) {
  const data = read(custom)
  data.reports = data.reports.filter((r) => r.id !== id)
  write(data, custom)
}
