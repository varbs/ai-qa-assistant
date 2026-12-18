import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { memoryAdapter } from '../src/utils/historyDb.js'
import { configureHistory, createActivity, saveVersion, listActivities, updateActivity } from '../src/utils/historyStore.js'
import {
  configureProjects, createProject, updateProject, getProject, listProjects, duplicateProject, archiveProject, restoreProject,
  deleteSummary, deleteProject, projectSummary, exportProject, getCurrentProjectId, setCurrentProjectId, resolveCurrentProject,
  migrationStatus, migrationBackup, runMigration, validateProject, urlProblem, selectableProjects, DEFAULT_PROJECT_NAME,
} from '../src/utils/projectStore.js'
import { saveReport, listReports } from '../src/utils/bugStore.js'

function fakeStorage() {
  const map = new Map()
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k), map }
}

let clock
let mem
let store
beforeEach(() => {
  clock = Date.parse('2026-12-01T10:00:00Z')
  mem = memoryAdapter()
  store = fakeStorage()
  let n = 0
  let p = 0
  configureHistory({ adapter: mem, now: () => new Date(clock), makeId: () => `a${++n}` })
  configureProjects({ storage: store, now: () => new Date(clock), makeId: () => `p${++p}` })
})
const tick = (ms = 60000) => { clock += ms }
const base = { description: 'Online shop', applicationType: 'Web Application', platforms: ['Web'], status: 'Active', environments: {}, preferences: {} }
const make = async (over = {}) => { tick(); return createProject({ ...base, name: 'Shop', ...over }) }
const cases = (n) => Array.from({ length: n }, (_, i) => ({ id: `TC-${i + 1}`, scenario: `Case ${i + 1}`, priority: 'High' }))
const generate = async (projectId, n, title = 'Login cases') => { tick(); return (await createActivity({ module: 'testcase-gen', title, projectId, input: { requirement: 'x' }, result: { testCases: cases(n) } })).activity }
const analyze = async (projectId, n) => { tick(); return (await createActivity({ module: 'requirement', title: 'Spec', projectId, input: {}, result: { consolidated: { analysis: { functional_requirements: cases(n) } } } })).activity }
const bug = (projectId, title = 'Crash', status = 'Open') => { tick(); return saveReport({ title, projectId, status }, store, new Date(clock)) }

test('create validates every field and trims the name', async () => {
  await assert.rejects(createProject({ ...base, name: '   ' }), (e) => e.fieldErrors.name === 'Project name is required.')
  await assert.rejects(createProject({ ...base, name: 'x'.repeat(61) }), (e) => /60 characters or fewer/.test(e.fieldErrors.name))
  await assert.rejects(createProject({ ...base, name: 'A', platforms: [] }), (e) => e.fieldErrors.platforms === 'Select at least one platform.')
  await assert.rejects(createProject({ ...base, name: 'A', applicationType: 'Game' }), (e) => Boolean(e.fieldErrors.applicationType))
  const bad = await createProject({ ...base, name: 'A', environments: { development: 'localhost:3000', staging: 'ftp://x.com', production: 'https://u:p@shop.com' } }).catch((e) => e)
  assert.match(bad.message, /3 problems/)
  assert.deepEqual(Object.keys(bad.fieldErrors).sort(), ['environments.development', 'environments.production', 'environments.staging'])
  assert.match(bad.fieldErrors['environments.production'], /credentials/)
  const p = await make({ name: '  My   Shop  ', environments: { staging: 'https://staging.shop.test' } })
  assert.equal(p.name, 'My Shop')
  assert.equal(p.environments.staging, 'https://staging.shop.test')
  assert.equal(p.environments.production, '')
  assert.equal(p.archived, false)
  assert.equal(p.userId, 'local')
  assert.equal(urlProblem(''), '')
  assert.equal(urlProblem('https://ok.test/path'), '')
  assert.equal(validateProject({ name: 'x', applicationType: 'API', platforms: ['Web'], status: 'Active', preferences: { defaultBrowser: 'edge' } }).value.preferences.defaultBrowser, 'chromium')
})

