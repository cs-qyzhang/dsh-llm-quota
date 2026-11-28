import test from 'node:test'
import assert from 'node:assert/strict'
import * as adapter from '../providers/openrouter.js'
import { readProvider } from './provider-test.js'

const { kind, MANAGEMENT_KEY_NAMES } = adapter
const CREDITS_ENDPOINT = adapter.hosts['openrouter.ai']
const KEY_ENDPOINT = 'https://openrouter.ai/api/v1/key'
const read = (ctx, route) => readProvider(adapter, ctx, route)

const KEY_RESPONSE = {
  data: {
    label: 'or-key',
    is_management_key: false,
    limit: 500,
    limit_reset: 'weekly',
    limit_remaining: 406.5,
    budgets: [],
    effective_budget: null,
    usage: 420,
  },
}

function fakeCtx(map) {
  return {
    credentials: {
      resolve: async (name) => (map[name] ? { value: map[name] } : undefined),
    },
  }
}

function mockFetch(t, handler) {
  const original = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options })
    const { body, rawText, status = 200 } = handler(String(url), calls.length)
    return {
      ok: status < 400,
      status,
      text: async () => (rawText !== undefined ? rawText : JSON.stringify(body)),
    }
  }
  t.after(() => {
    globalThis.fetch = original
  })
  return calls
}

function route(keyNames = ['OPENROUTER_API_KEY']) {
  return { provider: 'openrouter', kind, endpoint: CREDITS_ENDPOINT, keyNames }
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

test('reads credits as a USD balance and prefers the management key', async (t) => {
  const calls = mockFetch(t, () => ({ body: { data: { total_credits: 20, total_usage: 4.5 } } }))

  const result = await read(fakeCtx({ OPENROUTER_MANAGEMENT_KEY: 'mgmt-key', OPENROUTER_API_KEY: 'or-key' }), route())

  assert.equal(result.ok, true)
  assert.equal(result.provider, 'openrouter')
  assert.equal(result.kind, 'openrouter')
  assert.equal(result.currency, 'USD')
  assert.equal(result.amount, '15.5')
  assert.equal(result.totalCredits, '20')
  assert.equal(result.totalUsage, '4.5')
  assert.match(result.updatedAt, ISO_RE)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, CREDITS_ENDPOINT)
  assert.equal(calls[0].options.headers.Authorization, 'Bearer mgmt-key')
})

test('falls back to the key endpoint when the credits endpoint rejects the key', async (t) => {
  for (const status of [401, 403]) {
    const calls = mockFetch(t, (_url, count) => (
      count === 1
        ? { body: { error: { code: status, message: 'Only management keys can perform this operation' } }, status }
        : { body: KEY_RESPONSE }
    ))

    const result = await read(fakeCtx({ OPENROUTER_API_KEY: 'or-key' }), route())

    assert.equal(result.ok, true)
    assert.equal(result.kind, 'openrouter')
    assert.equal(result.currency, 'USD')
    assert.equal(result.amount, '406.5')
    assert.equal(result.totalCredits, '500')
    assert.equal(result.totalUsage, '93.5')
    assert.deepEqual(calls.map((call) => call.url), [CREDITS_ENDPOINT, KEY_ENDPOINT])
    assert.equal(calls[1].options.headers.Authorization, 'Bearer or-key')
  }
})

test('falls back to the key endpoint when the credits error body is not JSON', async (t) => {
  const calls = mockFetch(t, (_url, count) => (
    count === 1
      ? { rawText: '<html>502 Bad Gateway</html>', status: 401 }
      : { body: KEY_RESPONSE }
  ))

  const result = await read(fakeCtx({ OPENROUTER_API_KEY: 'or-key' }), route())

  assert.equal(result.ok, true)
  assert.equal(result.amount, '406.5')
  assert.deepEqual(calls.map((call) => call.url), [CREDITS_ENDPOINT, KEY_ENDPOINT])
})

