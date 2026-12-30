/**
 * Default-deny tiered model routing policy for Kentaur Flow.
 *
 * Hard rules:
 *   1. Only explicit owner-approved allowlisted models run automatically.
 *   2. Automatic models must be eastern/open-weight or explicitly allowlisted
 *      free/plan routes; western commercial vendors are banned for automatic use.
 *   3. Western commercial or unknown non-allowlisted routes require Leader-only
 *      triple human approval for a named hard-task BYOK exception plus a
 *      single-use expiring grant.
 *   4. Excluded providers (opencode-zen-free) are always refused.
 *   5. Budget/price evaluation is enforced separately by model-budget.js:
 *      free first; normal tasks need >= $100 remaining per-model budget;
 *      $60-$99 is hard-only; below $60, stale/unknown budget, unknown pricing
 *      or over-cap pricing is blocked. Discounts only rank eligible models.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const ROUTING_POLICY_URL = new URL('../capabilities/model-routing.json', import.meta.url)

const DEFAULT_ALLOWLIST = Object.freeze([
  Object.freeze({
    provider: 'opencode-go', model: 'beam-contributor', name: 'Beam Contributor', tier: 'free', billingClass: 'free',
    budgetRequired: false, plan: null, vendor: 'opencode-go-approved',
    inputPricePerMillion: 0, outputPricePerMillion: 0, ownerApproved: true,
    sourceUrl: 'https://opencode.ai/inference/go/v1/models', notes: 'Verified zero-cost OpenCode Go contributor free endpoint.',
  }),
  Object.freeze({
    provider: 'opencode-go', model: 'iceman-contributor-free', name: 'Iceman Contributor Free', tier: 'free', billingClass: 'free',
    budgetRequired: false, plan: null, vendor: 'opencode-go-approved',
    inputPricePerMillion: 0, outputPricePerMillion: 0, ownerApproved: true,
    sourceUrl: 'https://opencode.ai/inference/go/v1/models', notes: 'Verified zero-cost OpenCode Go contributor free endpoint.',
  }),
  Object.freeze({
    provider: 'opencode-go', model: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash', tier: 'low-cost', billingClass: 'plan',
    budgetRequired: true, plan: 'opencode-go', vendor: 'deepseek',
    inputPricePerMillion: 0.15, outputPricePerMillion: 0.6, ownerApproved: true,
    sourceUrl: 'https://opencode.ai/inference/go/v1/models', notes: 'Owner-approved low-cost model ($0.15 input / $0.60 output per 1M tokens).',
  }),
  Object.freeze({
    provider: 'opencode-go', model: 'hy4-flash', name: 'Hy4 flash', tier: 'low-cost', billingClass: 'plan',
    budgetRequired: true, plan: 'opencode-go', vendor: 'tencent',
    inputPricePerMillion: 0.07, outputPricePerMillion: 0.281, ownerApproved: true,
    sourceUrl: 'https://opencode.ai/inference/go/v1/models', notes: 'Owner-approved low-cost model ($0.07 input / $0.281 output per 1M tokens).',
  }),
])

const DEFAULT_BANNED_VENDORS = Object.freeze([
  Object.freeze({ id: 'anthropic', label: 'Anthropic / Claude', patterns: Object.freeze(['anthropic', 'claude']) }),
  Object.freeze({ id: 'google', label: 'Google / Gemini', patterns: Object.freeze(['google', 'gemini', 'gemma']) }),
  Object.freeze({ id: 'openai', label: 'OpenAI / ChatGPT / GPT', patterns: Object.freeze(['openai', 'chatgpt', 'gpt']) }),
  Object.freeze({ id: 'microsoft', label: 'Microsoft / Copilot / Phi', patterns: Object.freeze(['microsoft', 'copilot', 'phi-']) }),
  Object.freeze({ id: 'mistral', label: 'Mistral', patterns: Object.freeze(['mistral', 'mixtral', 'codestral']) }),
  Object.freeze({ id: 'xai', label: 'xAI / Grok', patterns: Object.freeze(['xai', 'grok']) }),
  Object.freeze({ id: 'meta', label: 'Meta / Llama', patterns: Object.freeze(['meta-llama', 'llama']) }),
  Object.freeze({ id: 'amazon', label: 'Amazon / Nova', patterns: Object.freeze(['amazon', 'titan-']) }),
  Object.freeze({ id: 'cohere', label: 'Cohere', patterns: Object.freeze(['cohere', 'command-r', 'command-a']) }),
  Object.freeze({ id: 'ai21', label: 'AI21', patterns: Object.freeze(['ai21', 'jurassic']) }),
  Object.freeze({ id: 'perplexity', label: 'Perplexity', patterns: Object.freeze(['perplexity', 'sonar']) }),
])

const DEFAULT_EASTERN_VENDORS = Object.freeze([
  Object.freeze({ id: 'deepseek', label: 'DeepSeek', patterns: Object.freeze(['deepseek']) }),
  Object.freeze({ id: 'qwen', label: 'Alibaba Qwen', patterns: Object.freeze(['qwen', 'alibaba', 'qwenlm', 'tongyi']) }),
  Object.freeze({ id: 'zhipu', label: 'Zhipu GLM', patterns: Object.freeze(['zhipu', 'glm', 'chatglm', 'codegeex']) }),
  Object.freeze({ id: 'moonshot', label: 'Moonshot Kimi', patterns: Object.freeze(['moonshot', 'kimi']) }),
  Object.freeze({ id: 'minimax', label: 'MiniMax', patterns: Object.freeze(['minimax']) }),
  Object.freeze({ id: 'xiaomi', label: 'Xiaomi MiMo', patterns: Object.freeze(['xiaomi', 'mimo']) }),
  Object.freeze({ id: 'baidu', label: 'Baidu ERNIE', patterns: Object.freeze(['baidu', 'ernie']) }),
  Object.freeze({ id: 'bytedance', label: 'ByteDance Doubao', patterns: Object.freeze(['bytedance', 'doubao', 'seed-']) }),
  Object.freeze({ id: 'tencent', label: 'Tencent Hunyuan', patterns: Object.freeze(['tencent', 'hunyuan', 'hy3', 'hy4']) }),
  Object.freeze({ id: 'stepfun', label: 'StepFun', patterns: Object.freeze(['stepfun', 'step-']) }),
  Object.freeze({ id: 'baichuan', label: 'Baichuan', patterns: Object.freeze(['baichuan']) }),
  Object.freeze({ id: 'yi', label: '01.AI Yi', patterns: Object.freeze(['01-ai', 'yi-']) }),
  Object.freeze({ id: 'internlm', label: 'InternLM', patterns: Object.freeze(['internlm', 'shanghai-ai-lab']) }),
  Object.freeze({ id: 'openbmb', label: 'OpenBMB MiniCPM', patterns: Object.freeze(['openbmb', 'minicpm']) }),
  Object.freeze({ id: 'sensetime', label: 'SenseTime', patterns: Object.freeze(['sensetime', 'sensenova']) }),
  Object.freeze({ id: 'iflytek', label: 'iFlytek Spark', patterns: Object.freeze(['iflytek', 'spark-']) }),
])

const DEFAULT_BUDGET_RULES = Object.freeze({
  currency: 'USD',
  normalMinRemainingUsd: 100,
  hardMinRemainingUsd: 60,
  defaultTaskTier: 'normal',
  unknownBalanceBlocked: true,
  staleBalanceBlocked: true,
  balanceSources: Object.freeze({
    preferred: Object.freeze(['provider-api', 'provider-cli', 'browser-dashboard', 'owner-configured', 'manual']),
    staleAfterMinutes: Object.freeze({ 'provider-api': 60, 'provider-cli': 120, 'browser-dashboard': 360, 'owner-configured': 43200, manual: 43200 }),
    providerProbes: Object.freeze([]),
  }),
})

const DEFAULT_PRICE_CAPS = Object.freeze({
  normal: Object.freeze({ inputPerMillionUsd: 0.5, outputPerMillionUsd: 1.0 }),
  hard: Object.freeze({ inputPerMillionUsd: 2.0, outputPerMillionUsd: 5.0 }),
  perTaskUsd: 1.0,
  unknownPricingBlocked: true,
  sampleTokens: Object.freeze({ input: 100000, output: 20000 }),
})

const DEFAULT_TASK_TIERS = Object.freeze({
  easy: Object.freeze({ freeFirst: true, allowFree: true, freeBenchmarkMinScore: 0, allowPlan: true, allowByokException: false, minRemainingUsd: 100, priceCapTier: 'normal' }),
  normal: Object.freeze({ freeFirst: true, allowFree: true, freeBenchmarkMinScore: 75, allowPlan: true, allowByokException: false, minRemainingUsd: 100, priceCapTier: 'normal' }),
  hard: Object.freeze({ freeFirst: true, allowFree: true, freeBenchmarkMinScore: 85, allowPlan: true, allowByokException: true, minRemainingUsd: 60, priceCapTier: 'hard' }),
})

const DEFAULT_DISCOVERY = Object.freeze({
  enabled: true,
  intervalMinutes: 360,
  autoApplyPolicyChanges: false,
  proposalsRequireOwnerApproval: true,
  sources: Object.freeze([
    Object.freeze({
      id: 'openrouter-models', kind: 'openrouter-models', url: 'https://openrouter.ai/api/v1/models',
      trustedHost: 'openrouter.ai', freeOnly: true, region: 'eastern-open-weight',
    }),
  ]),
})

export const DEFAULT_MODEL_ROUTING_POLICY = Object.freeze({
  version: 3,
  hardRule: 'Default deny: only owner-approved eastern/open-weight models on the explicit allowlist run automatically. Western commercial vendors are banned by default and allowed only for hard-task BYOK exceptions via Leader-only triple approval. Free models are preferred; normal tasks require >= $100 remaining per-model budget, $60-$99 is hard-only, below $60/unknown/stale/over-cap/unknown-price is blocked. Discounts rank eligible models only.',
  bannedVendors: DEFAULT_BANNED_VENDORS,
  easternVendors: DEFAULT_EASTERN_VENDORS,
  excludedProviders: Object.freeze({
    'opencode-zen-free': 'Free-router provider (dsh-opencode-free) is excluded from KFlow routing; use an owner-approved allowlisted route instead.',
  }),
  allowlist: DEFAULT_ALLOWLIST,
  approval: Object.freeze({
    approverPreset: 'kflow', confirmations: 3, ttlMinutes: 30,
    singleUseActivation: true, audit: true, westernVendorException: 'hard-task-byok-only',
  }),
  budgetRules: DEFAULT_BUDGET_RULES,
  priceCaps: DEFAULT_PRICE_CAPS,
  taskTiers: DEFAULT_TASK_TIERS,
  discountRules: Object.freeze({ rankingOnly: true, canPromoteEligibility: false, maxRankingDiscountPercent: 50 }),
  discovery: DEFAULT_DISCOVERY,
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
  if (text(entry?.billingClass).toLowerCase() === 'free') return 'free'
  const input = priceNumber(entry?.inputPricePerMillion)
  const output = priceNumber(entry?.outputPricePerMillion)
  if (input === 0 && output === 0) return 'free'
  return 'low-cost'
}

function normalizeBillingClass(entry, tier) {
  const raw = text(entry?.billingClass).toLowerCase()
  if (['free', 'plan', 'byok'].includes(raw)) return raw
  return tier === 'free' ? 'free' : 'plan'
}

function normalizeAllowlistEntry(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null
  const provider = text(entry.provider)
  const model = text(entry.model)
  if (provider === '' || model === '') return null
  if (entry.ownerApproved !== true) return null
  const tier = normalizeTier(entry)
  const billingClass = normalizeBillingClass(entry, tier)
  return {
    provider,
    model,
    name: text(entry.name) || model,
    tier,
    billingClass,
    budgetRequired: entry.budgetRequired === undefined ? billingClass !== 'free' : entry.budgetRequired === true,
    plan: text(entry.plan) || null,
    vendor: text(entry.vendor) || null,
    inputPricePerMillion: priceNumber(entry.inputPricePerMillion),
    outputPricePerMillion: priceNumber(entry.outputPricePerMillion),
    ownerApproved: true,
    sourceUrl: text(entry.sourceUrl) || null,
    notes: text(entry.notes) || null,
  }
}

function normalizeVendor(entry) {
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
    westernVendorException: 'hard-task-byok-only',
  }
}

function numberOr(value, fallback, { min = 0 } = {}) {
  const n = Number(value)
  return Number.isFinite(n) && n >= min ? n : fallback
}

function plainObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function normalizeBudgetRules(input) {
  const raw = plainObject(input)
  const sources = plainObject(raw.balanceSources)
  const staleRaw = plainObject(sources.staleAfterMinutes)
  return {
    currency: 'USD',
    normalMinRemainingUsd: numberOr(raw.normalMinRemainingUsd, 100, { min: 0 }),
    hardMinRemainingUsd: numberOr(raw.hardMinRemainingUsd, 60, { min: 0 }),
    defaultTaskTier: ['easy', 'normal', 'hard'].includes(text(raw.defaultTaskTier)) ? text(raw.defaultTaskTier) : 'normal',
    unknownBalanceBlocked: true,
    staleBalanceBlocked: true,
    balanceSources: {
      preferred: (Array.isArray(sources.preferred) ? sources.preferred : DEFAULT_BUDGET_RULES.balanceSources.preferred)
        .map((item) => text(item)).filter(Boolean),
      staleAfterMinutes: {
        'provider-api': numberOr(staleRaw['provider-api'], 60, { min: 1 }),
        'provider-cli': numberOr(staleRaw['provider-cli'], 120, { min: 1 }),
        'browser-dashboard': numberOr(staleRaw['browser-dashboard'], 360, { min: 1 }),
        'owner-configured': numberOr(staleRaw['owner-configured'], 43200, { min: 1 }),
        manual: numberOr(staleRaw.manual, 43200, { min: 1 }),
      },
      providerProbes: (Array.isArray(sources.providerProbes) ? sources.providerProbes : [])
        .filter((probe) => probe && typeof probe === 'object' && !Array.isArray(probe)),
    },
  }
}

function normalizePriceCaps(input) {
  const raw = plainObject(input)
  const normal = plainObject(raw.normal)
  const hard = plainObject(raw.hard)
  const sample = plainObject(raw.sampleTokens)
  return {
    normal: {
      inputPerMillionUsd: numberOr(normal.inputPerMillionUsd, 0.5, { min: 0 }),
      outputPerMillionUsd: numberOr(normal.outputPerMillionUsd, 1.0, { min: 0 }),
    },
    hard: {
      inputPerMillionUsd: numberOr(hard.inputPerMillionUsd, 2.0, { min: 0 }),
      outputPerMillionUsd: numberOr(hard.outputPerMillionUsd, 5.0, { min: 0 }),
    },
    perTaskUsd: numberOr(raw.perTaskUsd, 1.0, { min: 0 }),
    unknownPricingBlocked: true,
    sampleTokens: {
      input: Math.floor(numberOr(sample.input, 100000, { min: 1 })),
      output: Math.floor(numberOr(sample.output, 20000, { min: 1 })),
    },
  }
}

function normalizeTaskTiers(input) {
  const raw = plainObject(input)
  const out = {}
  for (const tier of ['easy', 'normal', 'hard']) {
    const base = DEFAULT_TASK_TIERS[tier]
    const entry = plainObject(raw[tier])
    out[tier] = {
      freeFirst: entry.freeFirst !== false,
      allowFree: entry.allowFree !== false,
      freeBenchmarkMinScore: numberOr(entry.freeBenchmarkMinScore, base.freeBenchmarkMinScore, { min: 0 }),
      allowPlan: entry.allowPlan !== false,
      allowByokException: tier === 'hard' ? entry.allowByokException !== false : false,
      minRemainingUsd: numberOr(entry.minRemainingUsd, base.minRemainingUsd, { min: 0 }),
      priceCapTier: text(entry.priceCapTier) === 'hard' ? 'hard' : 'normal',
    }
  }
  return out
}

function normalizeDiscovery(input) {
  const raw = plainObject(input)
  const sources = (Array.isArray(raw.sources) ? raw.sources : DEFAULT_DISCOVERY.sources)
    .filter((source) => source && typeof source === 'object' && !Array.isArray(source))
    .map((source) => ({
      id: text(source.id) || 'source',
      kind: text(source.kind) || 'json',
      url: text(source.url),
      trustedHost: text(source.trustedHost) || null,
      freeOnly: source.freeOnly !== false,
      region: text(source.region) || 'eastern-open-weight',
    }))
    .filter((source) => source.url !== '')
  return {
    enabled: raw.enabled !== false,
    intervalMinutes: Math.floor(numberOr(raw.intervalMinutes, 360, { min: 15 })),
    autoApplyPolicyChanges: false,
    proposalsRequireOwnerApproval: true,
    sources,
  }
}

/** Normalize an arbitrary policy object and apply hard-policy floors. */
export function normalizeModelRoutingPolicy(policy) {
  const base = policy && typeof policy === 'object' && !Array.isArray(policy) ? policy : loadModelRoutingPolicy()
  const excludedProviders = base.excludedProviders && typeof base.excludedProviders === 'object' && !Array.isArray(base.excludedProviders)
    ? { ...base.excludedProviders }
    : { ...DEFAULT_MODEL_ROUTING_POLICY.excludedProviders }
  const bannedVendors = (Array.isArray(base.bannedVendors) ? base.bannedVendors : DEFAULT_MODEL_ROUTING_POLICY.bannedVendors)
    .map(normalizeVendor).filter(Boolean)
  const easternVendors = (Array.isArray(base.easternVendors) ? base.easternVendors : DEFAULT_MODEL_ROUTING_POLICY.easternVendors)
    .map(normalizeVendor).filter(Boolean)
  const allowlist = (Array.isArray(base.allowlist) ? base.allowlist : DEFAULT_MODEL_ROUTING_POLICY.allowlist)
    .map(normalizeAllowlistEntry).filter(Boolean)
  const discountRaw = plainObject(base.discountRules)
  return {
    version: 3,
    hardRule: text(base.hardRule) || DEFAULT_MODEL_ROUTING_POLICY.hardRule,
    bannedVendors: bannedVendors.length > 0 ? bannedVendors : DEFAULT_MODEL_ROUTING_POLICY.bannedVendors.map(normalizeVendor),
    easternVendors: easternVendors.length > 0 ? easternVendors : DEFAULT_MODEL_ROUTING_POLICY.easternVendors.map(normalizeVendor),
    excludedProviders,
    allowlist,
    approval: normalizeApproval(base.approval),
    budgetRules: normalizeBudgetRules(base.budgetRules),
    priceCaps: normalizePriceCaps(base.priceCaps),
    taskTiers: normalizeTaskTiers(base.taskTiers),
    discountRules: {
      rankingOnly: true,
      canPromoteEligibility: false,
      maxRankingDiscountPercent: numberOr(discountRaw.maxRankingDiscountPercent, 50, { min: 0 }),
    },
    discovery: normalizeDiscovery(base.discovery),
    benchmarkSources: Array.isArray(base.benchmarkSources) ? base.benchmarkSources.map(text).filter(Boolean) : [...DEFAULT_MODEL_ROUTING_POLICY.benchmarkSources],
    providerDocSources: Array.isArray(base.providerDocSources) ? base.providerDocSources.map(text).filter(Boolean) : [...DEFAULT_MODEL_ROUTING_POLICY.providerDocSources],
    taskProfiles: plainObject(base.taskProfiles),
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

function matchVendor(provider, model, vendors) {
  const haystack = `${text(provider)}/${text(model)}`.toLowerCase()
  if (haystack === '/') return null
  for (const vendor of vendors) {
    for (const pattern of vendor.patterns) {
      if (pattern !== '' && haystack.includes(pattern.toLowerCase())) return vendor
    }
  }
  return null
}

/** Western commercial vendor match (banned for automatic use; hard-task BYOK exception only). */
export function bannedVendorFor(provider, model, policy = loadModelRoutingPolicy()) {
  return matchVendor(provider, model, normalizeModelRoutingPolicy(policy).bannedVendors)
}

export function isBannedModel(provider, model, policy = loadModelRoutingPolicy()) {
  return bannedVendorFor(provider, model, policy) !== null
}

/** Eastern/open-weight vendor match used for automatic eligibility and discovery. */
export function easternVendorFor(provider, model, policy = loadModelRoutingPolicy()) {
  return matchVendor(provider, model, normalizeModelRoutingPolicy(policy).easternVendors)
}

export function isEasternModel(provider, model, policy = loadModelRoutingPolicy()) {
  return easternVendorFor(provider, model, policy) !== null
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

/** Classify one route against the default-deny tiered policy. */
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
    qualityScore: input.qualityScore !== undefined && input.qualityScore !== null && input.qualityScore !== '' && Number.isFinite(Number(input.qualityScore)) ? Number(input.qualityScore) : null,
    sourceUrl: text(input.sourceUrl) || null,
    notes: text(input.notes).slice(0, 500) || null,
  }
  if (provider === '' || model === '') {
    return {
      ok: false, status: 'invalid', policyStatus: 'invalid', requiresApproval: false,
      tier: null, billingClass: null, westernVendor: false, hardOnly: false,
      policyReason: 'provider and model are required', candidate: null, allowlistEntry: null,
      bannedVendor: null, easternVendor: null,
    }
  }
  const providerInfo = providerPolicyFor(provider, policy)
  if (providerInfo.excluded) {
    return {
      ok: false, status: 'excluded', policyStatus: 'excluded', requiresApproval: false,
      tier: null, billingClass: null, westernVendor: false, hardOnly: true,
      policyReason: `provider ${provider} is excluded from KFlow routing: ${providerInfo.exclusionReason}`,
      candidate: baseCandidate, allowlistEntry: null, bannedVendor: null, easternVendor: null,
    }
  }
  const bannedVendor = bannedVendorFor(provider, model, policy)
  const easternVendor = easternVendorFor(provider, model, policy)
  const entry = findAllowlistEntry(provider, model, policy)

  if (bannedVendor !== null) {
    return {
      ok: false,
      status: 'approval-required',
      policyStatus: 'approval-required',
      requiresApproval: true,
      tier: entry?.tier ?? 'exception',
      billingClass: 'byok',
      westernVendor: true,
      hardOnly: true,
      policyReason: `${provider}/${model} matches western commercial vendor ${bannedVendor.label}; banned by default and allowed only as a named hard-task BYOK exception after Leader-only triple human approval`,
      candidate: {
        ...baseCandidate,
        provider,
        model,
        name: entry?.name ?? text(input.name) ?? model,
        tier: entry?.tier ?? 'exception',
        billingClass: 'byok',
        inputPricePerMillion: entry?.inputPricePerMillion ?? baseCandidate.inputPricePerMillion,
        outputPricePerMillion: entry?.outputPricePerMillion ?? baseCandidate.outputPricePerMillion,
      },
      allowlistEntry: null,
      bannedVendor,
      easternVendor: null,
    }
  }

  if (entry !== null) {
    const candidate = {
      ...baseCandidate,
      provider: entry.provider,
      model: entry.model,
      name: entry.name,
      tier: entry.tier,
      billingClass: entry.billingClass,
      inputPricePerMillion: entry.inputPricePerMillion,
      outputPricePerMillion: entry.outputPricePerMillion,
      ownerApproved: true,
    }
    const label = entry.billingClass === 'free' || entry.tier === 'free' ? 'free' : 'low-cost'
    return {
      ok: true,
      status: 'allowed',
      policyStatus: 'allowed',
      requiresApproval: false,
      tier: entry.tier,
      billingClass: entry.billingClass,
      westernVendor: false,
      hardOnly: false,
      policyReason: `owner-approved allowlisted ${label} model (${formatPrice(entry.inputPricePerMillion)} input / ${formatPrice(entry.outputPricePerMillion)} output per 1M tokens)`,
      candidate,
      allowlistEntry: entry,
      bannedVendor: null,
      easternVendor,
    }
  }

  const hardOnly = easternVendor === null
  return {
    ok: false,
    status: 'approval-required',
    policyStatus: 'approval-required',
    requiresApproval: true,
    tier: 'exception',
    billingClass: 'byok',
    westernVendor: false,
    hardOnly,
    policyReason: hardOnly
      ? `${provider}/${model} is not on the owner-approved allowlist and is not eastern/open-weight; blocked for automatic use and allowed only as a named hard-task BYOK exception after Leader-only triple human approval`
      : `${provider}/${model} is not on the owner-approved allowlist; blocked by default and requires Leader-only triple human approval for a single-use expiring exception`,
    candidate: { ...baseCandidate, provider, model, billingClass: 'byok' },
    allowlistEntry: null,
    bannedVendor: null,
    easternVendor,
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
    return 'pricing is NOT verified in policy or request; unknown pricing is blocked by the hard model policy'
  }
  const sampleInputTokens = policy.priceCaps.sampleTokens.input
  const sampleOutputTokens = policy.priceCaps.sampleTokens.output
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
    easternVendors: normalized.easternVendors,
    excludedProviders: normalized.excludedProviders,
    allowlist: normalized.allowlist,
    approval: normalized.approval,
    budgetRules: normalized.budgetRules,
    priceCaps: normalized.priceCaps,
    taskTiers: normalized.taskTiers,
    discountRules: normalized.discountRules,
    discovery: normalized.discovery,
    ranking: {
      automaticOrder: ['free', 'low-cost'],
      freeFirst: true,
      normalMinRemainingUsd: normalized.budgetRules.normalMinRemainingUsd,
      hardMinRemainingUsd: normalized.budgetRules.hardMinRemainingUsd,
      discountPolicy: 'ranking-only; discounts never promote an ineligible model',
      nonAllowlisted: 'Leader-only triple human approval exception (western/non-eastern hard-task BYOK only; single-use, expiring, session+role+model+task bound)',
    },
    benchmarkSources: normalized.benchmarkSources,
    providerDocSources: normalized.providerDocSources,
    taskProfiles: normalized.taskProfiles,
  }
}

