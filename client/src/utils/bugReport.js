// Bug report helpers with no React: building the report, the quality checker,
// similar-report matching and Markdown export. Scores here are estimates.

export const CATEGORIES = ['Functional', 'UI/UX', 'Performance', 'Compatibility', 'Integration', 'Security']
export const SEVERITIES = ['Critical', 'High', 'Medium', 'Low']
export const PRIORITIES = ['P1', 'P2', 'P3', 'P4']
export const PLATFORMS = ['Web', 'iOS', 'Android', 'Desktop']
export const STATUSES = ['Open', 'In progress', 'Closed']
export const ENV_FIELDS = [
  { key: 'browser', label: 'Browser', placeholder: 'Chrome 131' },
  { key: 'os', label: 'Operating system', placeholder: 'Windows 11' },
  { key: 'device', label: 'Device', placeholder: 'Dell XPS 15' },
  { key: 'appVersion', label: 'App version', placeholder: '3.8.0' },
  { key: 'build', label: 'Build number', placeholder: '412' },
]
export const DUPLICATE_THRESHOLD = 70
export const SEVERITY_TONE = { Critical: 'badge-bad', High: 'badge-warn', Medium: 'badge-blue', Low: 'badge-neutral' }
export const SEVERITY_ICON = { Critical: '▲▲', High: '▲', Medium: '■', Low: '▼' }

export const MAX_FILES = 3
export const MAX_FILE_BYTES = 5 * 1024 * 1024
const FILE_TYPES = {
  png: { exts: ['.png'], magic: [0x89, 0x50, 0x4e, 0x47] },
  jpeg: { exts: ['.jpg', '.jpeg'], magic: [0xff, 0xd8, 0xff] },
  pdf: { exts: ['.pdf'], magic: [0x25, 0x50, 0x44, 0x46] },
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

// Checks one picked file before upload. head: its first bytes. Returns { kind } or { problem }.
export function checkAttachment({ name, size }, head, existing = []) {
  const ext = (/\.[^.]+$/.exec(name.toLowerCase()) ?? [''])[0]
  const kind = Object.keys(FILE_TYPES).find((k) => FILE_TYPES[k].exts.includes(ext))
  if (!kind) return { problem: 'This file type is not supported. Attach a PNG, JPG, JPEG or PDF file.' }
  if (size === 0) return { problem: 'The file is empty.' }
  if (size > MAX_FILE_BYTES) return { problem: `The file is ${formatBytes(size)}. The limit is 5 MB.` }
  if (existing.length >= MAX_FILES) return { problem: `You can attach up to ${MAX_FILES} files.` }
  if (existing.some((f) => f.name === name)) return { problem: 'A file with this name is already attached.' }
  const bytes = Array.from(head ?? [])
  if (!FILE_TYPES[kind].magic.every((b, i) => bytes[i] === b)) {
    return { problem: `It is named ${ext} but is not a valid ${kind === 'jpeg' ? 'JPEG' : kind.toUpperCase()} file. It may be damaged.` }
  }
  return { kind }
}

const lines = (text) => String(text ?? '').split('\n').map((l) => l.replace(/^\s*(\d+[.)]|[-*•])\s*/, '').trim()).filter(Boolean)
export const toList = lines

export function emptyReport() {
  return {
    id: '', title: '', description: '', preconditions: '', steps: '', expected: '', actual: '',
    environment: '', severity: '', priority: '', category: '', platform: '', status: 'Open', attachments: [],
  }
}

