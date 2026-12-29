/**
 * Default-deny model routing policy for Kentaur Flow.
 *
 * Hard rule:
 *   1. Anthropic/Claude, Google/Gemini and OpenAI/ChatGPT/GPT vendors are
 *      unconditionally banned for every role, subagent, default and harness route.
 *   2. Excluded providers (the opencode-zen-free router) are refused.
 *   3. Only models on the explicit owner-approved allowlist run automatically.
 *   4. Every other non-banned, non-excluded route (for example commandcode or
 *      qwen-token-plan) is approval-required and requires Leader-only,
 *      host-enforced triple human approval plus a single-use expiring grant
 *      bound to the session, role, named provider/model and task/run.
 *
 * Subscription "covered" flags, price-cap guesses and free-suffix heuristics are
 * intentionally not part of the policy: an unlisted model never becomes allowed
 * automatically.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const ROUTING_POLICY_URL = new URL('../capabilities/model-routing.json', import.meta.url)

const DEFAULT_ALLOWLIST = Object.freeze([
  Object.freeze({
    provider: 'opencode-go', model: 'beam-contributor', name: 'Beam Contributor', tier: 'free',
    inputPricePerMillion: 0, outputPricePerMillion: 0, ownerApproved: true,
    sourceUrl: 'https://opencode.ai/inference/go/v1/models', notes: 'Verified zero-cost OpenCode Go contributor free endpoint.',
  }),
  Object.freeze({
    provider: 'opencode-go', model: 'iceman-contributor-free', name: 'Iceman Contributor Free', tier: 'free',
    inputPricePerMillion: 0, outputPricePerMillion: 0, ownerApproved: true,
    sourceUrl: 'https://opencode.ai/inference/go/v1/models', notes: 'Verified zero-cost OpenCode Go contributor free endpoint.',
  }),
  Object.freeze({
    provider: 'opencode-go', model: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash', tier: 'low-cost',
    inputPricePerMillion: 0.15, outputPricePerMillion: 0.6, ownerApproved: true,
    sourceUrl: 'https://opencode.ai/inference/go/v1/models', notes: 'Owner-approved low-cost model ($0.15 input / $0.60 output per 1M tokens).',
  }),
  Object.freeze({
    provider: 'opencode-go', model: 'hy4-flash', name: 'Hy4 flash', tier: 'low-cost',
    inputPricePerMillion: 0.07, outputPricePerMillion: 0.281, ownerApproved: true,
    sourceUrl: 'https://opencode.ai/inference/go/v1/models', notes: 'Owner-approved low-cost model ($0.07 input / $0.281 output per 1M tokens).',
  }),
])

export const DEFAULT_MODEL_ROUTING_POLICY = Object.freeze({
  version: 2,
  hardRule: 'Default deny: only explicitly owner-approved allowlisted models run automatically; banned vendors are unconditionally refused; every other route requires Leader-only triple human approval.',
  bannedVendors: Object.freeze([
    Object.freeze({ id: 'anthropic', label: 'Anthropic / Claude', patterns: Object.freeze(['anthropic', 'claude']) }),
    Object.freeze({ id: 'google', label: 'Google / Gemini', patterns: Object.freeze(['google', 'gemini', 'gemma']) }),
    Object.freeze({ id: 'openai', label: 'OpenAI / ChatGPT / GPT', patterns: Object.freeze(['openai', 'chatgpt', 'gpt']) }),
  ]),
  excludedProviders: Object.freeze({
    'opencode-zen-free': 'Free-router provider (dsh-opencode-free) is excluded from KFlow routing; use an owner-approved allowlisted route instead.',
  }),
  allowlist: DEFAULT_ALLOWLIST,
  approval: Object.freeze({
    approverPreset: 'kflow',
    confirmations: 3,
    ttlMinutes: 30,
    singleUseActivation: true,
    audit: true,
  }),
  benchmarkSources: Object.freeze(['artificialanalysis.ai', 'arena.ai', 'openrouter.ai', 'benchlm.ai']),
  providerDocSources: Object.freeze(['opencode.ai', 'commandcode.ai', 'qwen.ai', 'qwenlm.github.io', 'platform.qwen.com']),
  taskProfiles: Object.freeze({}),
})

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function priceNumber(value) {
  if (value === undefined || value === null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : null
}

function normalizeTier(entry) {
  if (text(entry?.tier).toLowerCase() === 'free') return 'free'
  const input = priceNumber(entry?.inputPricePerMillion)
  const output = priceNumber(entry?.outputPricePerMillion)
  if (input === 0 && output === 0) return 'free'
  return 'low-cost'
}

function normalizeAllowlistEntry(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null
  const provider = text(entry.provider)
  const model = text(entry.model)
  if (provider === '' || model === '') return null
  if (entry.ownerApproved !== true) return null
  return {
    provider,
    model,
    name: text(entry.name) || model,
    tier: normalizeTier(entry),
    inputPricePerMillion: priceNumber(entry.inputPricePerMillion),
    outputPricePerMillion: priceNumber(entry.outputPricePerMillion),
    ownerApproved: true,
    sourceUrl: text(entry.sourceUrl) || null,
    notes: text(entry.notes) || null,
  }
}

function normalizeBannedVendor(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null
  const id = text(entry.id)
  const patterns = (Array.isArray(entry.patterns) ? entry.patterns : [])
    .map((pattern) => text(pattern).toLowerCase())
    .filter(Boolean)
  if (id === '' || patterns.length === 0) return null
  return { id, label: text(entry.label) || id, patterns }
}

function normalizeApproval(approval) {
  const raw = approval && typeof approval === 'object' && !Array.isArray(approval) ? approval : {}
  const rawTtl = Number(raw.ttlMinutes)
  const ttlMinutes = Number.isFinite(rawTtl) && rawTtl >= 1 && rawTtl <= 240 ? rawTtl : 30
  const rawConfirmations = Number(raw.confirmations)
  return {
    approverPreset: 'kflow',
    confirmations: Number.isFinite(rawConfirmations) && rawConfirmations >= 3 ? Math.floor(rawConfirmations) : 3,
    ttlMinutes,
    singleUseActivation: true,
    audit: true,
  }
}

/** Normalize an arbitrary policy object and apply hard-policy floors. */
export function normalizeModelRoutingPolicy(policy) {
  const base = policy && typeof policy === 'object' && !Array.isArray(policy) ? policy : loadModelRoutingPolicy()
  const excludedProviders = base.excludedProviders && typeof base.excludedProviders === 'object' && !Array.isArray(base.excludedProviders)
    ? { ...base.excludedProviders }
    : { ...DEFAULT_MODEL_ROUTING_POLICY.excludedProviders }
  const bannedVendors = (Array.isArray(base.bannedVendors) ? base.bannedVendors : DEFAULT_MODEL_ROUTING_POLICY.bannedVendors)
    .map(normalizeBannedVendor)
    .filter(Boolean)
  const allowlist = (Array.isArray(base.allowlist) ? base.allowlist : DEFAULT_MODEL_ROUTING_POLICY.allowlist)
    .map(normalizeAllowlistEntry)
    .filter(Boolean)
  return {
    version: Number.isFinite(Number(base.version)) ? Number(base.version) : 2,
    hardRule: text(base.hardRule) || DEFAULT_MODEL_ROUTING_POLICY.hardRule,
    bannedVendors: bannedVendors.length > 0 ? bannedVendors : DEFAULT_MODEL_ROUTING_POLICY.bannedVendors.map(normalizeBannedVendor),
    excludedProviders,
    allowlist,
    approval: normalizeApproval(base.approval),
    benchmarkSources: Array.isArray(base.benchmarkSources) ? base.benchmarkSources.map(text).filter(Boolean) : [...DEFAULT_MODEL_ROUTING_POLICY.benchmarkSources],
    providerDocSources: Array.isArray(base.providerDocSources) ? base.providerDocSources.map(text).filter(Boolean) : [...DEFAULT_MODEL_ROUTING_POLICY.providerDocSources],
    taskProfiles: base.taskProfiles && typeof base.taskProfiles === 'object' && !Array.isArray(base.taskProfiles) ? base.taskProfiles : {},
  }
}

