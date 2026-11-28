/**
 * Xiaomi MiMo open platform.
 *
 * MiMo exposes two separate products with different DSH providers:
 *   - pay-as-you-go (`api.xiaomimimo.com`) reports the wallet balance through
 *     the billing OpenAPI, authenticated by the inference key (`sk-*`);
 *   - Token Plan (`token-plan-*.xiaomimimo.com`) reports plan credits through the
 *     Token Plan API, authenticated by the provider's own key (`tp-*` / `ttp-*`).
 *
 * When the provider type is known, only the endpoints of the matching product
 * are called. An explicit `config.providers` override names the product API key
 * through `apiKeyNames` (the inference key in balance mode, the Token Plan key
 * in plan mode); without it the query reports `missing-credential`.
 */

import { clampPercent, nowIso, toIso, walletBalance } from './shared.js'

export const kind = 'xiaomi-mimo'
export const hosts = {}

export const MODE_BALANCE = 'balance'
export const MODE_PLAN = 'plan'

export const DEFAULT_API_BASE = 'https://token-plan-cn.xiaomimimo.com/v1'
export const OPENAPI_BALANCE = 'https://api.xiaomimimo.com/v1/platform/balance'
export const API_KEY_NAMES = ['XIAOMI_API_KEY', 'MIMO_API_KEY']

const TOKEN_PLAN_PROVIDER = /(?:^|-)token-plan(?:-|$)/
const XIAOMI_HOST = 'xiaomimimo.com'

/** The Token Plan API base of an inference `baseURL`, e.g. `https://token-plan-cn.xiaomimimo.com/v1`. */
export function tokenPlanBase(baseURL) {
  const url = new URL(baseURL)
  const path = url.pathname.replace(/\/+$/, '')
  url.pathname = path || '/v1'
  url.search = ''
  url.hash = ''
  return url.href
}

/**
 * Infer which billing product a MiMo provider uses.
 *
 * Auto-resolved routes always know the inference host, which is authoritative:
 * `token-plan-*` hosts are the Token Plan and everything else is pay-as-you-go.
 * Explicit `config.providers` overrides only expose the provider id, so fall
 * back to `xiaomi` / `xiaomi-token-plan-*`; other ids stay unspecified and read
 * both sections.
 */
export function billingMode(provider, baseURL) {
  if (typeof baseURL === 'string') {
    const hostname = hostnameOf(baseURL)
    if (hostname && (hostname === XIAOMI_HOST || hostname.endsWith(`.${XIAOMI_HOST}`))) {
      return hostname.startsWith('token-plan') ? MODE_PLAN : MODE_BALANCE
    }
  }
  if (typeof provider === 'string') {
    if (TOKEN_PLAN_PROVIDER.test(provider)) return MODE_PLAN
    if (provider === 'xiaomi') return MODE_BALANCE
  }
  return undefined
}

export const view = {
  preset: 'plan', title: { key: 'mimoTitle' },
  history: [
    { key: 'amount', path: 'amount', unit: 'currency', label: { key: 'metricAmount' } },
    { key: 'plan', path: 'plan.remainingPercent', unit: 'percent', label: { key: 'metricPlan' } },
    { key: 'plan.month', path: 'plan.month.remainingPercent', unit: 'percent', label: { key: 'mimoMonth' } },
    { key: 'plan.compensation', path: 'plan.compensation.remainingPercent', unit: 'percent', label: { key: 'mimoCompensation' } },
  ],
}

export function route({ provider, inference }) {
  try {
    const url = new URL(inference.baseURL)
    if (url.protocol !== 'https:' || (url.hostname !== XIAOMI_HOST && !url.hostname.endsWith(`.${XIAOMI_HOST}`))) return undefined
  } catch { return undefined }
  return {
    kind,
    mode: billingMode(provider, inference.baseURL),
    apiBase: tokenPlanBase(inference.baseURL),
    apiKeyNames: inference.keyNames,
  }
}

export function normalizeOverride({ override, provider }) {
  if (override.mode === undefined) override.mode = billingMode(provider)
  return override
}

export function present(data, { message, formatAmount, formatWindow, resetLabel, row }) {
  const title = message('mimoTitle')
  let heading = [title]
  if (data.mode === MODE_BALANCE) heading = [...heading, ' · ', message('mimoPayg')]
  else if (data.mode === MODE_PLAN) heading = [...heading, ' · ', message('mimoTokenPlan'), data.plan?.name ? ` (${data.plan.name})` : '']
  else if (data.plan?.name) heading = [...heading, ' · ', data.plan.name]
  const compact = []
  const badge = []
  if (data.amount !== undefined) {
    compact.push(message('balance', { amount: formatAmount(data.currency, data.amount) }))
    badge.push(formatAmount(data.currency, data.amount))
  }
  if (data.plan && Number.isFinite(data.plan.remainingPercent)) {
    compact.push(message('mimoPlanLeft', { percent: data.plan.remainingPercent }))
    badge.push(message('badgePlan', { percent: data.plan.remainingPercent }))
  }
  const rows = []
  for (const [key, label] of [['amount', 'mimoBalance'], ['cashBalance', 'mimoCash']]) {
    if (data[key] !== undefined) rows.push(row(label, formatAmount(data.currency, data[key])))
  }
  for (const [key, label] of [['giftBalance', 'mimoGift'], ['frozenBalance', 'mimoFrozen']]) {
    if (Number.parseFloat(data[key]) > 0) rows.push(row(label, formatAmount(data.currency, data[key])))
  }
  for (const [label, window] of [['mimoPlan', data.plan], ['mimoMonth', data.plan?.month], ['mimoCompensation', data.plan?.compensation]]) {
    if (window && Number.isFinite(window.remainingPercent)) rows.push(row(label, formatWindow(window), resetLabel(window.resetAt)))
  }
  const joinParts = (parts) => parts.flatMap((entry, index) => index === 0 ? [entry] : [' · ', entry])
  return {
    title: heading,
    gauge: data.mode !== MODE_BALANCE,
    compact: compact.length ? joinParts(compact) : message('error'),
    badge: badge.length ? joinParts(badge) : '',
    rows,
  }
}

