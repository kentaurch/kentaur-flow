/**
 * Shared, host-enforced model-exception approval ledger.
 *
 * Every non-allowlisted model exception requires:
 *   - Leader-only three consecutive fresh UI confirmations (handled by bridge tools)
 *   - a single-use grant issued in this ledger, bound to exact provider/model,
 *     target role, target session and task/run
 *   - activation after the model selection is applied
 *   - first matching LLM stream consumes the activation; follow-up streams for the
 *     same exact session/role/model binding may continue until expiry
 *   - expiry (TTL from policy), revocation, audit logging and fail-closed refusal
 *
 * All operations are synchronous so the Host `llm/stream` waterfall guard can
 * deny/consume grants before dispatch without yielding to another stream.
 */

import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { resolveKflowRunsRoot } from './role-audit.js'
import { approvalPolicyFor, classifyModelRoute, loadModelRoutingPolicy } from './model-policy.js'
import { evaluateTaskModelPolicy, resolveTaskTier } from './model-budget.js'
import { redactSecrets } from '../opencode-kentaur-flow/src/secret-patterns.js'

export const MODEL_APPROVAL_LEDGER_FILENAME = 'model-approval-ledger.json'
export const MODEL_APPROVAL_AUDIT_FILENAME = 'model-approval-audit.jsonl'
export const MAX_GRANTS = 250

export function resolveModelApprovalLedgerPath(env = process.env) {
  return path.join(resolveKflowRunsRoot(env), MODEL_APPROVAL_LEDGER_FILENAME)
}

export function resolveModelApprovalAuditPath(env = process.env) {
  return path.join(resolveKflowRunsRoot(env), MODEL_APPROVAL_AUDIT_FILENAME)
}

function nowIso(value) {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string' && value !== '' && !Number.isNaN(Date.parse(value))) return new Date(Date.parse(value)).toISOString()
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value).toISOString()
  return new Date().toISOString()
}

function nowMs(value) {
  return Date.parse(nowIso(value))
}

function clean(value, depth = 0) {
  if (value === null || value === undefined) return value
  if (typeof value === 'string') return redactSecrets(value).slice(0, 4000)
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (depth > 6) return '[depth-limit]'
  if (Array.isArray(value)) return value.slice(0, 100).map((item) => clean(item, depth + 1))
  if (typeof value === 'object') {
    const out = {}
    for (const [key, item] of Object.entries(value)) out[String(key).slice(0, 120)] = clean(item, depth + 1)
    return out
  }
  return String(value)
}

function sanitizeBinding(binding = {}) {
  return {
    provider: typeof binding.provider === 'string' ? binding.provider.trim() : '',
    model: typeof binding.model === 'string' ? binding.model.trim() : '',
    role: typeof binding.role === 'string' ? binding.role.trim() : '',
    sessionId: typeof binding.sessionId === 'string' ? binding.sessionId.trim() : '',
    taskId: typeof binding.taskId === 'string' ? binding.taskId.trim() : '',
  }
}

function sameProviderModel(grant, provider, model) {
  return grant.provider.toLowerCase() === String(provider ?? '').trim().toLowerCase() &&
    grant.model.toLowerCase() === String(model ?? '').trim().toLowerCase()
}

function bindingMatches(grant, binding) {
  return sameProviderModel(grant, binding.provider, binding.model) &&
    grant.role === binding.role &&
    grant.sessionId === binding.sessionId &&
    grant.taskId === binding.taskId
}

function isExpired(grant, atMs) {
  const expires = Date.parse(grant.expiresAt)
  return !Number.isFinite(expires) || expires <= atMs
}

function ensureAuditDir(env) {
  fs.mkdirSync(resolveKflowRunsRoot(env), { recursive: true, mode: 0o700 })
}

/** Append one sanitized model-approval audit record. */
export function appendModelApprovalAudit(record, { env = process.env, fsImpl = fs } = {}) {
  ensureAuditDir(env)
  const file = resolveModelApprovalAuditPath(env)
  const line = `${JSON.stringify(clean({ at: new Date().toISOString(), ...record }))}\n`
  fsImpl.appendFileSync(file, line, { encoding: 'utf8', mode: 0o600 })
  return file
}

