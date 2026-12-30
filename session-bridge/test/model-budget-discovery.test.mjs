import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'

import { loadModelRoutingPolicy, evaluateModelCandidates } from '../model-policy.js'
import {
  MODEL_BUDGET_AUDIT_FILENAME,
  evaluateModelBudget,
  evaluateTaskModelPolicy,
  modelBudgetStatus,
  recordModelUsage,
  setModelBudgetEntry,
  writeModelBudgetLedger,
} from '../model-budget.js'
import {
  MODEL_DISCOVERY_AUDIT_FILENAME,
  MODEL_DISCOVERY_SNAPSHOT_FILENAME,
  parseOpenRouterModels,
  publicApiLookupForDiscovery,
  refreshModelDiscovery,
  searchLatestFreeEasternModels,
} from '../model-discovery.js'

let root
let previousRunsDir
beforeEach(async () => {
  previousRunsDir = process.env.DSH_KFLOW_RUNS_DIR
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-budget-discovery-'))
  process.env.DSH_KFLOW_RUNS_DIR = root
})
afterEach(async () => {
  if (previousRunsDir === undefined) delete process.env.DSH_KFLOW_RUNS_DIR
  else process.env.DSH_KFLOW_RUNS_DIR = previousRunsDir
  await fs.rm(root, { recursive: true, force: true })
})

const ENV = () => ({ ...process.env, DSH_KFLOW_RUNS_DIR: root })