/**
 * Classify one candidate for automatic selection. Allowlisted models are ok;
 * excluded/invalid routes are refused; non-allowlisted and western routes are
 * refused for automatic use with `requiresApproval: true`.
 */
export function evaluateModelCandidate(input = {}, options = {}) {
  const policy = normalizeModelRoutingPolicy(options?.policy)
  const classification = classifyModelRoute(input, { policy })
  if (classification.ok) {
    return {
      ok: true,
      tier: classification.tier,
      billingClass: classification.billingClass,
      candidate: { ...classification.candidate, qualityScore: classification.candidate?.qualityScore ?? null },
      reason: classification.policyReason,
      policyStatus: classification.policyStatus,
      allowlistEntry: classification.allowlistEntry,
    }
  }
  return {
    ok: false,
    tier: classification.tier,
    billingClass: classification.billingClass,
    candidate: classification.candidate,
    reason: classification.policyReason,
    policyStatus: classification.policyStatus,
    classification: classification.status,
    requiresApproval: classification.requiresApproval === true,
    bannedVendor: classification.bannedVendor,
    easternVendor: classification.easternVendor,
    westernVendor: classification.westernVendor === true,
    hardOnly: classification.hardOnly === true,
  }
}

const TIER_RANK = Object.freeze({ free: 0, 'low-cost': 1 })

