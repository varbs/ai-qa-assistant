import { csvCell } from './exporters.js'
import { diffSnapshots } from './historyDiff.js'
import { indexedDbAdapter } from './historyDb.js'

// History: every saved analysis, test case set, bug report and URL inspection.
// Activities and their versions live in this browser (IndexedDB) for now. Every screen and
// module goes through these functions only, so a server (SQLite + /api/history) can replace
// the storage later without changing them. Versions are never edited or overwritten.

export const MODULES = {
  requirement: 'Requirement Analysis',
  automation: 'Automation Assessment',
  'testcase-gen': 'Test Case Generator',
  'testcase-review': 'Test Case Reviewer',
  bug: 'Bug Report Assistant',
  'url-inspection': 'URL Inspection',
}
export const STATUSES = ['completed', 'draft', 'processing', 'failed', 'archived']
export const STATUS_LABEL = { completed: 'Completed', draft: 'Draft', processing: 'Processing', failed: 'Failed', archived: 'Archived' }
export const SOURCE_TYPES = ['text', 'document', 'url', 'multi']
export const SORTS = { newest: 'Newest created', oldest: 'Oldest created', updated: 'Last updated', name: 'Name A to Z', status: 'Status' }
export const LIMITS = { titleLength: 200, projectLength: 120, tagLength: 30, tagsPerActivity: 10, maxPageSize: 100, maxBulk: 100, snapshotBytes: 2_000_000, noteLength: 300 }
export const PAGE_SIZES = [10, 25, 50, 100]

// This browser profile is the only user until accounts exist. Never taken from the caller.
const LOCAL_USER = 'local'

// Keys that must never be saved, at any depth (passwords, keys, tokens, cookies).
const SECRET_KEY = /^(password|passwd|pwd|secret|token|access_?token|refresh_?token|api_?key|apikey|authorization|cookie|cookies|credentials|session_?id|private_?key)$/i

// Secrets written inside text ("password=hunter2", "Bearer …", API keys) are masked before saving.
// A value is masked only when it looks like a secret (quoted, or with a digit or symbol), so
// requirement text such as "Password: minimum 8 characters" is kept as written.
const SECRET_TEXT = [
  [/\b(password|passwd|pwd|passcode|secret|token|api[_-]?key|access[_-]?key|client[_-]?secret)(\s*[:=]\s*)("[^"]{4,}"|'[^']{4,}'|(?=\S*\d|\S*[!@#$%^&*_+~./-]\S)\S{6,})/gi, (_, k, sep) => `${k}${sep}[removed]`],
  [/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/g, 'Bearer [removed]'],
  [/\b(sk-(ant-)?[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|xox[abpr]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35})\b/g, '[removed key]'],
  [/(https?:\/\/)[^\s/:@]+:[^\s/@]+@/gi, '$1[removed]@'],
]
/** Masks passwords, tokens and keys written in free text. */
export function maskSecrets(text) {
  return SECRET_TEXT.reduce((out, [pattern, replacement]) => out.replace(pattern, replacement), String(text))
}

let adapter = null
let now = () => new Date()
let makeId = () => globalThis.crypto.randomUUID()

/** For tests: use another storage adapter, clock or id maker. */
export function configureHistory(options = {}) {
  if (options.adapter) adapter = options.adapter
  if (options.now) now = options.now
  if (options.makeId) makeId = options.makeId
}
const db = () => (adapter ??= indexedDbAdapter())
/** The same storage, for the project store. */
export const storageAdapter = db
export const LOCAL_USER_ID = LOCAL_USER

// ---------- Cleaning input ----------

export class HistoryError extends Error {}

// eslint-disable-next-line no-control-regex -- strips invisible control characters from saved text
const cleanText = (value, max) => maskSecrets(String(value ?? '')).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, max)

/** Trims a tag, collapses spaces and limits its length. Empty means "no tag". */
export function normalizeTag(tag) {
  return cleanText(tag, LIMITS.tagLength)
}

