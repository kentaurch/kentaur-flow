import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, it } from 'node:test'

import { createToolDefinitions } from '../tools.js'
import { setModelBudgetEntry } from '../model-budget.js'

const tempDirs = []
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

function mockQuestions(handler) {
  const calls = []
  return {
    calls,
    async ask(request) {
      const questions = request.questions ?? []
      calls.push(request)
      return handler(request, questions, calls.length)
    },
  }
}

function makeBootstrapHarness({ answer, leaderCwd, preset = 'kflow' } = {}) {
  const created = []
  const createdCwds = []
  const renamed = []
  const selectedModels = []
  const agents = new Map()
  const workspacesByPath = new Map()
  const workspacesById = new Map()
  const workspaceCalls = { resolve: [], create: [], attach: [] }
  const makeWorkspace = (workspacePath) => {
    let sessionIds = []
    const entity = {
      id: `ws-${workspacesById.size + 1}`,
      path: workspacePath,
      title: path.basename(workspacePath),
      get sessionIds() { return sessionIds },
      async attachSession(sessionId) {
        workspaceCalls.attach.push({ workspaceId: entity.id, sessionId })
        if (!sessionIds.includes(sessionId)) sessionIds = [sessionId, ...sessionIds]
      },
    }
    workspacesById.set(entity.id, entity)
    return entity
  }
  const workspaceRegistry = {
    async resolveByPath(workspacePath) {
      workspaceCalls.resolve.push(workspacePath)
      return workspacesByPath.get(workspacePath)
    },
    async create(workspacePath) {
      workspaceCalls.create.push(workspacePath)
      const entity = makeWorkspace(workspacePath)
      workspacesByPath.set(workspacePath, entity)
      return entity
    },
  }
  const userQuestions = mockQuestions(answer ?? ((request) => {
    const item = request.questions[0]
    return { answers: [{ id: item.id, selected: [item.options[0].label] }] }
  }))
  const catalog = {
    default: { provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'default' },
    routableProviders: ['free', 'paid'],
    groups: [
      { id: 'free', name: 'Free Provider', models: [{ id: 'free-model', name: 'Free Model' }] },
      { id: 'paid', name: 'Paid Provider', models: [{ id: 'sub-model', name: 'Sub Model' }] },
      { id: 'expensive', name: 'Expensive Provider', models: [{ id: 'expensive-model', name: 'Expensive' }] },
      {
        id: 'opencode-go',
        name: 'OpenCode Go',
        models: [
          { id: 'beam-contributor', name: 'Beam Contributor' },
          { id: 'iceman-contributor-free', name: 'Iceman Contributor Free' },
          { id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
          { id: 'hy4-flash', name: 'Hy4 flash' },
          { id: 'gemini-4-argon', name: 'Gemini 4 Argon' },
        ],
      },
      { id: 'other', name: 'Other Provider', models: [{ id: 'other-free', name: 'Other Free' }] },
      { id: 'opencode-zen-free', name: 'OpenCode Zen Free', models: [{ id: 'router-free', name: 'Router Free' }] },
    ],
  }
  const sessionController = {
    list: async () => ({ items: [] }),
    create: async (request) => {
      if ('cwd' in request) throw new Error('DSH session.create must use workspaceId, not cwd, for workspace grouping')
      const workspace = workspacesById.get(request.workspaceId)
      if (!workspace) throw new Error(`unknown workspaceId ${request.workspaceId}`)
      const sessionId = `sess-${created.length + 1}`
      created.push(request)
      createdCwds.push(workspace.path)
      let current = { provider: 'opencode-go', model: 'deepseek-v4.1-flash' }
      agents.set(sessionId, {
        id: sessionId,
        session: { id: sessionId, header: { cwd: workspace.path, agentPreset: request.agentPreset } },
        ctx: {},
        model: {
          current: () => ({ ...current }),
          select: (selection) => { current = { ...selection }; selectedModels.push({ sessionId, selection }) },
        },
      })
      await workspace.attachSession(sessionId)
      return { sessionId, agentPreset: request.agentPreset }
    },
    rename: async (request) => {
      renamed.push(request)
      return { title: request.title }
    },
    resolveAgent: async (sessionId) => ({ agent: agents.get(sessionId) }),
    modelCatalog: async () => catalog,
  }
  const defaults = {}
  const makeAgent = (presetName) => ({
    id: 'sess-leader',
    session: {
      id: 'sess-leader',
      header: { cwd: leaderCwd, agentPreset: presetName },
      ...(presetName === 'kflow' ? { header: { cwd: leaderCwd, agentPreset: presetName, origin: 'human' } } : {}),
    },
    ctx: { __preset: presetName },
    model: { current: () => ({ provider: 'opencode-go', model: 'deepseek-v4.1-flash' }) },
  })
  const auditRoot = path.join(leaderCwd, '.kflow-runs-test')
  setModelBudgetEntry('opencode-go', 'deepseek-v4.1-flash', { remainingUsd: 100, totalUsd: 100, env: { ...process.env, DSH_KFLOW_RUNS_DIR: auditRoot } })
  setModelBudgetEntry('opencode-go', 'hy4-flash', { remainingUsd: 100, totalUsd: 100, env: { ...process.env, DSH_KFLOW_RUNS_DIR: auditRoot } })
  const deps = {
    sessionController,
    agentPresets: { composedPreset: (ctx) => ctx?.__preset },
    env: { ...process.env, DSH_KFLOW_RUNS_DIR: auditRoot },
    getService: (name) => {
      if (name === 'userQuestions') return userQuestions
      if (name === 'workspaceRegistry') return workspaceRegistry
      return undefined
    },
  }
  const tools = Object.fromEntries(createToolDefinitions(deps).map((tool) => [tool.name, tool]))
  return {
    tools,
    create: (input, exec) => tools.session_bridge_bootstrap_roles.execute(input, exec),
    execFor: (sessionId = 'sess-leader', callerPreset = preset) => {
      const agent = sessionId === 'sess-leader' ? makeAgent(callerPreset) : agents.get(sessionId)
      return { signal: new AbortController().signal, agent }
    },
    created, createdCwds, renamed, selectedModels, userQuestions, defaults, auditRoot,
    workspacesByPath, workspacesById, workspaceCalls,
  }
}

describe('session_bridge_bootstrap_roles', () => {
  it('requires Leader and an absolute Leader workspace', async () => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-bootstrap-'))
    tempDirs.push(cwd)
    const h = makeBootstrapHarness({ leaderCwd: cwd, preset: 'orchestrator' })
    const roles = [{ agentPreset: 'orchestrator', modelCandidates: [{ provider: 'opencode-go', model: 'beam-contributor' }] }]
    await assert.rejects(
      h.create({ mode: 'automatic', roles }, h.execFor()),
      /requires Leader \(kflow\)/,
    )
    const leader = makeBootstrapHarness({ leaderCwd: cwd })
    await assert.rejects(
      leader.create({ mode: 'automatic', cwd: '/tmp/outside-kflow', roles: [{ agentPreset: 'orchestrator', modelCandidates: [{ provider: 'opencode-go', model: 'beam-contributor' }] }] }, leader.execFor()),
      /must use the Leader current workspace/,
    )
  })

  it('asks auto vs manual, canonicalizes the Leader title and returns no sessions in manual mode', async () => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-bootstrap-'))
    tempDirs.push(cwd)
    await fs.writeFile(path.join(cwd, '.kentaur-flow.json'), JSON.stringify({ projectCode: 'KT' }))
    const h = makeBootstrapHarness({
      leaderCwd: cwd,
      answer: (request) => {
        const q = request.questions[0]
        return { answers: [{ id: q.id, selected: [q.options[1].label] }] }
      },
    })
    const result = await h.create({
      mode: 'ask',
      roles: [{ agentPreset: 'orchestrator', modelCandidates: [{ provider: 'opencode-go', model: 'beam-contributor', qualityScore: 80, sourceUrl: 'https://artificialanalysis.ai/' }] }],
    }, h.execFor())
    assert.equal(result.mode, 'manual')
    assert.equal(result.approved, false)
    assert.deepEqual(result.sessions, [])
    assert.equal(result.leaderTitle, 'DSH - KT: Leader')
    assert.equal(result.workspaceId, null)
    assert.equal(result.workspacePath, null)
    assert.deepEqual(h.renamed, [{ sessionId: 'sess-leader', title: 'DSH - KT: Leader' }])
    assert.equal(h.created.length, 0)
    assert.equal(h.userQuestions.calls.length, 1)
    assert.equal(h.userQuestions.calls[0].questions[0].options.length, 2)
    assert.match(result.instructions, /Leader session title set to "DSH - KT: Leader"/)
    assert.match(result.instructions, /No sessions were created/)
  })

  it('creates the roster under the Leader workspace after one batch approval card', async () => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-bootstrap-'))
    tempDirs.push(cwd)
    await fs.writeFile(path.join(cwd, '.kentaur-flow.json'), JSON.stringify({ projectCode: 'KT' }))
    const h = makeBootstrapHarness({
      leaderCwd: cwd,
      answer: (request) => {
        const q = request.questions[0]
        if (q.id === 'bootstrap-session-mode') return { answers: [{ id: q.id, selected: [q.options[0].label] }] }
        return { answers: [{ id: q.id, selected: ['Approve'] }] }
      },
    })
    const result = await h.create({
      mode: 'ask',
      roles: [
        {
          agentPreset: 'orchestrator',
          modelCandidates: [
            { provider: 'paid', model: 'sub-model', inputPricePerMillion: 0.5, outputPricePerMillion: 0.5 },
            { provider: 'opencode-go', model: 'beam-contributor', qualityScore: 80, sourceUrl: 'https://artificialanalysis.ai/' },
          ],
        },
        {
          agentPreset: 'cybersecurity',
          modelCandidates: [{ provider: 'opencode-go', model: 'deepseek-v4.1-flash', sourceUrl: 'https://openrouter.ai/models/deepseek-v4.1-flash' }],
        },
      ],
    }, h.execFor())
    assert.equal(result.mode, 'automatic')
    assert.equal(result.approved, true)
    assert.equal(result.projectCode, 'KT')
    assert.equal(result.leaderTitle, 'DSH - KT: Leader')
    assert.equal(result.workspaceId, 'ws-1')
    assert.equal(result.workspacePath, cwd)
    assert.equal(result.workspaceTitle, path.basename(cwd))
    assert.equal(result.workspaceCreated, true)
    assert.equal(result.sessions.length, 2)
    assert.equal(result.sessions[0].title, 'DSH - KT: Coordinator')
    assert.equal(result.sessions[0].model, 'beam-contributor')
    assert.equal(result.sessions[0].tier, 'free')
    assert.equal(result.sessions[1].title, 'DSH - KT: Pentester')
    assert.equal(result.sessions[1].tier, 'low-cost')
    assert.deepEqual(h.created.map((item) => item.agentPreset), ['orchestrator', 'cybersecurity'])
    assert.equal(h.created.every((item) => item.workspaceId === 'ws-1' && !('cwd' in item)), true)
    assert.deepEqual(h.createdCwds, [cwd, cwd])
    assert.deepEqual(h.workspacesByPath.get(cwd).sessionIds, ['sess-2', 'sess-1'])
    assert.deepEqual(h.renamed, [
      { sessionId: 'sess-leader', title: 'DSH - KT: Leader' },
      { sessionId: 'sess-1', title: 'DSH - KT: Coordinator' },
      { sessionId: 'sess-2', title: 'DSH - KT: Pentester' },
    ])
    assert.equal(h.selectedModels.length, 2)
    assert.equal(result.modelAudit.recorded, true)
    assert.match(result.modelAudit.path, /model-routing-audit\.jsonl$/)
    assert.match(result.modelAudit.evidencePath, /model-routing-evidence\.json$/)
    const auditLines = (await fs.readFile(result.modelAudit.path, 'utf8')).trim().split('\n').map((line) => JSON.parse(line))
    assert.equal(auditLines.length, 2)
    assert.equal(auditLines[0].actor, 'kflow')
    assert.equal(auditLines[0].source, 'bootstrap')
    assert.equal(auditLines[0].targetRole, 'orchestrator')
    assert.equal(auditLines[0].tier, 'free')
    assert.equal(auditLines[0].benchmarkEvidence.length, 1)
    assert.match(auditLines[0].benchmarkEvidence[0].sourceUrl, /artificialanalysis\.ai|openrouter\.ai/)
    const evidenceCache = JSON.parse(await fs.readFile(result.modelAudit.evidencePath, 'utf8'))
    assert.equal(Object.keys(evidenceCache.models).length, 2)
    assert.equal(h.userQuestions.calls.length, 2, 'one mode card + one batch roster approval card')
    assert.match(h.userQuestions.calls[1].questions[0].question, /DSH - KT: Coordinator/)
    assert.match(h.userQuestions.calls[1].questions[0].question, /Leader session title: DSH - KT: Leader/)
    assert.match(h.userQuestions.calls[1].questions[0].question, /default-deny owner-approved allowlist/)
  })

  it('infers a project code from the workspace name and shows it in the batch approval card', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-bootstrap-'))
    tempDirs.push(parent)
    const cwd = path.join(parent, 'kentaursoft-01')
    await fs.mkdir(cwd)
    const h = makeBootstrapHarness({ leaderCwd: cwd })
    const result = await h.create({
      mode: 'automatic',
      roles: [{ agentPreset: 'orchestrator', modelCandidates: [{ provider: 'opencode-go', model: 'beam-contributor', qualityScore: 80, sourceUrl: 'https://artificialanalysis.ai/' }] }],
    }, h.execFor())
    assert.equal(result.projectCode, 'KE01')
    assert.equal(result.projectCodeSource, 'inferred')
    assert.equal(result.leaderTitle, 'DSH - KE01: Leader')
    assert.deepEqual(h.renamed[0], { sessionId: 'sess-leader', title: 'DSH - KE01: Leader' })
    assert.equal(result.sessions[0].title, 'DSH - KE01: Coordinator')
    assert.equal(h.userQuestions.calls.length, 1)
    assert.match(h.userQuestions.calls[0].questions[0].question, /Project code: KE01 \(inferred\)/)
  })

  it('returns pending automatic-mode instructions when no role candidates are supplied yet', async () => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-bootstrap-'))
    tempDirs.push(cwd)
    await fs.writeFile(path.join(cwd, '.kentaur-flow.json'), JSON.stringify({ projectCode: 'KT' }))
    const h = makeBootstrapHarness({ leaderCwd: cwd })
    const result = await h.create({ mode: 'ask' }, h.execFor())
    assert.equal(result.mode, 'automatic')
    assert.equal(result.approved, false)
    assert.deepEqual(result.sessions, [])
    assert.equal(result.projectCodeSource, '.kentaur-flow.json')
    assert.equal(result.leaderTitle, 'DSH - KT: Leader')
    assert.deepEqual(h.renamed, [{ sessionId: 'sess-leader', title: 'DSH - KT: Leader' }])
    assert.match(result.instructions, /Leader session title set to "DSH - KT: Leader"/)
    assert.match(result.instructions, /Automatic provisioning selected/)
    assert.match(result.instructions, /default-deny allowlist|owner-approved allowlisted/)
    assert.equal(h.userQuestions.calls.length, 1)
    assert.equal(h.created.length, 0)
  })

  it('refuses non-allowlisted, banned, excluded and Tester roster entries and applies nothing without approval', async () => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-bootstrap-'))
    tempDirs.push(cwd)
    await fs.writeFile(path.join(cwd, '.kentaur-flow.json'), JSON.stringify({ projectCode: 'KT' }))
    const h = makeBootstrapHarness({ leaderCwd: cwd })
    await assert.rejects(
      h.create({ mode: 'automatic', roles: [{ agentPreset: 'egm', modelCandidates: [{ provider: 'expensive', model: 'expensive-model', inputPricePerMillion: 2, outputPricePerMillion: 2 }] }] }, h.execFor()),
      /default-deny allowlist policy.*not on the owner-approved allowlist/,
    )
    await assert.rejects(
      h.create({ mode: 'automatic', roles: [{ agentPreset: 'egm', modelCandidates: [{ provider: 'opencode-go', model: 'gemini-4-argon' }] }] }, h.execFor()),
      /banned by default|hard-task BYOK exception/,
    )
    await assert.rejects(
      h.create({ mode: 'automatic', roles: [{ agentPreset: 'egm', modelCandidates: [{ provider: 'opencode-zen-free', model: 'router-free' }] }] }, h.execFor()),
      /excluded from KFlow routing/,
    )
    await assert.rejects(
      h.create({ mode: 'automatic', roles: [{ agentPreset: 'tester', modelCandidates: [{ provider: 'opencode-go', model: 'beam-contributor' }] }] }, h.execFor()),
      /Tester is a QA-only subagent/,
    )
    const rejecting = makeBootstrapHarness({
      leaderCwd: cwd,
      answer: (request) => {
        const q = request.questions[0]
        const selected = q.id === 'bootstrap-session-mode' ? q.options[0].label : 'Reject'
        return { answers: [{ id: q.id, selected: [selected] }] }
      },
    })
    await assert.rejects(
      rejecting.create({ mode: 'automatic', roles: [{ agentPreset: 'egm', modelCandidates: [{ provider: 'opencode-go', model: 'beam-contributor', qualityScore: 80, sourceUrl: 'https://artificialanalysis.ai/' }] }] }, rejecting.execFor()),
      /did not select exact "Approve"/,
    )
    assert.equal(rejecting.created.length, 0)
    assert.deepEqual(rejecting.renamed, [{ sessionId: 'sess-leader', title: 'DSH - KT: Leader' }])
  })

  it('prefers allowlisted zero-cost models, refuses excluded/banned/non-allowlisted routes and requires cited evidence', async () => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-bootstrap-'))
    tempDirs.push(cwd)
    await fs.writeFile(path.join(cwd, '.kentaur-flow.json'), JSON.stringify({ projectCode: 'KT' }))
    const h = makeBootstrapHarness({ leaderCwd: cwd })
    const result = await h.create({
      mode: 'automatic',
      roles: [{
        agentPreset: 'orchestrator',
        modelCandidates: [
          { provider: 'opencode-zen-free', model: 'router-free', sourceUrl: 'https://opencode.ai/docs/' },
          { provider: 'other', model: 'other-free', sourceUrl: 'https://artificialanalysis.ai/' },
          { provider: 'opencode-go', model: 'beam-contributor', qualityScore: 80, sourceUrl: 'https://opencode.ai/docs/models/' },
        ],
      }],
    }, h.execFor())
    assert.equal(result.sessions[0].provider, 'opencode-go')
    assert.equal(result.sessions[0].model, 'beam-contributor')
    assert.equal(result.sessions[0].tier, 'free')
    assert.match(result.sessions[0].policyReason, /owner-approved allowlisted free model/)
    assert.equal(h.selectedModels[0].selection.provider, 'opencode-go')

    const missingEvidence = makeBootstrapHarness({ leaderCwd: cwd })
    await assert.rejects(
      missingEvidence.create({
        mode: 'automatic',
        roles: [{ agentPreset: 'orchestrator', modelCandidates: [{ provider: 'opencode-go', model: 'beam-contributor', qualityScore: 80 }] }],
      }, missingEvidence.execFor()),
      /requires cited benchmarkEvidence or a trusted sourceUrl/,
    )
    assert.equal(missingEvidence.created.length, 0)

    const untrustedEvidence = makeBootstrapHarness({ leaderCwd: cwd })
    await assert.rejects(
      untrustedEvidence.create({
        mode: 'automatic',
        roles: [{ agentPreset: 'orchestrator', modelCandidates: [{ provider: 'opencode-go', model: 'beam-contributor', qualityScore: 80, sourceUrl: 'https://untrusted.example/model' }] }],
      }, untrustedEvidence.execFor()),
      /not a trusted benchmark source/,
    )
    assert.equal(untrustedEvidence.created.length, 0)

    const excludedOnly = makeBootstrapHarness({ leaderCwd: cwd })
    await assert.rejects(
      excludedOnly.create({
        mode: 'automatic',
        roles: [{ agentPreset: 'orchestrator', modelCandidates: [{ provider: 'opencode-zen-free', model: 'router-free', sourceUrl: 'https://opencode.ai/docs/' }] }],
      }, excludedOnly.execFor()),
      /excluded from KFlow routing/,
    )
    assert.equal(excludedOnly.created.length, 0)
  })
})
