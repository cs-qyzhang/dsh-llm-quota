/**
 * Vercel AI Gateway credits (pay-as-you-go). The API key is scoped to a team,
 * so the credits endpoint reports that team's remaining balance and lifetime
 * spend directly; both figures are in USD. An active Token Pass is reported as
 * a separate USD credit with its own reset time and gets its own panel row.
 */

import { toIso, walletBalance } from './shared.js'

export const kind = 'vercel-gateway'
export const hosts = {
  'ai-gateway.vercel.sh': 'https://ai-gateway.vercel.sh/v1/credits',
}

export const view = {
  preset: 'credits',
  title: 'Vercel AI Gateway',
  messages: {
    en: { vercelTokenPass: 'Token Pass remaining' },
    zh: { vercelTokenPass: 'Token Pass 剩余' },
  },
}

/** Credits preset rows plus the Token Pass credit row. */
export function present(data, { formatAmount, resetLabel, row }) {
  const pass = data.tokenPass
  if (!pass) return {}
  const rows = []
  if (data.amount !== undefined) rows.push(row('creditsRemaining', formatAmount(data.currency, data.amount)))
  if (data.totalCredits !== undefined) rows.push(row('creditsPurchased', formatAmount(data.currency, data.totalCredits)))
  if (data.totalUsage !== undefined) rows.push(row('creditsUsed', formatAmount(data.currency, data.totalUsage)))
  const remaining = pass.remaining !== undefined ? formatAmount(data.currency, pass.remaining) : undefined
  rows.push(row('vercelTokenPass', remaining, resetLabel(pass.resetsAt)))
  return { rows }
}

export async function read({ route, credentials, http, nowIso }, _route) {
  const key = await credentials.resolve(route.keyNames)
  if (!key) return { reason: 'missing-credential' }

  const json = await http.json(route.endpoint, {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
  })
  const amount = walletBalance(json?.balance)
  if (amount === undefined) throw new Error('invalid quota response')
  const totalUsage = walletBalance(json?.total_used)

  const result = {
    ok: true,
    provider: route.provider,
    kind,
    currency: 'USD',
    amount,
    updatedAt: nowIso(),
  }
  if (totalUsage !== undefined) result.totalUsage = totalUsage
  const tokenPass = tokenPassOf(json?.token_pass)
  if (tokenPass !== undefined) result.tokenPass = tokenPass
  return result
}

/** `token_pass` is null without an active pass; `remaining` is null while its balance is unreadable. */
function tokenPassOf(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const remaining = walletBalance(value.remaining)
  const resetsAt = toIso(value.resets_at)
  if (remaining === undefined && resetsAt === undefined) return undefined
  return { ...(remaining !== undefined ? { remaining } : {}), ...(resetsAt !== undefined ? { resetsAt } : {}) }
}