// Turns a checked AI answer into an editable report, and records where each field came from:
// 'ai' = AI suggestion, 'input' = from your input.
export function reportFromAnalysis(result, input) {
  const r = result.report
  const a = result.analysis
  const report = {
    ...emptyReport(),
    title: r.title,
    description: r.description,
    preconditions: input.preconditions.trim() || r.preconditions.join('\n'),
    steps: input.steps.trim() ? lines(input.steps).map((s, i) => `${i + 1}. ${s}`).join('\n') : r.stepsToReproduce.map((s, i) => `${i + 1}. ${s}`).join('\n'),
    expected: r.expectedResult,
    actual: r.actualResult,
    environment: r.environment.map((e) => `${e.label}: ${e.value}`).join('\n'),
    severity: a.severity.value,
    priority: a.priority.value,
    category: a.category.value,
    platform: input.platform,
    attachments: result.attachments ?? [],
  }
  const envFromInput = r.environment.length > 0 && r.environment.every((e) => e.from === 'input')
  const origins = {
    title: 'ai', description: 'ai',
    preconditions: input.preconditions.trim() ? 'input' : 'ai',
    steps: input.steps.trim() ? 'input' : 'ai',
    expected: 'ai', actual: 'ai',
    environment: envFromInput ? 'input' : 'ai',
    severity: 'ai', priority: 'ai', category: 'ai',
  }
  return { report, origins }
}

// The quality checker: seven checks, each with a specific suggestion. Weights add to 100.
export function qualityCheck(report) {
  const title = report.title.trim()
  const titleWords = title.split(/\s+/).filter(Boolean)
  const steps = lines(report.steps)
  const env = lines(report.environment)
  const words = (t) => t.trim().split(/\s+/).filter(Boolean).length
  const envText = report.environment.toLowerCase()
  const platform = report.platform
  const wantEnv = platform === 'Web' ? ['browser', 'operating system'] : platform ? ['device', 'app version'] : ['browser or app version', 'operating system']
  const missingEnv = wantEnv.filter((w) => !w.split(' or ').some((part) => envText.includes(part.split(' ')[0])))

  const checks = [
    {
      key: 'title', label: 'Bug title is clear', weight: 15,
      done: titleWords.length >= 4 && title.length <= 120 && !/^(bug|issue|error|problem|not working|broken)\.?$/i.test(title),
      suggestion: !title ? 'Add a title that says what is wrong and where, such as "Log in button stays disabled on the login page".'
        : title.length > 120 ? `Shorten the title to 120 characters or less (now ${title.length}).`
          : 'Make the title more specific: name the feature or screen and what goes wrong.',
    },
    {
      key: 'description', label: 'Description is understandable', weight: 15,
      done: words(report.description) >= 8,
      suggestion: 'Describe the problem in one or two full sentences: where it happens, what goes wrong and who is affected.',
    },
    {
      key: 'steps', label: 'Reproduction steps are complete', weight: 20,
      done: steps.length >= 2,
      suggestion: steps.length === 1 ? 'Add the steps before and after this one, one action per line, so a developer can follow them from the start.'
        : 'Add numbered steps, one action per line, starting from where the user begins.',
    },
    {
      key: 'expected', label: 'Expected result is specified', weight: 15,
      done: words(report.expected) >= 3,
      suggestion: 'Describe what should happen when the user performs this action.',
    },
    {
      key: 'actual', label: 'Actual result is specified', weight: 15,
      done: words(report.actual) >= 3,
      suggestion: 'Describe what actually happened, and copy any error message word for word.',
    },
    {
      key: 'environment', label: 'Environment details are provided', weight: 10,
      done: env.length >= 2 && missingEnv.length === 0,
      suggestion: env.length === 0 ? `Add the ${wantEnv.join(' and ')} where you saw the bug.` : `Add the ${missingEnv.join(' and ') || 'missing details'}.`,
    },
    {
      key: 'evidence', label: 'Supporting evidence is attached', weight: 10,
      done: report.attachments.length > 0,
      suggestion: 'Attach a screenshot of the problem, or a PDF of the console or network log.',
    },
  ]
  const score = checks.reduce((sum, c) => sum + (c.done ? c.weight : 0), 0)
  return { score, checks }
}