/** Load the operator-editable policy with a safe built-in default-deny fallback. */
export function loadModelRoutingPolicy() {
  try {
    const parsed = JSON.parse(readFileSync(fileURLToPath(ROUTING_POLICY_URL), 'utf8'))
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return normalizeModelRoutingPolicy({ ...DEFAULT_MODEL_ROUTING_POLICY, ...parsed })
    }
  } catch {
    // Fall through to the built-in policy in read-only/minimal deployments.
  }
  return normalizeModelRoutingPolicy(DEFAULT_MODEL_ROUTING_POLICY)
}

/** Host-enforced approval configuration; never trusts looser settings. */
export function approvalPolicyFor(policy = loadModelRoutingPolicy()) {
  return normalizeModelRoutingPolicy(policy).approval
}

function policyEntry(map, key) {
  if (!map || typeof map !== 'object') return undefined
  if (Object.prototype.hasOwnProperty.call(map, key)) return map[key]
  const lower = key.toLowerCase()
  for (const [candidate, value] of Object.entries(map)) {
    if (candidate.toLowerCase() === lower) return value
  }
  return undefined
}

/** Provider exclusion metadata (excluded providers are hard-refused, not approvable). */
export function providerPolicyFor(provider, policy = loadModelRoutingPolicy()) {
  const normalized = text(provider)
  const normalizedPolicy = normalizeModelRoutingPolicy(policy)
  const excludedReason = policyEntry(normalizedPolicy.excludedProviders, normalized)
  if (typeof excludedReason === 'string' && excludedReason !== '') {
    return {
      provider: normalized,
      excluded: true,
      exclusionReason: excludedReason,
      allowlistedModels: normalizedPolicy.allowlist.filter((entry) => entry.provider.toLowerCase() === normalized.toLowerCase()).map((entry) => entry.model),
    }
  }
  return {
    provider: normalized,
    excluded: false,
    exclusionReason: null,
    allowlistedModels: normalizedPolicy.allowlist.filter((entry) => entry.provider.toLowerCase() === normalized.toLowerCase()).map((entry) => entry.model),
  }
}

