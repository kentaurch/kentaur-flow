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

import { SECRET_PATTERN_RULES } from '../opencode-kentaur-flow/src/secret-patterns.js'
import { checkOpenCodeSkills } from './generate-opencode-skills.mjs'
import { checkCordisPatch } from './build-cordis-patch.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

const SECRET_PATTERNS = SECRET_PATTERN_RULES.map((rule) => [rule.label, rule.pattern])
const FORBIDDEN_PATTERNS = [
  ['personal home absolute path', /\/home\/[A-Za-z0-9._-]+\//],
  ['var-lib absolute path', /\/var\/lib\/[A-Za-z0-9._-]+\//],
  ['session identifier', /\bsession-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/],
  ['legacy local-scope package name', /@local\/dsh-/],
]

const REQUIRED_PRESET_IDS = [
  'preset-kflow',
  'preset-orchestrator',
  'preset-designer',
  'preset-deep-scan-editor',
  'preset-wide-scan-editor',
  'preset-custodian',
  'preset-tester',
  'preset-egm',
  'preset-research',
]
const REQUIRED_SKILLS = [
  'dsh-agent-rules',
  'dsh-coordinator',
  'dsh-keeper',
  'dsh-delivery-contract',
  'dsh-designer',
  'dsh-deep-scan-editor',
  'dsh-researcher',
  'dsh-qa-egm',
  'dsh-leader',
  'dsh-taste',
  'dsh-tester',
  'dsh-ui-audit',
  'dsh-wide-scan-editor',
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
  for (const key of ['kflow-ops', 'session-bridge', 'flow-graph']) {
    check(`export ${key}`, typeof pkg.exports?.[`./${key}`] === 'string' && pkg.exports[`./${key}`].startsWith('./'), `missing ./${key}`)
  }
  check('installer', await fs.stat(path.join(ROOT, 'bin', 'install.mjs')).then(() => true, () => false), 'missing bin/install.mjs')
  check('uninstaller', await fs.stat(path.join(ROOT, 'bin', 'uninstall.mjs')).then(() => true, () => false), 'missing bin/uninstall.mjs')
  check('license file', await fs.stat(path.join(ROOT, 'LICENSE')).then(() => true, () => false), 'missing LICENSE')

  const patch = await fs.readFile(path.join(ROOT, 'cordis.patch.yml'), 'utf8')
  for (const id of [...REQUIRED_PRESET_IDS, 'dsh-kflow-ops', 'dsh-flow-graph', 'dsh-session-bridge']) {
    check(`row ${id}`, new RegExp(`^\\s*- id: ${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'm').test(patch), 'missing row in cordis.patch.yml')
  }
  check('ops row package export', patch.includes("name: 'dsh-kentaur-flow/kflow-ops'"), 'ops row must use dsh-kentaur-flow/kflow-ops')
  check('session bridge row export', patch.includes("name: 'dsh-kentaur-flow/session-bridge'"), 'session bridge row must use dsh-kentaur-flow/session-bridge')
  check('egm preset id', /id: preset-egm[\s\S]*?\n\s+id: egm\n/.test(patch), 'preset-egm must declare id egm')
  check('no legacy egr preset', !/preset-egr\b|\begr-readonly\b|id: egr\b/.test(patch), 'legacy egr/egr-readonly preset rows must be absent')
  check('native flow graph row', patch.includes("name: 'dsh-kentaur-flow/flow-graph'"), 'flow-graph row must use dsh-kentaur-flow/flow-graph')
  check('research preset id', /id: preset-research[\s\S]*?\n\s+id: research\n/.test(patch), 'preset-research must declare id research')
  check('research web tool only', (patch.match(/name: '@deepseek-ai\/dsh-tool-web'/g) ?? []).length === 1, 'only Research Mode may mount the web tool')
  check('research same-preset subagents', /id: preset-research[\s\S]*?agentPreset: research[\s\S]*?- research/.test(patch), 'Research Mode subagents must be restricted to research')
  const presetRows = [...patch.matchAll(/^    - id: (preset-[a-z0-9-]+)\s*$/gm)].map((match) => match.index)
  const presetBlock = (name) => {
    const token = `    - id: preset-${name}`
    const start = patch.indexOf(token)
    if (start < 0) return ''
    const end = presetRows.find((index) => index > start) ?? patch.length
    return patch.slice(start, end)
  }
  const deepEditor = presetBlock('deep-scan-editor')
  const wideEditor = presetBlock('wide-scan-editor')
  check('deep-scan-editor preset id/name', /^        id: deep-scan-editor\s*$/m.test(deepEditor) && /^        name: Deep Scan Editor Agent\s*$/m.test(deepEditor), 'deep-scan-editor preset must declare id and name')
  check('wide-scan-editor preset id/name', /^        id: wide-scan-editor\s*$/m.test(wideEditor) && /^        name: Wide Scan Editor Agent\s*$/m.test(wideEditor), 'wide-scan-editor preset must declare id and name')
  check('deep scan standard mode toolset', deepEditor.includes("@deepseek-ai/dsh-tool-bash") && deepEditor.includes("@deepseek-ai/dsh-tool-fs") && deepEditor.includes('agentPreset: deep-scan-editor') && deepEditor.includes('- deep-scan-editor') && !deepEditor.includes('dsh-tool-executor-ptc') && !deepEditor.includes('dsh-tool-web'), 'Deep Scan Editor must use Standard Mode tools, same-role subagents, and no web/PTC executor')
  check('wide scan ptc mode toolset', wideEditor.includes("@deepseek-ai/dsh-tool-bash") && wideEditor.includes("@deepseek-ai/dsh-tool-fs") && wideEditor.includes("@deepseek-ai/dsh-tool-executor-ptc") && wideEditor.includes('agentPreset: wide-scan-editor') && wideEditor.includes('- wide-scan-editor') && !wideEditor.includes('dsh-tool-web'), 'Wide Scan Editor must use PTC Mode tools, same-role subagents, and no web tool')
  check('editor modes skill', await fs.stat(path.join(ROOT, 'skills', 'dsh-delivery-contract', 'references', 'editor-modes.md')).then(() => true, () => false), 'missing Standard/PTC editor-modes reference')
  check('flow graph env docs', patch.includes('DSH_FLOW_GRAPH_DIR') && patch.includes('DSH_FLOW_KEEPER_DIR'), 'native engine env variables must be documented')
  check('no hidden reviewer references', !/egm[_-]reviewer|egr[_-]reviewer/iu.test(patch), 'reviewer tooling references must be absent from the patch')
  check('kflow preset id/name', /id: preset-kflow[\s\S]*?\n\s+id: kflow\n/.test(patch) && /id: preset-kflow[\s\S]*?\n\s+name: KFlow Mode\n/.test(patch), 'preset-kflow must declare id kflow and name KFlow Mode')
  check('no legacy preset ids', !/preset-evaluator|preset-user-tester|preset-internet-mode|\n\s+id: evaluator\n|\n\s+id: user-tester\n|\n\s+id: internet-mode\n/.test(patch), 'legacy evaluator/user-tester/internet-mode preset ids must be absent')
  check('tester subagent preset', /id: preset-tester[\s\S]*?\n\s+id: tester\n\s+name: Tester\n/.test(patch) && patch.includes('toolName: tester') && patch.includes('agentPreset: tester'), 'Tester must be a QA subagent preset/tool')
  check('keeper role in custodian preset', /id: preset-custodian[\s\S]*?\n\s+name: Custodian Mode\n[\s\S]*?Keeper Agent/.test(patch), 'Custodian Mode preset role must be Keeper Agent')
  check('leader-only model authority', patch.includes('Only Leader asks') && patch.includes('approvalRef') && patch.includes('Coordinator applies'), 'cordis must document Leader model questions and Coordinator application')
  check('session naming convention', patch.includes('(Harness Code) - (Project Code): (Role)'), 'cordis must document role-session naming convention')
  let registryCodes = []
  try {
    const reg = JSON.parse(await fs.readFile(path.join(ROOT, 'capabilities', 'harnesses.json'), 'utf8'))
    registryCodes = Object.values(reg.harnesses ?? {}).map((h) => h.code).sort()
  } catch {
    registryCodes = []
  }
  check('capability registry codes', JSON.stringify(registryCodes) === JSON.stringify(['CDX', 'CLC', 'DSH', 'OPD']), 'capabilities/harnesses.json must declare DSH/OPD/CLC/CDX')
  const bridgeSource = (await Promise.all([
    'tools.js', 'tool-shared.js', 'bridge-context.js', 'tools-discovery.js', 'tools-messaging.js',
  ].map((name) => fs.readFile(path.join(ROOT, 'session-bridge', name), 'utf8')))).join('\n')
  check('cross-harness bridge tools', bridgeSource.includes("'session_bridge_harnesses'") && bridgeSource.includes('createExternalAdapters') && bridgeSource.includes('autoCreatedSessions'), 'session bridge must expose harness listing, adapters and auto-created session tracking')
  check('configurable guard port', patch.includes('KENTAUR_FLOW_GUARD_PORT'), 'guard port must be configurable by environment')
  check('configurable Playwright CLI', patch.includes('DSH_PLAYWRIGHT_MCP_CLI'), 'Playwright MCP command must be configurable')

  for (const file of ['plugin/index.js', 'plugin/playwright-guard.js', 'session-bridge/index.js', 'session-bridge/tools.js', 'session-bridge/naming.js', 'session-bridge/harnesses.js', 'session-bridge/tool-shared.js', 'session-bridge/bridge-context.js', 'session-bridge/tools-discovery.js', 'session-bridge/tools-messaging.js', 'plugin/constants.js', 'plugin/runtime.js', 'plugin/guards.js', 'plugin/rulebook.js', 'plugin/approvals.js', 'plugin/ledger.js', 'plugin/tools-run.js', 'plugin/tools-rulebook.js', 'plugin/tools-playwright.js', 'capabilities/harnesses.json', 'flow-graph/index.js', 'flow-graph/engine.js', 'cordis.patch.template.yml', 'prompts/kflow.md', 'scripts/build-cordis-patch.mjs', 'scripts/generate-opencode-skills.mjs']) {
    check(`module ${file}`, await fs.stat(path.join(ROOT, file)).then(() => true, () => false), 'missing')
  }
  check('compat patch removed', !(await fs.stat(path.join(ROOT, 'compat', 'apply-dsh-egm-compat.mjs')).then(() => true, () => false)), 'compat patch must be removed')
  const flowIndex = await fs.readFile(path.join(ROOT, 'flow-graph', 'index.js'), 'utf8')
  const flowEngine = await fs.readFile(path.join(ROOT, 'opencode-kentaur-flow', 'src', 'engine.js'), 'utf8')
  check('native flow graph tools', ['flow_graph_index', 'flow_graph_query', 'flow_graph_node', 'flow_graph_neighbors', 'flow_graph_path', 'flow_graph_summary', 'flow_memory_brief', 'flow_keeper_add', 'flow_keeper_search', 'flow_keeper_get'].every((name) => flowIndex.includes(`name: '${name}'`)), 'missing native Flow Graph/Keeper tool definition')
  check('keeper role access', flowIndex.includes("'research'") && flowIndex.includes("'custodian'") && flowIndex.includes("'deep-scan-editor'") && flowIndex.includes("'wide-scan-editor'"), 'flow_keeper_add must allow Research Mode, Keeper Agent and both Editors')
  check('flow graph editor presets', flowIndex.includes("EDITOR_PRESETS = Object.freeze(['deep-scan-editor', 'wide-scan-editor'])"), 'flow_graph_index must be limited to both Editor presets')
  check('research record kind', flowIndex.includes("'research'") && flowEngine.includes("'research'"), 'Keeper research kind missing')
  check('native flow graph engine', flowEngine.includes('parseSourceFile') && flowEngine.includes('indexWorkspace') && flowEngine.includes('addKeeperRecord'), 'native Flow Graph/Keeper engine exports missing')
  check('native flow graph no external runtime', !/GRAPHIFY|graphify/i.test(flowEngine), 'native engine must not depend on Graphify')

  const generatedSkills = await checkOpenCodeSkills()
  check('opencode skills generated', generatedSkills.problems.length === 0, generatedSkills.problems.join('; '))
  const generatedPatch = await checkCordisPatch()
  check('cordis patch generated from prompts', generatedPatch.ok === true, generatedPatch.reason)

  const skillDirs = (await fs.readdir(path.join(ROOT, 'skills'), { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
  check('thirteen skills', JSON.stringify(skillDirs) === JSON.stringify([...REQUIRED_SKILLS].sort()), `found ${skillDirs.join(', ')}`)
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

  const readmePath = path.join(ROOT, 'README.md')
  const readme = await fs.readFile(readmePath, 'utf8')
  check('README title', /^# Kentaur Flow\s*$/m.test(readme), 'README H1 must be Kentaur Flow')
  check('README flowchart', /```mermaid\b/.test(readme), 'README must include a Mermaid flowchart')
  check('README native graph', readme.includes('flow_graph_index') && readme.includes('flow_keeper_add'), 'README must document native Flow Graph/Keeper tools')
  check('README AI Studio repo', readme.includes('https://github.com/kentaurch/kentaur-ai-studio'), 'README must link kentaur-ai-studio repository')
  check('README OpenCode plugin location', readme.includes('https://github.com/kentaurch/kentaur-flow/tree/main/opencode-kentaur-flow'), 'README must link opencode-kentaur-flow inside kentaur-flow repository')
  check('README no separate OpenCode repo link', !readme.includes('github.com/kentaurch/opencode-kentaur-flow'), 'README must not link a separate opencode-kentaur-flow repository')
  check('README roles', readme.includes('Leader') && readme.includes('Keeper Agent') && readme.includes('Tester') && readme.includes('Research Mode') && readme.includes('Researcher') && readme.includes('Deep Scan Editor') && readme.includes('Wide Scan Editor') && readme.includes('Standard Mode') && readme.includes('PTC Mode'), 'README must document Leader, Keeper Agent/Tester, Researcher/Research Mode and both Editor modes')
  check('README no legacy role/preset names', !readme.includes('kentaur-editor') && !readme.includes('kentaur-reviewer') && !readme.includes('kentaur-custodian') && !readme.includes('dsh-editor-implementer') && !readme.includes('`evaluator`') && !readme.includes('`user-tester`') && !readme.includes('`internet-mode`'), 'README still references legacy role/preset names')
  check('README cross-harness', readme.includes('GUI') && readme.includes('CLI') && readme.includes('Claude Code') && readme.includes('Codex'), 'README must document cross-harness support and badges')
  for (const client of ['DeepSeek Harness', 'Claude Code', 'ChatGPT', 'OpenCode', 'Goose', 'Cline']) {
    check(`README install ${client}`, readme.toLowerCase().includes(client.toLowerCase()), `README missing install guidance for ${client}`)
  }
  check('README no legacy preset name', !readme.includes('egr-readonly') && !/\|\s*`egr`\s*\|/.test(readme), 'README still advertises legacy egr/egr-readonly naming')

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
    if (/egm[_-]reviewer|egr[_-]reviewer/iu.test(text)) problems.push(`removed hidden reviewer reference found in ${path.relative(ROOT, file)}`)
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
