import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'

import {
  PLUGIN_ID,
  PLUGIN_VERSION,
  ROLE_AGENT_IDS,
  createKentaurFlowPlugin,
  internetActionRefusal,
  isInternetOnlyAction,
} from '../src/index.js'
import { setDataRoot } from '../src/engine.js'

const ENV_KEYS = [
  'KENTAUR_FLOW_DATA_DIR',
  'KENTAUR_FLOW_GRAPH_DIR',
  'KENTAUR_FLOW_KEEPER_DIR',
  'KENTAUR_FLOW_RECORDS_DIR',
  'KENTAUR_FLOW_RULEBOOK_DIR',
  'KENTAUR_FLOW_QA_EVIDENCE_DIR',
  'KENTAUR_FLOW_LOG_FILE',
  'XDG_DATA_HOME',
]

let root
let ws
let envBackup

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'opencode-kentaur-flow-plugin-test-'))
  ws = path.join(root, 'project')
  await fs.mkdir(path.join(ws, 'src'), { recursive: true })
  await fs.writeFile(path.join(ws, 'src', 'app.js'), [
    'export function helper(value) {',
    '  return value + 1',
    '}',
    '',
    'export function main() {',
    '  return helper(2)',
    '}',
    '',
  ].join('\n'))
  await fs.writeFile(path.join(ws, 'README.md'), '# Fixture\n\n## Usage\n\nCall main.\n')
  envBackup = {}
  for (const key of ENV_KEYS) {
    envBackup[key] = process.env[key]
    delete process.env[key]
  }
  setDataRoot(null)
})

afterEach(async () => {
  setDataRoot(null)
  for (const key of ENV_KEYS) {
    if (envBackup[key] === undefined) delete process.env[key]
    else process.env[key] = envBackup[key]
  }
  await fs.rm(root, { recursive: true, force: true })
})

function makeSession(id, overrides = {}) {
  return {
    id,
    title: `Session ${id}`,
    agent: 'kentaur-deep-scan-editor',
    model: { providerID: 'opencode', id: 'mimo-v2.6-flash-free' },
    parentID: undefined,
    projectID: 'project-1',
    location: { directory: ws },
    time: { created: 1, updated: 2 },
    permissions: [],
    ...overrides,
  }
}

