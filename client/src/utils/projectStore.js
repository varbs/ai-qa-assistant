// Projects, kept in this browser next to History (same IndexedDB database, "projects" store).
// Every function here has the shape of a future API route (see the comment on each), so when
// projects move to a server database each one becomes a fetch and the screens do not change.
// Counts are always worked out from the saved records when asked for. They are never stored.

import { storageAdapter as db, LOCAL_USER_ID, HistoryError, maskSecrets, MODULES } from './historyStore.js'
import { csvCell } from './exporters.js'
import * as bugStore from './bugStore.js'

export const APP_TYPES = ['Web Application', 'Mobile Application', 'Desktop Application', 'API', 'Other']
export const PLATFORMS = ['Web', 'iOS', 'Android', 'Windows', 'macOS']
export const PROJECT_STATUSES = ['Active', 'On Hold', 'Completed']
export const ICONS = ['folder', 'globe', 'phone', 'monitor', 'server', 'cart', 'book', 'shield']
export const COLORS = ['blue', 'teal', 'green', 'amber', 'red', 'purple']
export const ENVIRONMENTS = [
  { key: 'development', label: 'Development' },
  { key: 'staging', label: 'Staging' },
  { key: 'production', label: 'Production' },
]
// The Live URL check can run these three browser engines, so only these are offered.
export const BROWSERS = [
  { value: 'chromium', label: 'Chromium (Chrome, Edge)' },
  { value: 'firefox', label: 'Firefox' },
  { value: 'webkit', label: 'WebKit (Safari)' },
]
export const VIEWPORTS = [
  { value: 'desktop', label: 'Desktop', width: 1440, height: 900 },
  { value: 'laptop', label: 'Laptop', width: 1280, height: 720 },
  { value: 'tablet', label: 'Tablet', width: 768, height: 1024 },
  { value: 'mobile', label: 'Mobile', width: 390, height: 844 },
]
export const FRAMEWORKS = ['Playwright', 'Cypress', 'Selenium', 'Appium', 'Maestro', 'Not decided']
export const PROJECT_SORTS = { updated: 'Recently updated', name: 'Name A to Z', testCases: 'Most test cases', bugReports: 'Most bug reports' }
export const STATUS_FILTERS = ['all', 'Active', 'On Hold', 'Completed', 'archived']
export const PROJECT_LIMITS = { nameLength: 60, descriptionLength: 500, urlLength: 2000, maxPageSize: 100 }
export const DEFAULT_PREFERENCES = { defaultBrowser: 'chromium', defaultViewport: 'desktop', defaultExecutionEnvironment: 'staging', preferredFramework: 'Not decided' }

const CURRENT_KEY = 'qa-copilot.current-project'
const MIGRATION_ID = 'projects-migration'
export const DEFAULT_PROJECT_NAME = 'Default project'

let bugs = bugStore
let storage = null
let clock = () => new Date()
let makeId = () => (globalThis.crypto?.randomUUID?.() ?? `p-${Date.now()}-${Math.random().toString(36).slice(2)}`)

/** Tests pass their own bug store, localStorage, clock and ids. History storage is set with configureHistory. */
export function configureProjects(options = {}) {
  if (options.bugs) bugs = options.bugs
  if (options.storage) storage = options.storage
  if (options.now) clock = options.now
  if (options.makeId) makeId = options.makeId
}
const local = () => storage ?? globalThis.localStorage
const now = () => clock().toISOString()

export class ProjectError extends HistoryError {
  constructor(message, fieldErrors = null) {
    super(message)
    this.fieldErrors = fieldErrors
  }
}

// ---------- Validation (the same rules a server would apply) ----------

// eslint-disable-next-line no-control-regex -- removes control characters from typed text
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g
const oneLine = (v, max) => String(v ?? '').replace(CONTROL, '').replace(/\s+/g, ' ').trim().slice(0, max)
const nameKey = (name) => oneLine(name, 200).toLowerCase()

