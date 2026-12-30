import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'

import {
  MODEL_APPROVAL_AUDIT_FILENAME,
  MODEL_APPROVAL_LEDGER_FILENAME,
  activateModelApprovalGrantSync,
  appendModelApprovalAudit,
  consumeModelApprovalForStreamSync,
  findValidModelApprovalSync,
  issueModelApprovalGrantSync,
  listModelApprovalGrants,
  readModelApprovalLedger,
  revokeModelApprovalGrantSync,
} from '../model-approval-ledger.js'
import { createModelStreamGuard } from '../model-stream-guard.js'
import { MODEL_BUDGET_LEDGER_FILENAME, setModelBudgetEntry } from '../model-budget.js'
import { apply } from '../index.js'

let root
let previousRunsDir
beforeEach(async () => {
  previousRunsDir = process.env.DSH_KFLOW_RUNS_DIR
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-model-approval-'))
  process.env.DSH_KFLOW_RUNS_DIR = root
  const env = { ...process.env, DSH_KFLOW_RUNS_DIR: root }
  setModelBudgetEntry('vendor-x', 'pro-model', { remainingUsd: 100, totalUsd: 100, env })
  setModelBudgetEntry('opencode-go', 'deepseek-v4.1-flash', { remainingUsd: 100, totalUsd: 100, env })
  setModelBudgetEntry('opencode-go', 'hy4-flash', { remainingUsd: 100, totalUsd: 100, env })
})
afterEach(async () => {
  if (previousRunsDir === undefined) delete process.env.DSH_KFLOW_RUNS_DIR
  else process.env.DSH_KFLOW_RUNS_DIR = previousRunsDir
  await fs.rm(root, { recursive: true, force: true })
})

const ENV = () => ({ ...process.env, DSH_KFLOW_RUNS_DIR: root })
const BINDING = {
  provider: 'vendor-x',
  model: 'pro-model',
  role: 'designer',
  sessionId: 'sess-a',
  taskId: 'task-1',
}

function issueActive(binding = BINDING, overrides = {}) {
  const env = overrides.env ?? ENV()
  const grant = issueModelApprovalGrantSync(binding, {
    reason: 'test exception reason',
    approvedBy: 'kflow',
    confirmations: 3,
    taskTier: 'hard',
    inputPricePerMillion: 0.5,
    outputPricePerMillion: 0.5,
    env,
    ...overrides,
  })
  const activation = activateModelApprovalGrantSync(grant.id, binding, { env, ...(overrides.activate ?? {}) })
  assert.equal(activation.ok, true, activation.reason)
  return activation.grant
}

async function readAudit(env = ENV()) {
  try {
    return (await fs.readFile(path.join(root, MODEL_APPROVAL_AUDIT_FILENAME), 'utf8'))
      .trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
  } catch (error) {
    if (error?.code === 'ENOENT') return []
    throw error
  }
}

