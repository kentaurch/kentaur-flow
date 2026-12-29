import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, it } from 'node:test'

import { createToolDefinitions } from '../tools.js'

const tempDirs = []
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

function rowFor({ sessionId, title, preset, permission, cwd, provider, model, reasoningEffort = 'default' }) {
  return {
    sessionId,
    updatedAt: 200,
    running: false,
    agentAvailable: true,
    blank: false,
    cwd,
    projections: {
      kind: 'sequenced',
      asOfSeq: 5,
      values: {
        title,
        agentPreset: preset,
        permissions: { currentValue: permission },
        modelSelection: {
          lastUsed: { provider, model, reasoningEffort },
          next: { provider, model, reasoningEffort },
        },
      },
    },
  }
}

async function makeHarness({ rows, workspaceRegistry, workspaceRegistryFactory, harnesses, auditHome } = {}) {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-verify-'))
  tempDirs.push(cwd)
  const home = auditHome ?? await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-audit-'))
  if (auditHome === undefined) tempDirs.push(home)
  const auditPath = path.join(home, 'kflow-runs', 'role-verification-audit.jsonl')
  const state = rows.map((item) => ({ ...item, cwd: item.cwd ?? cwd }))
  const calls = { rename: [], archive: [] }
  const sessionController = {
    list: async () => ({ items: state }),
    state: async () => ({ cursor: 5, active: false, running: false, queue: null, pendingInput: [] }),
    rename: async (request) => {
      calls.rename.push(request)
      const found = state.find((item) => item.sessionId === request.sessionId)
      if (found) found.projections.values.title = request.title
      return { title: request.title, seq: 6 }
    },
    resolveAgent: async () => ({ agent: undefined }),
    modelCatalog: async () => ({ groups: [] }),
  }
  const registry = workspaceRegistryFactory
    ? workspaceRegistryFactory({ cwd, calls })
    : (workspaceRegistry ?? {
        archiveSession: async (sessionId, options) => {
          calls.archive.push({ sessionId, options })
        },
      })
  const tools = Object.fromEntries(createToolDefinitions({
    sessionController,
    agentPresets: { composedPreset: (ctx) => ctx?.__preset },
    getService: (name) => {
      if (name === 'workspaceRegistry') return registry
      return undefined
    },
    env: { ...process.env, DSH_HOME: home },
    harnesses,
  }).map((tool) => [tool.name, tool]))
  const leaderExec = {
    signal: new AbortController().signal,
    agent: {
      id: 'sess-leader',
      session: { id: 'sess-leader', header: { cwd, agentPreset: 'kflow' } },
      ctx: { __preset: 'kflow' },
    },
  }
  return { cwd, tools, calls, leaderExec, state, auditPath }
}