/** "" when the URL is fine (or empty), otherwise the message to show. */
export function urlProblem(value) {
  const text = String(value ?? '').trim()
  if (!text) return ''
  if (text.length > PROJECT_LIMITS.urlLength) return 'The URL is too long.'
  let url
  try { url = new URL(text) } catch { return 'Enter a full URL starting with http:// or https://.' }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) return 'Enter a full URL starting with http:// or https://.'
  if (url.username || url.password) return 'Remove the user name and password from the URL. Do not store credentials in project settings.'
  return ''
}

function nameProblem(name) {
  const raw = String(name ?? '')
  const trimmed = oneLine(raw, 1000)
  if (!trimmed) return 'Project name is required.'
  if (trimmed.length > PROJECT_LIMITS.nameLength) return `Use ${PROJECT_LIMITS.nameLength} characters or fewer. This name has ${trimmed.length}.`
  return ''
}

/**
 * Checks and cleans project details. Returns { value, errors } where errors maps a field to its message.
 * partial: only the fields present are checked (for updates).
 */
export function validateProject(input = {}, { partial = false } = {}) {
  const errors = {}
  const value = {}
  const has = (k) => !partial || k in input
  if (has('name')) {
    const problem = nameProblem(input.name)
    if (problem) errors.name = problem
    else value.name = oneLine(input.name, PROJECT_LIMITS.nameLength)
  }
  if (has('description')) {
    const text = maskSecrets(String(input.description ?? '').replace(CONTROL, '')).trim()
    if (text.length > PROJECT_LIMITS.descriptionLength) errors.description = `Use ${PROJECT_LIMITS.descriptionLength} characters or fewer.`
    else value.description = text
  }
  if (has('applicationType')) {
    if (!APP_TYPES.includes(input.applicationType)) errors.applicationType = 'Choose an application type.'
    else value.applicationType = input.applicationType
  }
  if (has('platforms')) {
    const list = Array.isArray(input.platforms) ? PLATFORMS.filter((p) => input.platforms.includes(p)) : []
    if (list.length === 0) errors.platforms = 'Select at least one platform.'
    else value.platforms = list
  }
  if (has('status')) {
    if (!PROJECT_STATUSES.includes(input.status)) errors.status = 'Choose a status.'
    else value.status = input.status
  }
  if (has('icon')) value.icon = ICONS.includes(input.icon) ? input.icon : 'folder'
  if (has('color')) value.color = COLORS.includes(input.color) ? input.color : 'blue'
  if (has('environments')) {
    const envs = input.environments ?? {}
    value.environments = {}
    for (const { key } of ENVIRONMENTS) {
      const problem = urlProblem(envs[key])
      if (problem) errors[`environments.${key}`] = problem
      else value.environments[key] = String(envs[key] ?? '').trim()
    }
  }
  if (has('preferences')) {
    const p = { ...DEFAULT_PREFERENCES, ...(input.preferences ?? {}) }
    value.preferences = {
      defaultBrowser: BROWSERS.some((b) => b.value === p.defaultBrowser) ? p.defaultBrowser : DEFAULT_PREFERENCES.defaultBrowser,
      defaultViewport: VIEWPORTS.some((v) => v.value === p.defaultViewport) ? p.defaultViewport : DEFAULT_PREFERENCES.defaultViewport,
      defaultExecutionEnvironment: ENVIRONMENTS.some((e) => e.key === p.defaultExecutionEnvironment) ? p.defaultExecutionEnvironment : DEFAULT_PREFERENCES.defaultExecutionEnvironment,
      preferredFramework: FRAMEWORKS.includes(p.preferredFramework) ? p.preferredFramework : DEFAULT_PREFERENCES.preferredFramework,
    }
  }
  return { value, errors }
}

function fail(errors) {
  const count = Object.keys(errors).length
  throw new ProjectError(count === 1 ? Object.values(errors)[0] : `${count} problems need attention. Fix the highlighted fields.`, errors)
}

// ---------- Reading ----------

async function allOwn() {
  return (await db().all('projects')).filter((p) => p.userId === LOCAL_USER_ID)
}

/** GET /api/projects/:id */
export async function getProject(id) {
  const project = id ? await db().get('projects', String(id)) : null
  if (!project || project.userId !== LOCAL_USER_ID) throw new ProjectError('This project was not found. It may have been deleted.')
  return project
}

