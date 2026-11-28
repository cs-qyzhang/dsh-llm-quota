import test from 'node:test'
import assert from 'node:assert/strict'
import * as adapter from '../providers/together.js'
import { readProvider } from './provider-test.js'

const read = (ctx, route) => readProvider(adapter, ctx, route)

const WHOAMI_RESPONSE = {
  type: 'project_api_key',
  api_key: { id: 'key-1' },
  organization: { id: 'org-1', name: 'Acme' },
  project: { id: 'proj-1', name: 'default', slug: 'default' },
}

function usageResponse(extra = {}) {
  return {
    object: 'list',
    organization_id: 'org-1',
    billing_period: '2026-11',
    currency: 'USD',
    data: [{ date: '2026-11-01', line_items: [{ cost: '0.25' }, { cost: '0.75' }] }],
    next_cursor: null,
    ...extra,
  }
}

function fakeCtx(map) {
  return {
    credentials: {
      resolve: async (name) => (map[name] ? { value: map[name] } : undefined),
    },
  }
}

function mockFetch(payload) {
  const calls = []
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options })
    const body = typeof payload === 'function' ? payload(String(url)) : payload
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify(body),
    }
  }
  return calls
}

function route(extra = {}) {
  return {
    provider: 'together',
    kind: adapter.kind,
    endpoint: 'https://api.together.ai/v1/billing/usage',
    keyNames: ['TOGETHER_API_KEY'],
    ...extra,
  }
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const isUsage = (url) => new URL(url).pathname === '/v1/billing/usage'

test('read sums line-item costs and sends the discovered organization id', async () => {
  const calls = mockFetch((url) => (url.includes('/v3/whoami') ? WHOAMI_RESPONSE : usageResponse()))

  const result = await read(fakeCtx({ TOGETHER_API_KEY: 'tg-test' }), route())

  assert.equal(result.ok, true)
  assert.equal(result.provider, 'together')
  assert.equal(result.kind, 'together')
  assert.equal(result.currency, 'USD')
  assert.equal(result.usedAmount, '1')
  assert.match(result.updatedAt, ISO_RE)

  assert.equal(calls.length, 2)
  assert.equal(calls[0].url, 'https://api.together.ai/v3/whoami')
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tg-test')
  const usage = new URL(calls[1].url)
  assert.equal(usage.origin + usage.pathname, 'https://api.together.ai/v1/billing/usage')
  assert.match(usage.searchParams.get('month'), /^\d{4}-\d{2}$/)
  assert.equal(usage.searchParams.get('organization_id'), 'org-1')
  assert.equal(calls[1].options.headers.Authorization, 'Bearer tg-test')
})

test('read follows next_cursor pagination and accumulates every page', async () => {
  const calls = mockFetch((url) => {
    const target = new URL(url)
    if (target.pathname === '/v3/whoami') return WHOAMI_RESPONSE
    if (target.searchParams.get('after') === 'cursor-2') {
      return usageResponse({
        data: [{ date: '2026-11-03', line_items: [{ cost: '0.5' }] }],
        next_cursor: null,
      })
    }
    return usageResponse({
      data: [{ date: '2026-11-02', line_items: [{ cost: '1.25' }] }],
      next_cursor: 'cursor-2',
    })
  })

  const result = await read(fakeCtx({ TOGETHER_API_KEY: 'tg-test' }), route())

  assert.equal(result.ok, true)
  assert.equal(result.usedAmount, '1.75')
  const usageCalls = calls.filter((call) => isUsage(call.url))
  assert.equal(usageCalls.length, 2)
  assert.equal(new URL(usageCalls[0].url).searchParams.get('after'), null)
  assert.equal(new URL(usageCalls[1].url).searchParams.get('after'), 'cursor-2')
})

test('read rejects repeated cursors and endless pagination as temporary failures', async () => {
  mockFetch((url) => {
    const target = new URL(url)
    if (target.pathname === '/v3/whoami') return WHOAMI_RESPONSE
    return usageResponse({ next_cursor: 'same' })
  })
  await assert.rejects(() => read(fakeCtx({ TOGETHER_API_KEY: 'tg-test' }), route()), /invalid quota pagination/)

  mockFetch((url) => {
    const target = new URL(url)
    if (target.pathname === '/v3/whoami') return WHOAMI_RESPONSE
    return usageResponse({ next_cursor: `next-${target.searchParams.get('after') ?? '0'}` })
  })
  await assert.rejects(
    () => read(fakeCtx({ TOGETHER_API_KEY: 'tg-test' }), route()),
    /quota response exceeds pagination limit/,
  )
})

test('read prefers route.organizationId and skips discovery', async () => {
  const calls = mockFetch(usageResponse())

  const result = await read(fakeCtx({ TOGETHER_API_KEY: 'tg-test' }), route({ organizationId: 'org-custom' }))

  assert.equal(result.ok, true)
  assert.equal(calls.length, 1)
  assert.equal(new URL(calls[0].url).searchParams.get('organization_id'), 'org-custom')
})

test('read omits organization_id when discovery yields nothing', async () => {
  const calls = []
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options })
    if (String(url).includes('/v3/whoami')) return { ok: false, status: 404, text: async () => 'no access' }
    return { ok: true, status: 200, text: async () => JSON.stringify(usageResponse({ currency: undefined })) }
  }

  const result = await read(fakeCtx({ TOGETHER_API_KEY: 'tg-test' }), route())

  assert.equal(result.ok, true)
  assert.equal(result.currency, 'USD')
  assert.equal(new URL(calls[1].url).searchParams.get('organization_id'), null)
})

test('read returns missing-credential without calling fetch', async () => {
  const calls = mockFetch(usageResponse())

  const result = await read(fakeCtx({}), route())

  assert.equal(result.ok, false)
  assert.equal(result.provider, 'together')
  assert.equal(result.kind, 'together')
  assert.equal(result.reason, 'missing-credential')
  assert.equal(calls.length, 0)
})

test('read throws on invalid quota payloads', async () => {
  mockFetch({})
  await assert.rejects(() => read(fakeCtx({ TOGETHER_API_KEY: 'tg-test' }), route()), /invalid quota response/)

  mockFetch((url) => (url.includes('/v3/whoami') ? WHOAMI_RESPONSE : usageResponse({
    data: [{ line_items: [{ cost: 'n/a' }] }],
  })))
  await assert.rejects(() => read(fakeCtx({ TOGETHER_API_KEY: 'tg-test' }), route()), /invalid quota response/)
})