describe('shared model approval ledger', () => {
  it('enforces Leader-only issuance, three confirmations, task binding and route eligibility', () => {
    const env = ENV()
    const eligible = { ...BINDING }
    const rejects = [
      [{ approvedBy: 'orchestrator' }, /must be issued by kflow/],
      [{ confirmations: 2 }, /requires 3 consecutive/],
      [{ reason: '' }, /requires a reason/],
      [{ binding: { ...eligible, taskId: '' } }, /requires provider, model, role, sessionId and taskId/],
      [{ binding: { ...eligible, provider: 'opencode-go', model: 'gemini-4-argon' }, taskTier: 'normal' }, /hard-task BYOK exception/],
      [{ binding: { ...eligible, provider: 'opencode-zen-free', model: 'router-free' } }, /excluded from KFlow routing/],
      [{ binding: { ...eligible, provider: 'opencode-go', model: 'beam-contributor' } }, /owner-approved allowlisted/],
      [{ binding: { ...eligible, provider: 'vendor-x', model: 'pro-model' }, taskTier: 'normal' }, /requires a hard-task BYOK exception/],
      [{ binding: { ...eligible, provider: 'vendor-x', model: 'unpriced-model' } }, /unknown pricing|no remaining budget|unknown-pricing/],
    ]
    for (const [override, pattern] of rejects) {
      const binding = override.binding ?? eligible
      const options = {
        reason: 'test exception reason', approvedBy: 'kflow', confirmations: 3, env,
        ...(override.approvedBy !== undefined ? { approvedBy: override.approvedBy } : {}),
        ...(override.confirmations !== undefined ? { confirmations: override.confirmations } : {}),
        ...(override.reason !== undefined ? { reason: override.reason } : {}),
        ...(override.taskTier !== undefined ? { taskTier: override.taskTier } : {}),
        taskTier: override.taskTier ?? 'hard',
        inputPricePerMillion: 0.5,
        outputPricePerMillion: 0.5,
      }
      assert.throws(() => issueModelApprovalGrantSync(binding, options), pattern)
    }
    assert.deepEqual(listModelApprovalGrants({ env }), [])

    const grant = issueModelApprovalGrantSync(eligible, {
      reason: 'named exception', approvedBy: 'kflow', confirmations: 3, taskTier: 'hard',
      inputPricePerMillion: 0.5, outputPricePerMillion: 0.5, env,
    })
    assert.equal(grant.status, 'issued')
    assert.equal(grant.approvedBy, 'kflow')
    assert.equal(grant.confirmations, 3)
    assert.equal(grant.policyTtlMinutes, 30)
    assert.equal(grant.taskTier, 'hard')
    assert.equal(grant.remainingBudgetUsd, 100)
    assert.equal(Date.parse(grant.expiresAt) - Date.parse(grant.issuedAt), 30 * 60_000)
    assert.equal(findValidModelApprovalSync(eligible, { env }), null, 'issued grant is not yet valid for verification')
    const badActivation = activateModelApprovalGrantSync(grant.id, { ...eligible, taskId: 'other-task' }, { env })
    assert.equal(badActivation.ok, false)
    assert.match(badActivation.reason, /binding mismatch/)
    assert.equal(readModelApprovalLedger({ env }).grants[0].status, 'issued')
  })

  it('consumes an active grant once, allows exact follow-up streams until expiry and refuses mismatched reuse', () => {
    const env = ENV()
    const grant = issueActive(BINDING, { env })
    assert.equal(findValidModelApprovalSync(BINDING, { env })?.id, grant.id)
    const stream = { provider: 'vendor-x', model: 'pro-model', role: 'designer', sessionId: 'sess-a' }

    const first = consumeModelApprovalForStreamSync(stream, { env })
    assert.equal(first.allowed, true)
    assert.equal(first.mode, 'activation-consumed')
    assert.equal(first.grant.id, grant.id)
    const afterFirst = readModelApprovalLedger({ env }).grants.find((item) => item.id === grant.id)
    assert.equal(afterFirst.status, 'consumed')
    assert.ok(afterFirst.consumedAt)
    assert.equal(afterFirst.lastUsedAt, afterFirst.consumedAt)

    const followUp = consumeModelApprovalForStreamSync(stream, { env })
    assert.equal(followUp.allowed, true)
    assert.equal(followUp.mode, 'follow-up')

    const refusals = [
      [{ ...stream, role: 'research' }, /role research/],
      [{ ...stream, sessionId: 'sess-b' }, /session sess-b/],
      [{ ...stream, model: 'another-model' }, /vendor-x\/another-model is not on the owner-approved allowlist/],
      [{ ...stream, provider: 'other-vendor' }, /other-vendor\/pro-model is not on the owner-approved allowlist/],
    ]
    for (const [binding, pattern] of refusals) {
      const refused = consumeModelApprovalForStreamSync(binding, { env })
      assert.equal(refused.allowed, false, JSON.stringify(binding))
      assert.match(refused.reason, pattern)
    }
  })

  it('refuses unactivated, revoked and expired grants and fails closed on a corrupt ledger', async () => {
    const env = ENV()
    const issued = issueModelApprovalGrantSync(BINDING, {
      reason: 'never activated', approvedBy: 'kflow', confirmations: 3, taskTier: 'hard',
      inputPricePerMillion: 0.5, outputPricePerMillion: 0.5, env,
    })
    const stream = { provider: BINDING.provider, model: BINDING.model, role: BINDING.role, sessionId: BINDING.sessionId }
    const notActivated = consumeModelApprovalForStreamSync(stream, { env })
    assert.equal(notActivated.allowed, false)
    assert.match(notActivated.reason, /never activated/)

    const activated = activateModelApprovalGrantSync(issued.id, BINDING, { env })
    assert.equal(activated.ok, true)
    const revoked = revokeModelApprovalGrantSync(issued.id, 'test revoke', { env })
    assert.equal(revoked.ok, true)
    assert.equal(revoked.grant.status, 'revoked')
    const afterRevoke = consumeModelApprovalForStreamSync(stream, { env })
    assert.equal(afterRevoke.allowed, false)
    assert.match(afterRevoke.reason, /revoked/)

    const now = Date.now()
    const oldIssue = new Date(now - 31 * 60_000)
    const oldActivate = new Date(now - 30 * 60_000)
    const expiredBinding = { ...BINDING, sessionId: 'sess-expired' }
    issueActive(expiredBinding, { env, now: oldIssue, activate: { now: oldActivate } })
    const expired = consumeModelApprovalForStreamSync({ ...stream, sessionId: 'sess-expired' }, { env })
    assert.equal(expired.allowed, false)
    assert.match(expired.reason, /expired/)
    assert.equal(listModelApprovalGrants({ env }).find((item) => item.sessionId === 'sess-expired').status, 'expired')
    assert.equal(findValidModelApprovalSync(expiredBinding, { env }), null)

    const audit = await readAudit(env)
    assert.ok(audit.some((record) => record.type === 'grant-expired'))
    assert.ok(audit.some((record) => record.type === 'stream-refused' && /never activated/.test(record.reason)))
    assert.ok(audit.some((record) => record.type === 'stream-refused' && /revoked/.test(record.reason)))

    await fs.writeFile(path.join(root, MODEL_APPROVAL_LEDGER_FILENAME), '{not valid json', 'utf8')
    const corrupt = consumeModelApprovalForStreamSync(stream, { env })
    assert.equal(corrupt.allowed, false)
    assert.match(corrupt.reason, /ledger unavailable or corrupt/i)
  })
})

