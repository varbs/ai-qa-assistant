import { postJson } from '../../api/client.js'

export async function getJson(url) {
  let response
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(15000) })
  } catch (err) {
    throw new Error('Cannot reach the server. Is the backend running?', { cause: err })
  }
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(data?.error || `Request failed with status ${response.status}`)
    error.status = response.status
    throw error
  }
  return data
}

export const liveApi = {
  browsers: () => getJson('/api/live/browsers'),
  checkUrls: (urls) => postJson('/api/live/check-urls', { urls }, { timeoutMs: 30000 }),
  start: (body) => postJson('/api/live/runs', body, { timeoutMs: 30000 }),
  state: (id) => getJson(`/api/live/runs/${id}`),
  pause: (id) => postJson(`/api/live/runs/${id}/pause`, {}),
  resume: (id) => postJson(`/api/live/runs/${id}/resume`, {}),
  stop: (id) => postJson(`/api/live/runs/${id}/stop`, {}, { timeoutMs: 30000 }),
  answer: (id, approvalId, decision) => postJson(`/api/live/runs/${id}/answer`, { approvalId, decision }),
  retry: (id, urlIds, credentials) => postJson(`/api/live/runs/${id}/retry`, { urlIds, ...(credentials && { credentials }) }),
  cross: (id, requirements) => postJson(`/api/live/runs/${id}/cross-reference`, { requirements }, { timeoutMs: 5 * 60 * 1000 }),
  screenshotUrl: (id, shot) => `/api/live/runs/${id}/screenshots/${shot}`,
}

export const ACTIVE = ['running', 'paused', 'waiting']

export const DEFAULT_SETTINGS = {
  mode: 'page', browser: 'chromium', viewport: { preset: 'desktop', width: 1280, height: 800 }, auth: 'public',
  maxPages: 5, depth: 1, timeoutSec: 20, capture: { screenshots: true, console: true, network: true },
}