function discountFactor(candidate, policy) {
  const discount = Number(candidate?.discountPercent ?? 0)
  if (!Number.isFinite(discount) || discount <= 0) return 1
  const capped = Math.min(discount, policy.discountRules.maxRankingDiscountPercent)
  return 1 - capped / 100
}

function candidateCost(candidate, policy) {
  const input = Number(candidate?.inputPricePerMillion ?? 0)
  const output = Number(candidate?.outputPricePerMillion ?? 0)
  return ((Number.isFinite(input) ? input : 0) + (Number.isFinite(output) ? output : 0)) * discountFactor(candidate, policy)
}

function compareRanked(a, b, policy) {
  const tierDiff = (TIER_RANK[a.tier] ?? 9) - (TIER_RANK[b.tier] ?? 9)
  if (tierDiff !== 0) return tierDiff
  const costDiff = candidateCost(a.candidate, policy) - candidateCost(b.candidate, policy)
  if (costDiff !== 0) return costDiff
  const qDiff = (b.candidate.qualityScore ?? -Infinity) - (a.candidate.qualityScore ?? -Infinity)
  if (qDiff !== 0 && Number.isFinite(qDiff)) return qDiff
  return a.index - b.index
}

/** Evaluate/rank candidates; only allowlisted models can be allowed. */
export function evaluateModelCandidates(list = [], options = {}) {
  const policy = normalizeModelRoutingPolicy(options?.policy)
  const allowed = []
  const refused = []
  for (const [index, input] of (Array.isArray(list) ? list : []).entries()) {
    const result = evaluateModelCandidate(input, { policy })
    if (result.ok) allowed.push({ ...result, index })
    else refused.push({ ...result, index, input })
  }
  allowed.sort((a, b) => compareRanked(a, b, policy))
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