test('reads the remaining budget when the key has no credit limit', async (t) => {
  const calls = mockFetch(t, (_url, count) => (
    count === 1
      ? { body: { error: { code: 403, message: 'Only management keys can perform this operation' } }, status: 403 }
      : {
          body: {
            data: {
              limit: null,
              limit_remaining: null,
              usage: 12,
              budgets: [{ scope: 'workspace', limit_usd: 100, spend_usd: 25, remaining_usd: 75 }],
              effective_budget: { scope: 'guardrail', limit_usd: 80, spend_usd: 20, remaining_usd: 60 },
            },
          },
        }
  ))

  const result = await read(fakeCtx({ OPENROUTER_API_KEY: 'or-key' }), route())

  assert.equal(result.amount, '60')
  assert.equal(result.totalCredits, '80')
  assert.equal(result.totalUsage, '20')
  assert.equal(calls.length, 2)
  assert.equal(calls[1].url, KEY_ENDPOINT)
})

test('reads the first budget entry when no effective budget is set', async (t) => {
  mockFetch(t, (_url, count) => (
    count === 1
      ? { body: { error: { code: 403, message: 'Only management keys can perform this operation' } }, status: 403 }
      : {
          body: {
            data: {
              limit: null,
              limit_remaining: null,
              budgets: [{ scope: 'workspace', limit_usd: 100, spend_usd: 25, remaining_usd: 75 }],
              effective_budget: null,
            },
          },
        }
  ))

  const result = await read(fakeCtx({ OPENROUTER_API_KEY: 'or-key' }), route())

  assert.equal(result.amount, '75')
  assert.equal(result.totalCredits, '100')
  assert.equal(result.totalUsage, '25')
})

test('reports a missing credential without calling upstream', async (t) => {
  const calls = mockFetch(t, () => ({ body: KEY_RESPONSE }))

  const result = await read(fakeCtx({}), route())

  assert.equal(result.ok, false)
  assert.equal(result.reason, 'missing-credential')
  assert.equal(calls.length, 0)
})

test('rejects invalid credits payloads without falling back', async (t) => {
  const calls = mockFetch(t, () => ({ body: { data: {} } }))

  await assert.rejects(() => read(fakeCtx({ OPENROUTER_API_KEY: 'or-key' }), route()), /invalid quota response/)
  assert.equal(calls.length, 1)
})

test('rejects key payloads that carry no remaining figure', async (t) => {
  const calls = mockFetch(t, (_url, count) => (
    count === 1
      ? { body: { error: { code: 401, message: 'Invalid API key' } }, status: 401 }
      : { body: { data: { limit: null, limit_remaining: null, budgets: [], effective_budget: null } } }
  ))

  await assert.rejects(() => read(fakeCtx({ OPENROUTER_API_KEY: 'or-key' }), route()), /invalid quota response/)
  assert.equal(calls.length, 2)
})

test('does not fall back on non-auth credits errors', async (t) => {
  const calls = mockFetch(t, () => ({ body: { error: { code: 500, message: 'Internal Server Error' } }, status: 500 }))

  await assert.rejects(() => read(fakeCtx({ OPENROUTER_API_KEY: 'or-key' }), route()), /HTTP 500/)
  assert.equal(calls.length, 1)
})

test('declares the management key credential with en/zh messages', () => {
  assert.deepEqual(MANAGEMENT_KEY_NAMES, ['OPENROUTER_MANAGEMENT_KEY', 'OPENROUTER_MANAGEMENT_API_KEY'])
  const row = adapter.view.credentials[0]
  assert.deepEqual(row.refs, MANAGEMENT_KEY_NAMES)
  for (const language of ['en', 'zh']) {
    for (const key of [row.label.key, row.hint.key, row.placeholder.key]) {
      assert.ok(adapter.view.messages[language][key], `${language} ${key}`)
    }
  }
})
