/**
 * Automatic model-catalog, free-model and budget discovery evidence.
 *
 * Discovery NEVER mutates the policy allowlist automatically. It writes an
 * auditable snapshot and owner-approval proposals under `<DSH_HOME>/kflow-runs`:
 *   - model-discovery-snapshot.json
 *   - model-discovery-proposals.json
 *   - model-discovery-audit.jsonl
 *
 * External network fetches are only performed when explicitly requested
 * (`network: true` or scripts/model-discovery.mjs), after checking the pinned
 * public-apis catalog for the source (OpenRouter). Provider catalog inspection
 * alone is local and safe for the Host monitor.
 */

import fs from 'node:fs'
import path from 'node:path'

import { resolveKflowRunsRoot } from './role-audit.js'
import {
  classifyModelRoute,
  easternVendorFor,
  loadModelRoutingPolicy,
  normalizeModelRoutingPolicy,
} from './model-policy.js'
import { modelBudgetStatus } from './model-budget.js'

export const MODEL_DISCOVERY_SNAPSHOT_FILENAME = 'model-discovery-snapshot.json'
export const MODEL_DISCOVERY_PROPOSALS_FILENAME = 'model-discovery-proposals.json'
export const MODEL_DISCOVERY_AUDIT_FILENAME = 'model-discovery-audit.jsonl'

export function resolveModelDiscoverySnapshotPath(env = process.env) {
  return path.join(resolveKflowRunsRoot(env), MODEL_DISCOVERY_SNAPSHOT_FILENAME)
}

export function resolveModelDiscoveryProposalsPath(env = process.env) {
  return path.join(resolveKflowRunsRoot(env), MODEL_DISCOVERY_PROPOSALS_FILENAME)
}

export function resolveModelDiscoveryAuditPath(env = process.env) {
  return path.join(resolveKflowRunsRoot(env), MODEL_DISCOVERY_AUDIT_FILENAME)
}

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function isoNow(value = new Date()) {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value).toISOString()
  if (typeof value === 'string' && value !== '' && !Number.isNaN(Date.parse(value))) return new Date(Date.parse(value)).toISOString()
  return new Date().toISOString()
}

function writeJsonAtomic(file, value, fsImpl = fs) {
  const temp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`
  fsImpl.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  fsImpl.renameSync(temp, file)
}

function readJson(file, fallback = null, fsImpl = fs) {
  try {
    const raw = fsImpl.readFileSync(file, 'utf8')
    if (raw.length > 1024 * 1024) return fallback
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : fallback
  } catch {
    return fallback
  }
}

export function appendModelDiscoveryAudit(record, { env = process.env, fsImpl = fs } = {}) {
  fs.mkdirSync(resolveKflowRunsRoot(env), { recursive: true, mode: 0o700 })
  const file = resolveModelDiscoveryAuditPath(env)
  const line = `${JSON.stringify({ at: new Date().toISOString(), ...record })}\n`
  fsImpl.appendFileSync(file, line, { encoding: 'utf8', mode: 0o600 })
  return file
}

/** Read the latest discovery snapshot/proposals for the models tool and diagnostics. */
export function readModelDiscoveryState({ env = process.env, fsImpl = fs } = {}) {
  const snapshot = readJson(resolveModelDiscoverySnapshotPath(env), null, fsImpl)
  const proposals = readJson(resolveModelDiscoveryProposalsPath(env), null, fsImpl)
  return { snapshot, proposals }
}

/** Check the pinned public-apis catalog for OpenRouter before an external fetch. */
export function publicApiLookupForDiscovery(sourceUrl, { publicCatalogPath, fsImpl = fs } = {}) {
  const catalogPath = publicCatalogPath ?? new URL('../capabilities/public-apis-catalog.json', import.meta.url)
  const catalog = readJson(catalogPath, null, fsImpl)
  const host = (() => { try { return new URL(sourceUrl).hostname.toLowerCase() } catch { return '' } })()
  const entry = (catalog?.entries ?? []).find((item) => {
    const url = text(item?.url).toLowerCase()
    const name = text(item?.name).toLowerCase()
    return (host !== '' && (url.includes(`://${host}`) || url.includes(`.${host}`))) || name === 'openrouter'
  }) ?? null
  return {
    checked: true,
    catalogRepo: catalog?.source?.repo ?? null,
    catalogCommit: catalog?.source?.commit ?? null,
    sourceUrl,
    sourceHost: host || null,
    matchedApi: entry ? { name: entry.name, url: entry.url, auth: entry.auth, https: entry.https } : null,
    ok: entry !== null,
  }
}

