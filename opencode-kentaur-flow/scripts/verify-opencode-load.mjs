#!/usr/bin/env node
/**
 * Isolated OpenCode V2 load verification for opencode-kentaur-flow.
 *
 * Starts the OpenCode server with a temporary HOME/XDG config/data/state root
 * and a spare loopback port, pointing `plugins` at this package. It verifies
 * the plugin is active and registers its agents, skills, commands, and tools
 * without touching live OpenCode config, sessions, or credentials.
 *
 * Usage:
 *   OPENCODE_BIN=/path/to/opencode node scripts/verify-opencode-load.mjs
 */

import { spawn } from 'node:child_process'
import { promises as fs } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const BIN = process.env.OPENCODE_BIN || 'opencode'
const REQUIRED_AGENTS = [
  'kentaur-leader', 'kentaur-coordinator', 'kentaur-designer',
  'kentaur-deep-scan-editor', 'kentaur-wide-scan-editor',
  'kentaur-researcher', 'kentaur-egm', 'kentaur-keeper', 'kentaur-tester',
  'kentaur-pentester', 'kentaur-trainer',
]
const REQUIRED_SKILLS = [
  'dsh-agent-rules', 'dsh-coordinator', 'dsh-keeper', 'dsh-delivery-contract',
  'dsh-deep-scan-editor', 'dsh-designer', 'dsh-researcher', 'dsh-qa-egm',
  'dsh-leader', 'dsh-taste', 'dsh-tester', 'dsh-ui-audit', 'dsh-wide-scan-editor',
  'dsh-pentester', 'dsh-trainer',
]
const REQUIRED_COMMANDS = ['kentaur-flow-status', 'kentaur-flow-index', 'kentaur-flow-brief', 'kentaur-flow-roles']
const REQUIRED_TOOLS = [
  'kentaur_flow_preflight', 'kentaur_flow_graph_status', 'kentaur_flow_graph_index',
  'kentaur_flow_graph_query', 'kentaur_flow_graph_node', 'kentaur_flow_graph_neighbors',
  'kentaur_flow_graph_path', 'kentaur_flow_graph_summary', 'kentaur_flow_memory_brief',
  'kentaur_flow_keeper_add', 'kentaur_flow_keeper_search', 'kentaur_flow_keeper_get',
  'kentaur_flow_rulebook_read', 'kentaur_flow_rulebook_search', 'kentaur_flow_rulebook_add',
  'kentaur_flow_rulebook_update', 'kentaur_flow_qa_evidence_write', 'kentaur_flow_session_list',
  'kentaur_flow_session_inspect', 'kentaur_flow_session_send', 'kentaur_flow_session_context',
  'kentaur_flow_trainer_lesson_search', 'kentaur_flow_trainer_lesson_add',
  'kentaur_flow_trainer_proposal_create', 'kentaur_flow_trainer_proposal_approve',
]

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port
      server.close(() => resolve(port))
    })
  })
}

async function waitForFileText(file, pattern, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const text = await fs.readFile(file, 'utf8')
      const match = pattern.exec(text)
      if (match) return { text, match }
    } catch {
      // not created yet
    }
    await sleep(250)
  }
  throw new Error(`timed out waiting for ${pattern} in ${file}`)
}