test('duplicate names are refused, ignoring case and spaces, also when renaming', async () => {
  await make({ name: 'Shop' })
  await assert.rejects(make({ name: ' shop ' }), (e) => /already exists/.test(e.fieldErrors.name))
  const other = await make({ name: 'Bank' })
  await assert.rejects(updateProject(other.id, { name: 'SHOP' }), /already exists/)
  assert.equal((await updateProject(other.id, { name: 'Bank' })).name, 'Bank')
})

test('list: search, status filter, sorting, paging and stats from real records', async () => {
  const shop = await make({ name: 'Shop' })
  const bank = await make({ name: 'Bank', applicationType: 'Mobile Application', platforms: ['iOS', 'Android'], status: 'On Hold' })
  const done = await make({ name: 'Tasks', status: 'Completed' })
  await generate(shop.id, 3)
  await generate(bank.id, 5)
  await generate(bank.id, 2)
  bug(shop.id); bug(shop.id); bug(done.id)
  let r = await listProjects()
  assert.deepEqual(r.stats, { total: 3, active: 1, testCases: 10, bugReports: 3 })
  assert.deepEqual(r.items.map((p) => p.name), ['Tasks', 'Bank', 'Shop'], 'recently updated first')
  assert.deepEqual((await listProjects({ sort: 'name' })).items.map((p) => p.name), ['Bank', 'Shop', 'Tasks'])
  assert.deepEqual((await listProjects({ sort: 'testCases' })).items.map((p) => [p.name, p.counts.testCases]), [['Bank', 7], ['Shop', 3], ['Tasks', 0]])
  assert.deepEqual((await listProjects({ sort: 'bugReports' })).items.map((p) => p.name), ['Shop', 'Tasks', 'Bank'])
  assert.deepEqual((await listProjects({ status: 'On Hold' })).items.map((p) => p.name), ['Bank'])
  assert.deepEqual((await listProjects({ search: 'android' })).items.map((p) => p.name), ['Bank'])
  assert.deepEqual((await listProjects({ search: 'nothing' })).items, [])
  r = await listProjects({ pageSize: 2, page: 2, sort: 'name' })
  assert.equal(r.pageCount, 2)
  assert.deepEqual(r.items.map((p) => p.name), ['Tasks'])
  assert.equal((await listProjects({ pageSize: 9999 })).pageSize, 100, 'page size is limited')
})

test('archive hides a project from the list, stats and selector but keeps its data; restore brings it back', async () => {
  const shop = await make({ name: 'Shop' })
  const keep = await make({ name: 'Bank' })
  await generate(shop.id, 4)
  bug(shop.id)
  setCurrentProjectId(shop.id)
  await archiveProject(shop.id)
  let r = await listProjects()
  assert.deepEqual(r.items.map((p) => p.name), ['Bank'])
  assert.deepEqual(r.stats, { total: 1, active: 1, testCases: 0, bugReports: 0 })
  assert.equal(r.archivedCount, 1)
  assert.deepEqual((await listProjects({ status: 'archived' })).items.map((p) => p.name), ['Shop'])
  assert.deepEqual((await selectableProjects()).map((p) => p.id), [keep.id])
  assert.equal(getCurrentProjectId(), null, 'archiving the current project clears the selection')
  assert.equal((await listActivities({ projectId: shop.id })).total, 1, 'its History is kept')
  await assert.rejects(generate(shop.id, 1), /archived/, 'new work cannot be saved to an archived project')
  await restoreProject(shop.id)
  r = await listProjects()
  assert.equal(r.stats.testCases, 4)
  assert.equal(r.stats.bugReports, 1)
})

test('delete needs the exact name, lists what goes, and removes only that project', async () => {
  const shop = await make({ name: 'Shop' })
  const bank = await make({ name: 'Bank' })
  const a = await generate(shop.id, 3)
  tick(); await saveVersion(a.id, { input: {}, result: { testCases: cases(4) } })
  await analyze(shop.id, 2)
  await generate(bank.id, 6)
  bug(shop.id); bug(bank.id)
  const { counts } = await deleteSummary(shop.id)
  assert.equal(counts.testCases, 4, 'latest version only')
  assert.equal(counts.requirements, 2)
  assert.equal(counts.bugReports, 1)
  assert.equal(counts.historyActivities, 2)
  assert.equal(counts.historyVersions, 3)
  assert.equal(counts.executions, null, 'no module records executions, so there is no count')
  await assert.rejects(deleteProject(shop.id, 'shop'), /exactly/)
  await assert.rejects(deleteProject(shop.id, 'Shop '), /exactly/)
  assert.ok(await getProject(shop.id), 'nothing deleted after a wrong name')
  const result = await deleteProject(shop.id, 'Shop')
  assert.deepEqual(result, { name: 'Shop', activities: 2, versions: 3, bugReports: 1, bugWarning: '' })
  await assert.rejects(getProject(shop.id), /not found/)
  assert.equal((await listActivities({ projectId: shop.id })).total, 0)
  assert.equal((await mem.all('versions')).filter((v) => v.activityId === a.id).length, 0)
  assert.equal((await listActivities({ projectId: bank.id })).total, 1, 'the other project is untouched')
  assert.deepEqual(listReports(store).map((r) => r.projectId), [bank.id])
})

