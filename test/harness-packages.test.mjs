import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, it } from 'node:test'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const PACKAGES = [
  ['openhands-kentaur-flow', 'openhands', 'OHD', '.agents/skills', 'https://github.com/OpenHands/OpenHands'],
  ['openharness-kentaur-flow', 'openharness', 'OHR', '.openharness/skills', 'https://github.com/HKUDS/OpenHarness'],
  ['goose-kentaur-flow', 'goose', 'GOO', '.goose/skills', 'https://github.com/aaif-goose/goose'],
  ['hermesagent-kentaur-flow', 'hermesagent', 'HMA', '.hermes/skills', 'https://github.com/NousResearch/hermes-agent'],
  ['openclaw-kentaur-flow', 'openclaw', 'CLW', '.openclaw/skills', 'https://github.com/openclaw/openclaw'],
  ['cline-kentaur-flow', 'cline', 'CLN', '.cline/skills', 'https://github.com/cline/cline'],
]
const tempDirs = []
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

function startMcp(packageName, args, env = {}) {
  const script = path.join(ROOT, packageName, 'mcp', 'server.mjs')
  const child = spawn(process.execPath, [script, ...args], {
    env: { ...process.env, ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  let buffer = ''
  let nextId = 1
  const pending = new Map()
  let stderr = ''
  child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8') })
  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf8')
    for (;;) {
      const index = buffer.indexOf('\n')
      if (index < 0) break
      const line = buffer.slice(0, index).trim()
      buffer = buffer.slice(index + 1)
      if (!line) continue
      const message = JSON.parse(line)
      if (message.id !== undefined && pending.has(message.id)) {
        pending.get(message.id)(message)
        pending.delete(message.id)
      }
    }
  })
  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`)
  const request = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++
    const timer = setTimeout(() => reject(new Error(`MCP timeout for ${method}; stderr=${stderr}`)), 8000)
    pending.set(id, (message) => { clearTimeout(timer); resolve(message) })
    send({ jsonrpc: '2.0', id, method, params })
  })
  const close = async () => {
    child.stdin.end()
    await new Promise((resolve) => {
      const timer = setTimeout(() => { child.kill('SIGKILL'); resolve() }, 2000)
      child.once('exit', () => { clearTimeout(timer); resolve() })
    })
  }
  return { child, send, request, close }
}

describe('portable harness packages (OpenHands/OpenHarness/Goose/Hermes/OpenClaw/Cline)', () => {
  it('ships manifests, install guides, entry skills, configs and tests for all six harnesses', async () => {
    for (const [name, , code, , upstream] of PACKAGES) {
      const dir = path.join(ROOT, name)
      const pkg = JSON.parse(await fs.readFile(path.join(dir, 'package.json'), 'utf8'))
      assert.equal(pkg.name, name)
      assert.equal(pkg.license, 'MIT')
      assert.equal(pkg.bin[`${name}-install`], './bin/install.mjs')
      assert.equal(pkg.exports['./mcp'], './mcp/server.mjs')
      const readme = await fs.readFile(path.join(dir, 'README.md'), 'utf8')
      assert.ok(readme.includes(upstream), `${name} README missing upstream link`)
      assert.ok(readme.includes('NOT VERIFIED'), `${name} README missing honest verification label`)
      assert.ok(readme.includes('kentaur_flow_keeper_add'), `${name} README missing MCP docs`)
      const skill = await fs.readFile(path.join(dir, 'skills', 'kentaur-flow', 'SKILL.md'), 'utf8')
      assert.match(skill, new RegExp(`\\(${code}\\)`))
      assert.match(skill, /dsh-delivery-contract/)
      const mcp = await fs.readFile(path.join(dir, 'mcp', 'server.mjs'), 'utf8')
      assert.match(mcp, /runFlowMcpServer/)
      const result = spawnSync(process.execPath, [path.join(dir, 'test', 'package.test.mjs')], { encoding: 'utf8' })
      assert.equal(result.status, 0, result.stderr || result.stdout)
    }
    const capability = JSON.parse(await fs.readFile(path.join(ROOT, 'capabilities', 'harnesses.json'), 'utf8'))
    for (const [name, harness, code] of PACKAGES) {
      assert.equal(capability.harnesses[harness].code, code)
      assert.equal(capability.harnesses[harness].package, name)
    }
  })

  it('installs canonical skills via every package installer with dry-run, copy and symlink protection', async () => {
    const target = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-harness-install-'))
    tempDirs.push(target)
    for (const [name, , , skillDir] of PACKAGES) {
      const script = path.join(ROOT, name, 'bin', 'install.mjs')
      const dry = spawnSync(process.execPath, [script, '--target', target, '--dry-run'], { encoding: 'utf8' })
      assert.equal(dry.status, 0, dry.stderr)
      const parsed = JSON.parse(dry.stdout)
      assert.equal(parsed.dryRun, true)
      assert.equal(parsed.destination, path.join(target, ...skillDir.split('/')))
      assert.equal(parsed.skills.includes('kentaur-flow'), true)
      assert.equal(parsed.skills.includes('dsh-delivery-contract'), true)
      assert.equal(parsed.skills.length, 16, `${name} should install 15 canonical skills + entry`)
    }
    const openhands = spawnSync(process.execPath, [path.join(ROOT, 'openhands-kentaur-flow', 'bin', 'install.mjs'), '--target', target], { encoding: 'utf8' })
    assert.equal(openhands.status, 0, openhands.stderr)
    const installed = JSON.parse(openhands.stdout)
    assert.equal(installed.installed, true)
    assert.match(await fs.readFile(path.join(target, '.agents', 'skills', 'dsh-delivery-contract', 'SKILL.md'), 'utf8'), /Shared role contract/)
    assert.match(await fs.readFile(path.join(target, '.agents', 'skills', 'kentaur-flow', 'SKILL.md'), 'utf8'), /OpenHands \(OHD\)/)
    const cline = spawnSync(process.execPath, [path.join(ROOT, 'cline-kentaur-flow', 'bin', 'install.mjs'), '--target', target, '--skills-dir', 'custom/skills'], { encoding: 'utf8' })
    assert.equal(cline.status, 0, cline.stderr)
    assert.match(await fs.readFile(path.join(target, 'custom', 'skills', 'dsh-pentester', 'SKILL.md'), 'utf8'), /Cybersecurity Mode/)
    const bad = spawnSync(process.execPath, [path.join(ROOT, 'cline-kentaur-flow', 'bin', 'install.mjs'), '--target', target, '--skills-dir', '../escape'], { encoding: 'utf8' })
    assert.notEqual(bad.status, 0)
    const symlinkTarget = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-harness-symlink-'))
    tempDirs.push(symlinkTarget)
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-harness-outside-'))
    tempDirs.push(outside)
    await fs.mkdir(path.join(symlinkTarget, '.agents'), { recursive: true })
    await fs.symlink(outside, path.join(symlinkTarget, '.agents', 'skills'))
    const refused = spawnSync(process.execPath, [path.join(ROOT, 'openhands-kentaur-flow', 'bin', 'install.mjs'), '--target', symlinkTarget], { encoding: 'utf8' })
    assert.notEqual(refused.status, 0)
    assert.match(refused.stderr, /symlinked skill directory/)
  })

  it('serves the shared MCP protocol with role-enforced Flow Graph, Keeper Markdown and rulebook tools', async () => {
    const ws = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-mcp-ws-'))
    const data = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-mcp-data-'))
    tempDirs.push(ws, data)
    await fs.writeFile(path.join(ws, 'app.js'), 'export function main() { return helper() }\nfunction helper() { return 1 }\n')
    let custodian
    let editor
    try {
    custodian = startMcp('openhands-kentaur-flow', ['--workspace', ws, '--data-dir', data], { KENTAUR_FLOW_DATA_DIR: data, KENTAUR_FLOW_ROLE: 'custodian' })
    const init = await custodian.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
    assert.equal(init.result?.serverInfo?.name, 'openhands-kentaur-flow')
    assert.equal(init.result?.serverInfo?.harness, 'OpenHands')
    custodian.send({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} })
    const list = await custodian.request('tools/list')
    const names = list.result.tools.map((tool) => tool.name)
    for (const expected of ['kentaur_flow_graph_status', 'kentaur_flow_graph_index', 'kentaur_flow_graph_query', 'kentaur_flow_memory_brief', 'kentaur_flow_keeper_add', 'kentaur_flow_keeper_search', 'kentaur_flow_keeper_get', 'kentaur_flow_rulebook_read', 'kentaur_flow_rulebook_search']) {
      assert.ok(names.includes(expected), `missing MCP tool ${expected}`)
    }
    const refusedIndex = await custodian.request('tools/call', { name: 'kentaur_flow_graph_index', arguments: {} })
    assert.equal(refusedIndex.result.isError, true)
    assert.match(refusedIndex.result.content[0].text, /limited to Editor presets/)
    const added = await custodian.request('tools/call', {
      name: 'kentaur_flow_keeper_add',
      arguments: { kind: 'decision', title: 'MCP decision', summary: 'Use shared MCP bridge', tags: ['mcp'] },
    })
    assert.equal(added.result.isError, false)
    const addedPayload = JSON.parse(added.result.content[0].text)
    assert.equal(addedPayload.markdownFile, '.kentaur-flow/keeper/decisions.md')
    assert.match(await fs.readFile(path.join(ws, '.kentaur-flow', 'keeper', 'decisions.md'), 'utf8'), /Use shared MCP bridge/)
    const search = await custodian.request('tools/call', { name: 'kentaur_flow_keeper_search', arguments: { query: 'shared MCP' } })
    assert.match(search.result.content[0].text, /MCP decision/)
    const rulebook = await custodian.request('tools/call', { name: 'kentaur_flow_rulebook_read', arguments: { file: 'agent-rules' } })
    assert.equal(rulebook.result.isError, false)
    assert.match(rulebook.result.content[0].text, /Agent & Codebase Rules/)
    const status = await custodian.request('tools/call', { name: 'kentaur_flow_graph_status', arguments: {} })
    assert.equal(status.result.isError, false)
    assert.match(status.result.content[0].text, /indexed/)
    await custodian.close()
    custodian = undefined

    editor = startMcp('openharness-kentaur-flow', ['--workspace', ws, '--data-dir', data], { KENTAUR_FLOW_DATA_DIR: data, KENTAUR_FLOW_ROLE: 'deep-scan-editor' })
    await editor.request('initialize', { protocolVersion: '2025-06-18' })
    const indexed = await editor.request('tools/call', { name: 'kentaur_flow_graph_index', arguments: {} })
    assert.equal(indexed.result.isError, false, indexed.result.content[0].text)
    const query = await editor.request('tools/call', { name: 'kentaur_flow_graph_query', arguments: { query: 'main', kind: 'function' } })
    assert.equal(query.result.isError, false)
    assert.match(query.result.content[0].text, /main/)
    const brief = await editor.request('tools/call', { name: 'kentaur_flow_memory_brief', arguments: { maxChars: 1200 } })
    assert.equal(brief.result.isError, false)
    assert.match(brief.result.content[0].text, /KENTAUR FLOW MEMORY BRIEF/)
    await editor.close()
    editor = undefined
    } finally {
      if (custodian) await custodian.close().catch(() => {})
      if (editor) await editor.close().catch(() => {})
    }
  })
})
