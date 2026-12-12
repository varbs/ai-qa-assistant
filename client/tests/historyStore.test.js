import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { memoryAdapter } from '../src/utils/historyDb.js'
import {
  configureHistory, createActivity, saveVersion, saveActivity, listActivities, getActivity, updateActivity, archiveActivities,
  restoreActivities, deleteActivities, duplicateActivity, listVersions, compareVersions, restoreVersion, listTags, createTag,
  renameTag, deleteTag, exportActivities, normalizeTags, recentActivities, pendingBugImports, importBugReports,
} from '../src/utils/historyStore.js'

let clock
let mem
beforeEach(() => {
  clock = Date.parse('2026-12-01T10:00:00Z')
  mem = memoryAdapter()
  let n = 0
  configureHistory({ adapter: mem, now: () => new Date(clock), makeId: () => `id${++n}` })
})
const tick = (ms = 60000) => { clock += ms }
const make = async (over = {}) => { tick(); return (await createActivity({ module: 'requirement', title: 'Login analysis', project: 'ShopNest', input: { text: 'a' }, result: { requirements: [] }, ...over })).activity }

test('create saves version 1; every save adds a version and old ones stay unchanged', async () => {
  const a = await make({ result: { requirements: [{ id: 'FR-1', title: 'Log in' }] } })
  const v1 = (await listVersions(a.id))[0]
  tick()
  await saveVersion(a.id, { input: { text: 'a' }, result: { requirements: [{ id: 'FR-1', title: 'Log in with email' }, { id: 'FR-2', title: 'Reset' }] }, changeNote: 'More' })
  const versions = await listVersions(a.id)
  assert.deepEqual(versions.map((v) => v.versionNumber), [1, 2])
  assert.deepEqual(versions[0], v1)
  const { activity } = await getActivity(a.id)
  assert.equal(activity.currentVersionId, versions[1].id)
  assert.equal(activity.versionCount, 2)
})

test('secrets are never saved, at any depth', async () => {
  const a = await make({ input: { settings: { auth: 'account', credentials: { username: 'u', password: 'p' } }, apiKey: 'sk-x', nested: [{ token: 't', ok: 1 }] } })
  const v = (await listVersions(a.id))[0]
  const text = JSON.stringify(v)
  assert.ok(!/password|sk-x|"token"|credentials/.test(text), text)
  assert.equal(v.inputSnapshot.nested[0].ok, 1)
})

// Built at run time, so no key-shaped text is stored in the repository.
const FAKE_KEY = ['sk', 'ant', 'test'].join('-') + '0'.repeat(20)

test('passwords, tokens and keys written in text are masked', async () => {
  const a = await make({
    title: 'Login fails password=hunter2',
    input: { description: `Log in with password: "s3cret pass" then token=abc.def and Authorization: Bearer eyJhbGciOi.x.y, key ${FAKE_KEY} at https://bob:pw@staging.example.com/x` },
  })
  const v = (await listVersions(a.id))[0]
  const text = JSON.stringify([a, v])
  for (const secret of ['hunter2', 's3cret', 'abc.def', 'eyJhbGciOi', FAKE_KEY, 'bob:pw']) assert.ok(!text.includes(secret), secret)
  assert.match(v.inputSnapshot.description, /password: \[removed\]/)
  assert.match(v.inputSnapshot.description, /https:\/\/\[removed\]@staging\.example\.com\/x/)
  const req = await make({ input: { text: 'Password: minimum 8 characters. Token: expires after 30 minutes.' } })
  assert.equal((await listVersions(req.id))[0].inputSnapshot.text, 'Password: minimum 8 characters. Token: expires after 30 minutes.', 'requirement text is kept')
})

test('list: search, every filter, sort and real pagination; counts come from all data', async () => {
  const bug = await make({ module: 'bug', title: 'Pay button broken', project: 'Payments', tags: ['Checkout', 'sprint 12'] })
  await make({ module: 'testcase-gen', title: 'Login cases', status: 'draft', tags: ['Auth'] })
  const failed = await make({ module: 'url-inspection', title: 'Staging inspection', status: 'failed', errorSummary: 'Timed out' })
  for (let i = 0; i < 27; i += 1) await make({ title: `Bulk ${String(i).padStart(2, '0')}` })
  await updateActivity(bug.id, { favorite: true })

  let r = await listActivities({ search: 'checkout' })
  assert.deepEqual(r.items.map((a) => a.id), [bug.id], 'tag search')
  assert.equal((await listActivities({ search: 'bug report' })).total, 1, 'module name search')
  assert.equal((await listActivities({ search: 'payments' })).total, 1, 'project search')
  assert.equal((await listActivities({ module: 'testcase-gen' })).total, 1)
  assert.equal((await listActivities({ status: 'failed' })).items[0].id, failed.id)
  assert.equal((await listActivities({ project: 'Payments' })).total, 1)
  assert.equal((await listActivities({ tag: 'SPRINT 12' })).total, 1, 'tag filter is case-insensitive')
  assert.equal((await listActivities({ favorite: true })).total, 1)
  assert.equal((await listActivities({ from: '2026-12-01', to: '2026-12-01' })).total, 30)
  assert.equal((await listActivities({ to: '2026-11-30' })).total, 0)
  assert.equal((await listActivities({ sort: 'name' })).items[0].title, 'Bulk 00')
  assert.equal((await listActivities({ sort: 'oldest' })).items[0].id, bug.id)
  assert.equal((await listActivities({ sort: 'status' })).items[0].status, 'failed')

  r = await listActivities({ pageSize: 10, page: 3 })
  assert.equal(r.total, 30)
  assert.equal(r.pageCount, 3)
  assert.equal(r.items.length, 10)
  assert.equal((await listActivities({ pageSize: 1000 })).pageSize, 100, 'page size is limited')
  assert.equal((await listActivities({ page: 99, pageSize: 25 })).page, 2)
  assert.deepEqual(r.counts, { total: 30, completed: 28, draft: 1, failed: 1, archived: 0, favorites: 1 })
  assert.equal(r.moduleCounts.requirement, 27)
  assert.equal((await listActivities({ module: 'bug', search: 'bulk' })).moduleCounts.requirement, 27, 'module chip counts ignore the module filter')
})