export function isExcludedProvider(provider, policy = loadModelRoutingPolicy()) {
  return providerPolicyFor(provider, policy).excluded === true
}

/** Return the hard-banned vendor entry matching provider/model, if any. */
export function bannedVendorFor(provider, model, policy = loadModelRoutingPolicy()) {
  const normalizedPolicy = normalizeModelRoutingPolicy(policy)
  const haystack = `${text(provider)}/${text(model)}`.toLowerCase()
  for (const vendor of normalizedPolicy.bannedVendors) {
    for (const pattern of vendor.patterns) {
      if (haystack.includes(pattern.toLowerCase())) return vendor
    }
  }
  return null
}

export function isBannedModel(provider, model, policy = loadModelRoutingPolicy()) {
  return bannedVendorFor(provider, model, policy) !== null
}

/** Find an exact owner-approved allowlist entry (provider + model). */
export function findAllowlistEntry(provider, model, policy = loadModelRoutingPolicy()) {
  const normalizedPolicy = normalizeModelRoutingPolicy(policy)
  const providerLower = text(provider).toLowerCase()
  const modelLower = text(model).toLowerCase()
  return normalizedPolicy.allowlist.find((entry) =>
    entry.provider.toLowerCase() === providerLower && entry.model.toLowerCase() === modelLower) ?? null
}

export function isAllowlistedModel(provider, model, policy = loadModelRoutingPolicy()) {
  return findAllowlistEntry(provider, model, policy) !== null
}

/** Conservative model hint: only explicit free allowlist entries are marked free. */
export function modelFreeHint(provider, model, policy = loadModelRoutingPolicy()) {
  const entry = findAllowlistEntry(provider, model, policy)
  return entry !== null && entry.tier === 'free'
}

