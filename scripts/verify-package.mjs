#!/usr/bin/env node
/**
 * Offline package validator for dsh-kentaur-flow.
 * Checks structure, required preset/plugin rows, skill budget, wrapper,
 * blank rulebook templates, and absence of secrets/personal host paths.
 */

import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

const SECRET_PATTERNS = [
  ['github classic token', /\bghp_[A-Za-z0-9]{20,}/],
  ['github fine-grained token', /\bgithub_pat_[A-Za-z0-9_]{20,}/],
  ['openai-shaped key', /\bsk-[A-Za-z0-9_-]{16,}/],
  ['aws access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}/],
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['jwt-like token', /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/],
  ['bearer token assignment', /\bBearer\s+[A-Za-z0-9_\-.]{20,}/],
  ['credential assignment', /\b(?:api[_-]?key|secret|password|passwd|token)\s*[:=]\s*["']?[A-Za-z0-9_\-/.+=]{20,}/i],
]
const FORBIDDEN_PATTERNS = [
  ['personal home absolute path', /\/home\/[A-Za-z0-9._-]+\//],
  ['var-lib absolute path', /\/var\/lib\/[A-Za-z0-9._-]+\//],
  ['session identifier', /\bsession-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/],
  ['legacy local-scope package name', /@local\/dsh-/],
]

const REQUIRED_PRESET_IDS = [
  'preset-evaluator',
  'preset-orchestrator',
  'preset-designer',
  'preset-custodian',
  'preset-user-tester',
  'preset-egr',
  'preset-egr-readonly',
]
const REQUIRED_SKILLS = [
  'dsh-agent-rules',
  'dsh-coordinator',
  'dsh-custodian',
  'dsh-delivery-contract',
  'dsh-designer',
  'dsh-editor-implementer',
  'dsh-qa-egm',
  'dsh-reviewer',
  'dsh-taste',
  'dsh-ui-audit',
]

async function walk(dir, skip = new Set()) {
  const files = []
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) files.push(...await walk(full, skip))
    else if (entry.isFile()) files.push(full)
  }
  return files
}

export async function verifyPackage() {
  const problems = []
  const passes = []
  const check = (label, condition, detail) => {
    if (condition) passes.push(label)
    else problems.push(`${label}: ${detail}`)
  }

  let pkg
  try {
    pkg = JSON.parse(await fs.readFile(path.join(ROOT, 'package.json'), 'utf8'))
  } catch (error) {
    return { passes, problems: [`package.json unreadable: ${error.message}`] }
  }
  check('package metadata', pkg.name === 'dsh-kentaur-flow' && pkg.license === 'MIT' && pkg.dsh?.bundle?.patch === './cordis.patch.yml', 'expected dsh-kentaur-flow, MIT, bundle patch')
  for (const key of ['evaluator-ops', 'session-bridge']) {
    check(`export ${key}`, typeof pkg.exports?.[`./${key}`] === 'string' && pkg.exports[`./${key}`].startsWith('./'), `missing ./${key}`)
  }
  check('installer', await fs.stat(path.join(ROOT, 'bin', 'install.mjs')).then(() => true, () => false), 'missing bin/install.mjs')
  check('uninstaller', await fs.stat(path.join(ROOT, 'bin', 'uninstall.mjs')).then(() => true, () => false), 'missing bin/uninstall.mjs')
  check('license file', await fs.stat(path.join(ROOT, 'LICENSE')).then(() => true, () => false), 'missing LICENSE')

  const patch = await fs.readFile(path.join(ROOT, 'cordis.patch.yml'), 'utf8')
  for (const id of [...REQUIRED_PRESET_IDS, 'dsh-evaluator-ops', 'dsh-session-bridge']) {
    check(`row ${id}`, new RegExp(`^\\s*- id: ${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'm').test(patch), 'missing row in cordis.patch.yml')
  }
  check('ops row package export', patch.includes("name: 'dsh-kentaur-flow/evaluator-ops'"), 'ops row must use dsh-kentaur-flow/evaluator-ops')
  check('session bridge row export', patch.includes("name: 'dsh-kentaur-flow/session-bridge'"), 'session bridge row must use dsh-kentaur-flow/session-bridge')
  check('egr read-only applyPatch false', /id: preset-egr-readonly[\s\S]*?applyPatch: false/.test(patch), 'egr-readonly must disable applyPatch')
  check('configurable guard port', patch.includes('KENTAUR_FLOW_GUARD_PORT'), 'guard port must be configurable by environment')
  check('configurable Playwright CLI', patch.includes('DSH_PLAYWRIGHT_MCP_CLI'), 'Playwright MCP command must be configurable')

  for (const file of ['plugin/index.js', 'plugin/playwright-guard.js', 'session-bridge/index.js', 'session-bridge/tools.js', 'compat/apply-dsh-egm-compat.mjs']) {
    check(`module ${file}`, await fs.stat(path.join(ROOT, file)).then(() => true, () => false), 'missing')
  }

  const skillDirs = (await fs.readdir(path.join(ROOT, 'skills'), { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
  check('ten skills', JSON.stringify(skillDirs) === JSON.stringify([...REQUIRED_SKILLS].sort()), `found ${skillDirs.join(', ')}`)
  for (const name of REQUIRED_SKILLS) {
    const skillFile = path.join(ROOT, 'skills', name, 'SKILL.md')
    try {
      const text = await fs.readFile(skillFile, 'utf8')
      check(`skill ${name} size`, Buffer.byteLength(text) <= 8192, `${Buffer.byteLength(text)} bytes`)
      check(`skill ${name} frontmatter`, text.startsWith('---\n') && text.includes(`name: ${name}`), 'missing frontmatter/name')
    } catch {
      check(`skill ${name}`, false, 'missing SKILL.md')
    }
  }

  const rulebookNames = (await fs.readdir(path.join(ROOT, 'rulebook'))).sort()
  check('blank rulebook templates', JSON.stringify(rulebookNames) === JSON.stringify(['agent-rules.md', 'taste.md']), `found ${rulebookNames.join(', ')}`)
  for (const name of rulebookNames) {
    const text = await fs.readFile(path.join(ROOT, 'rulebook', name), 'utf8')
    check(`blank rulebook ${name}`, !/\[[TA]-\d{4}\]/.test(text) && text.trim() !== '', 'must be a non-empty template without recorded rule IDs')
  }

  const wrapper = path.join(ROOT, 'bin', 'graphify-code-only')
  const wrapperStat = await fs.stat(wrapper).catch(() => null)
  check('graphify wrapper executable', wrapperStat !== null && (wrapperStat.mode & 0o111) !== 0, 'missing or not executable')
  if (wrapperStat) {
    const text = await fs.readFile(wrapper, 'utf8')
    check('graphify wrapper code-only enforcement', text.includes('--code-only') && text.includes('KENTAUR_GRAPHIFY_BIN'), 'wrapper missing enforcement hook')
  }

  const files = await walk(ROOT, new Set(['.git', 'node_modules', 'graphify-out']))
  let scanned = 0
  for (const file of files) {
    if (file === fileURLToPath(import.meta.url)) continue
    let text
    try {
      text = await fs.readFile(file, 'utf8')
    } catch {
      continue
    }
    scanned += 1
    for (const [label, pattern] of [...SECRET_PATTERNS, ...FORBIDDEN_PATTERNS]) {
      if (pattern.test(text)) problems.push(`${label} found in ${path.relative(ROOT, file)}`)
    }
  }
  passes.push(`scanned ${scanned} text files for secrets and personal host paths`)
  return { passes, problems, filesScanned: scanned }
}

if (import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const result = await verifyPackage()
  console.log('dsh-kentaur-flow package verification')
  for (const pass of result.passes) console.log(`  PASS  ${pass}`)
  for (const problem of result.problems) console.log(`  FAIL  ${problem}`)
  console.log(`\nchecks: ${result.passes.length + result.problems.length} passed: ${result.passes.length} failed: ${result.problems.length}`)
  if (result.problems.length > 0) process.exit(1)
}