test('archive hides from the default list, keeps the date, and restore brings back the old status; counts follow', async () => {
  const a = await make({ status: 'draft' })
  await make()
  tick()
  assert.equal(await archiveActivities([a.id]), 1)
  let r = await listActivities()
  assert.equal(r.total, 1)
  assert.equal(r.counts.archived, 1)
  assert.equal(r.counts.draft, 0)
  const archived = await listActivities({ view: 'archived' })
  assert.equal(archived.items[0].archivedAt, new Date(clock).toISOString())
  await restoreActivities([a.id])
  r = await listActivities()
  assert.equal(r.total, 2)
  assert.equal(r.counts.draft, 1)
  assert.equal(r.counts.archived, 0)
  assert.equal((await getActivity(a.id)).activity.archivedAt, null)
})

test('permanent delete removes the activity and all of its versions', async () => {
  const a = await make()
  await saveVersion(a.id, { input: {}, result: {} })
  const other = await make()
  assert.deepEqual(await deleteActivities([a.id]), { activities: 1, versions: 2 })
  assert.equal((await mem.all('versions')).filter((v) => v.activityId === a.id).length, 0)
  await assert.rejects(getActivity(a.id), /not found/)
  assert.equal((await listActivities()).counts.total, 1)
  assert.ok(await getActivity(other.id))
})

test('compare lists Added, Modified and Removed by id, and needs an older "from"', async () => {
  const a = await make({ result: { requirements: [{ id: 'FR-1', title: 'Log in' }, { id: 'FR-3', title: 'Old' }] } })
  await saveVersion(a.id, { input: { text: 'a' }, result: { requirements: [{ id: 'FR-2', title: 'Reset' }, { id: 'FR-1', title: 'Log in with email' }] } })
  const [v1, v2] = await listVersions(a.id)
  const c = await compareVersions(a.id, v1.id, v2.id)
  assert.deepEqual(c.changes.map((x) => `${x.kind} ${x.path}`), [
    'Added result › requirements › FR-2',
    'Modified result › requirements › FR-1 › title',
    'Removed result › requirements › FR-3',
  ])
  assert.equal(c.changes[0].to, 'FR-2: Reset')
  assert.deepEqual(c.counts, { added: 1, modified: 1, removed: 1 })
  assert.equal(c.changes[1].from, 'Log in')
  await assert.rejects(compareVersions(a.id, v2.id, v1.id), /older version/)
  await assert.rejects(compareVersions(a.id, v1.id, v1.id), /older version/)
})

test('restore makes version N+1 and keeps every earlier version', async () => {
  const a = await make({ result: { n: 1 } })
  await saveVersion(a.id, { result: { n: 2 } })
  const [v1] = await listVersions(a.id)
  const { version } = await restoreVersion(a.id, v1.id)
  const all = await listVersions(a.id)
  assert.equal(version.versionNumber, 3)
  assert.deepEqual(version.resultSnapshot, { n: 1 })
  assert.deepEqual(all.map((v) => v.resultSnapshot.n), [1, 2, 1])
  assert.match(version.changeNote, /version 1/)
})

test('saveActivity updates the same activity, or starts a new one when it was deleted or archived', async () => {
  const first = await saveActivity(null, { module: 'bug', title: 'B', input: {}, result: {} })
  const second = await saveActivity(first.activity.id, { module: 'bug', title: 'B', input: {}, result: { x: 1 } })
  assert.equal(second.activity.id, first.activity.id)
  assert.equal(second.version.versionNumber, 2)
  await archiveActivities([first.activity.id])
  const third = await saveActivity(first.activity.id, { module: 'bug', title: 'B', input: {}, result: {} })
  assert.notEqual(third.activity.id, first.activity.id)
})

