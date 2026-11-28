import test from 'node:test'
import assert from 'node:assert/strict'
import * as adapter from '../providers/kimi.js'
import { readProvider } from './provider-test.js'
const read = (ctx, route) => readProvider(adapter, ctx, route)

const ROUTE = {
  provider: 'kimi-coding',
  kind: 'kimi',
  endpoint: 'https://api.kimi.com/coding/v1/usages',
  keyNames: ['KIMI_API_KEY'],
}

function createCtx(map) {
  return {
    credentials: {
      resolve: async (name) => (map[name] ? { value: map[name] } : undefined),
    },
  }
}

function mockFetch(t, payload) {
  const original = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init })
    return { ok: true, status: 200, text: async () => JSON.stringify(payload) }
  }
  t.after(() => {
    globalThis.fetch = original
  })
  return calls
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

function assertWindow(window, usedPercent, resetAt) {
  assert.equal(window.usedPercent, usedPercent)
  assert.equal(window.remainingPercent, 100 - usedPercent)
  assert.equal(window.usedPercent + window.remainingPercent, 100)
  assert.match(window.resetAt, ISO_RE)
  assert.equal(window.resetAt, new Date(resetAt).toISOString())
}

test('maps used_ratio windows including the monthly total', async (t) => {
  mockFetch(t, {
    usages: {
      limit_5h: { used_ratio: 0.25, reset_time: '2026-10-24T11:30:21Z' },
      limit_7d: { used_ratio: 0.53, reset_time: '2026-10-30T00:00:00Z' },
      limit_month_total: { used_ratio: 0.4, reset_time: '2026-12-01T00:00:00Z' },
    },
  })
  const ctx = createCtx({ KIMI_API_KEY: 'kimi-test-key' })

  const data = await read(ctx, ROUTE)

  assert.equal(data.ok, true)
  assert.equal(data.kind, 'kimi')
  assert.match(data.updatedAt, ISO_RE)
  assertWindow(data.fiveHour, 25, '2026-10-24T11:30:21Z')
  assertWindow(data.weekly, 53, '2026-10-30T00:00:00Z')
  assertWindow(data.monthly, 40, '2026-12-01T00:00:00Z')
})

test('shows only the 5-hour window when the plan has no weekly window', async (t) => {
  mockFetch(t, {
    usages: {
      limit_5h: { used_ratio: 0.25, reset_time: '2026-10-24T11:30:21Z' },
    },
  })
  const ctx = createCtx({ KIMI_API_KEY: 'kimi-test-key' })

  const data = await read(ctx, ROUTE)

  assert.equal(data.ok, true)
  assertWindow(data.fiveHour, 25, '2026-10-24T11:30:21Z')
  assert.equal(data.weekly, undefined)
  assert.equal(data.monthly, undefined)
})

test('maps a monthly window without reset_time and leaves absent windows empty', async (t) => {
  mockFetch(t, {
    usages: {
      limit_5h: { used_ratio: 0.1, reset_time: '2026-10-24T11:30:21Z' },
      limit_month_total: { used_ratio: 0.3 },
    },
  })
  const ctx = createCtx({ KIMI_API_KEY: 'kimi-test-key' })

  const data = await read(ctx, ROUTE)

  assertWindow(data.fiveHour, 10, '2026-10-24T11:30:21Z')
  assert.equal(data.monthly.usedPercent, 30)
  assert.equal(data.monthly.resetAt, undefined)
  assert.equal(data.weekly, undefined)
})

test('accepts decimal-string used_ratio values', async (t) => {
  mockFetch(t, {
    usages: {
      limit_5h: { used_ratio: '0.07', reset_time: '2026-10-24T11:30:21Z' },
    },
  })
  const ctx = createCtx({ KIMI_API_KEY: 'kimi-test-key' })

  const data = await read(ctx, ROUTE)

  assertWindow(data.fiveHour, 7, '2026-10-24T11:30:21Z')
})

test('rejects payloads without usages windows even when legacy rows are present', async (t) => {
  mockFetch(t, {
    limits: [{ window: { duration: 300 }, detail: { limit: 1000, remaining: 250, resetTime: 1760018000000 } }],
    usage: { limit: 100, remaining: 20, resetTime: '2026-10-30T00:00:00Z' },
  })
  const ctx = createCtx({ KIMI_API_KEY: 'kimi-test-key' })

  await assert.rejects(read(ctx, ROUTE), /invalid quota response/)
})

test('rejects payloads without any quota window', async (t) => {
  mockFetch(t, { usages: {} })
  const ctx = createCtx({ KIMI_API_KEY: 'kimi-test-key' })

  await assert.rejects(read(ctx, ROUTE), /invalid quota response/)
})

test('read returns missing-credential without calling fetch', async (t) => {
  const calls = mockFetch(t, { usages: {} })

  const data = await read(createCtx({}), ROUTE)

  assert.equal(data.ok, false)
  assert.equal(data.provider, 'kimi-coding')
  assert.equal(data.kind, 'kimi')
  assert.equal(data.reason, 'missing-credential')
  assert.equal(calls.length, 0)
})
