#!/usr/bin/env node
/**
 * Local verification matrix + colored SVG dashboard generator for Kentaur Flow.
 *
 * Runs real local checks (no external harness installation, no network except
 * local subprocesses): Flow/OpenCode test suites + package verification, each
 * portable package's test + installer dry-run + shared MCP server handshake,
 * local CLI availability probes and the Flow Graph micro-benchmark. It writes:
 *   docs/data/harness-comparison.json
 *   docs/assets/charts/harness-comparison.svg
 *
 * Statuses are VERIFIED only for checks actually executed here. Live external
 * harness runtimes remain NOT VERIFIED unless separately installed/tested.
 */

import { spawn, spawnSync } from 'node:child_process'
import { accessSync, constants as fsConstants, promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DATA_PATH = path.join(ROOT, 'docs', 'data', 'harness-comparison.json')
const CHART_PATH = path.join(ROOT, 'docs', 'assets', 'charts', 'harness-comparison.svg')

const PACKAGE_HARNESSES = [
  { id: 'openhands', name: 'OpenHands', code: 'OHD', packageName: 'openhands-kentaur-flow', dir: 'openhands-kentaur-flow', cli: ['openhands'], color: '#10B981', surface: 'GUI + CLI', integration: 'Skills + rules/agents + MCP bridge' },
  { id: 'openharness', name: 'OpenHarness', code: 'OHR', packageName: 'openharness-kentaur-flow', dir: 'openharness-kentaur-flow', cli: ['openharness', 'oh'], color: '#14B8A6', surface: 'CLI / TUI', integration: 'Plugin manifest + agents/commands/skills + MCP bridge' },
  { id: 'goose', name: 'Goose', code: 'GOO', packageName: 'goose-kentaur-flow', dir: 'goose-kentaur-flow', cli: ['goose'], color: '#3ECC5F', surface: 'GUI + CLI', integration: 'Skills + .goosehints + recipe + MCP bridge' },
  { id: 'hermesagent', name: 'Hermes Agent', code: 'HMA', packageName: 'hermesagent-kentaur-flow', dir: 'hermesagent-kentaur-flow', cli: ['hermes', 'hermes-agent'], color: '#8B5CF6', surface: 'CLI / chat', integration: 'Skills + plugin bundle + MCP bridge' },
  { id: 'openclaw', name: 'OpenClaw', code: 'CLW', packageName: 'openclaw-kentaur-flow', dir: 'openclaw-kentaur-flow', cli: ['openclaw'], color: '#E43D36', surface: 'CLI / gateway', integration: 'Skills + plugin metadata + MCP bridge' },
  { id: 'cline', name: 'Cline', code: 'CLN', packageName: 'cline-kentaur-flow', dir: 'cline-kentaur-flow', cli: ['cline'], color: '#6366F1', surface: 'IDE + CLI', integration: 'Skills + .clinerules + MCP config + SDK example' },
]

const HARNESSES = [
  { id: 'dsh', name: 'DeepSeek Harness', code: 'DSH', packageName: 'dsh-kentaur-flow', kind: 'dsh', cli: ['dsh'], color: '#4D6BFE', surface: 'GUI + CLI', integration: 'Native plugin (presets, tools, guards)', logo: 'docs/assets/logos/deepseek-harness.svg', guide: 'docs/guides/dsh.md' },
  { id: 'opencode', name: 'OpenCode', code: 'OPD', packageName: 'opencode-kentaur-flow', kind: 'opencode', dir: 'opencode-kentaur-flow', cli: ['opencode'], color: '#F59E0B', surface: 'GUI + CLI', integration: 'Native server plugin + HTTP bridge adapter', logo: 'docs/assets/logos/opencode.svg', guide: 'opencode-kentaur-flow/README.md' },
  ...PACKAGE_HARNESSES.map((item) => ({
    ...item,
    kind: 'package',
    logo: `docs/assets/logos/${{ openhands: 'openhands', openharness: 'openharness', goose: 'goose', hermesagent: 'hermes-agent', openclaw: 'openclaw', cline: 'cline' }[item.id]}.svg`,
    guide: `${item.dir}/README.md`,
  })),
]

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? ROOT,
    encoding: 'utf8',
    timeout: options.timeout ?? 120000,
    env: { ...process.env, ...(options.env ?? {}) },
  })
  return {
    status: result.status,
    signal: result.signal,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    error: result.error ? result.error.message : null,
  }
}

