/**
 * Leader model-selection and autonomous routing policy for Kentaur Flow.
 *
 * Priority tiers:
 *   1. subscription-free: free endpoint from an owner-paid plan provider.
 *   2. free: other genuinely free models from non-router providers.
 *   3. subscription: paid models covered by an owner-confirmed plan.
 *   4. paid: cheapest paid models within the $1/1M input-or-output cap.
 * Excluded providers (for example the opencode-zen-free free router) are always refused.
 * Pricing evidence is mandatory for paid models; owner-confirmed plan evidence is
 * mandatory for subscription models.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const ROUTING_POLICY_URL = new URL('../capabilities/model-routing.json', import.meta.url)

export const MODEL_COST_CAP_USD_PER_MILLION = 1

export const DEFAULT_MODEL_ROUTING_POLICY = Object.freeze({
  version: 1,
  costCapUsdPerMillionInputOrOutput: MODEL_COST_CAP_USD_PER_MILLION,
  excludedProviders: {
    'opencode-zen-free': 'Free-router provider (dsh-opencode-free) is excluded from KFlow routing.',
  },
  paidSubscriptionProviders: {
    'opencode-go': { label: 'OpenCode Go', plan: 'owner-confirmed paid subscription', freeEndpoints: ['beam-free', 'iceman-contributor-free', 'longcat-2.5-free'] },
    commandcode: { label: 'Command Code', plan: 'owner-confirmed paid subscription', freeEndpoints: [] },
    'qwen-token-plan': { label: 'Qwen Token Plan', plan: 'owner-confirmed paid token plan', freeEndpoints: [] },
  },
  benchmarkSources: ['artificialanalysis.ai', 'arena.ai', 'openrouter.ai', 'benchlm.ai'],
  providerDocSources: ['opencode.ai', 'commandcode.ai', 'qwen.ai', 'qwenlm.github.io', 'platform.qwen.com'],
  taskProfiles: {},
})

/** Load the operator-editable provider/task routing policy with a safe built-in fallback. */
export function loadModelRoutingPolicy() {
  try {
    const parsed = JSON.parse(readFileSync(fileURLToPath(ROUTING_POLICY_URL), 'utf8'))
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return {
        ...DEFAULT_MODEL_ROUTING_POLICY,
        ...parsed,
        costCapUsdPerMillionInputOrOutput: Number.isFinite(Number(parsed.costCapUsdPerMillionInputOrOutput))
          ? Number(parsed.costCapUsdPerMillionInputOrOutput)
          : MODEL_COST_CAP_USD_PER_MILLION,
      }
    }
  } catch {
    // Fall through to the built-in policy in read-only/minimal deployments.
  }
  return DEFAULT_MODEL_ROUTING_POLICY
}

export function normalizeModelRoutingPolicy(policy) {
  const base = policy && typeof policy === 'object' ? policy : loadModelRoutingPolicy()
  return {
    ...DEFAULT_MODEL_ROUTING_POLICY,
    ...base,
    costCapUsdPerMillionInputOrOutput: Number.isFinite(Number(base.costCapUsdPerMillionInputOrOutput))
      ? Number(base.costCapUsdPerMillionInputOrOutput)
      : MODEL_COST_CAP_USD_PER_MILLION,
  }
}

/** Return provider classification from the routing policy. */
function policyEntry(map, provider) {
  if (!map || typeof map !== 'object') return undefined
  if (Object.prototype.hasOwnProperty.call(map, provider)) return map[provider]
  const lower = provider.toLowerCase()
  for (const [key, value] of Object.entries(map)) {
    if (key.toLowerCase() === lower) return value
  }
  return undefined
}

export function providerPolicyFor(provider, policy = loadModelRoutingPolicy()) {
  const normalized = text(provider)
  const normalizedPolicy = normalizeModelRoutingPolicy(policy)
  const excludedReason = policyEntry(normalizedPolicy.excludedProviders, normalized)
  if (typeof excludedReason === 'string' && excludedReason !== '') {
    return { provider: normalized, excluded: true, exclusionReason: excludedReason, paidPlan: null }
  }
  const paid = policyEntry(normalizedPolicy.paidSubscriptionProviders, normalized)
  if (paid && typeof paid === 'object') {
    return {
      provider: normalized,
      excluded: false,
      exclusionReason: null,
      paidPlan: {
        label: text(paid.label) || normalized,
        plan: text(paid.plan) || 'owner-confirmed paid plan',
        freeEndpoints: Array.isArray(paid.freeEndpoints) ? paid.freeEndpoints.map(text).filter(Boolean) : [],
      },
    }
  }
  return { provider: normalized, excluded: false, exclusionReason: null, paidPlan: null }
}