describe('host llm/stream model guard', () => {
  function makeGuard(sessions = new Map()) {
    const calls = { next: 0 }
    const logs = []
    const guard = createModelStreamGuard({
      getService: (name) => name === 'sessions' ? { get: (id) => sessions.get(id) } : undefined,
      env: ENV(),
      log: (line) => logs.push(line),
    })
    const next = () => { calls.next += 1; return 'STREAM' }
    return { guard, calls, logs, next }
  }

  it('allows only owner-approved allowlisted routes without any grant or session', async () => {
    const { guard, calls, next } = makeGuard()
    for (const [provider, model] of [
      ['opencode-go', 'beam-contributor'],
      ['opencode-go', 'iceman-contributor-free'],
      ['opencode-go', 'deepseek-v4.1-flash'],
      ['opencode-go', 'hy4-flash'],
    ]) {
      assert.equal(guard({ provider, model }, next), 'STREAM')
    }
    assert.equal(guard({ provider: 'opencode-go', model: 'beam-contributor', purpose: 'session-title' }, next), 'STREAM')
    assert.equal(calls.next, 5)
    assert.deepEqual(await readAudit(), [])
  })

  it('refuses excluded vendors unconditionally and fails closed for western vendors without a grant', async () => {
    const sessions = new Map([
      ['sess-a', { header: { agentPreset: 'kflow' } }],
    ])
    const { guard, calls, next } = makeGuard(sessions)
    const western = [
      ['anthropic', 'claude-haiku-5-5'],
      ['google', 'gemini-4-argon'],
      ['opencode-go', 'gpt-6-luna'],
      ['opencode-go', 'gemini-4-argon'],
    ]
    for (const [provider, model] of western) {
      assert.throws(
        () => guard({ provider, model, sessionId: 'sess-a' }, next),
        (error) => error.code === 'MODEL_POLICY_DENIED' && /not on the owner-approved allowlist|hard-task BYOK/.test(error.message),
      )
    }
    assert.throws(
      () => guard({ provider: 'opencode-zen-free', model: 'router-free', sessionId: 'sess-a' }, next),
      (error) => error.code === 'MODEL_POLICY_EXCLUDED' && /excluded from KFlow routing/.test(error.message),
    )
    assert.equal(calls.next, 0)
    const audit = await readAudit()
    assert.equal(audit.filter((record) => record.type === 'stream-refused').length, 5)
  })

  it('fails closed for non-allowlisted routes without a resolvable live session role and never auto-prompts', async () => {
    const sessions = new Map([
      ['sess-no-role', { header: {} }],
      ['sess-a', { header: { agentPreset: 'designer' } }],
    ])
    const { guard, calls, next } = makeGuard(sessions)
    for (const options of [
      { provider: 'vendor-x', model: 'pro-model' },
      { provider: 'vendor-x', model: 'pro-model', sessionId: 'sess-missing' },
      { provider: 'vendor-x', model: 'pro-model', sessionId: 'sess-no-role' },
      { provider: 'vendor-x', model: 'pro-model', purpose: 'session-title' },
    ]) {
      assert.throws(
        () => guard(options, next),
        (error) => error.code === 'MODEL_POLICY_DENIED' && /no resolvable live session\/role/.test(error.message),
      )
    }
    // Existing grant for a different session is never borrowed by an ungated stream.
    const grant = issueActive()
    assert.ok(grant.id)
    assert.throws(
      () => guard({ provider: 'vendor-x', model: 'pro-model', sessionId: 'sess-no-role' }, next),
      /no resolvable live session\/role/,
    )
    assert.equal(calls.next, 0)
  })

  it('consumes an activated grant on the first exact stream, allows exact follow-ups and refuses reuse', async () => {
    const sessions = new Map([
      ['sess-a', { header: { agentPreset: 'designer' } }],
      ['sess-b', { header: { agentPreset: 'designer' } }],
      ['sess-r', { header: { agentPreset: 'research' } }],
    ])
    const grant = issueActive()
    const { guard, calls, next, logs } = makeGuard(sessions)
    const exact = { provider: 'vendor-x', model: 'pro-model', sessionId: 'sess-a' }
    assert.equal(guard(exact, next), 'STREAM')
    assert.equal(guard(exact, next), 'STREAM')
    assert.equal(calls.next, 2)
    assert.equal(readModelApprovalLedger({ env: ENV() }).grants.find((item) => item.id === grant.id).status, 'consumed')

    for (const options of [
      { ...exact, sessionId: 'sess-b' },
      { ...exact, sessionId: 'sess-r' },
      { ...exact, model: 'other-model' },
      { ...exact, provider: 'other-vendor' },
    ]) {
      assert.throws(
        () => guard(options, next),
        (error) => error.code === 'MODEL_POLICY_DENIED' && /not on the owner-approved allowlist/.test(error.message),
      )
    }
    assert.equal(calls.next, 2)
    assert.ok(logs.some((line) => /allowed Leader-approved exception/.test(line)))
    const audit = await readAudit()
    assert.equal(audit.filter((record) => record.type === 'stream-allowed' && record.mode === 'activation-consumed').length, 1)
    assert.equal(audit.filter((record) => record.type === 'stream-allowed' && record.mode === 'follow-up').length, 1)
    assert.ok(audit.filter((record) => record.type === 'stream-refused').length >= 4)
  })

  it('refuses expired, unactivated, revoked and corrupt-ledger routes with next() never called', async () => {
    const sessions = new Map([
      ['sess-a', { header: { agentPreset: 'designer' } }],
      ['sess-expired', { header: { agentPreset: 'designer' } }],
    ])
    const { guard, calls, next } = makeGuard(sessions)
    const exact = { provider: 'vendor-x', model: 'pro-model', sessionId: 'sess-a' }

    const issued = issueModelApprovalGrantSync(BINDING, {
      reason: 'not activated yet', approvedBy: 'kflow', confirmations: 3, taskTier: 'hard',
      inputPricePerMillion: 0.5, outputPricePerMillion: 0.5, env: ENV(),
    })
    assert.throws(() => guard(exact, next), /never activated/)
    assert.equal(activateModelApprovalGrantSync(issued.id, BINDING, { env: ENV() }).ok, true)
    assert.equal(revokeModelApprovalGrantSync(issued.id, 'revoked in test', { env: ENV() }).ok, true)
    assert.throws(() => guard(exact, next), /revoked/)

    const now = Date.now()
    issueActive({ ...BINDING, sessionId: 'sess-expired' }, {
      env: ENV(),
      now: new Date(now - 31 * 60_000),
      activate: { now: new Date(now - 30 * 60_000) },
    })
    assert.throws(
      () => guard({ ...exact, sessionId: 'sess-expired' }, next),
      /expired/,
    )

    // A western route without a matching grant fails closed.
    assert.throws(
      () => guard({ provider: 'opencode-go', model: 'gemini-4-argon', sessionId: 'sess-a' }, next),
      (error) => error.code === 'MODEL_POLICY_DENIED',
    )
    assert.equal(calls.next, 0)

    await fs.writeFile(path.join(root, MODEL_APPROVAL_LEDGER_FILENAME), '{broken', 'utf8')
    assert.throws(() => guard(exact, next), /ledger unavailable or corrupt/)
    assert.equal(calls.next, 0)
  })
})