function parseTap(text) {
  const read = (name) => {
    const match = new RegExp(`^# ${name} (\\d+)$`, 'm').exec(text)
    return match ? Number(match[1]) : 0
  }
  return { tests: read('tests'), pass: read('pass'), fail: read('fail') }
}

function parseVerifyOutput(text) {
  const match = /checks: (\d+) passed: (\d+) failed: (\d+)/.exec(text)
  if (!match) return { total: 0, passed: 0, failed: 0 }
  return { total: Number(match[1]), passed: Number(match[2]), failed: Number(match[3]) }
}

function detectCli(candidates) {
  const dirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean)
  for (const candidate of candidates) {
    for (const dir of dirs) {
      const full = path.join(dir, candidate)
      try {
        accessSync(full, fsConstants.X_OK)
      } catch {
        continue
      }
      const versionRun = run(full, ['--version'], { timeout: 5000 })
      const versionText = `${versionRun.stdout}\n${versionRun.stderr}`.trim().split(/\r?\n/u)[0]?.trim() ?? ''
      return {
        detected: true,
        candidate,
        path: full,
        version: versionRun.status === 0 || versionText !== '' ? versionText.slice(0, 120) : null,
      }
    }
  }
  return { detected: false, candidate: candidates[0] ?? null, path: null, version: null }
}

async function testFilesForDsh() {
  const groups = ['test', 'session-bridge/test']
  const files = []
  for (const group of groups) {
    const dir = path.join(ROOT, group)
    for (const name of (await fs.readdir(dir)).sort()) {
      if (name.endsWith('.test.mjs')) files.push(path.join(dir, name))
    }
  }
  return files
}

async function mcpSmoke(packageDir, packageName, expectedHarnessName) {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-matrix-ws-'))
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-matrix-data-'))
  const script = path.join(packageDir, 'mcp', 'server.mjs')
  try {
    const child = spawn(process.execPath, [script, '--workspace', workspace, '--data-dir', dataDir], {
      env: { ...process.env, KENTAUR_FLOW_ROLE: 'custodian', KENTAUR_FLOW_DATA_DIR: dataDir },
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let buffer = ''
    let stderr = ''
    let nextId = 1
    const pending = new Map()
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8') })
    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8')
      for (;;) {
        const idx = buffer.indexOf('\n')
        if (idx < 0) break
        const line = buffer.slice(0, idx).trim()
        buffer = buffer.slice(idx + 1)
        if (!line) continue
        let message
        try { message = JSON.parse(line) } catch { continue }
        if (message.id !== undefined && pending.has(message.id)) {
          pending.get(message.id)(message)
          pending.delete(message.id)
        }
      }
    })
    const request = (method, params = {}) => new Promise((resolve, reject) => {
      const id = nextId++
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error(`MCP timeout waiting for ${method}; stderr=${stderr.slice(-400)}`))
      }, 8000)
      pending.set(id, (message) => { clearTimeout(timer); resolve(message) })
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    })
    const close = async () => {
      try { child.stdin.end() } catch { /* ignore */ }
      await new Promise((resolve) => {
        if (child.exitCode !== null) return resolve()
        const timer = setTimeout(() => { try { child.kill('SIGKILL') } catch { /* ignore */ } resolve() }, 2000)
        child.once('exit', () => { clearTimeout(timer); resolve() })
      })
    }
    try {
      const init = await request('initialize', { protocolVersion: '2025-06-18' })
      const list = await request('tools/list')
      const search = await request('tools/call', { name: 'kentaur_flow_keeper_search', arguments: {} })
      const refusedIndex = await request('tools/call', { name: 'kentaur_flow_graph_index', arguments: {} })
      return {
        pass: init.result?.serverInfo?.name === packageName
          && init.result?.serverInfo?.harness === expectedHarnessName
          && Array.isArray(list.result?.tools) && list.result.tools.length === 13
          && search.result?.isError === false
          && refusedIndex.result?.isError === true,
        serverInfo: init.result?.serverInfo ?? null,
        tools: Array.isArray(list.result?.tools) ? list.result.tools.length : 0,
        toolNames: Array.isArray(list.result?.tools) ? list.result.tools.map((tool) => tool.name) : [],
        keeperSearchOk: search.result?.isError === false,
        nonEditorIndexRefused: refusedIndex.result?.isError === true,
        stderr: stderr.slice(0, 400),
      }
    } finally {
      await close()
    }
  } finally {
    await fs.rm(workspace, { recursive: true, force: true }).catch(() => {})
    await fs.rm(dataDir, { recursive: true, force: true }).catch(() => {})
  }
}

