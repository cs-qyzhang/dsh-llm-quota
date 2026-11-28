/**
 * OpenCode Go subscription quota (opencode.ai Go usage endpoint).
 *
 * The endpoint is `GET /inference/go/v1/usage` on opencode.ai and answers with
 * three billing windows: `rolling` (5-hour rolling window, 20% of the monthly
 * cap), `weekly` (50%), and `monthly` (100%). Each window carries
 * `status: "ok" | "rate-limited"`, `percent` (0-100), and `resetsAt` (ISO 8601).
 *
 * `percent` is the USED share of the window cap, not the remaining share:
 * community consumers of the same upstream route (opencode-plan-usage,
 * dsh-llm-opencode-go-live overlay design) render it as a usage progress bar
 * that reads 0% on a fresh window and fills to 100% when
 * `status: "rate-limited"` kicks in. Hence `usedPercent = percent` and
 * `remainingPercent = 100 - percent`.
 *
 * `hosts` is intentionally empty: OpenCode Zen and Go share the opencode.ai
 * hostname, so host matching cannot tell them apart. Routing distinguishes Go
 * by URL path via `routeFor` (integration side, `resolve.js`): only
 * `/inference/go` paths are Go, plain `/inference` URLs are not.
 */

import { clampPercent, toIso } from './shared.js'
import { mergeNames } from './view-helpers.js'

export const kind = 'opencode-go'
export const hosts = {}

export const KEY_NAMES = ['OPENCODE_GO_API_KEY', 'OPENCODE_API_KEY']
export const DEFAULT_ENDPOINT = 'https://opencode.ai/inference/go/v1/usage'

const GO_PATH_PREFIX = '/inference/go'

/**
 * Map an OpenCode baseURL to the Go usage endpoint. Only `/inference/go`
 * paths are Go; plain `/inference` URLs are other OpenCode products and
 * return undefined.
 */
export function routeFor(baseURL) {
  let url
  try {
    url = new URL(baseURL)
  } catch {
    return undefined
  }
  if (url.hostname !== 'opencode.ai') return undefined
  const path = url.pathname.replace(/\/+$/, '')
  const isGo = path === GO_PATH_PREFIX || path.startsWith(`${GO_PATH_PREFIX}/`)
  if (!isGo) return undefined
  return { endpoint: DEFAULT_ENDPOINT }
}

export function route({ inference }) {
  const match = routeFor(inference.baseURL)
  return match ? { kind, ...match, keyNames: mergeNames(KEY_NAMES, inference.keyNames) } : undefined
}

export const view = { preset: 'plan', title: 'OpenCode Go' }

export async function read({ route, credentials, http, nowIso }, _route) {
  const key = await credentials.resolve(route.keyNames ?? KEY_NAMES)
  if (!key) return { reason: 'missing-credential' }

  const endpoint = route.endpoint ?? DEFAULT_ENDPOINT
  const json = await http.json(endpoint, {
    headers: { Authorization: `Bearer ${key}` },
  })
  const usage = json?.usage
  const fiveHour = fromWindow(usage?.rolling)
  const weekly = fromWindow(usage?.weekly)
  const monthly = fromWindow(usage?.monthly)
  if (!fiveHour || !weekly) throw new Error('invalid quota response')

  const result = {
    ok: true,
    provider: route.provider,
    kind: 'opencode-go',
    fiveHour,
    weekly,
    updatedAt: nowIso(),
  }
  if (monthly) result.monthly = monthly
  if (isRateLimited(usage)) result.status = 'rate-limited'
  return result
}

function fromWindow(entry) {
  if (!entry || typeof entry !== 'object') return undefined
  const percent = Number(entry.percent)
  if (!Number.isFinite(percent)) return undefined
  const usedPercent = clampPercent(Math.round(percent))
  return {
    usedPercent,
    remainingPercent: clampPercent(100 - usedPercent),
    resetAt: toIso(entry.resetsAt),
  }
}

function isRateLimited(usage) {
  return [usage?.rolling, usage?.weekly, usage?.monthly].some(
    (entry) => entry?.status === 'rate-limited',
  )
}