const STOP = new Set('the a an and or but to of in on at for with from by is are was were be been it this that then when after before into as i my we our you your not no do does did can cannot should after page'.split(' '))
function tokens(text) {
  return (String(text).toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length > 1 && !STOP.has(w)).map((w) => w.replace(/(ing|ed|es|s)$/, ''))
}
function vector(report) {
  const counts = new Map()
  const add = (text, weight) => tokens(text).forEach((t) => counts.set(t, (counts.get(t) ?? 0) + weight))
  add(report.title, 3)
  add(report.description, 1)
  add(report.actual, 2)
  return counts
}
function cosine(a, b) {
  let dot = 0
  for (const [k, v] of a) dot += v * (b.get(k) ?? 0)
  const norm = (m) => Math.sqrt([...m.values()].reduce((s, v) => s + v * v, 0))
  const d = norm(a) * norm(b)
  return d === 0 ? 0 : dot / d
}

// Similar saved reports by shared wording (an estimate, not semantic understanding).
export function findSimilar(report, saved, { min = 30, limit = 5 } = {}) {
  const mine = vector(report)
  if (mine.size === 0) return []
  return saved
    .filter((s) => s.id !== report.id)
    .map((s) => {
      let score = Math.round(cosine(mine, vector(s)) * 100)
      if (score > 0 && report.category && s.category === report.category) score = Math.min(100, score + 5)
      return { report: s, score }
    })
    .filter((m) => m.score >= min)
    .sort((x, y) => y.score - x.score)
    .slice(0, limit)
}

export function bugReportMarkdown(report) {
  const list = (text, numbered) => {
    const items = lines(text)
    if (items.length === 0) return '_Not provided_'
    return items.map((t, i) => (numbered ? `${i + 1}. ${t}` : `- ${t}`)).join('\n')
  }
  const or = (t) => (t.trim() ? t.trim() : '_Not provided_')
  return [
    `# ${report.id ? `${report.id}: ` : ''}${report.title || 'Untitled bug'}`,
    `- Severity: ${report.severity || 'Not set'}\n- Priority: ${report.priority || 'Not set'}\n- Category: ${report.category || 'Not set'}${report.status ? `\n- Status: ${report.status}` : ''}`,
    `## Description\n${or(report.description)}`,
    `## Preconditions\n${list(report.preconditions)}`,
    `## Steps to reproduce\n${list(report.steps, true)}`,
    `## Expected result\n${or(report.expected)}`,
    `## Actual result\n${or(report.actual)}`,
    `## Environment\n${list(report.environment)}`,
    `## Attachments\n${report.attachments.length ? report.attachments.map((a) => `- ${a.name} (${formatBytes(a.sizeBytes)})`).join('\n') : '_None_'}`,
    '_Drafted with AI help. Severity, priority and category are suggestions until a person confirms them._',
  ].join('\n\n') + '\n'
}

// Fields the user changed since the AI draft: those Regenerate must not overwrite without asking.
export function editedFields(origins) {
  return Object.entries(origins).filter(([, o]) => o === 'edited').map(([k]) => k)
}

// History filtering and sorting.
const RANK = (list, v) => { const i = list.indexOf(v); return i === -1 ? list.length : i }
export function filterReports(reports, { query = '', severity = '', priority = '', category = '', platform = '', since = '' } = {}, now = new Date()) {
  const q = query.trim().toLowerCase()
  const cutoff = since ? new Date(now.getTime() - Number(since) * 86400000).toISOString() : ''
  return reports.filter((r) => (!q || [r.id, r.title, r.description, r.actual].join(' ').toLowerCase().includes(q))
    && (!severity || r.severity === severity) && (!priority || r.priority === priority)
    && (!category || r.category === category) && (!platform || r.platform === platform)
    && (!cutoff || String(r.createdAt) >= cutoff))
}
export function sortReports(reports, sort = 'newest') {
  const list = [...reports]
  const by = {
    newest: (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)),
    oldest: (a, b) => String(a.createdAt).localeCompare(String(b.createdAt)),
    severity: (a, b) => RANK(SEVERITIES, a.severity) - RANK(SEVERITIES, b.severity),
    priority: (a, b) => RANK(PRIORITIES, a.priority) - RANK(PRIORITIES, b.priority),
    title: (a, b) => a.title.localeCompare(b.title),
  }[sort]
  return by ? list.sort(by) : list
}