async function evaluateDsh() {
  const files = await testFilesForDsh()
  const tests = run(process.execPath, ['--test', '--test-reporter=tap', ...files], { timeout: 180000 })
  const tap = parseTap(tests.stdout)
  const verify = run(process.execPath, ['scripts/verify-package.mjs'], { timeout: 60000 })
  const verifyParsed = parseVerifyOutput(verify.stdout)
  const guideExists = await fs.access(path.join(ROOT, 'docs', 'guides', 'dsh.md')).then(() => true, () => false)
  const logoExists = await fs.access(path.join(ROOT, 'docs', 'assets', 'logos', 'deepseek-harness.svg')).then(() => true, () => false)
  const skills = (await fs.readdir(path.join(ROOT, 'skills'), { withFileTypes: true })).filter((entry) => entry.isDirectory() && entry.name.startsWith('dsh-')).length
  const passed = tap.pass + verifyParsed.passed + (guideExists ? 1 : 0) + (logoExists ? 1 : 0)
  const total = tap.tests + verifyParsed.total + 2
  const cli = detectCli(HARNESSES.find((item) => item.id === 'dsh').cli)
  return {
    tests: { passed: tap.pass, total: tap.tests, failed: tap.fail },
    packageVerify: { ...verifyParsed, exitCode: verify.status },
    installerDryRun: null,
    mcpBridge: { present: false, pass: null, tools: 0, detail: 'Native DSH plugin (not an MCP package)' },
    skillsShipped: skills,
    checks: { passed, total, failed: total - passed },
    status: tests.status === 0 && verify.status === 0 && guideExists && logoExists && passed === total ? 'VERIFIED' : 'FAILED',
    capabilities: {
      localVerification: tests.status === 0 && verify.status === 0 && passed === total,
      skillsBundle: skills >= 15,
      sharedMcpBridge: false,
      liveSessionBridge: true,
      hostCliDetected: cli.detected,
    },
    cli,
    liveExternalRuntime: 'NOT VERIFIED',
  }
}

async function evaluateOpenCode() {
  const cwd = path.join(ROOT, 'opencode-kentaur-flow')
  const files = (await fs.readdir(path.join(cwd, 'test'))).filter((name) => name.endsWith('.test.mjs')).sort().map((name) => path.join('test', name))
  const tests = run(process.execPath, ['--test', '--test-concurrency=1', '--test-reporter=tap', ...files], { cwd, timeout: 120000 })
  const tap = parseTap(tests.stdout)
  const verify = run(process.execPath, ['scripts/verify-package.mjs'], { cwd, timeout: 60000 })
  const verifyParsed = parseVerifyOutput(verify.stdout)
  const guideExists = await fs.access(path.join(cwd, 'README.md')).then(() => true, () => false)
  const logoExists = await fs.access(path.join(ROOT, 'docs', 'assets', 'logos', 'opencode.svg')).then(() => true, () => false)
  const skills = (await fs.readdir(path.join(cwd, 'skills'), { withFileTypes: true })).filter((entry) => entry.isDirectory() && entry.name.startsWith('dsh-')).length
  const passed = tap.pass + verifyParsed.passed + (guideExists ? 1 : 0) + (logoExists ? 1 : 0)
  const total = tap.tests + verifyParsed.total + 2
  const cli = detectCli(HARNESSES.find((item) => item.id === 'opencode').cli)
  return {
    tests: { passed: tap.pass, total: tap.tests, failed: tap.fail },
    packageVerify: { ...verifyParsed, exitCode: verify.status },
    installerDryRun: null,
    mcpBridge: { present: false, pass: null, tools: 0, detail: 'Native OpenCode server plugin' },
    skillsShipped: skills,
    checks: { passed, total, failed: total - passed },
    status: tests.status === 0 && verify.status === 0 && guideExists && logoExists && passed === total ? 'VERIFIED' : 'FAILED',
    capabilities: {
      localVerification: tests.status === 0 && verify.status === 0 && passed === total,
      skillsBundle: skills >= 15,
      sharedMcpBridge: false,
      liveSessionBridge: true,
      hostCliDetected: cli.detected,
    },
    cli,
    liveExternalRuntime: 'NOT VERIFIED',
  }
}

