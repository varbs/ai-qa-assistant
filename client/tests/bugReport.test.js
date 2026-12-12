import { test } from 'node:test'
import assert from 'node:assert/strict'
import { qualityCheck, findSimilar, emptyReport, checkAttachment, reportFromAnalysis, bugReportMarkdown, filterReports, sortReports, editedFields } from '../src/utils/bugReport.js'
import { saveReport, listReports, deleteReport, getReport } from '../src/utils/bugStore.js'

function memoryStorage() {
  const m = new Map()
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), raw: m }
}

const full = {
  ...emptyReport(),
  title: 'Log in button stays disabled after valid credentials',
  description: 'On the login page the Log in button stays disabled after a valid email and password.',
  steps: '1. Open the login page\n2. Enter a valid email and password\n3. Click Log in',
  expected: 'The user is signed in.',
  actual: 'The button stays disabled and nothing happens.',
  environment: 'Platform: Web\nBrowser: Chrome 131\nOperating system: Windows 11',
  platform: 'Web',
  attachments: [{ name: 'login.png', sizeBytes: 1000, kind: 'png' }],
  category: 'Functional', severity: 'High', priority: 'P1',
}

test('quality: a complete report scores 100, and each gap gives a specific suggestion', () => {
  assert.equal(qualityCheck(full).score, 100)
  const gaps = qualityCheck({ ...full, expected: '', attachments: [], environment: 'Browser: Chrome 131' })
  assert.equal(gaps.score, 65)
  const todo = gaps.checks.filter((c) => !c.done)
  assert.deepEqual(todo.map((c) => c.key), ['expected', 'environment', 'evidence'])
  assert.match(todo[0].suggestion, /what should happen/)
  assert.match(todo[1].suggestion, /operating system/)
})

test('quality updates as the report is edited', () => {
  const r = { ...full, steps: '' }
  assert.equal(qualityCheck(r).checks.find((c) => c.key === 'steps').done, false)
  assert.equal(qualityCheck({ ...r, steps: 'Open login\nClick Log in' }).checks.find((c) => c.key === 'steps').done, true)
})

test('similar reports: matching wording scores high, unrelated low, and its own ID is skipped', () => {
  const saved = [
    { ...full, id: 'BUG-0001', title: 'Login button remains disabled with valid credentials' },
    { ...full, id: 'BUG-0002', title: 'Export to CSV adds a blank row', description: 'The CSV export has an empty first row.', actual: 'A blank row appears.' },
    { ...full, id: 'BUG-0003' },
  ]
  const matches = findSimilar({ ...full, id: 'BUG-0003' }, saved)
  assert.equal(matches[0].report.id, 'BUG-0001')
  assert.ok(matches[0].score >= 70, `score ${matches[0].score}`)
  assert.ok(!matches.some((m) => m.report.id === 'BUG-0002'))
  assert.ok(!matches.some((m) => m.report.id === 'BUG-0003'))
  assert.deepEqual(findSimilar(emptyReport(), saved), [])
})

test('attachments: type, size, count, duplicates and the file\'s own bytes are checked', () => {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]
  assert.deepEqual(checkAttachment({ name: 'a.PNG', size: 10 }, png), { kind: 'png' })
  assert.match(checkAttachment({ name: 'a.gif', size: 10 }, png).problem, /not supported/)
  assert.match(checkAttachment({ name: 'a.png', size: 6 * 1024 * 1024 }, png).problem, /limit is 5 MB/)
  assert.match(checkAttachment({ name: 'a.png', size: 10 }, [1, 2, 3, 4]).problem, /not a valid PNG/)
  assert.match(checkAttachment({ name: 'a.pdf', size: 10 }, png).problem, /not a valid PDF/)
  assert.match(checkAttachment({ name: 'b.png', size: 10 }, png, [{ name: 'x' }, { name: 'y' }, { name: 'z' }]).problem, /up to 3/)
  assert.match(checkAttachment({ name: 'b.png', size: 10 }, png, [{ name: 'b.png' }]).problem, /already attached/)
})

