/**
 * Shared, fail-closed model budget and price-cap policy enforcement.
 *
 * Budget ledger: `<DSH_HOME>/kflow-runs/model-budget-ledger.json`
 * Audit log:     `<DSH_HOME>/kflow-runs/model-budget-audit.jsonl`
 *
 * Rules (all owner-editable in capabilities/model-routing.json):
 *   - free allowlisted routes need no budget but still obey benchmark rules
 *   - normal/easy tasks require >= $100 remaining per-model budget
 *   - hard tasks require >= $60 remaining budget; $60-$99 is hard-only
 *   - below $60, unknown/stale balance, unknown price or over-cap price is blocked
 *   - normal price caps: $0.50 input / $1.00 output per 1M; hard: $2 / $5; per-task <= $1
 *   - discounts affect ranking only and never promote an ineligible model
 */

import fs from 'node:fs'
import path from 'node:path'

import { resolveKflowRunsRoot } from './role-audit.js'
import {
  classifyModelRoute,
  loadModelRoutingPolicy,
  normalizeModelRoutingPolicy,
  providerPolicyFor,
} from './model-policy.js'
import { redactSecrets } from '../opencode-kentaur-flow/src/secret-patterns.js'

export const MODEL_BUDGET_LEDGER_FILENAME = 'model-budget-ledger.json'
export const MODEL_BUDGET_AUDIT_FILENAME = 'model-budget-audit.jsonl'

export function resolveModelBudgetLedgerPath(env = process.env) {
  return path.join(resolveKflowRunsRoot(env), MODEL_BUDGET_LEDGER_FILENAME)
}

export function resolveModelBudgetAuditPath(env = process.env) {
  return path.join(resolveKflowRunsRoot(env), MODEL_BUDGET_AUDIT_FILENAME)
}

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function numberOrNull(value) {
  if (value === undefined || value === null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : null
}

function isoNow(value = new Date()) {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value).toISOString()
  if (typeof value === 'string' && value !== '' && !Number.isNaN(Date.parse(value))) return new Date(Date.parse(value)).toISOString()
  return new Date().toISOString()
}

function clean(value, depth = 0) {
  if (value === null || value === undefined) return value
  if (typeof value === 'string') return redactSecrets(value).slice(0, 2000)
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (depth > 5) return '[depth-limit]'
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => clean(item, depth + 1))
  if (typeof value === 'object') {
    const out = {}
    for (const [key, item] of Object.entries(value)) out[String(key).slice(0, 100)] = clean(item, depth + 1)
    return out
  }
  return String(value)
}

function ensureDir(env) {
  fs.mkdirSync(resolveKflowRunsRoot(env), { recursive: true, mode: 0o700 })
}

export function appendModelBudgetAudit(record, { env = process.env, fsImpl = fs } = {}) {
  ensureDir(env)
  const file = resolveModelBudgetAuditPath(env)
  const line = `${JSON.stringify(clean({ at: new Date().toISOString(), ...record }))}\n`
  fsImpl.appendFileSync(file, line, { encoding: 'utf8', mode: 0o600 })
  return file
}

function emptyLedger() {
  return { version: 1, updatedAt: null, currency: 'USD', billingCycle: 'monthly', models: {}, providerProbes: [] }
}