async function evaluatePackage(config) {
  const pkgDir = path.join(ROOT, config.dir)
  const tests = run(process.execPath, ['--test', '--test-reporter=tap', 'test/package.test.mjs'], { cwd: pkgDir, timeout: 60000 })
  const tap = parseTap(tests.stdout)
  const target = await fs.mkdtemp(path.join(os.tmpdir(), `kflow-matrix-${config.id}-`))
  let installer = { pass: false, skills: [], detail: '' }
  try {
    const dry = run(process.execPath, ['bin/install.mjs', '--target', target, '--dry-run'], { cwd: pkgDir, timeout: 30000 })
    try {
      const parsed = JSON.parse(dry.stdout)
      const destination = typeof parsed.destination === 'string' && parsed.destination.startsWith(target + path.sep)
        ? path.relative(target, parsed.destination).split(path.sep).join('/')
        : (parsed.destination ?? '')
      installer = {
        pass: dry.status === 0 && parsed.dryRun === true && Array.isArray(parsed.skills) && parsed.skills.length === 16 && parsed.skills.includes('kentaur-flow'),
        skills: parsed.skills ?? [],
        detail: destination,
      }
    } catch {
      installer = { pass: false, skills: [], detail: (dry.stderr || dry.stdout).slice(0, 200) }
    }
  } finally {
    await fs.rm(target, { recursive: true, force: true }).catch(() => {})
  }
  const mcp = await mcpSmoke(pkgDir, config.packageName, config.name)
  const guideExists = await fs.access(path.join(pkgDir, 'README.md')).then(() => true, () => false)
  const logoExists = await fs.access(path.join(ROOT, config.logo)).then(() => true, () => false)
  const skills = 15
  const passed = tap.pass + (installer.pass ? 1 : 0) + (mcp.pass ? 1 : 0) + (guideExists ? 1 : 0) + (logoExists ? 1 : 0)
  const total = tap.tests + 4
  const cli = detectCli(config.cli)
  return {
    tests: { passed: tap.pass, total: tap.tests, failed: tap.fail },
    packageVerify: null,
    installerDryRun: { pass: installer.pass, skillsInstalled: installer.skills.length, destination: installer.detail },
    mcpBridge: {
      present: true,
      pass: mcp.pass,
      tools: mcp.tools,
      toolNames: mcp.toolNames,
      serverInfo: mcp.serverInfo,
      keeperSearchOk: mcp.keeperSearchOk,
      nonEditorIndexRefused: mcp.nonEditorIndexRefused,
    },
    skillsShipped: skills,
    checks: { passed, total, failed: total - passed },
    status: tests.status === 0 && installer.pass && mcp.pass && guideExists && logoExists && passed === total ? 'VERIFIED' : 'FAILED',
    capabilities: {
      localVerification: tests.status === 0 && installer.pass && mcp.pass && passed === total,
      skillsBundle: true,
      sharedMcpBridge: mcp.pass,
      liveSessionBridge: false,
      hostCliDetected: cli.detected,
    },
    cli,
    liveExternalRuntime: 'NOT VERIFIED',
  }
}

function xmlEscape(value) {
  return String(value ?? '').replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;')
}

function truncate(value, max) {
  const text = String(value ?? '')
  return text.length > max ? `${text.slice(0, Math.max(0, max - 3))}...` : text
}

function capabilityScore(capabilities) {
  const flags = [capabilities.localVerification, capabilities.skillsBundle, capabilities.sharedMcpBridge, capabilities.liveSessionBridge, capabilities.hostCliDetected]
  return flags.filter(Boolean).length
}

