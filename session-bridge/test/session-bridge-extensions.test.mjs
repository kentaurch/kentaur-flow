/**
 * Extension tests for dsh-session-bridge: verified list/inspect metadata,
 * session creation, self/manager rename and session-local model selection,
 * expected-role send guards, and redacted tool evidence.
 */

import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'

import {
  GUARD_DECISIONS,
  MANAGER_PRESETS,
  TOOL_NAMES,
  ToolInputError,
  bridgeErrorGuidance,
  containsSecretShape,
  createToolDefinitions,
  extractEvidenceRecord,
  formatModelSelection,
  redactSecrets,
} from '../tools.js'
import { listModelApprovalGrants } from '../model-approval-ledger.js'
import { setModelBudgetEntry } from '../model-budget.js'

const SELF_EXEC = { signal: new AbortController().signal, agent: { id: 'sess-self', session: { id: 'sess-self' }, ctx: {} } }
const MOCK_SECRET = ['sk', 'bridgeextensionsecret1234567890'].join('-')
const EVIDENCE = {
  sourceUrl: 'https://artificialanalysis.ai/models/test-model',
  checkedAt: '2026-12-20T00:00:00Z',
  summary: 'Benchmark and pricing snapshot for test routing.',
  scores: { coding: 82 },
}

let auditRoot
let previousAuditDir
beforeEach(async () => {
  previousAuditDir = process.env.DSH_KFLOW_RUNS_DIR
  auditRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-bridge-audit-'))
  process.env.DSH_KFLOW_RUNS_DIR = auditRoot
  const budgetEnv = { ...process.env, DSH_KFLOW_RUNS_DIR: auditRoot }
  for (const [provider, model] of [
    ['opencode-go', 'deepseek-v4.1-flash'], ['opencode-go', 'hy4-flash'], ['opencode-go', 'extra-model'],
    ['vendor-a', 'model-x'], ['vendor-a', 'model-y'],
  ]) {
    setModelBudgetEntry(provider, model, { remainingUsd: 100, totalUsd: 100, env: budgetEnv })
  }
})
afterEach(async () => {
  if (previousAuditDir === undefined) delete process.env.DSH_KFLOW_RUNS_DIR
  else process.env.DSH_KFLOW_RUNS_DIR = previousAuditDir
  await fs.rm(auditRoot, { recursive: true, force: true })
})

const DEFAULT_CATALOG = {
  default: { provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'max' },
  routableProviders: ['opencode-go', 'commandcode'],
  groups: [
    {
      id: 'opencode-go',
      name: 'OpenCode Go',
      models: [
        {
          id: 'deepseek-v4.1-flash',
          name: 'DeepSeek V4.1 Flash',
          reasoning: { efforts: [{ id: 'max', name: 'Max' }, { id: 'high', name: 'High' }], defaultEffort: 'max' },
        },
        { id: 'hy4-flash', name: 'HY4 Flash' },
        { id: 'beam-contributor', name: 'Beam Free' },
        { id: 'gemini-4-argon', name: 'Gemini 4 Argon' },
        { id: 'extra-model', name: 'Extra Non-Allowlisted Model' },
      ],
    },
    {
      id: 'commandcode',
      name: 'Command Code',
      models: [
        { id: 'cc-model', name: 'CC Model', reasoning: { efforts: [{ id: 'default', name: 'Default' }], defaultEffort: 'default' } },
      ],
    },
  ],
  failures: [{ id: 'broken', name: 'Broken Provider', message: 'HTTP 403' }],
}

function makeTools(overrides = {}) {
  const calls = {
    list: [], state: [], prompt: [], events: [], create: [], rename: [],
    selectModel: [], modelCatalog: [], resolveAgent: [], modelSelect: [],
  }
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
  const defaultAgent = (id) => {
    let current = { provider: 'opencode-go', model: 'old-model', reasoningEffort: 'high' }
    return {
      id,
      session: { id, header: { cwd: '/work/project' } },
      ctx: {},
      model: {
        current: () => ({ ...current }),
        select: (selection) => {
          calls.modelSelect.push({ sessionId: id, selection })
          current = { ...selection }
        },
      },
    }
  }
  const agentFor = overrides.agentFor ?? defaultAgent
  const getAgent = (id) => {
    if (!agents.has(id)) agents.set(id, agentFor(id, calls))
    return agents.get(id)
  }
  const sessionController = {
    list: async (request, signal) => {
      calls.list.push({ request, signal })
      return overrides.list ? overrides.list(request) : { items: [] }
    },
    state: async (request, signal) => {
      calls.state.push({ request, signal })
      return overrides.state
        ? overrides.state(request)
        : { cursor: 0, active: false, running: false, queue: null, pendingInput: [] }
    },
    prompt: async (request, signal) => {
      calls.prompt.push({ request, signal })
      if (overrides.promptError) throw overrides.promptError
      return overrides.prompt ? overrides.prompt(request) : { accepted: true }
    },
    events: async (request, signal) => {
      calls.events.push({ request, signal })
      return overrides.events ? overrides.events(request) : { records: [], hasMore: false, cursor: 0 }
    },
    create: async (request) => {
      calls.create.push(request)
      if (overrides.create) return overrides.create(request)
      if ('cwd' in request) throw new Error('DSH session.create must use workspaceId, not cwd')
      const workspace = workspacesById.get(request.workspaceId)
      if (!workspace) throw new Error(`unknown workspaceId ${request.workspaceId}`)
      const sessionId = 'sess-new'
      await workspace.attachSession(sessionId)
      return { sessionId, agentPreset: request.agentPreset }
    },
    rename: async (request) => {
      calls.rename.push(request)
      return overrides.rename ? overrides.rename(request) : { title: request.title, seq: 7 }
    },
    selectModel: async (request) => {
      calls.selectModel.push(request)
      return overrides.selectModel
        ? overrides.selectModel(request)
        : { selected: { provider: request.provider, model: request.model, ...(request.reasoningEffort ? { reasoningEffort: request.reasoningEffort } : {}) } }
    },
    modelCatalog: async () => {
      calls.modelCatalog.push(true)
      return overrides.modelCatalog ?? DEFAULT_CATALOG
    },
    resolveAgent: async (sessionId) => {
      calls.resolveAgent.push(sessionId)
      if (overrides.resolveAgent) return overrides.resolveAgent(sessionId, getAgent)
      return { agent: getAgent(sessionId) }
    },
  }
  const getService = (name) => {
    if (typeof overrides.getService === 'function') {
      const direct = overrides.getService(name)
      if (direct !== undefined) return direct
    }
    if (name === 'userQuestions') return overrides.userQuestions
    if (name === 'workspaceRegistry') return overrides.workspaceRegistry === null ? undefined : (overrides.workspaceRegistry ?? workspaceRegistry)
    return undefined
  }
  const tools = Object.fromEntries(
    createToolDefinitions({
      sessionController,
      agentPresets: overrides.agentPresets ?? { composedPreset: (ctx) => ctx?.__preset },
      llm: overrides.llm,
      getService,
      harnesses: overrides.harnesses,
      ...(overrides.env ? { env: overrides.env } : {}),
      log: () => {},
    }).map((definition) => [definition.name, definition]),
  )
  return { tools, calls, getAgent, workspacesByPath, workspacesById, workspaceCalls }
}

function execFor(sessionId = 'sess-self', preset) {
  return {
    signal: new AbortController().signal,
    agent: {
      id: sessionId,
      session: { id: sessionId, header: { cwd: '/work/project', ...(preset ? { agentPreset: preset } : {}) } },
      ctx: { __preset: preset },
    },
  }
}

function mockUserQuestions(answer = (request) => ({
  answers: [{ id: request.questions[0].id, selected: ['Yes'] }],
})) {
  const calls = []
  return {
    calls,
    async ask(request) {
      calls.push(request)
      if (answer instanceof Error) throw answer
      return typeof answer === 'function' ? answer(request) : answer
    },
  }
}

function choose(label) {
  return mockUserQuestions((request) => ({
    answers: [{ id: request.questions[0].id, selected: [label] }],
  }))
}

function customAnswer(custom) {
  return mockUserQuestions((request) => ({
    answers: [{ id: request.questions[0].id, selected: [], custom }],
  }))
}

function row(overrides = {}) {
  return {
    sessionId: 'sess-alpha',
    updatedAt: 123456,
    running: false,
    agentAvailable: true,
    blank: false,
    cwd: '/work/project',
    projections: {
      kind: 'sequenced',
      asOfSeq: 12,
      values: {
        title: 'Alpha Report',
        agentPreset: 'orchestrator',
        permissions: { currentValue: 'read-only' },
        modelSelection: {
          lastUsed: { provider: 'opencode-go', model: 'old-model' },
          next: { provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'max' },
        },
      },
    },
    ...overrides,
  }
}

function leaderRow(sessionId = 'sess-leader', cwd = '/work/project') {
  return row({
    sessionId,
    cwd,
    agentAvailable: true,
    projections: {
      kind: 'sequenced',
      asOfSeq: 1,
      values: {
        title: 'DSH - KT: Leader',
        agentPreset: 'kflow',
        permissions: { currentValue: 'read-only' },
      },
    },
  })
}

function eventRecord(type, seq, data) {
  return { type: 'event', event: { type, seq, time: 1700000000000 + seq * 1000, data } }
}

describe('extension inventory', () => {
  it('registers all thirteen bridge tools, manager presets and autonomous model-routing schema', () => {
    const { tools } = makeTools()
    assert.deepEqual(Object.keys(tools).sort(), [...TOOL_NAMES].sort())
    assert.equal(TOOL_NAMES.length, 13)
    assert.deepEqual([...MANAGER_PRESETS], ['kflow', 'orchestrator'])
    assert.equal(TOOL_NAMES.includes('session_bridge_harnesses'), true)
    assert.deepEqual([...GUARD_DECISIONS], ['Fix first', 'Proceed once', 'Stop'])
    assert.equal(tools.session_bridge_send.parameters.required.includes('expectedCwd'), true)
    assert.equal(tools.session_bridge_send.parameters.required.includes('expectedAgentPreset'), true)
    assert.equal(tools.session_bridge_send.parameters.required.includes('expectedPermission'), true)
    assert.equal(tools.session_bridge_select_model.parameters.properties.approvalRef, undefined)
    assert.equal(tools.session_bridge_select_model.parameters.properties.error, undefined)
    assert.equal(tools.session_bridge_select_model.parameters.required.includes('rationale'), true)
    assert.equal(tools.session_bridge_select_model.parameters.properties.benchmarkEvidence.type, 'array')
    assert.equal(tools.session_bridge_select_model.parameters.properties.taskProfile.type, 'string')
    assert.equal(tools.session_bridge_select_model.parameters.properties.taskId.type, 'string')
    assert.equal(tools.session_bridge_select_model.parameters.properties.subscriptionCovered, undefined)
    assert.equal(tools.session_bridge_create.parameters.properties.projectCode.type, 'string')
    assert.equal(tools.session_bridge_list.parameters.properties.harness.type, 'string')
    assert.equal(tools.session_bridge_rename.timeoutMs, undefined, 'human rename approval must not expire at 30s')
    assert.equal(tools.session_bridge_select_model.timeoutMs, undefined, 'non-allowlisted exceptions use triple human approval cards that must not expire at 30s')
    assert.equal(tools.session_bridge_send.timeoutMs, undefined, 'human send-guard approval must not expire at 30s')
    assert.equal(tools.session_bridge_inspect.timeoutMs, 30000)
  })
})