describe('dsh-session-bridge host guard registration', () => {
  it('registers tools and a prepended global llm/stream guard wired to live sessions and the shared ledger', () => {
    const registeredTools = []
    const listeners = []
    const sessions = new Map([['sess-a', { header: { agentPreset: 'designer' } }]])
    const ctx = {
      sessionController: {},
      tools: { register: (definition) => { registeredTools.push(definition); return () => {} } },
      get: (name) => {
        if (name === 'sessions') return { get: (id) => sessions.get(id) }
        if (name === 'logging') return { log: () => {} }
        return undefined
      },
      effect: (fn) => { fn() },
      on: (event, listener, options) => { listeners.push({ event, listener, options }) },
    }
    apply(ctx, {})
    assert.equal(registeredTools.length, 13)
    assert.equal(listeners.length, 1)
    assert.equal(listeners[0].event, 'llm/stream')
    assert.deepEqual(listeners[0].options, { global: true, prepend: true })

    const callListener = (options, next) => listeners[0].listener(options, next)
    assert.equal(callListener({ provider: 'opencode-go', model: 'deepseek-v4.1-flash', sessionId: 'sess-a' }, () => 'ALLOWLISTED'), 'ALLOWLISTED')
    setModelBudgetEntry('vendor-x', 'pro-model', { remainingUsd: 100, totalUsd: 100, env: ENV() })
    assert.throws(
      () => callListener({ provider: 'opencode-go', model: 'gemini-4-argon', sessionId: 'sess-a' }, () => 'SHOULD-NOT-RUN'),
      (error) => error.code === 'MODEL_POLICY_DENIED',
    )
    assert.throws(
      () => callListener({ provider: 'vendor-x', model: 'pro-model', sessionId: 'sess-a' }, () => 'SHOULD-NOT-RUN'),
      (error) => error.code === 'MODEL_POLICY_DENIED',
    )

    issueActive()
    let guarded = 0
    assert.equal(callListener({ provider: 'vendor-x', model: 'pro-model', sessionId: 'sess-a' }, () => { guarded += 1; return 'GRANTED' }), 'GRANTED')
    assert.equal(guarded, 1)
    assert.throws(
      () => callListener({ provider: 'vendor-x', model: 'pro-model', sessionId: 'sess-missing' }, () => 'SHOULD-NOT-RUN'),
      (error) => error.code === 'MODEL_POLICY_DENIED',
    )
  })
})