/** Unique tags (case-insensitive, first spelling kept), at most 10. */
export function normalizeTags(tags) {
  const out = []
  for (const raw of Array.isArray(tags) ? tags : []) {
    const tag = normalizeTag(raw)
    if (tag && !out.some((t) => t.toLowerCase() === tag.toLowerCase())) out.push(tag)
  }
  if (out.length > LIMITS.tagsPerActivity) throw new HistoryError(`An activity can have at most ${LIMITS.tagsPerActivity} tags.`)
  return out
}

/** A deep copy without secret fields. Throws when the snapshot is too big to keep. */
export function cleanSnapshot(value) {
  const walk = (v, depth) => {
    if (depth > 40) return null
    if (Array.isArray(v)) return v.map((x) => walk(x, depth + 1))
    if (v && typeof v === 'object') {
      if (typeof File !== 'undefined' && v instanceof File) return { name: v.name, sizeBytes: v.size, type: v.type }
      if (v instanceof Date) return v.toISOString()
      const out = {}
      for (const [k, x] of Object.entries(v)) if (!SECRET_KEY.test(k) && typeof x !== 'function' && x !== undefined) out[k] = walk(x, depth + 1)
      return out
    }
    if (typeof v === 'string') return maskSecrets(v)
    return typeof v === 'number' || typeof v === 'boolean' || v === null ? v : null
  }
  const clean = walk(value ?? null, 0)
  if (JSON.stringify(clean).length > LIMITS.snapshotBytes) throw new HistoryError('This result is too large to keep in History (over 2 MB). Export it instead.')
  return clean
}

// ---------- Creating and saving ----------

function pick(list, value, fallback) {
  return list.includes(value) ? value : fallback
}

/**
 * A projectId must name a project of this user that is not archived. null means "no project".
 * New work is never saved to a project that was archived or deleted in the meantime.
 */
async function checkProjectId(projectId) {
  if (projectId === null || projectId === undefined || projectId === '') return null
  const project = await db().get('projects', String(projectId))
  if (!project || project.userId !== LOCAL_USER) throw new HistoryError('The selected project no longer exists. Choose another project, then save again.')
  if (project.archived) throw new HistoryError(`"${project.name}" is archived. Restore it or choose another project, then save again.`)
  return project.id
}

async function addVersion(activity, { input, result, label, changeNote, createdBy = 'You', createdAt }) {
  const versions = await db().byIndex('versions', 'activityId', activity.id)
  const versionNumber = versions.reduce((n, v) => Math.max(n, v.versionNumber), 0) + 1
  const version = Object.freeze({
    id: makeId(), activityId: activity.id, userId: LOCAL_USER, versionNumber, createdAt: createdAt ?? now().toISOString(), createdBy,
    label: cleanText(label || (versionNumber === 1 ? 'Created' : 'Updated'), 80), changeNote: cleanText(changeNote, LIMITS.noteLength),
    inputSnapshot: cleanSnapshot(input), resultSnapshot: cleanSnapshot(result),
  })
  await db().put('versions', version)
  return version
}

/**
 * Saves a new activity with version 1.
 * { module, title, project, sourceType, status, tags, errorSummary, input, result, label, changeNote }
 */
export async function createActivity(data) {
  if (!MODULES[data.module]) throw new HistoryError('Unknown module.')
  const title = cleanText(data.title, LIMITS.titleLength)
  if (!title) throw new HistoryError('An activity needs a title.')
  // Only imports of older saved results pass their own dates.
  const stamp = data.createdAt && !Number.isNaN(Date.parse(data.createdAt)) ? new Date(data.createdAt).toISOString() : now().toISOString()
  const activity = {
    id: makeId(), userId: LOCAL_USER, module: data.module, title, project: cleanText(data.project, LIMITS.projectLength),
    status: pick(STATUSES.filter((s) => s !== 'archived'), data.status, 'completed'), previousStatus: null,
    tags: normalizeTags(data.tags), favorite: Boolean(data.favorite), createdAt: stamp, updatedAt: stamp, archivedAt: null,
    currentVersionId: null, versionCount: 0, errorSummary: data.errorSummary ? cleanText(data.errorSummary, 500) : null,
    sourceType: pick(SOURCE_TYPES, data.sourceType, 'text'),
    projectId: await checkProjectId(data.projectId),
  }
  if (activity.projectId && !activity.project) activity.project = (await db().get('projects', activity.projectId)).name
  const version = await addVersion(activity, { ...data, label: data.label || 'Created', createdAt: stamp })
  activity.currentVersionId = version.id
  if (data.updatedAt && Date.parse(data.updatedAt) > Date.parse(stamp)) activity.updatedAt = new Date(data.updatedAt).toISOString()
  activity.versionCount = 1
  await db().put('activities', activity)
  return { activity, version }
}

