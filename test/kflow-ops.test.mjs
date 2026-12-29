/**
 * Unit tests for the KFlow operations plugin: read-only preflight,
 * Designer Mode AI Studio preflight, the durable run ledger, the universal
 * Taste/Agent rulebook tools and the Researcher boundary. Uses temporary
 * directories and mocked Host services; never contacts DSH or target files.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, it } from 'node:test'

import {
  EDITOR_PRESETS,
  GRAPHIFY_COMMAND_NAME,
  GRAPHIFY_QUERY_TOOLS,
  INTERNET_MODE_PRESET,
  HUMAN_QUESTION_TOOLS,
  INTERNET_ONLY_TOOLS,
  PLAYWRIGHT_DENIED_TOOLS,
  PLAYWRIGHT_TARGET_APPROVER_PRESETS,
  START_LOCKED_PRESETS,
  QA_BROWSER_PRESETS,
  TOOL_NAMES,
  apply,
  buildRulebookPrompt,
  configurePlaywrightTargetsForTests,
  containsSecretShape,
  createToolDefinitions,
  graphifyCommandRefusal,
  isInternetOnlyToolName,
  isTesterToolAllowed,
  playwrightApprovedTargets,
  playwrightTargetGuardRefusal,
  qaBrowserToolRefusal,
  qaToolRefusal,
  resetPlaywrightTargetsForTests,
  shouldHideGlobalTool,
} from '../plugin/index.js'
import {
  PlaywrightGuardError,
  assertTargetApprovable,
  createPlaywrightGuardState,
  createPlaywrightProxyServer,
  normalizeApprovedTarget,
} from '../plugin/playwright-guard.js'

const MOCK_SECRET = ['sk', 'testsecretvalue1234567890'].join('-')

let root
let previousRunsDir
let previousRulebookDir
let previousQaEvidenceDir

beforeEach(async () => {
  resetPlaywrightTargetsForTests()
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-ops-test-'))
  previousRunsDir = process.env.DSH_KFLOW_RUNS_DIR
  previousRulebookDir = process.env.DSH_RULEBOOK_DIR
  previousQaEvidenceDir = process.env.DSH_QA_EVIDENCE_DIR
  process.env.DSH_KFLOW_RUNS_DIR = path.join(root, 'runs')
  process.env.DSH_RULEBOOK_DIR = path.join(root, 'rulebook')
  process.env.DSH_QA_EVIDENCE_DIR = path.join(root, 'qa-evidence')
})

afterEach(async () => {
  if (previousRunsDir === undefined) delete process.env.DSH_KFLOW_RUNS_DIR
  else process.env.DSH_KFLOW_RUNS_DIR = previousRunsDir
  if (previousRulebookDir === undefined) delete process.env.DSH_RULEBOOK_DIR
  else process.env.DSH_RULEBOOK_DIR = previousRulebookDir
  if (previousQaEvidenceDir === undefined) delete process.env.DSH_QA_EVIDENCE_DIR
  else process.env.DSH_QA_EVIDENCE_DIR = previousQaEvidenceDir
  await fs.rm(root, { recursive: true, force: true })
})

function makeHarness({
  preset = 'kflow',
  permission = 'danger-full-access',
  subagents,
  toolsRegistry,
  userQuestions,
  shell,
  sandboxPolicy,
  shellEnv,
  sessionId = 'sess-eval',
  cwd = root,
  extraAgents = {},
  includeLeader = true,
  customSessionController,
} = {}) {
  let activePreset = preset
  let currentPermission = permission
  const specs = {
    'read-only': { sandbox: 'read-only', approval: 'ask' },
    'workspace-write': { sandbox: 'workspace-write', approval: 'ask' },
    'danger-full-access': { sandbox: 'danger-full-access', approval: 'never' },
  }
  const calls = { set: [], retire: [], targets: [] }
  const permissionService = {
    names: Object.keys(specs),
    current: () => currentPermission,
    resolve: (name) => specs[name],
    set: (_session, name) => {
      calls.set.push(name)
      currentPermission = name
    },
  }
  const agentPresets = { composedPreset: (agentCtx) => agentCtx?.__preset ?? activePreset }
  const sessionMap = new Map()
  const sessionRows = []
  if (includeLeader) {
    const leaderAgent = {
      id: 'sess-leader',
      session: { id: 'sess-leader', header: { cwd, agentPreset: 'kflow', origin: 'human' } },
      ctx: { __preset: 'kflow' },
    }
    sessionMap.set('sess-leader', leaderAgent)
    sessionRows.push({
      sessionId: 'sess-leader',
      origin: 'human',
      agentAvailable: true,
      cwd,
      projections: { kind: 'sequenced', values: { agentPreset: 'kflow', title: 'DSH - KT: Leader' } },
    })
  }
  for (const [id, spec] of Object.entries(extraAgents)) {
    const agentCwd = spec.cwd ?? cwd
    const extraAgent = {
      id,
      session: {
        id,
        header: {
          cwd: agentCwd,
          agentPreset: spec.preset,
          ...(spec.origin ? { origin: spec.origin } : {}),
          ...(spec.parentSession ? { parentSession: spec.parentSession } : {}),
        },
      },
      ctx: { __preset: spec.preset },
    }
    sessionMap.set(id, extraAgent)
    if (spec.list !== false) {
      sessionRows.push({
        sessionId: id,
        origin: spec.origin,
        agentAvailable: spec.agentAvailable !== false,
        cwd: agentCwd,
        projections: { kind: 'sequenced', values: { agentPreset: spec.preset, title: spec.title ?? id } },
      })
    }
  }
  const sessionController = customSessionController ?? {
    list: async () => ({ items: sessionRows }),
    resolveAgent: async (id) => {
      const found = sessionMap.get(id)
      return found ? { agent: found } : { error: { message: `session ${id} not found` } }
    },
  }
  const ctx = {
    tools: toolsRegistry,
    get: (key) => {
      if (key === 'permissionPresets') return permissionService
      if (key === 'agentPresets') return agentPresets
      if (key === 'subagents') return subagents
      if (key === 'tools') return toolsRegistry
      if (key === 'userQuestions') return userQuestions
      if (key === 'sessionController') return sessionController
      if (key === 'shell') return shell
      if (key === 'sandboxPolicy') return sandboxPolicy
      if (key === 'shellEnv') return shellEnv
      return undefined
    },
  }
  const tools = Object.fromEntries(createToolDefinitions(ctx).map((def) => [def.name, def]))
  const session = { id: sessionId, header: { cwd, ...(preset ? { agentPreset: preset } : {}) } }
  const agent = {
    id: sessionId,
    session,
    ctx: {},
    model: { current: () => ({ provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'max' }) },
  }
  const exec = { agent, signal: new AbortController().signal }
  return {
    ctx,
    tools,
    exec,
    calls,
    setPermission: (name) => { currentPermission = name },
    setPreset: (name) => { activePreset = name },
  }
}

function scopeFor() {
  return {
    path: root,
    host: 'test-host',
    account: 'test-user',
    services: ['svc'],
    mode: 'multi-stage/full-stack',
    designer: 'designer',
    models: { reviewer: 'a/b', coordinator: 'a/b', editor: 'a/b', qa: 'a/b', designer: 'a/b' },
    branch: 'main',
    budgetBaseline: 12,
    coordinator: 'sess-coordinator',
    editor: 'sess-editor',
    qa: 'sess-qa',
    designerSession: 'sess-designer',
    humanSaid: 'go',
  }
}

function evidenceFor(label, overrides = {}) {
  return {
    command: `probe-${label}`,
    cwd: root,
    exitCode: 0,
    output: `${label} ok`,
    ...overrides,
  }
}

function initRun(h, runId, extra = {}) {
  return h.tools.kflow_run_init.execute({
    runId,
    scope: scopeFor(),
    evidence: [evidenceFor('G0')],
    ...extra,
  }, h.exec)
}

function mockUserQuestions(answer = (request) => ({
  answers: [{ id: request.questions[0].id, selected: [], custom: 'I approve this waiver. Human Owner' }],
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

function approveRulebookQuestions() {
  return mockUserQuestions((request) => ({
    answers: [{ id: request.questions[0].id, selected: ['Approve'] }],
  }))
}

function waiverAnswer({
  decisionSelected = ['Yes'],
  decisionCustom,
  reason = 'I approve this waiver. Human Owner',
  includeReason = true,
} = {}) {
  return mockUserQuestions((request) => {
    const decision = request.questions.find((question) => question.id.startsWith('waiver-decision-'))
    const reasonQuestion = request.questions.find((question) => question.id.startsWith('waiver-reason-'))
    const answers = []
    if (decision) {
      answers.push({
        id: decision.id,
        selected: decisionSelected,
        ...(decisionCustom === undefined ? {} : { custom: decisionCustom }),
      })
    }
    if (includeReason && reasonQuestion) {
      answers.push({ id: reasonQuestion.id, selected: [], custom: reason })
    }
    return { answers }
  })
}

function approveWaiverQuestions(reason = 'I approve this waiver. Human Owner') {
  return waiverAnswer({ decisionSelected: ['Yes'], reason })
}

function chooseWaiver(decision, reason = 'I approve this waiver. Human Owner') {
  return waiverAnswer({ decisionSelected: [decision], reason })
}

function chooseRulebook(label) {
  return mockUserQuestions((request) => ({
    answers: [{ id: request.questions[0].id, selected: [label] }],
  }))
}

function customAnswer(custom) {
  return mockUserQuestions((request) => ({
    answers: [{ id: request.questions[0].id, selected: [], custom }],
  }))
}

function mockShell({
  exitCode = 0,
  stdout = 'host ok',
  stderr = '',
  stdoutTruncated = false,
  stderrTruncated = false,
  timedOut = false,
  aborted = false,
  sandboxMode = 'read-only',
  executeError,
} = {}) {
  const calls = { resolve: [], execute: [] }
  const shell = {
    sandboxMode,
    resolve(request) {
      calls.resolve.push(request)
      return {
        command: request.command,
        workdir: request.workdir ?? root,
        timeoutMs: request.timeoutMs ?? 30000,
        onExpiry: request.onExpiry ?? 'kill',
        stdoutMaxBytes: request.stdoutMaxBytes ?? 64000,
        sandboxPolicy: request.sandboxPolicy,
        signal: request.signal,
      }
    },
    async execute(spec) {
      calls.execute.push(spec)
      if (executeError) throw executeError
      return {
        async result() {
          return {
            exitCode: typeof exitCode === 'function' ? exitCode(spec) : exitCode,
            signal: null,
            timedOut,
            aborted,
            timeoutMs: spec.timeoutMs,
            stdout: { text: stdout, truncated: stdoutTruncated },
            stderr: { text: stderr, truncated: stderrTruncated },
            sandbox: { mode: 'read-only', denied: false },
          }
        },
      }
    },
  }
  return { shell, calls }
}

function mockSandboxPolicy(mode = 'read-only') {
  const calls = []
  return {
    calls,
    service: {
      resolve(request) {
        calls.push(request)
        return { mode, workspaceRoot: root }
      },
    },
  }
}

function aiStudioTools(targetsResult) {
  const calls = []
  const registry = {
    get(name) {
      if (name === 'kentaur_ai_studio_targets') {
        return {
          async execute() {
            calls.push('targets')
            return typeof targetsResult === 'function' ? targetsResult() : targetsResult
          },
        }
      }
      if (name === 'kentaur_ai_studio_screenshot') {
        return {
          async execute() {
            calls.push('screenshot')
            return { ok: true, path: '/tmp/shot.png' }
          },
        }
      }
      return undefined
    },
  }
  return { registry, calls }
}

describe('tool surface and apply()', () => {
  it('registers all nineteen ops tools and mandatory prompt sections', () => {
    assert.equal(TOOL_NAMES.length, 19)
    assert.ok(TOOL_NAMES.includes('designer_preflight'))
    assert.ok(TOOL_NAMES.includes('kflow_workspace_context'))
    assert.ok(!TOOL_NAMES.some((name) => /reviewer/i.test(name)))
    assert.ok(TOOL_NAMES.includes('rulebook_add'))
    assert.ok(TOOL_NAMES.includes('qa_evidence_write'))
    assert.ok(TOOL_NAMES.includes('playwright_target_approve'))
    assert.ok(TOOL_NAMES.includes('trainer_lesson_add'))
    assert.ok(TOOL_NAMES.includes('trainer_proposal_approve'))
    assert.ok(TOOL_NAMES.includes('kflow_public_api_lookup'))

    const registered = []
    const sections = []
    const ctx = {
      tools: { register: (definition) => { registered.push(definition.name); return () => {} } },
      systemPrompt: { section: (section) => { sections.push(section); return () => {} } },
      effect: (run) => { run() },
      get: () => undefined,
    }
    apply(ctx, {})
    assert.deepEqual(registered.sort(), [...TOOL_NAMES].sort())
    assert.equal(sections.length, 3)
    const rulebookSection = sections.find((section) => section.name === 'rulebook:universal-taste-agent')
    const trainingSection = sections.find((section) => section.name === 'training:approved-lessons')
    assert.ok(rulebookSection)
    assert.equal(rulebookSection.order, 900)
    assert.equal(rulebookSection.interpolate, false)
    assert.match(rulebookSection.text(), /UNIVERSAL TASTE \/ AGENT RULEBOOK/)
    assert.ok(trainingSection)
    assert.equal(trainingSection.order, 910)
    assert.equal(trainingSection.interpolate, false)
    const publicApisSection = sections.find((section) => section.name === 'public-apis:mandatory-network-catalog-check')
    assert.ok(publicApisSection)
    assert.equal(publicApisSection.order, 920)
    assert.equal(publicApisSection.interpolate, false)
    assert.match(publicApisSection.text(), /kflow_public_api_lookup/)
    assert.match(publicApisSection.text(), /Local tools/)
  })
})

describe('session-start permission lock', () => {
  it('locks dedicated role presets read-only at agent creation and preset selection', () => {
    const listeners = new Map()
    const locked = []
    const agents = new Map()
    const permissionPresets = {
      set(session, name) { locked.push({ sessionId: session.id, preset: name }) },
    }
    const agentPresets = { composedPreset: (agentCtx) => agentCtx.preset }
    const ctx = {
      tools: { register: () => () => {} },
      systemPrompt: { section: () => () => {} },
      effect: (run) => { run() },
      on: (event, handler) => { listeners.set(event, handler); return () => {} },
      get: (key) => {
        if (key === 'permissionPresets') return permissionPresets
        if (key === 'agentPresets') return agentPresets
        if (key === 'agents') return { get: (id) => agents.get(id) }
        return undefined
      },
    }
    apply(ctx, {})
    assert.equal(typeof listeners.get('agent/created'), 'function')
    assert.equal(typeof listeners.get('agent-preset/selected'), 'function')
    const makeAgent = (id, preset) => {
      const agent = { id, session: { id }, ctx: { preset } }
      agents.set(id, agent)
      return agent
    }
    assert.deepEqual([...START_LOCKED_PRESETS].sort(), ['custodian', 'cybersecurity', 'designer', 'egm', 'kflow', 'orchestrator', 'research', 'teaching', 'tester'])
    for (const preset of ['kflow', 'orchestrator', 'designer', 'custodian', 'egm', 'tester', 'research', 'cybersecurity', 'teaching']) {
      listeners.get('agent/created')({ agent: makeAgent(`sess-${preset}`, preset) })
    }
    assert.deepEqual(locked.map((item) => item.preset), Array(9).fill('read-only'))
    for (const preset of ['deep-scan-editor', 'wide-scan-editor', 'standard', 'ptc', 'minimal']) {
      listeners.get('agent/created')({ agent: makeAgent(`sess-${preset}`, preset) })
    }
    assert.equal(locked.length, 9)
    const selected = makeAgent('sess-selected', 'kflow')
    listeners.get('agent-preset/selected')(selected.id, 'kflow')
    assert.equal(locked.length, 10)
    assert.deepEqual(locked[9], { sessionId: 'sess-selected', preset: 'read-only' })
    listeners.get('agent-preset/selected')(selected.id, 'deep-scan-editor')
    assert.equal(locked.length, 10)
  })
})

describe('kflow_preflight', () => {
  it('enforces the read-only permission preset on an kflow session and reports the boundary', async () => {
    const h = makeHarness({ preset: 'kflow', permission: 'danger-full-access' })
    const result = await h.tools.kflow_preflight.execute({}, h.exec)
    assert.equal(result.permissionPreset, 'read-only')
    assert.equal(result.sandbox, 'read-only')
    assert.equal(result.approval, 'ask')
    assert.equal(result.enforcedReadOnly, true)
    assert.equal(result.readOnly, true)
    assert.equal(result.agentPreset, 'kflow')
    assert.equal(result.model, 'deepseek-v4.1-flash')
    assert.deepEqual(h.calls.set, ['read-only'])
  })

  it('locks all dedicated read-only role presets read-only', async () => {
    for (const preset of ['orchestrator', 'designer', 'custodian', 'egm', 'tester', 'research', 'cybersecurity', 'teaching']) {
      const h = makeHarness({ preset, permission: 'danger-full-access' })
      const result = await h.tools.kflow_preflight.execute({}, h.exec)
      assert.equal(result.permissionPreset, 'read-only')
      assert.equal(result.agentPreset, preset)
      assert.deepEqual(h.calls.set, ['read-only'])
    }
  })

  it('refuses to force Codebase Editor presets or generic standard/ptc sessions read-only', async () => {
    for (const preset of EDITOR_PRESETS) {
      const h = makeHarness({ preset, permission: 'workspace-write' })
      await assert.rejects(
        h.tools.kflow_preflight.execute({}, h.exec),
        (error) => error.message.includes('Codebase Editor') && error.message.includes('writer'),
      )
      assert.deepEqual(h.calls.set, [])
      const observed = await h.tools.kflow_preflight.execute({ enforceReadOnly: false }, h.exec)
      assert.equal(observed.readOnly, false)
      assert.equal(observed.agentPreset, preset)
    }
    for (const preset of ['standard', 'ptc']) {
      const generic = makeHarness({ preset, permission: 'danger-full-access' })
      await assert.rejects(
        generic.tools.kflow_preflight.execute({}, generic.exec),
        (error) => error.message.includes('not a read-only role preset'),
      )
      assert.deepEqual(generic.calls.set, [])
    }
  })
})

describe('kflow_workspace_context', () => {
  it('auto-detects the active session workspace and scans project metadata without asking for a directory', async () => {
    const ws = path.join(root, 'kentaur-flow')
    await fs.mkdir(ws, { recursive: true })
    await fs.writeFile(path.join(ws, 'package.json'), JSON.stringify({ name: 'fixture', version: '1.0.0' }))
    await fs.writeFile(path.join(ws, 'README.md'), '# Fixture Project\n\nA deterministic workspace fixture.\n')
    await fs.writeFile(path.join(ws, '.kentaur-flow.json'), JSON.stringify({ projectCode: 'KS' }))
    const h = makeHarness({ preset: 'kflow', permission: 'read-only' })
    h.exec.agent.session.header.cwd = ws
    const result = await h.tools.kflow_workspace_context.execute({}, h.exec)
    assert.equal(result.cwd, ws)
    assert.equal(result.workspaceAvailable, true)
    assert.equal(result.workspaceName, 'kentaur-flow')
    assert.equal(result.projectCode, 'KS')
    assert.equal(result.projectCodeSource, '.kentaur-flow.json')
    assert.equal(result.inferredProjectCode, 'KF')
    assert.ok(result.manifests.includes('package.json'))
    assert.ok(result.manifests.includes('.kentaur-flow.json'))
    assert.equal(result.readme.path, 'README.md')
    assert.equal(result.readme.title, 'Fixture Project')
    assert.match(result.readme.excerpt, /deterministic workspace fixture/)
    assert.equal(result.flowGraph.indexed, false)
    assert.equal(typeof result.topLevel.entries, 'number')
    assert.equal(h.calls.set.length, 0)
  })

  it('infers project code from the workspace folder when no config exists', async () => {
    const ws = path.join(root, 'kentaursoft-01')
    await fs.mkdir(ws, { recursive: true })
    const h = makeHarness({ preset: 'kflow', permission: 'read-only' })
    h.exec.agent.session.header.cwd = ws
    const result = await h.tools.kflow_workspace_context.execute({}, h.exec)
    assert.equal(result.projectCode, 'KE01')
    assert.equal(result.projectCodeSource, 'inferred')
    assert.equal(result.inferredProjectCode, 'KE01')
  })

  it('requires read-only KFlow and rejects missing/invalid workspace context safely', async () => {
    const h = makeHarness({ preset: 'kflow', permission: 'danger-full-access' })
    await assert.rejects(
      h.tools.kflow_workspace_context.execute({}, h.exec),
      /read-only permission preset/,
    )
    const orchestrator = makeHarness({ preset: 'orchestrator', permission: 'read-only' })
    await assert.rejects(
      orchestrator.tools.kflow_workspace_context.execute({}, orchestrator.exec),
      /KFlow Mode preset/,
    )
    const noCwd = makeHarness({ preset: 'kflow', permission: 'read-only' })
    delete noCwd.exec.agent.session.header.cwd
    await assert.rejects(
      noCwd.tools.kflow_workspace_context.execute({}, noCwd.exec),
      /no workspace cwd/,
    )
    const relative = makeHarness({ preset: 'kflow', permission: 'read-only' })
    relative.exec.agent.session.header.cwd = 'relative/path'
    await assert.rejects(
      relative.tools.kflow_workspace_context.execute({}, relative.exec),
      /absolute path/,
    )
  })
})

describe('designer_preflight', () => {
  it('requires Designer Mode and a read-only session', async () => {
    const wrongPreset = makeHarness({ preset: 'kflow', permission: 'read-only' })
    await assert.rejects(
      wrongPreset.tools.designer_preflight.execute({}, wrongPreset.exec),
      (error) => error.message.includes('Designer Mode'),
    )
    const openPermission = makeHarness({ preset: 'designer', permission: 'danger-full-access' })
    await assert.rejects(
      openPermission.tools.designer_preflight.execute({}, openPermission.exec),
      (error) => error.message.includes('read-only'),
    )
  })

  it('fails closed when Kentaur AI Studio tools, screenshot capability or targets are missing', async () => {
    const noTools = makeHarness({ preset: 'designer', permission: 'read-only' })
    const missing = await noTools.tools.designer_preflight.execute({}, noTools.exec)
    assert.equal(missing.ok, false)
    assert.match(missing.reason, /tool registry unavailable/)

    const emptyRegistry = makeHarness({ preset: 'designer', permission: 'read-only', toolsRegistry: { get: () => undefined } })
    const absent = await emptyRegistry.tools.designer_preflight.execute({}, emptyRegistry.exec)
    assert.equal(absent.ok, false)
    assert.match(absent.reason, /Kentaur AI Studio tools are not mounted/)

    const disabled = aiStudioTools({ ok: true, targets: [{ id: 't1' }], capabilities: { screenshot: false } })
    const hDisabled = makeHarness({ preset: 'designer', permission: 'read-only', toolsRegistry: disabled.registry })
    const disabledResult = await hDisabled.tools.designer_preflight.execute({}, hDisabled.exec)
    assert.equal(disabledResult.ok, false)
    assert.match(disabledResult.reason, /screenshot capability is disabled/)

    const noTarget = aiStudioTools({ ok: true, targets: [], capabilities: { screenshot: true } })
    const hNoTarget = makeHarness({ preset: 'designer', permission: 'read-only', toolsRegistry: noTarget.registry })
    const noTargetResult = await hNoTarget.tools.designer_preflight.execute({}, hNoTarget.exec)
    assert.equal(noTargetResult.ok, false)
    assert.match(noTargetResult.reason, /no workspace-scoped AI Studio preview target/)

    const failed = aiStudioTools({ ok: false, error: 'proxy disabled' })
    const hFailed = makeHarness({ preset: 'designer', permission: 'read-only', toolsRegistry: failed.registry })
    const failedResult = await hFailed.tools.designer_preflight.execute({}, hFailed.exec)
    assert.equal(failedResult.ok, false)
    assert.equal(failedResult.reason, 'proxy disabled')
  })

  it('passes when Designer Mode is read-only and AI Studio exposes a screenshot-capable target', async () => {
    const studio = aiStudioTools({
      ok: true,
      projectName: 'demo',
      defaultTargetId: 't1',
      targets: [{ id: 't1', label: 'Demo app' }],
      capabilities: { screenshot: true, allowMutations: false },
    })
    const h = makeHarness({ preset: 'designer', permission: 'read-only', toolsRegistry: studio.registry })
    const result = await h.tools.designer_preflight.execute({}, h.exec)
    assert.equal(result.ok, true)
    assert.equal(result.reason, null)
    assert.equal(JSON.parse(result.json).result.defaultTargetId, 't1')
    assert.deepEqual(studio.calls, ['targets'])
  })
})

describe('kflow run ledger', () => {
  it('refuses to initialize while not read-only, then initializes once preflight locked the session', async () => {
    const h = makeHarness({ preset: 'kflow', permission: 'danger-full-access' })
    await assert.rejects(
      h.tools.kflow_run_init.execute({ runId: 'run-001', scope: scopeFor() }, h.exec),
      (error) => error.message.includes('read-only'),
    )
    await h.tools.kflow_preflight.execute({}, h.exec)
    const result = await initRun(h, 'run-001')
    assert.equal(result.runId, 'run-001')
    assert.equal(result.status, 'active')
    assert.equal(result.gates.includes('G0'), true)
    const state = JSON.parse(await fs.readFile(path.join(root, 'runs', 'run-001', 'run.json'), 'utf8'))
    assert.equal(state.gates.G0.status, 'PASS')
    assert.deepEqual(state.gates.G0.evidenceIds, ['ev-001'])
    assert.equal(state.evidence[0].source, 'model-typed')
    assert.equal(state.scope.path, root)
    assert.equal(state.scope.coordinator, 'sess-coordinator')
    assert.equal(state.permission.readOnly, true)
    const mode = (await fs.stat(path.join(root, 'runs', 'run-001', 'run.json'))).mode & 0o777
    assert.equal(mode & 0o077, 0, 'ledger file is private')
  })

  it('refuses non-KFlow presets and duplicate run ids', async () => {
    const h = makeHarness({ preset: 'standard', permission: 'read-only' })
    await assert.rejects(
      initRun(h, 'run-002'),
      (error) => error.message.includes('KFlow Mode'),
    )
    const h2 = makeHarness({ preset: 'kflow', permission: 'read-only' })
    await initRun(h2, 'run-003')
    await assert.rejects(
      initRun(h2, 'run-003'),
      (error) => error.message.includes('already exists'),
    )
  })

  it('requires evidence for PASS, rejects secret shapes, and records redacted evidence', async () => {
    const h = makeHarness({ preset: 'kflow', permission: 'read-only' })
    await initRun(h, 'run-004')
    await assert.rejects(
      h.tools.kflow_gate_set.execute({ runId: 'run-004', gate: 'G1', status: 'PASS', justification: 'ok' }, h.exec),
      (error) => error.message.includes('requires at least one'),
    )
    await assert.rejects(
      h.tools.kflow_gate_set.execute({
        runId: 'run-004', gate: 'G1', status: 'PASS', justification: 'ok',
        evidence: [{ command: 'cat x', cwd: root, exitCode: 0, output: MOCK_SECRET }],
      }, h.exec),
      (error) => error.message.includes('secret-shaped'),
    )
    assert.equal(containsSecretShape(MOCK_SECRET), true)
    const result = await h.tools.kflow_gate_set.execute({
      runId: 'run-004', gate: 'G1', status: 'PASS', justification: 'backup verified',
      evidence: [{ command: 'sha256sum backup', cwd: root, exitCode: 0, output: 'abc123  backup' }],
    }, h.exec)
    assert.equal(result.evidenceRecorded, 1)
    assert.deepEqual(result.evidenceIds, ['ev-002'])
    const state = JSON.parse(await fs.readFile(path.join(root, 'runs', 'run-004', 'run.json'), 'utf8'))
    assert.equal(state.gates.G1.status, 'PASS')
    const g1Evidence = state.evidence.find((item) => item.id === 'ev-002')
    assert.equal(g1Evidence.output, 'abc123  backup')
    assert.equal(g1Evidence.source, 'model-typed')
    assert.match(g1Evidence.sha256, /^[0-9a-f]{64}$/)
  })

  it('caps fix rounds at three and finalizes only when all required gates are PASS/N/A', async () => {
    const h = makeHarness({ preset: 'kflow', permission: 'read-only' })
    await initRun(h, 'run-005')
    for (let i = 0; i < 3; i++) {
      const result = await h.tools.kflow_fix_round.execute({
        runId: 'run-005', gate: 'G2', reason: 'secret hygiene', request: 'redact and rerun',
      }, h.exec)
      assert.equal(result.round, i + 1)
    }
    await assert.rejects(
      h.tools.kflow_fix_round.execute({ runId: 'run-005', gate: 'G2', reason: 'more', request: 'again' }, h.exec),
      (error) => error.message.includes('maximum 3'),
    )
    await assert.rejects(
      h.tools.kflow_run_finalize.execute({ runId: 'run-005', verdict: 'PASS', summary: 'all good' }, h.exec),
      (error) => error.message.includes('cannot finalize PASS'),
    )
    for (const gate of ['G1', 'G2', 'G3', 'G4', 'G5', 'G_BUDGET', 'GN']) {
      await h.tools.kflow_gate_set.execute({
        runId: 'run-005', gate, status: 'PASS', justification: `${gate} verified`,
        evidence: [{ command: 'probe', cwd: root, exitCode: 0, output: `${gate} ok` }],
      }, h.exec)
    }
    const final = await h.tools.kflow_run_finalize.execute({
      runId: 'run-005', verdict: 'PASS', summary: 'all gates verified', residual: ['none'],
    }, h.exec)
    assert.equal(final.verdict, 'PASS')
    assert.equal(final.status, 'finalized')
    const report = await fs.readFile(final.reportPath, 'utf8')
    assert.match(report, /VERDICT: PASS/)
    assert.match(report, /\| GN \| PASS \|/)
    const shown = await h.tools.kflow_run_show.execute({ runId: 'run-005' }, h.exec)
    const parsed = JSON.parse(shown.json)
    assert.equal(parsed.result.verdict, 'PASS')
    assert.equal('output' in parsed.evidence[0], false)
    const full = await h.tools.kflow_run_show.execute({ runId: 'run-005', includeEvidence: true }, h.exec)
    const fullState = JSON.parse(full.json)
    assert.equal(fullState.evidence.find((item) => item.gate === 'G1').output, 'G1 ok')
  })
})

describe('Phase 1 honest verdicts', () => {
  it('refuses G0 PASS with no evidence at init and gate_set', async () => {
    const h = makeHarness({ preset: 'kflow', permission: 'read-only' })
    await assert.rejects(
      h.tools.kflow_run_init.execute({ runId: 'g0-none', scope: scopeFor() }, h.exec),
      (error) => error.message.includes('PASS for G0 requires at least one evidence block'),
    )
    await assert.rejects(fs.access(path.join(root, 'runs', 'g0-none', 'run.json')))
    await initRun(h, 'g0-run')
    await assert.rejects(
      h.tools.kflow_gate_set.execute({
        runId: 'g0-run', gate: 'G0', status: 'PASS', justification: 'no evidence supplied',
      }, h.exec),
      (error) => error.message.includes('requires at least one evidence block'),
    )
    const state = JSON.parse(await fs.readFile(path.join(root, 'runs', 'g0-run', 'run.json'), 'utf8'))
    assert.equal(state.gates.G0.evidenceIds.length, 1)
    assert.equal(state.evidence[0].source, 'model-typed')
  })

  it('allows N/A only for G_BUDGET and only without a Git repository', async () => {
    const h = makeHarness({ preset: 'kflow', permission: 'read-only' })
    await initRun(h, 'na-run')
    for (const gate of ['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'GN']) {
      await assert.rejects(
        h.tools.kflow_gate_set.execute({
          runId: 'na-run', gate, status: 'N/A', justification: 'not applicable',
        }, h.exec),
        (error) => error.message.includes(`N/A is not allowed for ${gate}`),
      )
    }
    const ok = await h.tools.kflow_gate_set.execute({
      runId: 'na-run', gate: 'G_BUDGET', status: 'N/A', justification: 'scope is not a Git repository',
    }, h.exec)
    assert.equal(ok.status, 'N/A')
    let state = JSON.parse(await fs.readFile(path.join(root, 'runs', 'na-run', 'run.json'), 'utf8'))
    assert.equal(state.gates.G_BUDGET.status, 'N/A')
    await fs.mkdir(path.join(root, '.git'))
    await assert.rejects(
      h.tools.kflow_gate_set.execute({
        runId: 'na-run', gate: 'G_BUDGET', status: 'N/A', justification: 'trying to skip git budget',
      }, h.exec),
      (error) => error.message.includes('contains a Git repository'),
    )
    state = JSON.parse(await fs.readFile(path.join(root, 'runs', 'na-run', 'run.json'), 'utf8'))
    assert.equal(state.gates.G_BUDGET.status, 'N/A')
  })

  it('refuses final PASS when no verification gate is actually PASS, and records approved waivers', async () => {
    const questions = approveWaiverQuestions()
    const h = makeHarness({ preset: 'kflow', permission: 'read-only', userQuestions: questions })
    await initRun(h, 'waive-final')
    for (const gate of ['G1', 'G2', 'G3', 'G4', 'GN']) {
      await h.tools.kflow_gate_set.execute({
        runId: 'waive-final', gate, status: 'WAIVED',
        justification: `${gate} skipped by human`, remainingRisk: 'residual risk accepted',
      }, h.exec)
    }
    await h.tools.kflow_gate_set.execute({
      runId: 'waive-final', gate: 'G_BUDGET', status: 'N/A', justification: 'not a Git repository',
    }, h.exec)
    await h.tools.kflow_gate_set.execute({
      runId: 'waive-final', gate: 'G5', status: 'WAIVED',
      justification: 'G5 skipped by human', remainingRisk: 'no health proof',
    }, h.exec)
    await assert.rejects(
      h.tools.kflow_run_finalize.execute({
        runId: 'waive-final', verdict: 'PASS', summary: 'waivers only',
      }, h.exec),
      (error) => error.message.includes('at least one verification gate') && error.message.includes('must be PASS'),
    )
    await h.tools.kflow_gate_set.execute({
      runId: 'waive-final', gate: 'G5', status: 'PASS', justification: 'G5 verified',
      evidence: [evidenceFor('G5', { output: 'G5 verified' })],
    }, h.exec)
    const final = await h.tools.kflow_run_finalize.execute({
      runId: 'waive-final', verdict: 'PASS', summary: 'verification gate passed with waivers',
    }, h.exec)
    assert.equal(final.verdict, 'PASS')
    const report = await fs.readFile(final.reportPath, 'utf8')
    assert.match(report, /## Waivers/)
    assert.match(report, /G1: approved at/)
    assert.match(report, /decision: Yes; reason: I approve this waiver\. Human Owner/)
    assert.match(report, /remaining risk: residual risk accepted/)
    assert.match(report, /source: model-typed/)
    assert.equal(questions.calls.length, 6)
    assert.equal(questions.calls[0].agent, h.exec.agent)
    assert.equal(questions.calls[0].questions.length, 2)
    assert.deepEqual(questions.calls[0].questions[0].options.map((option) => option.label), ['Yes', 'No'])
    assert.match(questions.calls[0].questions[0].question, /Residual risk|remaining risk/i)
    assert.match(questions.calls[0].questions[0].question, /Only the exact Yes option counts; typed text never approves/i)
    assert.equal('options' in questions.calls[0].questions[1], false)
    assert.match(questions.calls[0].questions[1].question, /separate reason/i)
  })

  it('refuses a legacy free-text waiver record instead of accepting stored words as approval', async () => {
    const h = makeHarness({ preset: 'kflow', permission: 'read-only' })
    await initRun(h, 'legacy-free-waiver')
    const runFile = path.join(root, 'runs', 'legacy-free-waiver', 'run.json')
    const state = JSON.parse(await fs.readFile(runFile, 'utf8'))
    const now = new Date().toISOString()
    state.gates.G1 = {
      status: 'WAIVED',
      justification: 'legacy chat claim',
      evidenceIds: [],
      expectedExitCodes: [],
      waiver: { gate: 'G1', words: 'Owner said yes in chat', remainingRisk: 'accepted risk', approvedAt: now },
      updatedAt: now,
    }
    await fs.writeFile(runFile, JSON.stringify(state, null, 2), { mode: 0o600 })
    await assert.rejects(
      h.tools.kflow_run_finalize.execute({ runId: 'legacy-free-waiver', verdict: 'PASS', summary: 'legacy words' }, h.exec),
      (error) => error.message.includes('G1 WAIVED without an exact human Yes decision'),
    )
  })

  it('requires an exact human UI Yes selection plus a separate reason for WAIVED; typed text never approves', async () => {
    const noService = makeHarness({ preset: 'kflow', permission: 'read-only' })
    await initRun(noService, 'waive-no-service')
    await assert.rejects(
      noService.tools.kflow_gate_set.execute({
        runId: 'waive-no-service', gate: 'G1', status: 'WAIVED',
        justification: 'Owner approved this waiver in chat', remainingRisk: 'risk',
      }, noService.exec),
      (error) => error.message.includes('userQuestions service is unavailable'),
    )

    const g0Questions = approveWaiverQuestions()
    const g0 = makeHarness({ preset: 'kflow', permission: 'read-only', userQuestions: g0Questions })
    await initRun(g0, 'waive-g0')
    await assert.rejects(
      g0.tools.kflow_gate_set.execute({
        runId: 'waive-g0', gate: 'G0', status: 'WAIVED', justification: 'waive scope', remainingRisk: 'risk',
      }, g0.exec),
      (error) => error.message.includes('G0 cannot be WAIVED'),
    )
    assert.equal(g0Questions.calls.length, 0, 'G0 must be refused before any approval card is opened')
    const g0State = JSON.parse(await fs.readFile(path.join(root, 'runs', 'waive-g0', 'run.json'), 'utf8'))
    assert.equal(g0State.gates.G0.status, 'PASS')
    assert.equal(g0State.gates.G0.waiver, undefined)

    const variants = [
      ['No option', chooseWaiver('No'), /human selected "No"/],
      ['typed No', waiverAnswer({ decisionSelected: [], decisionCustom: 'No', includeReason: false }), /typed text does not approve/],
      ['typed Yes', waiverAnswer({ decisionSelected: [], decisionCustom: 'Yes' }), /typed text does not approve/],
      ['No selection', waiverAnswer({ decisionSelected: [], reason: 'reason' }), /no Yes option was selected/],
      ['skip both', waiverAnswer({ decisionSelected: [], reason: '', includeReason: true }), /no Yes option was selected/],
      ['missing decision', mockUserQuestions(() => ({
        answers: [{ id: 'waiver-reason-G1', selected: [], custom: 'reason' }],
      })), /missing decision answer/],
      ['Yes with custom text', waiverAnswer({ decisionSelected: ['Yes'], decisionCustom: 'No' }), /typed text does not approve/],
      ['blank reason', waiverAnswer({ decisionSelected: ['Yes'], reason: '   ' }), /non-empty separate reason/],
      ['missing reason', waiverAnswer({ decisionSelected: ['Yes'], includeReason: false }), /separate reason field/],
      ['secret reason', waiverAnswer({ decisionSelected: ['Yes'], reason: MOCK_SECRET }), /secret-shaped/],
      ['cancelled UI', mockUserQuestions(new Error('user cancelled')), /WAIVED approval was not granted.*no waiver was recorded/],
    ]
    let index = 0
    for (const [label, userQuestions, pattern] of variants) {
      index += 1
      const runId = `waive-refuse-${index}`
      const h = makeHarness({ preset: 'kflow', permission: 'read-only', userQuestions })
      await initRun(h, runId)
      await assert.rejects(
        h.tools.kflow_gate_set.execute({
          runId, gate: 'G1', status: 'WAIVED', justification: 'needs waiver', remainingRisk: 'residual risk',
        }, h.exec),
        (error) => error instanceof Error && pattern.test(error.message),
        label,
      )
      const state = JSON.parse(await fs.readFile(path.join(root, 'runs', runId, 'run.json'), 'utf8'))
      assert.equal(state.gates.G1, undefined, `${label} must not store G1`)
    }

    const validQuestions = approveWaiverQuestions('Rollback window accepted by owner')
    const valid = makeHarness({
      preset: 'kflow', permission: 'read-only', userQuestions: validQuestions,
    })
    await initRun(valid, 'waive-valid')
    await assert.rejects(
      valid.tools.kflow_gate_set.execute({
        runId: 'waive-valid', gate: 'G1', status: 'WAIVED', justification: 'missing risk',
      }, valid.exec),
      (error) => error.message.includes('remainingRisk'),
    )
    assert.equal(validQuestions.calls.length, 0, 'missing remainingRisk must not open a card')
    const result = await valid.tools.kflow_gate_set.execute({
      runId: 'waive-valid', gate: 'G1', status: 'WAIVED',
      justification: 'backup not available', remainingRisk: 'rollback risk remains',
    }, valid.exec)
    assert.equal(result.status, 'WAIVED')
    const state = JSON.parse(await fs.readFile(path.join(root, 'runs', 'waive-valid', 'run.json'), 'utf8'))
    assert.equal(state.gates.G1.status, 'WAIVED')
    assert.equal(state.gates.G1.waiver.gate, 'G1')
    assert.equal(state.gates.G1.waiver.decision, 'Yes')
    assert.equal(state.gates.G1.waiver.reason, 'Rollback window accepted by owner')
    assert.equal(state.gates.G1.waiver.words, undefined)
    assert.equal(state.gates.G1.waiver.remainingRisk, 'rollback risk remains')
    assert.ok(!Number.isNaN(Date.parse(state.gates.G1.waiver.approvedAt)))
    assert.equal(validQuestions.calls.length, 1)
    const request = validQuestions.calls[0]
    assert.equal(request.agent, valid.exec.agent)
    assert.equal(request.signal, valid.exec.signal)
    assert.equal(request.questions.length, 2)
    assert.deepEqual(request.questions[0].options.map((option) => option.label), ['Yes', 'No'])
    assert.match(request.questions[0].question, /Only the exact Yes option counts; typed text never approves/)
    assert.match(request.questions[1].question, /separate reason/i)
    assert.equal('options' in request.questions[1], false)
  })

  it('refuses nonzero-exit PASS evidence unless the gate declares expectedExitCodes', async () => {
    const h = makeHarness({ preset: 'kflow', permission: 'read-only' })
    await initRun(h, 'exit-codes')
    await assert.rejects(
      h.tools.kflow_gate_set.execute({
        runId: 'exit-codes', gate: 'G1', status: 'PASS', justification: 'grep returned 1',
        evidence: [evidenceFor('grep', { exitCode: 1, output: 'no match' })],
      }, h.exec),
      (error) => error.message.includes('exitCode 1') && error.message.includes('expectedExitCodes'),
    )
    const zero = await h.tools.kflow_gate_set.execute({
      runId: 'exit-codes', gate: 'G2', status: 'PASS', justification: 'zero exit accepted',
      evidence: [evidenceFor('zero', { exitCode: 0 })],
    }, h.exec)
    assert.equal(zero.status, 'PASS')
    const declared = await h.tools.kflow_gate_set.execute({
      runId: 'exit-codes', gate: 'G1', status: 'PASS', justification: 'grep 1 is expected',
      expectedExitCodes: [1],
      evidence: [evidenceFor('grep', { exitCode: 1, output: 'no match' })],
    }, h.exec)
    assert.equal(declared.status, 'PASS')
    const state = JSON.parse(await fs.readFile(path.join(root, 'runs', 'exit-codes', 'run.json'), 'utf8'))
    assert.deepEqual(state.gates.G1.expectedExitCodes, [1])
    const g1Evidence = state.evidence.find((item) => item.gate === 'G1')
    assert.equal(g1Evidence.exitCode, 1)
    assert.equal(g1Evidence.source, 'model-typed')
    await assert.rejects(
      h.tools.kflow_gate_set.execute({
        runId: 'exit-codes', gate: 'G3', status: 'PASS', justification: 'duplicate expected code',
        expectedExitCodes: [1, 1], evidence: [evidenceFor('dup', { exitCode: 1 })],
      }, h.exec),
      (error) => error.message.includes('duplicate'),
    )
    await assert.rejects(
      h.tools.kflow_gate_set.execute({
        runId: 'exit-codes', gate: 'G3', status: 'PASS', justification: 'invalid expected code',
        expectedExitCodes: [999], evidence: [evidenceFor('bad', { exitCode: 0 })],
      }, h.exec),
      (error) => error.message.includes('between 0 and 255'),
    )
    const fail = await h.tools.kflow_gate_set.execute({
      runId: 'exit-codes', gate: 'G3', status: 'FAIL', justification: 'probe failed',
      evidence: [evidenceFor('failed', { exitCode: 1 })],
    }, h.exec)
    assert.equal(fail.status, 'FAIL')
  })

  it('captures host evidence through the sandboxed Host shell and marks its source', async () => {
    const shell = mockShell({ stdout: 'host-verified output', stderr: 'warn', exitCode: 0 })
    const sandbox = mockSandboxPolicy('read-only')
    const h = makeHarness({
      preset: 'kflow', permission: 'read-only', shell: shell.shell, sandboxPolicy: sandbox.service,
    })
    await initRun(h, 'host-run')
    const result = await h.tools.kflow_gate_set.execute({
      runId: 'host-run', gate: 'G1', status: 'PASS', justification: 'host-captured backup probe',
      hostCaptures: [{ command: 'sha256sum backup', cwd: root, timeoutMs: 5000 }],
    }, h.exec)
    assert.equal(result.evidenceRecorded, 1)
    assert.deepEqual(result.evidenceIds, ['ev-002'])
    const state = JSON.parse(await fs.readFile(path.join(root, 'runs', 'host-run', 'run.json'), 'utf8'))
    const evidence = state.evidence.find((item) => item.id === 'ev-002')
    assert.equal(evidence.source, 'host')
    assert.equal(evidence.command, 'sha256sum backup')
    assert.equal(evidence.cwd, root)
    assert.equal(evidence.exitCode, 0)
    assert.equal(evidence.output, 'host-verified output\n[stderr]\nwarn')
    assert.ok(!Number.isNaN(Date.parse(evidence.at)))
    assert.equal(shell.calls.resolve.length, 1)
    const request = shell.calls.resolve[0]
    assert.equal(request.command, 'sha256sum backup')
    assert.equal(request.workdir, root)
    assert.equal(request.timeoutMs, 5000)
    assert.equal(request.onExpiry, 'kill')
    assert.equal(request.sandboxPolicy.mode, 'read-only')
    assert.equal(request.signal, h.exec.signal)
    assert.equal(shell.calls.execute.length, 1)
    assert.equal(sandbox.calls.length, 1)
    assert.equal(sandbox.calls[0].session, h.exec.agent.session)
  })

  it('accepts hostCaptures for G0 init and marks the recorded source host', async () => {
    const shell = mockShell({ stdout: 'head-sha', exitCode: 0 })
    const h = makeHarness({
      preset: 'kflow', permission: 'read-only', shell: shell.shell, sandboxPolicy: mockSandboxPolicy('read-only').service,
    })
    const result = await h.tools.kflow_run_init.execute({
      runId: 'host-init', scope: scopeFor(),
      hostCaptures: [{ command: 'git rev-parse HEAD', cwd: root }],
    }, h.exec)
    assert.equal(result.status, 'active')
    const state = JSON.parse(await fs.readFile(path.join(root, 'runs', 'host-init', 'run.json'), 'utf8'))
    assert.equal(state.gates.G0.status, 'PASS')
    assert.deepEqual(state.gates.G0.evidenceIds, ['ev-001'])
    assert.equal(state.evidence[0].source, 'host')
    assert.equal(state.evidence[0].output, 'head-sha')
  })

  it('fails closed for unavailable shell, non-read-only policy, bad host results and secrets', async () => {
    const base = makeHarness({ preset: 'kflow', permission: 'read-only' })
    await initRun(base, 'host-errors')
    await assert.rejects(
      base.tools.kflow_gate_set.execute({
        runId: 'host-errors', gate: 'G1', status: 'PASS', justification: 'no shell',
        hostCaptures: [{ command: 'true', cwd: root }],
      }, base.exec),
      (error) => error.message.includes('DSH shell service is not composed'),
    )

    const unconfinedShell = mockShell({ sandboxMode: null })
    const unconfined = makeHarness({
      preset: 'kflow', permission: 'read-only',
      shell: unconfinedShell.shell, sandboxPolicy: mockSandboxPolicy('read-only').service,
    })
    await initRun(unconfined, 'host-unconfined')
    await assert.rejects(
      unconfined.tools.kflow_gate_set.execute({
        runId: 'host-unconfined', gate: 'G1', status: 'PASS', justification: 'unconfined',
        hostCaptures: [{ command: 'true', cwd: root }],
      }, unconfined.exec),
      (error) => error.message.includes('not sandbox-confining'),
    )

    const writableShell = mockShell()
    const writable = makeHarness({
      preset: 'kflow', permission: 'read-only',
      shell: writableShell.shell, sandboxPolicy: mockSandboxPolicy('workspace-write').service,
    })
    await initRun(writable, 'host-writable')
    await assert.rejects(
      writable.tools.kflow_gate_set.execute({
        runId: 'host-writable', gate: 'G1', status: 'PASS', justification: 'writable policy',
        hostCaptures: [{ command: 'true', cwd: root }],
      }, writable.exec),
      (error) => error.message.includes('requires a read-only sandbox policy'),
    )
    assert.equal(writableShell.calls.execute.length, 0)

    const failures = [
      { label: 'timed-out', shell: mockShell({ timedOut: true }), message: 'timed out' },
      { label: 'aborted', shell: mockShell({ aborted: true }), message: 'was aborted' },
      { label: 'null-exit', shell: mockShell({ exitCode: null }), message: 'integer exit code' },
      { label: 'truncated', shell: mockShell({ stdoutTruncated: true }), message: 'output was truncated' },
      { label: 'secret-output', shell: mockShell({ stdout: `leaked ${MOCK_SECRET}` }), message: 'secret-shaped' },
      { label: 'spawn-error', shell: mockShell({ executeError: new Error('spawn failed') }), message: 'failed to execute' },
    ]
    for (const item of failures) {
      const h = makeHarness({
        preset: 'kflow', permission: 'read-only',
        shell: item.shell.shell, sandboxPolicy: mockSandboxPolicy('read-only').service,
      })
      const runId = `host-${item.label}`
      await initRun(h, runId)
      await assert.rejects(
        h.tools.kflow_gate_set.execute({
          runId, gate: 'G1', status: 'PASS', justification: item.label,
          hostCaptures: [{ command: 'true', cwd: root }],
        }, h.exec),
        (error) => error.message.includes(item.message),
      )
      const state = JSON.parse(await fs.readFile(path.join(root, 'runs', runId, 'run.json'), 'utf8'))
      assert.equal(state.gates.G1, undefined)
    }

    const nonzeroShell = mockShell({ stdout: 'no match', exitCode: 1 })
    const nonzero = makeHarness({
      preset: 'kflow', permission: 'read-only',
      shell: nonzeroShell.shell, sandboxPolicy: mockSandboxPolicy('read-only').service,
    })
    await initRun(nonzero, 'host-nonzero')
    await assert.rejects(
      nonzero.tools.kflow_gate_set.execute({
        runId: 'host-nonzero', gate: 'G1', status: 'PASS', justification: 'grep exit 1 undeclared',
        hostCaptures: [{ command: 'grep missing file', cwd: root }],
      }, nonzero.exec),
      (error) => error.message.includes('exitCode 1') && error.message.includes('expectedExitCodes'),
    )
    const declared = await nonzero.tools.kflow_gate_set.execute({
      runId: 'host-nonzero', gate: 'G1', status: 'PASS', justification: 'grep exit 1 declared',
      expectedExitCodes: [1], hostCaptures: [{ command: 'grep missing file', cwd: root }],
    }, nonzero.exec)
    assert.equal(declared.status, 'PASS')
    const nonzeroState = JSON.parse(await fs.readFile(path.join(root, 'runs', 'host-nonzero', 'run.json'), 'utf8'))
    const hostEvidence = nonzeroState.evidence.find((item) => item.gate === 'G1')
    assert.equal(hostEvidence.source, 'host')
    assert.equal(hostEvidence.exitCode, 1)

    const secretCommandShell = mockShell()
    const secretCommand = makeHarness({
      preset: 'kflow', permission: 'read-only',
      shell: secretCommandShell.shell, sandboxPolicy: mockSandboxPolicy('read-only').service,
    })
    await initRun(secretCommand, 'host-secret-command')
    await assert.rejects(
      secretCommand.tools.kflow_gate_set.execute({
        runId: 'host-secret-command', gate: 'G1', status: 'PASS', justification: 'secret command',
        hostCaptures: [{ command: `echo ${MOCK_SECRET}`, cwd: root }],
      }, secretCommand.exec),
      (error) => error.message.includes('secret-shaped'),
    )
    assert.equal(secretCommandShell.calls.execute.length, 0)
  })

  it('loads legacy run files on disk without source, waiver, or expectedExitCodes fields', async () => {
    const h = makeHarness({ preset: 'kflow', permission: 'read-only' })
    const dir = path.join(root, 'runs', 'legacy-run')
    await fs.mkdir(dir, { recursive: true, mode: 0o700 })
    const gates = {
      G0: { status: 'PASS', justification: 'legacy scope', evidenceIds: [], updatedAt: '2026-12-20T00:00:00.000Z' },
      G1: { status: 'PASS', justification: 'legacy backup', evidenceIds: ['ev-001'], updatedAt: '2026-12-20T00:01:00.000Z' },
      G2: { status: 'N/A', justification: 'legacy n/a', evidenceIds: [], updatedAt: '2026-12-20T00:02:00.000Z' },
      G3: { status: 'N/A', justification: 'legacy n/a', evidenceIds: [], updatedAt: '2026-12-20T00:03:00.000Z' },
      G4: { status: 'N/A', justification: 'legacy n/a', evidenceIds: [], updatedAt: '2026-12-20T00:04:00.000Z' },
      G5: { status: 'N/A', justification: 'legacy n/a', evidenceIds: [], updatedAt: '2026-12-20T00:05:00.000Z' },
      G_BUDGET: { status: 'N/A', justification: 'legacy n/a', evidenceIds: [], updatedAt: '2026-12-20T00:06:00.000Z' },
      GN: { status: 'N/A', justification: 'legacy n/a', evidenceIds: [], updatedAt: '2026-12-20T00:07:00.000Z' },
    }
    const legacy = {
      version: 1,
      runId: 'legacy-run',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T01:00:00.000Z',
      updatedAtMs: 1,
      sessionId: 'sess-eval',
      permission: { permissionPreset: 'read-only', sandbox: 'read-only', approval: 'ask', readOnly: true },
      scope: scopeFor(),
      scopeHash: 'legacy-hash',
      status: 'finalized',
      gates,
      evidence: [{
        id: 'ev-001', gate: 'G1', command: 'probe', cwd: root, at: '2026-12-20T00:01:00.000Z',
        exitCode: 0, output: 'legacy ok', sha256: 'legacy-sha', recordedAt: '2026-12-20T00:01:00.000Z',
      }],
      rounds: [],
      result: { verdict: 'PASS', summary: 'legacy pass', residual: [], finalizedAt: '2026-12-20T01:00:00.000Z' },
    }
    await fs.writeFile(path.join(dir, 'run.json'), JSON.stringify(legacy, null, 2), { mode: 0o600 })
    const shown = await h.tools.kflow_run_show.execute({ runId: 'legacy-run' }, h.exec)
    assert.equal(shown.status, 'finalized')
    const parsed = JSON.parse(shown.json)
    assert.equal(parsed.result.verdict, 'PASS')
    assert.equal(parsed.evidence[0].id, 'ev-001')
    assert.equal('source' in parsed.evidence[0], false)
    assert.equal('output' in parsed.evidence[0], false)
    const full = await h.tools.kflow_run_show.execute({ runId: 'legacy-run', includeEvidence: true }, h.exec)
    assert.equal(JSON.parse(full.json).evidence[0].output, 'legacy ok')

    const activeDir = path.join(root, 'runs', 'legacy-active')
    await fs.mkdir(activeDir, { recursive: true, mode: 0o700 })
    const activeLegacy = { ...legacy, runId: 'legacy-active', status: 'active', result: null }
    await fs.writeFile(path.join(activeDir, 'run.json'), JSON.stringify(activeLegacy, null, 2), { mode: 0o600 })
    await assert.rejects(
      h.tools.kflow_run_finalize.execute({ runId: 'legacy-active', verdict: 'PASS', summary: 'old run' }, h.exec),
      (error) => error.message.includes('G0 PASS has no evidence blocks'),
    )
  })
})

describe('universal rulebook tools', () => {
  it('reads templates in any session but only Custodian Mode with read-only permission may add rules', async () => {
    const h = makeHarness({ preset: 'designer', permission: 'read-only' })
    const read = await h.tools.rulebook_read.execute({ file: 'taste' }, h.exec)
    assert.match(read.text, /# Taste Rules/)
    await assert.rejects(
      h.tools.rulebook_read.execute({ file: 'other' }, h.exec),
      (error) => error.message.includes('file must be one of'),
    )
    await assert.rejects(
      h.tools.rulebook_add.execute({ file: 'taste', section: 'Never Do', rule: 'No neon gradients' }, h.exec),
      (error) => error.message.includes('Custodian Mode'),
    )
    const custodianOpen = makeHarness({ preset: 'custodian', permission: 'danger-full-access' })
    await assert.rejects(
      custodianOpen.tools.rulebook_add.execute({ file: 'taste', section: 'Never Do', rule: 'No neon gradients' }, custodianOpen.exec),
      (error) => error.message.includes('read-only'),
    )
    const custodianQuestions = approveRulebookQuestions()
    const custodian = makeHarness({ preset: 'custodian', permission: 'read-only', userQuestions: custodianQuestions })
    const added = await custodian.tools.rulebook_add.execute({
      file: 'taste', section: 'Never Do', rule: 'No neon gradients', severity: 'hard', scope: 'global', reason: 'human preference',
    }, custodian.exec)
    assert.equal(added.id, 'T-0001')
    assert.equal(added.file, 'taste')
    assert.ok(added.line.includes('No neon gradients'))
    const file = path.join(root, 'rulebook', 'taste.md')
    const text = await fs.readFile(file, 'utf8')
    assert.ok(text.includes('[T-0001]'))
    assert.ok(text.includes('added [T-0001]'))
    assert.equal((await fs.stat(file)).mode & 0o777, 0o600)
    assert.equal((await fs.stat(path.join(root, 'rulebook'))).mode & 0o777, 0o700)
    const search = await custodian.tools.rulebook_search.execute({ query: 'neon' }, h.exec)
    assert.equal(search.matches.length, 1)
    assert.equal(search.matches[0].file, 'taste')
    await assert.rejects(
      custodian.tools.rulebook_add.execute({
        file: 'agent-rules', section: 'Never Do', rule: `leaked ${MOCK_SECRET}`,
      }, custodian.exec),
      (error) => error.message.includes('secret-shaped'),
    )
    const prompt = buildRulebookPrompt()
    assert.ok(prompt.includes('[T-0001]'))
    assert.ok(prompt.includes('No neon gradients'))
  })

  it('updates existing rule IDs, keeps backups and rejects invalid updates', async () => {
    const h = makeHarness({ preset: 'custodian', permission: 'read-only', userQuestions: approveRulebookQuestions() })
    const added = await h.tools.rulebook_add.execute({
      file: 'agent-rules', section: 'Always Do', rule: 'Run tests before reporting', severity: 'hard',
    }, h.exec)
    assert.equal(added.id, 'A-0001')
    const second = await h.tools.rulebook_add.execute({
      file: 'agent-rules', section: 'Always Do', rule: 'Keep diffs scoped',
    }, h.exec)
    assert.equal(second.id, 'A-0002')
    const updated = await h.tools.rulebook_update.execute({
      file: 'agent-rules', id: 'A-0001', rule: 'Run the scoped test suite before reporting', severity: 'hard',
    }, h.exec)
    assert.equal(updated.id, 'A-0001')
    assert.ok(updated.line.includes('Run the scoped test suite before reporting'))
    const content = await fs.readFile(path.join(root, 'rulebook', 'agent-rules.md'), 'utf8')
    assert.ok(content.includes('updated [A-0001]'))
    assert.equal(content.match(/\[A-0001\]/g).length, 3)
    assert.equal(content.includes('Run tests before reporting'), false)
    const backups = (await fs.readdir(path.join(root, 'rulebook', 'backups'))).filter((name) => name.startsWith('agent-rules.')).sort()
    assert.ok(backups.length >= 1)
    const backupText = await fs.readFile(path.join(root, 'rulebook', 'backups', backups.at(-1)), 'utf8')
    assert.ok(backupText.includes('Run tests before reporting'))
    await assert.rejects(
      h.tools.rulebook_update.execute({ file: 'agent-rules', id: 'A-9999', rule: 'x' }, h.exec),
      (error) => error.message.includes('was not found'),
    )
    await assert.rejects(
      h.tools.rulebook_update.execute({ file: 'agent-rules', id: 'T-0001', rule: 'wrong prefix' }, h.exec),
      (error) => error.message.includes('id must look like A-0001'),
    )
  })

  it('requires an exact human UI Approve selection before saving a rule and cancels safely otherwise', async () => {
    const variants = [
      [undefined, /userQuestions service is unavailable/],
      [chooseRulebook('Reject'), /approval was not granted.*selected "Reject"/],
      [mockUserQuestions(() => ({ answers: [] })), /empty answer/],
      [customAnswer('Approve'), /custom text does not count/],
      [customAnswer('No'), /custom text does not count/],
      [mockUserQuestions((request) => ({
        answers: [{ id: request.questions[0].id, selected: ['Approve'], custom: 'Approve' }],
      })), /custom text does not count/],
      [mockUserQuestions(Object.assign(new Error('dialog closed'), { code: 'ASK_CANCELLED' })), /approval was not granted/],
    ]
    for (const [userQuestions, pattern] of variants) {
      const h = makeHarness({ preset: 'custodian', permission: 'read-only', userQuestions })
      await assert.rejects(
        h.tools.rulebook_add.execute({ file: 'taste', section: 'Never Do', rule: 'No neon gradients' }, h.exec),
        (error) => error instanceof Error && pattern.test(error.message),
      )
      await assert.rejects(fs.access(path.join(root, 'rulebook', 'taste.md')))
    }

    const questions = approveRulebookQuestions()
    const h = makeHarness({ preset: 'custodian', permission: 'read-only', userQuestions: questions })
    const added = await h.tools.rulebook_add.execute({
      file: 'taste', section: 'Never Do', rule: 'No neon gradients', severity: 'hard', reason: 'human preference',
    }, h.exec)
    const request = questions.calls[0]
    const question = request.questions[0]
    assert.equal(request.agent.id, 'sess-leader', 'rulebook approval card must appear only in the Leader session')
    assert.deepEqual(question.options.map((option) => option.label), ['Approve', 'Reject'])
    for (const text of ['File: taste.md', 'Rule ID: T-0001', `Exact rule line to save: ${added.line}`, 'Select "Approve"']) {
      assert.equal(question.question.includes(text), true, `prompt should include ${text}`)
    }
    const before = await fs.readFile(path.join(root, 'rulebook', 'taste.md'), 'utf8')
    const updateRefusals = [
      [chooseRulebook('Reject'), /selected "Reject"/],
      [customAnswer('Approve'), /custom text does not count/],
      [customAnswer('No'), /custom text does not count/],
      [mockUserQuestions((request) => ({
        answers: [{ id: request.questions[0].id, selected: ['Approve'], custom: 'Approve' }],
      })), /custom text does not count/],
      [mockUserQuestions((request) => ({
        answers: [{ id: request.questions[0].id, selected: ['Approve', 'Reject'] }],
      })), /approval was not granted/],
    ]
    for (const [userQuestions, pattern] of updateRefusals) {
      const refused = makeHarness({ preset: 'custodian', permission: 'read-only', userQuestions })
      await assert.rejects(
        refused.tools.rulebook_update.execute({ file: 'taste', id: 'T-0001', rule: 'Changed rule' }, refused.exec),
        (error) => error instanceof Error && pattern.test(error.message),
      )
      assert.equal(await fs.readFile(path.join(root, 'rulebook', 'taste.md'), 'utf8'), before)
    }
    const approved = chooseRulebook('Approve')
    const updated = makeHarness({ preset: 'custodian', permission: 'read-only', userQuestions: approved })
    const result = await updated.tools.rulebook_update.execute({ file: 'taste', id: 'T-0001', rule: 'Changed rule' }, updated.exec)
    assert.ok(result.line.includes('Changed rule'))
    const updateQuestion = approved.calls[0].questions[0].question
    assert.ok(updateQuestion.includes('Previous rule line:'))
    assert.ok(updateQuestion.includes('No neon gradients'))
  })

  it('fails closed without a card when a Keeper rulebook save has no unique Leader session to route to', async () => {
    const questions = approveRulebookQuestions()
    const h = makeHarness({ preset: 'custodian', permission: 'read-only', includeLeader: false, userQuestions: questions })
    await assert.rejects(
      h.tools.rulebook_add.execute({ file: 'taste', section: 'Never Do', rule: 'No neon gradients' }, h.exec),
      (error) => error instanceof Error && /expected exactly one live Leader session/.test(error.message),
    )
    assert.equal(questions.calls.length, 0, 'no human card may appear in the Keeper session or anywhere without a unique Leader')
    await assert.rejects(fs.access(path.join(root, 'rulebook', 'taste.md')))
  })

  it('fails loudly instead of truncating when injected rulebook text exceeds the cap', async () => {
    const rulebookDir = path.join(root, 'rulebook')
    await fs.mkdir(rulebookDir, { recursive: true, mode: 0o700 })
    const oversized = `# Taste Rules\n\n${'x'.repeat(24000)}\n`
    await fs.writeFile(path.join(rulebookDir, 'taste.md'), oversized, { mode: 0o600 })
    assert.throws(
      () => buildRulebookPrompt(),
      (error) => error instanceof Error && /exceeds the 24000-character injection cap/.test(error.message) && /silent truncation is disabled/.test(error.message),
    )
    const questions = approveRulebookQuestions()
    const h = makeHarness({ preset: 'custodian', permission: 'read-only', userQuestions: questions })
    await assert.rejects(
      h.tools.rulebook_add.execute({ file: 'taste', section: 'Never Do', rule: 'One more rule' }, h.exec),
      (error) => error.message.includes('exceeds the 24000-character injection cap'),
    )
    assert.equal(questions.calls.length, 0)
    assert.equal(await fs.readFile(path.join(rulebookDir, 'taste.md'), 'utf8'), oversized)
  })
})

describe('QA evidence writer and browser tool guard', () => {
  it('writes reports only inside the QA evidence folder for egm and tester read-only sessions', async () => {
    for (const preset of ['egm', 'tester']) {
      const h = makeHarness({ preset, permission: 'read-only' })
      const first = await h.tools.qa_evidence_write.execute({
        filename: `${preset}/report.md`,
        content: '# QA report\n- finding one\n',
      }, h.exec)
      assert.equal(first.relativePath, `${preset}/report.md`)
      assert.equal(first.path.startsWith(path.join(root, 'qa-evidence') + path.sep), true)
      assert.equal(first.bytes, Buffer.byteLength('# QA report\n- finding one\n'))
      assert.equal(first.sha256, createHash('sha256').update('# QA report\n- finding one\n').digest('hex'))
      const filePath = path.join(root, 'qa-evidence', preset, 'report.md')
      assert.equal(await fs.readFile(filePath, 'utf8'), '# QA report\n- finding one\n')
      assert.equal((await fs.stat(filePath)).mode & 0o777, 0o600)
      assert.equal((await fs.stat(path.join(root, 'qa-evidence'))).mode & 0o777, 0o700)
      const appended = await h.tools.qa_evidence_write.execute({
        filename: `${preset}/report.md`,
        content: '- finding two\n',
        append: true,
      }, h.exec)
      assert.equal(appended.append, true)
      const text = await fs.readFile(filePath, 'utf8')
      assert.equal(text, '# QA report\n- finding one\n- finding two\n')
      assert.equal(appended.bytes, Buffer.byteLength(text))
      assert.equal(appended.sha256, createHash('sha256').update(text).digest('hex'))
    }
  })

  it('refuses non-QA roles, writable sessions, traversal, symlinks, secrets and oversize writes', async () => {
    for (const preset of ['kflow', 'orchestrator', 'designer', 'custodian', 'research']) {
      const h = makeHarness({ preset, permission: 'read-only' })
      await assert.rejects(
        h.tools.qa_evidence_write.execute({ filename: 'report.md', content: 'ok' }, h.exec),
        (error) => error.message.includes('requires QA/EGM (egm) or Tester'),
      )
    }
    const writable = makeHarness({ preset: 'egm', permission: 'danger-full-access' })
    await assert.rejects(
      writable.tools.qa_evidence_write.execute({ filename: 'report.md', content: 'ok' }, writable.exec),
      (error) => error.message.includes('read-only permission preset'),
    )

    const h = makeHarness({ preset: 'egm', permission: 'read-only' })
    for (const filename of ['../escape.md', '/tmp/escape.md', 'a/../../escape.md', 'bad name.md', '']) {
      await assert.rejects(
        h.tools.qa_evidence_write.execute({ filename, content: 'ok' }, h.exec),
        (error) => error instanceof Error && /filename|non-empty/.test(error.message),
      )
    }
    await assert.rejects(
      h.tools.qa_evidence_write.execute({ filename: 'secret.md', content: `leaked ${MOCK_SECRET}` }, h.exec),
      (error) => error.message.includes('secret-shaped'),
    )
    await assert.rejects(
      h.tools.qa_evidence_write.execute({ filename: 'huge.md', content: 'x'.repeat(524289) }, h.exec),
      (error) => error.message.includes('524288'),
    )

    const evidenceRoot = path.join(root, 'qa-evidence')
    await fs.mkdir(evidenceRoot, { recursive: true })
    const outside = path.join(root, 'outside')
    await fs.mkdir(outside, { recursive: true })
    await fs.symlink(outside, path.join(evidenceRoot, 'escape-dir'))
    await assert.rejects(
      h.tools.qa_evidence_write.execute({ filename: 'escape-dir/out.md', content: 'no' }, h.exec),
      (error) => error.message.includes('symlink refused') || error.message.includes('outside the QA evidence folder'),
    )
    await fs.symlink(path.join(outside, 'target.md'), path.join(evidenceRoot, 'escape-file.md'))
    await assert.rejects(
      h.tools.qa_evidence_write.execute({ filename: 'escape-file.md', content: 'no' }, h.exec),
      (error) => error.message.includes('must not be a symlink') || error.message.includes('qa_evidence_write failed'),
    )
    assert.equal(await fs.readdir(outside).then((names) => names.includes('out.md')), false)
  })

  it('restricts Playwright browser tools to QA presets and denies unsafe/file-access tools', async () => {
    const ctx = {
      get: (key) => key === 'agentPresets' ? { composedPreset: (agentCtx) => agentCtx?.preset } : undefined,
    }
    assert.deepEqual([...QA_BROWSER_PRESETS], ['egm', 'tester'])
    assert.deepEqual([...PLAYWRIGHT_DENIED_TOOLS].sort(), [
      'mcp__playwright__browser_drop',
      'mcp__playwright__browser_evaluate',
      'mcp__playwright__browser_file_upload',
      'mcp__playwright__browser_run_code_unsafe',
    ].sort())
    const egmAgent = { ctx: { preset: 'egm' }, session: { id: 'sess-eval' } }
    const testerAgent = { ctx: { preset: 'tester' }, session: { id: 's-tester', header: { origin: 'subagent', parentSession: 'sess-eval' } } }
    const otherEgmAgent = { ctx: { preset: 'egm' }, session: { id: 's-other' } }
    const designerAgent = { ctx: { preset: 'designer' }, session: { id: 's-designer' } }
    const internetAgent = { ctx: { preset: INTERNET_MODE_PRESET }, session: { id: 's-internet' } }
    assert.deepEqual([...INTERNET_ONLY_TOOLS], ['web_search', 'web_fetch', 'websearch', 'webfetch'])
    for (const tool of INTERNET_ONLY_TOOLS) {
      assert.equal(isInternetOnlyToolName(tool), true)
      assert.equal(qaToolRefusal(ctx, tool, internetAgent), undefined)
      for (const agent of [egmAgent, testerAgent, designerAgent]) {
        assert.match(qaToolRefusal(ctx, tool, agent), /restricted to Researcher .* and Leader/)
      }
      assert.match(qaToolRefusal(ctx, tool, null), /restricted to Researcher .* and Leader/)
      assert.equal(shouldHideGlobalTool('research', tool), false)
      assert.equal(shouldHideGlobalTool('kflow', tool), false)
      for (const preset of ['orchestrator', 'designer', 'deep-scan-editor', 'wide-scan-editor', 'egm', 'custodian', 'tester', 'cybersecurity', 'teaching', 'standard', 'ptc', null]) {
        assert.equal(shouldHideGlobalTool(preset, tool), true, `${tool} must be hidden for ${preset}`)
      }
    }
    assert.equal(isInternetOnlyToolName('browser'), true)
    assert.equal(isInternetOnlyToolName('mcp__playwright__browser_click'), false)
    assert.equal(shouldHideGlobalTool('research', 'mcp__playwright__browser_click'), true)
    assert.equal(shouldHideGlobalTool('egm', 'mcp__playwright__browser_click'), false)
    for (const agent of [egmAgent, testerAgent]) {
      assert.equal(qaBrowserToolRefusal(ctx, 'mcp__playwright__browser_click', agent), undefined)
      assert.equal(qaBrowserToolRefusal(ctx, 'mcp__playwright__browser_take_screenshot', agent), undefined)
      for (const denied of PLAYWRIGHT_DENIED_TOOLS) {
        assert.match(qaBrowserToolRefusal(ctx, denied, agent), /disabled for QA\/tester safety/)
      }
    }
    for (const tool of ['mcp__playwright__browser_click', ...PLAYWRIGHT_DENIED_TOOLS]) {
      assert.match(qaBrowserToolRefusal(ctx, tool, designerAgent), /restricted to QA\/EGM/)
    }
    assert.equal(qaBrowserToolRefusal(ctx, 'read', egmAgent), undefined)
    assert.equal(qaBrowserToolRefusal(ctx, 'mcp__other__tool', egmAgent), undefined)

    assert.equal(isTesterToolAllowed('mcp__playwright__browser_click'), true)
    assert.equal(isTesterToolAllowed('qa_evidence_write'), true)
    assert.equal(isTesterToolAllowed(PLAYWRIGHT_DENIED_TOOLS[0]), false)
    assert.equal(isTesterToolAllowed('read'), false)
    assert.match(qaToolRefusal(ctx, 'read', testerAgent), /not available to the restricted Tester/)
    assert.match(qaToolRefusal(ctx, 'session_bridge_send', testerAgent), /not available to the restricted Tester/)
    assert.equal(qaToolRefusal(ctx, 'qa_evidence_write', testerAgent), undefined)
    assert.match(qaToolRefusal(ctx, 'mcp__playwright__browser_click', testerAgent), /no test target is approved/)
    assert.match(qaToolRefusal(ctx, 'mcp__playwright__browser_click', egmAgent), /no test target is approved/)
    assert.equal(qaToolRefusal(ctx, 'read', egmAgent), undefined)
    assert.equal(qaToolRefusal(ctx, 'qa_evidence_write', egmAgent), undefined)

    const approveQuestions = mockUserQuestions((request) => ({
      answers: [{ id: request.questions[0].id, selected: ['Approve'] }],
    }))
    const approver = makeHarness({
      preset: 'kflow',
      permission: 'read-only',
      sessionId: 'sess-leader-approver',
      extraAgents: { 'sess-eval': { preset: 'egm', cwd: root } },
      userQuestions: approveQuestions,
    })
    await approver.tools.playwright_target_approve.execute({
      target: 'http://127.0.0.1:4321', sessionId: 'sess-eval',
    }, approver.exec)
    assert.deepEqual(playwrightApprovedTargets('sess-eval'), ['http://127.0.0.1:4321'])
    assert.equal(approveQuestions.calls.length, 0, 'Leader target approval shows no human card')
    assert.equal(qaToolRefusal(ctx, 'mcp__playwright__browser_click', testerAgent), undefined)
    assert.equal(qaToolRefusal(ctx, 'mcp__playwright__browser_click', egmAgent), undefined)
    assert.equal(qaToolRefusal(ctx, 'mcp__playwright__browser_navigate', egmAgent, { url: 'http://127.0.0.1:4321/' }), undefined)
    assert.match(qaToolRefusal(ctx, 'mcp__playwright__browser_navigate', egmAgent, { url: 'http://127.0.0.1:3080/' }), /blocked/i)
    assert.match(qaToolRefusal(ctx, 'mcp__playwright__browser_navigate', egmAgent, { url: 'http://localhost:4321/' }), /blocked/i)
    assert.match(qaToolRefusal(ctx, 'mcp__playwright__browser_tabs', egmAgent, { action: 'new', url: 'http://127.0.0.1:4174/' }), /blocked/i)
    assert.equal(qaToolRefusal(ctx, 'mcp__playwright__browser_tabs', egmAgent, { action: 'new', url: 'http://127.0.0.1:4321/' }), undefined)
    assert.match(qaToolRefusal(ctx, 'mcp__playwright__browser_click', otherEgmAgent), /no test target is approved/)
  })

  it('registers the global guard and hides denied browser tools for QA agents', async () => {
    let guard
    const restricted = []
    const listeners = new Map()
    const agents = new Map()
    const permissions = { set: () => {} }
    const sandbox = { resolve: () => ({ mode: 'read-only' }) }
    const ctx = {
      tools: {
        register: () => () => {},
        guard: (fn) => { guard = fn; return () => {} },
      },
      systemPrompt: { section: () => () => {} },
      effect: (run) => { run() },
      on: (event, handler) => { listeners.set(event, handler); return () => {} },
      get: (key) => {
        if (key === 'agentPresets') return { composedPreset: (agentCtx) => agentCtx?.preset }
        if (key === 'permissionPresets') return permissions
        if (key === 'agents') return { get: (id) => agents.get(id) }
        return undefined
      },
    }
    apply(ctx, {})
    assert.equal(typeof guard, 'function')
    const tester = {
      id: 'sess-tester',
      session: { id: 'sess-tester', header: { origin: 'subagent', parentSession: 'sess-eval' } },
      ctx: {
        preset: 'tester',
        effect: (run) => run(),
        tools: {
          schemas: () => [
            ...PLAYWRIGHT_DENIED_TOOLS.map((name) => ({ name })),
            { name: 'mcp__playwright__browser_click' },
            { name: 'qa_evidence_write' },
            { name: 'read' },
            { name: 'session_bridge_send' },
            { name: 'ask_user_question' },
          ],
          restrict: (filter) => { restricted.push(filter); return () => {} },
        },
      },
    }
    agents.set(tester.id, tester)
    listeners.get('agent/created')({ agent: tester })
    assert.deepEqual(restricted, [{ deny: [...PLAYWRIGHT_DENIED_TOOLS, 'read', 'session_bridge_send', 'ask_user_question'] }])
    assert.match(guard({ name: PLAYWRIGHT_DENIED_TOOLS[0], agent: tester }), /disabled for QA\/tester safety/)
    assert.match(guard({ name: 'read', agent: tester }), /not available to the restricted Tester/)
    assert.match(guard({ name: 'mcp__playwright__browser_click', agent: tester }), /no test target is approved/)
    assert.equal(guard({ name: 'qa_evidence_write', agent: tester }), undefined)
    assert.match(guard({ name: 'mcp__playwright__browser_click', agent: { ctx: { preset: 'designer' }, session: { id: 'x' } } }), /restricted to QA\/EGM/)
    assert.match(guard({ name: 'ask_user_question', agent: tester }), /Only Leader \(kflow\)/)
    const leaderAgentForGuard = { ctx: { preset: 'kflow' }, session: { id: 'sess-leader-guard' } }
    assert.equal(guard({ name: 'ask_user_question', agent: leaderAgentForGuard }), undefined)
    const approveQuestions = mockUserQuestions((request) => ({
      answers: [{ id: request.questions[0].id, selected: ['Approve'] }],
    }))
    const approver = makeHarness({
      preset: 'kflow',
      permission: 'read-only',
      sessionId: 'sess-leader-approver',
      extraAgents: { 'sess-eval': { preset: 'egm', cwd: root } },
      userQuestions: approveQuestions,
    })
    await approver.tools.playwright_target_approve.execute({
      target: 'http://127.0.0.1:4321', sessionId: 'sess-eval',
    }, approver.exec)
    assert.equal(approveQuestions.calls.length, 0)
    assert.equal(guard({ name: 'mcp__playwright__browser_click', agent: tester }), undefined)
    assert.match(guard({ name: 'mcp__playwright__browser_navigate', agent: tester, arguments: { url: 'http://127.0.0.1:3080/' } }), /blocked/i)
  })

  it('allows ask_user_question only in the Leader session and hides/denies it everywhere else', () => {
    assert.deepEqual([...HUMAN_QUESTION_TOOLS], ['ask_user_question'])
    assert.deepEqual([...PLAYWRIGHT_TARGET_APPROVER_PRESETS], ['kflow'])
    const ctx = { get: (key) => key === 'agentPresets' ? { composedPreset: (agentCtx) => agentCtx?.preset } : undefined }
    const leader = { ctx: { preset: 'kflow' }, session: { id: 'sess-leader' } }
    assert.equal(shouldHideGlobalTool('kflow', 'ask_user_question'), false)
    assert.equal(qaToolRefusal(ctx, 'ask_user_question', leader), undefined)
    for (const preset of ['orchestrator', 'designer', 'deep-scan-editor', 'wide-scan-editor', 'egm', 'tester', 'custodian', 'research', 'cybersecurity', 'teaching', null]) {
      assert.equal(shouldHideGlobalTool(preset, 'ask_user_question'), true, `ask_user_question must be hidden for ${preset}`)
      const agent = preset ? { ctx: { preset }, session: { id: `s-${preset}` } } : null
      assert.match(qaToolRefusal(ctx, 'ask_user_question', agent), /Only Leader \(kflow\)/, `ask_user_question must be denied for ${preset}`)
    }
  })

  it('hides denied browser tools registered after agent creation', async () => {
    let guard
    const restricted = []
    const schemaScopes = []
    const listeners = new Map()
    const agents = new Map()
    const ctx = {
      tools: { register: () => () => {}, guard: (fn) => { guard = fn; return () => {} } },
      systemPrompt: { section: () => () => {} },
      effect: (run) => { run() },
      on: (event, handler) => { listeners.set(event, handler); return () => {} },
      get: (key) => {
        if (key === 'agentPresets') return { composedPreset: (agentCtx) => agentCtx?.preset }
        if (key === 'permissionPresets') return { set: () => {} }
        if (key === 'agents') return { get: (id) => agents.get(id) }
        return undefined
      },
    }
    apply(ctx, {})
    const makeAgent = (id, preset, initialTools) => {
      const current = [...initialTools]
      const denied = new Set()
      const agent = {
        id,
        session: { id, header: {} },
        ctx: {
          preset,
          effect: (run) => run(),
          tools: {
            schemas: (scope) => {
              schemaScopes.push(scope)
              return current.filter((name) => !denied.has(name)).map((name) => ({ name }))
            },
            restrict: (filter) => {
              restricted.push(filter)
              for (const name of filter.deny ?? []) denied.add(name)
              return () => {}
            },
          },
        },
      }
      agents.set(id, agent)
      return {
        agent,
        addTool: (name) => { current.push(name) },
      }
    }

    const egm = makeAgent('sess-egm', 'egm', ['mcp__playwright__browser_click'])
    listeners.get('agent/created')({ agent: egm.agent })
    assert.equal(restricted.length, 0, 'allowed Playwright tools stay visible')
    egm.addTool('mcp__playwright__browser_evaluate')
    listeners.get('tools/change')()
    assert.deepEqual(restricted.map((filter) => filter.deny), [['mcp__playwright__browser_evaluate']])
    assert.equal(schemaScopes.at(-1), egm.agent, 'schema hide must inspect the agent-scoped view')
    assert.match(guard({ name: 'mcp__playwright__browser_evaluate', agent: egm.agent }), /disabled for QA\/tester safety/)
  })
})

describe('Playwright target approval and fail-closed proxy', () => {
  it('rejects unsafe targets, allows direct Leader-only authorization for QA sessions without cards, and validates target scope', async () => {
    const unsafe = [
      '',
      'not a url',
      'file:///etc/passwd',
      'ftp://127.0.0.1:4321',
      'http://user:pass@127.0.0.1:4321',
      'http://127.0.0.1:3080',
      'http://127.0.0.1:3081',
      'http://127.0.0.1:3000',
      'http://127.0.0.1:8080',
      'http://127.0.0.1:80',
      'http://localhost:3080',
      'http://localhost:4321',
      'http://localhost.:4321',
      'http://foo.localhost:4321',
      'http://[::1]:3080',
      'http://10.0.0.5:4321',
      'http://172.16.0.1:4321',
      'http://192.168.1.5:4321',
      'http://169.254.169.254:80',
      'http://0.0.0.0:4321',
      'http://service.internal/',
      'http://internal-host.local/',
    ]
    for (const target of unsafe) {
      assert.throws(() => normalizeApprovedTarget(target), PlaywrightGuardError, `must reject ${target}`)
    }
    assert.equal(normalizeApprovedTarget('http://127.0.0.1:4321/demo?x=1#frag'), 'http://127.0.0.1:4321')

    const blockedQuestions = mockUserQuestions()
    const h = makeHarness({
      preset: 'kflow',
      permission: 'read-only',
      userQuestions: blockedQuestions,
      sessionId: 'sess-leader-approver',
      extraAgents: {
        'sess-qa': { preset: 'egm', cwd: root },
        'sess-designer': { preset: 'designer', cwd: root },
        'sess-sub': { preset: 'egm', cwd: root, origin: 'subagent', parentSession: 'sess-qa' },
        'sess-other-ws': { preset: 'egm', cwd: path.join(root, 'other') },
      },
    })
    await assert.rejects(
      h.tools.playwright_target_approve.execute({ target: 'http://127.0.0.1:3080', sessionId: 'sess-qa' }, h.exec),
      (error) => error instanceof Error && /blocked as an internal\/reserved service/.test(error.message),
    )
    assert.equal(blockedQuestions.calls.length, 0, 'blocked target must be refused before any card')
    assert.deepEqual(playwrightApprovedTargets(), [])

    for (const preset of ['egm', 'designer', 'orchestrator']) {
      const wrongRole = makeHarness({ preset, permission: 'read-only', userQuestions: mockUserQuestions() })
      await assert.rejects(
        wrongRole.tools.playwright_target_approve.execute({ target: 'http://127.0.0.1:4321' }, wrongRole.exec),
        (error) => error instanceof Error && /requires Leader \(kflow\)/.test(error.message),
      )
    }
    for (const [sessionId, pattern] of [
      ['sess-missing', /not a live root QA\/EGM|could not be resolved/],
      ['sess-designer', /must be QA\/EGM \(egm\)/],
      ['sess-sub', /not a live root QA\/EGM/],
      ['sess-other-ws', /workspace must match Leader workspace/],
    ]) {
      await assert.rejects(
        h.tools.playwright_target_approve.execute({ target: 'http://127.0.0.1:4321', sessionId }, h.exec),
        (error) => error instanceof Error && pattern.test(error.message),
        `target validation must reject ${sessionId}`,
      )
    }
    assert.deepEqual(playwrightApprovedTargets(), [])

    const result = await h.tools.playwright_target_approve.execute({
      target: 'http://127.0.0.1:4321/demo', sessionId: 'sess-qa',
    }, h.exec)
    assert.deepEqual(result, {
      origin: 'http://127.0.0.1:4321',
      approved: true,
      alreadyApproved: false,
      targets: ['http://127.0.0.1:4321'],
    })
    assert.equal(blockedQuestions.calls.length, 0, 'Leader direct approval must not open a human card')
    assert.deepEqual(playwrightApprovedTargets('sess-qa'), ['http://127.0.0.1:4321'])
    assert.deepEqual(playwrightApprovedTargets('sess-leader-approver'), [])
    const again = await h.tools.playwright_target_approve.execute({
      target: 'http://127.0.0.1:4321/other-path', sessionId: 'sess-qa',
    }, h.exec)
    assert.equal(again.alreadyApproved, true)
    assert.equal(blockedQuestions.calls.length, 0, 'already-approved target needs no card')

    await assert.rejects(
      assertTargetApprovable('http://demo.example', {
        resolveHost: async () => [{ address: '127.0.0.1', family: 4 }],
      }),
      (error) => error instanceof PlaywrightGuardError && /resolves to non-public address/.test(error.message),
    )
    assert.equal(
      await assertTargetApprovable('http://demo.example', {
        resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
      }),
      'http://demo.example',
    )
  })

  it('blocks every Playwright tool when no target is approved and scopes approval to the QA/Tester session', async () => {
    const ctx = { get: (key) => key === 'agentPresets' ? { composedPreset: (agentCtx) => agentCtx?.preset } : undefined }
    const qaAgent = { ctx: { preset: 'egm' }, session: { id: 'sess-qa', header: { cwd: root } } }
    const testerAgent = { ctx: { preset: 'tester' }, session: { id: 'sess-tester', header: { origin: 'subagent', parentSession: 'sess-qa' } } }
    const otherQaAgent = { ctx: { preset: 'egm' }, session: { id: 'sess-other-qa', header: { cwd: root } } }
    for (const name of ['mcp__playwright__browser_snapshot', 'mcp__playwright__browser_click', 'mcp__playwright__browser_navigate']) {
      assert.match(playwrightTargetGuardRefusal(name, {}), /blocked: no test target is approved/)
      assert.match(qaToolRefusal(ctx, name, qaAgent, {}), /blocked: no test target is approved/)
    }
    const h = makeHarness({
      preset: 'kflow',
      permission: 'read-only',
      sessionId: 'sess-leader-approver',
      extraAgents: { 'sess-qa': { preset: 'egm', cwd: root } },
    })
    await h.tools.playwright_target_approve.execute({ target: 'http://127.0.0.1:4321', sessionId: 'sess-qa' }, h.exec)
    assert.equal(playwrightTargetGuardRefusal('mcp__playwright__browser_snapshot', {}, undefined, qaAgent), undefined)
    assert.equal(playwrightTargetGuardRefusal('mcp__playwright__browser_navigate', { url: 'http://127.0.0.1:4321/' }, undefined, qaAgent), undefined)
    assert.match(
      playwrightTargetGuardRefusal('mcp__playwright__browser_navigate', { url: 'http://127.0.0.1:3080/' }, undefined, qaAgent),
      /blocked target/i,
    )
    assert.match(
      playwrightTargetGuardRefusal('mcp__playwright__browser_navigate', { url: 'http://localhost:4321/' }, undefined, qaAgent),
      /blocked target/i,
    )
    assert.match(
      playwrightTargetGuardRefusal('mcp__playwright__browser_tabs', { action: 'new', url: 'http://127.0.0.1:4174/' }, undefined, qaAgent),
      /blocked target/i,
    )
    assert.equal(
      playwrightTargetGuardRefusal('mcp__playwright__browser_tabs', { action: 'new', url: 'http://127.0.0.1:4321/' }, undefined, qaAgent),
      undefined,
    )
    assert.equal(playwrightTargetGuardRefusal('mcp__playwright__browser_click', {}, undefined, testerAgent), undefined, 'Tester inherits its QA parent approval')
    assert.match(playwrightTargetGuardRefusal('mcp__playwright__browser_click', {}, undefined, otherQaAgent), /no test target is approved/)
    assert.match(qaToolRefusal(ctx, 'mcp__playwright__browser_click', otherQaAgent, {}), /no test target is approved/)
  })

  it('honors configured blocked ports, per-session scoping, inheritance, and TTL expiry without human cards', async () => {
    let clock = 1000
    configurePlaywrightTargetsForTests({ ttlMs: 50, now: () => clock, blockedPorts: [4321], clear: true })
    const questions = mockUserQuestions()
    const h = makeHarness({
      preset: 'kflow',
      permission: 'read-only',
      sessionId: 'sess-leader-approver',
      extraAgents: { 'sess-qa': { preset: 'egm', cwd: root } },
      userQuestions: questions,
    })
    await assert.rejects(
      h.tools.playwright_target_approve.execute({ target: 'http://127.0.0.1:4321', sessionId: 'sess-qa' }, h.exec),
      /blocked as an internal\/reserved service/,
    )
    assert.equal(questions.calls.length, 0, 'configured blocked port must be refused before approval')
    assert.deepEqual(playwrightApprovedTargets(), [])

    const target = 'http://127.0.0.1:4400'
    const qaAgent = { ctx: { preset: 'egm' }, session: { id: 'sess-qa', header: { cwd: root } } }
    const otherSession = { ctx: { preset: 'egm' }, session: { id: 'sess-other-qa', header: { cwd: root } } }
    const child = { ctx: { preset: 'tester' }, session: { id: 's-child', header: { origin: 'subagent', parentSession: 'sess-qa' } } }
    const approved = await h.tools.playwright_target_approve.execute({ target: `${target}/demo`, sessionId: 'sess-qa' }, h.exec)
    assert.equal(approved.origin, target)
    assert.equal(approved.alreadyApproved, false)
    assert.deepEqual(approved.targets, [target])
    assert.equal(questions.calls.length, 0)
    assert.equal(playwrightTargetGuardRefusal('mcp__playwright__browser_click', {}, undefined, qaAgent), undefined)
    assert.match(playwrightTargetGuardRefusal('mcp__playwright__browser_click', {}, undefined, otherSession), /no test target is approved/)
    assert.match(qaToolRefusal(
      { get: (key) => key === 'agentPresets' ? { composedPreset: (c) => c?.preset } : undefined },
      'mcp__playwright__browser_navigate',
      otherSession,
      { url: `${target}/` },
    ), /no test target is approved/)
    assert.equal(playwrightTargetGuardRefusal('mcp__playwright__browser_navigate', { url: `${target}/page` }, undefined, child), undefined)

    clock += 100
    assert.match(playwrightTargetGuardRefusal('mcp__playwright__browser_click', {}, undefined, qaAgent), /no test target is approved/)
    assert.deepEqual(playwrightApprovedTargets(), [])
    const reapproved = await h.tools.playwright_target_approve.execute({ target, sessionId: 'sess-qa' }, h.exec)
    assert.equal(reapproved.alreadyApproved, false)
    assert.equal(questions.calls.length, 0)

    const state = createPlaywrightGuardState({ ttlMs: 100, now: () => clock })
    state.approve(target, 'session-a')
    assert.equal(state.has(target, 'session-a'), true)
    assert.equal(state.has(target, 'session-b'), false)
    assert.match(state.originRefusal(target, 'session-b'), /not approved/)
    clock += 101
    assert.equal(state.has(target, 'session-a'), false)
    assert.match(state.originRefusal(target), /not approved/)
  })

  it('proxy fails closed with no target and blocks redirects, new origins and internal services', async () => {
    const listen = (server) => new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => resolve(server.address().port))
    })
    const close = (server) => new Promise((resolve) => {
      if (!server.listening) return resolve()
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections()
      server.close(() => resolve())
    })
    const proxyGet = (proxyPort, targetUrl) => new Promise((resolve, reject) => {
      const target = new URL(targetUrl)
      const req = http.request({
        host: '127.0.0.1',
        port: proxyPort,
        method: 'GET',
        path: targetUrl,
        headers: { host: target.host },
      }, (res) => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }))
      })
      req.on('error', reject)
      req.end()
    })
    const rawProxy = (proxyPort, requestText, echoPayload) => new Promise((resolve, reject) => {
      const socket = net.connect({ host: '127.0.0.1', port: proxyPort }, () => socket.write(requestText))
      let data = ''
      let sentEcho = false
      const finish = () => { socket.destroy(); resolve(data) }
      socket.setTimeout(3000, finish)
      socket.on('data', (chunk) => {
        data += chunk.toString('utf8')
        if (!data.includes('\r\n\r\n')) return
        if (data.startsWith('HTTP/1.1 200') && echoPayload && !sentEcho) {
          sentEcho = true
          socket.write(echoPayload)
          return
        }
        if (data.startsWith('HTTP/1.1 4') || data.startsWith('HTTP/1.1 5') || (sentEcho && data.includes(`echo:${echoPayload}`))) finish()
      })
      socket.on('error', (error) => { if (data !== '') finish(); else reject(error) })
    })

    const other = http.createServer((_req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('other internal ok') })
    const otherPort = await listen(other)
    const target = http.createServer((req, res) => {
      if (req.url === '/redirect') {
        res.writeHead(302, { location: `http://127.0.0.1:${otherPort}/secret` })
        res.end()
        return
      }
      if (req.url === '/redirect3080') {
        res.writeHead(302, { location: 'http://127.0.0.1:3080/' })
        res.end()
        return
      }
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('target ok')
    })
    const targetPort = await listen(target)
    const echo = net.createServer((socket) => {
      socket.on('data', (chunk) => socket.write(`echo:${chunk.toString('utf8')}`))
    })
    const echoPort = await listen(echo)
    const targetOrigin = `http://127.0.0.1:${targetPort}`

    const state = createPlaywrightGuardState()
    const proxy = createPlaywrightProxyServer({ state })
    const proxyPort = await listen(proxy)

    try {
      // No target approved: block everything.
      const before = await proxyGet(proxyPort, `${targetOrigin}/`)
      assert.equal(before.status, 403)
      assert.match(before.body, /not approved/)
      const blockedConnect = await rawProxy(proxyPort, `CONNECT 127.0.0.1:${targetPort} HTTP/1.1\r\nHost: 127.0.0.1:${targetPort}\r\n\r\n`)
      assert.match(blockedConnect, /^HTTP\/1\.1 403 Forbidden/)

      state.approve(targetOrigin)
      assert.deepEqual(state.list(), [targetOrigin])

      const allowed = await proxyGet(proxyPort, `${targetOrigin}/`)
      assert.equal(allowed.status, 200)
      assert.equal(allowed.body, 'target ok')

      // Other loopback services and DSH/localhost endpoints remain blocked.
      for (const blockedUrl of [
        `http://127.0.0.1:${otherPort}/`,
        'http://127.0.0.1:3080/',
        'http://localhost:3080/',
        'http://127.0.0.1:3081/',
        'http://127.0.0.1:3000/',
      ]) {
        const response = await proxyGet(proxyPort, blockedUrl)
        assert.equal(response.status, 403, blockedUrl)
        assert.match(response.body, /Playwright target guard/)
      }
      for (const authority of ['127.0.0.1:3080', 'localhost:3080', `localhost:${targetPort}`, `127.0.0.1:${otherPort}`]) {
        const response = await rawProxy(proxyPort, `CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n`)
        assert.match(response, /^HTTP\/1\.1 403 Forbidden/, authority)
      }

      // Redirects: source redirect is allowed, follow-up target is blocked.
      const redirect = await proxyGet(proxyPort, `${targetOrigin}/redirect`)
      assert.equal(redirect.status, 302)
      assert.equal(redirect.headers.location, `http://127.0.0.1:${otherPort}/secret`)
      const redirected = await proxyGet(proxyPort, redirect.headers.location)
      assert.equal(redirected.status, 403)
      const redirectDsh = await proxyGet(proxyPort, `${targetOrigin}/redirect3080`)
      assert.equal(redirectDsh.status, 302)
      const redirectedDsh = await proxyGet(proxyPort, redirectDsh.headers.location)
      assert.equal(redirectedDsh.status, 403)

      // Approved HTTPS CONNECT tunnel works; unapproved loopback CONNECT stays blocked.
      const httpsOrigin = `https://127.0.0.1:${echoPort}`
      state.approve(httpsOrigin)
      const tunnel = await rawProxy(
        proxyPort,
        `CONNECT 127.0.0.1:${echoPort} HTTP/1.1\r\nHost: 127.0.0.1:${echoPort}\r\n\r\n`,
        'ping',
      )
      assert.match(tunnel, /^HTTP\/1\.1 200 Connection Established/)
      assert.match(tunnel, /echo:ping/)
    } finally {
      await close(proxy)
      await close(target)
      await close(other)
      await close(echo)
    }
  })

  it('proxy blocks DNS-rebinding-approved hostnames that resolve to loopback at request time', async () => {
    const state = createPlaywrightGuardState()
    const origin = await assertTargetApprovable('http://demo.example', {
      resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
    })
    state.approve(origin)
    const proxy = createPlaywrightProxyServer({
      state,
      resolveHost: async () => [{ address: '127.0.0.1', family: 4 }],
    })
    const port = await new Promise((resolve, reject) => {
      proxy.once('error', reject)
      proxy.listen(0, '127.0.0.1', () => resolve(proxy.address().port))
    })
    try {
      const response = await new Promise((resolve, reject) => {
        const req = http.request({
          host: '127.0.0.1',
          port,
          method: 'GET',
          path: 'http://demo.example/',
          headers: { host: 'demo.example' },
        }, (res) => {
          const chunks = []
          res.on('data', (chunk) => chunks.push(chunk))
          res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }))
        })
        req.on('error', reject)
        req.end()
      })
      assert.equal(response.status, 403)
      assert.match(response.body, /resolves to non-public address/)
    } finally {
      await new Promise((resolve) => {
        if (typeof proxy.closeAllConnections === 'function') proxy.closeAllConnections()
        proxy.close(() => resolve())
      })
    }
  })
})

describe('Graphify build command guard and query tools', () => {
  it('allows Graphify build/refresh only for the Codebase Editor presets', () => {
    assert.deepEqual([...EDITOR_PRESETS], ['deep-scan-editor', 'wide-scan-editor'])
    assert.equal(GRAPHIFY_COMMAND_NAME, 'graphify')
    for (const preset of EDITOR_PRESETS) assert.equal(graphifyCommandRefusal(preset), undefined)
    for (const preset of ['kflow', 'orchestrator', 'designer', 'custodian', 'egm', 'tester', 'research', 'standard', 'ptc', 'minimal', null]) {
      const refusal = graphifyCommandRefusal(preset)
      assert.match(refusal, /restricted to the Codebase Editor presets \(deep-scan-editor, wide-scan-editor\)/)
      assert.match(refusal, /query tools only/)
    }
  })

  it('keeps Graphify query tools available to primary roles and denied for Tester', () => {
    const ctx = {
      get: (key) => key === 'agentPresets' ? { composedPreset: (agentCtx) => agentCtx?.preset } : undefined,
    }
    assert.deepEqual([...GRAPHIFY_QUERY_TOOLS], [
      'graphify_query_graph',
      'graphify_get_node',
      'graphify_get_neighbors',
      'graphify_shortest_path',
      'graphify_status',
      'graphify_project_resource',
    ])
    for (const preset of ['kflow', 'orchestrator', 'designer', 'deep-scan-editor', 'wide-scan-editor', 'egm', 'custodian']) {
      const agent = { ctx: { preset }, session: { id: `s-${preset}` } }
      for (const tool of GRAPHIFY_QUERY_TOOLS) {
        assert.equal(qaToolRefusal(ctx, tool, agent), undefined, `${tool} should be available in ${preset}`)
      }
    }
    const tester = { ctx: { preset: 'tester' }, session: { id: 's-tester' } }
    for (const tool of GRAPHIFY_QUERY_TOOLS) {
      assert.match(qaToolRefusal(ctx, tool, tester), /not available to the restricted Tester/)
      assert.equal(isTesterToolAllowed(tool), false)
    }
  })

  it('mounts an agent-scoped /graphify refusal for non-editor agents and disposes it for editors', () => {
    const listeners = new Map()
    const agents = new Map()
    const registeredCommands = []
    const disposals = []
    const ctx = {
      tools: { register: () => () => {}, guard: () => () => {} },
      systemPrompt: { section: () => () => {} },
      effect: (run) => { run() },
      on: (event, handler) => { listeners.set(event, handler); return () => {} },
      get: (key) => {
        if (key === 'agentPresets') return { composedPreset: (agentCtx) => agentCtx?.preset }
        if (key === 'permissionPresets') return { set: () => {} }
        if (key === 'agents') return { get: (id) => agents.get(id) }
        if (key === 'commands') return { register: () => () => {} }
        return undefined
      },
    }
    apply(ctx, {})
    const makeAgent = (id, preset) => {
      const guardDefinitions = []
      const agent = {
        id,
        session: { id, header: { preset } },
        ctx: {
          preset,
          plugin(def) {
            const entry = { def, disposed: false }
            guardDefinitions.push(entry)
            const child = {
              effect: (run) => run(),
              commands: {
                register: (definition) => {
                  registeredCommands.push(definition)
                  return () => {}
                },
              },
            }
            if (def.name === 'dsh-kflow-ops:graphify-command-guard') {
              assert.deepEqual(def.inject, ['commands'])
              def.apply(child)
            }
            return { dispose: () => { entry.disposed = true; disposals.push(entry) } }
          },
        },
        guardDefinitions,
      }
      agents.set(id, agent)
      return agent
    }
    const reviewer = makeAgent('sess-reviewer', 'kflow')
    listeners.get('agent/created')({ agent: reviewer })
    assert.equal(reviewer.guardDefinitions.length, 1)
    assert.equal(registeredCommands.length, 1)
    assert.equal(registeredCommands[0].name, 'graphify')
    assert.match(registeredCommands[0].description, /Editor-only/)
    const refusal = registeredCommands[0].handler({ rawInput: 'build --code-only', signal: new AbortController().signal })
    assert.equal(refusal.kind, 'error')
    assert.match(refusal.text, /restricted to the Codebase Editor presets \(deep-scan-editor, wide-scan-editor\)/)
    // Duplicate creation event for the same live agent reuses its guard.
    listeners.get('agent/created')({ agent: reviewer })
    assert.equal(reviewer.guardDefinitions.length, 1)
    // Switching to an Editor preset disposes the scoped shadow so upstream /graphify runs.
    reviewer.ctx.preset = 'deep-scan-editor'
    listeners.get('agent-preset/selected')(reviewer.id, 'deep-scan-editor')
    assert.equal(reviewer.guardDefinitions[0].disposed, true)
    assert.equal(disposals.length, 1)
    listeners.get('agent-preset/selected')(reviewer.id, 'deep-scan-editor')
    assert.equal(disposals.length, 1)
    reviewer.ctx.preset = 'wide-scan-editor'
    listeners.get('agent-preset/selected')(reviewer.id, 'wide-scan-editor')
    assert.equal(disposals.length, 1)
    // Switching back to a read-only role mounts a fresh refusal guard.
    reviewer.ctx.preset = 'kflow'
    listeners.get('agent-preset/selected')(reviewer.id, 'kflow')
    assert.equal(reviewer.guardDefinitions.length, 2)
    assert.equal(reviewer.guardDefinitions[1].disposed, false)
    // Edge: both editor presets get no shadow; generic standard/ptc presets do.
    for (const preset of EDITOR_PRESETS) {
      const editor = makeAgent(`sess-${preset}`, preset)
      listeners.get('agent/created')({ agent: editor })
      assert.equal(editor.guardDefinitions.length, 0)
    }
    for (const preset of ['standard', 'ptc']) {
      const generic = makeAgent(`sess-generic-${preset}`, preset)
      listeners.get('agent/created')({ agent: generic })
      assert.equal(generic.guardDefinitions.length, 1)
    }
  })

  it('enforces code-only builds through the preset wrapper and forwards update/version', async () => {
    const wrapper = fileURLToPath(new URL('../bin/graphify-code-only', import.meta.url))
    const fake = path.join(root, 'fake-graphify.sh')
    await fs.writeFile(fake, '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 })
    const env = { ...process.env, HOME: root, KENTAUR_GRAPHIFY_BIN: fake }
    const version = spawnSync(wrapper, ['--version'], { env, encoding: 'utf8' })
    assert.equal(version.status, 0)
    assert.equal(version.stdout.trim(), '--version')
    const blocked = spawnSync(wrapper, [root, '--no-viz'], { env, encoding: 'utf8' })
    assert.equal(blocked.status, 2)
    assert.match(blocked.stderr, /code-only local indexing is required/)
    assert.equal(blocked.stdout, '')
    const build = spawnSync(wrapper, [root, '--code-only', '--no-viz'], { env, encoding: 'utf8' })
    assert.equal(build.status, 0)
    assert.deepEqual(build.stdout.trim().split('\n'), [root, '--code-only', '--no-viz'])
    const update = spawnSync(wrapper, ['update', root, '--no-cluster'], { env, encoding: 'utf8' })
    assert.equal(update.status, 0)
    assert.deepEqual(update.stdout.trim().split('\n'), ['update', root, '--no-cluster'])
  })

  it('refuses to execute a user-writable target as root', async () => {
    if (typeof process.getuid !== 'function' || process.getuid() !== 0) return
    const wrapper = fileURLToPath(new URL('../bin/graphify-code-only', import.meta.url))
    const fake = path.join(root, 'writable-graphify.sh')
    await fs.writeFile(fake, '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o777 })
    await fs.chmod(fake, 0o777)
    const env = { ...process.env, HOME: root, KENTAUR_GRAPHIFY_BIN: fake }
    const result = spawnSync(wrapper, ['--version'], { env, encoding: 'utf8' })
    assert.equal(result.status, 126)
    assert.match(result.stderr, /refusing to execute/)
    assert.equal(result.stdout, '')
  })
})

