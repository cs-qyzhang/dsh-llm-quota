/**
 * Alibaba Cloud Model Studio (Qwen) Token Plan quota.
 *
 * The Token Plan API key (`sk-sp-*`) is a model-inference key and cannot read
 * plan usage. The console API that serves plan usage
 * (`tokenplan/personal/api/v2/usage`) authenticates with a console access
 * token, which this adapter mints on demand from an Alibaba Cloud AccessKey
 * pair through the ModelStudio OpenAPI (`GenerateCLIAccessToken`, signed with
 * `ACS3-HMAC-SHA256`). Minted tokens are short-lived session credentials, so a
 * fresh one is minted for every quota read.
 */

import { createHash, createHmac, randomUUID } from 'node:crypto'
import { clampPercent, toIso } from './shared.js'
import { planView } from './view-helpers.js'

export const kind = 'qwen'
export const hosts = {}

export const ID_NAMES = ['ALIBABA_CLOUD_ACCESS_KEY_ID']
const SECRET_NAMES = ['ALIBABA_CLOUD_ACCESS_KEY_SECRET']
const SECURITY_TOKEN_NAMES = ['ALIBABA_CLOUD_SECURITY_TOKEN']

const TOKEN_ACTION = 'GenerateCLIAccessToken'
const TOKEN_VERSION = '2026-02-10'
const TOKEN_PATH = '/modelstudio/cli/generateAccessToken'
const TOKEN_HOSTS = {
  'cn-beijing': 'modelstudio.cn-beijing.aliyuncs.com',
  'ap-southeast-1': 'modelstudio.ap-southeast-1.aliyuncs.com',
}

const API_NAME = 'zeldaHttp.apikeyMgr./tokenplan/personal/api/v2/usage'
const API_QUERY = encodeURIComponent(API_NAME)

const GATEWAYS = {
  'token-plan.cn-beijing.maas.aliyuncs.com': {
    host: 'bailian-cs.console.aliyun.com',
    action: 'BroadScopeAspnGateway',
  },
  'token-plan.ap-southeast-1.maas.aliyuncs.com': {
    host: 'bailian-singapore-cs.alibabacloud.com',
    action: 'IntlBroadScopeAspnGateway',
  },
  'token-plan.maas.qianwenaiapi.com': {
    host: 'bailian-cs.console.aliyun.com',
    action: 'BroadScopeAspnGateway',
  },
  'token-plan.maas.qwencloudapi.com': {
    host: 'bailian-singapore-cs.alibabacloud.com',
    action: 'IntlBroadScopeAspnGateway',
  },
}

const REGIONS = {
  'bailian-cs.console.aliyun.com': 'cn-beijing',
  'bailian-cs.console.alibabacloud.com': 'cn-beijing',
  'modelstudio-cs.console.aliyun.com': 'ap-southeast-1',
  'bailian-singapore-cs.alibabacloud.com': 'ap-southeast-1',
}

/** Map a Token Plan inference host to its console gateway endpoint. */
export function routeFor(baseURL) {
  const gateway = GATEWAYS[hostnameOf(baseURL)]
  if (!gateway) return undefined
  return {
    endpoint: `https://${gateway.host}/cli/api.json?action=${gateway.action}&product=sfm_bailian&api=${API_QUERY}`,
  }
}

export function route({ inference }) {
  const match = routeFor(inference.baseURL)
  return match ? { kind, ...match, keyNames: ID_NAMES } : undefined
}

export function normalizeOverride({ override }) {
  if (override.keyNames === undefined) override.keyNames = ID_NAMES
  return override
}

export const view = {
  preset: 'plan', title: { key: 'qwenTitle' },
  errors: { 'missing-access-key': { key: 'missingAccessKey' } },
  credentials: [
    {
      id: 'qwen-access-key-id', refs: ID_NAMES,
      label: { key: 'qwenAccessKeyId' }, hint: { key: 'qwenAccessKeyIdHint' }, placeholder: { key: 'qwenAccessKeyIdPlaceholder' },
      docs: { href: 'https://github.com/cs-qyzhang/dsh-llm-quota/blob/main/docs/providers.md#阿里云百炼-qwen-token-plan', label: { key: 'qwenSetupGuide' } },
    },
    { id: 'qwen-access-key-secret', refs: SECRET_NAMES, label: { key: 'qwenAccessKeySecret' }, hint: { key: 'qwenAccessKeySecretHint' }, placeholder: { key: 'qwenAccessKeySecretPlaceholder' } },
  ],
  history: [{ key: 'plan', path: 'plan.remainingPercent', unit: 'percent', label: { key: 'metricPlan' } }],
}

export function present(data, helpers) {
  return { ...planView(data, helpers, { compact: 'qwenPlanLeft', label: 'qwenMonthly' }), title: [{ key: 'qwenTitle' }, ' · ', { key: 'qwenTokenPlan' }] }
}

