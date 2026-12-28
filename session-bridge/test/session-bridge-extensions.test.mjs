/**
 * Extension tests for dsh-session-bridge: verified list/inspect metadata,
 * session creation, self/manager rename and session-local model selection,
 * expected-role send guards, and redacted tool evidence.
 */

import assert from 'node:assert/strict'
import path from 'node:path'
import { describe, it } from 'node:test'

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

const SELF_EXEC = { signal: new AbortController().signal, agent: { id: 'sess-self', session: { id: 'sess-self' }, ctx: {} } }
const MOCK_SECRET = ['sk', 'bridgeextensionsecret1234567890'].join('-')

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
      session: { id, header: {} },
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
      log: () => {},
    }).map((definition) => [definition.name, definition]),
  )
  return { tools, calls, getAgent, workspacesByPath, workspacesById, workspaceCalls }
}

function execFor(sessionId = 'sess-self', preset) {
  return {
    signal: new AbortController().signal,
    agent: { id: sessionId, session: { id: sessionId }, ctx: { __preset: preset } },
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

function eventRecord(type, seq, data) {
  return { type: 'event', event: { type, seq, time: 1700000000000 + seq * 1000, data } }
}

describe('extension inventory', () => {
  it('registers all thirteen bridge tools, manager presets and model-approval schema', () => {
    const { tools } = makeTools()
    assert.deepEqual(Object.keys(tools).sort(), [...TOOL_NAMES].sort())
    assert.equal(TOOL_NAMES.length, 13)
    assert.deepEqual([...MANAGER_PRESETS], ['kflow', 'orchestrator'])
    assert.equal(TOOL_NAMES.includes('session_bridge_harnesses'), true)
    assert.deepEqual([...GUARD_DECISIONS], ['Fix first', 'Proceed once', 'Stop'])
    assert.equal(tools.session_bridge_send.parameters.required.includes('expectedCwd'), true)
    assert.equal(tools.session_bridge_send.parameters.required.includes('expectedAgentPreset'), true)
    assert.equal(tools.session_bridge_send.parameters.required.includes('expectedPermission'), true)
    assert.equal(tools.session_bridge_select_model.parameters.properties.error.type, 'string')
    assert.equal(tools.session_bridge_select_model.parameters.properties.approvalRef.type, 'string')
    assert.equal(tools.session_bridge_create.parameters.properties.projectCode.type, 'string')
    assert.equal(tools.session_bridge_list.parameters.properties.harness.type, 'string')
    assert.equal(tools.session_bridge_rename.timeoutMs, undefined, 'human rename approval must not expire at 30s')
    assert.equal(tools.session_bridge_select_model.timeoutMs, 30000, 'Coordinator applies Leader-approved model change without a human prompt')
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
        list: () => ({ items: [row({ sessionId: 'sess-target' })] }),
        userQuestions: questions,
      })
      const result = await tools.session_bridge_rename.execute(
        { sessionId: 'sess-target', title: 'Renamed target' },
        execFor('sess-self', preset),
      )
      assert.deepEqual(result, { harness: 'dsh', harnessCode: 'DSH', sessionId: 'sess-target', title: 'Renamed target', seq: 7, humanApproved: true, autoNamed: false })
      assert.deepEqual(calls.rename, [{ sessionId: 'sess-target', title: 'Renamed target' }])
      assert.equal(questions.calls.length, 1)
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
        list: () => ({ items: [row({ sessionId: 'sess-target' })] }),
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
      list: () => ({ items: [row({ sessionId: 'sess-target' })] }),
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
      const title = listCalls === 1 ? 'Alpha Report' : 'Alpha Renamed Meanwhile'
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
      list: () => ({ items: [titleRow()] }),
      userQuestions: questions,
    })
    const result = await tools.session_bridge_rename.execute(
      { sessionId: 'sess-target', title: 'Renamed target' },
      execFor('sess-self', 'orchestrator'),
    )
    assert.deepEqual(result, { harness: 'dsh', harnessCode: 'DSH', sessionId: 'sess-target', title: 'Renamed target', seq: 7, humanApproved: true, autoNamed: false })
    assert.equal(questions.calls.length, 2)
    assert.equal(questions.calls[0].questions[0].question.includes('Current title: Alpha Report'), true)
    assert.equal(questions.calls[1].questions[0].question.includes('Current title: Alpha Renamed Meanwhile'), true)
    assert.match(questions.calls[1].questions[0].question, /Target title changed while awaiting approval/)
    assert.equal(questions.calls[1].questions[0].question.includes('No rename was applied'), true)
    assert.equal(calls.rename.length, 1)
    assert.deepEqual(calls.rename[0], { sessionId: 'sess-target', title: 'Renamed target' })
  })
})