export async function read(context) {
  const { route, credentials, http } = context
  const request = async (url, headers) => {
    try { return { value: unwrap(await http.json(url, { headers })) } }
    catch (error) { return { error } }
  }

  if (route.mode === MODE_PLAN) {
    const apiKey = await credentials.resolve(route.apiKeyNames ?? [])
    if (!apiKey) return { reason: 'missing-credential' }
    const { plan, error } = await readPlan(route, request, apiKey)
    if (!plan) throw temporary(error)
    return { ...baseResult(route, MODE_PLAN), plan }
  }

  const apiKey = await credentials.resolve(route.apiKeyNames?.length ? route.apiKeyNames : API_KEY_NAMES)
  if (!apiKey) return { reason: 'missing-credential' }

  if (route.mode === MODE_BALANCE) {
    const { wallet, error } = await readWallet(route, request, apiKey, MODE_BALANCE)
    if (!wallet) throw temporary(error)
    return wallet
  }

  const [balance, planResult] = await Promise.all([
    readWallet(route, request, apiKey),
    readPlan(route, request, apiKey),
  ])
  if (!balance.wallet && !planResult.plan) throw temporary(balance.error ?? planResult.error)
  const result = balance.wallet ?? baseResult(route)
  if (planResult.plan) result.plan = planResult.plan
  return result
}

/** Read the wallet through the billing OpenAPI with the inference key. */
async function readWallet(route, request, apiKey, mode) {
  const response = await request(OPENAPI_BALANCE, {
    Accept: 'application/json',
    Authorization: `Bearer ${apiKey}`,
  })
  return { wallet: fromOpenBalance(route, response.value, mode), error: response.error }
}

function fromOpenBalance(route, payload, mode) {
  const info = Array.isArray(payload?.balance_infos) ? payload.balance_infos.find((entry) => entry && typeof entry === 'object') : undefined
  if (!info) return undefined
  const amount = money(info.total_available) ?? money(info.cash_balance)
  const cashBalance = money(info.cash_balance)
  const giftBalance = money(info.gift_balance)
  const frozenBalance = money(info.frozen_balance)
  if (amount === undefined && cashBalance === undefined && giftBalance === undefined && frozenBalance === undefined) return undefined

  const result = baseResult(route, mode)
  result.currency = typeof info.currency === 'string' && info.currency ? info.currency : 'CNY'
  if (amount !== undefined) result.amount = amount
  if (cashBalance !== undefined) result.cashBalance = cashBalance
  if (giftBalance !== undefined) result.giftBalance = giftBalance
  if (frozenBalance !== undefined) result.frozenBalance = frozenBalance
  return result
}

/** Read the plan window through the Token Plan API. */
async function readPlan(route, request, apiKey) {
  const response = await request(`${apiBaseOf(route.apiBase)}/platform/token_plan`, {
    Accept: 'application/json',
    Authorization: `Bearer ${apiKey}`,
  })
  return { plan: fromTokenPlan(response.value), error: response.error }
}

function baseResult(route, mode) {
  const result = {
    ok: true,
    provider: route.provider,
    kind,
    updatedAt: nowIso(),
  }
  if (mode) result.mode = mode
  return result
}

function temporary(error) {
  return error instanceof Error ? error : new Error('invalid quota response')
}

function unwrap(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return undefined
  if (json.code !== undefined && Number(json.code) !== 0) {
    throw new Error(json.message || `business code ${json.code}`)
  }
  return json.data ?? json
}

function fromTokenPlan(data) {
  const quota = data?.quota
  if (!quota || typeof quota !== 'object') return undefined
  const used = credits(quota.used_credits)
  const limit = credits(quota.total_credits)
  const remaining = credits(quota.remaining_credits)
  if (!(limit > 0)) return undefined
  const ratio = used !== undefined ? used / limit : remaining !== undefined ? (limit - remaining) / limit : NaN
  if (!Number.isFinite(ratio)) return undefined

  const usedPercent = clampPercent(Math.round(ratio * 100))
  const plan = { usedPercent, remainingPercent: clampPercent(100 - usedPercent), resetAt: utcIso(data.period?.end_at) }
  if (used !== undefined) {
    plan.used = used
    plan.limit = limit
  }
  if (typeof data.plan_code === 'string' && data.plan_code) plan.name = data.plan_code
  return plan
}

function money(value) {
  const text = walletBalance(value)
  return text === undefined ? undefined : text
}

function hostnameOf(baseURL) {
  try {
    return new URL(baseURL).hostname
  } catch {
    return undefined
  }
}

function apiBaseOf(apiBase) {
  const base = typeof apiBase === 'string' && apiBase.length > 0 ? apiBase : DEFAULT_API_BASE
  return base.replace(/\/+$/, '')
}

function credits(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/** `YYYY-MM-DD HH:mm:ss` values are UTC; any other format is left to `Date.parse`. */
function utcIso(value) {
  if (typeof value !== 'string') return undefined
  return toIso(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value) ? `${value.replace(' ', 'T')}Z` : value)
}
