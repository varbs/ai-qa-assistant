import { DEFAULT_PREFERENCES } from './projectStore.js'

// How projects look: colors, symbols and labels. Status always has a symbol and a word, never color alone.

export const PROJECT_COLOR = {
  blue: { fg: 'var(--blue)', bg: 'var(--bluesoft)', label: 'Blue' },
  teal: { fg: 'var(--teal)', bg: 'var(--tealsoft)', label: 'Teal' },
  green: { fg: 'var(--good)', bg: 'var(--goodsoft)', label: 'Green' },
  amber: { fg: 'var(--orange)', bg: 'var(--orangesoft)', label: 'Amber' },
  red: { fg: 'var(--bad)', bg: 'var(--badsoft)', label: 'Red' },
  purple: { fg: 'var(--violet)', bg: 'var(--violetsoft)', label: 'Purple' },
}

export const ICON_LABEL = {
  folder: 'Folder', globe: 'Globe', phone: 'Phone', monitor: 'Monitor', server: 'Server', cart: 'Cart', book: 'Book', shield: 'Shield',
}

export const PROJECT_STATUS_STYLE = {
  Active: { symbol: '●', tone: 'badge-good' },
  'On Hold': { symbol: '❚❚', tone: 'badge-warn' },
  Completed: { symbol: '✓', tone: 'badge-blue' },
  Archived: { symbol: '▣', tone: 'badge-neutral' },
}

export const projectStatusOf = (project) => (project.archived ? 'Archived' : project.status)

/** "—" with a reason when a number has no data source yet. */
export const countText = (value) => (value === null || value === undefined ? '—' : String(value))

export const ENV_NOTE = 'Environment URLs are saved as project configuration. QA Copilot will not automatically access these websites.'

export const EMPTY_PROJECT = {
  name: '', description: '', applicationType: 'Web Application', status: 'Active', platforms: ['Web'],
  environments: { development: '', staging: '', production: '' }, icon: 'folder', color: 'blue', preferences: DEFAULT_PREFERENCES,
}

/** The order fields appear in, for the error summary links. */
export const FIELD_ORDER = ['name', 'description', 'applicationType', 'status', 'platforms', 'environments.development', 'environments.staging', 'environments.production']
export const FIELD_LABEL = {
  name: 'Project name', description: 'Description', applicationType: 'Application type', status: 'Project status', platforms: 'Platform',
  'environments.development': 'Development URL', 'environments.staging': 'Staging URL', 'environments.production': 'Production URL',
}
export const fieldId = (prefix, field) => `${prefix}-${field.replace('.', '-')}`