describe('session_bridge_list metadata', () => {
  it('returns projected preset, permission and model columns', async () => {
    const { tools } = makeTools({ list: () => ({ items: [row()] }) })
    const result = await tools.session_bridge_list.execute({ query: 'alpha' }, SELF_EXEC)
    assert.equal(result.sessions.length, 1)
    const item = result.sessions[0]
    assert.equal(item.agentPreset, 'orchestrator')
    assert.equal(item.permissionPreset, 'read-only')
    assert.equal(item.provider, 'opencode-go')
    assert.equal(item.model, 'deepseek-v4.1-flash')
    assert.equal(item.reasoningEffort, 'max')
    assert.equal(item.cwd, '/work/project')
  })
})

describe('session_bridge_inspect', () => {
  it('combines verified metadata with live passive state', async () => {
    const { tools } = makeTools({
      list: () => ({ items: [row()] }),
      state: () => ({ cursor: 44, active: true, running: true, queue: [{ id: 'q1' }], pendingInput: ['answer'] }),
    })
    const result = await tools.session_bridge_inspect.execute({ sessionId: 'sess-alpha' }, SELF_EXEC)
    assert.equal(result.sessionId, 'sess-alpha')
    assert.equal(result.agentPreset, 'orchestrator')
    assert.equal(result.permissionPreset, 'read-only')
    assert.equal(result.model, 'deepseek-v4.1-flash')
    assert.equal(result.cursor, 44)
    assert.equal(result.active, true)
    assert.equal(result.running, true)
    assert.equal(result.queueLength, 1)
    assert.deepEqual(result.pendingInput, ['answer'])
  })

  it('refuses subagent children and missing ids cleanly', async () => {
    const { tools } = makeTools({
      list: () => ({ items: [row({ sessionId: 'sess-child', origin: 'subagent' })] }),
    })
    await assert.rejects(
      tools.session_bridge_inspect.execute({ sessionId: 'sess-child' }, SELF_EXEC),
      (error) => error instanceof ToolInputError && /subagent/i.test(error.message),
    )
    await assert.rejects(
      tools.session_bridge_inspect.execute({ sessionId: 'sess-absent' }, SELF_EXEC),
      (error) => error instanceof ToolInputError && /not found/i.test(error.message),
    )
  })
})

describe('session_bridge_create', () => {
  it('creates inside a resolved/auto-created DSH workspace, titles and selects a session-local model without touching the global default', async () => {
    const { tools, calls, workspacesByPath, workspaceCalls } = makeTools()
    const result = await tools.session_bridge_create.execute({
      cwd: '/work/project',
      agentPreset: 'designer',
      projectCode: 'kt',
      provider: 'opencode-go',
      model: 'deepseek-v4.1-flash',
      reasoningEffort: 'max',
    }, execFor('sess-self', 'orchestrator'))
    assert.equal(result.harness, 'dsh')
    assert.equal(result.harnessCode, 'DSH')
    assert.equal(result.sessionId, 'sess-new')
    assert.equal(result.agentPreset, 'designer')
    assert.equal(result.title, 'DSH - KT: Designer')
    assert.equal(result.projectCode, 'KT')
    assert.equal(result.provider, 'opencode-go')
    assert.equal(result.model, 'deepseek-v4.1-flash')
    assert.equal(result.reasoningEffort, 'max')
    assert.equal(result.workspaceId, 'ws-1')
    assert.equal(result.workspacePath, '/work/project')
    assert.equal(result.workspaceTitle, 'project')
    assert.equal(result.workspaceCreated, true)
    assert.match(result.nextStep, /kflow_preflight/)
    assert.deepEqual(calls.create, [{ workspaceId: 'ws-1', agentPreset: 'designer' }])
    assert.deepEqual(workspaceCalls.create, ['/work/project'])
    assert.deepEqual(workspacesByPath.get('/work/project').sessionIds, ['sess-new'])
    assert.deepEqual(calls.rename, [{ sessionId: 'sess-new', title: 'DSH - KT: Designer' }])
    assert.equal(calls.selectModel.length, 0, 'global default model selection is never called')
    assert.equal(calls.resolveAgent.includes('sess-new'), true)
    assert.deepEqual(calls.modelSelect, [{
      sessionId: 'sess-new',
      selection: { provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'max' },
    }])
  })

  it('reuses the existing workspace and manually attaches a session if the controller returned it unattached', async () => {
    const { tools, workspaceCalls, workspacesByPath } = makeTools({
      create: async (request) => ({ sessionId: 'sess-detached', agentPreset: request.agentPreset }),
    })
    const exec = execFor('sess-self', 'orchestrator')
    const first = await tools.session_bridge_create.execute({ cwd: '/work/project', agentPreset: 'designer', projectCode: 'KT' }, exec)
    assert.equal(first.workspaceId, 'ws-1')
    assert.equal(first.workspaceCreated, true)
    assert.deepEqual(workspaceCalls.attach, [{ workspaceId: 'ws-1', sessionId: 'sess-detached' }])
    assert.deepEqual(workspacesByPath.get('/work/project').sessionIds, ['sess-detached'])

    const second = await tools.session_bridge_create.execute({ cwd: '/work/project', agentPreset: 'egm', projectCode: 'KT' }, exec)
    assert.equal(second.workspaceId, 'ws-1')
    assert.equal(second.workspaceCreated, false)
    assert.deepEqual(workspaceCalls.create, ['/work/project'])
    assert.equal(workspacesByPath.get('/work/project').sessionIds.length, 1, 'same session id remains attached once')
  })

  it('refuses DSH role creation when workspace grouping cannot be confirmed instead of leaving Ungrouped sessions', async () => {
    const noRegistry = makeTools({ workspaceRegistry: null })
    await assert.rejects(
      noRegistry.tools.session_bridge_create.execute({ cwd: '/work/project', agentPreset: 'designer', projectCode: 'KT' }, execFor('sess-self', 'orchestrator')),
      /workspaceRegistry is unavailable/,
    )
    assert.equal(noRegistry.calls.create.length, 0)

    const registry = {
      resolveByPath: async () => undefined,
      create: async () => ({ id: 'ws-broken', path: '/work/project', title: 'project', sessionIds: [], attachSession: async () => {} }),
    }
    const broken = makeTools({
      workspaceRegistry: registry,
      create: async (request) => ({ sessionId: 'sess-unattached', agentPreset: request.agentPreset }),
    })
    await assert.rejects(
      broken.tools.session_bridge_create.execute({ cwd: '/work/project', agentPreset: 'designer', projectCode: 'KT' }, execFor('sess-self', 'orchestrator')),
      /was not attached to workspace/,
    )
  })

  it('rejects a relative cwd and half-specified or unsupported model routes before creating', async () => {
    const { tools, calls } = makeTools()
    const exec = execFor('sess-self', 'orchestrator')
    await assert.rejects(
      tools.session_bridge_create.execute({ cwd: 'relative/path', agentPreset: 'designer', projectCode: 'KT' }, exec),
      (error) => error instanceof ToolInputError && /absolute path/.test(error.message),
    )
    await assert.rejects(
      tools.session_bridge_create.execute({ cwd: '/work', agentPreset: 'designer', projectCode: 'KT', title: 'wrong title' }, exec),
      (error) => error instanceof ToolInputError && /naming convention/.test(error.message),
    )
    await assert.rejects(
      tools.session_bridge_create.execute({ cwd: '/work', agentPreset: 'designer' }, exec),
      (error) => error instanceof ToolInputError && /project code is missing/.test(error.message),
    )
    await assert.rejects(
      tools.session_bridge_create.execute({ cwd: '/work', agentPreset: 'tester', projectCode: 'KT' }, exec),
      (error) => error instanceof ToolInputError && /QA-only subagent/.test(error.message),
    )
    await assert.rejects(
      tools.session_bridge_create.execute({ cwd: '/work', agentPreset: 'designer', projectCode: 'KT', provider: 'p' }, exec),
      (error) => error instanceof ToolInputError && /together/.test(error.message),
    )
    await assert.rejects(
      tools.session_bridge_create.execute({ cwd: '/work', agentPreset: 'designer', projectCode: 'KT', reasoningEffort: 'max' }, exec),
      (error) => error instanceof ToolInputError && /reasoningEffort/.test(error.message),
    )
    await assert.rejects(
      tools.session_bridge_create.execute({
        cwd: '/work', agentPreset: 'designer', projectCode: 'KT',
        provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'turbo',
      }, exec),
      (error) => error instanceof ToolInputError && /not supported/.test(error.message),
    )
    await assert.rejects(
      tools.session_bridge_create.execute({ cwd: '/work', agentPreset: 'designer', projectCode: 'KT' }, execFor('sess-self', 'kflow')),
      (error) => error instanceof ToolInputError && /Coordinator/.test(error.message),
    )
    assert.equal(calls.create.length, 0)
  })
})