export function isExcludedProvider(provider, policy = loadModelRoutingPolicy()) {
  return providerPolicyFor(provider, policy).excluded === true
}

export function isPaidSubscriptionProvider(provider, policy = loadModelRoutingPolicy()) {
  return providerPolicyFor(provider, policy).paidPlan !== null
}

const FREE_MODEL_ID_RE = /(?:^|[-/:])free(?:$|[-/:])/iu

/** Conservative model-id hint; callers still supply/verify cited free-endpoint evidence. */
export function modelFreeHint(provider, model, policy = loadModelRoutingPolicy()) {
  const normalizedModel = text(model)
  const info = providerPolicyFor(provider, policy)
  if (info.paidPlan?.freeEndpoints?.includes(normalizedModel)) return true
  return FREE_MODEL_ID_RE.test(normalizedModel)
}

/** Find the task profile configured for a role preset. */
export function taskProfileForPreset(preset, policy = loadModelRoutingPolicy()) {
  const normalizedPolicy = normalizeModelRoutingPolicy(policy)
  for (const [id, profile] of Object.entries(normalizedPolicy.taskProfiles ?? {})) {
    if (Array.isArray(profile?.roles) && profile.roles.includes(preset)) {
      return { id, profile }
    }
  }
  return null
}

/** Trusted benchmark and provider-documentation hosts accepted in cited evidence. */
export function trustedEvidenceSources(policy = loadModelRoutingPolicy()) {
  const normalized = normalizeModelRoutingPolicy(policy)
  return [...new Set([
    ...(Array.isArray(normalized.benchmarkSources) ? normalized.benchmarkSources : []),
    ...(Array.isArray(normalized.providerDocSources) ? normalized.providerDocSources : []),
  ].map((host) => text(host).toLowerCase()).filter(Boolean))]
}

/** Compact policy summary exposed by session_bridge_models. */
export function routingPolicySummary(policy = loadModelRoutingPolicy()) {
  const normalized = normalizeModelRoutingPolicy(policy)
  return {
    costCapUsdPerMillionInputOrOutput: normalized.costCapUsdPerMillionInputOrOutput,
    excludedProviders: normalized.excludedProviders ?? {},
    paidSubscriptionProviders: normalized.paidSubscriptionProviders ?? {},
    benchmarkSources: Array.isArray(normalized.benchmarkSources) ? normalized.benchmarkSources : [],
    providerDocSources: Array.isArray(normalized.providerDocSources) ? normalized.providerDocSources : [],
    taskProfiles: normalized.taskProfiles ?? {},
  }
}

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function priceNumber(value) {
  if (value === undefined || value === null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : null
}

function normalizePricePair(input) {
  return {
    input: priceNumber(input.inputPricePerMillion ?? input.pricePerMillionInput ?? input.input_price_per_million ?? input.pricing?.input),
    output: priceNumber(input.outputPricePerMillion ?? input.pricePerMillionOutput ?? input.output_price_per_million ?? input.pricing?.output),
  }
}

function validSourceUrl(raw) {
  const value = text(raw)
  if (value === '') return ''
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') ? url.toString() : ''
  } catch {
    return ''
  }
}