describe('tiered model budget and price policy', () => {
  it('enforces free-first benchmark, $100 normal / $60 hard remaining thresholds and blocks below $60', () => {
    const env = ENV()
    const policy = loadModelRoutingPolicy()
    const front = evaluateTaskModelPolicy({ provider: 'opencode-go', model: 'beam-contributor', taskTier: 'easy' }, { policy, env })
    assert.equal(front.ok, true)
    assert.equal(front.budget.status, 'free')
    assert.equal(front.requiresApproval, false)

    const freeNoScore = evaluateTaskModelPolicy({ provider: 'opencode-go', model: 'beam-contributor', taskTier: 'normal' }, { policy, env })
    assert.equal(freeNoScore.ok, false)
    assert.equal(freeNoScore.status, 'benchmark-required')
    const freeNormal = evaluateTaskModelPolicy({ provider: 'opencode-go', model: 'beam-contributor', taskTier: 'normal', qualityScore: 80 }, { policy, env })
    assert.equal(freeNormal.ok, true)

    setModelBudgetEntry('opencode-go', 'deepseek-v4.1-flash', { remainingUsd: 100, totalUsd: 100, env })
    setModelBudgetEntry('opencode-go', 'hy4-flash', { remainingUsd: 75, totalUsd: 100, env })
    const normal = evaluateTaskModelPolicy({ provider: 'opencode-go', model: 'deepseek-v4.1-flash', taskTier: 'normal' }, { policy, env })
    assert.equal(normal.ok, true)
    assert.equal(normal.budget.status, 'normal-eligible')
    const hardOnlyNormal = evaluateTaskModelPolicy({ provider: 'opencode-go', model: 'hy4-flash', taskTier: 'normal' }, { policy, env })
    assert.equal(hardOnlyNormal.ok, false)
    assert.equal(hardOnlyNormal.status, 'hard-only-budget')
    const hardOnlyHard = evaluateTaskModelPolicy({ provider: 'opencode-go', model: 'hy4-flash', taskTier: 'hard' }, { policy, env })
    assert.equal(hardOnlyHard.ok, true)
    assert.equal(hardOnlyHard.budget.status, 'hard-eligible')

    setModelBudgetEntry('opencode-go', 'hy4-flash', { remainingUsd: 59.99, totalUsd: 100, env })
    const blocked = evaluateTaskModelPolicy({ provider: 'opencode-go', model: 'hy4-flash', taskTier: 'hard' }, { policy, env })
    assert.equal(blocked.ok, false)
    assert.equal(blocked.status, 'blocked-budget')
  })

  it('fails closed on unknown, stale, unknown-price and over-cap/over-task-cost routes', async () => {
    const env = ENV()
    const policy = loadModelRoutingPolicy()
    const unknownBudget = evaluateTaskModelPolicy({ provider: 'opencode-go', model: 'deepseek-v4.1-flash', taskTier: 'normal' }, { policy, env })
    assert.equal(unknownBudget.ok, false)
    assert.equal(unknownBudget.status, 'unknown-budget')

    setModelBudgetEntry('opencode-go', 'deepseek-v4.1-flash', {
      remainingUsd: 150, totalUsd: 150, updatedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000), env,
    })
    const stale = evaluateTaskModelPolicy({ provider: 'opencode-go', model: 'deepseek-v4.1-flash', taskTier: 'normal' }, { policy, env })
    // owner-configured is intentionally long-lived (30d); use provider-api for short stale threshold
    assert.equal(stale.ok, true)
    setModelBudgetEntry('opencode-go', 'deepseek-v4.1-flash', {
      remainingUsd: 150, totalUsd: 150, source: 'provider-api', updatedAt: new Date(Date.now() - 2 * 60 * 60 * 1000), env,
    })
    const staleProvider = evaluateTaskModelPolicy({ provider: 'opencode-go', model: 'deepseek-v4.1-flash', taskTier: 'normal' }, { policy, env })
    assert.equal(staleProvider.ok, false)
    assert.equal(staleProvider.status, 'stale-budget')

    const unknownPrice = evaluateTaskModelPolicy({
      provider: 'vendor-x', model: 'hard-model', taskTier: 'hard', qualityScore: 90,
    }, { policy, env })
    assert.equal(unknownPrice.ok, false)
    assert.equal(unknownPrice.status, 'unknown-pricing')

    const overPrice = evaluateTaskModelPolicy({
      provider: 'vendor-x', model: 'hard-model', taskTier: 'hard',
      inputPricePerMillion: 2.5, outputPricePerMillion: 1,
    }, { policy, env })
    assert.equal(overPrice.ok, false)
    assert.equal(overPrice.status, 'over-price-cap')

    setModelBudgetEntry('opencode-go', 'deepseek-v4.1-flash', { remainingUsd: 150, totalUsd: 150, env })
    const overTask = evaluateTaskModelPolicy({
      provider: 'opencode-go', model: 'deepseek-v4.1-flash', taskTier: 'normal', estimatedTaskCostUsd: 1.01,
    }, { policy, env })
    assert.equal(overTask.ok, false)
    assert.equal(overTask.status, 'over-task-cap')

    const corruptEnv = { ...env, DSH_KFLOW_RUNS_DIR: path.join(root, 'corrupt') }
    await fs.mkdir(corruptEnv.DSH_KFLOW_RUNS_DIR, { recursive: true })
    await fs.writeFile(path.join(corruptEnv.DSH_KFLOW_RUNS_DIR, 'model-budget-ledger.json'), '{broken', 'utf8')
    const corrupt = evaluateModelBudget({ provider: 'opencode-go', model: 'deepseek-v4.1-flash', taskTier: 'normal' }, { policy, env: corruptEnv })
    assert.equal(corrupt.ok, false)
    assert.equal(corrupt.status, 'unknown-budget')
    assert.match(corrupt.reason, /corrupt/)
  })

  it('permits western commercial routes only as hard-task BYOK exceptions and supports usage deduction', async () => {
    const env = ENV()
    const policy = loadModelRoutingPolicy()
    setModelBudgetEntry('anthropic', 'claude-test', { remainingUsd: 60, totalUsd: 60, env })
    const normal = evaluateTaskModelPolicy({
      provider: 'anthropic', model: 'claude-test', taskTier: 'normal',
      inputPricePerMillion: 1, outputPricePerMillion: 5,
    }, { policy, env })
    assert.equal(normal.ok, false)
    assert.equal(normal.status, 'hard-task-only-exception')
    const hard = evaluateTaskModelPolicy({
      provider: 'anthropic', model: 'claude-test', taskTier: 'hard',
      inputPricePerMillion: 1, outputPricePerMillion: 5,
    }, { policy, env })
    assert.equal(hard.ok, true)
    assert.equal(hard.status, 'approval-required')
    assert.equal(hard.requiresApproval, true)
    assert.equal(hard.budget.remainingUsd, 60)

    recordModelUsage('anthropic', 'claude-test', 0.25, { env })
    assert.equal(modelBudgetStatus('anthropic', 'claude-test', { policy, env }).remainingUsd, 59.75)
    assert.ok((await fs.readFile(path.join(root, MODEL_BUDGET_AUDIT_FILENAME), 'utf8')).includes('usage-recorded'))
  })

  it('uses discounts for ranking eligible models only and never promotes ineligible routes', () => {
    const policy = loadModelRoutingPolicy()
    const ranked = evaluateModelCandidates([
      { provider: 'opencode-go', model: 'deepseek-v4.1-flash', discountPercent: 0 },
      { provider: 'opencode-go', model: 'hy4-flash', discountPercent: 50 },
    ], { policy }).allowed
    assert.deepEqual(ranked.map((item) => item.candidate.model), ['hy4-flash', 'deepseek-v4.1-flash'])
    const refused = evaluateModelCandidates([
      { provider: 'vendor-x', model: 'western', discountPercent: 90 },
    ], { policy }).refused
    assert.equal(refused.length, 1)
    assert.equal(refused[0].requiresApproval, true)
  })
})

