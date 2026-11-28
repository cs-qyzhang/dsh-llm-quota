/**
 * Anthropic month-to-date organization spend (usage-type quota).
 *
 * Anthropic exposes no balance endpoint, so the plugin reports the current
 * UTC month's rated cost from the Usage and Cost Analytics API. Reading needs
 * the organization Admin API key (sk-ant-admin...) created in the Claude
 * Console, never the inference API key used for Messages requests; the key's
 * `read:analytics` scope covers both analytics endpoints. `routeFor` lets the
 * integration side swap the profile's credential reference for that key.
 * Amounts are decimal strings in USD cents ("123.45" = $1.23); analytics data
 * typically refreshes within four hours of the underlying usage.
 */

import { currentUtcMonth, decimalAmount } from './shared.js'

export const kind = 'anthropic'
export const DEFAULT_ENDPOINT = 'https://api.anthropic.com/v1/organizations/analytics/cost'
export const KEY_NAMES = ['ANTHROPIC_ADMIN_KEY', 'ANTHROPIC_ADMIN_API_KEY']

const ANALYTICS_USAGE_ENDPOINT = 'https://api.anthropic.com/v1/organizations/analytics/usage'
const ANTHROPIC_VERSION = '2023-06-01'
const ANALYTICS_BETA = 'analytics-usage-cost-2026-08-24'
const MAX_PAGES = 100

export const hosts = {
  'api.anthropic.com': DEFAULT_ENDPOINT,
}

export function routeFor(baseURL) {
  const hostname = hostnameOf(baseURL)
  if (hostname === 'api.anthropic.com' || hostname === 'claude.com') {
    return { endpoint: DEFAULT_ENDPOINT, keyNames: KEY_NAMES }
  }
  return undefined
}

export const view = {
  preset: 'usage', title: 'Anthropic', errors: { 'missing-credential': { key: 'missingAdminKey' } },
  credentials: [{ id: 'admin-key', refs: [...KEY_NAMES, 'OPENAI_ADMIN_KEY', 'OPENAI_ADMIN_API_KEY'], label: { key: 'adminKey' }, hint: { key: 'adminKeyHint' }, placeholder: { key: 'adminKeyPlaceholder' } }],
}

export function route({ inference }) {
  const match = routeFor(inference.baseURL)
  return match ? { kind, ...match } : undefined
}

export async function read({ route, credentials, http, nowIso }, _route) {
  const key = await credentials.resolve(route.keyNames?.length ? route.keyNames : KEY_NAMES)
  if (!key) return { reason: 'missing-credential' }

  const { startIso, endIso } = currentUtcMonth()
  const range = `starting_at=${encodeURIComponent(startIso)}&ending_at=${encodeURIComponent(endIso)}`
  const headers = {
    'x-api-key': key,
    'anthropic-version': ANTHROPIC_VERSION,
    'anthropic-beta': ANALYTICS_BETA,
    Accept: 'application/json',
  }
  const costEndpoint = route.endpoint ?? DEFAULT_ENDPOINT

  // Token counts are best-effort extras on top of the cost result.
  const [items, usageRows] = await Promise.all([
    fetchPages(http, `${costEndpoint}?${range}&group_by%5B%5D=cost_type`, headers)
      .then(analyticsCostItemsOf),
    fetchPages(http, `${ANALYTICS_USAGE_ENDPOINT}?${range}`, headers)
      .then(analyticsUsageRowsOf)
      .catch(() => undefined),
  ])

  let totalCents = 0
  const centsByType = new Map()
  for (const item of items) {
    const cents = Number(item?.amount ?? 0)
    if (!Number.isFinite(cents)) throw new Error('invalid quota response')
    totalCents += cents
    const costType = typeof item?.cost_type === 'string' && item.cost_type ? item.cost_type : 'unknown'
    centsByType.set(costType, (centsByType.get(costType) ?? 0) + cents)
  }

  const result = {
    ok: true,
    provider: route.provider,
    kind,
    currency: 'USD',
    // `amount` is in cents; convert to dollars before normalizing.
    usedAmount: decimalAmount(totalCents / 100),
    updatedAt: nowIso(),
  }
  if (centsByType.size > 0) {
    result.costTypeBreakdown = Object.fromEntries(
      [...centsByType].map(([costType, cents]) => [costType, decimalAmount(cents / 100)]),
    )
  }
  const tokens = tokensOf(usageRows)
  if (tokens) Object.assign(result, tokens)
  return result
}

async function fetchPages(http, url, headers) {
  const pages = []
  const cursors = new Set()
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const json = await http.json(url, { headers })
    if (!Array.isArray(json?.data)) throw new Error('invalid quota response')
    pages.push(json)
    const cursor = typeof json.next_page === 'string' && json.next_page ? json.next_page : undefined
    if (!json.has_more) return pages
    if (!cursor || cursors.has(cursor)) throw new Error('invalid quota pagination')
    cursors.add(cursor)
    const next = new URL(url)
    next.searchParams.set('page', cursor)
    url = next.toString()
  }
  throw new Error('quota response exceeds pagination limit')
}

/**
 * Pull `{ amount, cost_type }` items out of Analytics cost pages: each row
 * carries its amount in `cost` and its cost type in `group`.
 */
function analyticsCostItemsOf(pages) {
  const items = []
  for (const page of pages) {
    for (const row of page.data) {
      const cost = row?.cost
      if (!cost || typeof cost !== 'object' || !Number.isFinite(Number(cost.amount ?? 0))) {
        throw new Error('invalid quota response')
      }
      const costType = typeof row.group?.cost_type === 'string' && row.group.cost_type ? row.group.cost_type : 'unknown'
      items.push({ amount: cost.amount, cost_type: costType })
    }
  }
  return items
}

/** Pull the per-row `usage` metrics out of Analytics usage pages. */
function analyticsUsageRowsOf(pages) {
  const rows = []
  for (const page of pages) {
    for (const row of page.data) {
      const usage = row?.usage
      if (!usage || typeof usage !== 'object') throw new Error('invalid quota response')
      rows.push(usage)
    }
  }
  return rows
}

/** Best-effort token totals; anything unexpected just drops the extras. */
function tokensOf(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return undefined
  let inputTokens = 0
  let outputTokens = 0
  for (const row of rows) {
    const numbers = [
      Number(row?.uncached_input_tokens ?? 0),
      Number(row?.cache_read_input_tokens ?? 0),
      Number(row?.cache_creation?.ephemeral_5m_input_tokens ?? 0),
      Number(row?.cache_creation?.ephemeral_1h_input_tokens ?? 0),
      Number(row?.output_tokens ?? 0),
    ]
    if (!numbers.every(Number.isFinite)) return undefined
    inputTokens += numbers[0] + numbers[1] + numbers[2] + numbers[3]
    outputTokens += numbers[4]
  }
  return { inputTokens, outputTokens }
}

function hostnameOf(baseURL) {
  try {
    return new URL(baseURL).hostname
  } catch {
    return undefined
  }
}
