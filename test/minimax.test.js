import test from 'node:test'
import assert from 'node:assert/strict'
import * as adapter from '../providers/minimax.js'
import { createProviderRegistry } from '../providers/registry.js'
import { routeFromBaseURL } from '../providers/runtime.js'
import { readProvider } from './provider-test.js'

const { kind } = adapter
const read = (ctx, route) => readProvider(adapter, ctx, route)

const M_PLAN_RESPONSE = {
  base_resp: { status_code: 0, status_msg: 'success' },
  model_remains: [
    {
      model_name: 'MiniMax-M3.1-Flash',
      end_time: 1760018000000,
      remains_time: 1800000,
      current_interval_total_count: 1500,
      current_interval_usage_count: 1245,
      current_interval_remaining_percent: 83,
      weekly_end_time: 1760604800000,
      weekly_remains_time: 604800000,
      current_weekly_total_count: 10000,
      current_weekly_usage_count: 8000,
      current_weekly_remaining_percent: 80,
    },
  ],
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
    const { body, status = 200 } = handler(String(url), calls.length)
    return {
      ok: status < 400,
      status,
      text: async () => JSON.stringify(body),
    }
  }
  t.after(() => {
    globalThis.fetch = original
  })
  return calls
}

function route(endpoint, keyNames = ['MINIMAX_CN_API_KEY']) {
  return { provider: 'minimax-cn', kind, endpoint, keyNames }
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

test('maps every documented MiniMax API host to the adapter', () => {
  assert.deepEqual(
    Object.keys(adapter.hosts).sort(),
    ['api.minimax.cn', 'api.minimax.io', 'api.minimaxi.com', 'www.minimaxi.com'],
  )
  const registry = createProviderRegistry({ plugins: [adapter] })
  for (const [hostname, endpoint] of Object.entries(adapter.hosts)) {
    const resolved = routeFromBaseURL(registry, 'minimax-cn', `https://${hostname}/anthropic`, ['MINIMAX_CN_API_KEY'])
    assert.equal(resolved?.kind, 'minimax', hostname)
    assert.equal(resolved.endpoint, endpoint, hostname)
    assert.deepEqual(resolved.keyNames, ['MINIMAX_CN_API_KEY'], hostname)
  }
})

for (const hostname of ['api.minimax.cn', 'www.minimaxi.com']) {
  test(`reads M Plan remains through ${hostname}`, async (t) => {
    const endpoint = adapter.hosts[hostname]
    const calls = mockFetch(t, () => ({ body: M_PLAN_RESPONSE }))

    const result = await read(fakeCtx({ MINIMAX_CN_API_KEY: 'cn-key' }), route(endpoint))

    assert.equal(result.ok, true)
    assert.equal(result.kind, 'minimax')
    assert.equal(result.model, 'MiniMax-M3.1-Flash')
    assert.equal(result.view.title, 'MiniMax · MiniMax-M3.1-Flash')
    assert.deepEqual(result.fiveHour, {
      usedPercent: 17,
      remainingPercent: 83,
      resetAt: new Date(1760018000000).toISOString(),
    })
    assert.deepEqual(result.weekly, {
      usedPercent: 20,
      remainingPercent: 80,
      resetAt: new Date(1760604800000).toISOString(),
    })
    assert.match(result.updatedAt, ISO_RE)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].url, endpoint)
    assert.equal(calls[0].options.headers.Authorization, 'Bearer cn-key')
  })
}

test('treats a business error as a temporary failure', async (t) => {
  const endpoint = adapter.hosts['api.minimax.cn']
  const calls = mockFetch(t, () => ({
    body: { base_resp: { status_code: 2013, status_msg: 'invalid params' } },
  }))

  await assert.rejects(
    read(fakeCtx({ MINIMAX_CN_API_KEY: 'cn-key' }), route(endpoint)),
    /invalid params/,
  )
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, endpoint)
})