/** Classify one route against the default-deny policy. */
export function classifyModelRoute(input = {}, options = {}) {
  const policy = normalizeModelRoutingPolicy(options?.policy)
  const provider = text(input.provider ?? input.providerID)
  const model = text(input.model ?? input.modelID ?? input.id)
  const baseCandidate = {
    provider,
    model,
    reasoningEffort: text(input.reasoningEffort) || null,
    inputPricePerMillion: priceNumber(input.inputPricePerMillion ?? input.pricePerMillionInput ?? input.pricing?.input),
    outputPricePerMillion: priceNumber(input.outputPricePerMillion ?? input.pricePerMillionOutput ?? input.pricing?.output),
    qualityScore: Number.isFinite(Number(input.qualityScore)) ? Number(input.qualityScore) : null,
    sourceUrl: text(input.sourceUrl) || null,
    notes: text(input.notes).slice(0, 500) || null,
  }
  if (provider === '' || model === '') {
    return {
      ok: false,
      status: 'invalid',
      policyStatus: 'invalid',
      requiresApproval: false,
      tier: null,
      policyReason: 'provider and model are required',
      candidate: null,
      allowlistEntry: null,
      bannedVendor: null,
    }
  }
  const bannedVendor = bannedVendorFor(provider, model, policy)
  if (bannedVendor !== null) {
    return {
      ok: false,
      status: 'banned',
      policyStatus: 'banned',
      requiresApproval: false,
      tier: null,
      policyReason: `${provider}/${model} is unconditionally banned (${bannedVendor.label}); hard-blocked for every role, subagent, default and harness route`,
      candidate: baseCandidate,
      allowlistEntry: null,
      bannedVendor,
    }
  }
  const providerInfo = providerPolicyFor(provider, policy)
  if (providerInfo.excluded) {
    return {
      ok: false,
      status: 'excluded',
      policyStatus: 'excluded',
      requiresApproval: false,
      tier: null,
      policyReason: `provider ${provider} is excluded from KFlow routing: ${providerInfo.exclusionReason}`,
      candidate: baseCandidate,
      allowlistEntry: null,
      bannedVendor: null,
    }
  }
  const entry = findAllowlistEntry(provider, model, policy)
  if (entry !== null) {
    const candidate = {
      ...baseCandidate,
      provider: entry.provider,
      model: entry.model,
      name: entry.name,
      tier: entry.tier,
      inputPricePerMillion: entry.inputPricePerMillion,
      outputPricePerMillion: entry.outputPricePerMillion,
      ownerApproved: true,
    }
    return {
      ok: true,
      status: 'allowed',
      policyStatus: 'allowed',
      requiresApproval: false,
      tier: entry.tier,
      policyReason: `owner-approved allowlisted ${entry.tier} model (${formatPrice(entry.inputPricePerMillion)} input / ${formatPrice(entry.outputPricePerMillion)} output per 1M tokens)`,
      candidate,
      allowlistEntry: entry,
      bannedVendor: null,
    }
  }
  return {
    ok: false,
    status: 'approval-required',
    policyStatus: 'approval-required',
    requiresApproval: true,
    tier: 'exception',
    policyReason: `${provider}/${model} is not on the owner-approved allowlist; blocked by default and requires Leader-only triple human approval for a single-use expiring exception`,
    candidate: { ...baseCandidate, provider, model },
    allowlistEntry: null,
    bannedVendor: null,
  }
}

function formatPrice(value) {
  if (value === null || value === undefined) return 'unknown'
  return `$${Number(value)}`
}

