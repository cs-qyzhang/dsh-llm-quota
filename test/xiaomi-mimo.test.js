import test from 'node:test'
import assert from 'node:assert/strict'
import * as adapter from '../providers/xiaomi-mimo.js'
import { readProvider } from './provider-test.js'

const { kind, MODE_BALANCE, MODE_PLAN } = adapter
const OPENAPI_BALANCE = 'https://api.xiaomimimo.com/v1/platform/balance'
const TOKEN_PLAN = 'https://token-plan-cn.xiaomimimo.com/v1/platform/token_plan'
const read = (ctx, route) => readProvider(adapter, ctx, route)

const OPENAPI_RESPONSE = {
  object: 'balance',
  is_available: true,
  balance_infos: [
    {
      currency: 'CNY',
      cash_balance: '100.50',
      gift_balance: '20.00',
      frozen_balance: '1.00',
      credit_limit: '500.00',
      credit_available: '380.00',
      total_available: '500.50',
    },
  ],
}

const TOKEN_PLAN_RESPONSE = {
  object: 'token_plan',
  plan_code: 'pro',
  period: { start_at: '2026-11-01 00:00:00', end_at: '2026-12-01 00:00:00' },
  quota: { total_credits: 100000, used_credits: 25000, remaining_credits: 75000 },
  auto_renew: true,
  claw_enabled: false,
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

function route(overrides = {}) {
  return {
    provider: 'xiaomi',
    kind,
    mode: MODE_BALANCE,
    apiKeyNames: ['XIAOMI_API_KEY'],
    ...overrides,
  }
}

test('reads the wallet through the billing OpenAPI with the inference key', async (t) => {
  const calls = mockFetch(t, () => ({ body: OPENAPI_RESPONSE }))

  const result = await read(fakeCtx({ XIAOMI_API_KEY: 'sk-inference' }), route())

  assert.equal(result.ok, true)
  assert.equal(result.kind, 'xiaomi-mimo')
  assert.equal(result.mode, 'balance')
  assert.equal(result.currency, 'CNY')
  assert.equal(result.amount, '500.50')
  assert.equal(result.cashBalance, '100.50')
  assert.equal(result.giftBalance, '20.00')
  assert.equal(result.frozenBalance, '1.00')
  assert.equal(result.plan, undefined)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, OPENAPI_BALANCE)
  assert.equal(calls[0].options.headers.Authorization, 'Bearer sk-inference')
  assert.equal(calls[0].options.headers.Cookie, undefined)
})

test('reads the currency from balance_infos', async (t) => {
  mockFetch(t, () => ({
    body: {
      object: 'balance',
      balance_infos: [{ currency: 'USD', cash_balance: '8.00', gift_balance: '0.00', frozen_balance: '0.00', total_available: '8.00' }],
    },
  }))

  const result = await read(fakeCtx({ XIAOMI_API_KEY: 'sk-inference' }), route())

  assert.equal(result.currency, 'USD')
  assert.equal(result.amount, '8.00')
})

test('defaults the currency to CNY when balance_infos carries none', async (t) => {
  mockFetch(t, () => ({
    body: {
      object: 'balance',
      balance_infos: [{ cash_balance: '8.00', total_available: '8.00' }],
    },
  }))

  const result = await read(fakeCtx({ XIAOMI_API_KEY: 'sk-inference' }), route())

  assert.equal(result.currency, 'CNY')
})

test('resolves the inference key from the default names when the route names none', async (t) => {
  const calls = mockFetch(t, () => ({ body: OPENAPI_RESPONSE }))

  const result = await read(fakeCtx({ MIMO_API_KEY: 'sk-default' }), route({ apiKeyNames: undefined }))

  assert.equal(result.ok, true)
  assert.equal(calls[0].options.headers.Authorization, 'Bearer sk-default')
})

test('reports missing-credential without any usable credential', async (t) => {
  const calls = mockFetch(t, () => ({ body: OPENAPI_RESPONSE }))

  const result = await read(fakeCtx({}), route())

  assert.equal(result.ok, false)
  assert.equal(result.reason, 'missing-credential')
  assert.equal(calls.length, 0)
})

test('treats a billing OpenAPI failure as a temporary error', async (t) => {
  const calls = mockFetch(t, () => ({ body: { message: 'internal error' }, status: 500 }))

  await assert.rejects(read(fakeCtx({ XIAOMI_API_KEY: 'sk-inference' }), route()), /HTTP 500/)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, OPENAPI_BALANCE)
})