function makeMockContext({ options = {}, assertImpl } = {}) {
  const tools = new Map()
  const skills = new Map()
  const agents = new Map()
  const commands = new Map()
  const disposals = []
  const prompts = []
  const permissions = []
  const mcpConfigs = new Map()
  const permissionHooks = []
  const sessions = new Map([
    ['root-1', makeSession('root-1', { title: 'Leader', agent: 'kentaur-leader' })],
    ['root-2', makeSession('root-2', { title: 'Coordinator', agent: 'kentaur-coordinator' })],
    ['child-1', makeSession('child-1', { title: 'Child', parentID: 'root-2', agent: 'kentaur-egm' })],
  ])

  const ctx = {
    app: { name: 'cli', version: '2.3.2' },
    location: { directory: ws, project: { id: 'project-1', directory: ws, canonical: ws } },
    options,
    tool: {
      async transform(callback) {
        const editor = {
          namespace(namespace) {
            ctx.toolNamespace = namespace
          },
          add(definition) {
            tools.set(definition.name, definition)
          },
        }
        callback(editor)
        return { dispose: async () => disposals.push('tools') }
      },
    },
    skill: {
      async transform(callback) {
        const editor = {
          add(skill) {
            skills.set(skill.id, skill)
          },
        }
        callback(editor)
        return { dispose: async () => disposals.push('skills') }
      },
    },
    agent: {
      async transform(callback) {
        const editor = {
          update(id, update) {
            const current = agents.get(id) ?? {
              id,
              name: id,
              request: { settings: {}, headers: {}, body: {} },
              mode: 'primary',
              hidden: false,
              permissions: [{ action: '*', resource: '*', effect: 'allow' }],
            }
            update(current)
            agents.set(id, current)
          },
        }
        callback(editor)
        return { dispose: async () => disposals.push('agents') }
      },
    },
    command: {
      async transform(callback) {
        const editor = {
          add(command) {
            commands.set(command.name, command)
          },
        }
        callback(editor)
        return { dispose: async () => disposals.push('commands') }
      },
    },
    mcp: {
      async transform(callback) {
        const editor = { set(name, config) { mcpConfigs.set(name, config) } }
        callback(editor)
        return { dispose: async () => disposals.push('mcp') }
      },
    },
    permission: {
      async assert(input) {
        permissions.push(input)
        if (assertImpl) return assertImpl(input)
      },
      async hook(name, callback) {
        permissionHooks.push({ name, callback })
        return { dispose: async () => disposals.push('permission-hook') }
      },
    },
    session: {
      async get({ sessionID }) {
        if (!sessions.has(sessionID)) throw new Error(`missing session ${sessionID}`)
        return sessions.get(sessionID)
      },
      async list() {
        return { data: [...sessions.values()], cursor: { previous: null, next: null } }
      },
      async prompt(input) {
        prompts.push(input)
        return { id: 'msg-1', sessionID: input.sessionID, type: 'user' }
      },
      async context({ sessionID }) {
        if (sessionID !== 'root-2') return []
        return [
          { role: 'user', content: [{ type: 'text', text: `Please review with key ${['sk', 'testsecretvalue1234567890'].join('-')}` }] },
          { role: 'assistant', content: [{ type: 'text', text: 'Coordinator reply is ready.' }] },
        ]
      },
    },
  }
  return { ctx, tools, skills, agents, commands, disposals, prompts, permissions, sessions, mcpConfigs, permissionHooks }
}

async function setupPlugin(opts = {}) {
  const mock = makeMockContext(opts)
  const plugin = createKentaurFlowPlugin()
  assert.equal(plugin.id, PLUGIN_ID)
  const cleanup = await plugin.setup(mock.ctx)
  const callTool = async (name, input, contextOverrides = {}) => {
    const definition = mock.tools.get(name)
    assert.ok(definition, `missing tool ${name}`)
    const context = {
      sessionID: 'root-1',
      agent: 'kentaur-deep-scan-editor',
      messageID: 'message-1',
      id: 'call-1',
      signal: new AbortController().signal,
      progress: async () => {},
      ...contextOverrides,
    }
    return definition.execute(input ?? {}, context)
  }
  return { ...mock, plugin, cleanup, callTool }
}