/** Classify one candidate against the provider/priority/cost policy. */
export function evaluateModelCandidate(input = {}, options = {}) {
  const policy = normalizeModelRoutingPolicy(options?.policy)
  const provider = text(input.provider ?? input.providerID)
  const model = text(input.model ?? input.modelID ?? input.id)
  if (provider === '' || model === '') {
    return { ok: false, reason: 'provider and model are required', candidate: null }
  }
  const providerInfo = providerPolicyFor(provider, policy)
  const prices = normalizePricePair(input)
  const explicitlyFree = input.isFree === true || input.free === true || (prices.input === 0 && prices.output === 0)
  const vendor = text(input.vendor)
  const subscriptionCovered = input.subscriptionCovered === true && text(input.subscriptionPlan) !== ''
  const sourceUrl = validSourceUrl(input.sourceUrl)
  const providerPlan = providerInfo.paidPlan
  const candidate = {
    provider,
    model,
    reasoningEffort: text(input.reasoningEffort) || null,
    vendor: vendor || null,
    isFree: explicitlyFree,
    subscriptionProvider: providerPlan !== null || input.subscriptionProvider === true,
    subscriptionCovered,
    subscriptionPlan: subscriptionCovered ? text(input.subscriptionPlan) : (providerPlan?.plan ?? null),
    providerPlan: providerPlan?.plan ?? null,
    inputPricePerMillion: prices.input,
    outputPricePerMillion: prices.output,
    qualityScore: Number.isFinite(Number(input.qualityScore)) ? Number(input.qualityScore) : null,
    sourceUrl: sourceUrl || null,
    rationale: text(input.rationale).slice(0, 2000) || null,
    benchmarkEvidence: Array.isArray(input.benchmarkEvidence) ? input.benchmarkEvidence : null,
    notes: text(input.notes).slice(0, 500) || null,
  }
  if (providerInfo.excluded) {
    return { ok: false, reason: `provider ${provider} is excluded from KFlow routing: ${providerInfo.exclusionReason}`, candidate }
  }
  if (explicitlyFree) {
    if (providerPlan !== null) {
      return {
        ok: true,
        tier: 'subscription-free',
        candidate,
        reason: `free endpoint from owner-paid plan provider ${provider} (${providerPlan.plan})`,
      }
    }
    return { ok: true, tier: 'free', candidate, reason: 'currently free model from approved non-router provider' }
  }
  if (subscriptionCovered) {
    return { ok: true, tier: 'subscription', candidate, reason: `owner-confirmed plan: ${candidate.subscriptionPlan}` }
  }
  if (prices.input === null || prices.output === null) {
    return { ok: false, reason: `pricing evidence missing for ${provider}/${model}; provide input and output price per million tokens or confirm free/subscribed`, candidate }
  }
  const cap = Number(policy.costCapUsdPerMillionInputOrOutput ?? MODEL_COST_CAP_USD_PER_MILLION)
  if (prices.input > cap || prices.output > cap) {
    return {
      ok: false,
      reason: `${provider}/${model} exceeds the $${cap}/1M input OR output cap (input=$${prices.input}, output=$${prices.output}) and is not free or covered by an owner-confirmed subscription plan`,
      candidate,
    }
  }
  return { ok: true, tier: 'paid', candidate, reason: `within $${cap}/1M input OR output cap` }
}

const TIER_RANK = Object.freeze({ 'subscription-free': 0, free: 1, subscription: 2, paid: 3 })

function compareRanked(a, b) {
  const tierDiff = (TIER_RANK[a.tier] ?? 9) - (TIER_RANK[b.tier] ?? 9)
  if (tierDiff !== 0) return tierDiff
  if (a.tier === 'subscription-free' || a.tier === 'free' || a.tier === 'subscription') {
    const qDiff = (b.candidate.qualityScore ?? -Infinity) - (a.candidate.qualityScore ?? -Infinity)
    if (qDiff !== 0 && Number.isFinite(qDiff)) return qDiff
    return a.index - b.index
  }
  const aCost = (a.candidate.inputPricePerMillion ?? 0) + (a.candidate.outputPricePerMillion ?? 0)
  const bCost = (b.candidate.inputPricePerMillion ?? 0) + (b.candidate.outputPricePerMillion ?? 0)
  if (aCost !== bCost) return aCost - bCost
  const qDiff = (b.candidate.qualityScore ?? -Infinity) - (a.candidate.qualityScore ?? -Infinity)
  if (qDiff !== 0 && Number.isFinite(qDiff)) return qDiff
  return a.index - b.index
}

/** Evaluate/rank a list of candidates, returning allowed and refused lists. */
export function evaluateModelCandidates(list = [], options = {}) {
  const allowed = []
  const refused = []
  for (const [index, input] of (Array.isArray(list) ? list : []).entries()) {
    const result = evaluateModelCandidate(input, options)
    if (result.ok) allowed.push({ ...result, index })
    else refused.push({ ...result, index, input })
  }
  allowed.sort(compareRanked)
  return { allowed, refused }
}

/** Choose the best allowed candidate under the provider/priority/cost policy. */
export function chooseModelCandidate(list = [], options = {}) {
  const { allowed, refused } = evaluateModelCandidates(list, options)
  if (allowed.length === 0) {
    const reason = refused.length > 0
      ? refused.map((item) => item.reason).join('; ')
      : 'no model candidates supplied with pricing/free evidence'
    const error = new Error(`No model candidate satisfies Leader model policy: ${reason}`)
    error.code = 'MODEL_POLICY_REFUSED'
    error.refused = refused
    throw error
  }
  return { selected: allowed[0], allowed, refused }
}