test('duplicate copies settings only, with a unique name', async () => {
  const shop = await make({ name: 'Shop', environments: { staging: 'https://s.test' }, preferences: { defaultBrowser: 'firefox' }, status: 'Completed', color: 'teal' })
  await generate(shop.id, 3)
  bug(shop.id)
  const copy = await duplicateProject(shop.id)
  assert.equal(copy.name, 'Shop (copy)')
  assert.equal(copy.status, 'Active')
  assert.equal(copy.color, 'teal')
  assert.equal(copy.environments.staging, 'https://s.test')
  assert.equal(copy.preferences.defaultBrowser, 'firefox')
  assert.equal((await duplicateProject(shop.id)).name, 'Shop (copy 2)')
  const listed = (await listProjects()).items.find((p) => p.id === copy.id)
  assert.equal(listed.counts.testCases, 0)
  assert.equal(listed.counts.bugReports, 0)
  const long = await make({ name: 'L'.repeat(60) })
  assert.equal((await duplicateProject(long.id)).name.length, 60)
})

test('new work is saved to the chosen project, and History filters by project', async () => {
  const shop = await make({ name: 'Shop' })
  const bank = await make({ name: 'Bank' })
  const a = await generate(shop.id, 1)
  await generate(bank.id, 1)
  await generate(null, 1, 'No project')
  assert.equal(a.project, 'Shop', 'the name is copied for search and export')
  assert.equal((await listActivities({ projectId: shop.id })).total, 1)
  assert.equal((await listActivities({ projectId: 'none' })).total, 1)
  assert.equal((await listActivities({ projectId: 'all' })).total, 3)
  assert.equal((await listActivities({ projectId: shop.id })).counts.total, 1, 'metric cards follow the scope')
  await assert.rejects(createActivity({ module: 'bug', title: 'x', projectId: 'missing', input: {}, result: {} }), /no longer exists/)
  await updateProject(shop.id, { name: 'Shop 2' })
  assert.equal((await listActivities({ projectId: shop.id })).items[0].project, 'Shop 2', 'renaming keeps History in step')
  const moved = await updateActivity(a.id, { projectId: bank.id })
  assert.equal(moved.projectId, bank.id)
  assert.equal(moved.project, 'Bank')
})

test('current project persists, and an archived or deleted one is cleared', async () => {
  const shop = await make({ name: 'Shop' })
  assert.equal(await resolveCurrentProject(), null)
  setCurrentProjectId(shop.id)
  assert.equal((await resolveCurrentProject()).id, shop.id)
  assert.match(store.getItem('qa-copilot.current-project'), /"local"/, 'stored per user')
  await archiveProject(shop.id)
  setCurrentProjectId(shop.id)
  assert.equal(await resolveCurrentProject(), null)
  assert.equal(getCurrentProjectId(), null)
  setCurrentProjectId('gone')
  assert.equal(await resolveCurrentProject(), null)
  store.setItem('qa-copilot.current-project', '{broken')
  assert.equal(getCurrentProjectId(), null)
})