/** Every later save adds version N+1. The earlier versions stay as they were. */
export async function saveVersion(activityId, data) {
  const activity = await getOwn(activityId)
  if (activity.status === 'archived') throw new HistoryError('Restore this activity from the Archive before saving to it.')
  await checkProjectId(activity.projectId)
  const version = await addVersion(activity, data)
  const next = {
    ...activity, currentVersionId: version.id, versionCount: version.versionNumber, updatedAt: version.createdAt,
    ...(data.status && { status: pick(STATUSES.filter((s) => s !== 'archived'), data.status, activity.status) }),
    ...('errorSummary' in data && { errorSummary: data.errorSummary ? cleanText(data.errorSummary, 500) : null }),
    ...(data.title && { title: cleanText(data.title, LIMITS.titleLength) || activity.title }),
  }
  await db().put('activities', next)
  return { activity: next, version }
}

/** Saves to the activity if it still exists (and is not archived), otherwise creates a new one. */
export async function saveActivity(activityId, data) {
  if (activityId) {
    const existing = await db().get('activities', activityId)
    if (existing && existing.userId === LOCAL_USER && existing.status !== 'archived') return saveVersion(activityId, data)
  }
  return createActivity(data)
}

// ---------- Reading ----------

async function getOwn(id) {
  const activity = await db().get('activities', String(id))
  if (!activity || activity.userId !== LOCAL_USER) throw new HistoryError('This activity was not found. It may have been deleted.')
  return activity
}

export async function getActivity(id) {
  const activity = await getOwn(id)
  const version = activity.currentVersionId ? await db().get('versions', activity.currentVersionId) : null
  return { activity, version }
}

const DAY = 86400000
function inDateRange(iso, range, from, to) {
  const t = Date.parse(iso)
  if (range && range !== 'any') {
    const days = { '1d': 1, '7d': 7, '30d': 30, '90d': 90 }[range]
    if (days && t < now().getTime() - days * DAY) return false
  }
  if (from && t < Date.parse(`${from}T00:00:00`)) return false
  if (to && t > Date.parse(`${to}T23:59:59.999`)) return false
  return true
}

/**
 * Lists activities. query: { view: 'active'|'archived'|'favorites', search, module, status, project, projectId,
 * tag, range, from, to, favorite, sort, page, pageSize }.
 * projectId: a project id, 'none' for activities with no project, or 'all' / empty for every project.
 * counts and moduleCounts come from all saved activities in that project scope, not from the page shown.
 */