describe('session_bridge_models and session_bridge_select_model', () => {
  it('lists provider groups, reasoning efforts, defaults and failures', async () => {
    const { tools, calls } = makeTools()
    const result = await tools.session_bridge_models.execute({}, SELF_EXEC)
    assert.equal(result.defaultProvider, 'opencode-go')
    assert.equal(result.defaultModel, 'deepseek-v4.1-flash')
    assert.equal(result.defaultReasoningEffort, 'max')
    assert.equal(result.groups.length, 2)
    assert.deepEqual(result.groups[0].models[0].reasoningEfforts, ['max', 'high'])
    assert.equal(result.groups[0].models[0].defaultReasoningEffort, 'max')
    assert.deepEqual(result.groups[0].models[1].reasoningEfforts, [])
    assert.equal(result.groups[0].models[1].defaultReasoningEffort, null)
    assert.deepEqual(result.failures, [{ id: 'broken', name: 'Broken Provider', message: 'HTTP 403' }])
    assert.equal(calls.modelCatalog.length, 1)
    await assert.rejects(
      tools.session_bridge_models.execute({}, { signal: new AbortController().signal }),
      (error) => error instanceof ToolInputError && /live Agent/.test(error.message),
    )
  })

  it('selects a session-local model/effort for self without approval or global selectModel', async () => {
    const questions = mockUserQuestions()
    const { tools, calls } = makeTools({ userQuestions: questions })
    const result = await tools.session_bridge_select_model.execute({
      provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'max',
    }, execFor('sess-self', 'designer'))
    assert.deepEqual(result, {
      harness: 'dsh',
      harnessCode: 'DSH',
      sessionId: 'sess-self',
      provider: 'opencode-go',
      model: 'deepseek-v4.1-flash',
      reasoningEffort: 'max',
      previousProvider: 'opencode-go',
      previousModel: 'old-model',
      previousReasoningEffort: 'high',
      localOnly: true,
      leaderApproved: false,
      approvalRef: null,
    })
    assert.equal(calls.selectModel.length, 0)
    assert.equal(questions.calls.length, 0, 'self changes need no human prompt')
    assert.deepEqual(calls.resolveAgent, ['sess-self'])
    assert.deepEqual(calls.modelSelect, [{
      sessionId: 'sess-self',
      selection: { provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'max' },
    }])
  })

  it('supports omitting effort (model default) and rejects unknown provider/model/effort before resolving', async () => {
    const { tools, calls } = makeTools()
    const result = await tools.session_bridge_select_model.execute({
      provider: 'opencode-go', model: 'hy4-flash',
    }, execFor('sess-self', 'kflow'))
    assert.equal(result.reasoningEffort, null)
    assert.equal(result.leaderApproved, false)
    assert.deepEqual(calls.modelSelect[0].selection, { provider: 'opencode-go', model: 'hy4-flash' })

    const fresh = makeTools()
    for (const args of [
      { provider: 'missing', model: 'x' },
      { provider: 'opencode-go', model: 'missing' },
      { provider: 'opencode-go', model: 'hy4-flash', reasoningEffort: 'max' },
    ]) {
      await assert.rejects(
        fresh.tools.session_bridge_select_model.execute(args, execFor('sess-self', 'designer')),
        (error) => error instanceof ToolInputError,
      )
    }
    assert.equal(fresh.calls.resolveAgent.length, 0)
    assert.equal(fresh.calls.modelSelect.length, 0)
  })

  it('applies Leader-approved cross-session model changes only through Coordinator without a human prompt', async () => {
    const questions = mockUserQuestions()
    const { tools, calls } = makeTools({
      list: () => ({ items: [row({ sessionId: 'sess-target' })] }),
      userQuestions: questions,
    })
    const changed = await tools.session_bridge_select_model.execute({
      sessionId: 'sess-target',
      provider: 'commandcode',
      model: 'cc-model',
      reasoningEffort: 'default',
      error: 'HTTP 403 from provider for previous route',
      approvalRef: 'bridge-msg-123',
    }, execFor('sess-self', 'orchestrator'))
    assert.deepEqual(changed, {
      harness: 'dsh',
      harnessCode: 'DSH',
      sessionId: 'sess-target',
      provider: 'commandcode',
      model: 'cc-model',
      reasoningEffort: 'default',
      previousProvider: 'opencode-go',
      previousModel: 'old-model',
      previousReasoningEffort: 'high',
      localOnly: true,
      leaderApproved: true,
      approvalRef: 'bridge-msg-123',
    })
    assert.equal(calls.selectModel.length, 0, 'global default model selection is never called')
    assert.deepEqual(calls.resolveAgent, ['sess-target'])
    assert.deepEqual(calls.modelSelect, [{
      sessionId: 'sess-target',
      selection: { provider: 'commandcode', model: 'cc-model', reasoningEffort: 'default' },
    }])
    assert.equal(questions.calls.length, 0, 'Coordinator applies Leader-approved change without a second human prompt')
  })

  it('refuses non-Coordinator cross-session model changes, missing approvalRef/error and secret-shaped inputs', async () => {
    for (const preset of ['kflow', 'deep-scan-editor', 'wide-scan-editor', 'designer', 'custodian']) {
      const questions = mockUserQuestions()
      const { tools, calls } = makeTools({
        list: () => ({ items: [row({ sessionId: 'sess-target' })] }),
        userQuestions: questions,
      })
      await assert.rejects(
        tools.session_bridge_select_model.execute({
          sessionId: 'sess-target', provider: 'commandcode', model: 'cc-model', error: 'HTTP 403 region error', approvalRef: 'ref-1',
        }, execFor('sess-self', preset)),
        (error) => error instanceof ToolInputError && /Coordinator/.test(error.message),
      )
      assert.equal(calls.resolveAgent.length, 0)
      assert.equal(calls.modelSelect.length, 0)
      assert.equal(questions.calls.length, 0)
    }
    const list = () => ({ items: [row({ sessionId: 'sess-target' })] })
    for (const missing of [
      { sessionId: 'sess-target', provider: 'commandcode', model: 'cc-model', error: 'context overflow' },
      { sessionId: 'sess-target', provider: 'commandcode', model: 'cc-model', approvalRef: 'ref-1' },
    ]) {
      const { tools, calls } = makeTools({ list })
      await assert.rejects(
        tools.session_bridge_select_model.execute(missing, execFor('sess-self', 'orchestrator')),
        (error) => error instanceof ToolInputError,
      )
      assert.equal(calls.modelSelect.length, 0)
    }
    for (const bad of [
      { sessionId: 'sess-target', provider: 'commandcode', model: 'cc-model', error: `failed with ${MOCK_SECRET}`, approvalRef: 'ref-1' },
      { sessionId: 'sess-target', provider: 'commandcode', model: 'cc-model', error: 'HTTP 403', approvalRef: `ref ${MOCK_SECRET}` },
    ]) {
      const { tools, calls } = makeTools({ list })
      await assert.rejects(
        tools.session_bridge_select_model.execute(bad, execFor('sess-self', 'orchestrator')),
        (error) => error instanceof ToolInputError && /secret-shaped/.test(error.message),
      )
      assert.equal(calls.modelSelect.length, 0)
    }
  })

  it('rejects read-back mismatches instead of claiming the selection succeeded', async () => {
    const { tools, calls } = makeTools({
      agentFor: (id, recorded) => ({
        id,
        session: { id, header: {} },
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
      }, execFor('sess-self', 'kflow')),
      (error) => error instanceof ToolInputError && /read-back mismatch/.test(error.message),
    )
    assert.equal(calls.modelSelect.length, 1)
    assert.equal(calls.selectModel.length, 0)
  })

  it('reports Host rejection with error guidance and rejects unresolved/unreadable agents', async () => {
    const rejected = makeTools({
      llm: { resolveCallConfig: async () => { throw new Error('route disabled by HTTP 403 region rule') } },
    })
    await assert.rejects(
      rejected.tools.session_bridge_select_model.execute({
        provider: 'opencode-go', model: 'hy4-flash',
      }, execFor('sess-self', 'kflow')),
      (error) => error instanceof ToolInputError &&
        /model selection rejected by the Host: route disabled/.test(error.message) &&
        /blocked route\/region error/.test(error.message),
    )
    assert.equal(rejected.calls.modelSelect.length, 0)

    const unresolved = makeTools({ resolveAgent: async () => ({ error: { message: 'agent busy' } }) })
    await assert.rejects(
      unresolved.tools.session_bridge_select_model.execute({
        provider: 'opencode-go', model: 'hy4-flash',
      }, execFor('sess-self', 'designer')),
      (error) => error instanceof ToolInputError && /could not be resolved: agent busy/.test(error.message),
    )
    const unselectable = makeTools({ agentFor: (id) => ({ id, session: { id }, ctx: {}, model: {} }) })
    await assert.rejects(
      unselectable.tools.session_bridge_select_model.execute({
        provider: 'opencode-go', model: 'hy4-flash',
      }, execFor('sess-self', 'designer')),
      (error) => error instanceof ToolInputError && /has no selectable Agent model/.test(error.message),
    )
    const unreadable = makeTools({ agentFor: (id) => ({ id, session: { id }, ctx: {}, model: { select() {} } }) })
    await assert.rejects(
      unreadable.tools.session_bridge_select_model.execute({
        provider: 'opencode-go', model: 'hy4-flash',
      }, execFor('sess-self', 'designer')),
      (error) => error instanceof ToolInputError && /cannot read back its current model/.test(error.message),
    )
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
      list: () => ({ items: [row({ sessionId: 'sess-target' })] }),
      userQuestions: questions,
    })
    const result = await tools.session_bridge_send.execute({
      sessionId: 'sess-target',
      text: 'review',
      expectedCwd: '/wrong/folder',
      expectedAgentPreset: 'deep-scan-editor',
      expectedPermission: 'danger-full-access',
    }, SELF_EXEC)
    assert.equal(result.accepted, true)
    assert.equal(result.guardDecision, 'Proceed once')
    assert.equal(calls.prompt.length, 1)
    assert.equal(questions.calls.length, 1)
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
        list: () => ({ items: [row({ sessionId: 'sess-target' })] }),
        userQuestions: chosen,
      })
      await assert.rejects(
        run.tools.session_bridge_send.execute({
          sessionId: 'sess-target',
          text: 'review',
          ...GUARDS,
          expectedCwd: '/wrong/folder',
        }, SELF_EXEC),
        (error) => error instanceof ToolInputError && error.message.includes(decision),
      )
      assert.equal(run.calls.prompt.length, 0)
      assert.equal(chosen.calls.length, 1)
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
        list: () => ({ items: [row({ sessionId: 'sess-target' })] }),
        userQuestions: questions,
      })
      await assert.rejects(
        tools.session_bridge_send.execute({
          sessionId: 'sess-target',
          text: 'review',
          ...GUARDS,
          expectedCwd: '/wrong/folder',
        }, SELF_EXEC),
        (error) => error instanceof ToolInputError && pattern.test(error.message),
      )
      assert.equal(calls.prompt.length, 0)
    }
    const unavailable = makeTools({ list: () => ({ items: [row({ sessionId: 'sess-target' })] }) })
    await assert.rejects(
      unavailable.tools.session_bridge_send.execute({
        sessionId: 'sess-target',
        text: 'review',
        ...GUARDS,
        expectedCwd: '/wrong/folder',
      }, SELF_EXEC),
      (error) => error instanceof ToolInputError && /userQuestions UI service, which is unavailable/.test(error.message),
    )
    assert.equal(unavailable.calls.prompt.length, 0)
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
    const { tools, calls } = makeTools({
      list: () => ({ items: [row({ sessionId: 'sess-target' })] }),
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
        /only Leader asks the human/.test(error.message),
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

  it('validates external model catalog reasoningEfforts and applies Leader-approved cross-session changes', async () => {
    const fake = fakeExternalAdapter()
    const { tools } = makeTools({ harnesses: { opencode: fake.adapter } })
    const models = await tools.session_bridge_models.execute({ harness: 'opencode' }, SELF_EXEC)
    assert.equal(models.defaultProvider, 'vendor-a')
    assert.equal(models.defaultModel, 'model-x')
    assert.deepEqual(models.groups[0].models[0].reasoningEfforts, ['high', 'max'])

    const coordinator = execFor('sess-self', 'orchestrator')
    const selected = await tools.session_bridge_select_model.execute({
      harness: 'opencode', sessionId: 'opd-target', provider: 'vendor-a', model: 'model-y',
      approvalRef: 'leader-msg-42', error: 'HTTP 403 on previous route',
    }, coordinator)
    assert.equal(selected.harness, 'opencode')
    assert.equal(selected.harnessCode, 'OPD')
    assert.equal(selected.leaderApproved, true)
    assert.equal(selected.approvalRef, 'leader-msg-42')
    assert.deepEqual(fake.calls.applyModelSelection.at(-1), {
      sessionId: 'opd-target', selection: { provider: 'vendor-a', model: 'model-y' },
    })

    await assert.rejects(
      tools.session_bridge_select_model.execute({
        harness: 'opencode', sessionId: 'opd-target', provider: 'vendor-a', model: 'model-x', reasoningEffort: 'turbo',
        approvalRef: 'leader-msg-43', error: 'HTTP 403',
      }, coordinator),
      (error) => error instanceof ToolInputError && /not supported/.test(error.message),
    )
    await assert.rejects(
      tools.session_bridge_select_model.execute({
        harness: 'opencode', sessionId: 'opd-target', provider: 'vendor-a', model: 'model-x',
        approvalRef: 'leader-msg-43', error: 'HTTP 403',
      }, execFor('sess-self', 'kflow')),
      (error) => error instanceof ToolInputError && /Coordinator/.test(error.message),
    )
    await assert.rejects(
      tools.session_bridge_select_model.execute({
        harness: 'opencode', sessionId: 'opd-target', provider: 'vendor-a', model: 'model-x',
      }, coordinator),
      (error) => error instanceof ToolInputError && /approvalRef/.test(error.message),
    )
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
      tools.session_bridge_select_model.execute({ harness: 'opencode', provider: 'vendor-a', model: 'model-x', approvalRef: 'r', error: 'e' }, execFor('sess-self', 'orchestrator')),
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