describe('automatic model discovery and budget evidence', () => {
  const openRouterPayload = {
    data: [
      { id: 'deepseek/deepseek-r1:free', name: 'DeepSeek R1 Free', pricing: { prompt: '0', completion: '0' }, context_length: 128000 },
      { id: 'qwen/qwen3-235b:free', name: 'Qwen3 235B Free', pricing: { prompt: '0', completion: '0' }, context_length: 131072 },
      { id: 'mistralai/mistral-small:free', name: 'Mistral Small Free', pricing: { prompt: '0', completion: '0' }, context_length: 32000 },
      { id: 'deepseek/deepseek-pro', name: 'DeepSeek Pro Paid', pricing: { prompt: '0.001', completion: '0.002' }, context_length: 128000 },
      { id: 'google/gemini-free:free', name: 'Gemini Free', pricing: { prompt: '0', completion: '0' }, context_length: 1000000 },
    ],
  }

  it('discovers only free eastern/open-weight models from OpenRouter and never proposes western/paid routes', () => {
    const policy = loadModelRoutingPolicy()
    const candidates = parseOpenRouterModels(openRouterPayload, { policy, checkedAt: '2026-12-30T00:00:00Z' })
    assert.deepEqual(candidates.map((item) => item.model).sort(), ['deepseek/deepseek-r1:free', 'qwen/qwen3-235b:free'])
    assert.ok(candidates.every((item) => item.billingClass === 'free' && item.inputPricePerMillion === 0))
  })

  it('checks pinned public-apis before fetch and writes owner-approval proposals without auto-changing policy', async () => {
    const policy = loadModelRoutingPolicy()
    const lookup = publicApiLookupForDiscovery('https://openrouter.ai/api/v1/models')
    assert.equal(lookup.ok, true)
    assert.equal(lookup.matchedApi?.name, 'OpenRouter')
    const fakeFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => openRouterPayload,
    })
    const search = await searchLatestFreeEasternModels({ policy, fetchImpl: fakeFetch, now: new Date('2026-12-30T00:00:00Z') })
    assert.equal(search.ok, true)
    assert.equal(search.candidates.length, 2)

    const result = await refreshModelDiscovery({
      network: true,
      fetchImpl: fakeFetch,
      env: ENV(),
      policy,
      now: new Date('2026-12-30T00:00:00Z'),
      catalog: { groups: [{ id: 'opencode-go', name: 'OpenCode Go', models: [{ id: 'deepseek-v4.1-flash' }, { id: 'hy4-flash' }, { id: 'beam-contributor' }, { id: 'iceman-contributor-free' }] }] },
    })
    assert.equal(result.proposals.addFreeModels.length, 2)
    assert.ok(result.proposals.addFreeModels.every((item) => item.requiresOwnerApproval && item.proposedAction === 'allowlist-add-candidate'))
    assert.equal(result.proposals.autoApplyPolicyChanges, false)
    assert.ok(result.proposals.budgetWarnings.some((item) => item.provider === 'opencode-go' && item.model === 'deepseek-v4.1-flash' && item.status === 'unknown-budget'))
    const snapshot = JSON.parse(await fs.readFile(path.join(root, MODEL_DISCOVERY_SNAPSHOT_FILENAME), 'utf8'))
    assert.equal(snapshot.freeSearch.ok, true)
    assert.equal(snapshot.freeSearch.publicApiLookup.matchedApi.name, 'OpenRouter')
    assert.equal(snapshot.catalogObserved, true)
    const audit = (await fs.readFile(path.join(root, MODEL_DISCOVERY_AUDIT_FILENAME), 'utf8')).trim().split('\n').map((line) => JSON.parse(line))
    assert.equal(audit.at(-1).type, 'discovery-refresh')

    // No policy allowlist entries changed.
    assert.equal(loadModelRoutingPolicy().allowlist.length, 4)
  })

  it('refuses network discovery if the public-apis catalog has no matching source and still records local catalog', async () => {
    const policy = loadModelRoutingPolicy()
    const missingCatalog = path.join(root, 'empty-public-apis.json')
    await fs.writeFile(missingCatalog, JSON.stringify({ entries: [], source: {} }), 'utf8')
    let called = 0
    const search = await searchLatestFreeEasternModels({
      policy,
      publicCatalogPath: missingCatalog,
      fetchImpl: async () => { called += 1; return { ok: true, json: async () => openRouterPayload } },
    })
    assert.equal(search.ok, false)
    assert.match(search.error, /public-apis catalog has no matching entry/)
    assert.equal(called, 0)
    const result = await refreshModelDiscovery({ network: false, env: ENV(), policy })
    assert.equal(result.snapshot.catalogObserved, false)
    assert.equal(result.proposals.autoApplyPolicyChanges, false)
  })
})