test('overview summary comes from saved records, newest first', async () => {
  const shop = await make({ name: 'Shop' })
  const empty = await make({ name: 'Empty' })
  await analyze(shop.id, 3)
  await generate(shop.id, 2, 'Old')
  await generate(shop.id, 4, 'New')
  bug(shop.id, 'First', 'Closed'); bug(shop.id, 'Second')
  const s = await projectSummary(shop.id)
  assert.equal(s.counts.requirements, 3)
  assert.equal(s.counts.testCases, 6)
  assert.equal(s.counts.bugReports, 2)
  assert.equal(s.counts.openBugReports, 1)
  assert.deepEqual(s.recentActivity.map((a) => a.title), ['New', 'Old', 'Spec'])
  assert.equal(s.recentTestCases.length, 5)
  assert.equal(s.recentTestCases[0].activityTitle, 'New')
  assert.deepEqual(s.recentBugReports.map((r) => r.title), ['Second', 'First'])
  const e = await projectSummary(empty.id)
  assert.deepEqual([e.counts.requirements, e.counts.testCases, e.counts.bugReports, e.recentActivity.length], [0, 0, 0, 0])
})

test('export has this project only; CSV cells starting with = + - @ are neutralized; names stay plain text', async () => {
  const evil = await make({ name: '<script>alert(1)</script>', description: '=HYPERLINK("http://x")' })
  const other = await make({ name: 'Other' })
  await generate(evil.id, 1, '+SUM(A1)')
  await generate(other.id, 1, 'Not mine')
  bug(evil.id, '@cmd'); bug(other.id, 'Not mine either')
  const json = JSON.parse(await exportProject(evil.id, 'json'))
  assert.equal(json.project.name, '<script>alert(1)</script>', 'stored as typed; screens render it as text')
  assert.equal(json.historyActivities.length, 1)
  assert.equal(json.bugReports.length, 1)
  const csv = await exportProject(evil.id, 'csv')
  assert.ok(!csv.includes('Not mine'))
  assert.match(csv, /"'\+SUM\(A1\)"/)
  assert.match(csv, /"'@cmd"/)
  for (const line of csv.trim().split('\r\n')) for (const cell of line.match(/"(?:[^"]|"")*"/g)) assert.ok(!/^"[=+\-@]/.test(cell), cell)
})

test('no secrets are kept in project descriptions', async () => {
  const p = await make({ description: 'Staging login password: Hunter22! token=abc123def' })
  assert.ok(!p.description.includes('Hunter22!'))
  assert.ok(!p.description.includes('abc123def'))
})

test('migration: reports first, runs once, puts unassigned data in Default project and loses nothing', async () => {
  const shop = await make({ name: 'Shop' })
  tick(); await createActivity({ module: 'requirement', title: 'Old analysis', project: 'Legacy name', input: {}, result: {} })
  tick(); await createActivity({ module: 'bug', title: 'Old bug draft', input: {}, result: {} })
  await generate(shop.id, 1, 'Already assigned')
  const oldBug = bug(undefined, 'Old saved bug')
  const before = await mem.all('activities')
  const status = await migrationStatus()
  assert.deepEqual([status.done, status.needed, status.activities, status.bugReports], [false, true, 2, 1])
  assert.equal((await mem.all('activities')).length, 3, 'status changes nothing')
  const backup = JSON.parse(await migrationBackup())
  assert.equal(backup.activities.length, 3)
  assert.equal(backup.bugReports.length, 1)
  const result = await runMigration()
  assert.equal(result.project.name, DEFAULT_PROJECT_NAME)
  assert.deepEqual([result.activities, result.bugReports], [2, 1])
  const after = await mem.all('activities')
  assert.equal(after.length, before.length, 'nothing deleted')
  assert.equal(after.find((a) => a.title === 'Already assigned').projectId, shop.id, 'assigned data is not moved')
  const legacy = after.find((a) => a.title === 'Old analysis')
  assert.equal(legacy.projectId, result.project.id)
  assert.equal(legacy.project, 'Legacy name', 'the old project text is kept')
  const saved = listReports(store)[0]
  assert.equal(saved.id, oldBug.id)
  assert.equal(saved.projectId, result.project.id)
  assert.equal(saved.title, 'Old saved bug')
  assert.equal(saved.updatedAt, oldBug.updatedAt, 'dates are kept')
  assert.equal((await migrationStatus()).done, true)
  await assert.rejects(runMigration(), /already/)
})

test('migration with nothing to move only records that it ran', async () => {
  const status = await migrationStatus()
  assert.equal(status.needed, false)
  const result = await runMigration()
  assert.equal(result.project, null)
  assert.equal((await listProjects()).total, 0)
})