function readLedger(env, fsImpl = fs) {
  const file = resolveModelApprovalLedgerPath(env)
  let raw
  try {
    raw = fsImpl.readFileSync(file, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return { version: 1, updatedAt: null, grants: [] }
    throw error
  }
  const parsed = JSON.parse(raw)
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.grants)) {
    throw new Error('model approval ledger is malformed')
  }
  return { version: 1, updatedAt: parsed.updatedAt ?? null, grants: parsed.grants.filter((g) => g && typeof g === 'object') }
}

function writeLedger(ledger, env, fsImpl = fs) {
  ensureAuditDir(env)
  const file = resolveModelApprovalLedgerPath(env)
  const trimmed = {
    version: 1,
    updatedAt: nowIso(),
    grants: [...ledger.grants]
      .sort((a, b) => String(b.issuedAt ?? '').localeCompare(String(a.issuedAt ?? '')))
      .slice(0, MAX_GRANTS),
  }
  const temp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`
  fsImpl.writeFileSync(temp, `${JSON.stringify(trimmed, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  fsImpl.renameSync(temp, file)
  return trimmed
}

function sweepExpired(ledger, atMs, env, fsImpl) {
  let changed = false
  for (const grant of ledger.grants) {
    if (['issued', 'active', 'consumed'].includes(grant.status) && isExpired(grant, atMs)) {
      grant.status = 'expired'
      grant.expiredAt = nowIso(atMs)
      changed = true
      try {
        appendModelApprovalAudit({ type: 'grant-expired', grantId: grant.id, provider: grant.provider, model: grant.model, role: grant.role, sessionId: grant.sessionId, taskId: grant.taskId, expiresAt: grant.expiresAt }, { env, fsImpl })
      } catch {
        // Ledger state change remains fail-closed even if the audit append fails.
      }
    }
  }
  return changed
}

/** Read the approval ledger (missing file is empty; corrupt file throws). */
export function readModelApprovalLedger({ env = process.env, fsImpl = fs } = {}) {
  return readLedger(env, fsImpl)
}

/**
 * Issue one unactivated exception grant after three Leader UI confirmations.
 * The grant is bound to provider/model + role + session + task/run and expires.
 */
export function issueModelApprovalGrantSync(bindingInput, {
  reason = '',
  approvedBy = 'kflow',
  confirmations = 0,
  taskTier = undefined,
  inputPricePerMillion = undefined,
  outputPricePerMillion = undefined,
  estimatedTaskCostUsd = undefined,
  qualityScore = undefined,
  env = process.env,
  fsImpl = fs,
  policy = loadModelRoutingPolicy(),
  now = new Date(),
} = {}) {
  const approval = approvalPolicyFor(policy)
  const binding = sanitizeBinding(bindingInput)
  const atMs = nowMs(now)
  if (approvedBy !== approval.approverPreset) {
    throw new Error(`model exception approval must be issued by ${approval.approverPreset}; got ${approvedBy || 'unknown'}`)
  }
  if (Number(confirmations) < approval.confirmations) {
    throw new Error(`model exception requires ${approval.confirmations} consecutive fresh human confirmations`)
  }
  if (binding.provider === '' || binding.model === '' || binding.role === '' || binding.sessionId === '' || binding.taskId === '') {
    throw new Error('model exception grant requires provider, model, role, sessionId and taskId')
  }
  const routeClassification = classifyModelRoute({ provider: binding.provider, model: binding.model }, { policy })
  if (routeClassification.status !== 'approval-required') {
    throw new Error(`model exception grant cannot be issued for ${binding.provider}/${binding.model}: ${routeClassification.policyReason}`)
  }
  const tier = resolveTaskTier(taskTier ?? bindingInput?.taskTier, policy)
  if (tier === null) throw new Error('model exception grant requires a valid taskTier (easy, normal or hard)')
  if (routeClassification.hardOnly && tier !== 'hard') {
    throw new Error(`${binding.provider}/${binding.model} is western/non-eastern and requires a hard-task BYOK exception; taskTier must be hard (got ${tier})`)
  }
  const eligibility = evaluateTaskModelPolicy({
    provider: binding.provider,
    model: binding.model,
    taskTier: tier,
    inputPricePerMillion,
    outputPricePerMillion,
    estimatedTaskCostUsd,
    qualityScore,
  }, { policy, env, fsImpl, now })
  if (!eligibility.ok) {
    throw new Error(`model exception refused by budget/pricing policy for ${binding.provider}/${binding.model}: ${eligibility.reason}`)
  }
  const cleanReason = typeof reason === 'string' ? reason.trim() : ''
  if (cleanReason === '') throw new Error('model exception grant requires a reason')
  const ledger = readLedger(env, fsImpl)
  sweepExpired(ledger, atMs, env, fsImpl)
  const issuedAt = nowIso(atMs)
  const expiresAt = nowIso(atMs + approval.ttlMinutes * 60_000)
  const grant = {
    id: `mg-${randomUUID()}`,
    status: 'issued',
    ...binding,
    taskTier: tier,
    pricing: {
      inputPerMillionUsd: eligibility.budget?.pricing?.inputPerMillionUsd ?? null,
      outputPerMillionUsd: eligibility.budget?.pricing?.outputPerMillionUsd ?? null,
      estimatedTaskCostUsd: eligibility.budget?.estimatedTaskCostUsd ?? null,
    },
    remainingBudgetUsd: eligibility.budget?.remainingUsd ?? null,
    budgetSource: eligibility.budget?.budgetSource ?? null,
    reason: cleanReason.slice(0, 2000),
    approvedBy,
    confirmations: Number(confirmations),
    policyTtlMinutes: approval.ttlMinutes,
    issuedAt,
    expiresAt,
    activatedAt: null,
    consumedAt: null,
    lastUsedAt: null,
    revokedAt: null,
    revokedReason: null,
  }
  ledger.grants.push(grant)
  writeLedger(ledger, env, fsImpl)
  appendModelApprovalAudit({
    type: 'grant-issued',
    grantId: grant.id,
    provider: grant.provider,
    model: grant.model,
    role: grant.role,
    sessionId: grant.sessionId,
    taskId: grant.taskId,
    taskTier: grant.taskTier,
    pricing: grant.pricing,
    remainingBudgetUsd: grant.remainingBudgetUsd,
    budgetSource: grant.budgetSource,
    reason: grant.reason,
    approvedBy: grant.approvedBy,
    confirmations: grant.confirmations,
    issuedAt,
    expiresAt,
  }, { env, fsImpl })
  return grant
}

/** Activate one issued grant after the model selection was applied and read back. */
export function activateModelApprovalGrantSync(grantId, bindingInput, {
  env = process.env,
  fsImpl = fs,
  now = new Date(),
} = {}) {
  const binding = sanitizeBinding(bindingInput)
  const atMs = nowMs(now)
  const ledger = readLedger(env, fsImpl)
  sweepExpired(ledger, atMs, env, fsImpl)
  const grant = ledger.grants.find((item) => item.id === grantId)
  if (!grant) {
    try { appendModelApprovalAudit({ type: 'grant-activation-refused', grantId, reason: 'grant not found', ...binding }, { env, fsImpl }) } catch {}
    return { ok: false, reason: 'approval grant not found' }
  }
  if (grant.status !== 'issued') {
    try { appendModelApprovalAudit({ type: 'grant-activation-refused', grantId, reason: `grant status is ${grant.status}`, ...binding }, { env, fsImpl }) } catch {}
    return { ok: false, reason: `approval grant is not issuable for activation (status ${grant.status})` }
  }
  if (isExpired(grant, atMs)) {
    grant.status = 'expired'
    grant.expiredAt = nowIso(atMs)
    writeLedger(ledger, env, fsImpl)
    try { appendModelApprovalAudit({ type: 'grant-activation-refused', grantId, reason: 'grant expired', ...binding }, { env, fsImpl }) } catch {}
    return { ok: false, reason: 'approval grant expired before activation' }
  }
  if (!bindingMatches(grant, binding)) {
    try { appendModelApprovalAudit({ type: 'grant-activation-refused', grantId, reason: 'binding mismatch', expected: { provider: grant.provider, model: grant.model, role: grant.role, sessionId: grant.sessionId, taskId: grant.taskId }, got: binding }, { env, fsImpl }) } catch {}
    return { ok: false, reason: 'approval grant binding mismatch' }
  }
  grant.status = 'active'
  grant.activatedAt = nowIso(atMs)
  writeLedger(ledger, env, fsImpl)
  appendModelApprovalAudit({
    type: 'grant-activated',
    grantId: grant.id,
    provider: grant.provider,
    model: grant.model,
    role: grant.role,
    sessionId: grant.sessionId,
    taskId: grant.taskId,
    expiresAt: grant.expiresAt,
  }, { env, fsImpl })
  return { ok: true, grant }
}

/** Revoke one grant (for example if selection application failed after issuance). */
export function revokeModelApprovalGrantSync(grantId, reason = '', {
  env = process.env,
  fsImpl = fs,
  now = new Date(),
} = {}) {
  const ledger = readLedger(env, fsImpl)
  const grant = ledger.grants.find((item) => item.id === grantId)
  if (!grant) return { ok: false, reason: 'approval grant not found' }
  if (grant.status === 'revoked') return { ok: true, grant }
  grant.status = 'revoked'
  grant.revokedAt = nowIso(now)
  grant.revokedReason = String(reason ?? '').slice(0, 500)
  writeLedger(ledger, env, fsImpl)
  try {
    appendModelApprovalAudit({
      type: 'grant-revoked',
      grantId: grant.id,
      provider: grant.provider,
      model: grant.model,
      role: grant.role,
      sessionId: grant.sessionId,
      taskId: grant.taskId,
      reason: grant.revokedReason,
    }, { env, fsImpl })
  } catch {}
  return { ok: true, grant }
}

/**
 * Atomically consume/verify an exception grant for one Host LLM stream.
 * - active -> consumed (single-use activation) on the first matching stream
 * - consumed -> allowed for follow-up streams of the exact same binding until expiry
 * - expired/revoked/issued or mismatched session/role/model -> refused
 */
export function consumeModelApprovalForStreamSync(streamBinding, {
  env = process.env,
  fsImpl = fs,
  now = new Date(),
} = {}) {
  const provider = typeof streamBinding?.provider === 'string' ? streamBinding.provider.trim() : ''
  const model = typeof streamBinding?.model === 'string' ? streamBinding.model.trim() : ''
  const role = typeof streamBinding?.role === 'string' ? streamBinding.role.trim() : ''
  const sessionId = typeof streamBinding?.sessionId === 'string' ? streamBinding.sessionId.trim() : ''
  const atMs = nowMs(now)
  const auditBase = { provider, model, role, sessionId }
  if (provider === '' || model === '' || role === '' || sessionId === '') {
    const reason = 'stream is missing provider/model/sessionId/role metadata required for an exception grant'
    try { appendModelApprovalAudit({ type: 'stream-refused', ...auditBase, reason }, { env, fsImpl }) } catch {}
    return { allowed: false, reason }
  }
  let ledger
  try {
    ledger = readLedger(env, fsImpl)
  } catch (error) {
    const reason = `approval ledger unavailable or corrupt: ${error instanceof Error ? error.message : String(error)}`
    try { appendModelApprovalAudit({ type: 'stream-refused', ...auditBase, reason }, { env, fsImpl }) } catch {}
    return { allowed: false, reason }
  }
  let changed = sweepExpired(ledger, atMs, env, fsImpl)
  const matching = ledger.grants.filter((grant) =>
    !['issued', 'revoked', 'expired'].includes(grant.status) &&
    sameProviderModel(grant, provider, model) &&
    grant.sessionId === sessionId &&
    grant.role === role &&
    !isExpired(grant, atMs))
  const active = matching.find((grant) => grant.status === 'active')
  if (active) {
    active.status = 'consumed'
    active.consumedAt = nowIso(atMs)
    active.lastUsedAt = nowIso(atMs)
    changed = true
    try {
      writeLedger(ledger, env, fsImpl)
      appendModelApprovalAudit({
        type: 'stream-allowed',
        mode: 'activation-consumed',
        grantId: active.id,
        ...auditBase,
        taskId: active.taskId,
        expiresAt: active.expiresAt,
      }, { env, fsImpl })
    } catch (error) {
      const reason = `could not record exception grant consumption: ${error instanceof Error ? error.message : String(error)}`
      try { appendModelApprovalAudit({ type: 'stream-refused', ...auditBase, reason }, { env, fsImpl }) } catch {}
      return { allowed: false, reason }
    }
    return { allowed: true, mode: 'activation-consumed', grant: active }
  }
  const consumed = matching.find((grant) => grant.status === 'consumed')
  if (consumed) {
    consumed.lastUsedAt = nowIso(atMs)
    changed = true
    try {
      writeLedger(ledger, env, fsImpl)
      appendModelApprovalAudit({
        type: 'stream-allowed',
        mode: 'follow-up',
        grantId: consumed.id,
        ...auditBase,
        taskId: consumed.taskId,
        expiresAt: consumed.expiresAt,
      }, { env, fsImpl })
    } catch (error) {
      const reason = `could not record exception grant use: ${error instanceof Error ? error.message : String(error)}`
      try { appendModelApprovalAudit({ type: 'stream-refused', ...auditBase, reason }, { env, fsImpl }) } catch {}
      return { allowed: false, reason }
    }
    return { allowed: true, mode: 'follow-up', grant: consumed }
  }
  const related = ledger.grants.filter((grant) =>
    sameProviderModel(grant, provider, model) && grant.sessionId === sessionId && grant.role === role)
  let detail = 'no matching Leader-approved exception grant'
  if (related.some((grant) => grant.status === 'issued')) detail = 'matching exception grant was never activated'
  else if (related.some((grant) => grant.status === 'expired')) detail = 'matching exception grant expired'
  else if (related.some((grant) => grant.status === 'revoked')) detail = 'matching exception grant was revoked'
  else if (related.some((grant) => grant.status === 'consumed')) detail = 'matching exception grant is expired or invalid'
  if (changed) {
    try { writeLedger(ledger, env, fsImpl) } catch {}
  }
  const reason = `${provider}/${model} is not on the owner-approved allowlist and ${detail} for session ${sessionId} role ${role}`
  try { appendModelApprovalAudit({ type: 'stream-refused', ...auditBase, reason }, { env, fsImpl }) } catch {}
  return { allowed: false, reason }
}

/** Read-only check used by role verification (does not consume a stream). */
export function findValidModelApprovalSync(bindingInput, {
  env = process.env,
  fsImpl = fs,
  now = new Date(),
} = {}) {
  const binding = sanitizeBinding(bindingInput)
  if (!binding.provider || !binding.model || !binding.role || !binding.sessionId) return null
  try {
    const ledger = readLedger(env, fsImpl)
    const atMs = nowMs(now)
    return ledger.grants.find((grant) =>
      ['active', 'consumed'].includes(grant.status) &&
      !isExpired(grant, atMs) &&
      sameProviderModel(grant, binding.provider, binding.model) &&
      grant.sessionId === binding.sessionId &&
      grant.role === binding.role) ?? null
  } catch {
    return null
  }
}

/** List grants (for diagnostics/tests). */
export function listModelApprovalGrants({ env = process.env, fsImpl = fs } = {}) {
  return readLedger(env, fsImpl).grants
}
