/**
 * OpenRouter credits (pay-as-you-go). `GET /api/v1/credits` reports how much has
 * been purchased and consumed, so the remaining balance is the difference; the
 * endpoint accepts only a Management API key (same `sk-or-v1-…` shape as the
 * inference key, created under Settings → Management Keys). A plain API key
 * reads `GET /api/v1/key` instead, where `limit_remaining` or a `budgets` entry
 * carries the remaining spending capacity for that key.
 */

export const kind = 'openrouter'
export const MANAGEMENT_KEY_NAMES = ['OPENROUTER_MANAGEMENT_KEY', 'OPENROUTER_MANAGEMENT_API_KEY']

export const hosts = {
  'openrouter.ai': 'https://openrouter.ai/api/v1/credits',
}

export const view = {
  preset: 'credits',
  title: 'OpenRouter',
  credentials: [{
    id: 'openrouter-key',
    refs: MANAGEMENT_KEY_NAMES,
    label: { key: 'openrouterKey' },
    hint: { key: 'openrouterKeyHint' },
    placeholder: { key: 'openrouterKeyPlaceholder' },
  }],
  messages: {
    en: {
      openrouterKey: 'OpenRouter management key',
      openrouterKeyHint: 'Used for the OpenRouter credits query. /api/v1/credits accepts only a Management API key created under openrouter.ai → Settings → Management Keys; a plain OPENROUTER_API_KEY works too and then reports the key\'s remaining limit instead of the account credits.',
      openrouterKeyPlaceholder: 'sk-or-v1-…',
    },
    zh: {
      openrouterKey: 'OpenRouter Management Key',
      openrouterKeyHint: '用于 OpenRouter 额度查询。/api/v1/credits 只接受在 openrouter.ai → Settings → Management Keys 创建的 Management API Key；普通 OPENROUTER_API_KEY 也可用，此时展示该 Key 的剩余额度而非账户余额。',
      openrouterKeyPlaceholder: 'sk-or-v1-…',
    },
  },
}

export async function read({ route, credentials, http, nowIso }) {
  const key = await credentials.resolve([...MANAGEMENT_KEY_NAMES, ...(route.keyNames ?? [])])
  if (!key) return { reason: 'missing-credential' }

  const headers = { Authorization: `Bearer ${key}` }
  let json
  try {
    json = await http.json(route.endpoint, { headers })
  } catch (error) {
    const fallback = keyEndpoint(route.endpoint)
    if (!fallback || !isCredentialRejection(error)) throw error
    return fromKey(await http.json(fallback, { headers }), route, nowIso)
  }
  return fromCredits(json, route, nowIso)
}

function fromCredits(json, route, nowIso) {
  const totalCredits = numberOf(json?.data?.total_credits)
  if (totalCredits === undefined) throw new Error('invalid quota response')
  const totalUsage = numberOf(json?.data?.total_usage) ?? 0

  return {
    ok: true,
    provider: route.provider,
    kind,
    currency: 'USD',
    amount: decimal(Math.max(0, totalCredits - totalUsage)),
    totalCredits: decimal(totalCredits),
    totalUsage: decimal(totalUsage),
    updatedAt: nowIso(),
  }
}

function fromKey(json, route, nowIso) {
  const quota = keyQuota(json?.data)
  if (!quota) throw new Error('invalid quota response')
  const remaining = Math.max(0, quota.remaining)

  const result = {
    ok: true,
    provider: route.provider,
    kind,
    currency: 'USD',
    amount: decimal(remaining),
    updatedAt: nowIso(),
  }
  if (quota.credits !== undefined) {
    result.totalCredits = decimal(Math.max(0, quota.credits))
    result.totalUsage = decimal(Math.max(0, quota.credits - remaining))
  }
  return result
}

/** The key endpoint reports either the key's own credit limit or a budget that caps it. */
function keyQuota(data) {
  const remaining = numberOf(data?.limit_remaining)
  if (remaining !== undefined) return { remaining, credits: numberOf(data?.limit) }
  const budget = [data?.effective_budget, ...(Array.isArray(data?.budgets) ? data.budgets : [])]
    .find((entry) => numberOf(entry?.remaining_usd) !== undefined)
  const budgetRemaining = numberOf(budget?.remaining_usd)
  if (budgetRemaining !== undefined) return { remaining: budgetRemaining, credits: numberOf(budget?.limit_usd) }
  return undefined
}

function keyEndpoint(endpoint) {
  let url
  try {
    url = new URL(endpoint)
  } catch {
    return undefined
  }
  if (!url.pathname.endsWith('/credits')) return undefined
  url.pathname = `${url.pathname.slice(0, -'/credits'.length)}/key`
  return url.toString()
}

function isCredentialRejection(error) {
  return /^(?:invalid JSON response \()?HTTP (?:401|403)\b/.test(String(error?.message ?? ''))
}

function numberOf(value) {
  if (value === undefined || value === null || value === '') return undefined
  const number = Number(value)
  return Number.isFinite(number) ? number : undefined
}

/** Keep the computed difference from surfacing floating-point tails. */
function decimal(value) {
  return String(Number(value.toFixed(6)))
}