describe('session_bridge_verify_roles', () => {
  it('verifies matching role sessions and quarantines current-roster mismatches by rename-to-dot plus archive', async () => {
    const h = await makeHarness({ rows: [] })
    const coordinator = rowFor({ sessionId: 'sess-coord', title: 'DSH - KT: Coordinator', preset: 'orchestrator', permission: 'read-only', cwd: h.cwd, provider: 'opencode-go', model: 'beam-contributor' })
    const badDesigner = rowFor({ sessionId: 'sess-bad', title: 'DSH - KT: Designer', preset: 'egm', permission: 'danger-full-access', cwd: '/wrong/folder', provider: 'old', model: 'old-model' })
    h.state.push(coordinator, badDesigner)
    const result = await h.tools.session_bridge_verify_roles.execute({
      cwd: h.cwd,
      projectCode: 'KT',
      roles: [
        { agentPreset: 'orchestrator', sessionId: 'sess-coord', provider: 'opencode-go', model: 'beam-contributor' },
        { agentPreset: 'designer', sessionId: 'sess-bad', provider: 'opencode-go', model: 'beam-contributor' },
      ],
    }, h.leaderExec)
    assert.equal(result.ok, false)
    assert.equal(result.allVerified, false)
    assert.equal(result.verifiedCount, 1)
    assert.equal(result.quarantinedCount, 1)
    assert.equal(result.failedCount, 0)
    const good = result.results.find((item) => item.sessionId === 'sess-coord')
    assert.equal(good.status, 'verified')
    assert.equal(good.ok, true)
    assert.deepEqual(good.mismatches, [])
    const bad = result.results.find((item) => item.sessionId === 'sess-bad')
    assert.equal(bad.status, 'quarantined')
    assert.equal(bad.ok, false)
    assert.equal(bad.renamedToDot, true)
    assert.equal(bad.archived, true)
    assert.equal(bad.archiveSupported, true)
    assert.ok(bad.mismatches.some((item) => /preset mismatch/.test(item)))
    assert.ok(bad.mismatches.some((item) => /cwd mismatch/.test(item)))
    assert.ok(bad.mismatches.some((item) => /permission mismatch/.test(item)))
    assert.ok(bad.mismatches.some((item) => /provider mismatch/.test(item)))
    assert.ok(bad.mismatches.some((item) => /model mismatch/.test(item)))
    assert.ok(bad.mismatches.some((item) => /model policy violation: old\/old-model is not on the owner-approved allowlist/.test(item)))
    assert.deepEqual(h.calls.rename, [{ sessionId: 'sess-bad', title: '.' }])
    assert.deepEqual(h.calls.archive, [{ sessionId: 'sess-bad', options: { stopActivity: true } }])
    assert.equal(h.state.find((item) => item.sessionId === 'sess-bad').projections.values.title, '.')
    assert.equal(result.audit.recorded, true)
    assert.equal(result.audit.path, h.auditPath)
    assert.equal(result.audit.error, null)
    const ledger = await fs.readFile(h.auditPath, 'utf8')
    const records = ledger.trim().split('\n').map((line) => JSON.parse(line))
    assert.equal(records.length, 1)
    assert.equal(records[0].type, 'role-session-verification')
    assert.equal(records[0].callerSessionId, 'sess-leader')
    assert.equal(records[0].quarantinedCount, 1)
    assert.equal(records[0].results.find((item) => item.sessionId === 'sess-bad').archived, true)
    assert.deepEqual(records[0].results.find((item) => item.sessionId === 'sess-bad').mismatches.length, 6)
  })

  it('reports check-only mismatches without quarantining, rejects Leader self and non-Leader callers, and flags missing sessions', async () => {
    const h = await makeHarness({ rows: [] })
    const wrongTitle = rowFor({ sessionId: 'sess-coord', title: 'Wrong title', preset: 'orchestrator', permission: 'read-only', cwd: h.cwd, provider: 'opencode-go', model: 'beam-contributor' })
    h.state.push(wrongTitle)
    const checkOnly = await h.tools.session_bridge_verify_roles.execute({
      cwd: h.cwd,
      projectCode: 'KT',
      quarantineMismatches: false,
      roles: [{ agentPreset: 'orchestrator', sessionId: 'sess-coord', provider: 'opencode-go', model: 'beam-contributor' }],
    }, h.leaderExec)
    assert.equal(checkOnly.allVerified, false)
    assert.equal(checkOnly.results[0].status, 'mismatch')
    assert.ok(checkOnly.results[0].mismatches.some((item) => /title mismatch/.test(item)))
    assert.equal(h.calls.rename.length, 0)
    assert.equal(h.calls.archive.length, 0)

    const missing = await h.tools.session_bridge_verify_roles.execute({
      cwd: h.cwd,
      roles: [{ agentPreset: 'egm', sessionId: 'sess-missing', provider: 'opencode-go', model: 'beam-contributor' }],
    }, h.leaderExec)
    assert.equal(missing.results[0].status, 'not-found')
    assert.equal(missing.failedCount, 1)
    assert.match(missing.projectCode, /^[A-Z][A-Z0-9]{1,7}$/)
    assert.equal(missing.audit.recorded, true)

    await assert.rejects(
      h.tools.session_bridge_verify_roles.execute({
        cwd: h.cwd,
        roles: [{ agentPreset: 'orchestrator', sessionId: 'sess-leader' }],
      }, h.leaderExec),
      /Leader session .* cannot be verified or quarantined/,
    )
    await assert.rejects(
      h.tools.session_bridge_verify_roles.execute({
        cwd: h.cwd,
        roles: [{ agentPreset: 'kflow', sessionId: 'sess-other-leader' }],
      }, h.leaderExec),
      /Leader \(kflow\) is not a role-session roster entry/,
    )
    const coordinatorExec = {
      ...h.leaderExec,
      agent: { ...h.leaderExec.agent, id: 'sess-other', session: { id: 'sess-other', header: { cwd: h.cwd, agentPreset: 'orchestrator' } }, ctx: { __preset: 'orchestrator' } },
    }
    await assert.rejects(
      h.tools.session_bridge_verify_roles.execute({
        cwd: h.cwd,
        roles: [{ agentPreset: 'orchestrator', sessionId: 'sess-coord' }],
      }, coordinatorExec),
      /requires Leader \(kflow\)/,
    )
  })

  it('attaches an ungrouped current-roster session to the matching DSH workspace and audits the repair', async () => {
    const workspaceState = { sessionIds: [], attach: [] }
    const h = await makeHarness({
      rows: [],
      workspaceRegistryFactory: ({ cwd }) => {
        const workspace = {
          id: 'ws-ke01',
          path: cwd,
          title: 'kentaursoft-01',
          get sessionIds() { return workspaceState.sessionIds },
          async attachSession(sessionId) {
            workspaceState.attach.push(sessionId)
            if (!workspaceState.sessionIds.includes(sessionId)) {
              workspaceState.sessionIds = [sessionId, ...workspaceState.sessionIds]
            }
          },
        }
        return {
          resolveByPath: async (candidate) => candidate === cwd ? workspace : undefined,
          create: async () => { throw new Error('should reuse existing workspace') },
          archiveSession: async () => {},
        }
      },
    })
    h.state.push(rowFor({ sessionId: 'sess-coord', title: 'DSH - KE01: Coordinator', preset: 'orchestrator', permission: 'read-only', cwd: h.cwd, provider: 'opencode-go', model: 'beam-contributor' }))
    const result = await h.tools.session_bridge_verify_roles.execute({
      cwd: h.cwd,
      projectCode: 'KE01',
      roles: [{ agentPreset: 'orchestrator', sessionId: 'sess-coord', provider: 'opencode-go', model: 'beam-contributor' }],
    }, h.leaderExec)
    assert.equal(result.allVerified, true)
    assert.equal(result.results[0].status, 'verified')
    assert.deepEqual(result.results[0].workspace, {
      workspaceId: 'ws-ke01',
      workspacePath: h.cwd,
      workspaceTitle: 'kentaursoft-01',
      registered: true,
      attached: true,
      repaired: true,
      created: false,
      error: null,
    })
    assert.deepEqual(workspaceState.attach, ['sess-coord'])
    const ledger = await fs.readFile(h.auditPath, 'utf8')
    const record = JSON.parse(ledger.trim())
    assert.equal(record.results[0].workspace.workspaceId, 'ws-ke01')
    assert.equal(record.results[0].workspace.repaired, true)
  })

  it('auto-creates a missing DSH workspace during verification repair and reports it in check-only mode as a mismatch', async () => {
    let created = 0
    const createdState = { sessionIds: [] }
    const h = await makeHarness({
      rows: [],
      workspaceRegistryFactory: ({ cwd }) => {
        const createdWorkspace = {
          id: 'ws-new',
          path: cwd,
          title: 'project',
          get sessionIds() { return createdState.sessionIds },
          async attachSession(sessionId) {
            if (!createdState.sessionIds.includes(sessionId)) createdState.sessionIds = [sessionId, ...createdState.sessionIds]
          },
        }
        return {
          resolveByPath: async () => undefined,
          create: async () => { created += 1; return createdWorkspace },
          archiveSession: async () => {},
        }
      },
    })
    h.state.push(rowFor({ sessionId: 'sess-coord', title: 'DSH - KE01: Coordinator', preset: 'orchestrator', permission: 'read-only', cwd: h.cwd, provider: 'opencode-go', model: 'beam-contributor' }))
    const checkOnly = await h.tools.session_bridge_verify_roles.execute({
      cwd: h.cwd,
      projectCode: 'KE01',
      quarantineMismatches: false,
      roles: [{ agentPreset: 'orchestrator', sessionId: 'sess-coord', provider: 'opencode-go', model: 'beam-contributor' }],
    }, h.leaderExec)
    assert.equal(checkOnly.allVerified, false)
    assert.equal(checkOnly.results[0].status, 'mismatch')
    assert.ok(checkOnly.results[0].mismatches.some((item) => /workspace grouping mismatch/.test(item)))
    assert.equal(created, 0)

    const repaired = await h.tools.session_bridge_verify_roles.execute({
      cwd: h.cwd,
      projectCode: 'KE01',
      roles: [{ agentPreset: 'orchestrator', sessionId: 'sess-coord', provider: 'opencode-go', model: 'beam-contributor' }],
    }, h.leaderExec)
    assert.equal(repaired.allVerified, true)
    assert.equal(created, 1)
    assert.deepEqual(repaired.results[0].workspace, {
      workspaceId: 'ws-new',
      workspacePath: h.cwd,
      workspaceTitle: 'project',
      registered: true,
      attached: true,
      repaired: true,
      created: true,
      error: null,
    })
  })

  it('reports audit ledger write failure honestly without hiding verification results', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-audit-blocked-'))
    tempDirs.push(tmp)
    const blocker = path.join(tmp, 'file-not-dir')
    await fs.writeFile(blocker, 'x')
    const h = await makeHarness({ rows: [], auditHome: blocker })
    h.state.push(rowFor({ sessionId: 'sess-coord', title: 'DSH - KT: Coordinator', preset: 'orchestrator', permission: 'read-only', cwd: h.cwd, provider: 'opencode-go', model: 'beam-contributor' }))
    const result = await h.tools.session_bridge_verify_roles.execute({
      cwd: h.cwd,
      projectCode: 'KT',
      roles: [{ agentPreset: 'orchestrator', sessionId: 'sess-coord', provider: 'opencode-go', model: 'beam-contributor' }],
    }, h.leaderExec)
    assert.equal(result.allVerified, true)
    assert.equal(result.audit.recorded, false)
    assert.equal(result.audit.path, '')
    assert.match(result.audit.error, /Role audit ledger adapter error/)
  })

  it('refuses excluded provider expectations and flags an excluded provider session as a policy mismatch', async () => {
    const h = await makeHarness({ rows: [] })
    h.state.push(rowFor({
      sessionId: 'sess-coord', title: 'DSH - KT: Coordinator', preset: 'orchestrator', permission: 'read-only',
      cwd: h.cwd, provider: 'opencode-zen-free', model: 'router-free',
    }))
    await assert.rejects(
      h.tools.session_bridge_verify_roles.execute({
        cwd: h.cwd,
        projectCode: 'KT',
        quarantineMismatches: false,
        roles: [{ agentPreset: 'orchestrator', sessionId: 'sess-coord', provider: 'opencode-zen-free', model: 'router-free' }],
      }, h.leaderExec),
      /excluded from KFlow routing/,
    )
    const checked = await h.tools.session_bridge_verify_roles.execute({
      cwd: h.cwd,
      projectCode: 'KT',
      quarantineMismatches: false,
      roles: [{ agentPreset: 'orchestrator', sessionId: 'sess-coord' }],
    }, h.leaderExec)
    assert.equal(checked.allVerified, false)
    assert.ok(checked.results[0].mismatches.some((item) => /provider policy violation: opencode-zen-free is excluded/.test(item)))
  })

  it('falls back to rename-to-dot and reports archive limitation on adapters without archiveSession', async () => {
    const h = await makeHarness({ rows: [] })
    const openhandsRows = [rowFor({ sessionId: 'ohd-bad', title: 'OHD - KT: Designer', preset: 'egm', permission: 'read-only', cwd: h.cwd, provider: 'opencode-go', model: 'beam-contributor' })]
    const renamed = []
    const fakeAdapter = {
      id: 'openhands',
      code: 'OHD',
      label: 'OpenHands',
      capabilities: {},
      availability: () => ({ available: true, reason: null }),
      list: async () => ({ items: openhandsRows }),
      state: async () => ({ cursor: 1, active: false, running: false, queue: null, pendingInput: [] }),
      rename: async (request) => {
        renamed.push(request)
        return { title: request.title, seq: 2 }
      },
      prompt: async () => ({ accepted: true }),
      wait: async () => ({ reason: 'idle', state: {}, assistantMessages: [] }),
      events: async () => ({ records: [], hasMore: false, cursor: 0 }),
      modelCatalog: async () => ({ groups: [] }),
    }
    const h2 = await makeHarness({ rows: [], harnesses: { openhands: fakeAdapter } })
    const result = await h2.tools.session_bridge_verify_roles.execute({
      harness: 'openhands',
      cwd: h.cwd,
      roles: [{ agentPreset: 'designer', sessionId: 'ohd-bad', provider: 'opencode-go', model: 'beam-contributor' }],
    }, h2.leaderExec)
    assert.equal(result.allVerified, false)
    assert.equal(result.quarantinedCount, 1)
    assert.deepEqual(renamed, [{ sessionId: 'ohd-bad', title: '.' }])
    const row = result.results[0]
    assert.equal(row.status, 'quarantined')
    assert.equal(row.renamedToDot, true)
    assert.equal(row.archived, false)
    assert.equal(row.archiveSupported, false)
    assert.match(row.quarantineError, /archive not supported by adapter/)
  })
})