/** Parse OpenRouter /models JSON into free eastern/open-weight candidates. */
export function parseOpenRouterModels(payload, {
  policy = loadModelRoutingPolicy(),
  checkedAt = new Date(),
  sourceUrl = 'https://openrouter.ai/api/v1/models',
} = {}) {
  const normalizedPolicy = normalizeModelRoutingPolicy(policy)
  const rows = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload) ? payload : []
  const candidates = []
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue
    const modelId = text(row.id)
    const name = text(row.name) || modelId
    if (modelId === '') continue
    const promptPrice = Number(row.pricing?.prompt ?? row.pricing?.input ?? NaN)
    const completionPrice = Number(row.pricing?.completion ?? row.pricing?.output ?? NaN)
    const isFree = (Number.isFinite(promptPrice) && promptPrice === 0 && Number.isFinite(completionPrice) && completionPrice === 0) || /:free$/i.test(modelId)
    if (!isFree) continue
    const classification = classifyModelRoute({ provider: 'openrouter', model: modelId }, { policy: normalizedPolicy })
    if (classification.westernVendor || classification.bannedVendor) continue
    const easternVendor = classification.easternVendor ?? easternVendorFor('openrouter', modelId, normalizedPolicy)
    if (!easternVendor) continue
    candidates.push({
      provider: 'openrouter',
      model: modelId,
      name,
      billingClass: 'free',
      tier: 'free',
      inputPricePerMillion: 0,
      outputPricePerMillion: 0,
      contextWindow: Number.isFinite(Number(row.context_length)) ? Number(row.context_length) : null,
      easternVendor: easternVendor.id,
      easternLabel: easternVendor.label,
      sourceUrl,
      checkedAt: isoNow(checkedAt),
      notes: `Free eastern/open-weight model discovered from OpenRouter (${easternVendor.label}); owner approval required before allowlist use.`,
    })
  }
  return candidates
}

/** Fetch latest free eastern/open-weight candidates from configured public source(s). */
export async function searchLatestFreeEasternModels({
  policy = loadModelRoutingPolicy(),
  fetchImpl = globalThis.fetch,
  timeoutMs = 15000,
  now = new Date(),
  publicCatalogPath,
} = {}) {
  const normalizedPolicy = normalizeModelRoutingPolicy(policy)
  const source = normalizedPolicy.discovery.sources.find((item) => item.kind === 'openrouter-models' && item.url)
  if (!source) return { ok: false, candidates: [], error: 'no OpenRouter-compatible discovery source configured', publicApiLookup: null }
  if (typeof fetchImpl !== 'function') return { ok: false, candidates: [], error: 'fetch implementation unavailable', publicApiLookup: null }
  const publicApiLookup = publicApiLookupForDiscovery(source.url, { publicCatalogPath })
  if (!publicApiLookup.ok) {
    return { ok: false, candidates: [], error: 'pinned public-apis catalog has no matching entry for discovery source; external fetch refused', publicApiLookup }
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(source.url, { signal: controller.signal, headers: { Accept: 'application/json', 'User-Agent': 'kentaur-flow-model-discovery/1.0' } })
    if (!response.ok) return { ok: false, candidates: [], error: `HTTP ${response.status} from ${source.url}`, publicApiLookup }
    const payload = await response.json()
    const candidates = parseOpenRouterModels(payload, { policy: normalizedPolicy, checkedAt: now, sourceUrl: source.url })
    return { ok: true, candidates, error: null, publicApiLookup, sourceUrl: source.url, checkedAt: isoNow(now) }
  } catch (error) {
    return { ok: false, candidates: [], error: error instanceof Error ? error.message : String(error), publicApiLookup }
  } finally {
    clearTimeout(timer)
  }
}

function observedModelsFromCatalog(catalog, policy, env, now, fsImpl) {
  const groups = Array.isArray(catalog?.groups) ? catalog.groups : []
  const observed = []
  for (const group of groups) {
    const provider = text(group?.id)
    if (provider === '') continue
    for (const model of Array.isArray(group?.models) ? group.models : []) {
      const modelId = text(model?.id)
      if (modelId === '') continue
      const classification = classifyModelRoute({ provider, model: modelId }, { policy })
      const budget = modelBudgetStatus(provider, modelId, { policy, env, fsImpl, now })
      observed.push({
        provider,
        model: modelId,
        name: text(model?.name) || modelId,
        classification: classification.status,
        billingClass: classification.billingClass,
        westernVendor: classification.westernVendor === true,
        easternVendor: classification.easternVendor?.id ?? null,
        budgetStatus: budget.status,
        remainingBudgetUsd: budget.remainingUsd,
        budgetSource: budget.source,
      })
    }
  }
  return observed
}

/**
 * Refresh and persist discovery evidence. Never auto-applies policy changes.
 * `network: true` fetches configured free-model source after public-apis check.
 */
