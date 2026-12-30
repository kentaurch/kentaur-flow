import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  approvalPolicyFor,
  bannedVendorFor,
  chooseModelCandidate,
  classifyModelRoute,
  evaluateModelCandidate,
  evaluateModelCandidates,
  findAllowlistEntry,
  isAllowlistedModel,
  isBannedModel,
  loadModelRoutingPolicy,
  modelFreeHint,
  modelUsageCostImpact,
  providerPolicyFor,
  routingPolicySummary,
  taskProfileForPreset,
  trustedEvidenceSources,
} from '../model-policy.js'
import { normalizeBenchmarkEvidence, resolveModelRoutingEvidencePath } from '../model-routing-audit.js'

describe('default-deny Leader model policy', () => {
  it('allows only the explicit owner-approved allowlist and exposes pricing metadata', () => {
    const policy = loadModelRoutingPolicy()
    const allowed = [
      ['opencode-go', 'beam-contributor', 'free'],
      ['opencode-go', 'iceman-contributor-free', 'free'],
      ['opencode-go', 'deepseek-v4.1-flash', 'low-cost'],
      ['opencode-go', 'hy4-flash', 'low-cost'],
    ]
    for (const [provider, model, tier] of allowed) {
      const result = classifyModelRoute({ provider, model }, { policy })
      assert.equal(result.ok, true, `${provider}/${model} should be allowlisted`)
      assert.equal(result.status, 'allowed')
      assert.equal(result.tier, tier)
      assert.equal(result.billingClass, tier === 'free' ? 'free' : 'plan')
      assert.equal(isAllowlistedModel(provider, model, policy), true)
      assert.ok(findAllowlistEntry(provider, model, policy))
    }
    assert.equal(findAllowlistEntry('opencode-go', 'beam-free', policy), null, 'stale alias is not allowlisted')
    assert.equal(findAllowlistEntry('opencode-go', 'longcat-2.5-free', policy), null, 'stale alias is not allowlisted')
    assert.equal(modelFreeHint('opencode-go', 'beam-contributor', policy), true)
    assert.equal(modelFreeHint('opencode-go', 'iceman-contributor-free', policy), true)
    assert.equal(modelFreeHint('opencode-go', 'deepseek-v4.1-flash', policy), false)
    assert.equal(modelFreeHint('other', 'something-free', policy), false, 'free suffix never implies allowed')
  })

  it('bans western commercial vendors by default and allows only hard-task BYOK approval exceptions', () => {
    const policy = loadModelRoutingPolicy()
    const banned = [
      ['anthropic', 'claude-haiku-5-5', 'anthropic'],
      ['openrouter', 'claude-sonnet-4', 'anthropic'],
      ['google', 'gemini-4-argon', 'google'],
      ['opencode-go', 'gemini-4-argon', 'google'],
      ['openai', 'gpt-6-luna', 'openai'],
      ['opencode-go', 'gpt-5.6-luna', 'openai'],
      ['azure', 'chatgpt-4o', 'openai'],
      ['microsoft', 'phi-4', 'microsoft'],
      ['mistral', 'mistral-large', 'mistral'],
      ['xai', 'grok-4', 'xai'],
      ['meta', 'llama-4', 'meta'],
      ['amazon', 'nova-pro', 'amazon'],
    ]
    for (const [provider, model, vendorId] of banned) {
      const vendor = bannedVendorFor(provider, model, policy)
      assert.equal(vendor?.id, vendorId, `${provider}/${model} should match ${vendorId}`)
      const result = classifyModelRoute({ provider, model }, { policy })
      assert.equal(result.ok, false)
      assert.equal(result.status, 'approval-required')
      assert.equal(result.requiresApproval, true)
      assert.equal(result.westernVendor, true)
      assert.equal(result.hardOnly, true)
      assert.match(result.policyReason, /western commercial vendor/)
      assert.match(result.policyReason, /banned by default/)
      assert.equal(isBannedModel(provider, model, policy), true)
    }
    const custom = {
      ...policy,
      allowlist: [{ ...policy.allowlist[0], provider: 'anthropic', model: 'claude-haiku-5-5' }],
    }
    const customResult = classifyModelRoute({ provider: 'anthropic', model: 'claude-haiku-5-5' }, { policy: custom })
    assert.equal(customResult.status, 'approval-required', 'western ban still wins over allowlist for automatic use')
    assert.equal(customResult.hardOnly, true)
  })

  it('hard-refuses excluded providers and requires approval for every other unknown route', () => {
    const policy = loadModelRoutingPolicy()
    const excluded = classifyModelRoute({ provider: 'opencode-zen-free', model: 'anything' }, { policy })
    assert.equal(excluded.ok, false)
    assert.equal(excluded.status, 'excluded')
    assert.equal(excluded.requiresApproval, false)
    assert.equal(providerPolicyFor('opencode-zen-free', policy).excluded, true)
    for (const provider of ['qwen-token-plan', 'commandcode']) {
      const result = classifyModelRoute({ provider, model: 'anything' }, { policy })
      assert.equal(result.ok, false)
      assert.equal(result.status, 'approval-required')
      assert.equal(result.requiresApproval, true)
      assert.equal(providerPolicyFor(provider, policy).excluded, false)
    }
    const easternUnknown = classifyModelRoute({ provider: 'qwen-token-plan', model: 'qwen3.8-max' }, { policy })
    assert.equal(easternUnknown.hardOnly, false)
    const westernUnknown = classifyModelRoute({ provider: 'vendor-x', model: 'new-model' }, { policy })
    assert.equal(westernUnknown.hardOnly, true)
    const unknown = classifyModelRoute({
      provider: 'vendor-x',
      model: 'new-model',
      inputPricePerMillion: 0,
      outputPricePerMillion: 0,
      subscriptionCovered: true,
      subscriptionPlan: 'owner-confirmed paid plan',
      isFree: true,
    }, { policy })
    assert.equal(unknown.ok, false)
    assert.equal(unknown.status, 'approval-required')
    assert.equal(unknown.requiresApproval, true)
    assert.match(unknown.policyReason, /not on the owner-approved allowlist/)
    const missing = classifyModelRoute({ provider: 'opencode-go' }, { policy })
    assert.equal(missing.status, 'invalid')
  })

  it('ranks allowlisted free models ahead of low-cost models and never auto-selects unknown models', () => {
    const madeFree = evaluateModelCandidate({ provider: 'opencode-go', model: 'beam-contributor', qualityScore: 60 })
    const madeFreeTwo = evaluateModelCandidate({ provider: 'opencode-go', model: 'iceman-contributor-free', qualityScore: 90 })
    const cheap = evaluateModelCandidate({ provider: 'opencode-go', model: 'hy4-flash', qualityScore: 99 })
    const pricier = evaluateModelCandidate({ provider: 'opencode-go', model: 'deepseek-v4.1-flash', qualityScore: 100 })
    assert.equal(madeFree.ok, true)
    assert.equal(madeFree.tier, 'free')
    assert.equal(cheap.ok, true)
    assert.equal(cheap.tier, 'low-cost')

    const unknownFree = evaluateModelCandidate({ provider: 'other', model: 'community-free', isFree: true, inputPricePerMillion: 0, outputPricePerMillion: 0 })
    assert.equal(unknownFree.ok, false)
    assert.equal(unknownFree.requiresApproval, true)

    const ranked = evaluateModelCandidates([
      madeFree.candidate,
      cheap.candidate,
      madeFreeTwo.candidate,
      pricier.candidate,
    ]).allowed
    assert.deepEqual(ranked.map((item) => item.candidate.model), [
      'iceman-contributor-free', 'beam-contributor', 'hy4-flash', 'deepseek-v4.1-flash',
    ])

    assert.throws(
      () => chooseModelCandidate([{ provider: 'other', model: 'unknown' }]),
      (error) => error.code === 'MODEL_POLICY_REFUSED' && /default-deny allowlist policy/.test(error.message),
    )
    const choice = chooseModelCandidate([
      { provider: 'opencode-go', model: 'deepseek-v4.1-flash' },
      { provider: 'opencode-go', model: 'beam-contributor' },
    ])
    assert.equal(choice.selected.candidate.model, 'beam-contributor')
    assert.equal(choice.refused.length, 0)
  })

  it('exposes hard approval policy floors, cost impact, task profiles and trusted evidence sources', () => {
    const policy = loadModelRoutingPolicy()
    const approval = approvalPolicyFor({ ...policy, approval: { approverPreset: 'orchestrator', confirmations: 1, ttlMinutes: 0 } })
    assert.deepEqual(approval, { approverPreset: 'kflow', confirmations: 3, ttlMinutes: 30, singleUseActivation: true, audit: true, westernVendorException: 'hard-task-byok-only' })
    const summary = routingPolicySummary(policy)
    assert.equal(summary.version, 3)
    assert.equal(summary.defaultDeny, true)
    assert.equal(summary.approval.confirmations, 3)
    assert.equal(summary.approval.approverPreset, 'kflow')
    assert.equal(summary.allowlist.length, 4)
    assert.equal(summary.budgetRules.normalMinRemainingUsd, 100)
    assert.equal(summary.budgetRules.hardMinRemainingUsd, 60)
    assert.equal(summary.priceCaps.normal.inputPerMillionUsd, 0.5)
    assert.equal(summary.priceCaps.normal.outputPerMillionUsd, 1)
    assert.equal(summary.priceCaps.hard.inputPerMillionUsd, 2)
    assert.equal(summary.priceCaps.hard.outputPerMillionUsd, 5)
    assert.equal(summary.priceCaps.perTaskUsd, 1)
    assert.equal(summary.taskTiers.normal.freeBenchmarkMinScore, 75)
    assert.equal(summary.discountRules.canPromoteEligibility, false)
    assert.equal(summary.paidSubscriptionProviders, undefined)
    assert.equal(summary.costCapUsdPerMillionInputOrOutput, undefined)
    assert.match(modelUsageCostImpact({ provider: 'opencode-go', model: 'deepseek-v4.1-flash' }, { policy }), /input \$0\.15 \/ 1M tokens, output \$0\.6 \/ 1M tokens/)
    assert.match(modelUsageCostImpact({ provider: 'other', model: 'unknown' }, { policy }), /NOT verified/)
    assert.equal(taskProfileForPreset('designer', policy)?.id, 'design')
    assert.equal(taskProfileForPreset('egm', policy)?.id, 'qa')
    assert.equal(taskProfileForPreset('unknown', policy), null)
    const sources = trustedEvidenceSources(policy)
    assert.ok(sources.includes('artificialanalysis.ai'))
    assert.ok(sources.includes('opencode.ai'))
  })

  it('keeps evidence normalization tied to trusted hosts', () => {
    const evidence = normalizeBenchmarkEvidence([{ sourceUrl: 'https://benchlm.ai/models/x', summary: 'benchmark and pricing' }])
    assert.equal(evidence.length, 1)
    assert.throws(
      () => normalizeBenchmarkEvidence([{ sourceUrl: 'https://untrusted.example/model', summary: 'bad' }]),
      /not a trusted benchmark source/,
    )
    assert.match(resolveModelRoutingEvidencePath({ DSH_HOME: '/tmp/dsh' }), /model-routing-evidence\.json$/)
  })
})
