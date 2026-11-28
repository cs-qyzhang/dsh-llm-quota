import test from 'node:test'
import assert from 'node:assert/strict'
import { currentUtcMonth } from '../providers/shared.js'
import * as adapter from '../providers/anthropic.js'
import { readProvider } from './provider-test.js'
const { DEFAULT_ENDPOINT, KEY_NAMES, kind, routeFor } = adapter
const read = (ctx, route) => readProvider(adapter, ctx, route)

const ANALYTICS_USAGE_URL = 'https://api.anthropic.com/v1/organizations/analytics/usage'

// Analytics cost rows carry the amount in `cost.amount` (USD cents as decimal
// strings) and the cost type in `group.cost_type`:
// 223.45 + 50.5 + 26.05 = 300 cents, i.e. $3.00 for the month.
const ANALYTICS_COST_RESPONSE = {
  data: [
    {
      starting_at: '2026-11-01T00:00:00Z',
      ending_at: '2026-11-27T00:00:00Z',
      group: { model: 'claude-sonnet-4-5', cost_type: 'tokens' },
      cost: { currency: 'USD', amount: '223.450000', list_amount: '300.000000', requests: 12 },
    },
    {
      starting_at: '2026-11-01T00:00:00Z',
      ending_at: '2026-11-27T00:00:00Z',
      group: { model: null, cost_type: 'web_search' },
      cost: { currency: 'USD', amount: '50.500000', list_amount: '50.500000', requests: null },
    },
    {
      starting_at: '2026-11-01T00:00:00Z',
      ending_at: '2026-11-27T00:00:00Z',
      group: { model: null, cost_type: 'code_execution' },
      cost: { currency: 'USD', amount: '26.050000', list_amount: '26.050000', requests: null },
    },
  ],
  has_more: false,
  next_page: null,
  data_refreshed_at: '2026-11-26T00:00:00Z',
}

const ANALYTICS_USAGE_RESPONSE = {
  data: [
    {
      starting_at: '2026-11-01T00:00:00Z',
      ending_at: '2026-11-27T00:00:00Z',
      group: { model: 'claude-sonnet-4-5' },
      usage: {
        uncached_input_tokens: 100,
        cache_read_input_tokens: 50,
        output_tokens: 25,
        cache_creation: { ephemeral_5m_input_tokens: 10, ephemeral_1h_input_tokens: 5 },
        total_tokens: 190,
        requests: 2,
      },
    },
    {
      starting_at: '2026-11-01T00:00:00Z',
      ending_at: '2026-11-27T00:00:00Z',
      group: { model: null },
      usage: {
        uncached_input_tokens: 5,
        cache_read_input_tokens: 0,
        output_tokens: 1,
        cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 },
        total_tokens: 6,
        requests: 1,
      },
    },
  ],
  has_more: false,
  next_page: null,
  data_refreshed_at: '2026-11-26T00:00:00Z',
}

function fakeCtx(map) {
  return {
    credentials: {
      resolve: async (name) => (map[name] ? { value: map[name] } : undefined),
    },
  }
}

const ok = (body) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) })
const fail = (status) => ({ ok: false, status, text: async () => 'error' })

function mockFetch(handler) {
  const calls = []
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options })
    return handler(String(url))
  }
  return calls
}

const pathOf = (url) => new URL(url).pathname