async function nameTaken(name, exceptId = null) {
  const key = nameKey(name)
  return (await allOwn()).find((p) => p.id !== exceptId && nameKey(p.name) === key) ?? null
}

/** The current version of every activity, grouped by project id. Read once per call. */
async function activityData() {
  const activities = (await db().all('activities')).filter((a) => a.userId === LOCAL_USER_ID)
  const versions = new Map()
  await Promise.all(activities.map(async (a) => {
    if (a.currentVersionId) versions.set(a.id, await db().get('versions', a.currentVersionId))
  }))
  return { activities, versions }
}

const resultOf = (version) => version?.resultSnapshot ?? null
const analysisOf = (result) => result?.analysis ?? result?.consolidated?.analysis ?? null
const requirementsIn = (version) => analysisOf(resultOf(version))?.functional_requirements ?? []
const testCasesIn = (version) => (Array.isArray(resultOf(version)?.testCases) ? resultOf(version).testCases : [])

/**
 * Counts for one project, worked out from the records now.
 * Archived History activities are left out, like on the History page.
 * Requirements and test cases come from the latest version of each analysis or generation,
 * so the same requirement analyzed twice counts twice.
 */
function countsFor(projectId, { activities, versions }, reports) {
  const mine = activities.filter((a) => a.projectId === projectId)
  const live = mine.filter((a) => a.status !== 'archived')
  const sum = (module, fn) => live.filter((a) => a.module === module).reduce((n, a) => n + fn(versions.get(a.id)).length, 0)
  const projectReports = reports.filter((r) => r.projectId === projectId)
  return {
    requirements: sum('requirement', requirementsIn),
    testCases: sum('testcase-gen', testCasesIn),
    bugReports: projectReports.length,
    openBugReports: projectReports.filter((r) => (r.status ?? 'Open') !== 'Closed').length,
    historyActivities: mine.length,
    historyVersions: mine.reduce((n, a) => n + (a.versionCount ?? 0), 0),
    automationAssessments: live.filter((a) => a.module === 'automation').length,
    // No module records these yet, so there is nothing to count.
    executions: null,
    documents: null,
    testSuites: null,
  }
}

function readReports() {
  try {
    return { reports: bugs.listReports(storage ?? undefined), error: '' }
  } catch (err) {
    return { reports: [], error: err.message }
  }
}

/**
 * GET /api/projects?search&status&sort&page&pageSize
 * status: 'all' (not archived), 'Active', 'On Hold', 'Completed' or 'archived'.
 * stats: the four summary cards, never counting archived projects.
 */
export async function listProjects(query = {}) {
  const projects = await allOwn()
  const data = await activityData()
  const { reports, error: bugError } = readReports()
  const withCounts = projects.map((p) => ({ ...p, counts: countsFor(p.id, data, reports) }))
  const live = withCounts.filter((p) => !p.archived)

  const status = STATUS_FILTERS.includes(query.status) ? query.status : 'all'
  const search = oneLine(query.search, 200).toLowerCase()
  let items = status === 'archived' ? withCounts.filter((p) => p.archived) : live.filter((p) => status === 'all' || p.status === status)
  if (search) items = items.filter((p) => [p.name, p.description, p.applicationType, ...p.platforms].some((t) => String(t).toLowerCase().includes(search)))
  const sorters = {
    updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
    name: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    testCases: (a, b) => b.counts.testCases - a.counts.testCases || a.name.localeCompare(b.name),
    bugReports: (a, b) => b.counts.bugReports - a.counts.bugReports || a.name.localeCompare(b.name),
  }
  items.sort(sorters[query.sort] ?? sorters.updated)
  const pageSize = Math.min(PROJECT_LIMITS.maxPageSize, Math.max(1, Math.floor(Number(query.pageSize) || 50)))
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize))
  const page = Math.min(pageCount, Math.max(1, Math.floor(Number(query.page) || 1)))
  return {
    items: items.slice((page - 1) * pageSize, page * pageSize),
    total: items.length, page, pageSize, pageCount,
    stats: {
      total: live.length,
      active: live.filter((p) => p.status === 'Active').length,
      testCases: live.reduce((n, p) => n + p.counts.testCases, 0),
      bugReports: live.reduce((n, p) => n + p.counts.bugReports, 0),
    },
    archivedCount: withCounts.length - live.length,
    bugError,
  }
}

