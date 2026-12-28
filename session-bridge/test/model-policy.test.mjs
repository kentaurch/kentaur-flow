import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  MODEL_COST_CAP_USD_PER_MILLION,
  chooseModelCandidate,
  evaluateModelCandidate,
  evaluateModelCandidates,
} from '../model-policy.js'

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

  it('enforces the $1 per 1M input OR output cap with citations retained', () => {
    assert.equal(MODEL_COST_CAP_USD_PER_MILLION, 1)
    const overInput = evaluateModelCandidate({
      provider: 'p', model: 'm', inputPricePerMillion: 1.01, outputPricePerMillion: 0,
      sourceUrl: 'https://openrouter.ai/model',
    })
    assert.equal(overInput.ok, false)
    assert.match(overInput.reason, /exceeds the \$1\/1M input\+output cap/)
    assert.equal(overInput.candidate.sourceUrl, 'https://openrouter.ai/model')
    const overOutput = evaluateModelCandidate({ provider: 'p', model: 'm2', inputPricePerMillion: 0, outputPricePerMillion: 1.01 })
    assert.equal(overOutput.ok, false)
    const atCap = evaluateModelCandidate({ provider: 'p', model: 'm3', inputPricePerMillion: 1, outputPricePerMillion: 1 })
    assert.equal(atCap.ok, true)
    assert.equal(atCap.tier, 'paid')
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
})