function route() {
  return { provider: 'anthropic', kind, endpoint: DEFAULT_ENDPOINT }
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

test('read fetches the analytics endpoints and sums cost rows in cents', async () => {
  const calls = mockFetch((url) => {
    const path = pathOf(url)
    if (path === '/v1/organizations/analytics/cost') return ok(ANALYTICS_COST_RESPONSE)
    if (path === '/v1/organizations/analytics/usage') return ok(ANALYTICS_USAGE_RESPONSE)
    return fail(500)
  })

  const result = await read(fakeCtx({ ANTHROPIC_ADMIN_API_KEY: 'sk-ant-admin-test' }), route())

  assert.equal(result.ok, true)
  assert.equal(result.provider, 'anthropic')
  assert.equal(result.kind, 'anthropic')
  assert.equal(result.currency, 'USD')
  assert.equal(result.usedAmount, '3')
  assert.match(result.updatedAt, ISO_RE)
  assert.deepEqual(result.costTypeBreakdown, {
    tokens: '2.2345',
    web_search: '0.505',
    code_execution: '0.2605',
  })
  assert.equal(result.inputTokens, 170)
  assert.equal(result.outputTokens, 26)

  assert.equal(calls.length, 2)
  const costCall = calls.find((call) => pathOf(call.url) === '/v1/organizations/analytics/cost')
  assert.ok(costCall)
  assert.equal(costCall.options.headers['x-api-key'], 'sk-ant-admin-test')
  assert.equal(costCall.options.headers['anthropic-version'], '2023-06-01')
  assert.equal(costCall.options.headers['anthropic-beta'], 'analytics-usage-cost-2026-08-24')

  const url = new URL(costCall.url)
  assert.equal(url.origin + url.pathname, DEFAULT_ENDPOINT)
  assert.ok(url.searchParams.get('starting_at').startsWith(currentUtcMonth().month))
  assert.ok(url.searchParams.get('ending_at'))
  assert.equal(url.searchParams.get('group_by[]'), 'cost_type')
  assert.ok(calls.some((call) => pathOf(call.url) === '/v1/organizations/analytics/usage'))
})

test('read sends cost requests to the route endpoint and usage to the fixed endpoint', async () => {
  const calls = mockFetch((url) => {
    const path = pathOf(url)
    if (path === '/proxy/v1/organizations/analytics/cost') return ok(ANALYTICS_COST_RESPONSE)
    if (path === '/v1/organizations/analytics/usage') return ok(ANALYTICS_USAGE_RESPONSE)
    return fail(500)
  })

  const result = await read(fakeCtx({ ANTHROPIC_ADMIN_KEY: 'key' }), {
    provider: 'anthropic', kind, endpoint: 'https://proxy.example.test/proxy/v1/organizations/analytics/cost',
  })

  assert.equal(result.usedAmount, '3')
  const costCall = calls.find((call) => pathOf(call.url) === '/proxy/v1/organizations/analytics/cost')
  assert.ok(costCall)
  assert.equal(new URL(costCall.url).searchParams.get('group_by[]'), 'cost_type')
  assert.ok(calls.some((call) => pathOf(call.url) === '/v1/organizations/analytics/usage'))
})

test('read paginates analytics results with the next_page cursor', async () => {
  const calls = mockFetch((url) => {
    const target = new URL(url)
    if (target.pathname === '/v1/organizations/analytics/usage') return ok({ data: [], has_more: false, next_page: null })
    if (target.pathname !== '/v1/organizations/analytics/cost') return fail(500)
    if (target.searchParams.get('page') === 'second') {
      return ok({ data: [{ group: { cost_type: 'tokens' }, cost: { currency: 'USD', amount: '50' } }], has_more: false, next_page: null })
    }
    return ok({ data: [{ group: { cost_type: 'tokens' }, cost: { currency: 'USD', amount: '100' } }], has_more: true, next_page: 'second' })
  })

  const result = await read(fakeCtx({ ANTHROPIC_ADMIN_KEY: 'key' }), route())

  assert.equal(result.usedAmount, '1.5')
  assert.deepEqual(result.costTypeBreakdown, { tokens: '1.5' })
  assert.ok(calls.some((call) => new URL(call.url).searchParams.get('page') === 'second'))
})

test('read rejects missing pagination cursors instead of reporting partial cost', async () => {
  mockFetch((url) => {
    const path = pathOf(url)
    if (path === '/v1/organizations/analytics/usage') return ok({ data: [], has_more: false, next_page: null })
    return ok({ data: [{ group: { cost_type: 'tokens' }, cost: { currency: 'USD', amount: '100' } }], has_more: true, next_page: null })
  })
  await assert.rejects(() => read(fakeCtx({ ANTHROPIC_ADMIN_KEY: 'key' }), route()), /invalid quota pagination/)
})

test('read rejects when the cost request fails', async () => {
  mockFetch((url) => {
    const path = pathOf(url)
    if (path === '/v1/organizations/analytics/cost') return fail(403)
    return ok({ data: [], has_more: false, next_page: null })
  })

  await assert.rejects(
    () => read(fakeCtx({ ANTHROPIC_ADMIN_KEY: 'key' }), route()),
    /HTTP 403/,
  )
})

test('read returns missing-credential without calling fetch', async () => {
  const calls = mockFetch(() => ok(ANALYTICS_COST_RESPONSE))

  const result = await read(fakeCtx({}), route())

  assert.equal(result.ok, false)
  assert.equal(result.provider, 'anthropic')
  assert.equal(result.kind, 'anthropic')
  assert.equal(result.reason, 'missing-credential')
  assert.equal(calls.length, 0)
})

test('read throws on an invalid quota payload', async () => {
  mockFetch(() => ok({ data: {} }))

  await assert.rejects(
    () => read(fakeCtx({ ANTHROPIC_ADMIN_KEY: 'sk-ant-admin-test' }), route()),
    /invalid quota response/,
  )

  mockFetch(() => ok({ data: [{ starting_at: '2026-11-01T00:00:00Z' }] }))

  await assert.rejects(
    () => read(fakeCtx({ ANTHROPIC_ADMIN_KEY: 'sk-ant-admin-test' }), route()),
    /invalid quota response/,
  )

  mockFetch(() => ok({ data: [{ group: { cost_type: 'tokens' }, cost: { currency: 'USD', amount: 'n/a' } }] }))

  await assert.rejects(
    () => read(fakeCtx({ ANTHROPIC_ADMIN_KEY: 'sk-ant-admin-test' }), route()),
    /invalid quota response/,
  )
})

test('read tolerates a failing usage request and still returns cost', async () => {
  const calls = mockFetch((url) => {
    const path = pathOf(url)
    if (path === '/v1/organizations/analytics/cost') return ok(ANALYTICS_COST_RESPONSE)
    return fail(500)
  })

  const result = await read(fakeCtx({ ANTHROPIC_ADMIN_KEY: 'sk-ant-admin-test' }), route())

  assert.equal(result.ok, true)
  assert.equal(result.usedAmount, '3')
  assert.equal('inputTokens' in result, false)
  assert.equal('outputTokens' in result, false)
  assert.equal(calls.length, 2)
})

test('routeFor matches only Anthropic API hosts', () => {
  assert.deepEqual(KEY_NAMES, ['ANTHROPIC_ADMIN_KEY', 'ANTHROPIC_ADMIN_API_KEY'])
  assert.equal(DEFAULT_ENDPOINT, 'https://api.anthropic.com/v1/organizations/analytics/cost')
  assert.deepEqual(routeFor('https://api.anthropic.com'), { endpoint: DEFAULT_ENDPOINT, keyNames: KEY_NAMES })
  assert.deepEqual(routeFor('https://api.anthropic.com/v1/messages'), { endpoint: DEFAULT_ENDPOINT, keyNames: KEY_NAMES })
  assert.deepEqual(routeFor('https://claude.com/v1'), { endpoint: DEFAULT_ENDPOINT, keyNames: KEY_NAMES })
  assert.equal(routeFor('https://console.anthropic.com/'), undefined)
  assert.equal(routeFor('https://api.anthropic.com.evil.example/'), undefined)
  assert.equal(routeFor('not a url'), undefined)
})