export async function listActivities(query = {}) {
  const scope = query.projectId && query.projectId !== 'all' ? String(query.projectId) : null
  const all = (await db().all('activities')).filter((a) => a.userId === LOCAL_USER && (!scope || (scope === 'none' ? !a.projectId : a.projectId === scope)))
  const view = ['archived', 'favorites'].includes(query.view) ? query.view : 'active'
  const search = cleanText(query.search, 200).toLowerCase()
  const tag = normalizeTag(query.tag).toLowerCase()
  const project = cleanText(query.project, LIMITS.projectLength)
  const pageSize = Math.min(LIMITS.maxPageSize, Math.max(1, Number(query.pageSize) || 25))

  const base = all.filter((a) => (view === 'archived' ? a.status === 'archived' : a.status !== 'archived') && (view !== 'favorites' || a.favorite))
  const matchesExceptModule = (a) =>
    (!search || [a.title, a.project, MODULES[a.module], ...a.tags].some((t) => String(t).toLowerCase().includes(search))) &&
    (!query.status || query.status === 'all' || a.status === query.status) &&
    (!project || a.project === project) &&
    (!tag || a.tags.some((t) => t.toLowerCase() === tag)) &&
    (!query.favorite || a.favorite) &&
    inDateRange(a.createdAt, query.range, query.from, query.to)
  const filtered = base.filter(matchesExceptModule)
  const items = filtered.filter((a) => !query.module || query.module === 'all' || a.module === query.module)

  const statusOrder = { failed: 0, processing: 1, draft: 2, completed: 3, archived: 4 }
  const sorters = {
    newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
    oldest: (a, b) => a.createdAt.localeCompare(b.createdAt),
    updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
    name: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) || b.updatedAt.localeCompare(a.updatedAt),
    status: (a, b) => statusOrder[a.status] - statusOrder[b.status] || b.updatedAt.localeCompare(a.updatedAt),
  }
  items.sort(sorters[query.sort] ?? sorters.updated)
  const total = items.length
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const page = Math.min(pageCount, Math.max(1, Math.floor(Number(query.page) || 1)))

  const moduleCounts = Object.fromEntries(Object.keys(MODULES).map((m) => [m, filtered.filter((a) => a.module === m).length]))
  moduleCounts.all = filtered.length
  return {
    items: items.slice((page - 1) * pageSize, page * pageSize), total, page, pageSize, pageCount,
    counts: {
      total: all.length,
      completed: all.filter((a) => a.status === 'completed').length,
      draft: all.filter((a) => a.status === 'draft').length,
      failed: all.filter((a) => a.status === 'failed').length,
      archived: all.filter((a) => a.status === 'archived').length,
      favorites: all.filter((a) => a.favorite && a.status !== 'archived').length,
    },
    moduleCounts,
    projects: [...new Set(all.map((a) => a.project).filter(Boolean))].sort(),
  }
}

/** The newest activities that are not archived, for the Dashboard. */
export async function recentActivities(limit = 5, projectId = 'all') {
  return (await listActivities({ sort: 'updated', pageSize: limit, projectId })).items
}

// ---------- Changing ----------

/** Changes title, tags, favorite or project. These are details, so no new version is made. */
export async function updateActivity(id, changes) {
  const activity = await getOwn(id)
  const next = { ...activity }
  if ('title' in changes) {
    next.title = cleanText(changes.title, LIMITS.titleLength)
    if (!next.title) throw new HistoryError('The title cannot be empty.')
  }
  if ('project' in changes) next.project = cleanText(changes.project, LIMITS.projectLength)
  // Moving an activity to another project is always a choice you make; nothing moves on its own.
  if ('projectId' in changes) {
    next.projectId = await checkProjectId(changes.projectId)
    next.project = next.projectId ? (await db().get('projects', next.projectId)).name : next.project
  }
  if ('tags' in changes) next.tags = normalizeTags(changes.tags)
  if ('favorite' in changes) next.favorite = Boolean(changes.favorite)
  next.updatedAt = now().toISOString()
  await db().put('activities', next)
  return next
}

function checkBulk(ids) {
  const list = [...new Set((Array.isArray(ids) ? ids : [ids]).map(String))]
  if (list.length === 0) throw new HistoryError('Select at least one activity.')
  if (list.length > LIMITS.maxBulk) throw new HistoryError(`Select at most ${LIMITS.maxBulk} activities at a time.`)
  return list
}

export async function archiveActivities(ids) {
  const list = checkBulk(ids)
  const stamp = now().toISOString()
  let done = 0
  for (const id of list) {
    const a = await getOwn(id)
    if (a.status === 'archived') continue
    await db().put('activities', { ...a, previousStatus: a.status, status: 'archived', archivedAt: stamp, updatedAt: stamp })
    done += 1
  }
  return done
}

