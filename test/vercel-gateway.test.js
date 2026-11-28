import test from 'node:test'
import assert from 'node:assert/strict'
import * as adapter from '../providers/vercel-gateway.js'
import { readProvider } from './provider-test.js'

const ENDPOINT = adapter.hosts['ai-gateway.vercel.sh']
const read = (ctx, route) => readProvider(adapter, ctx, route)

const RESET_ISO = '2030-01-01T00:00:00.000Z'
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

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

function route(keyNames = ['AI_GATEWAY_API_KEY']) {
  return { provider: 'vercel', kind: adapter.kind, endpoint: ENDPOINT, keyNames }
}

function resetReference(note) {
  return note.params.time.duration ?? note.params.time.relative
}

test('reads the USD balance with the Token Pass credit row', async (t) => {
  const calls = mockFetch(t, () => ({
    body: {
      balance: '95.50',
      token_pass: { remaining: '12.34', resets_at: RESET_ISO },
      total_used: '4.50',
    },
  }))

  const result = await read(fakeCtx({ AI_GATEWAY_API_KEY: 'gateway-key' }), route())

  assert.equal(result.ok, true)
  assert.equal(result.kind, 'vercel-gateway')
  assert.equal(result.currency, 'USD')
  assert.equal(result.amount, '95.50')
  assert.equal(result.totalUsage, '4.50')
  assert.deepEqual(result.tokenPass, { remaining: '12.34', resetsAt: RESET_ISO })
  assert.match(result.updatedAt, ISO_RE)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, ENDPOINT)
  assert.equal(calls[0].options.headers.Authorization, 'Bearer gateway-key')

  const rows = result.view.rows
  assert.deepEqual(rows[0], { label: { key: 'creditsRemaining' }, value: '$95.50' })
  assert.deepEqual(rows[1], { label: { key: 'creditsUsed' }, value: '$4.50' })
  assert.deepEqual(rows[2].label, { key: 'vercelTokenPass' })
  assert.equal(rows[2].value, '$12.34')
  assert.ok(['resetsIn', 'resetsAt'].includes(rows[2].note.key))
  assert.equal(resetReference(rows[2].note), RESET_ISO)
})

test('omits the Token Pass row without an active pass', async (t) => {
  const payloads = [
    { balance: '95.50', token_pass: null, total_used: '4.50' },
    { balance: '95.50', total_used: '4.50' },
  ]
  mockFetch(t, (_url, count) => ({ body: payloads[count - 1] }))

  for (const payload of payloads) {
    const result = await read(fakeCtx({ AI_GATEWAY_API_KEY: 'gateway-key' }), route())
    assert.equal(result.amount, '95.50', JSON.stringify(payload))
    assert.equal(result.totalUsage, '4.50', JSON.stringify(payload))
    assert.equal(result.tokenPass, undefined, JSON.stringify(payload))
    assert.equal(result.view.rows, undefined, JSON.stringify(payload))
  }
})

test('shows a used-up pass credit as $0.00', async (t) => {
  mockFetch(t, () => ({
    body: {
      balance: '95.50',
      token_pass: { remaining: '0', resets_at: RESET_ISO },
      total_used: '4.50',
    },
  }))

  const result = await read(fakeCtx({ AI_GATEWAY_API_KEY: 'gateway-key' }), route())

  assert.deepEqual(result.tokenPass, { remaining: '0', resetsAt: RESET_ISO })
  assert.deepEqual(result.view.rows.map((entry) => entry.value), ['$95.50', '$4.50', '$0.00'])
})

test('keeps the reset note while the pass remaining is unreadable', async (t) => {
  mockFetch(t, () => ({
    body: {
      balance: '95.50',
      token_pass: { remaining: null, resets_at: RESET_ISO },
      total_used: '4.50',
    },
  }))

  const result = await read(fakeCtx({ AI_GATEWAY_API_KEY: 'gateway-key' }), route())

  assert.deepEqual(result.tokenPass, { resetsAt: RESET_ISO })
  const passRow = result.view.rows[2]
  assert.deepEqual(passRow.label, { key: 'vercelTokenPass' })
  assert.equal(passRow.value, undefined)
  assert.equal(resetReference(passRow.note), RESET_ISO)
})

test('ignores a token pass without readable fields', async (t) => {
  const payloads = [
    { balance: '95.50', token_pass: {}, total_used: '4.50' },
    { balance: '95.50', token_pass: { remaining: null, resets_at: 'soon' }, total_used: '4.50' },
    { balance: '95.50', token_pass: 'n/a', total_used: '4.50' },
  ]
  mockFetch(t, (_url, count) => ({ body: payloads[count - 1] }))

  for (const payload of payloads) {
    const result = await read(fakeCtx({ AI_GATEWAY_API_KEY: 'gateway-key' }), route())
    assert.equal(result.amount, '95.50', JSON.stringify(payload))
    assert.equal(result.tokenPass, undefined, JSON.stringify(payload))
    assert.equal(result.view.rows, undefined, JSON.stringify(payload))
  }
})