describe('session_bridge_rename authorization', () => {
  it('lets every session rename itself without approval or listing', async () => {
    for (const preset of ['designer', 'custodian', 'kflow']) {
      const questions = mockUserQuestions()
      const { tools, calls } = makeTools({ userQuestions: questions })
      const result = await tools.session_bridge_rename.execute({ title: '[DESIGNER] Renamed' }, execFor('sess-self', preset))
      assert.deepEqual(result, { harness: 'dsh', harnessCode: 'DSH', sessionId: 'sess-self', title: '[DESIGNER] Renamed', seq: 7, humanApproved: false, autoNamed: false })
      assert.deepEqual(calls.rename, [{ sessionId: 'sess-self', title: '[DESIGNER] Renamed' }])
      assert.equal(calls.list.length, 0)
      assert.equal(questions.calls.length, 0)
    }
  })

  it('requires Manager preset plus an explicit human Yes for another root session', async () => {
    for (const preset of ['kflow', 'orchestrator']) {
      const questions = mockUserQuestions()
      const { tools, calls } = makeTools({
        list: () => ({ items: [row({ sessionId: 'sess-target' }), leaderRow()] }),
        userQuestions: questions,
      })
      const result = await tools.session_bridge_rename.execute(
        { sessionId: 'sess-target', title: 'Renamed target' },
        execFor('sess-self', preset),
      )
      assert.deepEqual(result, { harness: 'dsh', harnessCode: 'DSH', sessionId: 'sess-target', title: 'Renamed target', seq: 7, humanApproved: true, autoNamed: false })
      assert.deepEqual(calls.rename, [{ sessionId: 'sess-target', title: 'Renamed target' }])
      assert.equal(questions.calls.length, 1)
      assert.equal(questions.calls[0].agent.id, preset === 'kflow' ? 'sess-self' : 'sess-leader', 'human rename card must appear only in the Leader session')
      const question = questions.calls[0].questions[0]
      assert.deepEqual(question.options.map((option) => option.label), ['Yes', 'No'])
      for (const text of [
        'Session: Alpha Report',
        'Session ID: sess-target',
        'Role: Coordinator (orchestrator)',
        'Current title: Alpha Report',
        'Proposed title: Renamed target',
      ]) {
        assert.equal(question.question.includes(text), true, `question should include ${text}`)
      }
    }
  })

  it('refuses Keeper Agent and other non-managers even when a UI service exists', async () => {
    for (const preset of ['deep-scan-editor', 'wide-scan-editor', 'designer', 'custodian']) {
      const questions = mockUserQuestions()
      const { tools, calls } = makeTools({
        list: () => ({ items: [row({ sessionId: 'sess-target' })] }),
        userQuestions: questions,
      })
      await assert.rejects(
        tools.session_bridge_rename.execute(
          { sessionId: 'sess-target', title: 'Forbidden' },
          execFor('sess-self', preset),
        ),
        (error) => error instanceof ToolInputError && /only self or Manager presets/.test(error.message),
      )
      assert.equal(calls.rename.length, 0)
      assert.equal(questions.calls.length, 0)
    }
  })

  it('applies no rename on No, skip, custom text, or unavailable UI', async () => {
    const variants = [
      [choose('No'), /selected "No"/],
      [customAnswer('No'), /no answer\/custom text\/skip/],
      [mockUserQuestions(() => ({ answers: [] })), /no answer\/custom text\/skip/],
      [customAnswer('Yes'), /no answer\/custom text\/skip/],
      [mockUserQuestions((request) => ({
        answers: [{ id: request.questions[0].id, selected: ['Yes'], custom: 'Yes' }],
      })), /no answer\/custom text\/skip/],
    ]
    for (const [questions, pattern] of variants) {
      const { tools, calls } = makeTools({
        list: () => ({ items: [row({ sessionId: 'sess-target' }), leaderRow()] }),
        userQuestions: questions,
      })
      await assert.rejects(
        tools.session_bridge_rename.execute(
          { sessionId: 'sess-target', title: 'Forbidden' },
          execFor('sess-self', 'orchestrator'),
        ),
        (error) => error instanceof ToolInputError && pattern.test(error.message),
      )
      assert.equal(calls.rename.length, 0)
      if (questions.calls.length > 0) assert.equal(questions.calls[0].agent.id, 'sess-leader')
    }
    const unavailable = makeTools({ list: () => ({ items: [row({ sessionId: 'sess-target' })] }) })
    await assert.rejects(
      unavailable.tools.session_bridge_rename.execute(
        { sessionId: 'sess-target', title: 'Forbidden' },
        execFor('sess-self', 'orchestrator'),
      ),
      (error) => error instanceof ToolInputError && /userQuestions UI service, which is unavailable/.test(error.message),
    )
    assert.equal(unavailable.calls.rename.length, 0)
  })

  it('refuses missing targets, subagent children and rename read-back mismatch', async () => {
    const missing = makeTools({ list: () => ({ items: [] }), userQuestions: mockUserQuestions() })
    await assert.rejects(
      missing.tools.session_bridge_rename.execute({ sessionId: 'sess-absent', title: 'x' }, execFor('sess-self', 'orchestrator')),
      (error) => error instanceof ToolInputError && /not found/.test(error.message),
    )
    const child = makeTools({
      list: () => ({ items: [row({ sessionId: 'sess-child', origin: 'subagent' })] }),
      userQuestions: mockUserQuestions(),
    })
    await assert.rejects(
      child.tools.session_bridge_rename.execute({ sessionId: 'sess-child', title: 'x' }, execFor('sess-self', 'orchestrator')),
      (error) => error instanceof ToolInputError && /subagent/.test(error.message),
    )
    assert.equal(child.calls.rename.length, 0)
    const mismatch = makeTools({
      list: () => ({ items: [row({ sessionId: 'sess-target' }), leaderRow()] }),
      userQuestions: mockUserQuestions(),
      rename: (request) => ({ title: `${request.title}!`, seq: 9 }),
    })
    await assert.rejects(
      mismatch.tools.session_bridge_rename.execute(
        { sessionId: 'sess-target', title: 'Renamed' },
        execFor('sess-self', 'orchestrator'),
      ),
      (error) => error instanceof ToolInputError && /rename read-back mismatch/.test(error.message),
    )
  })

  it('re-checks the target title after Yes and asks again when it changed while waiting', async () => {
    let listCalls = 0
    const titleRow = () => {
      listCalls += 1
      const title = listCalls <= 2 ? 'Alpha Report' : 'Alpha Renamed Meanwhile'
      return row({
        sessionId: 'sess-target',
        projections: {
          kind: 'sequenced',
          asOfSeq: 1,
          values: { title, agentPreset: 'orchestrator', permissions: { currentValue: 'read-only' } },
        },
      })
    }
    const questions = mockUserQuestions()
    const { tools, calls } = makeTools({
      list: () => ({ items: [titleRow(), leaderRow()] }),
      userQuestions: questions,
    })
    const result = await tools.session_bridge_rename.execute(
      { sessionId: 'sess-target', title: 'Renamed target' },
      execFor('sess-self', 'orchestrator'),
    )
    assert.deepEqual(result, { harness: 'dsh', harnessCode: 'DSH', sessionId: 'sess-target', title: 'Renamed target', seq: 7, humanApproved: true, autoNamed: false })
    assert.equal(questions.calls.length, 2)
    assert.equal(questions.calls[0].agent.id, 'sess-leader')
    assert.equal(questions.calls[0].questions[0].question.includes('Current title: Alpha Report'), true)
    assert.equal(questions.calls[1].questions[0].question.includes('Current title: Alpha Renamed Meanwhile'), true)
    assert.match(questions.calls[1].questions[0].question, /Target title changed while awaiting approval/)
    assert.equal(questions.calls[1].questions[0].question.includes('No rename was applied'), true)
    assert.equal(calls.rename.length, 1)
    assert.deepEqual(calls.rename[0], { sessionId: 'sess-target', title: 'Renamed target' })
  })
})

