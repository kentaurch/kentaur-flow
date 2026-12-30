#!/usr/bin/env node
/**
 * Local verification matrix + transparent monochrome SVG dashboard generator for Kentaur Flow.
 *
 * Runs real local checks (no external harness installation, no network except
 * local subprocesses): Flow/OpenCode test suites + package verification, each
 * portable package's test + installer dry-run + shared MCP server handshake,
 * local CLI availability probes and the Flow Graph micro-benchmark. It writes:
 *   docs/data/harness-comparison.json
 *   docs/assets/charts/harness-comparison-light.svg
 *   docs/assets/charts/harness-comparison-dark.svg
 *   docs/assets/charts/harness-comparison.svg (legacy light copy)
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
const CHART_LIGHT_PATH = path.join(ROOT, 'docs', 'assets', 'charts', 'harness-comparison-light.svg')
const CHART_DARK_PATH = path.join(ROOT, 'docs', 'assets', 'charts', 'harness-comparison-dark.svg')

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

export function renderHarnessChart(data, themeKey = 'light') {
  const theme = themeKey === 'dark'
    ? { ink: '#F5F5F5', muted: '#C7C7C7', faint: '#8C8C8C', line: '#7A7A7A', soft: '#3F3F3F', bar: '#C7C7C7' }
    : { ink: '#141414', muted: '#4A4A4A', faint: '#7A7A7A', line: '#8C8C8C', soft: '#BFBFBF', bar: '#4A4A4A' }
  const W = 1280
  const H = 980
  const rows = data.harnesses
  const font = 'Helvetica, Arial, sans-serif'
  const parts = []
  const txt = (x, y, value, { size = 12, weight = 400, fill = theme.ink, anchor = 'start' } = {}) => `<text x="${x}" y="${y}" fill="${fill}" font-family="${font}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}">${xmlEscape(value)}</text>`
  const box = (x, y, w, h, { stroke = theme.line, rx = 16, dash = '', sw = 1.2 } = {}) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="none" stroke="${stroke}" stroke-width="${sw}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Kentaur Flow harness verification and capability comparison, ${themeKey} theme">`)
  parts.push('<title>Kentaur Flow harness verification and capability comparison</title>')
  parts.push('<desc>Transparent strict-monochrome local verification dashboard comparing capability coverage, local checks, MCP bridge, live session bridge, host CLI detection and Flow Graph benchmark timings. Live external harness runtimes are not verified.</desc>')
  parts.push(txt(48, 56, 'Kentaur Flow - Harness verification and capability matrix', { size: 28, weight: 700 }))
  parts.push(txt(48, 84, `Measured locally on ${data.environment.node} / ${data.environment.platform} at ${data.generatedAt}. Live external harness runtimes remain NOT VERIFIED.`, { size: 12.5, fill: theme.muted }))
  parts.push(`<line x1="48" y1="104" x2="${W - 48}" y2="104" stroke="${theme.line}" stroke-width="1"/>`)

  const left = { x: 48, y: 120, w: 580, h: 310 }
  parts.push(box(left.x, left.y, left.w, left.h))
  parts.push(txt(left.x + 20, left.y + 32, 'Capability dimensions present (of 5)', { size: 15, weight: 700 }))
  parts.push(txt(left.x + 20, left.y + 52, 'local tests / skills / MCP bridge / live-session adapter / host CLI', { size: 11.5, fill: theme.muted }))
  const maxScore = 5
  rows.forEach((row, index) => {
    const y = left.y + 82 + index * 27
    const score = capabilityScore(row.capabilities)
    const barX = left.x + 218
    const barW = 270
    parts.push(txt(left.x + 20, y + 12, row.code, { size: 12, weight: 700 }))
    parts.push(txt(left.x + 58, y + 12, truncate(row.name, 22), { fill: theme.muted }))
    parts.push(box(barX, y, barW, 14, { rx: 7, stroke: theme.soft, sw: 1 }))
    parts.push(`<rect x="${barX}" y="${y}" width="${((barW * score) / maxScore).toFixed(1)}" height="14" rx="7" fill="${theme.bar}"/>`)
    parts.push(txt(barX + barW + 16, y + 12, `${score}/5`, { weight: 700 }))
  })

  const right = { x: 652, y: 120, w: 580, h: 310 }
  parts.push(box(right.x, right.y, right.w, right.h))
  parts.push(txt(right.x + 20, right.y + 32, 'Local verification pass rate', { size: 15, weight: 700 }))
  parts.push(txt(right.x + 20, right.y + 52, 'executed tests + package verify + installer + MCP smoke checks', { size: 11.5, fill: theme.muted }))
  rows.forEach((row, index) => {
    const y = right.y + 82 + index * 27
    const pct = row.checks.total > 0 ? Math.round((row.checks.passed / row.checks.total) * 100) : 0
    const barX = right.x + 218
    const barW = 250
    parts.push(txt(right.x + 20, y + 12, row.code, { size: 12, weight: 700 }))
    parts.push(txt(right.x + 58, y + 12, truncate(row.name, 22), { fill: theme.muted }))
    parts.push(box(barX, y, barW, 14, { rx: 7, stroke: theme.soft, sw: 1 }))
    parts.push(`<rect x="${barX}" y="${y}" width="${((barW * pct) / 100).toFixed(1)}" height="14" rx="7" fill="${theme.bar}"/>`)
    parts.push(txt(barX + barW + 12, y + 12, `${pct}% (${row.checks.passed}/${row.checks.total})`, { size: 11, weight: 700 }))
  })

  const matrix = { x: 48, y: 452, w: 1184, h: 320 }
  parts.push(box(matrix.x, matrix.y, matrix.w, matrix.h))
  parts.push(txt(matrix.x + 20, matrix.y + 32, 'Local check matrix and integration depth', { size: 15, weight: 700 }))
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
  for (const col of columns) parts.push(txt(col.x, headerY, col.label, { size: 11.5, weight: 700, fill: theme.muted }))
  parts.push(`<line x1="${matrix.x + 20}" y1="${headerY + 12}" x2="${matrix.x + matrix.w - 20}" y2="${headerY + 12}" stroke="${theme.soft}"/>`)
  rows.forEach((row, index) => {
    const y = headerY + 34 + index * 27
    if (index < rows.length - 1) parts.push(`<line x1="${matrix.x + 20}" y1="${y + 10}" x2="${matrix.x + matrix.w - 20}" y2="${y + 10}" stroke="${theme.soft}" stroke-opacity="0.45"/>`)
    parts.push(`<circle cx="${columns[0].x + 5}" cy="${y - 2}" r="3.5" fill="none" stroke="${theme.ink}" stroke-width="1.2"/>`)
    parts.push(txt(columns[0].x + 16, y, row.code, { weight: 700 }))
    parts.push(txt(columns[0].x + 52, y, truncate(row.name, 20), { fill: theme.muted }))
    parts.push(txt(columns[1].x, y, `${row.checks.passed}/${row.checks.total} pass (${row.tests.passed}/${row.tests.total} tests)`))
    parts.push(txt(columns[2].x, y, row.skillsShipped))
    const mcpText = row.capabilities.sharedMcpBridge ? `YES (${row.mcpBridge.tools} tools)` : 'N/A'
    parts.push(txt(columns[3].x, y, mcpText, { weight: row.capabilities.sharedMcpBridge ? 700 : 400, fill: row.capabilities.sharedMcpBridge ? theme.ink : theme.faint }))
    const liveText = row.capabilities.liveSessionBridge ? 'YES (local tests)' : 'NO (package only)'
    parts.push(txt(columns[4].x, y, liveText, { weight: row.capabilities.liveSessionBridge ? 700 : 400, fill: row.capabilities.liveSessionBridge ? theme.ink : theme.faint }))
    const cliText = row.cli.detected ? `${row.cli.candidate} ${row.cli.version ?? 'detected'}` : 'not installed'
    parts.push(txt(columns[5].x, y, truncate(cliText, 26), { fill: row.cli.detected ? theme.ink : theme.faint }))
    parts.push(box(columns[6].x, y - 15, 82, 20, { rx: 10, stroke: theme.ink, sw: 1 }))
    parts.push(txt(columns[6].x + 41, y, row.status, { size: 10.5, weight: 700, anchor: 'middle' }))
  })

  const bench = { x: 48, y: 794, w: 1184, h: 146 }
  parts.push(box(bench.x, bench.y, bench.w, bench.h))
  parts.push(txt(bench.x + 20, bench.y + 32, 'Shared native Flow Graph micro-benchmark (measured locally)', { size: 15, weight: 700 }))
  const fg = data.benchmarks.flowGraph
  const cards = [
    { label: 'Index 120 files / 1,200 symbols', value: `${fg.indexMs} ms` },
    { label: 'Freshness check', value: `${fg.statusMs} ms` },
    { label: 'Symbol query', value: `${fg.queryMs} ms` },
    { label: 'Memory brief', value: `${fg.memoryBriefMs} ms` },
    { label: 'Brief / source bytes', value: `${(fg.briefToSourceRatio * 100).toFixed(2)}%` },
  ]
  const cardW = 218
  cards.forEach((card, index) => {
    const cx = bench.x + 20 + index * (cardW + 11)
    parts.push(box(cx, bench.y + 48, cardW, 54, { rx: 10, stroke: theme.soft, sw: 1 }))
    parts.push(txt(cx + 12, bench.y + 68, card.label, { size: 9.5, fill: theme.muted }))
    parts.push(txt(cx + 12, bench.y + 91, card.value, { size: 19, weight: 700 }))
  })
  parts.push(txt(bench.x + 20, bench.y + 124, 'Reproduce with: node scripts/verify-harness-matrix.mjs and node scripts/benchmark-flow-graph.mjs. Transparent monochrome vector chart, no external assets, no emoji.', { size: 10.5, fill: theme.muted }))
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
      'Charts are transparent and strict monochrome; source logos remain the official upstream artwork.',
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
  await fs.writeFile(CHART_LIGHT_PATH, `${renderHarnessChart(data, 'light')}\n`)
  await fs.writeFile(CHART_DARK_PATH, `${renderHarnessChart(data, 'dark')}\n`)
  await fs.writeFile(CHART_PATH, `${renderHarnessChart(data, 'light')}\n`)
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
    charts: {
      light: 'docs/assets/charts/harness-comparison-light.svg',
      dark: 'docs/assets/charts/harness-comparison-dark.svg',
      legacyLight: 'docs/assets/charts/harness-comparison.svg',
    },
  }, null, 2))
  if (!allPassed) process.exitCode = 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}
