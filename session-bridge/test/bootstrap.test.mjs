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
  const renamed = []
  const selectedModels = []
  const agents = new Map()
  const userQuestions = mockQuestions(answer ?? ((request) => {
    const item = request.questions[0]
    return { answers: [{ id: item.id, selected: [item.options[0].label] }] }
  }))
  const catalog = {
    default: { provider: 'free', model: 'free-model', reasoningEffort: 'default' },
    routableProviders: ['free', 'paid'],
    groups: [
      { id: 'free', name: 'Free Provider', models: [{ id: 'free-model', name: 'Free Model' }] },
      { id: 'paid', name: 'Paid Provider', models: [{ id: 'sub-model', name: 'Sub Model' }] },
      { id: 'expensive', name: 'Expensive Provider', models: [{ id: 'expensive-model', name: 'Expensive' }] },
    ],
  }
  const sessionController = {
    list: async () => ({ items: [] }),
    create: async (request) => {
      const sessionId = `sess-${created.length + 1}`
      created.push(request)
      let current = { provider: 'free', model: 'free-model' }
      agents.set(sessionId, {
        id: sessionId,
        session: { id: sessionId, header: { cwd: leaderCwd, agentPreset: request.agentPreset } },
        ctx: {},
        model: {
          current: () => ({ ...current }),
          select: (selection) => { current = { ...selection }; selectedModels.push({ sessionId, selection }) },
        },
      })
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
    model: { current: () => ({ provider: 'free', model: 'free-model' }) },
  })
  const deps = {
    sessionController,
    agentPresets: { composedPreset: (ctx) => ctx?.__preset },
    getService: (name) => name === 'userQuestions' ? userQuestions : undefined,
  }
  const tools = Object.fromEntries(createToolDefinitions(deps).map((tool) => [tool.name, tool]))
  return {
    tools,
    create: (input, exec) => tools.session_bridge_bootstrap_roles.execute(input, exec),
    execFor: (sessionId = 'sess-leader', callerPreset = preset) => {
      const agent = sessionId === 'sess-leader' ? makeAgent(callerPreset) : agents.get(sessionId)
      return { signal: new AbortController().signal, agent }
    },
    created, renamed, selectedModels, userQuestions, defaults,
  }
}