/** Compute a human-readable cost/usage impact line for approval cards and audits. */
export function modelUsageCostImpact(input = {}, options = {}) {
  const policy = normalizeModelRoutingPolicy(options?.policy)
  const entry = findAllowlistEntry(input.provider, input.model, policy)
  const inputPrice = entry ? entry.inputPricePerMillion : priceNumber(input.inputPricePerMillion)
  const outputPrice = entry ? entry.outputPricePerMillion : priceNumber(input.outputPricePerMillion)
  if (inputPrice === null || outputPrice === null) {
    return 'pricing is NOT verified in policy or request; assume potentially expensive provider billing and no automatic cost cap for this exception'
  }
  const sampleInputTokens = 100000
  const sampleOutputTokens = 20000
  const sampleCost = (sampleInputTokens / 1_000_000) * inputPrice + (sampleOutputTokens / 1_000_000) * outputPrice
  return `input $${inputPrice} / 1M tokens, output $${outputPrice} / 1M tokens; example 100k input + 20k output ≈ $${Number(sampleCost.toFixed(6))}`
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
    version: normalized.version,
    hardRule: normalized.hardRule,
    defaultDeny: true,
    bannedVendors: normalized.bannedVendors,
    excludedProviders: normalized.excludedProviders,
    allowlist: normalized.allowlist,
    approval: normalized.approval,
    ranking: {
      automaticOrder: ['free', 'low-cost'],
      nonAllowlisted: 'Leader-only triple human approval exception (single-use, expiring, session+role+model+task bound)',
    },
    benchmarkSources: normalized.benchmarkSources,
    providerDocSources: normalized.providerDocSources,
    taskProfiles: normalized.taskProfiles,
  }
}

/**
 * Classify one candidate for automatic selection. Allowlisted models are ok;
 * banned/excluded/invalid routes are refused; non-allowlisted routes are
 * refused for automatic use with `requiresApproval: true`.
 */
export function evaluateModelCandidate(input = {}, options = {}) {
  const policy = normalizeModelRoutingPolicy(options?.policy)
  const classification = classifyModelRoute(input, { policy })
  if (classification.ok) {
    return {
      ok: true,
      tier: classification.tier,
      candidate: { ...classification.candidate, qualityScore: classification.candidate?.qualityScore ?? null },
      reason: classification.policyReason,
      policyStatus: classification.policyStatus,
      allowlistEntry: classification.allowlistEntry,
    }
  }
  return {
    ok: false,
    tier: classification.tier,
    candidate: classification.candidate,
    reason: classification.policyReason,
    policyStatus: classification.policyStatus,
    classification: classification.status,
    requiresApproval: classification.requiresApproval === true,
    bannedVendor: classification.bannedVendor,
  }
}

const TIER_RANK = Object.freeze({ free: 0, 'low-cost': 1 })

function candidateCost(candidate) {
  const input = Number(candidate?.inputPricePerMillion ?? 0)
  const output = Number(candidate?.outputPricePerMillion ?? 0)
  return (Number.isFinite(input) ? input : 0) + (Number.isFinite(output) ? output : 0)
}

function compareRanked(a, b) {
  const tierDiff = (TIER_RANK[a.tier] ?? 9) - (TIER_RANK[b.tier] ?? 9)
  if (tierDiff !== 0) return tierDiff
  const costDiff = candidateCost(a.candidate) - candidateCost(b.candidate)
  if (costDiff !== 0) return costDiff
  const qDiff = (b.candidate.qualityScore ?? -Infinity) - (a.candidate.qualityScore ?? -Infinity)
  if (qDiff !== 0 && Number.isFinite(qDiff)) return qDiff
  return a.index - b.index
}

/** Evaluate/rank candidates; only allowlisted models can be allowed. */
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

/** Choose the best allowlisted candidate for automatic use. */
export function chooseModelCandidate(list = [], options = {}) {
  const { allowed, refused } = evaluateModelCandidates(list, options)
  if (allowed.length === 0) {
    const reason = refused.length > 0
      ? refused.map((item) => item.reason).join('; ')
      : 'no model candidates supplied from the owner-approved allowlist'
    const error = new Error(`No model candidate satisfies the default-deny allowlist policy: ${reason}`)
    error.code = 'MODEL_POLICY_REFUSED'
    error.refused = refused
    throw error
  }
  return { selected: allowed[0], allowed, refused }
}