export async function restoreActivities(ids) {
  const list = checkBulk(ids)
  let done = 0
  for (const id of list) {
    const a = await getOwn(id)
    if (a.status !== 'archived') continue
    await db().put('activities', { ...a, status: a.previousStatus && a.previousStatus !== 'archived' ? a.previousStatus : 'completed', previousStatus: null, archivedAt: null, updatedAt: now().toISOString() })
    done += 1
  }
  return done
}

/** Permanently deletes activities and all of their versions. The screens confirm first. */
export async function deleteActivities(ids) {
  const list = checkBulk(ids)
  let versions = 0
  for (const id of list) {
    const a = await getOwn(id)
    for (const v of await db().byIndex('versions', 'activityId', a.id)) { await db().del('versions', v.id); versions += 1 }
    await db().del('activities', a.id)
  }
  return { activities: list.length, versions }
}

/** A new activity with version 1 copied from the current version. */
export async function duplicateActivity(id) {
  const { activity, version } = await getActivity(id)
  return createActivity({
    module: activity.module, title: `${activity.title} (copy)`.slice(0, LIMITS.titleLength), project: activity.project, projectId: activity.projectId, sourceType: activity.sourceType,
    status: activity.status === 'archived' ? (activity.previousStatus ?? 'completed') : activity.status, tags: activity.tags, errorSummary: activity.errorSummary,
    input: version?.inputSnapshot, result: version?.resultSnapshot, label: 'Duplicated', changeNote: `Copied from "${activity.title}" version ${version?.versionNumber ?? 1}.`,
  })
}

// ---------- Versions ----------

export async function listVersions(activityId) {
  await getOwn(activityId)
  return (await db().byIndex('versions', 'activityId', String(activityId))).sort((a, b) => a.versionNumber - b.versionNumber)
}

export async function getVersion(activityId, versionId) {
  const v = await db().get('versions', String(versionId))
  if (!v || v.activityId !== String(activityId) || v.userId !== LOCAL_USER) throw new HistoryError('This version was not found.')
  return v
}

/** Compares an older version ("from") with a newer one ("to"). */
export async function compareVersions(activityId, fromId, toId) {
  const from = await getVersion(activityId, fromId)
  const to = await getVersion(activityId, toId)
  if (from.versionNumber >= to.versionNumber) throw new HistoryError('Choose an older version in "From" and a newer one in "To".')
  return { from, to, ...diffSnapshots({ input: from.inputSnapshot, result: from.resultSnapshot }, { input: to.inputSnapshot, result: to.resultSnapshot }) }
}

/** Makes version N+1 with the content of an older version. Nothing is deleted or edited. */
export async function restoreVersion(activityId, versionId) {
  const old = await getVersion(activityId, versionId)
  return saveVersion(activityId, { input: old.inputSnapshot, result: old.resultSnapshot, label: 'Restored', changeNote: `Restored from version ${old.versionNumber}.` })
}

// ---------- Tags ----------