export async function read({ route, credentials, http, nowIso }) {
  const accessKeyId = await credentials.resolve(route.keyNames?.length ? route.keyNames : ID_NAMES)
  const accessKeySecret = await credentials.resolve(SECRET_NAMES)
  if (!accessKeyId || !accessKeySecret) return { reason: 'missing-access-key' }
  const securityToken = await credentials.resolve(SECURITY_TOKEN_NAMES)

  const region = regionOf(route)
  const token = await mintToken({ http, region, accessKeyId, accessKeySecret, securityToken })
  return readUsage({ http, route, region, token, nowIso })
}

/** Mint a console access token from the AccessKey pair. */
async function mintToken({ http, region, accessKeyId, accessKeySecret, securityToken }) {
  const host = TOKEN_HOSTS[region] ?? TOKEN_HOSTS['cn-beijing']
  const headers = signRequest({ host, accessKeyId, accessKeySecret, securityToken })
  const json = await http.json(`https://${host}${TOKEN_PATH}`, { method: 'POST', headers })
  const token = tokenOf(json)
  if (!token) throw new Error('invalid token response')
  return token
}

function tokenOf(json) {
  // Success payloads carry `cliAccessToken` at the top level or in the
  // ModelStudio `Data` envelope.
  const value = json?.cliAccessToken ?? json?.Data?.cliAccessToken ?? json?.data?.cliAccessToken
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

/** ACS3-HMAC-SHA256 request signature for the ModelStudio OpenAPI. */
function signRequest({ host, accessKeyId, accessKeySecret, securityToken }) {
  const payloadHash = createHash('sha256').update('').digest('hex')
  const headers = {
    'x-acs-action': TOKEN_ACTION,
    'x-acs-content-sha256': payloadHash,
    'x-acs-date': new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    'x-acs-signature-nonce': randomUUID(),
    'x-acs-version': TOKEN_VERSION,
  }
  if (securityToken) headers['x-acs-security-token'] = securityToken
  const signed = [...Object.keys(headers), 'host'].sort()
  const canonicalHeaders = signed.map((name) => `${name}:${name === 'host' ? host : headers[name]}\n`).join('')
  const canonical = ['POST', TOKEN_PATH, '', canonicalHeaders, signed.join(';'), payloadHash].join('\n')
  const digest = createHash('sha256').update(canonical).digest('hex')
  const signature = createHmac('sha256', accessKeySecret).update(`ACS3-HMAC-SHA256\n${digest}`).digest('hex')
  return {
    ...headers,
    Authorization: `ACS3-HMAC-SHA256 Credential=${accessKeyId},SignedHeaders=${signed.join(';')},Signature=${signature}`,
  }
}

async function readUsage({ http, route, region, token, nowIso }) {
  const params = JSON.stringify({
    Api: API_NAME,
    V: '1.0',
    Data: {
      cornerstoneParam: {
        protocol: 'V2',
        console: 'ONE_CONSOLE',
        productCode: 'p_efm',
        switchUserType: 3,
        consoleSite: 'BAILIAN_ALIYUN',
      },
    },
  })
  const json = await http.json(route.endpoint, {
    method: 'POST',
    headers: {
      Accept: '*/*',
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Bearer ${token}`,
    },
    body: new URLSearchParams({ params, region }).toString(),
  })
  checkGateway(json)

  const usage = unwrap(json)
  const ratio = numberOf(usage?.per1MonthPercentage)
  if (ratio === undefined) throw new Error('invalid quota response')

  const usedPercent = clampPercent(Math.round(ratio * 100))
  const resetTime = numberOf(usage?.per1MonthResetTime)
  const resetAt = resetTime !== undefined && resetTime > 0 ? toIso(resetTime) : undefined
  const plan = {
    usedPercent,
    remainingPercent: clampPercent(100 - usedPercent),
  }
  if (resetAt) plan.resetAt = resetAt

  return {
    ok: true,
    provider: route.provider,
    kind,
    plan,
    updatedAt: nowIso(),
  }
}

function regionOf(route) {
  if (typeof route.region === 'string' && route.region.length > 0) return route.region
  return REGIONS[hostnameOf(route.endpoint)] ?? 'cn-beijing'
}

function checkGateway(json) {
  const data = json?.data
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('invalid quota response')
  }
  if (data.success === false) {
    const code = data.errorCode
    throw new Error(`console gateway error: ${typeof code === 'string' ? code : JSON.stringify(code ?? 'unknown')}`)
  }
}

/** Console gateway wraps most payloads in a DataV2 double envelope. */
function unwrap(json) {
  const data = json?.data
  if (!data || typeof data !== 'object') return undefined
  const dataV2 = data.DataV2
  if (dataV2 && typeof dataV2 === 'object') {
    const inner = dataV2.data
    return inner?.data ?? inner ?? dataV2
  }
  return data.data ?? data
}

function numberOf(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

function hostnameOf(value) {
  try {
    return new URL(value).hostname
  } catch {
    return undefined
  }
}