/** Projects for the top bar selector: not archived, newest change first. */
export async function selectableProjects() {
  return (await allOwn()).filter((p) => !p.archived).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

// ---------- Changing ----------

/** POST /api/projects */
export async function createProject(input) {
  const { value, errors } = validateProject(input)
  if (!errors.name && await nameTaken(value.name)) errors.name = `A project named "${value.name}" already exists. Choose another name.`
  if (Object.keys(errors).length) fail(errors)
  const stamp = now()
  const project = {
    id: makeId(), userId: LOCAL_USER_ID, ...value, archived: false, archivedAt: null,
    createdAt: stamp, updatedAt: stamp,
  }
  await db().put('projects', project)
  return project
}

/** PATCH /api/projects/:id. Only the fields sent are changed. */
export async function updateProject(id, patch) {
  const project = await getProject(id)
  const { value, errors } = validateProject(patch, { partial: true })
  if (value.name && !errors.name) {
    const other = await nameTaken(value.name, project.id)
    if (other) errors.name = `A project named "${value.name}" already exists. Choose another name.`
  }
  if (Object.keys(errors).length) fail(errors)
  const next = { ...project, ...value, updatedAt: now() }
  await db().put('projects', next)
  if (value.name && value.name !== project.name) await renameInHistory(project.id, value.name)
  return next
}

// History activities keep a copy of the project name for search and export. Keep it in step.
async function renameInHistory(projectId, name) {
  for (const a of await db().byIndex('activities', 'projectId', projectId)) {
    if (a.userId === LOCAL_USER_ID) await db().put('activities', { ...a, project: name })
  }
}

/** POST /api/projects/:id/duplicate. Copies the settings only; no requirements, test cases or reports. */
export async function duplicateProject(id) {
  const source = await getProject(id)
  let name = ''
  for (let n = 1; n < 1000; n += 1) {
    const suffix = n === 1 ? ' (copy)' : ` (copy ${n})`
    const candidate = source.name.slice(0, PROJECT_LIMITS.nameLength - suffix.length).trimEnd() + suffix
    if (!(await nameTaken(candidate))) { name = candidate; break }
  }
  const settings = Object.fromEntries(['description', 'applicationType', 'platforms', 'icon', 'color', 'environments', 'preferences'].map((k) => [k, source[k]]))
  return createProject({ ...settings, name, status: 'Active' })
}

/** POST /api/projects/:id/archive. Hides the project; all of its data is kept. */
export async function archiveProject(id) {
  const project = await getProject(id)
  if (project.archived) return project
  const next = { ...project, archived: true, archivedAt: now(), updatedAt: now() }
  await db().put('projects', next)
  if (getCurrentProjectId() === project.id) setCurrentProjectId(null)
  return next
}

/** POST /api/projects/:id/restore */
export async function restoreProject(id) {
  const project = await getProject(id)
  const next = { ...project, archived: false, archivedAt: null, updatedAt: now() }
  await db().put('projects', next)
  return next
}

/** What deleting would remove, for the confirmation dialog. */
export async function deleteSummary(id) {
  const project = await getProject(id)
  const { reports, error } = readReports()
  if (error) throw new ProjectError(`Saved bug reports could not be read, so the project can't be deleted safely: ${error}`)
  const counts = countsFor(project.id, await activityData(), reports)
  return { project, counts }
}

/**
 * DELETE /api/projects/:id. Permanent. confirmName must equal the project name exactly.
 * The project, its History activities and their versions go in one IndexedDB transaction
 * (all or nothing). Its saved bug reports are removed from localStorage straight after.
 */
export async function deleteProject(id, confirmName) {
  const project = await getProject(id)
  if (confirmName !== project.name) throw new ProjectError('Type the project name exactly to delete it.')
  const { reports, error } = readReports()
  if (error) throw new ProjectError(`Saved bug reports could not be read, so nothing was deleted: ${error}`)
  const activities = (await db().byIndex('activities', 'projectId', project.id)).filter((a) => a.userId === LOCAL_USER_ID)
  const versionIds = []
  for (const a of activities) for (const v of await db().byIndex('versions', 'activityId', a.id)) versionIds.push(v.id)
  await db().removeMany({ projects: [project.id], activities: activities.map((a) => a.id), versions: versionIds })
  const bugIds = reports.filter((r) => r.projectId === project.id).map((r) => r.id)
  let bugWarning = ''
  try {
    for (const bug of bugIds) bugs.deleteReport(bug, storage ?? undefined)
  } catch (err) {
    bugWarning = `The project was deleted, but its bug reports could not be removed: ${err.message}`
  }
  if (getCurrentProjectId() === project.id) setCurrentProjectId(null)
  return { name: project.name, activities: activities.length, versions: versionIds.length, bugReports: bugIds.length, bugWarning }
}

// ---------- Overview ----------

/** GET /api/projects/:id/summary. Every number comes from saved records. */
export async function projectSummary(id) {
  const project = await getProject(id)
  const data = await activityData()
  const { reports, error: bugError } = readReports()
  const counts = countsFor(project.id, data, reports)
  const mine = data.activities.filter((a) => a.projectId === project.id && a.status !== 'archived')
  const recentActivity = [...mine].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5)
  const recentTestCases = mine
    .filter((a) => a.module === 'testcase-gen')
    .flatMap((a) => testCasesIn(data.versions.get(a.id)).map((tc) => ({ ...tc, activityId: a.id, activityTitle: a.title, savedAt: data.versions.get(a.id)?.createdAt ?? a.updatedAt })))
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
    .slice(0, 5)
  const recentBugReports = reports.filter((r) => r.projectId === project.id).slice(0, 5)
  return { project, counts, recentActivity, recentTestCases, recentBugReports, bugError }
}

