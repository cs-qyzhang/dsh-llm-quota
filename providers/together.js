/**
 * Together AI month-to-date billing usage (pay-as-you-go).
 *
 * The billing usage API reports per-period cost line items grouped into time
 * windows, so the plugin shows the current month's rated cost in USD. The
 * endpoint is beta and enabled per organization; accounts without access get
 * a 404 and see a temporary failure. Requests carry the caller's organization
 * id (`route.organizationId` or discovered from the whoami endpoint) and walk
 * `next_cursor` pagination over the month's windows.
 */

import { currentUtcMonth, decimalAmount } from './shared.js'

export const kind = 'together'
export const hosts = {
  'api.together.ai': 'https://api.together.ai/v1/billing/usage',
}

export const view = { preset: 'usage', title: 'Together AI' }

// A read walks at most MAX_PAGES pages and fails past that.
const MAX_PAGES = 100

export async function read({ route, credentials, http, nowIso }, _route) {
  const key = await credentials.resolve(route.keyNames)
  if (!key) return { reason: 'missing-credential' }

  const headers = { Authorization: `Bearer ${key}`, Accept: 'application/json' }
  const { month } = currentUtcMonth()
  const query = new URLSearchParams({ month })
  const organizationId = typeof route.organizationId === 'string' && route.organizationId
    ? route.organizationId
    : await discoverOrganizationId(http, route.endpoint, headers)
  if (organizationId) query.set('organization_id', organizationId)

  let total = 0
  let currency
  const cursors = new Set()
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const json = await http.json(`${route.endpoint}?${query}`, { headers })
    if (!Array.isArray(json?.data)) throw new Error('invalid quota response')
    if (currency === undefined) {
      currency = typeof json?.currency === 'string' && json.currency ? json.currency : 'USD'
    }
    for (const bucket of json.data) {
      const items = Array.isArray(bucket?.line_items) ? bucket.line_items : []
      for (const item of items) {
        const cost = Number(item?.cost ?? 0)
        if (!Number.isFinite(cost)) throw new Error('invalid quota response')
        total += cost
      }
    }
    const cursor = typeof json?.next_cursor === 'string' && json.next_cursor ? json.next_cursor : undefined
    if (!cursor) {
      return {
        ok: true,
        provider: route.provider,
        kind,
        currency,
        usedAmount: decimalAmount(total),
        updatedAt: nowIso(),
      }
    }
    if (cursors.has(cursor)) throw new Error('invalid quota pagination')
    cursors.add(cursor)
    query.set('after', cursor)
  }
  throw new Error('quota response exceeds pagination limit')
}

/** Organization id of the key's organization; discovery is best-effort. */
async function discoverOrganizationId(http, endpoint, headers) {
  const url = whoamiUrlOf(endpoint)
  if (!url) return undefined
  try {
    const json = await http.json(url, { headers })
    const id = json?.organization?.id
    return typeof id === 'string' && id ? id : undefined
  } catch {
    return undefined
  }
}

function whoamiUrlOf(endpoint) {
  try {
    return `${new URL(endpoint).origin}/v3/whoami`
  } catch {
    return undefined
  }
}
