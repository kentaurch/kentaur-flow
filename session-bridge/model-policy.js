/**
 * Leader model-selection policy for Kentaur Flow.
 *
 * Rules:
 *   1. Prefer currently free models; Leader still reviews quality/benchmarks.
 *   2. Then subscribed models explicitly covered by the owner's token/subscription plan.
 *   3. Then cheapest paid models, using cited pricing/benchmark evidence.
 *   4. A paid model priced above US$1 per million input OR output tokens is
 *      refused unless currently free or covered by an owner-confirmed plan.
 *   5. Missing/unknown pricing evidence is refused for paid selection.
 */

export const MODEL_COST_CAP_USD_PER_MILLION = 1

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

/** Classify one candidate against the cost/subscription policy. */
export function evaluateModelCandidate(input = {}) {
  const provider = text(input.provider ?? input.providerID)
  const model = text(input.model ?? input.modelID ?? input.id)
  if (provider === '' || model === '') {
    return { ok: false, reason: 'provider and model are required', candidate: null }
  }
  const prices = normalizePricePair(input)
  const explicitlyFree = input.isFree === true || input.free === true || (prices.input === 0 && prices.output === 0)
  const vendor = text(input.vendor)
  const subscriptionCovered = input.subscriptionCovered === true && text(input.subscriptionPlan) !== ''
  const sourceUrl = validSourceUrl(input.sourceUrl)
  const candidate = {
    provider,
    model,
    reasoningEffort: text(input.reasoningEffort) || null,
    vendor: vendor || null,
    isFree: explicitlyFree,
    subscriptionCovered,
    subscriptionPlan: subscriptionCovered ? text(input.subscriptionPlan) : null,
    inputPricePerMillion: prices.input,
    outputPricePerMillion: prices.output,
    qualityScore: Number.isFinite(Number(input.qualityScore)) ? Number(input.qualityScore) : null,
    sourceUrl: sourceUrl || null,
    notes: text(input.notes).slice(0, 500) || null,
  }
  if (explicitlyFree) {
    return { ok: true, tier: 'free', candidate, reason: 'currently free model' }
  }
  if (subscriptionCovered) {
    return { ok: true, tier: 'subscription', candidate, reason: `owner-confirmed plan: ${candidate.subscriptionPlan}` }
  }
  if (prices.input === null || prices.output === null) {
    return { ok: false, reason: `pricing evidence missing for ${provider}/${model}; provide input and output price per million tokens or confirm free/subscribed`, candidate }
  }
  if (prices.input > MODEL_COST_CAP_USD_PER_MILLION || prices.output > MODEL_COST_CAP_USD_PER_MILLION) {
    return {
      ok: false,
      reason: `${provider}/${model} exceeds the $${MODEL_COST_CAP_USD_PER_MILLION}/1M input+output cap (input=$${prices.input}, output=$${prices.output}) and is not free or covered by an owner-confirmed subscription plan`,
      candidate,
    }
  }
  return { ok: true, tier: 'paid', candidate, reason: 'within $1/1M input+output cap' }
}

function compareRanked(a, b) {
  const tierRank = { free: 0, subscription: 1, paid: 2 }
  const tierDiff = (tierRank[a.tier] ?? 9) - (tierRank[b.tier] ?? 9)
  if (tierDiff !== 0) return tierDiff
  if (a.tier === 'free' || a.tier === 'subscription') {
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
export function evaluateModelCandidates(list = []) {
  const allowed = []
  const refused = []
  for (const [index, input] of (Array.isArray(list) ? list : []).entries()) {
    const result = evaluateModelCandidate(input)
    if (result.ok) allowed.push({ ...result, index })
    else refused.push({ ...result, index, input })
  }
  allowed.sort(compareRanked)
  return { allowed, refused }
}

/** Choose the best allowed candidate (free quality-reviewed first, then subscribed, then cheapest paid). */
export function chooseModelCandidate(list = []) {
  const { allowed, refused } = evaluateModelCandidates(list)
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