export function renderHarnessChart(data) {
  const W = 1280
  const H = 980
  const rows = data.harnesses
  const font = 'Helvetica, Arial, sans-serif'
  const parts = []
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Kentaur Flow harness verification and capability comparison">`)
  parts.push('<title>Kentaur Flow harness verification and capability comparison</title>')
  parts.push('<desc>Colored local verification dashboard comparing Skill bundles, local checks, shared MCP bridge, live session bridge, host CLI detection and Flow Graph benchmark timings. Live external harness runtimes are not verified.</desc>')
  parts.push(`<rect width="${W}" height="${H}" rx="26" fill="#0B1220"/>`)
  parts.push(`<rect x="20" y="20" width="${W - 40}" height="${H - 40}" rx="20" fill="#0F172A" stroke="#1E293B" stroke-width="2"/>`)
  parts.push(`<text x="48" y="64" fill="#F8FAFC" font-family="${font}" font-size="30" font-weight="700">Kentaur Flow - Harness Verification and Capability Matrix</text>`)
  parts.push(`<text x="48" y="92" fill="#94A3B8" font-family="${font}" font-size="14">Measured locally on ${xmlEscape(data.environment.node)} / ${xmlEscape(data.environment.platform)} at ${xmlEscape(data.generatedAt)}. Live external harness runtimes remain NOT VERIFIED.</text>`)

  // Left chart: capability coverage out of 5 dimensions
  const left = { x: 48, y: 120, w: 580, h: 310 }
  parts.push(`<rect x="${left.x}" y="${left.y}" width="${left.w}" height="${left.h}" rx="16" fill="#111827" stroke="#1E293B"/>`)
  parts.push(`<text x="${left.x + 20}" y="${left.y + 32}" fill="#E2E8F0" font-family="${font}" font-size="16" font-weight="700">Capability dimensions present (of 5)</text>`)
  parts.push(`<text x="${left.x + 20}" y="${left.y + 52}" fill="#94A3B8" font-family="${font}" font-size="12">local tests / skills / MCP bridge / live-session adapter / host CLI</text>`)
  const maxScore = 5
  rows.forEach((row, index) => {
    const y = left.y + 82 + index * 27
    const score = capabilityScore(row.capabilities)
    const barX = left.x + 218
    const barW = 270
    parts.push(`<text x="${left.x + 20}" y="${y + 12}" fill="${row.chartColor}" font-family="${font}" font-size="12" font-weight="700">${xmlEscape(row.code)}</text>`)
    parts.push(`<text x="${left.x + 58}" y="${y + 12}" fill="#CBD5E1" font-family="${font}" font-size="12">${xmlEscape(truncate(row.name, 22))}</text>`)
    parts.push(`<rect x="${barX}" y="${y}" width="${barW}" height="14" rx="7" fill="#1F2937"/>`)
    parts.push(`<rect x="${barX}" y="${y}" width="${((barW * score) / maxScore).toFixed(1)}" height="14" rx="7" fill="${row.chartColor}"/>`)
    parts.push(`<text x="${barX + barW + 16}" y="${y + 12}" fill="#E2E8F0" font-family="${font}" font-size="12" font-weight="700">${score}/5</text>`)
  })

  // Right chart: verification pass rate
  const right = { x: 652, y: 120, w: 580, h: 310 }
  parts.push(`<rect x="${right.x}" y="${right.y}" width="${right.w}" height="${right.h}" rx="16" fill="#111827" stroke="#1E293B"/>`)
  parts.push(`<text x="${right.x + 20}" y="${right.y + 32}" fill="#E2E8F0" font-family="${font}" font-size="16" font-weight="700">Local verification pass rate</text>`)
  parts.push(`<text x="${right.x + 20}" y="${right.y + 52}" fill="#94A3B8" font-family="${font}" font-size="12">executed tests + package verify + installer + MCP smoke checks</text>`)
  rows.forEach((row, index) => {
    const y = right.y + 82 + index * 27
    const pct = row.checks.total > 0 ? Math.round((row.checks.passed / row.checks.total) * 100) : 0
    const barX = right.x + 218
    const barW = 250
    parts.push(`<text x="${right.x + 20}" y="${y + 12}" fill="${row.chartColor}" font-family="${font}" font-size="12" font-weight="700">${xmlEscape(row.code)}</text>`)
    parts.push(`<text x="${right.x + 58}" y="${y + 12}" fill="#CBD5E1" font-family="${font}" font-size="12">${xmlEscape(truncate(row.name, 22))}</text>`)
    parts.push(`<rect x="${barX}" y="${y}" width="${barW}" height="14" rx="7" fill="#1F2937"/>`)
    parts.push(`<rect x="${barX}" y="${y}" width="${((barW * pct) / 100).toFixed(1)}" height="14" rx="7" fill="${row.status === 'VERIFIED' ? row.chartColor : '#EF4444'}"/>`)
    parts.push(`<text x="${barX + barW + 12}" y="${y + 12}" fill="#E2E8F0" font-family="${font}" font-size="11" font-weight="700">${pct}% (${row.checks.passed}/${row.checks.total})</text>`)
  })

  // Capability matrix
  const matrix = { x: 48, y: 452, w: 1184, h: 320 }
  parts.push(`<rect x="${matrix.x}" y="${matrix.y}" width="${matrix.w}" height="${matrix.h}" rx="16" fill="#111827" stroke="#1E293B"/>`)
  parts.push(`<text x="${matrix.x + 20}" y="${matrix.y + 32}" fill="#E2E8F0" font-family="${font}" font-size="16" font-weight="700">Local check matrix and integration depth</text>`)
  const columns = [
    { key: 'code', label: 'Harness', x: matrix.x + 20, w: 188 },
    { key: 'checks', label: 'Local checks', x: matrix.x + 210, w: 170 },
    { key: 'skills', label: 'Skills', x: matrix.x + 386, w: 82 },
    { key: 'mcp', label: 'MCP bridge', x: matrix.x + 474, w: 148 },
    { key: 'live', label: 'Live session bridge', x: matrix.x + 628, w: 150 },
    { key: 'cli', label: 'Host CLI', x: matrix.x + 784, w: 188 },
    { key: 'status', label: 'Status', x: matrix.x + 978, w: 186 },
  ]
  const headerY = matrix.y + 66
  for (const col of columns) {
    parts.push(`<text x="${col.x}" y="${headerY}" fill="#94A3B8" font-family="${font}" font-size="12" font-weight="700">${xmlEscape(col.label)}</text>`)
  }
  parts.push(`<line x1="${matrix.x + 20}" y1="${headerY + 12}" x2="${matrix.x + matrix.w - 20}" y2="${headerY + 12}" stroke="#1E293B"/>`)
  rows.forEach((row, index) => {
    const y = headerY + 34 + index * 27
    if (index % 2 === 0) {
      parts.push(`<rect x="${matrix.x + 14}" y="${y - 14}" width="${matrix.w - 28}" height="24" rx="5" fill="#0F172A"/>`)
    }
    parts.push(`<circle cx="${columns[0].x + 5}" cy="${y - 2}" r="5" fill="${row.chartColor}"/>`)
    parts.push(`<text x="${columns[0].x + 16}" y="${y}" fill="#F1F5F9" font-family="${font}" font-size="12" font-weight="700">${xmlEscape(row.code)}</text>`)
    parts.push(`<text x="${columns[0].x + 52}" y="${y}" fill="#CBD5E1" font-family="${font}" font-size="12">${xmlEscape(truncate(row.name, 20))}</text>`)
    parts.push(`<text x="${columns[1].x}" y="${y}" fill="#E2E8F0" font-family="${font}" font-size="12">${row.checks.passed}/${row.checks.total} pass (${row.tests.passed}/${row.tests.total} tests)</text>`)
    parts.push(`<text x="${columns[2].x}" y="${y}" fill="#E2E8F0" font-family="${font}" font-size="12">${row.skillsShipped}</text>`)
    const mcpText = row.capabilities.sharedMcpBridge ? `YES (${row.mcpBridge.tools} tools)` : 'N/A'
    parts.push(`<text x="${columns[3].x}" y="${y}" fill="${row.capabilities.sharedMcpBridge ? '#86EFAC' : '#64748B'}" font-family="${font}" font-size="12" font-weight="700">${xmlEscape(mcpText)}</text>`)
    const liveText = row.capabilities.liveSessionBridge ? 'YES (local tests)' : 'NO (package only)'
    parts.push(`<text x="${columns[4].x}" y="${y}" fill="${row.capabilities.liveSessionBridge ? '#93C5FD' : '#64748B'}" font-family="${font}" font-size="12" font-weight="700">${xmlEscape(liveText)}</text>`)
    const cliText = row.cli.detected ? `${row.cli.candidate} ${row.cli.version ?? 'detected'}` : 'not installed'
    parts.push(`<text x="${columns[5].x}" y="${y}" fill="${row.cli.detected ? '#FDE68A' : '#64748B'}" font-family="${font}" font-size="12">${xmlEscape(truncate(cliText, 26))}</text>`)
    const statusColor = row.status === 'VERIFIED' ? '#22C55E' : '#EF4444'
    parts.push(`<rect x="${columns[6].x}" y="${y - 15}" width="82" height="20" rx="10" fill="${statusColor}" fill-opacity="0.18" stroke="${statusColor}"/>`)
    parts.push(`<text x="${columns[6].x + 41}" y="${y}" text-anchor="middle" fill="${statusColor}" font-family="${font}" font-size="11" font-weight="700">${xmlEscape(row.status)}</text>`)
  })

  // Benchmark panel
  const bench = { x: 48, y: 794, w: 1184, h: 146 }
  parts.push(`<rect x="${bench.x}" y="${bench.y}" width="${bench.w}" height="${bench.h}" rx="16" fill="#111827" stroke="#1E293B"/>`)
  parts.push(`<text x="${bench.x + 20}" y="${bench.y + 32}" fill="#E2E8F0" font-family="${font}" font-size="16" font-weight="700">Shared native Flow Graph micro-benchmark (measured locally)</text>`)
  const fg = data.benchmarks.flowGraph
  const cards = [
    { label: 'Index 120 files / 1,200 symbols', value: `${fg.indexMs} ms`, color: '#60A5FA' },
    { label: 'Freshness check', value: `${fg.statusMs} ms`, color: '#34D399' },
    { label: 'Symbol query', value: `${fg.queryMs} ms`, color: '#FBBF24' },
    { label: 'Memory brief', value: `${fg.memoryBriefMs} ms`, color: '#C084FC' },
    { label: 'Brief / source bytes', value: `${(fg.briefToSourceRatio * 100).toFixed(2)}%`, color: '#F472B6' },
  ]
  const cardW = 218
  cards.forEach((card, index) => {
    const cx = bench.x + 20 + index * (cardW + 11)
    parts.push(`<rect x="${cx}" y="${bench.y + 48}" width="${cardW}" height="54" rx="10" fill="#0F172A" stroke="${card.color}" stroke-opacity="0.45"/>`)
    parts.push(`<text x="${cx + 12}" y="${bench.y + 68}" fill="#94A3B8" font-family="${font}" font-size="10">${xmlEscape(card.label)}</text>`)
    parts.push(`<text x="${cx + 12}" y="${bench.y + 91}" fill="${card.color}" font-family="${font}" font-size="20" font-weight="700">${xmlEscape(card.value)}</text>`)
  })
  parts.push(`<text x="${bench.x + 20}" y="${bench.y + 124}" fill="#94A3B8" font-family="${font}" font-size="11">Reproduce with: node scripts/verify-harness-matrix.mjs and node scripts/benchmark-flow-graph.mjs. Self-contained vector chart, no external assets, no emoji.</text>`)
  parts.push('</svg>')
  return parts.join('\n')
}

