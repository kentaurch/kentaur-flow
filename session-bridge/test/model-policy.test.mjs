import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  MODEL_COST_CAP_USD_PER_MILLION,
  chooseModelCandidate,
  evaluateModelCandidate,
  evaluateModelCandidates,
  loadModelRoutingPolicy,
  modelFreeHint,
  providerPolicyFor,
  taskProfileForPreset,
} from '../model-policy.js'
import { normalizeBenchmarkEvidence as normalizeEvidenceFromAudit, resolveModelRoutingAuditPath, resolveModelRoutingEvidencePath } from '../model-routing-audit.js'

describe('Leader model policy', () => {
  it('allows free models and ranks them ahead of paid models after quality review', () => {
    const freeLow = evaluateModelCandidate({ provider: 'free', model: 'small-free', isFree: true, qualityScore: 60 })
    const freeHigh = evaluateModelCandidate({ provider: 'free', model: 'big-free', inputPricePerMillion: 0, outputPricePerMillion: 0, qualityScore: 90 })
    const paid = evaluateModelCandidate({ provider: 'cheap', model: 'paid', inputPricePerMillion: 0.2, outputPricePerMillion: 0.5, qualityScore: 99 })
    assert.equal(freeLow.ok, true)
    assert.equal(freeLow.tier, 'free')
    assert.equal(freeHigh.ok, true)
    assert.equal(paid.ok, true)
    assert.equal(paid.tier, 'paid')
    const ranked = evaluateModelCandidates([freeLow.candidate, paid.candidate, freeHigh.candidate]).allowed
    assert.deepEqual(ranked.map((item) => item.candidate.model), ['big-free', 'small-free', 'paid'])
  })

  it('ranks paid-plan free endpoints above other free, subscription-covered and paid models', () => {
    const paidPlanFree = evaluateModelCandidate({ provider: 'opencode-go', model: 'beam-contributor', isFree: true, qualityScore: 50 })
    const otherFree = evaluateModelCandidate({ provider: 'other', model: 'community-free', isFree: true, qualityScore: 99 })
    const subscribed = evaluateModelCandidate({
      provider: 'other', model: 'sub', inputPricePerMillion: 5, outputPricePerMillion: 10,
      subscriptionCovered: true, subscriptionPlan: 'Owner annual plan', qualityScore: 100,
    })
    const paid = evaluateModelCandidate({ provider: 'cheap', model: 'paid', inputPricePerMillion: 0.2, outputPricePerMillion: 0.2, qualityScore: 100 })
    assert.equal(paidPlanFree.ok, true)
    assert.equal(paidPlanFree.tier, 'subscription-free')
    assert.equal(otherFree.tier, 'free')
    assert.equal(subscribed.tier, 'subscription')
    assert.equal(paid.tier, 'paid')
    const ranked = evaluateModelCandidates([paid.candidate, subscribed.candidate, otherFree.candidate, paidPlanFree.candidate]).allowed
    assert.deepEqual(ranked.map((item) => item.tier), ['subscription-free', 'free', 'subscription', 'paid'])
    assert.equal(modelFreeHint('opencode-go', 'beam-contributor'), true)
    assert.equal(modelFreeHint('opencode-go', 'deepseek-v4.1-flash'), false)
    assert.equal(modelFreeHint('other', 'something-free'), true)
  })

  it('refuses excluded free-router providers even when marked free or subscription-covered', () => {
    const excludedFree = evaluateModelCandidate({ provider: 'opencode-zen-free', model: 'free-router-model', isFree: true })
    assert.equal(excludedFree.ok, false)
    assert.match(excludedFree.reason, /excluded from KFlow routing/)
    const excludedSub = evaluateModelCandidate({
      provider: 'opencode-zen-free', model: 'router-paid', subscriptionCovered: true, subscriptionPlan: 'Free router plan',
    })
    assert.equal(excludedSub.ok, false)
    const info = providerPolicyFor('opencode-zen-free')
    assert.equal(info.excluded, true)
    assert.match(info.exclusionReason, /Free-router provider/)
    const ranked = evaluateModelCandidates([
      { provider: 'opencode-zen-free', model: 'free-router-model', isFree: true },
      { provider: 'opencode-go', model: 'beam-contributor', isFree: true },
    ])
    assert.equal(ranked.refused.length, 1)
    assert.equal(ranked.allowed.length, 1)
    assert.equal(ranked.allowed[0].candidate.provider, 'opencode-go')
  })

  it('enforces the $1 per 1M input OR output cap with citations retained', () => {
    assert.equal(MODEL_COST_CAP_USD_PER_MILLION, 1)
    const overInput = evaluateModelCandidate({
      provider: 'p', model: 'm', inputPricePerMillion: 1.01, outputPricePerMillion: 0,
      sourceUrl: 'https://openrouter.ai/model',
    })
    assert.equal(overInput.ok, false)
    assert.match(overInput.reason, /exceeds the \$1\/1M input OR output cap/)
    assert.equal(overInput.candidate.sourceUrl, 'https://openrouter.ai/model')
    const overOutput = evaluateModelCandidate({ provider: 'p', model: 'm2', inputPricePerMillion: 0, outputPricePerMillion: 1.01 })
    assert.equal(overOutput.ok, false)
    const atCap = evaluateModelCandidate({ provider: 'p', model: 'm3', inputPricePerMillion: 1, outputPricePerMillion: 1 })
    assert.equal(atCap.ok, true)
    assert.equal(atCap.tier, 'paid')
    assert.match(atCap.reason, /input OR output cap/)
  })

  it('accepts owner-confirmed subscription plans and refuses missing pricing', () => {
    const subscribed = evaluateModelCandidate({
      provider: 'p', model: 'subscription-model', inputPricePerMillion: 15, outputPricePerMillion: 75,
      subscriptionCovered: true, subscriptionPlan: 'Owner annual plan',
    })
    assert.equal(subscribed.ok, true)
    assert.equal(subscribed.tier, 'subscription')
    const noPlanName = evaluateModelCandidate({ provider: 'p', model: 'x', inputPricePerMillion: 3, outputPricePerMillion: 3, subscriptionCovered: true })
    assert.equal(noPlanName.ok, false)
    const missing = evaluateModelCandidate({ provider: 'p', model: 'unknown', isFree: false })
    assert.equal(missing.ok, false)
    assert.match(missing.reason, /pricing evidence missing/)
    assert.throws(
      () => chooseModelCandidate([{ provider: 'p', model: 'unknown' }]),
      (error) => error.code === 'MODEL_POLICY_REFUSED' && /pricing evidence missing/.test(error.message),
    )
  })

  it('loads provider plans, task profiles and trusted benchmark plus provider-doc sources', () => {
    const policy = loadModelRoutingPolicy()
    assert.equal(policy.costCapUsdPerMillionInputOrOutput, 1)
    assert.ok(policy.paidSubscriptionProviders['opencode-go'].freeEndpoints.includes('beam-contributor'))
    assert.ok(policy.paidSubscriptionProviders['opencode-go'].freeEndpoints.includes('iceman-contributor-free'))
    assert.equal(policy.paidSubscriptionProviders['opencode-go'].freeEndpoints.includes('longcat-2.5-free'), false)
    assert.ok(policy.paidSubscriptionProviders.commandcode)
    assert.ok(policy.paidSubscriptionProviders['qwen-token-plan'])
    assert.deepEqual(taskProfileForPreset('designer', policy)?.id, 'design')
    assert.deepEqual(taskProfileForPreset('egm', policy)?.id, 'qa')
    assert.equal(taskProfileForPreset('unknown', policy), null)
    const trusted = normalizeEvidenceFromAudit([
      { sourceUrl: 'https://artificialanalysis.ai/models/beam-contributor', summary: 'AA benchmark scores', scores: { coding: 80 } },
      { sourceUrl: 'https://opencode.ai/docs/models/', summary: 'Provider model/pricing documentation', checkedAt: '2026-12-20T00:00:00Z' },
    ], { policy })
    assert.equal(trusted.length, 2)
    assert.equal(trusted[0].checkedAt.startsWith('2026-') || trusted[0].checkedAt.endsWith('Z'), true)
    assert.throws(() => normalizeEvidenceFromAudit([{ sourceUrl: 'https://untrusted.example/model', summary: 'x' }], { policy }), /not a trusted benchmark source/)
    assert.throws(() => normalizeEvidenceFromAudit([{ sourceUrl: 'https://arena.ai/leaderboard', summary: '' }], { policy }), /summary is required/)
    assert.match(resolveModelRoutingAuditPath({ DSH_HOME: '/tmp/kflow-policy-home' }), /kflow-runs[\\/]model-routing-audit\.jsonl$/)
    assert.match(resolveModelRoutingEvidencePath({ DSH_HOME: '/tmp/kflow-policy-home' }), /kflow-runs[\\/]model-routing-evidence\.json$/)
  })
})
