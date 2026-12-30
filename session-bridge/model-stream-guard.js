/**
 * Host `llm/stream` waterfall guard for the default-deny tiered model policy.
 *
 * Runs synchronously before adapter dispatch.
 *   - excluded/invalid providers/routes are refused unconditionally
 *   - allowlisted free routes pass
 *   - allowlisted paid/plan routes must have a fresh per-model budget that
 *     meets the hard floor ($60) and hard price/per-task caps
 *   - non-allowlisted/western routes fail closed unless the live session role
 *     and an active or consumed unexpired Leader-approved grant exactly match
 *     provider/model/session/role; the first matching stream consumes it
 */

import { classifyModelRoute, loadModelRoutingPolicy } from './model-policy.js'
import { evaluateModelBudget } from './model-budget.js'
import {
  appendModelApprovalAudit,
  consumeModelApprovalForStreamSync,
} from './model-approval-ledger.js'

function deniedError(message, code = 'MODEL_POLICY_DENIED') {
  const error = new Error(message)
  error.code = code
  error.name = 'ModelPolicyDeniedError'
  return error
}

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function auditRefusal(record, env) {
  try {
    appendModelApprovalAudit({ type: 'stream-refused', ...record }, { env })
  } catch {
    // Refusal must still throw when audit storage is unavailable.
  }
}

/**
 * Build one synchronous `llm/stream` guard listener.
 * @param {object} options
 * @param {(name: string) => any} [options.getService] - Cordis service resolver
 * @param {Record<string, string | undefined>} [options.env] - environment for ledger path
 * @param {(line: string) => void} [options.log] - host logger
 */
export function createModelStreamGuard({ getService, env = process.env, log = () => {} } = {}) {
  const service = (name) => {
    try {
      return typeof getService === 'function' ? getService(name) : undefined
    } catch {
      return undefined
    }
  }

  return function modelStreamGuard(options, next) {
    if (typeof next !== 'function') throw deniedError('llm/stream guard requires a next() dispatcher')
    const provider = text(options?.provider)
    const model = text(options?.model)
    const policy = loadModelRoutingPolicy()
    const classification = classifyModelRoute({ provider, model }, { policy })
    const sessionId = text(options?.sessionId) || text(options?.session?.id)
    const purpose = text(options?.purpose) || null

    if (classification.ok) {
      const isFree = classification.billingClass === 'free' || classification.tier === 'free'
      if (isFree) return next()
      const budget = evaluateModelBudget({ provider, model, taskTier: 'hard' }, { policy, env })
      if (!budget.ok) {
        const reason = `allowlisted route ${provider}/${model} blocked by model budget policy: ${budget.reason}`
        auditRefusal({ provider, model, sessionId: sessionId || null, purpose, policyStatus: budget.status, reason }, env)
        log(`model policy denied budget-blocked route ${provider}/${model}: ${reason}`)
        throw deniedError(reason, 'MODEL_POLICY_BUDGET')
      }
      return next()
    }

    if (classification.status !== 'approval-required') {
      const reason = classification.policyReason
      auditRefusal({ provider, model, sessionId: sessionId || null, purpose, policyStatus: classification.status, reason }, env)
      log(`model policy denied ${classification.status} route ${provider}/${model}: ${reason}`)
      throw deniedError(reason, classification.status === 'excluded' ? 'MODEL_POLICY_EXCLUDED' : 'MODEL_POLICY_INVALID')
    }

    let role = ''
    if (sessionId !== '') {
      const sessions = service('sessions')
      let session
      try {
        session = typeof sessions?.get === 'function' ? sessions.get(sessionId) : undefined
      } catch {
        session = undefined
      }
      role = text(session?.header?.agentPreset)
    }
    if (sessionId === '' || role === '') {
      const reason = `${provider}/${model} is not on the owner-approved allowlist and the stream has no resolvable live session/role for a Leader-approved exception grant; fail closed`
      auditRefusal({ provider, model, sessionId: sessionId || null, role: role || null, purpose, policyStatus: 'approval-required', reason }, env)
      log(`model policy denied unapproved route ${provider}/${model}: ${reason}`)
      throw deniedError(reason)
    }

    let consumed
    try {
      consumed = consumeModelApprovalForStreamSync({ provider, model, sessionId, role }, { env })
    } catch (error) {
      const reason = `${provider}/${model} exception grant check failed closed: ${error instanceof Error ? error.message : String(error)}`
      auditRefusal({ provider, model, sessionId, role, purpose, policyStatus: 'approval-required', reason }, env)
      throw deniedError(reason)
    }
    if (!consumed.allowed) {
      log(`model policy denied unapproved route ${provider}/${model} for ${sessionId} (${role}): ${consumed.reason}`)
      throw deniedError(consumed.reason)
    }
    log(`model policy allowed Leader-approved exception ${provider}/${model} for ${sessionId} (${role}) grant=${consumed.grant.id} mode=${consumed.mode}`)
    return next()
  }
}