async function main() {
  const started = new Date()
  const harnesses = []
  for (const config of HARNESSES) {
    let evaluation
    if (config.kind === 'dsh') evaluation = await evaluateDsh()
    else if (config.kind === 'opencode') evaluation = await evaluateOpenCode()
    else evaluation = await evaluatePackage(config)
    const { kind, dir, cli: _cli, ...publicConfig } = config
    void kind
    void dir
    void _cli
    harnesses.push({
      ...publicConfig,
      ...evaluation,
      chartColor: config.color,
    })
  }
  const benchmarkRun = run(process.execPath, ['scripts/benchmark-flow-graph.mjs', '--json'], { timeout: 60000 })
  let flowGraphBenchmark = null
  try {
    flowGraphBenchmark = JSON.parse(benchmarkRun.stdout)
  } catch {
    flowGraphBenchmark = { error: 'benchmark failed', stderr: benchmarkRun.stderr.slice(0, 400) }
  }
  const allPassed = harnesses.every((row) => row.status === 'VERIFIED') && flowGraphBenchmark && !flowGraphBenchmark.error
  const data = {
    schemaVersion: 1,
    generatedAt: started.toISOString(),
    command: 'node scripts/verify-harness-matrix.mjs',
    node: process.version,
    environment: {
      node: process.version,
      platform: `${process.platform}-${process.arch}`,
      cwdRole: 'vps checkout',
    },
    status: allPassed ? 'VERIFIED' : 'FAILED',
    notes: [
      'Statuses are VERIFIED only for checks actually executed by this script in this checkout.',
      'Live authenticated external harness runtimes (OpenHands, OpenHarness, Goose, Hermes Agent, OpenClaw, Cline) are NOT VERIFIED unless installed and tested separately.',
      'Host CLI detection is a read-only PATH probe plus --version; it is not a live agent runtime test.',
      'Chart accent colors are a distinct comparison palette; logos remain the official upstream artwork.',
    ],
    summary: {
      harnesses: harnesses.length,
      verified: harnesses.filter((row) => row.status === 'VERIFIED').length,
      failed: harnesses.filter((row) => row.status !== 'VERIFIED').length,
      totalChecksPassed: harnesses.reduce((sum, row) => sum + row.checks.passed, 0),
      totalChecksRun: harnesses.reduce((sum, row) => sum + row.checks.total, 0),
      cliDetected: harnesses.filter((row) => row.cli.detected).map((row) => row.code),
    },
    harnesses,
    benchmarks: { flowGraph: flowGraphBenchmark, flowGraphStatus: flowGraphBenchmark?.error ? 'FAILED' : 'VERIFIED_LOCAL_MEASUREMENT' },
    assets: {
      logos: [
        'docs/assets/logos/deepseek-harness.svg',
        'docs/assets/logos/opencode.svg',
        'docs/assets/logos/openhands.svg',
        'docs/assets/logos/openharness.svg',
        'docs/assets/logos/goose.svg',
        'docs/assets/logos/hermes-agent.svg',
        'docs/assets/logos/openclaw.svg',
        'docs/assets/logos/cline.svg',
        'docs/assets/logos/kentaur-ai-studio.svg',
      ],
      branding: [
        'docs/assets/branding/kentaur-flow-mark-dark.svg',
        'docs/assets/branding/kentaur-flow-mark-light.svg',
        'docs/assets/branding/kentaur-flow-wordmark-dark.svg',
        'docs/assets/branding/kentaur-flow-wordmark-light.svg',
      ],
    },
  }
  await fs.mkdir(path.dirname(DATA_PATH), { recursive: true })
  await fs.mkdir(path.dirname(CHART_PATH), { recursive: true })
  await fs.writeFile(DATA_PATH, `${JSON.stringify(data, null, 2)}\n`)
  await fs.writeFile(CHART_PATH, `${renderHarnessChart(data)}\n`)
  console.log(JSON.stringify({
    ok: allPassed,
    status: data.status,
    generatedAt: data.generatedAt,
    summary: data.summary,
    flowGraph: flowGraphBenchmark?.error ? { error: flowGraphBenchmark.error } : {
      indexMs: flowGraphBenchmark.indexMs,
      statusMs: flowGraphBenchmark.statusMs,
      queryMs: flowGraphBenchmark.queryMs,
      memoryBriefMs: flowGraphBenchmark.memoryBriefMs,
      memoryBriefChars: flowGraphBenchmark.memoryBriefChars,
      briefToSourceRatio: flowGraphBenchmark.briefToSourceRatio,
    },
    data: 'docs/data/harness-comparison.json',
    chart: 'docs/assets/charts/harness-comparison.svg',
  }, null, 2))
  if (!allPassed) process.exitCode = 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}