test('favorite toggle and tags: normalize, create, rename (merge), remove', async () => {
  assert.deepEqual(normalizeTags(['  Sprint   12 ', 'sprint 12', 'Auth', '']), ['Sprint 12', 'Auth'])
  assert.throws(() => normalizeTags(Array.from({ length: 11 }, (_, i) => `t${i}`)), /at most 10/)
  assert.equal(normalizeTags(['x'.repeat(50)])[0].length, 30)
  const a = await make({ tags: ['Auth', 'Login'] })
  const b = await make({ tags: ['auth'] })
  assert.equal((await updateActivity(a.id, { favorite: true })).favorite, true)
  assert.equal((await updateActivity(a.id, { favorite: false })).favorite, false)
  await createTag('Release 2.0')
  await assert.rejects(createTag('release 2.0'), /already exists/)
  assert.deepEqual((await listTags()).map((t) => `${t.name}:${t.count}`), ['Auth:2', 'Login:1', 'Release 2.0:0'])
  assert.equal(await renameTag('AUTH', 'Login'), 2)
  assert.deepEqual((await getActivity(a.id)).activity.tags, ['Login'], 'merged into the existing tag')
  await updateActivity(b.id, { tags: [] })
  assert.equal(await deleteTag('login'), 1)
  assert.deepEqual((await listTags()).map((t) => t.name), ['Release 2.0'])
})

test('duplicate copies the current version into a new activity', async () => {
  const a = await make({ result: { n: 1 }, tags: ['x'] })
  const { activity, version } = await duplicateActivity(a.id)
  assert.notEqual(activity.id, a.id)
  assert.equal(activity.title, 'Login analysis (copy)')
  assert.deepEqual(version.resultSnapshot, { n: 1 })
  assert.equal(version.versionNumber, 1)
})

test('a malicious title or tag is stored as plain text and the CSV export is formula-safe', async () => {
  const a = await make({ title: '<script>alert(1)</script>', tags: ['=HYPERLINK("http://x")', '+cmd', '-1', '@sum'] })
  const csv = await exportActivities([a.id], 'csv')
  assert.match(csv, /"<script>alert\(1\)<\/script>"/)
  assert.match(csv, /"'=HYPERLINK\(""http:\/\/x""\), \+cmd, -1, @sum"/)
  const json = JSON.parse(await exportActivities([a.id], 'json'))
  assert.equal(json.activities[0].title, '<script>alert(1)</script>')
  assert.ok(json.activities[0].currentVersion.inputSnapshot)
})

test('bulk limits, unknown ids and recent list', async () => {
  await assert.rejects(archiveActivities([]), /at least one/)
  await assert.rejects(archiveActivities(Array.from({ length: 101 }, (_, i) => `x${i}`)), /at most 100/)
  await assert.rejects(deleteActivities(['nope']), /not found/)
  const ids = []
  for (let i = 0; i < 7; i += 1) ids.push((await make({ title: `A${i}` })).id)
  await archiveActivities([ids[6]])
  const recent = await recentActivities()
  assert.equal(recent.length, 5)
  assert.ok(!recent.some((a) => a.id === ids[6]), 'archived items are hidden')
})

test('view helpers: relative time and "Not recorded"', async () => {
  const { relativeTime, shown, hasFilters, EMPTY_FILTERS } = await import('../src/utils/historyView.js')
  const now = new Date('2026-12-12T10:00:00Z')
  assert.equal(relativeTime('2026-12-12T09:59:30Z', now), 'just now')
  assert.equal(relativeTime('2026-12-12T09:55:00Z', now), '5 minutes ago')
  assert.equal(relativeTime('2026-12-12T07:00:00Z', now), '3 hours ago')
  assert.equal(relativeTime('2026-12-11T09:00:00Z', now), '1 day ago')
  assert.equal(relativeTime('nope', now), 'Not recorded')
  assert.equal(shown(''), 'Not recorded')
  assert.equal(shown([]), 'Not recorded')
  assert.equal(shown(0), 0)
  assert.equal(hasFilters(EMPTY_FILTERS), false)
  assert.equal(hasFilters({ ...EMPTY_FILTERS, sort: 'name' }), false)
  assert.equal(hasFilters({ ...EMPTY_FILTERS, tag: 'x' }), true)
})

test('bug report import copies each report once, keeps its dates, and leaves the originals alone', async () => {
  const reports = [
    { id: 'BUG-0001', title: 'Pay button', description: 'x', steps: '1. Pay', status: 'Open', createdAt: '2026-11-01T08:00:00Z', updatedAt: '2026-11-02T08:00:00Z' },
    { id: 'BUG-0002', title: '', description: 'y', createdAt: '2026-11-03T08:00:00Z' },
  ]
  const before = JSON.stringify(reports)
  assert.equal((await pendingBugImports(reports)).length, 2)
  assert.equal(await importBugReports(reports), 2)
  assert.equal(await importBugReports(reports), 0, 'second run copies nothing')
  assert.equal(JSON.stringify(reports), before)
  const r = await listActivities({ module: 'bug', sort: 'oldest' })
  assert.deepEqual(r.items.map((a) => a.title), ['Pay button', 'BUG-0002'])
  assert.equal(r.items[0].createdAt, '2026-11-01T08:00:00.000Z')
  assert.equal(r.items[0].updatedAt, '2026-11-02T08:00:00.000Z')
  assert.equal((await listVersions(r.items[0].id))[0].label, 'Imported')
})
