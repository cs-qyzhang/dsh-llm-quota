import test from 'node:test'
import assert from 'node:assert/strict'
import * as adapter from '../providers/glm.js'
import { readProvider } from './provider-test.js'
const read = (ctx, route) => readProvider(adapter, ctx, route)

const ROUTE = {
  provider: 'zai',
  kind: 'glm',
  endpoint: 'https://api.z.ai/api/monitor/usage/quota/limit',
  keyNames: ['ZAI_API_KEY'],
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

test('maps TOKENS_LIMIT windows and ignores TIME_LIMIT unit 5 tool quotas', async (t) => {
  mockFetch(t, {
    code: 200,
    success: true,
    data: {
      level: 'pro',
      limits: [
        { type: 'TOKENS_LIMIT', unit: 3, percentage: 25, nextResetTime: 1760018000000 },
        { type: 'TOKENS_LIMIT', unit: 6, percentage: 50 },
        { type: 'TIME_LIMIT', unit: 5, usage: 100, currentValue: 10, percentage: 10, nextResetTime: 1760604800000 },
      ],
    },
  })
  const ctx = createCtx({ ZAI_API_KEY: 'glm-test-key' })

  const data = await read(ctx, ROUTE)

  assert.equal(data.ok, true)
  assert.equal(data.kind, 'glm')
  assert.equal(data.level, 'pro')
  assert.equal(data.view.title, 'GLM Pro')
  assert.equal(data.fiveHour.usedPercent, 25)
  assert.equal(data.fiveHour.remainingPercent, 75)
  assert.equal(data.fiveHour.resetAt, new Date(1760018000000).toISOString())
  assert.equal(data.weekly.usedPercent, 50)
  assert.equal(data.weekly.remainingPercent, 50)
})

test('keeps TIME_LIMIT entries out of window fallbacks on weekly-only plans', async (t) => {
  mockFetch(t, {
    code: 200,
    data: {
      level: 'max',
      limits: [
        { type: 'TOKENS_LIMIT', unit: 6, percentage: 40 },
        { type: 'TIME_LIMIT', unit: 5, usage: 100, currentValue: 10, percentage: 10 },
      ],
    },
  })
  const ctx = createCtx({ ZAI_API_KEY: 'glm-test-key' })

  const data = await read(ctx, ROUTE)

  assert.equal(data.ok, true)
  assert.equal(data.fiveHour, undefined)
  assert.equal(data.weekly.usedPercent, 40)
  assert.equal(data.weekly.remainingPercent, 60)
})

test('prefers unknown TOKENS_LIMIT units over TIME_LIMIT when falling back', async (t) => {
  mockFetch(t, {
    code: 200,
    data: {
      limits: [
        { type: 'TIME_LIMIT', unit: 5, usage: 100, currentValue: 10, percentage: 10 },
        { type: 'TOKENS_LIMIT', unit: 9, usage: 1000, remaining: 250 },
        { type: 'TOKENS_LIMIT', unit: 10, percentage: 20 },
      ],
    },
  })
  const ctx = createCtx({ ZAI_API_KEY: 'glm-test-key' })

  const data = await read(ctx, ROUTE)

  assert.equal(data.ok, true)
  assert.equal(data.fiveHour.usedPercent, 75)
  assert.equal(data.fiveHour.remainingPercent, 25)
  assert.equal(data.weekly.usedPercent, 20)
  assert.equal(data.weekly.remainingPercent, 80)
})
