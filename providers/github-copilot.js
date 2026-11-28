/**
 * GitHub Copilot subscription quota (premium requests / AI credits).
 *
 * Reads the same internal endpoint the VS Code Copilot extension uses
 * (`GET https://api.github.com/copilot_internal/user`) with a GitHub token
 * (`gho_`/`ghu_`/`ghp_` or a PAT). This is an unofficial internal API, so its
 * shape or availability may change without notice. Plans are billed in AI
 * credits (1 credit = $0.01) since 2026-06-01: `quota_snapshots` balances are
 * denominated in credits, the payload carries `token_based_billing` markers,
 * and the reset instant also appears as `quota_reset_date_utc`. The official
 * REST alternative `GET /users/{username}/settings/billing/ai_credit/usage`
 * (fine-grained PAT with `Plan: read`) reports credit consumption without the
 * plan allowance; the plugin reads the internal endpoint only.
 */

import { clampPercent, toIso } from './shared.js'
import { mergeNames, planView } from './view-helpers.js'

export const kind = 'github-copilot'
export const DEFAULT_ENDPOINT = 'https://api.github.com/copilot_internal/user'

export const hosts = {
  'api.individual.githubcopilot.com': DEFAULT_ENDPOINT,
  'api.business.githubcopilot.com': DEFAULT_ENDPOINT,
  'api.enterprise.githubcopilot.com': DEFAULT_ENDPOINT,
}

export const KEY_NAMES = ['COPILOT_GITHUB_TOKEN', 'GITHUB_TOKEN', 'GH_TOKEN', 'GITHUB_COPILOT_TOKEN']

/** Match the Copilot inference hosts (the quota endpoint lives on api.github.com). */
export function routeFor(baseURL) {
  try {
    const url = new URL(baseURL)
    const hostname = url.hostname
    if (url.protocol !== 'https:') return undefined
    if (hostname.endsWith('githubcopilot.com')) return { endpoint: DEFAULT_ENDPOINT }
    return undefined
  } catch {
    return undefined
  }
}

export const view = {
  preset: 'plan', title: 'GitHub Copilot', errors: { 'missing-credential': { key: 'missingGitHubToken' } },
  credentials: [{ id: 'github-token', refs: KEY_NAMES, label: { key: 'githubToken' }, hint: { key: 'githubTokenHint' }, placeholder: { key: 'githubTokenPlaceholder' } }],
  messages: { en: { copilotAiCredits: 'AI credits' }, zh: { copilotAiCredits: 'AI 额度' } },
  history: [{ key: 'plan', path: 'plan.remainingPercent', unit: 'percent', label: { key: 'metricPlan' } }, { key: 'chat', path: 'chat.remainingPercent', unit: 'percent', label: { key: 'copilotChat' } }],
}

export function route({ inference }) {
  const match = routeFor(inference.baseURL)
  return match ? { kind, ...match, keyNames: mergeNames(KEY_NAMES, inference.keyNames) } : undefined
}

export function present(data, helpers) {
  const label = data.tokenBasedBilling ? 'copilotAiCredits' : 'copilotPremium'
  const result = planView(data, helpers, { compact: 'planLeft', label })
  if (data.chat && Number.isFinite(data.chat.remainingPercent)) {
    result.rows.push(helpers.row('copilotChat', helpers.message('remaining', { percent: data.chat.remainingPercent })))
  }
  result.title = data.planName ? `GitHub Copilot · ${data.planName}` : 'GitHub Copilot'
  return result
}

export async function read({ route, credentials, http, nowIso }, _route) {
  const names = Array.isArray(route.keyNames) && route.keyNames.length > 0 ? route.keyNames : KEY_NAMES
  const token = await credentials.resolve(names)
  if (!token) return { reason: 'missing-credential' }

  const json = await http.json(route.endpoint ?? DEFAULT_ENDPOINT, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'GitHubCopilotChat/1.0',
      'Editor-Version': 'vscode/1.0',
      'Editor-Plugin-Version': 'copilot-chat/1.0',
      'Copilot-Integration-Id': 'vscode-chat',
      Authorization: `Bearer ${token}`,
    },
  })

  const premium = snapshotOf(json, 'premium_interactions')
  if (!premium) throw new Error('invalid quota response')
  const remainingPercent = remainingPercentOf(premium)
  if (remainingPercent === undefined) throw new Error('invalid quota response')

  const plan = {
    usedPercent: clampPercent(100 - remainingPercent),
    remainingPercent,
    resetAt: toIso(json?.quota_reset_date_utc ?? json?.quota_reset_date),
  }
  if (premium.unlimited === true || premium.overage_permitted === true) plan.unlimited = true

  const result = {
    ok: true,
    provider: route.provider,
    kind,
    planName: typeof json?.copilot_plan === 'string' ? json.copilot_plan : undefined,
    plan,
    updatedAt: nowIso(),
  }
  if (Boolean(json?.token_based_billing) || Boolean(premium?.token_based_billing)) result.tokenBasedBilling = true

  const chat = snapshotOf(json, 'chat')
  const chatRemaining = chat ? remainingPercentOf(chat) : undefined
  if (chatRemaining !== undefined) {
    result.chat = {
      remainingPercent: chatRemaining,
      usedPercent: clampPercent(100 - chatRemaining),
    }
  }
  return result
}

function snapshotOf(json, name) {
  const snapshot = json?.quota_snapshots?.[name]
  return snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) ? snapshot : undefined
}

/** Prefer `percent_remaining`; fall back to entitlement/quota_remaining ratios. */
function remainingPercentOf(snapshot) {
  const direct = numberOf(snapshot.percent_remaining)
  if (direct !== undefined) return clampPercent(Math.round(direct))
  const total = numberOf(snapshot.entitlement)
  const remaining = numberOf(snapshot.quota_remaining) ?? numberOf(snapshot.remaining)
  if (total === undefined || total <= 0 || remaining === undefined) return undefined
  return clampPercent(Math.round((remaining / total) * 100))
}

function numberOf(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}