// ---------- Export ----------

/** GET /api/projects/:id/export?format=json|csv. This project's data only. */
export async function exportProject(id, format = 'json') {
  const project = await getProject(id)
  const data = await activityData()
  const { reports, error } = readReports()
  if (error) throw new ProjectError(`Saved bug reports could not be read: ${error}`)
  const activities = data.activities.filter((a) => a.projectId === project.id)
  const projectReports = reports.filter((r) => r.projectId === project.id)
  if (format === 'csv') {
    const head = ['Record', 'ID', 'Title', 'Module', 'Status', 'Created', 'Last updated', 'Details']
    const rows = [
      ['Project', project.id, project.name, '', project.archived ? 'Archived' : project.status, project.createdAt, project.updatedAt, [project.applicationType, project.platforms.join(' / '), project.description].filter(Boolean).join(' | ')],
      ...activities.map((a) => ['History activity', a.id, a.title, MODULES[a.module] ?? a.module, a.status, a.createdAt, a.updatedAt, `${a.versionCount} version(s)`]),
      ...activities.filter((a) => a.module === 'testcase-gen').flatMap((a) => testCasesIn(data.versions.get(a.id)).map((tc) => ['Test case', tc.id, tc.scenario, MODULES[a.module], tc.priority ?? '', '', '', `From "${a.title}"`])),
      ...projectReports.map((r) => ['Bug report', r.id, r.title, 'Bug Report Assistant', r.status ?? 'Open', r.createdAt, r.updatedAt, [r.severity, r.priority].filter(Boolean).join(' / ')]),
    ]
    return [head, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
  }
  return JSON.stringify({
    exportedAt: now(),
    project,
    historyActivities: activities.map((a) => ({ ...a, currentVersion: data.versions.get(a.id) ?? null })),
    bugReports: projectReports,
  }, null, 2)
}

// ---------- Current project ----------

/** PUT /api/me/current-project. Kept per user in this browser. */
export function getCurrentProjectId() {
  try {
    const all = JSON.parse(local()?.getItem(CURRENT_KEY) ?? '{}')
    return typeof all?.[LOCAL_USER_ID] === 'string' ? all[LOCAL_USER_ID] : null
  } catch {
    return null
  }
}

export function setCurrentProjectId(id) {
  try {
    const all = JSON.parse(local()?.getItem(CURRENT_KEY) ?? '{}') || {}
    if (id) all[LOCAL_USER_ID] = String(id)
    else delete all[LOCAL_USER_ID]
    local()?.setItem(CURRENT_KEY, JSON.stringify(all))
  } catch {
    // The choice only lasts until reload when storage is off. Nothing else depends on it.
  }
}

/** The current project if it still exists and is not archived, otherwise null (and the choice is cleared). */
export async function resolveCurrentProject() {
  const id = getCurrentProjectId()
  if (!id) return null
  const project = await db().get('projects', id)
  if (!project || project.userId !== LOCAL_USER_ID || project.archived) {
    setCurrentProjectId(null)
    return null
  }
  return project
}

// ---------- Moving existing data into projects (runs once, only when you start it) ----------

/** What the migration would do. Changes nothing. */
export async function migrationStatus() {
  const done = await db().get('meta', MIGRATION_ID)
  const activities = (await db().all('activities')).filter((a) => a.userId === LOCAL_USER_ID && !a.projectId)
  const { reports, error } = readReports()
  const unassignedReports = reports.filter((r) => !r.projectId)
  return {
    done: Boolean(done), ranAt: done?.ranAt ?? null,
    activities: activities.length, bugReports: unassignedReports.length, bugError: error,
    needed: !done && (activities.length > 0 || unassignedReports.length > 0),
  }
}

/** A JSON copy of every History activity, version and saved bug report, to download before migrating. */
export async function migrationBackup() {
  const activities = (await db().all('activities')).filter((a) => a.userId === LOCAL_USER_ID)
  const versions = (await db().all('versions')).filter((v) => v.userId === LOCAL_USER_ID)
  const { reports, error } = readReports()
  if (error) throw new ProjectError(`Saved bug reports could not be read: ${error}`)
  return JSON.stringify({ backupOf: 'QA Copilot History and bug reports', createdAt: now(), activities, versions, bugReports: reports }, null, 2)
}

/**
 * Puts every History activity and saved bug report that has no project into "Default project"
 * (created if needed, or reused if a project with that name exists). Sets only projectId.
 * Nothing is deleted or rewritten. It records that it ran, so it never runs twice.
 */
export async function runMigration() {
  if (await db().get('meta', MIGRATION_ID)) throw new ProjectError('Existing data was already moved into a project.')
  const { reports, error } = readReports()
  if (error) throw new ProjectError(`Saved bug reports could not be read, so nothing was changed: ${error}`)
  const activities = (await db().all('activities')).filter((a) => a.userId === LOCAL_USER_ID && !a.projectId)
  const unassigned = reports.filter((r) => !r.projectId)
  let project = null
  if (activities.length || unassigned.length) {
    project = await nameTaken(DEFAULT_PROJECT_NAME)
    if (project?.archived) project = await restoreProject(project.id)
    project ??= await createProject({
      name: DEFAULT_PROJECT_NAME, description: 'Created to hold the work saved before projects existed. Rename it or move items to other projects.',
      applicationType: 'Other', platforms: ['Web'], status: 'Active', icon: 'folder', color: 'blue',
      environments: {}, preferences: DEFAULT_PREFERENCES,
    })
    // The old free-text project name stays on each activity, so it can still be searched.
    for (const a of activities) await db().put('activities', { ...a, projectId: project.id })
    for (const r of unassigned) bugs.saveReport({ ...r, projectId: project.id }, storage ?? undefined, new Date(r.updatedAt ?? Date.now()))
  }
  await db().put('meta', { id: MIGRATION_ID, ranAt: now(), projectId: project?.id ?? null, activities: activities.length, bugReports: unassigned.length })
  return { project, activities: activities.length, bugReports: unassigned.length }
}

/** Every project of this user, archived ones included, for showing names next to saved work. */
export async function allProjects() {
  return (await allOwn()).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}