test('reportFromAnalysis keeps the tester\'s own steps and marks where each field came from', () => {
  const result = {
    analysis: { severity: { value: 'High' }, priority: { value: 'P2' }, category: { value: 'Functional' } },
    report: { title: 'T', description: 'D', preconditions: [], stepsToReproduce: ['AI step'], expectedResult: 'E', actualResult: 'A', environment: [{ label: 'Platform', value: 'Web', from: 'input' }] },
    attachments: [],
  }
  const { report, origins } = reportFromAnalysis(result, { preconditions: '', steps: '- Open page\n- Click save', platform: 'Web' })
  assert.equal(report.steps, '1. Open page\n2. Click save')
  assert.equal(origins.steps, 'input')
  assert.equal(origins.title, 'ai')
  assert.equal(origins.environment, 'input')
  assert.deepEqual(editedFields({ ...origins, title: 'edited' }), ['title'])
})

test('store: save gives BUG IDs, updates keep the ID, and delete removes', () => {
  const s = memoryStorage()
  const a = saveReport({ ...full }, s, new Date('2026-12-01T10:00:00Z'))
  const b = saveReport({ ...full, title: 'Second' }, s, new Date('2026-12-02T10:00:00Z'))
  assert.equal(a.id, 'BUG-0001')
  assert.equal(b.id, 'BUG-0002')
  assert.equal(a.status, 'Open')
  saveReport({ ...a, title: 'Edited' }, s)
  assert.equal(getReport('BUG-0001', s).title, 'Edited')
  assert.deepEqual(listReports(s).map((r) => r.id), ['BUG-0002', 'BUG-0001'])
  deleteReport('BUG-0002', s)
  assert.equal(saveReport({ ...full }, s).id, 'BUG-0003', 'IDs are never reused')
  assert.ok(!s.raw.values().next().value.includes('base64'), 'no file contents stored')
})

test('store: damaged data gives a readable error', () => {
  const s = memoryStorage()
  s.setItem('qa-copilot.bug-reports.v1', '{oops')
  assert.throws(() => listReports(s), /damaged/)
})

test('history: search, filters, date and sorting', () => {
  const now = new Date('2026-12-12T00:00:00Z')
  const list = [
    { ...full, id: 'BUG-0001', severity: 'Low', priority: 'P4', createdAt: '2026-10-01T00:00:00Z' },
    { ...full, id: 'BUG-0002', title: 'Checkout total wrong', severity: 'Critical', priority: 'P1', category: 'Integration', platform: 'iOS', createdAt: '2026-12-10T00:00:00Z' },
  ]
  assert.deepEqual(filterReports(list, { query: 'checkout' }, now).map((r) => r.id), ['BUG-0002'])
  assert.deepEqual(filterReports(list, { platform: 'Web' }, now).map((r) => r.id), ['BUG-0001'])
  assert.deepEqual(filterReports(list, { since: '7' }, now).map((r) => r.id), ['BUG-0002'])
  assert.deepEqual(filterReports(list, { severity: 'High' }, now), [])
  assert.deepEqual(sortReports(list, 'severity').map((r) => r.id), ['BUG-0002', 'BUG-0001'])
  assert.deepEqual(sortReports(list, 'oldest').map((r) => r.id), ['BUG-0001', 'BUG-0002'])
})

test('markdown export lists every field', () => {
  const md = bugReportMarkdown({ ...full, id: 'BUG-0007' })
  assert.match(md, /^# BUG-0007: Log in button/)
  assert.match(md, /1\. Open the login page\n2\. Enter/)
  assert.match(md, /- login\.png \(1000 B\)/)
})

test('store: starting a new history keeps a backup of damaged data', async () => {
  const { startFreshHistory } = await import('../src/utils/bugStore.js')
  const s = memoryStorage()
  s.setItem('qa-copilot.bug-reports.v1', '{oops')
  startFreshHistory(s, new Date('2026-12-12T00:00:00Z'))
  assert.deepEqual(listReports(s), [])
  assert.equal(s.getItem('qa-copilot.bug-reports.v1.backup-2026-12-12T00:00:00.000Z'), '{oops')
})
