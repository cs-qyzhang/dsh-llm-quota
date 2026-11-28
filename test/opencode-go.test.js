import test from 'node:test'
import assert from 'node:assert/strict'
import * as adapter from '../providers/opencode-go.js'
import { readProvider } from './provider-test.js'
const { DEFAULT_ENDPOINT, KEY_NAMES, kind, routeFor } = adapter
const read = (ctx, route) => readProvider(adapter, ctx, route)

const USAGE_RESPONSE = {
  usage: {
    rolling: { status: 'ok', percent: 32, resetsAt: '2026-10-27T12:00:00.000Z' },
    weekly: { status: 'ok', percent: 53.6, resetsAt: '2026-11-02T00:00:00Z' },
    monthly: { status: 'rate-limited', percent: 95, resetsAt: '2026-11-01T00:00:00.000Z' },
  },
}

function fakeCtx(map) {
  return {
    credentials: {
      resolve: async (name) => (map[name] ? { value: map[name] } : undefined),
    },
  }
}

function mockFetch(payload, init = {}) {
  return mockFetchSequence([{ payload, ...init }])
}

function mockFetchSequence(entries) {
  const calls = []
  let index = 0
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options })
    const entry = entries[Math.min(index, entries.length - 1)]
    index += 1
    return {
      ok: entry.ok ?? true,
      status: entry.status ?? 200,
      text: async () => JSON.stringify(entry.payload),
    }
  }
  return calls
}

function route() {
  return { provider: 'opencode-go', kind, endpoint: DEFAULT_ENDPOINT }
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

function assertWindow(window, usedPercent, resetAt) {
  assert.equal(window.usedPercent, usedPercent)
  assert.equal(window.remainingPercent, 100 - usedPercent)
  assert.equal(window.usedPercent + window.remainingPercent, 100)
  assert.match(window.resetAt, ISO_RE)
  assert.equal(window.resetAt, new Date(resetAt).toISOString())
}

function assertUsage(result) {
  assert.equal(result.ok, true)
  assert.equal(result.provider, 'opencode-go')
  assert.equal(result.kind, 'opencode-go')
  assert.match(result.updatedAt, ISO_RE)
  assertWindow(result.fiveHour, 32, '2026-10-27T12:00:00.000Z')
  assertWindow(result.weekly, 54, '2026-11-02T00:00:00.000Z')
  assertWindow(result.monthly, 95, '2026-11-01T00:00:00.000Z')
  assert.equal(result.status, 'rate-limited')
}

test('usage endpoint is the /inference/go endpoint', () => {
  assert.equal(DEFAULT_ENDPOINT, 'https://opencode.ai/inference/go/v1/usage')
})

test('read maps rolling/weekly/monthly windows and rate-limited status', async () => {
  const calls = mockFetch(USAGE_RESPONSE)

  const result = await read(fakeCtx({ OPENCODE_GO_API_KEY: 'sk-test' }), route())

  assertUsage(result)

  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, DEFAULT_ENDPOINT)
  assert.equal(calls[0].options.headers.Authorization, 'Bearer sk-test')
})

test('read falls back to the secondary credential name', async () => {
  mockFetch(USAGE_RESPONSE)

  const result = await read(fakeCtx({ OPENCODE_API_KEY: 'sk-fallback' }), route())

  assert.equal(result.ok, true)
  assert.deepEqual(KEY_NAMES, ['OPENCODE_GO_API_KEY', 'OPENCODE_API_KEY'])
})

test('read returns missing-credential without calling fetch', async () => {
  const calls = mockFetch(USAGE_RESPONSE)

  const result = await read(fakeCtx({}), route())

  assert.equal(result.ok, false)
  assert.equal(result.provider, 'opencode-go')
  assert.equal(result.kind, 'opencode-go')
  assert.equal(result.reason, 'missing-credential')
  assert.equal(calls.length, 0)
})

test('read surfaces the failure when the request fails', async () => {
  const calls = mockFetchSequence([
    { ok: false, status: 404, payload: { type: 'error', error: { type: 'NotFoundError' } } },
  ])

  await assert.rejects(
    () => read(fakeCtx({ OPENCODE_GO_API_KEY: 'sk-test' }), route()),
    /HTTP 404/,
  )
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, DEFAULT_ENDPOINT)
})

test('read throws on an invalid quota payload without retrying', async () => {
  const calls = mockFetch({ usage: { rolling: { status: 'ok', percent: 'n/a' } } })

  await assert.rejects(
    () => read(fakeCtx({ OPENCODE_GO_API_KEY: 'sk-test' }), route()),
    /invalid quota response/,
  )
  assert.equal(calls.length, 1)

  mockFetch({})

  await assert.rejects(
    () => read(fakeCtx({ OPENCODE_GO_API_KEY: 'sk-test' }), route()),
    /invalid quota response/,
  )
})

test('routeFor matches opencode.ai /inference/go URLs', () => {
  const prefix = 'https://opencode.ai/inference/go'
  assert.deepEqual(routeFor(prefix), { endpoint: DEFAULT_ENDPOINT })
  assert.deepEqual(routeFor(`${prefix}/`), { endpoint: DEFAULT_ENDPOINT })
  assert.deepEqual(routeFor(`${prefix}/v1`), { endpoint: DEFAULT_ENDPOINT })
  assert.deepEqual(routeFor(`${prefix}/v1/usage`), { endpoint: DEFAULT_ENDPOINT })
  assert.equal(routeFor('https://opencode.ai/inference'), undefined)
  assert.equal(routeFor('https://opencode.ai/inference/v1'), undefined)
  assert.equal(routeFor('https://opencode.ai/inference/gov2'), undefined)
  assert.equal(routeFor('https://example.com/inference/go/v1'), undefined)
  assert.equal(routeFor('not a url'), undefined)
})

test('routeFor does not match the legacy /zen/go prefix', () => {
  assert.equal(routeFor('https://opencode.ai/zen/go'), undefined)
  assert.equal(routeFor('https://opencode.ai/zen/go/v1'), undefined)
  assert.equal(routeFor('https://opencode.ai/zen/go/v1/usage'), undefined)
  assert.equal(routeFor('https://opencode.ai/zen'), undefined)
  assert.equal(routeFor('https://opencode.ai/zen/v1'), undefined)
  assert.equal(routeFor('https://opencode.ai/zen/gov2'), undefined)
  assert.equal(routeFor('https://example.com/zen/go/v1'), undefined)
})