describe('session_bridge_models and session_bridge_select_model', () => {
  it('lists only owner-approved allowlisted models with reasoning efforts, defaults, policy and failures', async () => {
    const { tools, calls } = makeTools()
    const result = await tools.session_bridge_models.execute({}, SELF_EXEC)
    assert.equal(result.defaultProvider, 'opencode-go')
    assert.equal(result.defaultModel, 'deepseek-v4.1-flash')
    assert.equal(result.defaultReasoningEffort, 'max')
    assert.equal(result.groups.length, 1)
    assert.equal(result.groups[0].id, 'opencode-go')
    assert.equal(result.groups[0].paidPlanProvider, true)
    assert.equal(result.groups[0].plan, 'owner-approved-plan')
    assert.deepEqual(result.groups[0].models.map((model) => model.id), ['deepseek-v4.1-flash', 'hy4-flash', 'beam-contributor'])
    assert.equal(result.groups[0].models[0].freeHint, false)
    assert.equal(result.groups[0].models[0].tier, 'low-cost')
    assert.equal(result.groups[0].models[0].billingClass, 'plan')
    assert.equal(result.groups[0].models[0].ownerApproved, true)
    assert.equal(result.groups[0].models[0].budgetStatus, 'normal-eligible')
    assert.equal(result.groups[0].models[0].remainingBudgetUsd, 100)
    assert.equal(result.groups[0].models[1].freeHint, false)
    assert.equal(result.groups[0].models[1].tier, 'low-cost')
    assert.equal(result.groups[0].models[1].budgetStatus, 'normal-eligible')
    assert.equal(result.groups[0].models[2].freeHint, true)
    assert.equal(result.groups[0].models[2].tier, 'free')
    assert.equal(result.groups[0].models[2].billingClass, 'free')
    assert.equal(result.groups[0].models[2].budgetStatus, 'free')
    assert.deepEqual(result.groups[0].models[0].reasoningEfforts, ['max', 'high'])
    assert.equal(result.groups[0].models[0].defaultReasoningEffort, 'max')
    assert.deepEqual(result.groups[0].models[1].reasoningEfforts, [])
    assert.equal(result.groups[0].models[1].defaultReasoningEffort, null)
    assert.deepEqual(result.failures, [{ id: 'broken', name: 'Broken Provider', message: 'HTTP 403' }])
    assert.equal(result.routingPolicy.costCapUsdPerMillionInputOrOutput, undefined)
    assert.equal(result.routingPolicy.paidSubscriptionProviders, undefined)
    assert.equal(result.routingPolicy.version, 3)
    assert.equal(result.routingPolicy.defaultDeny, true)
    assert.equal(result.routingPolicy.budgetRules.normalMinRemainingUsd, 100)
    assert.equal(result.routingPolicy.budgetRules.hardMinRemainingUsd, 60)
    assert.equal(result.routingPolicy.priceCaps.normal.inputPerMillionUsd, 0.5)
    assert.equal(result.routingPolicy.priceCaps.perTaskUsd, 1)
    assert.equal(result.routingPolicy.approval.confirmations, 3)
    assert.equal(result.routingPolicy.approval.approverPreset, 'kflow')
    assert.match(result.routingPolicy.excludedProviders['opencode-zen-free'], /Free-router/)
    assert.ok(result.routingPolicy.taskProfiles['leader-verification'])
    assert.ok(result.routingPolicy.benchmarkSources.includes('artificialanalysis.ai'))
    assert.ok(result.routingPolicy.providerDocSources.includes('opencode.ai'))
    assert.deepEqual(result.cachedEvidence, [])
    assert.equal(result.discovery.autoApplyPolicyChanges, false)
    assert.equal(calls.modelCatalog.length, 1)
    await assert.rejects(
      tools.session_bridge_models.execute({}, { signal: new AbortController().signal }),
      (error) => error instanceof ToolInputError && /live Agent/.test(error.message),
    )
  })

  it('omits banned, excluded and non-allowlisted models and clears non-allowlisted defaults from the selectable catalog', async () => {
    const catalog = {
      ...DEFAULT_CATALOG,
      default: { provider: 'commandcode', model: 'cc-model', reasoningEffort: 'default' },
      groups: [
        ...DEFAULT_CATALOG.groups,
        { id: 'opencode-zen-free', name: 'OpenCode Zen Free', models: [{ id: 'router-free', name: 'Router Free' }] },
      ],
    }
    const { tools } = makeTools({ modelCatalog: catalog })
    const result = await tools.session_bridge_models.execute({}, SELF_EXEC)
    assert.equal(result.defaultProvider, null)
    assert.equal(result.defaultModel, null)
    assert.equal(result.defaultReasoningEffort, null)
    assert.deepEqual(result.groups.map((group) => group.id), ['opencode-go'])
    assert.deepEqual(result.groups[0].models.map((model) => model.id), ['deepseek-v4.1-flash', 'hy4-flash', 'beam-contributor'])
  })

  it('lets Leader change its session-local model/effort with cited evidence, audit and no approval or global selectModel', async () => {
    const questions = mockUserQuestions()
    const { tools, calls } = makeTools({ userQuestions: questions })
    const result = await tools.session_bridge_select_model.execute({
      provider: 'opencode-go',
      model: 'deepseek-v4.1-flash',
      reasoningEffort: 'max',
      rationale: 'Leader verification needs strong reasoning and tool use',
      benchmarkEvidence: [EVIDENCE],
    }, execFor('sess-self', 'kflow'))
    assert.equal(result.harness, 'dsh')
    assert.equal(result.harnessCode, 'DSH')
    assert.equal(result.sessionId, 'sess-self')
    assert.equal(result.actor, 'kflow')
    assert.equal(result.provider, 'opencode-go')
    assert.equal(result.model, 'deepseek-v4.1-flash')
    assert.equal(result.reasoningEffort, 'max')
    assert.equal(result.previousProvider, 'opencode-go')
    assert.equal(result.previousModel, 'old-model')
    assert.equal(result.previousReasoningEffort, 'high')
    assert.equal(result.tier, 'low-cost')
    assert.equal(result.policyStatus, 'allowed')
    assert.equal(result.modelApproval.required, false)
    assert.equal(result.modelApproval.status, 'not-required')
    assert.equal(result.modelApproval.grantId, null)
    assert.equal(result.taskProfile, 'leader-verification')
    assert.equal(result.rationale, 'Leader verification needs strong reasoning and tool use')
    assert.equal(result.localOnly, true)
    assert.equal(result.audit.recorded, true)
    assert.equal(result.approvalRef, undefined)
    assert.equal(result.leaderApproved, undefined)
    assert.equal(calls.selectModel.length, 0)
    assert.equal(questions.calls.length, 0, 'Leader model changes need no human prompt')
    assert.deepEqual(calls.resolveAgent, ['sess-self'])
    assert.deepEqual(calls.modelSelect, [{
      sessionId: 'sess-self',
      selection: { provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'max' },
    }])
    const auditLines = (await fs.readFile(result.audit.path, 'utf8')).trim().split('\n').map((line) => JSON.parse(line))
    assert.equal(auditLines.length, 1)
    assert.equal(auditLines[0].type, 'model-selection')
    assert.equal(auditLines[0].actor, 'kflow')
    assert.equal(auditLines[0].targetRole, 'kflow')
    assert.equal(auditLines[0].tier, 'low-cost')
    assert.equal(auditLines[0].rationale, 'Leader verification needs strong reasoning and tool use')
    assert.equal(auditLines[0].benchmarkEvidence.length, 1)
    assert.equal(auditLines[0].evidenceKeys[0], 'opencode-go/deepseek-v4.1-flash')
    const cache = JSON.parse(await fs.readFile(result.audit.evidencePath, 'utf8'))
    assert.match(cache.models['opencode-go/deepseek-v4.1-flash'].sources[0].sourceUrl, /artificialanalysis\.ai/)
  })

  it('lets Coordinator and Leader change any root session directly to allowlisted models and accepts cached cited evidence', async () => {
    const questions = mockUserQuestions()
    const list = () => ({ items: [row({ sessionId: 'sess-target' }), leaderRow()] })
    const { tools, calls } = makeTools({ list, userQuestions: questions })
    const coordinator = execFor('sess-coordinator', 'orchestrator')
    const first = await tools.session_bridge_select_model.execute({
      sessionId: 'sess-target',
      provider: 'opencode-go',
      model: 'beam-contributor',
      rationale: 'Coordinator applies task-fit allowlisted model for deep-scan work',
      benchmarkEvidence: [EVIDENCE],
    }, coordinator)
    assert.equal(first.actor, 'orchestrator')
    assert.equal(first.sessionId, 'sess-target')
    assert.equal(first.model, 'beam-contributor')
    assert.equal(first.tier, 'free')
    assert.equal(first.policyStatus, 'allowed')
    assert.equal(first.taskProfile, 'orchestration')
    assert.equal(first.audit.recorded, true)
    assert.equal(first.audit.error, null)
    assert.deepEqual(calls.modelSelect.at(-1), {
      sessionId: 'sess-target',
      selection: { provider: 'opencode-go', model: 'beam-contributor' },
    })
    assert.equal(calls.selectModel.length, 0, 'global default model selection is never called')

    const leader = execFor('sess-leader', 'kflow')
    const second = await tools.session_bridge_select_model.execute({
      sessionId: 'sess-target',
      provider: 'opencode-go',
      model: 'beam-contributor',
      rationale: 'Leader re-checks cached benchmark evidence and keeps the route',
    }, leader)
    assert.equal(second.actor, 'kflow')
    assert.equal(second.audit.recorded, true)
    assert.equal(second.taskProfile, 'orchestration')
    assert.equal(second.model, 'beam-contributor')
    assert.equal(questions.calls.length, 0, 'no human prompt is opened for allowlisted Leader/Coordinator model changes')
    const auditLines = (await fs.readFile(second.audit.path, 'utf8')).trim().split('\n').map((line) => JSON.parse(line))
    assert.equal(auditLines.length, 2)
    assert.equal(auditLines[1].actor, 'kflow')
    assert.equal(auditLines[1].benchmarkEvidence.length, 1)
    assert.equal(auditLines[1].evidenceKeys[0], 'opencode-go/beam-contributor')
  })

  it('infers free endpoints, supports omitted effort, and rejects missing/unsafe/untrusted or excluded policy inputs', async () => {
    const { tools, calls } = makeTools()
    const free = await tools.session_bridge_select_model.execute({
      provider: 'opencode-go',
      model: 'beam-contributor',
      rationale: 'Paid-plan provider free endpoint is highest routing tier',
      benchmarkEvidence: [EVIDENCE],
    }, execFor('sess-self', 'kflow'))
    assert.equal(free.reasoningEffort, null)
    assert.equal(free.tier, 'free')
    assert.match(free.policyReason, /owner-approved allowlisted free model/)
    assert.deepEqual(calls.modelSelect[0].selection, { provider: 'opencode-go', model: 'beam-contributor' })

    const fresh = makeTools()
    const rejects = [
      [{ provider: 'opencode-go', model: 'beam-contributor', benchmarkEvidence: [EVIDENCE] }, /rationale/],
      [{ provider: 'opencode-go', model: 'deepseek-v4.1-flash', rationale: 'fit' }, /benchmarkEvidence/],
      [{ provider: 'opencode-go', model: 'beam-contributor', rationale: 'fit', taskProfile: 'nonexistent-profile', benchmarkEvidence: [EVIDENCE] }, /unknown taskProfile/],
      [{ provider: 'opencode-zen-free', model: 'router-free', isFree: true, rationale: 'fit', benchmarkEvidence: [EVIDENCE] }, /excluded from KFlow routing/],
      [{ provider: 'opencode-go', model: 'gemini-4-argon', rationale: 'fit', benchmarkEvidence: [EVIDENCE] }, /taskId is required/],
      [{ provider: 'opencode-go', model: 'beam-contributor', rationale: 'fit', benchmarkEvidence: [{ sourceUrl: 'https://untrusted.example/model', summary: 'bad' }] }, /not a trusted benchmark source/],
      [{ provider: 'opencode-go', model: 'beam-contributor', rationale: `leak ${MOCK_SECRET}`, benchmarkEvidence: [EVIDENCE] }, /secret-shaped/],
      [{ provider: 'opencode-go', model: 'beam-contributor', rationale: 'fit', benchmarkEvidence: [{ sourceUrl: 'https://openrouter.ai/models/x', summary: `token ${MOCK_SECRET}` }] }, /secret-shaped/],
      [{ provider: 'missing', model: 'x', isFree: true, rationale: 'fit', benchmarkEvidence: [EVIDENCE], taskId: 'run-1' }, /not in the current model catalog/],
      [{ provider: 'opencode-go', model: 'missing', isFree: true, rationale: 'fit', benchmarkEvidence: [EVIDENCE], taskId: 'run-1' }, /not available under provider/],
      [{ provider: 'opencode-go', model: 'hy4-flash', reasoningEffort: 'max', rationale: 'fit', benchmarkEvidence: [EVIDENCE] }, /not supported/],
    ]
    for (const [args, pattern] of rejects) {
      await assert.rejects(
        fresh.tools.session_bridge_select_model.execute(args, execFor('sess-self', 'kflow')),
        (error) => error instanceof ToolInputError && pattern.test(error.message),
      )
    }
    assert.equal(fresh.calls.modelSelect.length, 0)
    assert.equal(fresh.calls.resolveAgent.length, 0)
  })

  it('refuses non-Leader/non-Coordinator roles even for self model changes and opens no human prompt', async () => {
    for (const preset of ['designer', 'deep-scan-editor', 'wide-scan-editor', 'custodian', 'egm', 'research', 'cybersecurity', 'teaching', 'tester']) {
      const questions = mockUserQuestions()
      const { tools, calls } = makeTools({
        list: () => ({ items: [row({ sessionId: 'sess-target' }), leaderRow()] }),
        userQuestions: questions,
      })
      await assert.rejects(
        tools.session_bridge_select_model.execute({
          sessionId: 'sess-target', provider: 'opencode-go', model: 'beam-contributor', rationale: 'fit', benchmarkEvidence: [EVIDENCE],
        }, execFor('sess-self', preset)),
        (error) => error instanceof ToolInputError && /require Leader \(kflow\) or Coordinator \(orchestrator\)/.test(error.message),
      )
      assert.equal(calls.resolveAgent.length, 0)
      assert.equal(calls.modelSelect.length, 0)
      assert.equal(questions.calls.length, 0)
    }
  })

  it('rejects read-back mismatches instead of claiming the selection succeeded', async () => {
    const { tools, calls } = makeTools({
      agentFor: (id, recorded) => ({
        id,
        session: { id, header: { cwd: '/work/project' } },
        ctx: {},
        model: {
          current: () => ({ provider: 'opencode-go', model: 'old-model', reasoningEffort: 'high' }),
          select: (selection) => recorded.modelSelect.push({ sessionId: id, selection }),
        },
      }),
    })
    await assert.rejects(
      tools.session_bridge_select_model.execute({
        provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'max',
        rationale: 'fit', benchmarkEvidence: [EVIDENCE],
      }, execFor('sess-self', 'kflow')),
      (error) => error instanceof ToolInputError && /read-back mismatch/.test(error.message),
    )
    assert.equal(calls.modelSelect.length, 1)
    assert.equal(calls.selectModel.length, 0)
  })

  it('reports Host rejection with error guidance, rejects unresolved/unreadable agents, and reports audit failure honestly', async () => {
    const args = {
      provider: 'opencode-go', model: 'beam-contributor', rationale: 'fit', benchmarkEvidence: [EVIDENCE],
    }
    const rejected = makeTools({
      llm: { resolveCallConfig: async () => { throw new Error('route disabled by HTTP 403 region rule') } },
    })
    await assert.rejects(
      rejected.tools.session_bridge_select_model.execute(args, execFor('sess-self', 'kflow')),
      (error) => error instanceof ToolInputError &&
        /model selection rejected by the Host: route disabled/.test(error.message) &&
        /blocked route\/region error/.test(error.message),
    )
    assert.equal(rejected.calls.modelSelect.length, 0)

    const unresolved = makeTools({ resolveAgent: async () => ({ error: { message: 'agent busy' } }) })
    await assert.rejects(
      unresolved.tools.session_bridge_select_model.execute(args, execFor('sess-self', 'kflow')),
      (error) => error instanceof ToolInputError && /could not be resolved: agent busy/.test(error.message),
    )
    const unselectable = makeTools({ agentFor: (id) => ({ id, session: { id }, ctx: {}, model: {} }) })
    await assert.rejects(
      unselectable.tools.session_bridge_select_model.execute(args, execFor('sess-self', 'kflow')),
      (error) => error instanceof ToolInputError && /has no selectable Agent model/.test(error.message),
    )
    const unreadable = makeTools({ agentFor: (id) => ({ id, session: { id }, ctx: {}, model: { select() {} } }) })
    await assert.rejects(
      unreadable.tools.session_bridge_select_model.execute(args, execFor('sess-self', 'kflow')),
      (error) => error instanceof ToolInputError && /cannot read back its current model/.test(error.message),
    )

    const auditFailed = makeTools({ env: { ...process.env, DSH_KFLOW_RUNS_DIR: '/dev/null/unwritable-runs' } })
    const applied = await auditFailed.tools.session_bridge_select_model.execute(args, execFor('sess-self', 'kflow'))
    assert.equal(applied.model, 'beam-contributor')
    assert.equal(applied.audit.recorded, false)
    assert.equal(typeof applied.audit.error, 'string')
    assert.equal(applied.audit.error.length > 0, true)
  })

  it('requires three consecutive fresh Leader confirmations and records an audited single-use exception grant', async () => {
    const questions = choose('Approve')
    const { tools, calls } = makeTools({ userQuestions: questions })
    const result = await tools.session_bridge_select_model.execute({
      provider: 'opencode-go',
      model: 'extra-model',
      taskTier: 'hard',
      rationale: 'Leader needs a non-allowlisted model for one named task',
      benchmarkEvidence: [EVIDENCE],
      inputPricePerMillion: 1,
      outputPricePerMillion: 4,
      taskId: 'run-leader-1',
    }, execFor('sess-self', 'kflow'))
    assert.equal(result.modelApproval.required, true)
    assert.equal(result.modelApproval.status, 'approved')
    assert.equal(result.modelApproval.confirmations, 3)
    assert.equal(result.modelApproval.role, 'kflow')
    assert.equal(result.modelApproval.taskId, 'run-leader-1')
    assert.match(result.modelApproval.grantId, /^mg-/)
    assert.equal(result.policyStatus, 'approval-required')
    assert.equal(result.tier, 'exception')
    assert.match(result.modelApproval.costImpact, /input \$1 \/ 1M tokens, output \$4 \/ 1M tokens/)
    assert.equal(questions.calls.length, 3)
    for (const [index, request] of questions.calls.entries()) {
      assert.equal(request.agent.id, 'sess-self')
      assert.equal(request.questions[0].id, `model-exception-approval-${index + 1}`)
      assert.equal(request.questions[0].header, `Approve model exception ${index + 1}/3`)
      assert.match(request.questions[0].question, /opencode-go\/extra-model/)
      assert.match(request.questions[0].question, /Role: kflow/)
      assert.match(request.questions[0].question, /Task\/run: run-leader-1/)
      assert.match(request.questions[0].question, /Reason: Leader needs a non-allowlisted model for one named task/)
      assert.match(request.questions[0].question, /Cost\/usage impact: input \$1 \/ 1M tokens, output \$4 \/ 1M tokens/)
      assert.match(request.questions[0].question, /single-use exception bound to this named model, task tier, role, session and task\/run for 30 minutes/)
      assert.deepEqual(request.questions[0].options.map((option) => option.label), ['Approve', 'No'])
    }
    assert.equal(calls.modelSelect.length, 1)
    assert.deepEqual(calls.modelSelect[0], {
      sessionId: 'sess-self',
      selection: { provider: 'opencode-go', model: 'extra-model' },
    })
    const grants = listModelApprovalGrants({ env: process.env })
    assert.equal(grants.length, 1)
    assert.equal(grants[0].id, result.modelApproval.grantId)
    assert.equal(grants[0].status, 'active')
    assert.equal(grants[0].provider, 'opencode-go')
    assert.equal(grants[0].model, 'extra-model')
    assert.equal(grants[0].role, 'kflow')
    assert.equal(grants[0].sessionId, 'sess-self')
    assert.equal(grants[0].taskId, 'run-leader-1')
    assert.equal(grants[0].approvedBy, 'kflow')
    assert.equal(grants[0].confirmations, 3)
    assert.ok(Date.parse(grants[0].expiresAt) > Date.parse(grants[0].issuedAt))
    const auditPath = path.join(auditRoot, 'model-approval-audit.jsonl')
    const records = (await fs.readFile(auditPath, 'utf8')).trim().split('\n').map((line) => JSON.parse(line))
    assert.deepEqual(records.map((record) => record.type), [
      'approval-requested', 'approval-confirmed', 'approval-confirmed', 'approval-confirmed', 'grant-issued', 'grant-activated',
    ])
    assert.equal(records[0].confirmationsRequired, 3)
    assert.equal(records[0].ttlMinutes, 30)
    assert.equal(records[3].step, 3)
  })

  it('aborts exception approval on No, custom text, timeout/no answer, UI error or unavailable UI with no model change or grant', async () => {
    const baseArgs = {
      provider: 'opencode-go',
      model: 'extra-model',
      taskTier: 'hard',
      rationale: 'one named exception',
      benchmarkEvidence: [EVIDENCE],
      inputPricePerMillion: 1,
      outputPricePerMillion: 4,
      taskId: 'run-abort-1',
    }
    const scenarios = [
      {
        name: 'No at second confirmation',
        makeQuestions: () => {
          let call = 0
          return mockUserQuestions((request) => {
            call += 1
            return { answers: [{ id: request.questions[0].id, selected: [call === 1 ? 'Approve' : 'No'] }] }
          })
        },
        pattern: /not approved at confirmation 2\/3.*human selected "No"/,
        cards: 2,
        auditOutcome: 'selected-No',
      },
      {
        name: 'custom text',
        makeQuestions: () => mockUserQuestions((request) => ({
          answers: [{ id: request.questions[0].id, selected: [], custom: 'Approve conditionally with a note' }],
        })),
        pattern: /no exact "Approve" selection/,
        cards: 1,
        auditOutcome: 'no-exact-answer-custom-text-or-timeout',
      },
      {
        name: 'no answer or timeout',
        makeQuestions: () => mockUserQuestions(() => ({ answers: [] })),
        pattern: /no exact "Approve" selection/,
        cards: 1,
        auditOutcome: 'no-exact-answer-custom-text-or-timeout',
      },
      {
        name: 'UI error',
        makeQuestions: () => mockUserQuestions(() => { throw new Error('ASK_TIMED_OUT: timed out') }),
        pattern: /could not be answered.*ASK_TIMED_OUT/,
        cards: 1,
        auditOutcome: 'ui-error-cancel-or-timeout',
      },
    ]
    for (const scenario of scenarios) {
      await fs.rm(path.join(auditRoot, 'model-approval-audit.jsonl'), { force: true })
      await fs.rm(path.join(auditRoot, 'model-approval-ledger.json'), { force: true })
      const questions = scenario.makeQuestions()
      const { tools, calls } = makeTools({ userQuestions: questions })
      await assert.rejects(
        tools.session_bridge_select_model.execute(baseArgs, execFor('sess-self', 'kflow')),
        (error) => error instanceof ToolInputError && scenario.pattern.test(error.message),
        scenario.name,
      )
      assert.equal(questions.calls.length, scenario.cards, `${scenario.name}: prompt card count`)
      assert.equal(calls.modelSelect.length, 0, `${scenario.name}: no model change`)
      assert.equal(listModelApprovalGrants({ env: process.env }).length, 0, `${scenario.name}: no grant issued`)
      const records = (await fs.readFile(path.join(auditRoot, 'model-approval-audit.jsonl'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line))
      const aborted = records.find((record) => record.type === 'approval-aborted')
      assert.ok(aborted, `${scenario.name}: aborted audit record`)
      assert.equal(aborted.outcome, scenario.auditOutcome, `${scenario.name}: audit outcome`)
      assert.equal(records.some((record) => record.type === 'grant-issued'), false, `${scenario.name}: no grant audit`)
    }

    await fs.rm(path.join(auditRoot, 'model-approval-audit.jsonl'), { force: true })
    const noUi = makeTools()
    await assert.rejects(
      noUi.tools.session_bridge_select_model.execute(baseArgs, execFor('sess-self', 'kflow')),
      (error) => error instanceof ToolInputError && /userQuestions UI service, which is unavailable/.test(error.message),
    )
    assert.equal(noUi.calls.modelSelect.length, 0)
    assert.equal(listModelApprovalGrants({ env: process.env }).length, 0)
    const noUiAudit = (await fs.readFile(path.join(auditRoot, 'model-approval-audit.jsonl'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line))
    assert.equal(noUiAudit.at(-1).type, 'approval-aborted')
    assert.equal(noUiAudit.at(-1).outcome, 'ui-error-cancel-or-timeout')
  })

  it('refuses banned, excluded, missing-task and Coordinator exception attempts before any approval prompt or model change', async () => {
    const questions = mockUserQuestions()
    const { tools, calls } = makeTools({ userQuestions: questions })
    const leader = execFor('sess-self', 'kflow')
    await assert.rejects(
      tools.session_bridge_select_model.execute({
        provider: 'opencode-go', model: 'gemini-4-argon', rationale: 'banned attempt', benchmarkEvidence: [EVIDENCE], taskId: 'run-banned',
      }, leader),
      (error) => error instanceof ToolInputError && /hard-task BYOK exception/.test(error.message),
    )
    await assert.rejects(
      tools.session_bridge_select_model.execute({
        provider: 'opencode-zen-free', model: 'router-free', rationale: 'excluded attempt', benchmarkEvidence: [EVIDENCE], taskId: 'run-excluded',
      }, leader),
      (error) => error instanceof ToolInputError && /excluded from KFlow routing/.test(error.message),
    )
    await assert.rejects(
      tools.session_bridge_select_model.execute({
        provider: 'opencode-go', model: 'extra-model', rationale: 'missing task binding', benchmarkEvidence: [EVIDENCE],
      }, leader),
      (error) => error instanceof ToolInputError && /taskId is required/.test(error.message),
    )
    await assert.rejects(
      tools.session_bridge_select_model.execute({
        provider: 'opencode-go', model: 'extra-model', rationale: 'Coordinator exception attempt', benchmarkEvidence: [EVIDENCE], taskId: 'run-coord',
      }, execFor('sess-coordinator', 'orchestrator')),
      (error) => error instanceof ToolInputError && /only Leader \(kflow\) may request/.test(error.message),
    )
    assert.equal(questions.calls.length, 0)
    assert.equal(calls.modelSelect.length, 0)
    assert.equal(listModelApprovalGrants({ env: process.env }).length, 0)
    await assert.rejects(fs.readFile(path.join(auditRoot, 'model-approval-audit.jsonl'), 'utf8'), { code: 'ENOENT' })
  })

  it('revokes an issued exception grant and fails closed when applying the approved selection fails', async () => {
    const fake = fakeExternalAdapter()
    fake.adapter.applyModelSelection = async () => { throw new Error('host apply rejected: route disabled') }
    const questions = choose('Approve')
    const { tools, calls } = makeTools({ harnesses: { opencode: fake.adapter }, userQuestions: questions })
    await assert.rejects(
      tools.session_bridge_select_model.execute({
        harness: 'opencode',
        sessionId: 'opd-target',
        provider: 'vendor-a',
        model: 'model-x',
        taskTier: 'hard',
        rationale: 'approved exception then host rejects',
        benchmarkEvidence: [EVIDENCE],
        inputPricePerMillion: 1,
        outputPricePerMillion: 4,
        taskId: 'task-fail-1',
      }, execFor('sess-self', 'kflow')),
      (error) => error instanceof ToolInputError && /host apply rejected/.test(error.message),
    )
    assert.equal(questions.calls.length, 3)
    const grants = listModelApprovalGrants({ env: process.env })
    assert.equal(grants.length, 1)
    assert.equal(grants[0].status, 'revoked')
    assert.match(grants[0].revokedReason, /model selection application failed/)
    assert.equal(calls.applyModelSelection, undefined)
    assert.equal(fake.calls.applyModelSelection.length, 0)
  })
})

describe('session_bridge_send expected guards', () => {
  const GUARDS = {
    expectedCwd: '/work/project/',
    expectedAgentPreset: 'orchestrator',
    expectedPermission: 'read-only',
  }

  const reviewerRow = () => row({
    sessionId: 'sess-reviewer',
    updatedAt: 999,
    agentAvailable: true,
    projections: {
      kind: 'sequenced',
      asOfSeq: 1,
      values: {
        title: '[LEADER] Project',
        agentPreset: 'kflow',
        permissions: { currentValue: 'read-only' },
      },
    },
  })

  it('dispatches only when all three mandatory guards match', async () => {
    const questions = mockUserQuestions()
    const { tools, calls } = makeTools({
      list: () => ({ items: [row({ sessionId: 'sess-target' })] }),
      userQuestions: questions,
    })
    const result = await tools.session_bridge_send.execute({
      sessionId: 'sess-target',
      text: 'review',
      ...GUARDS,
    }, SELF_EXEC)
    assert.equal(result.accepted, true)
    assert.equal(result.guardDecision, 'match')
    assert.equal(calls.prompt.length, 1)
    assert.equal(questions.calls.length, 0)
  })

  it('asks Fix first / Proceed once / Stop on mismatch and sends only on exact Proceed once', async () => {
    const questions = choose('Proceed once')
    const { tools, calls } = makeTools({
      list: () => ({ items: [row({ sessionId: 'sess-target' }), leaderRow()] }),
      userQuestions: questions,
    })
    const result = await tools.session_bridge_send.execute({
      sessionId: 'sess-target',
      text: 'review',
      expectedCwd: '/wrong/folder',
      expectedAgentPreset: 'deep-scan-editor',
      expectedPermission: 'danger-full-access',
    }, execFor('sess-self', 'orchestrator'))
    assert.equal(result.accepted, true)
    assert.equal(result.guardDecision, 'Proceed once')
    assert.equal(calls.prompt.length, 1)
    assert.equal(questions.calls.length, 1)
    assert.equal(questions.calls[0].agent.id, 'sess-leader', 'guard decision card must appear only in the Leader session')
    const question = questions.calls[0].questions[0]
    assert.deepEqual(question.options.map((option) => option.label), [...GUARD_DECISIONS])
    for (const text of [
      'Session guard mismatch before sending a prompt.',
      'Target title: Alpha Report',
      'Target session ID: sess-target',
      'Target role: Coordinator (orchestrator)',
      'cwd: expected "/wrong/folder" but target has "/work/project"',
      'agentPreset: expected "deep-scan-editor" but target has "orchestrator"',
      'permission: expected "danger-full-access" but target has "read-only"',
    ]) {
      assert.equal(question.question.includes(text), true, `question should include ${text}`)
    }

    for (const decision of ['Fix first', 'Stop']) {
      const chosen = choose(decision)
      const run = makeTools({
        list: () => ({ items: [row({ sessionId: 'sess-target' }), leaderRow()] }),
        userQuestions: chosen,
      })
      await assert.rejects(
        run.tools.session_bridge_send.execute({
          sessionId: 'sess-target',
          text: 'review',
          ...GUARDS,
          expectedCwd: '/wrong/folder',
        }, execFor('sess-self', 'orchestrator')),
        (error) => error instanceof ToolInputError && error.message.includes(decision),
      )
      assert.equal(run.calls.prompt.length, 0)
      assert.equal(chosen.calls.length, 1)
      assert.equal(chosen.calls[0].agent.id, 'sess-leader')
    }
  })

  it('pauses with no send on skip, custom text, cancelled UI, or unavailable UI', async () => {
    const variants = [
      [mockUserQuestions(() => ({ answers: [] })), /skipped, closed, unanswered, or used custom text/],
      [customAnswer('No'), /skipped, closed, unanswered, or used custom text/],
      [customAnswer('Proceed once'), /skipped, closed, unanswered, or used custom text/],
      [mockUserQuestions((request) => ({
        answers: [{ id: request.questions[0].id, selected: ['Proceed once'], custom: 'Proceed once' }],
      })), /skipped, closed, unanswered, or used custom text/],
      [mockUserQuestions(Object.assign(new Error('user cancelled'), { code: 'ASK_CANCELLED' })), /could not be answered \(ASK_CANCELLED: user cancelled\)/],
    ]
    for (const [questions, pattern] of variants) {
      const { tools, calls } = makeTools({
        list: () => ({ items: [row({ sessionId: 'sess-target' }), leaderRow()] }),
        userQuestions: questions,
      })
      await assert.rejects(
        tools.session_bridge_send.execute({
          sessionId: 'sess-target',
          text: 'review',
          ...GUARDS,
          expectedCwd: '/wrong/folder',
        }, execFor('sess-self', 'orchestrator')),
        (error) => error instanceof ToolInputError && pattern.test(error.message),
      )
      assert.equal(calls.prompt.length, 0)
      assert.equal(questions.calls.length, 1)
      assert.equal(questions.calls[0].agent.id, 'sess-leader')
    }
    const unavailable = makeTools({ list: () => ({ items: [row({ sessionId: 'sess-target' }), leaderRow()] }) })
    await assert.rejects(
      unavailable.tools.session_bridge_send.execute({
        sessionId: 'sess-target',
        text: 'review',
        ...GUARDS,
        expectedCwd: '/wrong/folder',
      }, execFor('sess-self', 'orchestrator')),
      (error) => error instanceof ToolInputError && /userQuestions UI service, which is unavailable/.test(error.message),
    )
    assert.equal(unavailable.calls.prompt.length, 0)
  })

  it('fails closed with no human card when no unique live Leader exists in the workspace', async () => {
    for (const items of [
      [row({ sessionId: 'sess-target' })],
      [row({ sessionId: 'sess-target' }), leaderRow('sess-leader-1'), leaderRow('sess-leader-2')],
      [row({ sessionId: 'sess-target' }), leaderRow('sess-leader', '/other/workspace')],
    ]) {
      const questions = choose('Proceed once')
      const { tools, calls } = makeTools({
        list: () => ({ items }),
        userQuestions: questions,
      })
      await assert.rejects(
        tools.session_bridge_send.execute({
          sessionId: 'sess-target',
          text: 'review',
          ...GUARDS,
          expectedCwd: '/wrong/folder',
        }, execFor('sess-self', 'orchestrator')),
        (error) => error instanceof ToolInputError && /no unique live Leader session was found/.test(error.message),
      )
      assert.equal(calls.prompt.length, 0)
      assert.equal(questions.calls.length, 0, 'no human card may be displayed outside the unique Leader session')
    }
  })

  it('routes human prompts to the unique live Leader session when present', async () => {
    const questions = choose('Proceed once')
    const { tools, calls } = makeTools({
      list: () => ({ items: [row({ sessionId: 'sess-target' }), reviewerRow()] }),
      userQuestions: questions,
    })
    const result = await tools.session_bridge_send.execute({
      sessionId: 'sess-target',
      text: 'review',
      ...GUARDS,
      expectedCwd: '/wrong/folder',
    }, execFor('sess-self', 'orchestrator'))
    assert.equal(result.accepted, true)
    assert.equal(calls.prompt.length, 1)
    assert.equal(questions.calls.length, 1)
    assert.equal(questions.calls[0].agent.id, 'sess-reviewer')
    assert.match(questions.calls[0].questions[0].question, /Shown in the human-facing Leader session sess-reviewer/)
  })

  it('routes a subagent question to its live root ancestor and pauses if none resolves', async () => {
    const questions = choose('Proceed once')
    const subExec = {
      signal: new AbortController().signal,
      agent: {
        id: 'sess-child',
        session: { id: 'sess-child', header: { origin: 'subagent', parentSession: 'sess-parent' } },
        ctx: { __preset: 'designer' },
      },
    }
    const parentAgent = {
      id: 'sess-parent',
      session: { id: 'sess-parent', header: { cwd: '/work/project', agentPreset: 'kflow', origin: 'human' } },
      ctx: { __preset: 'kflow' },
    }
    const { tools, calls } = makeTools({
      list: () => ({ items: [row({ sessionId: 'sess-target' }), leaderRow('sess-parent')] }),
      resolveAgent: async (sessionId, getAgent) => sessionId === 'sess-parent'
        ? { agent: parentAgent }
        : { agent: getAgent(sessionId) },
      userQuestions: questions,
    })
    const result = await tools.session_bridge_send.execute({
      sessionId: 'sess-target',
      text: 'review',
      ...GUARDS,
      expectedCwd: '/wrong/folder',
    }, subExec)
    assert.equal(result.accepted, true)
    assert.equal(questions.calls.length, 1)
    assert.equal(questions.calls[0].agent.id, 'sess-parent')
    assert.match(questions.calls[0].questions[0].question, /Routed from child session sess-child to root session sess-parent/)

    const orphan = makeTools({
      list: () => ({ items: [row({ sessionId: 'sess-target' })] }),
      resolveAgent: async () => ({ error: { message: 'parent offline' } }),
      userQuestions: mockUserQuestions(),
    })
    await assert.rejects(
      orphan.tools.session_bridge_send.execute({
        sessionId: 'sess-target',
        text: 'review',
        ...GUARDS,
        expectedCwd: '/wrong/folder',
      }, subExec),
      (error) => error instanceof ToolInputError && /no live root ancestor session could be resolved/.test(error.message),
    )
    assert.equal(orphan.calls.prompt.length, 0)
  })

  it('reports delivery failures with retry/region/context/stall/wrong-folder guidance and no assumed acceptance', async () => {
    const { tools, calls } = makeTools({
      list: () => ({ items: [row({ sessionId: 'sess-target' })] }),
      promptError: Object.assign(new Error('HTTP 403 region blocked'), { code: 'llm/forbidden' }),
    })
    await assert.rejects(
      tools.session_bridge_send.execute({
        sessionId: 'sess-target',
        text: 'review',
        ...GUARDS,
      }, SELF_EXEC),
      (error) => error instanceof ToolInputError &&
        /prompt delivery to session sess-target failed: HTTP 403 region blocked/.test(error.message) &&
        /No accepted delivery can be assumed/.test(error.message) &&
        /blocked route\/region error/.test(error.message) &&
        /Leader\/Coordinator may switch to the next eligible owner-approved allowlisted model/.test(error.message),
    )
    assert.equal(calls.prompt.length, 1)
  })
})

describe('bridge helper exports', () => {
  it('formats routes and classifies retry/region/context/stall/wrong-folder/transient guidance', () => {
    assert.equal(formatModelSelection({ provider: 'p', model: 'm', reasoningEffort: 'high' }), 'p/m:high')
    assert.equal(formatModelSelection({ provider: 'p', model: 'm' }), 'p/m')
    assert.equal(formatModelSelection(null), 'unknown')
    assert.equal(containsSecretShape(`key ${MOCK_SECRET}`), true)
    assert.equal(containsSecretShape('HTTP 403 region blocked'), false)
    assert.match(bridgeErrorGuidance(new Error('HTTP 403 forbidden region')), /blocked route\/region error/)
    assert.match(bridgeErrorGuidance(new Error('context length overflow max_tokens')), /context-limit error/)
    assert.match(bridgeErrorGuidance(new Error('wait timed out; stalled')), /stall\/timeout/)
    assert.match(bridgeErrorGuidance(new Error('wrong folder cwd mismatch')), /wrong-folder error/)
    assert.match(bridgeErrorGuidance(new Error('ECONNRESET temporarily unavailable')), /transient error/)
    assert.match(bridgeErrorGuidance(new Error('opaque failure')), /verify target state before retrying/)
  })
})

describe('session_bridge_read_evidence', () => {
  it('extracts redacted tool calls/results and skips chat messages', async () => {
    const records = [
      eventRecord('user/message', 10, { content: [{ type: 'text', text: 'please verify' }] }),
      eventRecord('tool/call', 12, { callId: 'call-1', name: 'bash', arguments: JSON.stringify({ command: `curl -H "Authorization: Bearer ${MOCK_SECRET}"` }) }),
      eventRecord('tool/result', 13, { message: { role: 'tool', toolCallId: 'call-1', content: [{ type: 'text', text: `output ${MOCK_SECRET} done` }], isError: false } }),
      eventRecord('assistant/message', 14, { message: { role: 'assistant', content: [{ type: 'text', text: 'complete' }] } }),
    ]
    const { tools } = makeTools({
      state: () => ({ cursor: 14, active: false, running: false, queue: null, pendingInput: [] }),
      events: () => ({ records, hasMore: true, cursor: 14 }),
    })
    const result = await tools.session_bridge_read_evidence.execute({ sessionId: 'sess-alpha' }, SELF_EXEC)
    assert.equal(result.records.length, 2)
    assert.equal(result.records[0].kind, 'tool-call')
    assert.equal(result.records[0].name, 'bash')
    assert.equal(result.records[0].redacted, true)
    assert.equal(result.records[0].text.includes(MOCK_SECRET), false)
    assert.match(result.records[0].text, /\[REDACTED\]/)
    assert.equal(result.records[1].kind, 'tool-result')
    assert.equal(result.records[1].callId, 'call-1')
    assert.equal(result.records[1].isError, false)
    assert.equal(result.records[1].text.includes(MOCK_SECRET), false)
    assert.match(result.records[1].text, /\[REDACTED\]/)
    assert.equal(result.hasMore, true)
  })

  it('filters evidence by afterSeq and bounds record count', async () => {
    const records = [1, 2, 3, 4].map((n) => eventRecord('tool/call', n, { callId: `c${n}`, name: 'read', arguments: `{"path":"f${n}"}` }))
    const { tools } = makeTools({ events: () => ({ records, hasMore: false, cursor: 4 }) })
    const result = await tools.session_bridge_read_evidence.execute({ sessionId: 'sess-alpha', afterSeq: 1, maxRecords: 2 }, SELF_EXEC)
    assert.deepEqual(result.records.map((r) => r.seq), [3, 4])
  })

  it('exposes extraction and redaction helpers', () => {
    const extracted = extractEvidenceRecord(eventRecord('tool/result', 5, { message: { content: [{ type: 'text', text: `token ${MOCK_SECRET}` }], isError: true, toolCallId: 'c5' } }))
    assert.equal(extracted.isError, true)
    assert.equal(extracted.redacted, true)
    assert.equal(redactSecrets(`api_key=${MOCK_SECRET}`).includes(MOCK_SECRET), false)
  })
})


function fakeExternalAdapter(overrides = {}) {
  const calls = { list: [], state: [], events: [], prompt: [], create: [], rename: [], applyModelSelection: [], modelCatalog: 0, wait: [] }
  const sessions = new Map([
    ['opd-target', { sessionId: 'opd-target', title: 'OPD - KT: DS Editor', agentPreset: 'deep-scan-editor', cwd: '/work/project', provider: 'vendor-a', model: 'model-x', reasoningEffort: 'high', running: false }],
  ])
  const adapter = {
    id: 'opencode',
    code: 'OPD',
    label: 'OpenCode Desktop',
    capabilities: { list: true, create: true, rename: true, prompt: true, modelList: true, selectModel: true },
    availability: () => ({ available: true, reason: null }),
    async list(request) {
      calls.list.push(request)
      return { items: [...sessions.values()].map((s) => ({
        harnessId: 'opencode',
        sessionId: s.sessionId,
        title: s.title,
        origin: undefined,
        updatedAt: 100,
        running: s.running,
        agentAvailable: true,
        blank: false,
        cwd: s.cwd,
        projections: {
          kind: 'sequenced',
          values: {
            title: s.title,
            agentPreset: s.agentPreset,
            permissions: { currentValue: 'opencode-session' },
            modelSelection: { lastUsed: { provider: s.provider, model: s.model, reasoningEffort: s.reasoningEffort } },
          },
        },
      })) }
    },
    async state(request) {
      calls.state.push(request)
      return { cursor: 3, active: false, running: false, queue: [], pendingInput: [] }
    },
    async events(request) {
      calls.events.push(request)
      return { records: [], hasMore: false, cursor: 0 }
    },
    async wait(request) {
      calls.wait.push(request)
      return { reason: 'idle', state: { cursor: 3, active: false, running: false, queue: [], pendingInput: [] }, output: { records: [], truncated: false } }
    },
    async prompt(request) {
      calls.prompt.push(request)
      return { accepted: true }
    },
    async create(request) {
      calls.create.push(request)
      const sessionId = overrides.createdId ?? 'opd-new'
      sessions.set(sessionId, { sessionId, title: request.title, agentPreset: request.agentPreset, cwd: request.cwd, provider: null, model: null, reasoningEffort: null, running: false })
      return { sessionId, agentPreset: request.agentPreset, title: request.title }
    },
    async rename(request) {
      calls.rename.push(request)
      const session = sessions.get(request.sessionId)
      if (session) session.title = request.title
      return { title: request.title, seq: 0 }
    },
    async modelCatalog() {
      calls.modelCatalog += 1
      return {
        defaultProvider: 'vendor-a',
        defaultModel: 'model-x',
        defaultReasoningEffort: 'high',
        groups: [
          {
            id: 'vendor-a',
            name: 'Vendor A',
            models: [
              { id: 'model-x', name: 'Model X', reasoningEfforts: ['high', 'max'], defaultReasoningEffort: 'high' },
              { id: 'model-y', name: 'Model Y', reasoningEfforts: [], defaultReasoningEffort: null },
            ],
          },
        ],
        failures: [],
      }
    },
    async readModelSelection(sessionId) {
      const s = sessions.get(sessionId)
      return s ? { provider: s.provider, model: s.model, reasoningEffort: s.reasoningEffort } : null
    },
    async applyModelSelection(sessionId, selection) {
      calls.applyModelSelection.push({ sessionId, selection })
      const s = sessions.get(sessionId)
      const previous = s ? { provider: s.provider, model: s.model, reasoningEffort: s.reasoningEffort } : null
      if (s) {
        s.provider = selection.provider
        s.model = selection.model
        s.reasoningEffort = selection.reasoningEffort ?? null
      }
      return { previous, selected: { ...selection } }
    },
  }
  return { adapter, calls, sessions }
}

describe('cross-harness bridge, naming and model governance', () => {
  it('lists harness adapters with capabilities and benchmark registry placeholders', async () => {
    const fake = fakeExternalAdapter()
    const { tools } = makeTools({ harnesses: { opencode: fake.adapter } })
    const result = await tools.session_bridge_harnesses.execute({}, SELF_EXEC)
    const byId = Object.fromEntries(result.harnesses.map((h) => [h.id, h]))
    assert.equal(byId.dsh.code, 'DSH')
    assert.equal(byId.opencode.code, 'OPD')
    for (const removed of ['legacy-cli', 'other-cli']) assert.equal(removed in byId, false)
    assert.equal(byId.opencode.available, true)
    assert.equal(byId.dsh.benchmark.scores && Object.keys(byId.dsh.benchmark.scores).length, 0)
  })

  it('lists and inspects external harness sessions with harness fields', async () => {
    const fake = fakeExternalAdapter()
    const { tools } = makeTools({ harnesses: { opencode: fake.adapter } })
    const listed = await tools.session_bridge_list.execute({ harness: 'opd', query: 'editor' }, SELF_EXEC)
    assert.equal(listed.total, 1)
    assert.equal(listed.sessions[0].harness, 'opencode')
    assert.equal(listed.sessions[0].harnessCode, 'OPD')
    assert.equal(listed.sessions[0].agentPreset, 'deep-scan-editor')
    assert.equal(listed.sessions[0].permissionPreset, 'opencode-session')
    const inspected = await tools.session_bridge_inspect.execute({ harness: 'OPD', sessionId: 'opd-target' }, SELF_EXEC)
    assert.equal(inspected.harness, 'opencode')
    assert.equal(inspected.harnessCode, 'OPD')
    assert.equal(inspected.cwd, '/work/project')
    assert.equal(inspected.cursor, 3)
  })

  it('lets Coordinator create and auto-rename a role session under the naming convention without approval', async () => {
    const fake = fakeExternalAdapter()
    const questions = choose('No')
    const { tools } = makeTools({ harnesses: { opencode: fake.adapter }, userQuestions: questions })
    const created = await tools.session_bridge_create.execute({
      harness: 'opencode',
      cwd: '/work/project',
      agentPreset: 'egm',
      projectCode: 'KS',
    }, execFor('sess-self', 'orchestrator'))
    assert.equal(created.harness, 'opencode')
    assert.equal(created.harnessCode, 'OPD')
    assert.equal(created.title, 'OPD - KS: QA')
    assert.equal(created.sessionId, 'opd-new')
    assert.match(created.nextStep, /kentaur_flow_preflight/)
    assert.deepEqual(fake.calls.create, [{ cwd: '/work/project', agentPreset: 'egm', title: 'OPD - KS: QA' }])
    assert.deepEqual(fake.calls.rename[0], { sessionId: 'opd-new', title: 'OPD - KS: QA' })

    const renamed = await tools.session_bridge_rename.execute({
      harness: 'opencode', sessionId: 'opd-new', title: 'OPD - KF: QA',
    }, execFor('sess-self', 'orchestrator'))
    assert.equal(renamed.title, 'OPD - KF: QA')
    assert.equal(renamed.harnessCode, 'OPD')
    assert.equal(renamed.humanApproved, false)
    assert.equal(renamed.autoNamed, true)
    assert.equal(questions.calls.length, 0)
    assert.deepEqual(fake.calls.rename.at(-1), { sessionId: 'opd-new', title: 'OPD - KF: QA' })

    await assert.rejects(
      tools.session_bridge_rename.execute({ harness: 'opencode', sessionId: 'opd-new', title: 'OPD - KF: QA' }, execFor('sess-self', 'kflow')),
      (error) => error instanceof ToolInputError && /selected "No"/.test(error.message),
    )
    assert.equal(questions.calls.length, 1, 'Leader cannot auto-rename a Coordinator-created session without human Yes')
  })

  it('refuses naming violations and Tester root creation for external harnesses', async () => {
    const fake = fakeExternalAdapter()
    const { tools } = makeTools({ harnesses: { opencode: fake.adapter } })
    const exec = execFor('sess-self', 'orchestrator')
    await assert.rejects(
      tools.session_bridge_create.execute({ harness: 'opencode', cwd: '/work', agentPreset: 'designer', projectCode: 'KT', title: 'bad' }, exec),
      (error) => error instanceof ToolInputError && /naming convention/.test(error.message),
    )
    await assert.rejects(
      tools.session_bridge_create.execute({ harness: 'opencode', cwd: '/work', agentPreset: 'tester', projectCode: 'KT' }, exec),
      (error) => error instanceof ToolInputError && /QA-only subagent/.test(error.message),
    )
    await assert.rejects(
      tools.session_bridge_create.execute({ harness: 'opencode', cwd: '/work', agentPreset: 'designer' }, exec),
      (error) => error instanceof ToolInputError && /project code is missing/.test(error.message),
    )
    assert.equal(fake.calls.create.length, 0)
  })

  it('hides non-allowlisted external models and requires Leader-only triple approval for an exception', async () => {
    const fake = fakeExternalAdapter()
    const questions = choose('Approve')
    const { tools } = makeTools({ harnesses: { opencode: fake.adapter }, userQuestions: questions })
    const models = await tools.session_bridge_models.execute({ harness: 'opencode' }, SELF_EXEC)
    assert.equal(models.defaultProvider, null)
    assert.equal(models.defaultModel, null)
    assert.deepEqual(models.groups, [])

    const coordinator = execFor('sess-self', 'orchestrator')
    const evidence = [{
      sourceUrl: 'https://artificialanalysis.ai/models/model-y',
      checkedAt: '2026-12-20T00:00:00Z',
      summary: 'External model benchmark and pricing evidence',
      scores: { coding: 85 },
    }]
    await assert.rejects(
      tools.session_bridge_select_model.execute({
        harness: 'opencode', sessionId: 'opd-target', provider: 'vendor-a', model: 'model-y', inputPricePerMillion: 0.5, outputPricePerMillion: 0.5,
      }, coordinator),
      (error) => error instanceof ToolInputError && /rationale/.test(error.message),
    )
    await assert.rejects(
      tools.session_bridge_select_model.execute({
        harness: 'opencode', sessionId: 'opd-target', provider: 'vendor-a', model: 'model-y', rationale: 'fit',
        inputPricePerMillion: 0.5, outputPricePerMillion: 0.5,
      }, coordinator),
      (error) => error instanceof ToolInputError && /benchmarkEvidence/.test(error.message),
    )
    await assert.rejects(
      tools.session_bridge_select_model.execute({
        harness: 'opencode', sessionId: 'opd-target', provider: 'vendor-a', model: 'model-y',
        rationale: 'Coordinator attempts a non-allowlisted route',
        benchmarkEvidence: evidence,
        inputPricePerMillion: 0.5, outputPricePerMillion: 0.5,
        taskId: 'task-ext-1',
      }, coordinator),
      (error) => error instanceof ToolInputError && /only Leader \(kflow\) may request/.test(error.message),
    )
    assert.deepEqual(fake.calls.applyModelSelection, [])
    assert.equal(questions.calls.length, 0, 'Coordinator is refused before any approval prompt')

    const leaderSelected = await tools.session_bridge_select_model.execute({
      harness: 'opencode', sessionId: 'opd-target', provider: 'vendor-a', model: 'model-x', reasoningEffort: 'high', taskTier: 'hard',
      rationale: 'Leader requests a named exception for deep editor work',
      benchmarkEvidence: [{
        sourceUrl: 'https://opencode.ai/docs/',
        summary: 'Provider docs confirm model and effort support',
      }],
      inputPricePerMillion: 0.5, outputPricePerMillion: 0.5,
      taskId: 'task-ext-1',
    }, execFor('sess-self', 'kflow'))
    assert.equal(leaderSelected.actor, 'kflow')
    assert.equal(leaderSelected.model, 'model-x')
    assert.equal(leaderSelected.reasoningEffort, 'high')
    assert.equal(leaderSelected.tier, 'exception')
    assert.equal(leaderSelected.policyStatus, 'approval-required')
    assert.equal(leaderSelected.modelApproval.required, true)
    assert.equal(leaderSelected.modelApproval.status, 'approved')
    assert.equal(leaderSelected.modelApproval.confirmations, 3)
    assert.equal(leaderSelected.modelApproval.role, 'deep-scan-editor')
    assert.equal(leaderSelected.modelApproval.taskId, 'task-ext-1')
    assert.match(leaderSelected.modelApproval.costImpact, /input \$0\.5 \/ 1M tokens, output \$0\.5 \/ 1M tokens/)
    assert.match(leaderSelected.modelApproval.grantId, /^mg-/)
    assert.equal(leaderSelected.taskProfile, 'deep-code')
    assert.equal(leaderSelected.audit.recorded, true)
    assert.deepEqual(fake.calls.applyModelSelection.at(-1), {
      sessionId: 'opd-target', selection: { provider: 'vendor-a', model: 'model-x', reasoningEffort: 'high' },
    })
    assert.equal(questions.calls.length, 3, 'all three fresh Leader UI confirmations were required')
    for (const [index, request] of questions.calls.entries()) {
      assert.equal(request.questions.length, 1)
      const question = request.questions[0]
      assert.equal(question.header, `Approve model exception ${index + 1}/3`)
      assert.match(question.question, /vendor-a\/model-x/)
      assert.match(question.question, /Role: deep-scan-editor/)
      assert.match(question.question, /Target session: opd-target/)
      assert.match(question.question, /Task\/run: task-ext-1/)
      assert.match(question.question, /Reason: Leader requests a named exception/)
      assert.match(question.question, /Cost\/usage impact: input \$0\.5/)
      assert.deepEqual(question.options.map((option) => option.label), ['Approve', 'No'])
    }

    await assert.rejects(
      tools.session_bridge_select_model.execute({
        harness: 'opencode', sessionId: 'opd-target', provider: 'vendor-a', model: 'model-x', reasoningEffort: 'turbo',
        rationale: 'effort validation', benchmarkEvidence: evidence, taskId: 'task-ext-2',
      }, execFor('sess-self', 'kflow')),
      (error) => error instanceof ToolInputError && /not supported/.test(error.message),
    )
    await assert.rejects(
      tools.session_bridge_select_model.execute({
        harness: 'opencode', sessionId: 'opd-target', provider: 'vendor-a', model: 'model-x',
        rationale: 'role guard', benchmarkEvidence: evidence, taskId: 'task-ext-3',
      }, execFor('sess-self', 'designer')),
      (error) => error instanceof ToolInputError && /require Leader \(kflow\) or Coordinator \(orchestrator\)/.test(error.message),
    )
    assert.equal(questions.calls.length, 3, 'invalid effort and non-manager roles fail before prompting')
  })

  it('requires explicit sessionId for external rename/self model and sends with external permission guard', async () => {
    const fake = fakeExternalAdapter()
    const questions = choose('Yes')
    const { tools } = makeTools({ harnesses: { opencode: fake.adapter }, userQuestions: questions })
    await assert.rejects(
      tools.session_bridge_rename.execute({ harness: 'opencode', title: 'OPD - KT: QA' }, execFor('sess-self', 'orchestrator')),
      (error) => error instanceof ToolInputError && /sessionId is required/.test(error.message),
    )
    await assert.rejects(
      tools.session_bridge_select_model.execute({ harness: 'opencode', provider: 'vendor-a', model: 'model-x' }, execFor('sess-self', 'orchestrator')),
      (error) => error instanceof ToolInputError && /sessionId is required/.test(error.message),
    )
    const sent = await tools.session_bridge_send.execute({
      harness: 'opencode',
      sessionId: 'opd-target',
      text: 'Hello external editor',
      expectedCwd: '/work/project',
      expectedAgentPreset: 'deep-scan-editor',
      expectedPermission: 'opencode-session',
    }, execFor('sess-self', 'orchestrator'))
    assert.equal(sent.accepted, true)
    assert.equal(sent.guardDecision, 'match')
    assert.deepEqual(fake.calls.prompt.at(-1).content, [{ type: 'text', text: 'Hello external editor' }])
    assert.deepEqual(fake.calls.state.at(-1), { sessionId: 'opd-target' })
  })
})
