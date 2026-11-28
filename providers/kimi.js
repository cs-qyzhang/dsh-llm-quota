/**
 * Kimi For Coding quota. This is the coding-plan usages endpoint, not the
 * Moonshot open-platform balance API.
 */

import { clampPercent, toIso } from './shared.js'

export const kind = 'kimi'
export const hosts = {
  'api.kimi.com': 'https://api.kimi.com/coding/v1/usages',
}

export const view = { preset: 'plan', title: 'Kimi' }

export async function read({ route, credentials, http, nowIso }, _route) {
  const key = await credentials.resolve(route.keyNames)
  if (!key) return { reason: 'missing-credential' }

  const json = await http.json(route.endpoint, {
    headers: { Authorization: `Bearer ${key}` },
  })
  const usages = json?.usages ?? {}
  const fiveHour = fromUsedRatio(usages.limit_5h)
  const weekly = fromUsedRatio(usages.limit_7d)
  const monthly = fromUsedRatio(usages.limit_month_total)

  // `usages` windows are presence-driven: the payload omits the windows a plan does not have.
  if (!fiveHour && !weekly && !monthly) throw new Error('invalid quota response')

  return {
    ok: true,
    provider: route.provider,
    kind: 'kimi',
    fiveHour,
    weekly,
    monthly,
    updatedAt: nowIso(),
  }
}

function fromUsedRatio(entry) {
  const usedRatio = toRatio(entry?.used_ratio)
  if (usedRatio === undefined) return undefined
  const usedPercent = clampPercent(Math.round(usedRatio * 100))
  return {
    usedPercent,
    remainingPercent: clampPercent(100 - usedPercent),
    resetAt: toIso(entry.reset_time),
  }
}

// `used_ratio` is a 0..1 used fraction, served as a number or a decimal string.
function toRatio(value) {
  const ratio = typeof value === 'string' && value.trim() ? Number(value) : value
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return undefined
  return Math.min(1, Math.max(0, ratio))
}