export async function refreshModelDiscovery({
  catalog = null,
  catalogComplete = false,
  fetchImpl = globalThis.fetch,
  network = false,
  timeoutMs = 15000,
  env = process.env,
  policy = loadModelRoutingPolicy(),
  now = new Date(),
  fsImpl = fs,
} = {}) {
  const normalizedPolicy = normalizeModelRoutingPolicy(policy)
  const checkedAt = isoNow(now)
  const snapPath = resolveModelDiscoverySnapshotPath(env)
  const propPath = resolveModelDiscoveryProposalsPath(env)
  const previousSnapshot = readJson(snapPath, null, fsImpl)
  const previousKey = (item) => `${item.provider}/${item.model}`.toLowerCase()
  const previousObserved = new Set((previousSnapshot?.observedModels ?? []).map(previousKey))
  const observedModels = observedModelsFromCatalog(catalog, normalizedPolicy, env, now, fsImpl)
  const observedKeySet = new Set(observedModels.map(previousKey))
  const catalogChanges = {
    added: observedModels.filter((item) => previousSnapshot && !previousObserved.has(previousKey(item))).map((item) => `${item.provider}/${item.model}`),
    removed: [...previousObserved].filter((key) => !observedKeySet.has(key)),
  }

  let freeSearch = { ok: false, candidates: [], error: 'network discovery disabled', publicApiLookup: null }
  if (network && normalizedPolicy.discovery.enabled) {
    freeSearch = await searchLatestFreeEasternModels({ policy: normalizedPolicy, fetchImpl, timeoutMs, now })
  }

  const allowlistKeys = new Set(normalizedPolicy.allowlist.map((entry) => `${entry.provider}/${entry.model}`.toLowerCase()))
  const freeCandidates = []
  const seenCandidate = new Set()
  for (const candidate of Array.isArray(freeSearch.candidates) ? freeSearch.candidates : []) {
    const key = `${candidate.provider}/${candidate.model}`.toLowerCase()
    if (allowlistKeys.has(key) || seenCandidate.has(key)) continue
    seenCandidate.add(key)
    if (!normalizedPolicy.discovery.proposalsRequireOwnerApproval) continue
    freeCandidates.push({
      ...candidate,
      proposedAction: 'allowlist-add-candidate',
      requiresOwnerApproval: true,
      reason: 'New free eastern/open-weight model discovered; policy not auto-updated.',
    })
  }
  const budgetWarnings = []
  for (const entry of normalizedPolicy.allowlist) {
    if (entry.billingClass === 'free' || entry.tier === 'free') continue
    const status = modelBudgetStatus(entry.provider, entry.model, { policy: normalizedPolicy, env, fsImpl, now })
    if (status.status !== 'normal-eligible') {
      budgetWarnings.push({
        provider: entry.provider, model: entry.model, billingClass: entry.billingClass,
        status: status.status, remainingUsd: status.remainingUsd, source: status.source, reason: status.reason,
      })
    }
  }
  const missingAllowlist = catalogComplete
    ? normalizedPolicy.allowlist
      .filter((entry) => !observedKeySet.has(`${entry.provider}/${entry.model}`.toLowerCase()))
      .map((entry) => ({ provider: entry.provider, model: entry.model, reason: 'allowlisted model not observed in catalog snapshot' }))
    : []

  const snapshot = {
    version: 1,
    checkedAt,
    intervalMinutes: normalizedPolicy.discovery.intervalMinutes,
    catalogObserved: Boolean(catalog),
    catalogComplete,
    observedModels,
    freeSearch: {
      attempted: network && normalizedPolicy.discovery.enabled,
      ok: freeSearch.ok === true,
      error: freeSearch.error ?? null,
      sourceUrl: freeSearch.sourceUrl ?? null,
      publicApiLookup: freeSearch.publicApiLookup ?? null,
      candidateCount: Array.isArray(freeSearch.candidates) ? freeSearch.candidates.length : 0,
    },
  }
  const proposals = {
    version: 1,
    checkedAt,
    autoApplyPolicyChanges: false,
    proposalsRequireOwnerApproval: true,
    addFreeModels: freeCandidates,
    missingAllowlistModels: missingAllowlist,
    budgetWarnings,
    catalogChanges,
    note: 'Evidence refreshes automatically; allowlist/policy changes require owner/Leader approval and are never applied by discovery.',
  }
  fs.mkdirSync(resolveKflowRunsRoot(env), { recursive: true, mode: 0o700 })
  writeJsonAtomic(snapPath, snapshot, fsImpl)
  writeJsonAtomic(propPath, proposals, fsImpl)
  try {
    appendModelDiscoveryAudit({
      type: 'discovery-refresh',
      checkedAt,
      catalogObserved: snapshot.catalogObserved,
      observedCount: observedModels.length,
      freeSearchAttempted: snapshot.freeSearch.attempted,
      freeSearchOk: snapshot.freeSearch.ok,
      freeCandidateCount: freeCandidates.length,
      budgetWarningCount: budgetWarnings.length,
      catalogAdded: catalogChanges.added.length,
      catalogRemoved: catalogChanges.removed.length,
    }, { env, fsImpl })
  } catch {}
  return { snapshot, proposals, snapshotPath: snapPath, proposalsPath: propPath }
}
