import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'

import {
  CAPABILITY_REGISTRY_PATH,
  CLI_SANDBOX_BY_PRESET,
  DEFAULT_CLI_TIMEOUT_MS,
  HarnessCapabilityError,
  HarnessUnavailableError,
  cliSandboxForPreset,
  createClaudeCodeAdapter,
  createCodexAdapter,
  createExternalAdapters,
  createOpenCodeAdapter,
  loadCapabilityRegistry,
  resolveCliTimeoutMs,
} from '../harnesses.js'
import { extractEvidenceRecord } from '../tools.js'

const AUTH_ENV = {
  KENTAUR_FLOW_OPENCODE_URL: 'http://127.0.0.1:4096/',
  KENTAUR_FLOW_OPENCODE_PASSWORD: 'secret',
}

function response(body, status = 200) {
  if (status === 204) return new Response(null, { status })
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function makeOpenCodeFetch() {
  const state = {
    active: true,
    sessions: [
      {
        id: 'ses_1',
        title: 'OPD - KT: QA',
        agent: 'kentaur-egm',
        model: { id: 'm1', providerID: 'p1', variant: 'max' },
        location: { directory: '/work/project' },
        time: { created: 100, updated: 200 },
      },
    ],
    messages: [
      { id: 'msg_1', type: 'user', time: { created: 110 }, text: 'hello' },
      {
        id: 'msg_2', type: 'assistant', time: { created: 120 },
        content: [
          { type: 'text', text: 'answer' },
          { type: 'tool', id: 'call_1', name: 'bash', state: { status: 'completed', input: { cmd: 'ls' }, content: [{ type: 'text', text: 'tool out' }] } },
          { type: 'tool', id: 'call_2', name: 'read', state: { status: 'error', input: { path: 'x' }, error: { type: 'tool-error', message: 'boom' } } },
        ],
      },
    ],
  }
  const requests = []
  const fetchImpl = async (url, options = {}) => {
    const parsed = new URL(url)
    requests.push({ method: options.method ?? 'GET', path: parsed.pathname + parsed.search, headers: options.headers, body: options.body ? JSON.parse(options.body) : undefined })
    const p = parsed.pathname
    if (p === '/api/session' && (options.method ?? 'GET') === 'GET') return response({ data: state.sessions })
    if (p === '/api/session/active') {
      return response({ data: state.active ? { ses_1: { type: 'running' } } : {} })
    }
    if (p === '/api/session' && options.method === 'POST') {
      const body = JSON.parse(options.body)
      return response({ data: { id: 'ses_new', title: body.title, agent: body.agent, location: body.location, time: { created: 300, updated: 300 } } })
    }
    if (p === '/api/session/ses_1' && (options.method ?? 'GET') === 'GET') return response({ data: state.sessions[0] })
    if (p === '/api/session/ses_1' && options.method === 'PATCH') {
      const body = JSON.parse(options.body)
      state.sessions[0].title = body.title
      return response({ data: state.sessions[0] })
    }
    if (p === '/api/session/ses_1/message') return response({ data: state.messages, cursor: {} })
    if (p === '/api/session/ses_1/prompt') return response({ data: { id: 'inbox_1' } })
    if (p === '/api/session/ses_1/model' && options.method === 'POST') {
      const body = JSON.parse(options.body)
      state.sessions[0].model = { id: body.model.id, providerID: body.model.providerID, ...(body.model.variant ? { variant: body.model.variant } : {}) }
      return response({ data: state.sessions[0] })
    }
    if (p === '/api/experimental/session/ses_1/wait') {
      state.active = false
      return response(null, 204)
    }
    if (p === '/api/model') {
      return response({
        data: [
          { id: 'm1', modelID: 'm1', providerID: 'p1', name: 'Model One', variants: [{ id: 'high' }, { id: 'max' }], enabled: true },
          { id: 'm2', modelID: 'm2', providerID: 'p1', name: 'Disabled', variants: [], enabled: false },
        ],
      })
    }
    if (p === '/api/model/default') return response({ data: { providerID: 'p1', modelID: 'm1', name: 'Model One' } })
    return response({ error: 'not found' }, 404)
  }
  return { fetchImpl, requests, state }
}

describe('OpenCode Desktop HTTP adapter', () => {
  it('reports unavailable without URL and throws honest errors', async () => {
    const adapter = createOpenCodeAdapter({ env: {} })
    assert.equal(adapter.availability().available, false)
    assert.match(adapter.availability().reason, /KENTAUR_FLOW_OPENCODE_URL/)
    await assert.rejects(adapter.list({}), (error) => error instanceof HarnessUnavailableError)
    assert.equal(adapter.code, 'OPD')
    assert.equal(adapter.id, 'opencode')
  })

  it('lists active-mapped sessions, reads state/events, prompts, renames, models and waits', async () => {
    const { fetchImpl, requests, state } = makeOpenCodeFetch()
    const adapter = createOpenCodeAdapter({ env: AUTH_ENV, fetchImpl })
    assert.equal(adapter.availability().available, true)

    const listed = await adapter.list({})
    assert.equal(listed.items.length, 1)
    const row = listed.items[0]
    assert.equal(row.sessionId, 'ses_1')
    assert.equal(row.projections.values.agentPreset, 'egm')
    assert.equal(row.running, true)
    assert.equal(row.cwd, '/work/project')
    assert.equal(row.projections.values.modelSelection.lastUsed.provider, 'p1')
    assert.equal(row.projections.values.modelSelection.lastUsed.model, 'm1')
    assert.equal(row.projections.values.modelSelection.lastUsed.reasoningEffort, 'max')
    assert.equal(requests[0].headers.Authorization, `Basic ${Buffer.from('opencode:secret').toString('base64')}`)

    const st = await adapter.state({ sessionId: 'ses_1' })
    assert.equal(st.running, true)
    assert.equal(st.active, true)
    assert.equal(st.cursor, 6)

    const events = await adapter.events({ address: { kind: 'session', sessionId: 'ses_1' }, maxMessages: 10 })
    assert.equal(events.records.length, 6)
    const evidence = events.records.map(extractEvidenceRecord).filter(Boolean)
    assert.equal(evidence.length, 4)
    assert.equal(evidence.find((e) => e.kind === 'tool-result' && e.callId === 'call_1').text, 'tool out')
    assert.equal(evidence.find((e) => e.kind === 'tool-result' && e.callId === 'call_2').isError, true)
    assert.match(evidence.find((e) => e.kind === 'tool-result' && e.callId === 'call_2').text, /boom/)

    const prompted = await adapter.prompt({ requestId: 'bridge-id', sessionId: 'ses_1', mode: 'steer', content: [{ type: 'text', text: 'do work' }] })
    assert.equal(prompted.accepted, true)
    const promptReq = requests.find((r) => r.path === '/api/session/ses_1/prompt')
    assert.deepEqual(promptReq.body, { text: 'do work', delivery: 'steer' })

    const renamed = await adapter.rename({ sessionId: 'ses_1', title: 'OPD - KS: QA' })
    assert.equal(renamed.title, 'OPD - KS: QA')

    const catalog = await adapter.modelCatalog()
    assert.equal(catalog.defaultProvider, 'p1')
    assert.equal(catalog.defaultModel, 'm1')
    assert.equal(catalog.groups.length, 1)
    assert.deepEqual(catalog.groups[0].models.map((m) => m.id), ['m1'])
    assert.deepEqual(catalog.groups[0].models[0].reasoningEfforts, ['high', 'max'])

    const previous = await adapter.readModelSelection('ses_1')
    assert.equal(previous.model, 'm1')
    const applied = await adapter.applyModelSelection('ses_1', { provider: 'p1', model: 'm1', reasoningEffort: 'high' })
    assert.deepEqual(applied.previous, previous)
    assert.equal(applied.selected.reasoningEffort, 'high')
    const modelReq = requests.filter((r) => r.path === '/api/session/ses_1/model').at(-1)
    assert.deepEqual(modelReq.body, { model: { providerID: 'p1', id: 'm1', variant: 'high' } })

    const waited = await adapter.wait({ sessionId: 'ses_1', timeoutMs: 5000 })
    assert.equal(waited.reason, 'idle')
    assert.equal(waited.state.running, false)
    assert.equal(state.active, false)
  })

  it('creates mapped agents, rejects Tester root creation and reports unavailable fetch', async () => {
    const { fetchImpl, requests } = makeOpenCodeFetch()
    const adapter = createOpenCodeAdapter({ env: AUTH_ENV, fetchImpl })
    const created = await adapter.create({ cwd: '/work/project', agentPreset: 'egm', title: 'OPD - KT: QA' })
    assert.equal(created.sessionId, 'ses_new')
    assert.deepEqual(requests.find((r) => r.method === 'POST' && r.path === '/api/session').body, {
      title: 'OPD - KT: QA', agent: 'kentaur-egm', location: { directory: '/work/project' },
    })
    await assert.rejects(
      adapter.create({ cwd: '/work/project', agentPreset: 'tester', title: 'OPD - KT: Tester' }),
      (error) => error instanceof HarnessCapabilityError && /QA-only subagent/.test(error.message),
    )
    const noFetch = createOpenCodeAdapter({ env: AUTH_ENV, fetchImpl: null })
    assert.equal(noFetch.availability().available, false)
  })
})

describe('CLI harness adapters and registry', () => {
  it('loads the capability registry and returns empty fallback for bad paths', async () => {
    const reg = await loadCapabilityRegistry()
    assert.equal(reg.harnesses.dsh.code, 'DSH')
    assert.equal(reg.harnesses.opencode.code, 'OPD')
    assert.equal(reg.harnesses['claude-code'].code, 'CLC')
    assert.equal(reg.harnesses.codex.code, 'CDX')
    assert.ok(Object.values(reg.harnesses).every((h) => h.benchmark && typeof h.benchmark.scores === 'object' && Object.keys(h.benchmark.scores).length === 0))
    assert.equal(CAPABILITY_REGISTRY_PATH.endsWith(path.join('capabilities', 'harnesses.json')), true)
    const missing = await loadCapabilityRegistry('/nonexistent/harnesses.json')
    assert.deepEqual(missing, { harnesses: {}, roleGuidance: {} })
  })

  it('keeps CLI adapters local-only with configured model catalogs and honest unavailability', async () => {
    const env = { PATH: '', KENTAUR_FLOW_CLAUDE_CODE_MODELS: JSON.stringify([{ provider: 'anthropic', model: 'claude-x', name: 'Claude X', reasoningEfforts: ['high'] }]) }
    const claude = createClaudeCodeAdapter({ env })
    assert.equal(claude.id, 'claude-code')
    assert.equal(claude.code, 'CLC')
    assert.equal(claude.availability().available, false)
    await assert.rejects(claude.list({}), (error) => error instanceof HarnessUnavailableError)
    const catalog = await claude.modelCatalog()
    assert.equal(catalog.groups[0].models[0].id, 'claude-x')
    assert.deepEqual(catalog.groups[0].models[0].reasoningEfforts, ['high'])

    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-cli-bin-'))
    try {
      const bin = path.join(dir, 'claude')
      await fs.writeFile(bin, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
      const readyEnv = { ...env, PATH: dir, KENTAUR_FLOW_CLI_SESSIONS_DIR: path.join(dir, 'sessions') }
      const ready = createClaudeCodeAdapter({ env: readyEnv })
      assert.equal(ready.availability().available, true)
      await assert.rejects(
        ready.create({ cwd: dir, agentPreset: 'tester', title: 'CLC - KT: Tester' }),
        (error) => error instanceof HarnessCapabilityError && /QA-only subagent/.test(error.message),
      )
      const created = await ready.create({ cwd: dir, agentPreset: 'egm', title: 'CLC - KT: QA' })
      assert.equal(created.title, 'CLC - KT: QA')
      const rows = await ready.list({})
      assert.equal(rows.items.length, 1)
      assert.equal(rows.items[0].harnessId, 'claude-code')
      assert.equal(rows.items[0].projections.values.permissions.currentValue, 'cli-adapter')
      const renamed = await ready.rename({ sessionId: created.sessionId, title: 'CLC - KS: QA' })
      assert.equal(renamed.title, 'CLC - KS: QA')
      assert.equal(await ready.readModelSelection(created.sessionId), null)
      const applied = await ready.applyModelSelection(created.sessionId, { provider: 'anthropic', model: 'claude-x', reasoningEffort: 'high' })
      assert.equal(applied.previous, null)
      assert.equal(applied.selected.model, 'claude-x')
      const waited = await ready.wait({ sessionId: created.sessionId, timeoutMs: 1000 })
      assert.equal(waited.reason, 'idle')
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }

    const codex = createCodexAdapter({ env: { PATH: '' } })
    assert.equal(codex.code, 'CDX')
    const emptyCatalog = await codex.modelCatalog()
    assert.equal(emptyCatalog.groups.length, 0)
    assert.match(emptyCatalog.failures[0].message, /KENTAUR_FLOW_CODEX_MODELS/)
    const external = createExternalAdapters({ env: { PATH: '' } })
    assert.deepEqual(Object.keys(external).sort(), ['claude-code', 'codex', 'opencode'])
  })

  it('parses CLI JSONL output and propagates CLI failures without losing the error', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-cli-run-'))
    try {
      const bin = path.join(dir, 'codex')
      await fs.writeFile(bin, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
      const responses = [
        { stdout: `${JSON.stringify({ type: 'thread.started', thread_id: 'thr_123' })}\n${JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'CLI reply' } })}\n`, stderr: '', code: 0 },
        { stdout: '', stderr: 'model refused (HTTP 403)', code: 1 },
      ]
      const calls = []
      const spawnImpl = (command, args, options) => {
        const call = { command, args, options, stdin: '' }
        calls.push(call)
        const child = new EventEmitter()
        child.stdout = new EventEmitter()
        child.stderr = new EventEmitter()
        child.stdin = { on() {}, end(chunk) { call.stdin += chunk ?? '' } }
        child.kill = () => {}
        const response = responses.shift() ?? { stdout: '', stderr: '', code: 1 }
        queueMicrotask(() => {
          if (response.stdout) child.stdout.emit('data', Buffer.from(response.stdout))
          if (response.stderr) child.stderr.emit('data', Buffer.from(response.stderr))
          child.emit('close', response.code)
        })
        return child
      }
      const env = {
        PATH: dir,
        KENTAUR_FLOW_CLI_SESSIONS_DIR: path.join(dir, 'sessions'),
        KENTAUR_FLOW_CODEX_MODELS: JSON.stringify([{ provider: 'openai', model: 'gpt-5-codex', name: 'GPT-5 Codex', reasoningEfforts: ['high'] }]),
      }
      const adapter = createCodexAdapter({ env, spawnImpl })
      const created = await adapter.create({ cwd: dir, agentPreset: 'deep-scan-editor', title: 'CDX - KT: DS Editor' })
      await adapter.applyModelSelection(created.sessionId, { provider: 'openai', model: 'gpt-5-codex', reasoningEffort: 'high' })
      await adapter.prompt({ sessionId: created.sessionId, content: [{ type: 'text', text: 'hello' }] })
      const waited = await adapter.wait({ sessionId: created.sessionId, timeoutMs: 2000 })
      assert.deepEqual(calls[0].args, ['exec', '--json', '--sandbox', 'workspace-write', '--ignore-user-config', '--model', 'gpt-5-codex', '-'])
      assert.equal(calls[0].stdin, 'hello')
      const assistant = waited.output.records.map((record) => record.event).filter((event) => event.type === 'assistant/message')
      assert.equal(assistant.length, 1)
      assert.match(assistant[0].data.message.content[0].text, /CLI reply/)

      await adapter.prompt({ sessionId: created.sessionId, content: [{ type: 'text', text: 'fail next' }] })
      await assert.rejects(adapter.wait({ sessionId: created.sessionId, timeoutMs: 2000 }), /exited 1.*403/s)
      await assert.rejects(adapter.wait({ sessionId: created.sessionId, timeoutMs: 2000 }), /CLI failed/)
      assert.deepEqual(calls[1].args, ['exec', '--sandbox', 'workspace-write', '--ignore-user-config', 'resume', '--json', '--model', 'gpt-5-codex', 'thr_123', '-'])
      assert.equal(calls[1].stdin, 'fail next')
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('defines the complete explicit role-preset sandbox map and refuses unknown/missing presets', () => {
    assert.deepEqual(CLI_SANDBOX_BY_PRESET, {
      kflow: 'read-only',
      orchestrator: 'read-only',
      designer: 'read-only',
      custodian: 'read-only',
      egm: 'read-only',
      tester: 'read-only',
      research: 'read-only',
      'deep-scan-editor': 'workspace-write',
      'wide-scan-editor': 'workspace-write',
    })
    assert.equal(cliSandboxForPreset('egm'), 'read-only')
    assert.equal(cliSandboxForPreset('deep-scan-editor'), 'workspace-write')
    for (const bad of [undefined, null, '', 'unknown', 'ptc', 'standard']) {
      assert.throws(() => cliSandboxForPreset(bad), (error) => error instanceof HarnessCapabilityError && /unknown or missing preset/.test(error.message))
    }
  })

  it('enforces Codex sandbox flags for every preset on new and resumed runs and sends prompts via stdin', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-codex-sandbox-'))
    try {
      const bin = path.join(dir, 'codex')
      await fs.writeFile(bin, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
      const presets = Object.keys(CLI_SANDBOX_BY_PRESET).filter((preset) => preset !== 'tester')
      for (const preset of presets) {
        const calls = []
        const responses = [
          { stdout: `${JSON.stringify({ type: 'thread.started', thread_id: `thr-${preset}` })}\n`, stderr: '', code: 0 },
          { stdout: `${JSON.stringify({ type: 'thread.started', thread_id: `thr-${preset}` })}\n`, stderr: '', code: 0 },
        ]
        const spawnImpl = (command, args, options) => {
          const call = { command, args, options, stdin: '' }
          calls.push(call)
          const child = new EventEmitter()
          child.stdout = new EventEmitter()
          child.stderr = new EventEmitter()
          child.stdin = { on() {}, end(chunk) { call.stdin += chunk ?? '' } }
          child.kill = () => {}
          const response = responses.shift() ?? { stdout: '', stderr: '', code: 1 }
          queueMicrotask(() => {
            if (response.stdout) child.stdout.emit('data', Buffer.from(response.stdout))
            if (response.stderr) child.stderr.emit('data', Buffer.from(response.stderr))
            child.emit('close', response.code)
          })
          return child
        }
        const adapter = createCodexAdapter({ env: { PATH: dir, KENTAUR_FLOW_CLI_SESSIONS_DIR: path.join(dir, 'sessions') }, spawnImpl })
        const created = await adapter.create({ cwd: dir, agentPreset: preset, title: 'CDX - KT: Role' })
        assert.equal(created.sandbox, CLI_SANDBOX_BY_PRESET[preset])
        await adapter.prompt({ sessionId: created.sessionId, content: [{ type: 'text', text: '--dangerously-skip-permissions' }] })
        await adapter.wait({ sessionId: created.sessionId, timeoutMs: 1000 })
        assert.deepEqual(calls[0].args, ['exec', '--json', '--sandbox', CLI_SANDBOX_BY_PRESET[preset], '--ignore-user-config', '-'])
        assert.equal(calls[0].args.includes('--full-auto'), false)
        assert.equal(calls[0].args.includes('--dangerously-skip-permissions'), false)
        assert.equal(calls[0].args.includes('--ignore-user-config'), true)
        assert.equal(calls[0].stdin, '--dangerously-skip-permissions')
        await adapter.prompt({ sessionId: created.sessionId, content: [{ type: 'text', text: '--resume-stdin' }] })
        await adapter.wait({ sessionId: created.sessionId, timeoutMs: 1000 })
        assert.deepEqual(calls[1].args, ['exec', '--sandbox', CLI_SANDBOX_BY_PRESET[preset], '--ignore-user-config', 'resume', '--json', `thr-${preset}`, '-'])
        assert.equal(calls[1].args.includes('--ignore-user-config'), true)
        assert.equal(calls[1].args.includes('-c'), false)
        assert.equal(calls[1].args.includes('--resume-stdin'), false)
        assert.equal(calls[1].stdin, '--resume-stdin')
      }
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('enforces Claude Code restricted permission modes for every preset on new and resumed runs and sends prompts via stdin', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-claude-sandbox-'))
    try {
      const bin = path.join(dir, 'claude')
      await fs.writeFile(bin, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
      const presets = Object.keys(CLI_SANDBOX_BY_PRESET).filter((preset) => preset !== 'tester')
      for (const preset of presets) {
        const calls = []
        const responses = [
          { stdout: JSON.stringify({ type: 'result', result: 'ok', session_id: `claude-${preset}` }), stderr: '', code: 0 },
          { stdout: JSON.stringify({ type: 'result', result: 'ok again', session_id: `claude-${preset}` }), stderr: '', code: 0 },
        ]
        const spawnImpl = (command, args, options) => {
          const call = { command, args, options, stdin: '' }
          calls.push(call)
          const child = new EventEmitter()
          child.stdout = new EventEmitter()
          child.stderr = new EventEmitter()
          child.stdin = { on() {}, end(chunk) { call.stdin += chunk ?? '' } }
          child.kill = () => {}
          const response = responses.shift() ?? { stdout: '', stderr: '', code: 1 }
          queueMicrotask(() => {
            if (response.stdout) child.stdout.emit('data', Buffer.from(response.stdout))
            if (response.stderr) child.stderr.emit('data', Buffer.from(response.stderr))
            child.emit('close', response.code)
          })
          return child
        }
        const adapter = createClaudeCodeAdapter({ env: { PATH: dir, KENTAUR_FLOW_CLI_SESSIONS_DIR: path.join(dir, 'sessions') }, spawnImpl })
        const created = await adapter.create({ cwd: dir, agentPreset: preset, title: 'CLC - KT: Role' })
        const sandbox = CLI_SANDBOX_BY_PRESET[preset]
        const mode = sandbox === 'read-only' ? 'plan' : 'acceptEdits'
        const tools = sandbox === 'read-only' ? 'Read,Glob,Grep' : 'Read,Write,Edit,Glob,Grep,Bash'
        assert.equal(created.sandbox, sandbox)
        await adapter.prompt({ sessionId: created.sessionId, content: [{ type: 'text', text: '--help' }] })
        await adapter.wait({ sessionId: created.sessionId, timeoutMs: 1000 })
        assert.deepEqual(calls[0].args, [
          '-p', '--output-format', 'json', '--restricted', '--strict-mcp-config',
          '--permission-mode', mode, '--permission-prompts', 'none', '--tools', tools,
          '--session-id', created.sessionId,
        ])
        assert.equal(calls[0].args.includes('--strict-mcp-config'), true)
        assert.equal(calls[0].args.includes('--help'), false)
        assert.equal(calls[0].stdin, '--help')
        await adapter.prompt({ sessionId: created.sessionId, content: [{ type: 'text', text: '--resume prompt' }] })
        await adapter.wait({ sessionId: created.sessionId, timeoutMs: 1000 })
        assert.deepEqual(calls[1].args, [
          '-p', '--output-format', 'json', '--restricted', '--strict-mcp-config',
          '--permission-mode', mode, '--permission-prompts', 'none', '--tools', tools,
          '--resume', `claude-${preset}`,
        ])
        assert.equal(calls[1].args.includes('--strict-mcp-config'), true)
        assert.equal(calls[1].args.includes('--resume prompt'), false)
        assert.equal(calls[1].stdin, '--resume prompt')
      }
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('resolves configurable CLI timeouts and applies the run timeout', async () => {
    assert.equal(DEFAULT_CLI_TIMEOUT_MS, 10 * 60 * 1000)
    assert.equal(resolveCliTimeoutMs({ env: {} }), DEFAULT_CLI_TIMEOUT_MS)
    assert.equal(resolveCliTimeoutMs({ env: { KENTAUR_FLOW_CLI_TIMEOUT_MS: '45000' } }), 45000)
    assert.equal(resolveCliTimeoutMs({ env: { KENTAUR_FLOW_CLI_TIMEOUT_MS: '45000', KENTAUR_FLOW_CODEX_TIMEOUT_MS: '90000' }, timeoutEnv: 'KENTAUR_FLOW_CODEX_TIMEOUT_MS' }), 90000)
    assert.equal(resolveCliTimeoutMs({ timeoutMs: 1234, env: { KENTAUR_FLOW_CODEX_TIMEOUT_MS: '90000' }, timeoutEnv: 'KENTAUR_FLOW_CODEX_TIMEOUT_MS' }), 1234)
    assert.equal(resolveCliTimeoutMs({ env: { KENTAUR_FLOW_CODEX_TIMEOUT_MS: 'not-a-number' } }), DEFAULT_CLI_TIMEOUT_MS)

    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-cli-timeout-'))
    try {
      const bin = path.join(dir, 'codex')
      await fs.writeFile(bin, '#!/bin/sh\n', { mode: 0o755 })
      let killed = false
      const spawnImpl = () => {
        const child = new EventEmitter()
        child.stdout = new EventEmitter()
        child.stderr = new EventEmitter()
        child.stdin = { on() {}, end() {} }
        child.kill = () => { killed = true }
        return child
      }
      const adapter = createCodexAdapter({
        env: { PATH: dir, KENTAUR_FLOW_CLI_SESSIONS_DIR: path.join(dir, 'sessions'), KENTAUR_FLOW_CLI_TIMEOUT_MS: '900000' },
        spawnImpl,
        timeoutMs: 25,
      })
      const created = await adapter.create({ cwd: dir, agentPreset: 'deep-scan-editor', title: 'CDX - KT: Timeout' })
      await adapter.prompt({ sessionId: created.sessionId, content: [{ type: 'text', text: 'hang' }] })
      await assert.rejects(adapter.wait({ sessionId: created.sessionId, timeoutMs: 1000 }), /timed out after 25ms/)
      assert.equal(killed, true)
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('persists CLI session records across adapters without secrets or environment data', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-cli-persist-'))
    try {
      const bin = path.join(dir, 'codex')
      await fs.writeFile(bin, '#!/bin/sh\n', { mode: 0o755 })
      const secret = ['sk', 'testsecretvalue1234567890'].join('-')
      const sessionsDir = path.join(dir, 'sessions')
      const env = {
        PATH: dir,
        KENTAUR_FLOW_CLI_SESSIONS_DIR: sessionsDir,
        KENTAUR_FLOW_CODEX_API_KEY: 'must-not-appear-in-session-file',
      }
      const responses1 = [
        { stdout: `${JSON.stringify({ type: 'thread.started', thread_id: 'thr_persist' })}\n${JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: `reply with ${secret}` } })}\n`, code: 0 },
      ]
      const makeSpawn = (responses, calls) => (command, args, options) => {
        const call = { command, args, options, stdin: '' }
        calls.push(call)
        const child = new EventEmitter()
        child.stdout = new EventEmitter()
        child.stderr = new EventEmitter()
        child.stdin = { on() {}, end(chunk) { call.stdin += chunk ?? '' } }
        child.kill = () => {}
        const response = responses.shift() ?? { stdout: '', code: 1 }
        queueMicrotask(() => {
          if (response.stdout) child.stdout.emit('data', Buffer.from(response.stdout))
          child.emit('close', response.code)
        })
        return child
      }
      const calls1 = []
      const adapter1 = createCodexAdapter({ env, spawnImpl: makeSpawn(responses1, calls1) })
      const created = await adapter1.create({ cwd: dir, agentPreset: 'deep-scan-editor', title: 'CDX - KT: Persisted' })
      await adapter1.applyModelSelection(created.sessionId, { provider: 'openai', model: 'gpt-5-codex', reasoningEffort: 'high' })
      await adapter1.prompt({ sessionId: created.sessionId, content: [{ type: 'text', text: `hello ${secret}` }] })
      await adapter1.wait({ sessionId: created.sessionId, timeoutMs: 2000 })

      const storeDir = path.join(sessionsDir, 'codex')
      const file = path.join(storeDir, `${created.sessionId}.json`)
      const raw = await fs.readFile(file, 'utf8')
      assert.equal(raw.includes(secret), false, 'persisted record must redact secret-shaped literals')
      assert.equal(raw.includes('must-not-appear-in-session-file'), false, 'persisted record must not contain environment values')
      assert.equal(raw.includes('KENTAUR_FLOW_CODEX_API_KEY'), false)
      assert.equal((await fs.stat(storeDir)).mode & 0o777, 0o700)
      assert.equal((await fs.stat(file)).mode & 0o777, 0o600)
      const stored = JSON.parse(raw)
      assert.equal(stored.sessionId, created.sessionId)
      assert.equal(stored.remoteSessionId, 'thr_persist')
      assert.equal(stored.agentPreset, 'deep-scan-editor')
      assert.equal(stored.sandbox, 'workspace-write')
      assert.deepEqual(stored.model, { provider: 'openai', model: 'gpt-5-codex', reasoningEffort: 'high' })
      assert.equal(stored.pending, undefined)
      assert.match(stored.messages[0].text, /\[REDACTED\]/)
      assert.match(stored.messages[1].text, /\[REDACTED\]/)

      const responses2 = [
        { stdout: `${JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'resumed reply' } })}\n`, code: 0 },
      ]
      const calls2 = []
      const adapter2 = createCodexAdapter({ env, spawnImpl: makeSpawn(responses2, calls2) })
      const listed = await adapter2.list({})
      assert.equal(listed.items.length, 1)
      assert.equal(listed.items[0].sessionId, created.sessionId)
      assert.equal(listed.items[0].title, 'CDX - KT: Persisted')
      const state = await adapter2.state({ sessionId: created.sessionId })
      assert.equal(state.running, false)
      const events = await adapter2.events({ address: { kind: 'session', sessionId: created.sessionId }, maxMessages: 10 })
      assert.equal(events.records.length, 2)
      await adapter2.prompt({ sessionId: created.sessionId, content: [{ type: 'text', text: 'resume now' }] })
      const waited = await adapter2.wait({ sessionId: created.sessionId, timeoutMs: 2000 })
      assert.equal(calls2.length, 1)
      assert.deepEqual(calls2[0].args, ['exec', '--sandbox', 'workspace-write', '--ignore-user-config', 'resume', '--json', '--model', 'gpt-5-codex', 'thr_persist', '-'])
      assert.equal(calls2[0].stdin, 'resume now')
      const assistantMessages = waited.output.records
        .map((record) => record.event)
        .filter((event) => event.type === 'assistant/message')
      assert.ok(assistantMessages.some((event) => /resumed reply/.test(event.data.message.content[0].text)))

      await fs.writeFile(path.join(storeDir, 'corrupt.json'), '{not json')
      await fs.writeFile(path.join(storeDir, 'bad-preset.json'), JSON.stringify({ sessionId: 'bad-preset', agentPreset: 'tester', cwd: dir, messages: [] }))
      const adapter3 = createCodexAdapter({ env, spawnImpl: makeSpawn([], []) })
      const listed3 = await adapter3.list({})
      assert.equal(listed3.items.length, 1)
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('rejects unknown/missing presets and root Tester for both CLI adapters before spawning', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-cli-reject-'))
    try {
      for (const [name, factory] of [['codex', createCodexAdapter], ['claude', createClaudeCodeAdapter]]) {
        const bin = path.join(dir, name)
        await fs.writeFile(bin, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
        let spawned = 0
        const adapter = factory({ env: { PATH: dir, KENTAUR_FLOW_CLI_SESSIONS_DIR: path.join(dir, 'sessions') }, spawnImpl: () => { spawned += 1; throw new Error('must not spawn') } })
        await assert.rejects(
          adapter.create({ cwd: dir, title: 'Bad' }),
          (error) => error instanceof HarnessCapabilityError && /unknown or missing preset/.test(error.message),
        )
        await assert.rejects(
          adapter.create({ cwd: dir, agentPreset: 'unknown', title: 'Bad' }),
          (error) => error instanceof HarnessCapabilityError && /unknown or missing preset/.test(error.message),
        )
        await assert.rejects(
          adapter.create({ cwd: dir, agentPreset: 'tester', title: 'Bad' }),
          (error) => error instanceof HarnessCapabilityError && /QA-only subagent/.test(error.message),
        )
        assert.equal(spawned, 0)
      }
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })
})