describe('budget-aware stream guard', () => {
  it('blocks allowlisted paid models when budget is unknown, stale or below the hard floor', async () => {
    const sessions = new Map([['sess-a', { header: { agentPreset: 'kflow' } }]])
    const calls = { next: 0 }
    const guard = createModelStreamGuard({
      getService: (name) => name === 'sessions' ? { get: (id) => sessions.get(id) } : undefined,
      env: ENV(),
      log: () => {},
    })
    const next = () => { calls.next += 1; return 'STREAM' }
    assert.equal(guard({ provider: 'opencode-go', model: 'deepseek-v4.1-flash', sessionId: 'sess-a' }, next), 'STREAM')
    setModelBudgetEntry('opencode-go', 'deepseek-v4.1-flash', { remainingUsd: 50, totalUsd: 100, env: ENV() })
    assert.throws(
      () => guard({ provider: 'opencode-go', model: 'deepseek-v4.1-flash', sessionId: 'sess-a' }, next),
      (error) => error.code === 'MODEL_POLICY_BUDGET' && /below hard minimum/.test(error.message),
    )
    await fs.writeFile(path.join(root, MODEL_BUDGET_LEDGER_FILENAME), '{broken', 'utf8')
    assert.throws(
      () => guard({ provider: 'opencode-go', model: 'deepseek-v4.1-flash', sessionId: 'sess-a' }, next),
      (error) => error.code === 'MODEL_POLICY_BUDGET' && /budget ledger unavailable or corrupt/.test(error.message),
    )
    assert.equal(calls.next, 1)
  })
})