describe('session_bridge_bootstrap_roles', () => {
  it('requires Leader and an absolute Leader workspace', async () => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-bootstrap-'))
    tempDirs.push(cwd)
    const h = makeBootstrapHarness({ leaderCwd: cwd, preset: 'orchestrator' })
    const roles = [{ agentPreset: 'orchestrator', modelCandidates: [{ provider: 'free', model: 'free-model', isFree: true }] }]
    await assert.rejects(
      h.create({ mode: 'automatic', roles }, h.execFor()),
      /requires Leader \(kflow\)/,
    )
    const leader = makeBootstrapHarness({ leaderCwd: cwd })
    await assert.rejects(
      leader.create({ mode: 'automatic', cwd: '/tmp/outside-kflow', roles: [{ agentPreset: 'orchestrator', modelCandidates: [{ provider: 'free', model: 'free-model', isFree: true }] }] }, leader.execFor()),
      /must use the Leader current workspace/,
    )
  })

  it('asks auto vs manual and returns no sessions in manual mode', async () => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-bootstrap-'))
    tempDirs.push(cwd)
    await fs.writeFile(path.join(cwd, '.kentaur-flow.json'), JSON.stringify({ projectCode: 'KT' }))
    const manualQuestions = mockQuestions((request) => ({
      answers: [{ id: request.questions[0].id, selected: [request.questions[0].options[1].label] }],
    }))
    const h = makeBootstrapHarness({ leaderCwd: cwd })
    // Swap the question service to pick manual mode.
    const tools = Object.fromEntries(createToolDefinitions({
      sessionController: {
        list: async () => ({ items: [] }),
        create: async () => { throw new Error('must not create') },
        rename: async () => { throw new Error('must not rename') },
        resolveAgent: async () => ({ agent: undefined }),
        modelCatalog: async () => ({ groups: [] }),
      },
      agentPresets: { composedPreset: (ctx) => ctx?.__preset },
      getService: (name) => name === 'userQuestions' ? manualQuestions : undefined,
    }).map((tool) => [tool.name, tool]))
    const exec = {
      signal: new AbortController().signal,
      agent: { id: 'sess-leader', session: { id: 'sess-leader', header: { cwd, agentPreset: 'kflow', origin: 'human' } }, ctx: { __preset: 'kflow' } },
    }
    const result = await tools.session_bridge_bootstrap_roles.execute({
      mode: 'ask',
      roles: [{ agentPreset: 'orchestrator', modelCandidates: [{ provider: 'free', model: 'free-model', isFree: true }] }],
    }, exec)
    assert.equal(result.mode, 'manual')
    assert.equal(result.approved, false)
    assert.deepEqual(result.sessions, [])
    assert.equal(manualQuestions.calls.length, 1)
    assert.equal(manualQuestions.calls[0].questions[0].options.length, 2)
    assert.match(result.instructions, /No sessions were created/)
    void h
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
            { provider: 'free', model: 'free-model', isFree: true, qualityScore: 80, sourceUrl: 'https://artificialanalysis.ai/' },
          ],
        },
        {
          agentPreset: 'cybersecurity',
          modelCandidates: [{ provider: 'paid', model: 'sub-model', subscriptionCovered: true, subscriptionPlan: 'Team plan' }],
        },
      ],
    }, h.execFor())
    assert.equal(result.mode, 'automatic')
    assert.equal(result.approved, true)
    assert.equal(result.projectCode, 'KT')
    assert.equal(result.sessions.length, 2)
    assert.equal(result.sessions[0].title, 'DSH - KT: Coordinator')
    assert.equal(result.sessions[0].model, 'free-model')
    assert.equal(result.sessions[0].tier, 'free')
    assert.equal(result.sessions[1].title, 'DSH - KT: Pentester')
    assert.equal(result.sessions[1].tier, 'subscription')
    assert.deepEqual(h.created.map((item) => item.agentPreset), ['orchestrator', 'cybersecurity'])
    assert.equal(h.created.every((item) => item.cwd === cwd), true)
    assert.equal(h.renamed.length, 2)
    assert.equal(h.selectedModels.length, 2)
    assert.equal(h.userQuestions.calls.length, 2, 'one mode card + one batch roster approval card')
    assert.match(h.userQuestions.calls[1].questions[0].question, /DSH - KT: Coordinator/)
    assert.match(h.userQuestions.calls[1].questions[0].question, /\$1 per million input AND output/)
  })

  it('infers a project code from the workspace name and shows it in the batch approval card', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-bootstrap-'))
    tempDirs.push(parent)
    const cwd = path.join(parent, 'kentaursoft-01')
    await fs.mkdir(cwd)
    const h = makeBootstrapHarness({ leaderCwd: cwd })
    const result = await h.create({
      mode: 'automatic',
      roles: [{ agentPreset: 'orchestrator', modelCandidates: [{ provider: 'free', model: 'free-model', isFree: true }] }],
    }, h.execFor())
    assert.equal(result.projectCode, 'KE01')
    assert.equal(result.projectCodeSource, 'inferred')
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
    assert.match(result.instructions, /Automatic provisioning selected/)
    assert.match(result.instructions, /free models first/)
    assert.equal(h.userQuestions.calls.length, 1)
    assert.equal(h.created.length, 0)
  })

  it('refuses over-cap, missing-pricing and Tester roster entries and applies nothing without approval', async () => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-bootstrap-'))
    tempDirs.push(cwd)
    await fs.writeFile(path.join(cwd, '.kentaur-flow.json'), JSON.stringify({ projectCode: 'KT' }))
    const h = makeBootstrapHarness({ leaderCwd: cwd })
    await assert.rejects(
      h.create({ mode: 'automatic', roles: [{ agentPreset: 'egm', modelCandidates: [{ provider: 'expensive', model: 'expensive-model', inputPricePerMillion: 2, outputPricePerMillion: 2 }] }] }, h.execFor()),
      /exceeds the \$1\/1M input\+output cap/,
    )
    await assert.rejects(
      h.create({ mode: 'automatic', roles: [{ agentPreset: 'egm', modelCandidates: [{ provider: 'paid', model: 'sub-model' }] }] }, h.execFor()),
      /pricing evidence missing/,
    )
    await assert.rejects(
      h.create({ mode: 'automatic', roles: [{ agentPreset: 'tester', modelCandidates: [{ provider: 'free', model: 'free-model', isFree: true }] }] }, h.execFor()),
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
      rejecting.create({ mode: 'automatic', roles: [{ agentPreset: 'egm', modelCandidates: [{ provider: 'free', model: 'free-model', isFree: true }] }] }, rejecting.execFor()),
      /did not select exact "Approve"/,
    )
    assert.equal(rejecting.created.length, 0)
  })
})
