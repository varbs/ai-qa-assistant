// Light and dark theme. Your choice is saved in this browser only.
// With no saved choice, the app follows the system setting.
const STORAGE_KEY = 'qa-copilot-theme'

export function savedTheme() {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    return null
  }
}

export function systemTheme() {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme
}

export function saveTheme(theme) {
  try {
    localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // Private mode or storage turned off: the theme still changes for this visit.
  }
}

export function initialTheme() {
  return savedTheme() ?? systemTheme()
}