async function main() {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'opencode-kentaur-flow-load-'))
  const child = { proc: null }
  const cleanup = async () => {
    try {
      child.proc?.kill('SIGTERM')
    } catch {
      // ignore
    }
    if (child.proc) {
      await Promise.race([
        new Promise((resolve) => child.proc.once('exit', resolve)),
        sleep(3000),
      ])
      try { child.proc.kill('SIGKILL') } catch { /* ignore */ }
    }
    await fs.rm(base, { recursive: true, force: true })
  }
  try {
    const configDir = path.join(base, 'config', 'opencode')
    const dataDir = path.join(base, 'data')
    const stateDir = path.join(base, 'state')
    const homeDir = path.join(base, 'home')
    const projectDir = path.join(base, 'project')
    await fs.mkdir(configDir, { recursive: true })
    await fs.mkdir(projectDir, { recursive: true })
    await fs.mkdir(homeDir, { recursive: true })
    await fs.writeFile(path.join(configDir, 'opencode.jsonc'), JSON.stringify({
      $schema: 'https://opencode.ai/config.json',
      plugins: [ROOT],
    }, null, 2) + '\n')
    const serverLog = path.join(base, 'server.log')
    const pluginLog = path.join(base, 'plugin.log')
    const port = await freePort()
    const handle = await fs.open(serverLog, 'w')
    child.proc = spawn(BIN, ['serve', '--hostname', '127.0.0.1', '--port', String(port)], {
      cwd: projectDir,
      env: {
        ...process.env,
        HOME: homeDir,
        XDG_CONFIG_HOME: path.join(base, 'config'),
        XDG_DATA_HOME: dataDir,
        XDG_STATE_HOME: stateDir,
        KENTAUR_FLOW_LOG_FILE: pluginLog,
      },
      stdio: ['ignore', handle.fd, handle.fd],
    })
    child.proc.on('error', (error) => {
      console.error(`failed to start ${BIN}: ${error.message}`)
    })
    const { match } = await waitForFileText(serverLog, /server password (\S+)/u, 25000)
    const password = match[1]
    const auth = `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`
    const baseUrl = `http://127.0.0.1:${port}`
    const getJson = async (route) => {
      const response = await fetch(baseUrl + route, { headers: { Authorization: auth } })
      if (!response.ok) throw new Error(`GET ${route} -> ${response.status}`)
      return response.json()
    }

    let plugin = null
    const deadline = Date.now() + 25000
    while (Date.now() < deadline) {
      try {
        const body = await getJson('/api/plugin')
        plugin = body?.data?.find((entry) => entry.id === 'kentaur-flow') ?? null
        if (plugin) break
      } catch {
        // location boot may still be in progress
      }
      await sleep(300)
    }
    if (!plugin) throw new Error('opencode-kentaur-flow was not listed by /api/plugin')
    if (plugin.state?.status !== 'active') throw new Error(`plugin is not active: ${JSON.stringify(plugin.state)}`)

    const [agentsBody, skillsBody, commandsBody] = await Promise.all([
      getJson('/api/agent'), getJson('/api/skill'), getJson('/api/command'),
    ])
    const agentIds = new Set((agentsBody?.data ?? []).map((item) => item.id))
    const removed = ['kentaur', 'egm', 'reviewer'].join('-')
    const removedLegacy = ['kentaur', 'reviewer'].join('-')
    if (agentIds.has(removedLegacy) || agentIds.has('kentaur-custodian')) throw new Error('legacy OpenCode role agent still registered')
    if (agentIds.has(removed)) throw new Error(`removed agent ${removed} is still registered`)
    const skillIds = new Set((skillsBody?.data ?? []).map((item) => item.id))
    const commandNames = new Set((commandsBody?.data ?? []).map((item) => item.name))
    for (const id of REQUIRED_AGENTS) if (!agentIds.has(id)) throw new Error(`missing agent ${id}`)
    for (const id of REQUIRED_SKILLS) if (!skillIds.has(id)) throw new Error(`missing skill ${id}`)
    for (const name of REQUIRED_COMMANDS) if (!commandNames.has(name)) throw new Error(`missing command ${name}`)

    const { text } = await waitForFileText(pluginLog, /registered 21 tools/u, 8000)
    if (!text.includes('setup complete')) throw new Error('plugin setup did not complete in log')
    for (const tool of REQUIRED_TOOLS) {
      if (!text.includes(tool)) throw new Error(`tool not in registration log: ${tool}`)
    }
    const kernelState = await fs.readFile(path.join(dataDir, 'opencode', 'log', 'opencode.log'), 'utf8').catch(() => '')
    if (/failed to load plugin.*kentaur-flow/u.test(kernelState)) throw new Error('OpenCode log reports kentaur-flow load failure')

    console.log(JSON.stringify({
      ok: true,
      opencode: await getJson('/api/info').then((info) => info.version).catch(() => 'unknown'),
      pluginState: plugin.state.status,
      pluginSource: plugin.source,
      agents: REQUIRED_AGENTS.length,
      skills: REQUIRED_SKILLS.length,
      commands: REQUIRED_COMMANDS.length,
      tools: REQUIRED_TOOLS.length,
      location: pluginLog ? projectDir : null,
    }, null, 2))
  } catch (error) {
    console.error(`verify-opencode-load failed: ${error instanceof Error ? error.message : String(error)}`)
    try {
      const log = await fs.readFile(path.join(base, 'data', 'opencode', 'log', 'opencode.log'), 'utf8')
      console.error(log.split('\n').slice(-30).join('\n'))
    } catch {
      // ignore
    }
    process.exitCode = 1
  } finally {
    await cleanup()
  }
}

await main()