/** Every tag in use, with how many activities have it, plus tags created but not used yet. */
export async function listTags() {
  const all = (await db().all('activities')).filter((a) => a.userId === LOCAL_USER)
  const meta = (await db().get('meta', 'tags'))?.tags ?? []
  const counts = new Map()
  for (const t of meta) counts.set(t.toLowerCase(), { name: t, count: 0 })
  for (const a of all) for (const t of a.tags) {
    const entry = counts.get(t.toLowerCase()) ?? { name: t, count: 0 }
    entry.count += 1
    counts.set(t.toLowerCase(), entry)
  }
  return [...counts.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

export async function createTag(name) {
  const tag = normalizeTag(name)
  if (!tag) throw new HistoryError('Enter a tag name.')
  const existing = await listTags()
  if (existing.some((t) => t.name.toLowerCase() === tag.toLowerCase())) throw new HistoryError(`The tag "${tag}" already exists.`)
  const meta = (await db().get('meta', 'tags'))?.tags ?? []
  await db().put('meta', { id: 'tags', tags: [...meta, tag] })
  return tag
}

/** Renames a tag on every activity. Merges into an existing tag with the same name. */
export async function renameTag(oldName, newName) {
  const from = normalizeTag(oldName).toLowerCase()
  const to = normalizeTag(newName)
  if (!from || !to) throw new HistoryError('Enter a tag name.')
  let changed = 0
  for (const a of (await db().all('activities')).filter((x) => x.userId === LOCAL_USER)) {
    if (!a.tags.some((t) => t.toLowerCase() === from)) continue
    await db().put('activities', { ...a, tags: normalizeTags(a.tags.map((t) => (t.toLowerCase() === from ? to : t))) })
    changed += 1
  }
  const meta = (await db().get('meta', 'tags'))?.tags ?? []
  await db().put('meta', { id: 'tags', tags: normalizeTags([...meta.filter((t) => t.toLowerCase() !== from), to].slice(-1000)).slice(0, 1000) })
  return changed
}

/** Removes a tag from every activity and from the tag list. Activities are kept. */
export async function deleteTag(name) {
  const tag = normalizeTag(name).toLowerCase()
  let changed = 0
  for (const a of (await db().all('activities')).filter((x) => x.userId === LOCAL_USER)) {
    if (!a.tags.some((t) => t.toLowerCase() === tag)) continue
    await db().put('activities', { ...a, tags: a.tags.filter((t) => t.toLowerCase() !== tag) })
    changed += 1
  }
  const meta = (await db().get('meta', 'tags'))?.tags ?? []
  await db().put('meta', { id: 'tags', tags: meta.filter((t) => t.toLowerCase() !== tag) })
  return changed
}

// ---------- Export ----------

/** Exports activities with their current version (JSON), or one row each (CSV). */
export async function exportActivities(ids, format = 'json') {
  const list = checkBulk(ids)
  const rows = []
  for (const id of list) rows.push(await getActivity(id))
  if (format === 'csv') {
    const head = ['ID', 'Title', 'Module', 'Project', 'Status', 'Tags', 'Favorite', 'Version', 'Created', 'Last updated', 'Archived', 'Error']
    const lines = rows.map(({ activity: a, version: v }) => [a.id, a.title, MODULES[a.module], a.project, STATUS_LABEL[a.status], a.tags.join(', '), a.favorite ? 'Yes' : 'No', v?.versionNumber ?? '', a.createdAt, a.updatedAt, a.archivedAt ?? '', a.errorSummary ?? ''].map(csvCell).join(','))
    return [head.map(csvCell).join(','), ...lines].join('\r\n')
  }
  return JSON.stringify({ exportedAt: now().toISOString(), activities: rows.map(({ activity, version }) => ({ ...activity, currentVersion: version })) }, null, 2)
}

// ---------- Copying older saved results into History ----------

/** Bug reports saved before History existed that are not in History yet. Changes nothing. */
export async function pendingBugImports(reports) {
  const done = new Set((await db().get('meta', 'imports'))?.bugReports ?? [])
  return reports.filter((r) => r?.id && !done.has(r.id))
}

/**
 * Copies saved bug reports into History, one activity each. The originals are not changed or
 * removed. Each report is copied once: running it again skips the ones already copied.
 */
export async function importBugReports(reports) {
  const pending = await pendingBugImports(reports)
  const meta = (await db().get('meta', 'imports')) ?? { id: 'imports', bugReports: [] }
  let copied = 0
  for (const r of pending) {
    const { id, createdAt, updatedAt, ...report } = r
    await createActivity({
      module: 'bug', title: r.title || id, status: 'completed', sourceType: 'text', createdAt, updatedAt,
      input: { description: r.description, platform: r.platform, preconditions: r.preconditions, steps: r.steps, attachments: r.attachments ?? [] },
      result: { report: { ...report, id }, reportId: id }, label: 'Imported', changeNote: `Copied from Bug Report History (${id}).`,
    })
    meta.bugReports.push(id)
    await db().put('meta', meta)
    copied += 1
  }
  return copied
}