describe('opencode-kentaur-flow server plugin', () => {
  it('registers namespaced tools, skills, role agents and commands', async () => {
    const dataDir = path.join(root, 'plugin-data')
    const { ctx, tools, skills, agents, commands, callTool, cleanup, disposals } = await setupPlugin({ options: { dataDir } })
    assert.equal(ctx.toolNamespace.name, 'kentaur_flow')
    assert.equal(tools.size, 25)
    assert.deepEqual([...tools.keys()].sort(), [
      'graph_index', 'graph_neighbors', 'graph_node', 'graph_path', 'graph_query',
      'graph_status', 'graph_summary', 'keeper_add', 'keeper_get', 'keeper_search',
      'memory_brief', 'preflight', 'qa_evidence_write', 'rulebook_add', 'rulebook_read',
      'rulebook_search', 'rulebook_update', 'session_context', 'session_inspect',
      'session_list', 'session_send', 'trainer_lesson_add', 'trainer_lesson_search',
      'trainer_proposal_approve', 'trainer_proposal_create',
    ])
    for (const tool of tools.values()) assert.equal(tool.options.namespace, 'kentaur_flow')
    assert.equal(skills.size, 15)
    for (const id of ['dsh-delivery-contract', 'dsh-keeper', 'dsh-qa-egm', 'dsh-taste', 'dsh-researcher', 'dsh-deep-scan-editor', 'dsh-wide-scan-editor', 'dsh-leader', 'dsh-tester', 'dsh-pentester', 'dsh-trainer']) {
      assert.ok(skills.has(id), `missing skill ${id}`)
      assert.match(skills.get(id).content, /OpenCode adapter:/)
      assert.equal(skills.get(id).autoinvoke, false)
    }
    assert.deepEqual([...agents.keys()].sort(), [...ROLE_AGENT_IDS].sort())
    assert.equal(agents.has(['kentaur', 'egm', 'reviewer'].join('-')), false)
    assert.equal(agents.has(['kentaur', 'reviewer'].join('-')), false)
    assert.equal(agents.has(['kentaur', 'custodian'].join('-')), false)
    assert.equal(agents.has(['kentaur', 'editor'].join('-')), false)
    assert.equal(skills.has(['dsh', 'editor', 'implementer'].join('-')), false)
    assert.ok(agents.get('kentaur-leader').permissions.some((r) => r.action === 'edit' && r.effect === 'deny'))
    for (const id of ['kentaur-deep-scan-editor', 'kentaur-wide-scan-editor']) {
      const editor = agents.get(id)
      assert.ok(editor.permissions.some((r) => r.action === 'edit' && r.effect === 'allow'))
      assert.ok(editor.permissions.some((r) => r.action === 'kentaur_flow_graph_index' && r.effect === 'allow'))
      assert.ok(editor.permissions.some((r) => r.action === 'kentaur_flow_keeper_add' && r.effect === 'allow'))
      assert.ok(editor.permissions.some((r) => r.action === 'subagent' && r.resource === id && r.effect === 'allow'))
      assert.ok(editor.permissions.some((r) => r.action === 'subagent' && r.resource === '*' && r.effect === 'deny'))
      assert.ok(editor.permissions.some((r) => r.action === 'webfetch' && r.effect === 'deny'))
      assert.match(editor.system, /Standard Mode|PTC Mode/)
    }
    assert.match(agents.get('kentaur-deep-scan-editor').system, /Standard Mode/)
    assert.match(agents.get('kentaur-wide-scan-editor').system, /PTC Mode/)
    assert.ok(agents.get('kentaur-keeper').permissions.some((r) => r.action === 'kentaur_flow_rulebook_write' && r.effect === 'ask'))
    const testerAgent = agents.get('kentaur-tester')
    assert.equal(testerAgent.mode, 'subagent')
    assert.ok(testerAgent.permissions.some((r) => r.action === 'mcp__playwright__*' && r.effect === 'allow'))
    assert.ok(testerAgent.permissions.some((r) => r.action === 'kentaur_flow_qa_evidence_write' && r.effect === 'allow'))
    for (const denied of ['read', 'glob', 'grep', 'list', 'shell', 'question', 'ask_user_question', 'kentaur_flow_graph_status', 'kentaur_flow_memory_brief', 'kentaur_flow_keeper_search', 'kentaur_flow_rulebook_read', 'kentaur_flow_session_send']) {
      assert.ok(testerAgent.permissions.some((r) => r.action === denied && r.effect === 'deny'), `Tester must deny ${denied}`)
    }
    for (const id of ROLE_AGENT_IDS.filter((agentId) => agentId !== 'kentaur-leader')) {
      const role = agents.get(id)
      for (const action of ['question', 'ask_user_question']) {
        assert.ok(role.permissions.some((r) => r.action === action && r.effect === 'deny'), `${id} must deny ${action}`)
        assert.match(role.system, /Only Leader \(kentaur-leader\) may ask the human/)
      }
      if (id === 'kentaur-coordinator') assert.match(role.system, /you \(Orchestrator\) and Leader may apply allowlisted tiered root-session changes/)
      else assert.match(role.system, /Never change session models or ask for model choices/)
    }
    assert.equal(agents.get('kentaur-leader').permissions.some((r) => r.action === 'question' && r.effect === 'deny'), false)
    assert.match(agents.get('kentaur-leader').system, /Only you may call question\/ask_user_question or display any human question\/approval card/)
    assert.match(agents.get('kentaur-leader').system, /owner-approved eastern\/open-weight allowlisted task-fit models/)
    assert.match(agents.get('kentaur-leader').system, /opencode-zen-free/)
    assert.match(agents.get('kentaur-leader').system, /triple UI approval with taskTier hard \+ taskId/)
    assert.match(agents.get('kentaur-coordinator').system, /Tiered default-deny allowlist/)
    assert.match(agents.get('kentaur-coordinator').system, /Coordinator cannot request\/approve exceptions/)
    assert.match(agents.get('kentaur-keeper').system, /cannot route rulebook approval cards to the Leader session/)
    assert.match(agents.get('kentaur-trainer').system, /cannot route approval cards to the Leader session/)
    assert.match(agents.get('kentaur-egm').system, /Playwright target authorization is Leader-only direct approval/)
    assert.ok(agents.get('kentaur-egm').permissions.some((r) => r.action === 'subagent' && r.resource === 'kentaur-tester' && r.effect === 'allow'))
    assert.match(agents.get('kentaur-egm').description, /Elephant/)
    assert.match(agents.get('kentaur-egm').system, /Elephant/)
    assert.match(agents.get('kentaur-keeper').description, /Custodian Mode/)
    assert.match(agents.get('kentaur-egm').system, /Tester \(Goldfish\)/)
    const internet = agents.get('kentaur-researcher')
    assert.equal(internet.mode, 'all')
    assert.equal(internet.hidden, false)
    assert.ok(internet.permissions.some((r) => r.action === 'webfetch' && r.effect === 'allow'))
    assert.ok(internet.permissions.some((r) => r.action === 'websearch' && r.effect === 'allow'))
    assert.ok(internet.permissions.some((r) => r.action === 'browser' && r.effect === 'allow'))
    assert.ok(internet.permissions.some((r) => r.action === 'mcp__playwright__*' && r.effect === 'deny'))
    assert.ok(internet.permissions.some((r) => r.action === 'subagent' && r.resource === 'kentaur-researcher' && r.effect === 'allow'))
    assert.ok(agents.get('kentaur-egm').permissions.some((r) => r.action === 'mcp__playwright__*' && r.effect === 'allow'))
    assert.ok(agents.get('kentaur-leader').permissions.some((r) => r.action === 'webfetch' && r.effect === 'allow'))
    assert.ok(agents.get('kentaur-leader').permissions.some((r) => r.action === 'websearch' && r.effect === 'allow'))
    assert.ok(agents.has('kentaur-pentester'))
    assert.ok(agents.has('kentaur-trainer'))
    assert.ok(agents.get('kentaur-pentester').permissions.some((r) => r.action === 'edit' && r.effect === 'deny'))
    assert.ok(agents.get('kentaur-pentester').permissions.some((r) => r.action === 'subagent' && r.resource === 'kentaur-pentester' && r.effect === 'allow'))
    assert.ok(agents.get('kentaur-trainer').permissions.some((r) => r.action === 'kentaur_flow_trainer_lesson_add' && r.effect === 'allow'))
    assert.ok(agents.get('kentaur-egm').permissions.some((r) => r.action === 'webfetch' && r.effect === 'deny'))
    assert.deepEqual([...commands.keys()].sort(), [
      'kentaur-flow-brief', 'kentaur-flow-index', 'kentaur-flow-roles', 'kentaur-flow-status',
    ])
    const preflight = await callTool('preflight', {}, { agent: 'kentaur-leader' })
    const report = JSON.parse(preflight.content)
    assert.equal(report.plugin, PLUGIN_ID)
    assert.equal(report.version, PLUGIN_VERSION)
    assert.equal(report.agent, 'kentaur-leader')
    assert.equal(report.location, ws)
    assert.equal(report.rulebook.taste.startsWith(path.join(dataDir, 'rulebook')), true)
    await cleanup()
    assert.deepEqual(disposals.sort(), ['agents', 'commands', 'permission-hook', 'skills', 'tools'])
  })

  it('indexes and queries the native Flow Graph with role and permission guards', async () => {
    const dataDir = path.join(root, 'plugin-data-graph')
    const { callTool, permissions } = await setupPlugin({ options: { dataDir } })
    const missing = await callTool('graph_status', {})
    assert.match(missing.content, /indexed=false/)
    await assert.rejects(
      callTool('graph_index', {}, { agent: 'kentaur-leader' }),
      /requires one of/,
    )
    await assert.rejects(
      callTool('graph_index', {}, { agent: 'kentaur-researcher' }),
      /requires one of/,
    )
    await assert.rejects(
      callTool('graph_index', {}, { agent: 'build' }),
      /requires one of/,
    )
    const indexed = await callTool('graph_index', {})
    assert.match(indexed.content, /indexed 2 files/)
    const indexedWide = await callTool('graph_index', {}, { agent: 'kentaur-wide-scan-editor' })
    assert.match(indexedWide.content, /indexed 2 files/)
    assert.equal(permissions.some((p) => p.action === 'kentaur_flow_graph_index' && p.resources[0] === ws), true)
    const status = await callTool('graph_status', {})
    assert.match(status.content, /indexed=true fresh=true/)
    const query = await callTool('graph_query', { query: 'main', kind: 'function' })
    assert.match(query.content, /function\] main/)
    const main = (await callTool('graph_query', { query: 'main', kind: 'function' })).content
    const mainId = main.match(/(sym:[^\s]+)/u)?.[1]
    assert.ok(mainId)
    const node = await callTool('graph_node', { id: mainId })
    assert.match(node.content, /outgoing=/)
    const neighbors = await callTool('graph_neighbors', { id: mainId })
    assert.match(neighbors.content, /matching relationships/)
    const helperId = (await callTool('graph_query', { query: 'helper', kind: 'function' })).content.match(/(sym:[^\s]+)/u)?.[1]
    const pathResult = await callTool('graph_path', { from: mainId, to: helperId })
    assert.match(pathResult.content, /calls/)
    const summary = await callTool('graph_summary', { maxChars: 600 })
    assert.match(summary.content, /FLOW GRAPH SUMMARY/)
    assert.ok(summary.content.length <= 600)
    const brief = await callTool('memory_brief', { maxChars: 1200 })
    assert.match(brief.content, /KENTAUR FLOW MEMORY BRIEF/)
    assert.equal((await callTool('keeper_search', { kind: 'graph-index' })).metadata.total, 2)
  })

  it('supports Keeper Agent writes, research records, rulebook lifecycle and QA evidence', async () => {
    const dataDir = path.join(root, 'plugin-data-memory')
    const { callTool, permissions } = await setupPlugin({ options: { dataDir } })
    await assert.rejects(
      callTool('keeper_add', { title: 'Nope', summary: 'not allowed' }, { agent: 'kentaur-leader' }),
      /requires one of/,
    )
    const added = await callTool('keeper_add', {
      kind: 'decision',
      title: 'Use native graph',
      summary: 'Query compact graph before reading whole files',
      tags: ['perf'],
    }, { agent: 'kentaur-keeper' })
    const id = added.metadata.id
    assert.match(id, /^keep-/)
    assert.equal((await callTool('keeper_search', { query: 'native graph' })).metadata.total, 1)
    assert.match((await callTool('keeper_get', { id })).content, /Use native graph/)
    const research = await callTool('keeper_add', {
      kind: 'research',
      title: 'OpenCode permission docs',
      summary: 'websearch and webfetch are restricted to Research Mode.',
      tags: ['research'],
      refs: ['https://opencode.ai/docs/permissions/'],
    }, { agent: 'kentaur-researcher' })
    assert.equal(research.metadata.kind, 'research')
    assert.equal((await callTool('keeper_search', { kind: 'research' })).metadata.total, 1)
    await assert.rejects(
      callTool('keeper_add', { title: 'Bad', summary: ['api', '_key=', 'abcdefghijklmnopqrstuvwx'].join('') }, { agent: 'kentaur-deep-scan-editor' }),
      /secret-shaped/,
    )
    const wideNote = await callTool('keeper_add', {
      kind: 'decision', title: 'Wide scan note', summary: 'Broad scan complete',
    }, { agent: 'kentaur-wide-scan-editor' })
    assert.equal(wideNote.metadata.kind, 'decision')

    const initial = await callTool('rulebook_read', { file: 'taste' })
    assert.match(initial.content, /# Taste Rules/)
    await assert.rejects(
      callTool('rulebook_add', { file: 'taste', section: 'Never Do', rule: 'No emoji' }, { agent: 'kentaur-deep-scan-editor' }),
      /requires one of/,
    )
    const rule = await callTool('rulebook_add', {
      file: 'taste', section: 'Never Do', rule: 'Never use emoji in UI.', scope: 'global', severity: 'hard', reason: 'Brand rule',
    }, { agent: 'kentaur-keeper' })
    assert.equal(rule.metadata.id, 'T-0001')
    assert.equal(permissions.some((p) => p.action === 'kentaur_flow_rulebook_write' && p.resources[0] === 'taste'), true)
    assert.match((await callTool('rulebook_search', { query: 'emoji' })).content, /T-0001/)
    const updated = await callTool('rulebook_update', {
      file: 'taste', id: 'T-0001', rule: 'Never use emoji in rendered UI.', reason: 'clarified',
    }, { agent: 'kentaur-keeper' })
    assert.match(updated.content, /Never use emoji in rendered UI/)
    const content = await fs.readFile(path.join(dataDir, 'rulebook', 'taste.md'), 'utf8')
    assert.match(content, /\[T-0001\]/)
    assert.match(content, /changed|updated \[T-0001\]/i)
    await assert.rejects(
      callTool('rulebook_add', { file: 'taste', section: 'Never Do', rule: ['api', '_key=', 'abcdefghijklmnopqrstuvwx'].join('') }, { agent: 'kentaur-keeper' }),
      /secret-shaped/,
    )

    await assert.rejects(
      callTool('qa_evidence_write', { filename: 'report.md', content: 'evidence' }, { agent: 'kentaur-leader' }),
      /requires one of/,
    )
    const evidence = await callTool('qa_evidence_write', { filename: 'run/report.md', content: '# QA evidence\n' }, { agent: 'kentaur-egm' })
    assert.match(evidence.content, /qa_evidence_write: run\/report\.md/)
    assert.equal(await fs.readFile(path.join(dataDir, 'qa-evidence', 'run', 'report.md'), 'utf8'), '# QA evidence\n')
    await assert.rejects(
      callTool('qa_evidence_write', { filename: '../escape.md', content: 'no' }, { agent: 'kentaur-egm' }),
      /relative path/,
    )
    await assert.rejects(
      callTool('qa_evidence_write', { filename: 'secret.md', content: ['api', '_key=', 'abcdefghijklmnopqrstuvwx'].join('') }, { agent: 'kentaur-egm' }),
      /secret-shaped/,
    )
  })

  it('supports guarded session list/inspect/send/context and slash commands', async () => {
    const dataDir = path.join(root, 'plugin-data-session')
    const { callTool, prompts, permissions, commands } = await setupPlugin({ options: { dataDir } })
    const list = await callTool('session_list', {}, { agent: 'kentaur-leader' })
    assert.match(list.content, /root-1/)
    assert.match(list.content, /root-2/)
    assert.equal(list.content.includes('child-1'), false)
    const listed = await callTool('session_list', { query: 'coordinator' }, { agent: 'kentaur-leader' })
    assert.match(listed.content, /root-2/)
    assert.equal(listed.content.includes('root-1'), false)
    const inspected = await callTool('session_inspect', { sessionId: 'child-1' }, { agent: 'kentaur-leader' })
    assert.equal(JSON.parse(inspected.content).parentId, 'root-2')

    await assert.rejects(
      callTool('session_send', { sessionId: 'root-2', text: 'hello' }, { agent: 'custom-agent' }),
      /requires one of/,
    )
    await assert.rejects(
      callTool('session_send', { sessionId: 'root-2', text: 'hello' }, { agent: 'kentaur-tester' }),
      /requires one of/,
    )
    await assert.rejects(
      callTool('graph_status', {}, { agent: 'kentaur-tester' }),
      /not available to the Tester/,
    )
    await assert.rejects(
      callTool('memory_brief', {}, { agent: 'kentaur-tester' }),
      /not available to the Tester/,
    )
    await assert.rejects(
      callTool('session_list', {}, { agent: 'kentaur-tester' }),
      /not available to the Tester/,
    )
    const researchRequest = await callTool('session_send', {
      sessionId: 'root-2', text: 'Please ask Researcher for current docs.', expectedAgent: 'kentaur-coordinator',
    }, { agent: 'kentaur-designer' })
    assert.match(researchRequest.content, /queued prompt/)
    await assert.rejects(
      callTool('session_send', { sessionId: 'root-1', text: 'hello' }, { agent: 'kentaur-leader' }),
      /self-loop/,
    )
    await assert.rejects(
      callTool('session_send', { sessionId: 'root-2', text: 'hello', expectedTitle: 'Wrong' }, { agent: 'kentaur-leader' }),
      /title mismatch/,
    )
    await assert.rejects(
      callTool('session_send', { sessionId: 'root-2', text: 'hello', expectedAgent: 'kentaur-wide-scan-editor' }, { agent: 'kentaur-leader' }),
      /agent mismatch/,
    )
    const sent = await callTool('session_send', {
      sessionId: 'root-2', text: 'Please verify completeness.', expectedTitle: 'Coordinator', expectedAgent: 'kentaur-coordinator', expectedDirectory: ws,
    }, { agent: 'kentaur-leader' })
    assert.match(sent.content, /queued prompt/)
    assert.equal(prompts.at(-1).sessionID, 'root-2')
    assert.equal(prompts.at(-1).delivery, 'queue')
    assert.equal(permissions.some((p) => p.action === 'kentaur_flow_session_send' && p.resources[0] === 'root-2'), true)

    const context = await callTool('session_context', { sessionId: 'root-2' }, { agent: 'kentaur-leader' })
    assert.match(context.content, /Coordinator reply is ready/)
    assert.match(context.content, /\[REDACTED\]/)
    assert.equal(context.content.includes('testsecretvalue1234567890'), false)

    const statusCommand = commands.get('kentaur-flow-status')
    await statusCommand.execute({
      sessionID: 'root-1',
      prompt: { text: 'extra context', files: [] },
      delivery: 'queue',
    })
    assert.equal(prompts.at(-1).sessionID, 'root-1')
    assert.equal(prompts.at(-1).delivery, 'queue')
    assert.match(prompts.at(-1).text, /kentaur_flow_preflight/)
    assert.match(prompts.at(-1).text, /extra context/)
    const briefCommand = commands.get('kentaur-flow-brief')
    await briefCommand.execute({ sessionID: 'root-1', prompt: {}, delivery: 'steer' })
    assert.match(prompts.at(-1).text, /kentaur_flow_memory_brief/)
    const indexCommand = commands.get('kentaur-flow-index')
    await indexCommand.execute({ sessionID: 'root-1', prompt: {}, delivery: 'steer' })
    assert.match(prompts.at(-1).text, /kentaur_flow_graph_index/)
    const rolesCommand = commands.get('kentaur-flow-roles')
    await rolesCommand.execute({ sessionID: 'root-1', prompt: {}, delivery: 'steer' })
    assert.match(prompts.at(-1).text, /research/)
    assert.match(prompts.at(-1).text, /Keeper Agent/)
    assert.match(prompts.at(-1).text, /kentaur-deep-scan-editor/)
    assert.match(prompts.at(-1).text, /kentaur-wide-scan-editor/)
    assert.match(prompts.at(-1).text, /Standard Mode/)
    assert.match(prompts.at(-1).text, /PTC Mode/)
  })

  it('registers optional Playwright MCP and enforces the Research Mode web boundary', async () => {
    const { callTool, mcpConfigs, permissionHooks, cleanup, disposals } = await setupPlugin({
      options: {
        dataDir: path.join(root, 'plugin-data-playwright'),
        playwrightMcp: { command: ['npx', '-y', '@playwright/mcp@latest'], args: ['--headless'], cwd: ws },
      },
    })
    assert.equal(mcpConfigs.has('playwright'), true)
    const config = mcpConfigs.get('playwright')
    assert.equal(config.type, 'local')
    assert.deepEqual(config.command.slice(0, 4), ['npx', '-y', '@playwright/mcp@latest', '--headless'])
    assert.equal(config.cwd, ws)
    assert.equal(config.codemode, true)
    assert.equal(permissionHooks.length, 1)
    assert.equal(permissionHooks[0].name, 'evaluate')
    const evaluate = permissionHooks[0].callback
    for (const action of ['websearch', 'webfetch', 'browser', 'browser_navigate', 'browser.snapshot']) {
      assert.equal(isInternetOnlyAction(action), true)
      const denied = { action, agent: 'kentaur-designer', effect: 'allow' }
      evaluate(denied)
      assert.equal(denied.effect, 'deny')
      assert.match(denied.message, /Researcher .* and Leader/)
      const allowed = { action, agent: 'kentaur-researcher', effect: 'deny' }
      evaluate(allowed)
      assert.equal(allowed.effect, 'deny')
      const leaderAllowed = { action, agent: 'kentaur-leader', effect: 'deny' }
      evaluate(leaderAllowed)
      assert.equal(leaderAllowed.effect, 'deny')
    }
    const playwrightForEgm = { action: 'mcp__playwright__browser_navigate', agent: 'kentaur-egm', effect: 'allow' }
    evaluate(playwrightForEgm)
    assert.equal(playwrightForEgm.effect, 'allow')
    const playwrightForInternet = { action: 'mcp__playwright__browser_navigate', agent: 'kentaur-researcher', effect: 'allow' }
    evaluate(playwrightForInternet)
    assert.equal(playwrightForInternet.effect, 'deny')
    assert.match(internetActionRefusal('websearch', 'kentaur-egm'), /Researcher .* and Leader/)
    assert.equal(internetActionRefusal('mcp__playwright__browser_click', 'kentaur-egm'), undefined)
    for (const questionAction of ['question', 'ask_user_question']) {
      const deniedQuestion = { action: questionAction, agent: 'kentaur-egm', effect: 'allow' }
      evaluate(deniedQuestion)
      assert.equal(deniedQuestion.effect, 'deny')
      assert.match(deniedQuestion.message, /Only Leader \(kentaur-leader\) may call/)
      const leaderQuestion = { action: questionAction, agent: 'kentaur-leader', effect: 'allow' }
      evaluate(leaderQuestion)
      assert.equal(leaderQuestion.effect, 'allow')
      assert.match(internetActionRefusal(questionAction, 'kentaur-designer'), /Only Leader \(kentaur-leader\) may call/)
      assert.equal(internetActionRefusal(questionAction, 'kentaur-leader'), undefined)
    }
    const graph = await callTool('graph_status', {}, { agent: 'kentaur-keeper' })
    assert.match(graph.content, /indexed=false/)
    await cleanup()
    assert.ok(disposals.includes('mcp'))
    assert.ok(disposals.includes('permission-hook'))
  })
})