test('treats a rejected inference key as a temporary error', async (t) => {
  mockFetch(t, () => ({ body: { message: 'invalid api key' }, status: 401 }))

  await assert.rejects(read(fakeCtx({ XIAOMI_API_KEY: 'sk-revoked' }), route()), /HTTP 401/)
})

test('treats a balance payload without balance_infos as a temporary error', async (t) => {
  mockFetch(t, () => ({ body: { object: 'balance', is_available: true } }))

  await assert.rejects(read(fakeCtx({ XIAOMI_API_KEY: 'sk-inference' }), route()), /invalid quota response/)
})

test('treats a non-zero business code as a temporary error', async (t) => {
  mockFetch(t, () => ({ body: { code: 500, message: 'internal error' } }))

  await assert.rejects(read(fakeCtx({ XIAOMI_API_KEY: 'sk-inference' }), route()), /internal error/)
})

test('reads the plan window through the Token Plan API', async (t) => {
  const calls = mockFetch(t, () => ({ body: TOKEN_PLAN_RESPONSE }))

  const result = await read(fakeCtx({ TP_KEY: 'tp-1' }), route({ mode: MODE_PLAN, apiKeyNames: ['TP_KEY'], apiBase: adapter.DEFAULT_API_BASE }))

  assert.equal(result.ok, true)
  assert.equal(result.kind, 'xiaomi-mimo')
  assert.equal(result.mode, 'plan')
  assert.equal(result.amount, undefined)
  assert.equal(result.plan.usedPercent, 25)
  assert.equal(result.plan.remainingPercent, 75)
  assert.equal(result.plan.used, 25000)
  assert.equal(result.plan.limit, 100000)
  assert.equal(result.plan.resetAt, '2026-12-01T00:00:00.000Z')
  assert.equal(result.plan.name, 'pro')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, TOKEN_PLAN)
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tp-1')
  assert.equal(calls[0].options.headers.Cookie, undefined)
})

test('reports missing-credential in plan mode without a Token Plan key', async (t) => {
  const calls = mockFetch(t, () => ({ body: TOKEN_PLAN_RESPONSE }))

  const result = await read(fakeCtx({}), route({ mode: MODE_PLAN, apiKeyNames: ['TP_KEY'] }))

  assert.equal(result.ok, false)
  assert.equal(result.reason, 'missing-credential')
  assert.equal(calls.length, 0)
})

test('treats a rejected Token Plan key as a temporary error', async (t) => {
  mockFetch(t, () => ({ body: { message: 'invalid api key' }, status: 401 }))

  await assert.rejects(
    read(fakeCtx({ TP_KEY: 'tp-revoked' }), route({ mode: MODE_PLAN, apiKeyNames: ['TP_KEY'] })),
    /HTTP 401/,
  )
})

test('treats a plan payload without quota as a temporary error', async (t) => {
  mockFetch(t, () => ({ body: { object: 'token_plan' } }))

  await assert.rejects(
    read(fakeCtx({ TP_KEY: 'tp-1' }), route({ mode: MODE_PLAN, apiKeyNames: ['TP_KEY'] })),
    /invalid quota response/,
  )
})

test('reads balance and plan together when the mode is unspecified', async (t) => {
  const calls = mockFetch(t, (url) => {
    if (url === OPENAPI_BALANCE) return { body: OPENAPI_RESPONSE }
    return { body: TOKEN_PLAN_RESPONSE }
  })

  const result = await read(fakeCtx({ XIAOMI_API_KEY: 'sk-inference' }), route({ mode: undefined }))

  assert.equal(result.ok, true)
  assert.equal(result.mode, undefined)
  assert.equal(result.currency, 'CNY')
  assert.equal(result.amount, '500.50')
  assert.equal(result.plan.remainingPercent, 75)
  assert.deepEqual(calls.map((call) => call.url).sort(), [OPENAPI_BALANCE, TOKEN_PLAN].sort())
})

test('returns the balance alone when the Token Plan read fails in unspecified mode', async (t) => {
  mockFetch(t, (url) => {
    if (url === OPENAPI_BALANCE) return { body: OPENAPI_RESPONSE }
    return { body: { message: 'invalid api key' }, status: 401 }
  })

  const result = await read(fakeCtx({ XIAOMI_API_KEY: 'sk-inference' }), route({ mode: undefined }))

  assert.equal(result.ok, true)
  assert.equal(result.amount, '500.50')
  assert.equal(result.plan, undefined)
})