/** Read the budget ledger. Missing file returns an empty ledger; corrupt file throws. */
export function readModelBudgetLedger({ env = process.env, fsImpl = fs } = {}) {
  const file = resolveModelBudgetLedgerPath(env)
  let raw
  try {
    raw = fsImpl.readFileSync(file, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return emptyLedger()
    throw error
  }
  const parsed = JSON.parse(raw)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('model budget ledger is malformed')
  return {
    version: 1,
    updatedAt: parsed.updatedAt ?? null,
    currency: text(parsed.currency) || 'USD',
    billingCycle: text(parsed.billingCycle) || 'monthly',
    models: parsed.models && typeof parsed.models === 'object' && !Array.isArray(parsed.models) ? { ...parsed.models } : {},
    providerProbes: Array.isArray(parsed.providerProbes) ? parsed.providerProbes : [],
  }
}

/** Atomically write the budget ledger. */
export function writeModelBudgetLedger(ledger, { env = process.env, fsImpl = fs } = {}) {
  ensureDir(env)
  const file = resolveModelBudgetLedgerPath(env)
  const normalized = {
    version: 1,
    updatedAt: isoNow(),
    currency: text(ledger?.currency) || 'USD',
    billingCycle: text(ledger?.billingCycle) || 'monthly',
    models: ledger?.models && typeof ledger.models === 'object' && !Array.isArray(ledger.models) ? ledger.models : {},
    providerProbes: Array.isArray(ledger?.providerProbes) ? ledger.providerProbes : [],
  }
  const temp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`
  fsImpl.writeFileSync(temp, `${JSON.stringify(normalized, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  fsImpl.renameSync(temp, file)
  return normalized
}

function modelKey(provider, model) {
  return `${text(provider).toLowerCase()}/${text(model).toLowerCase()}`
}

function findBudgetEntry(ledger, provider, model) {
  const models = ledger?.models && typeof ledger.models === 'object' ? ledger.models : {}
  const wanted = modelKey(provider, model)
  for (const [key, entry] of Object.entries(models)) {
    if (key.toLowerCase() === wanted || (entry && modelKey(entry.provider, entry.model) === wanted)) return entry
  }
  return null
}

/** Insert/update one model's remaining per-model token budget. */
export function setModelBudgetEntry(provider, model, {
  remainingUsd,
  totalUsd = null,
  source = 'owner-configured',
  updatedAt = new Date(),
  resetAt = null,
  staleAfterMinutes = null,
  note = '',
  env = process.env,
  fsImpl = fs,
} = {}) {
  const p = text(provider)
  const m = text(model)
  const remaining = numberOrNull(remainingUsd)
  if (p === '' || m === '') throw new Error('budget entry requires provider and model')
  if (remaining === null) throw new Error('budget remainingUsd must be a non-negative number')
  const ledger = readModelBudgetLedger({ env, fsImpl })
  const entry = {
    provider: p,
    model: m,
    remainingUsd: remaining,
    totalUsd: numberOrNull(totalUsd),
    source: text(source) || 'owner-configured',
    updatedAt: isoNow(updatedAt),
    resetAt: resetAt ? isoNow(resetAt) : null,
    staleAfterMinutes: staleAfterMinutes === null ? null : numberOrNull(staleAfterMinutes),
    note: text(note).slice(0, 500),
  }
  ledger.models[modelKey(p, m)] = entry
  writeModelBudgetLedger(ledger, { env, fsImpl })
  try {
    appendModelBudgetAudit({ type: 'budget-set', provider: p, model: m, remainingUsd: remaining, totalUsd: entry.totalUsd, source: entry.source, resetAt: entry.resetAt }, { env, fsImpl })
  } catch {}
  return entry
}

/** Subtract estimated/actual model usage from a known per-model remaining budget. */
export function recordModelUsage(provider, model, costUsd, {
  env = process.env,
  fsImpl = fs,
  now = new Date(),
  taskId = null,
  source = 'usage-estimate',
} = {}) {
  const cost = numberOrNull(costUsd)
  if (cost === null) throw new Error('usage costUsd must be a non-negative number')
  const ledger = readModelBudgetLedger({ env, fsImpl })
  const entry = findBudgetEntry(ledger, provider, model)
  if (!entry) throw new Error(`no budget entry for ${provider}/${model}`)
  const prior = numberOrNull(entry.remainingUsd)
  if (prior === null) throw new Error(`budget entry for ${provider}/${model} has no numeric remainingUsd`)
  const next = Math.max(0, Number((prior - cost).toFixed(6)))
  entry.remainingUsd = next
  entry.updatedAt = isoNow(now)
  entry.lastUsageCostUsd = cost
  if (taskId) entry.lastTaskId = text(taskId).slice(0, 200)
  ledger.models[modelKey(entry.provider, entry.model)] = entry
  writeModelBudgetLedger(ledger, { env, fsImpl })
  try {
    appendModelBudgetAudit({ type: 'usage-recorded', provider: entry.provider, model: entry.model, costUsd: cost, remainingUsd: next, taskId: taskId || null, source }, { env, fsImpl })
  } catch {}
  return entry
}

/** Read-only snapshot of budget state/freshness for a model. */
export function modelBudgetSnapshot(provider, model, {
  policy = loadModelRoutingPolicy(),
  env = process.env,
  fsImpl = fs,
  now = new Date(),
} = {}) {
  const normalizedPolicy = normalizeModelRoutingPolicy(policy)
  let ledger
  try {
    ledger = readModelBudgetLedger({ env, fsImpl })
  } catch (error) {
    return {
      known: false, fresh: false, remainingUsd: null, totalUsd: null, source: null,
      updatedAt: null, ageMinutes: null, staleAfterMinutes: null,
      reason: `model budget ledger unavailable or corrupt: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
  const entry = findBudgetEntry(ledger, provider, model)
  if (!entry) {
    return {
      known: false, fresh: false, remainingUsd: null, totalUsd: null, source: null,
      updatedAt: null, ageMinutes: null, staleAfterMinutes: null,
      reason: `no remaining budget recorded for ${provider}/${model}`,
    }
  }
  const remainingUsd = numberOrNull(entry.remainingUsd)
  const totalUsd = numberOrNull(entry.totalUsd)
  const source = text(entry.source) || null
  const updatedMs = Date.parse(entry.updatedAt ?? '')
  const nowMs = Date.parse(isoNow(now))
  const staleMinutesConfig = normalizedPolicy.budgetRules.balanceSources.staleAfterMinutes
  const staleAfterMinutes = numberOrNull(entry.staleAfterMinutes) ?? staleMinutesConfig[source] ?? staleMinutesConfig.manual
  const ageMinutes = Number.isFinite(updatedMs) && Number.isFinite(nowMs) ? Math.max(0, (nowMs - updatedMs) / 60000) : null
  const fresh = remainingUsd !== null && ageMinutes !== null && ageMinutes <= staleAfterMinutes
  let reason = 'budget recorded and fresh'
  if (remainingUsd === null) reason = `remaining budget for ${provider}/${model} is unknown`
  else if (ageMinutes === null) reason = `budget timestamp for ${provider}/${model} is missing or invalid`
  else if (!fresh) reason = `budget snapshot for ${provider}/${model} is stale (${Math.round(ageMinutes)}m > ${staleAfterMinutes}m)`
  return {
    known: remainingUsd !== null,
    fresh,
    remainingUsd,
    totalUsd,
    source,
    updatedAt: entry.updatedAt ?? null,
    ageMinutes,
    staleAfterMinutes,
    resetAt: entry.resetAt ?? null,
    note: text(entry.note) || null,
    reason,
  }
}

export function resolveTaskTier(value, policy = loadModelRoutingPolicy()) {
  const normalized = normalizeModelRoutingPolicy(policy)
  if (value === undefined || value === null || String(value).trim() === '') return normalized.budgetRules.defaultTaskTier
  const tier = String(value).trim().toLowerCase()
  return ['easy', 'normal', 'hard'].includes(tier) ? tier : null
}

function unknownPricingResult(provider, model, taskTier, reason = 'pricing is unknown or not verified; unknown pricing is blocked by the hard model policy') {
  return {
    ok: false, status: 'unknown-pricing', taskTier, budgetRequired: true, billingClass: 'plan',
    pricing: { inputPerMillionUsd: null, outputPerMillionUsd: null }, caps: null,
    estimatedTaskCostUsd: null, remainingUsd: null, requiredMinUsd: null,
    budgetSource: null, budgetFresh: false, reason: `${provider}/${model}: ${reason}`,
  }
}

/**
 * Evaluate pricing, task-tier budget threshold, freshness and per-task ceiling.
 * Does not decide route allowlisting; use evaluateTaskModelPolicy for that.
 */
export function evaluateModelBudget(input = {}, options = {}) {
  const policy = normalizeModelRoutingPolicy(options.policy ?? loadModelRoutingPolicy())
  const provider = text(input.provider)
  const model = text(input.model)
  const taskTier = resolveTaskTier(input.taskTier, policy)
  if (taskTier === null) {
    return {
      ok: false, status: 'invalid-task-tier', taskTier: null, budgetRequired: true, billingClass: null,
      pricing: null, caps: null, estimatedTaskCostUsd: null, remainingUsd: null, requiredMinUsd: null,
      budgetSource: null, budgetFresh: false, reason: `unknown taskTier ${JSON.stringify(input.taskTier)}; use easy, normal or hard`,
    }
  }
  const tierPolicy = policy.taskTiers[taskTier]
  const classification = classifyModelRoute({
    provider, model,
    inputPricePerMillion: input.inputPricePerMillion,
    outputPricePerMillion: input.outputPricePerMillion,
    reasoningEffort: input.reasoningEffort,
    sourceUrl: input.sourceUrl,
    qualityScore: input.qualityScore,
  }, { policy })
  const entry = classification.allowlistEntry ?? null
  const billingClass = classification.billingClass ?? (entry ? (entry.billingClass === 'free' ? 'free' : 'plan') : 'byok')
  const isFree = billingClass === 'free' || classification.tier === 'free'
  const caps = tierPolicy.priceCapTier === 'hard' ? policy.priceCaps.hard : policy.priceCaps.normal
  const inputPrice = entry ? entry.inputPricePerMillion : numberOrNull(input.inputPricePerMillion)
  const outputPrice = entry ? entry.outputPricePerMillion : numberOrNull(input.outputPricePerMillion)
  const pricing = { inputPerMillionUsd: inputPrice, outputPerMillionUsd: outputPrice }
  if (isFree && inputPrice === null && outputPrice === null) {
    return {
      ok: true, status: 'free', taskTier, budgetRequired: false, billingClass: 'free',
      pricing: { inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
      caps: { inputPerMillionUsd: caps.inputPerMillionUsd, outputPerMillionUsd: caps.outputPerMillionUsd, perTaskUsd: policy.priceCaps.perTaskUsd },
      estimatedTaskCostUsd: 0, remainingUsd: null, requiredMinUsd: 0,
      budgetSource: 'free', budgetFresh: true, reason: 'free model; no budget threshold required',
    }
  }
  if (inputPrice === null || outputPrice === null) return unknownPricingResult(provider, model, taskTier)

  const estimatedGiven = numberOrNull(input.estimatedTaskCostUsd)
  const estimated = estimatedGiven !== null
    ? estimatedGiven
    : (policy.priceCaps.sampleTokens.input / 1_000_000) * inputPrice + (policy.priceCaps.sampleTokens.output / 1_000_000) * outputPrice
  const priceResultBase = {
    taskTier, budgetRequired: !isFree, billingClass,
    pricing,
    caps: { inputPerMillionUsd: caps.inputPerMillionUsd, outputPerMillionUsd: caps.outputPerMillionUsd, perTaskUsd: policy.priceCaps.perTaskUsd },
    estimatedTaskCostUsd: Number(estimated.toFixed(6)),
  }
  if (inputPrice > caps.inputPerMillionUsd || outputPrice > caps.outputPerMillionUsd) {
    return {
      ...priceResultBase, ok: false, status: 'over-price-cap', remainingUsd: null, requiredMinUsd: null,
      budgetSource: null, budgetFresh: false,
      reason: `${provider}/${model} pricing $${inputPrice}/$${outputPrice} per 1M exceeds ${taskTier} cap $${caps.inputPerMillionUsd}/$${caps.outputPerMillionUsd} per 1M`,
    }
  }
  if (estimated > policy.priceCaps.perTaskUsd) {
    return {
      ...priceResultBase, ok: false, status: 'over-task-cap', remainingUsd: null, requiredMinUsd: null,
      budgetSource: null, budgetFresh: false,
      reason: `${provider}/${model} estimated task cost $${Number(estimated.toFixed(6))} exceeds per-task cap $${policy.priceCaps.perTaskUsd}`,
    }
  }
  if (isFree) {
    return {
      ...priceResultBase, ok: true, status: 'free', remainingUsd: null, requiredMinUsd: 0,
      budgetSource: 'free', budgetFresh: true, reason: 'free model; no budget threshold required',
    }
  }

  const snapshot = modelBudgetSnapshot(provider, model, { policy, env: options.env ?? process.env, fsImpl: options.fsImpl ?? fs, now: options.now ?? new Date() })
  const hardMin = policy.budgetRules.hardMinRemainingUsd
  const normalMin = policy.budgetRules.normalMinRemainingUsd
  const requiredMin = taskTier === 'hard' ? hardMin : normalMin
  const base = {
    ...priceResultBase,
    remainingUsd: snapshot.remainingUsd,
    requiredMinUsd: requiredMin,
    budgetSource: snapshot.source,
    budgetFresh: snapshot.fresh,
    budgetAgeMinutes: snapshot.ageMinutes,
    budgetStaleAfterMinutes: snapshot.staleAfterMinutes,
  }
  if (!snapshot.known) {
    return { ...base, ok: false, status: 'unknown-budget', reason: `${provider}/${model}: ${snapshot.reason}` }
  }
  if (!snapshot.fresh) {
    return { ...base, ok: false, status: 'stale-budget', reason: `${provider}/${model}: ${snapshot.reason}` }
  }
  if (snapshot.remainingUsd < hardMin) {
    return { ...base, ok: false, status: 'blocked-budget', reason: `${provider}/${model} remaining budget $${snapshot.remainingUsd} is below hard minimum $${hardMin}; blocked` }
  }
  if (taskTier !== 'hard' && snapshot.remainingUsd < normalMin) {
    return { ...base, ok: false, status: 'hard-only-budget', reason: `${provider}/${model} remaining budget $${snapshot.remainingUsd} is below normal minimum $${normalMin}; hard tasks only (hard minimum $${hardMin})` }
  }
  return {
    ...base,
    ok: true,
    status: taskTier !== 'hard' && snapshot.remainingUsd >= normalMin ? 'normal-eligible' : 'hard-eligible',
    reason: `${provider}/${model} remaining budget $${snapshot.remainingUsd} (${snapshot.source}, fresh) meets ${taskTier} minimum $${requiredMin}; pricing $${inputPrice}/$${outputPrice} per 1M, estimated task cost $${Number(estimated.toFixed(6))} <= $${policy.priceCaps.perTaskUsd}`,
  }
}

/**
 * Evaluate route + tier + benchmark + budget/price rules.
 * For approval-required routes this returns ok:true with requiresApproval:true
 * only when the route is eligible for the named exception path.
 */
export function evaluateTaskModelPolicy(input = {}, options = {}) {
  const policy = normalizeModelRoutingPolicy(options.policy ?? loadModelRoutingPolicy())
  const provider = text(input.provider)
  const model = text(input.model)
  const taskTier = resolveTaskTier(input.taskTier, policy)
  if (taskTier === null) {
    return {
      ok: false, status: 'invalid-task-tier', requiresApproval: false, taskTier: null,
      classification: null, budget: null, qualityScore: null,
      reason: `unknown taskTier ${JSON.stringify(input.taskTier)}; use easy, normal or hard`,
    }
  }
  const tierPolicy = policy.taskTiers[taskTier]
  const qualityScore = input.qualityScore === undefined || input.qualityScore === null || input.qualityScore === ''
    ? null
    : Number(input.qualityScore)
  const classification = classifyModelRoute({
    provider,
    model,
    reasoningEffort: input.reasoningEffort,
    inputPricePerMillion: input.inputPricePerMillion,
    outputPricePerMillion: input.outputPricePerMillion,
    sourceUrl: input.sourceUrl,
    qualityScore: Number.isFinite(qualityScore) ? qualityScore : null,
    notes: input.notes,
  }, { policy })
  if (classification.status === 'excluded' || classification.status === 'invalid') {
    return {
      ok: false, status: classification.status, requiresApproval: false, taskTier,
      classification, budget: null, qualityScore: Number.isFinite(qualityScore) ? qualityScore : null,
      reason: classification.policyReason,
    }
  }
  const isFree = classification.status === 'allowed' && (classification.billingClass === 'free' || classification.tier === 'free')
  if (classification.status === 'allowed') {
    if (isFree) {
      if (!tierPolicy.allowFree) {
        return { ok: false, status: 'tier-disallows-free', requiresApproval: false, taskTier, classification, budget: null, qualityScore: Number.isFinite(qualityScore) ? qualityScore : null, reason: `taskTier ${taskTier} does not allow free models` }
      }
      if (taskTier !== 'easy' && tierPolicy.freeBenchmarkMinScore > 0) {
        if (!Number.isFinite(qualityScore) || qualityScore < tierPolicy.freeBenchmarkMinScore) {
          return {
            ok: false, status: 'benchmark-required', requiresApproval: false, taskTier, classification, budget: null,
            qualityScore: Number.isFinite(qualityScore) ? qualityScore : null,
            reason: `${provider}/${model} is free; ${taskTier} tasks require benchmark score >= ${tierPolicy.freeBenchmarkMinScore} (got ${Number.isFinite(qualityScore) ? qualityScore : 'unknown'})`,
          }
        }
      }
    } else if (!tierPolicy.allowPlan) {
      return { ok: false, status: 'tier-disallows-plan', requiresApproval: false, taskTier, classification, budget: null, qualityScore: Number.isFinite(qualityScore) ? qualityScore : null, reason: `taskTier ${taskTier} does not allow plan/subscription models` }
    }
  } else if (classification.status === 'approval-required') {
    if (classification.hardOnly && taskTier !== 'hard') {
      return {
        ok: false, status: 'hard-task-only-exception', requiresApproval: true, taskTier, classification, budget: null,
        qualityScore: Number.isFinite(qualityScore) ? qualityScore : null,
        reason: `${provider}/${model} is western/non-eastern and requires a hard-task BYOK exception; taskTier must be hard (got ${taskTier})`,
      }
    }
    if (!tierPolicy.allowByokException) {
      return {
        ok: false, status: 'exception-not-allowed-for-tier', requiresApproval: true, taskTier, classification, budget: null,
        qualityScore: Number.isFinite(qualityScore) ? qualityScore : null,
        reason: `${provider}/${model} is not allowlisted; taskTier ${taskTier} does not allow non-allowlisted exceptions`,
      }
    }
  }
  const budget = evaluateModelBudget({
    provider, model, taskTier,
    inputPricePerMillion: input.inputPricePerMillion,
    outputPricePerMillion: input.outputPricePerMillion,
    estimatedTaskCostUsd: input.estimatedTaskCostUsd,
    reasoningEffort: input.reasoningEffort,
    sourceUrl: input.sourceUrl,
    qualityScore: Number.isFinite(qualityScore) ? qualityScore : null,
  }, { policy, env: options.env, fsImpl: options.fsImpl, now: options.now })
  if (!budget.ok) {
    return {
      ok: false, status: budget.status, requiresApproval: classification.requiresApproval === true,
      taskTier, classification, budget, qualityScore: Number.isFinite(qualityScore) ? qualityScore : null,
      reason: budget.reason,
    }
  }
  if (classification.status === 'approval-required') {
    return {
      ok: true, status: 'approval-required', requiresApproval: true, taskTier,
      classification, budget, qualityScore: Number.isFinite(qualityScore) ? qualityScore : null,
      reason: `${classification.policyReason}; budget/pricing check passed (${budget.reason})`,
    }
  }
  return {
    ok: true, status: 'allowed', requiresApproval: false, taskTier,
    classification, budget, qualityScore: Number.isFinite(qualityScore) ? qualityScore : null,
    reason: `${classification.policyReason}; ${budget.reason}`,
  }
}

/** Read-only budget status for a model catalog entry. */
export function modelBudgetStatus(provider, model, options = {}) {
  const policy = normalizeModelRoutingPolicy(options.policy ?? loadModelRoutingPolicy())
  const classification = classifyModelRoute({ provider, model }, { policy })
  if (classification.status === 'excluded' || classification.status === 'invalid') {
    return { status: classification.status, remainingUsd: null, source: null, fresh: false, reason: classification.policyReason }
  }
  if (classification.status === 'allowed' && (classification.billingClass === 'free' || classification.tier === 'free')) {
    return { status: 'free', remainingUsd: null, source: 'free', fresh: true, reason: 'free model; no budget required' }
  }
  if (classification.status === 'approval-required' && classification.hardOnly) {
    // Still show any recorded budget if present.
  }
  const snap = modelBudgetSnapshot(provider, model, { policy, env: options.env ?? process.env, fsImpl: options.fsImpl ?? fs, now: options.now ?? new Date() })
  if (!snap.known) return { status: 'unknown-budget', remainingUsd: null, source: snap.source, fresh: false, reason: snap.reason }
  if (!snap.fresh) return { status: 'stale-budget', remainingUsd: snap.remainingUsd, source: snap.source, fresh: false, reason: snap.reason }
  if (snap.remainingUsd < policy.budgetRules.hardMinRemainingUsd) return { status: 'blocked-budget', remainingUsd: snap.remainingUsd, source: snap.source, fresh: true, reason: `remaining $${snap.remainingUsd} < $${policy.budgetRules.hardMinRemainingUsd}` }
  if (snap.remainingUsd < policy.budgetRules.normalMinRemainingUsd) return { status: 'hard-only-budget', remainingUsd: snap.remainingUsd, source: snap.source, fresh: true, reason: `remaining $${snap.remainingUsd}: hard-only range $${policy.budgetRules.hardMinRemainingUsd}-$${policy.budgetRules.normalMinRemainingUsd}` }
  return { status: 'normal-eligible', remainingUsd: snap.remainingUsd, source: snap.source, fresh: true, reason: `remaining $${snap.remainingUsd} >= $${policy.budgetRules.normalMinRemainingUsd}` }
}
