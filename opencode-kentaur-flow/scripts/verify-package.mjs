#!/usr/bin/env node
/**
 * Offline package validator for opencode-kentaur-flow.
 * Checks package metadata, required modules/skills/docs, and scans for secrets
 * and personal host paths. No live OpenCode state or credentials are used.
 */

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { SECRET_PATTERN_RULES } from '../src/secret-patterns.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const SECRET_PATTERNS = SECRET_PATTERN_RULES.map((rule) => [rule.label, rule.pattern])
const FORBIDDEN_PATTERNS = [
  ['personal home absolute path', /\/home\/[A-Za-z0-9._-]+\//],
  ['var-lib absolute path', /\/var\/lib\/[A-Za-z0-9._-]+\//],
  ['session identifier', /\bsession-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/],
]
const REQUIRED_SKILLS = [
  'dsh-agent-rules', 'dsh-coordinator', 'dsh-keeper', 'dsh-delivery-contract',
  'dsh-deep-scan-editor', 'dsh-designer', 'dsh-researcher', 'dsh-qa-egm',
  'dsh-leader', 'dsh-pentester', 'dsh-trainer', 'dsh-taste', 'dsh-tester', 'dsh-ui-audit', 'dsh-wide-scan-editor',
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
  check('package metadata', pkg.name === 'opencode-kentaur-flow' && pkg.license === 'MIT' && pkg.type === 'module', 'expected opencode-kentaur-flow, MIT, module')
  check('server export', pkg.exports?.['.'] === './src/index.js', 'missing server export')
  check('runtime dependency free', !pkg.dependencies || Object.keys(pkg.dependencies).length === 0, 'unexpected runtime dependencies')
  for (const file of ['src/index.js', 'src/engine.js', 'src/rulebook.js', 'src/secret-patterns.js', 'src/training.js', 'LICENSE', 'README.md', 'THIRD_PARTY_NOTICES.md', 'scripts/verify-opencode-load.mjs']) {
    check(`file ${file}`, await fs.stat(path.join(ROOT, file)).then(() => true, () => false), 'missing')
  }
  const license = await fs.readFile(path.join(ROOT, 'LICENSE'), 'utf8')
  check('MIT license text', license.startsWith('MIT License'), 'LICENSE must start with MIT License')

  for (const name of REQUIRED_SKILLS) {
    const skillFile = path.join(ROOT, 'skills', name, 'SKILL.md')
    try {
      const text = await fs.readFile(skillFile, 'utf8')
      check(`skill ${name}`, text.startsWith('---\n') && text.includes(`name: ${name}`) && text.includes('OpenCode adapter:'), 'missing frontmatter/name/adapter note')
    } catch {
      check(`skill ${name}`, false, 'missing SKILL.md')
    }
  }

  const readme = await fs.readFile(path.join(ROOT, 'README.md'), 'utf8')
  check('README OpenCode Desktop', readme.includes('OpenCode Desktop') && readme.includes('kentaur_flow_'), 'README must document Desktop and tool namespace')
  check('README install config', readme.includes('opencode.jsonc') && readme.includes('"plugins"'), 'README missing plugin config')
  check('README scope limits', readme.includes('Not ported') && readme.includes('Research Mode') && readme.includes('Researcher'), 'README must state ported scope/limits and Researcher')
  check('README Keeper Agent', readme.includes('Keeper Agent') && readme.includes('kentaur_flow_keeper_add'), 'README must document Keeper Agent and keeper tools')
  check('README editor modes', readme.includes('Deep Scan Editor') && readme.includes('Wide Scan Editor') && readme.includes('Standard Mode') && readme.includes('PTC Mode'), 'README must document Deep Scan (Standard Mode) and Wide Scan (PTC Mode) editors')
  check('README roles', readme.includes('Leader') && readme.includes('Keeper Agent') && readme.includes('Tester') && readme.includes('Researcher') && readme.includes('Research Mode') && readme.includes('Pentester') && readme.includes('Cybersecurity Mode') && readme.includes('Trainer') && readme.includes('Teaching Mode'), 'README missing renamed roles')
  check('README no legacy roles', !readme.includes('kentaur-editor') && !readme.includes('kentaur-reviewer') && !readme.includes('kentaur-custodian') && !readme.includes('dsh-editor-implementer') && !readme.includes('Internet Mode') && !/sole internet/i.test(readme), 'README still references legacy names')
  check('README shared internet', readme.includes('Only **Leader** and **Researcher**'), 'README must document Leader+Researcher internet boundary')
  check('README model policy', readme.includes('auto/manual') && readme.includes('Tiered default-deny model policy') && readme.includes('opencode-go/beam-contributor') && readme.includes('Western commercial vendors') && readme.includes('opencode-zen-free') && readme.includes('three fresh UI cards') && readme.includes('$100') && readme.includes('$60') && readme.includes('model-budget-ledger.json') && readme.includes('model-discovery-proposals.json') && readme.includes('model-approval-ledger.json') && readme.includes('llm/stream') && readme.includes('model-routing-audit.jsonl'), 'README must document tiered default-deny allowlist, western/excluded routes, budget/discovery, Leader-only hard-task triple approval/ledger/stream guard and audit')
  check('README human interface', readme.includes('sole-Leader human interface') && readme.includes('ask_user_question') && readme.includes('DECISION REQUEST') && readme.includes('Leader-session-only approval'), 'README must document sole-Leader human interface, question-tool denial and DECISION REQUEST routing')

  const source = await fs.readFile(path.join(ROOT, 'src', 'index.js'), 'utf8')
  check('README startup workflow', readme.includes('auto-detects') && readme.includes('workspace') && readme.includes('Leader title') && readme.includes('workspace-grouped') && readme.includes('quarantine') && readme.includes('brainstorm'), 'README must document workspace startup, Leader title, workspace grouping limits, role verification/quarantine limits and brainstorm order')
  check('leader startup prompt', source.includes('automatically use the current session workspace') && source.includes('(Harness Code) - (Project Code): Leader') && source.includes('workspace-grouped') && source.includes('quarantine') && source.includes('brainstorm'), 'Leader role prompt must document automatic workspace startup, Leader title, workspace grouping limits, quarantine limits and brainstorm approval order')
  check('native tools registered', ['preflight', 'graph_index', 'graph_query', 'memory_brief', 'keeper_add', 'keeper_search', 'keeper_get', 'rulebook_add', 'qa_evidence_write', 'session_send', 'trainer_lesson_search', 'trainer_lesson_add', 'trainer_proposal_create', 'trainer_proposal_approve'].every((name) => source.includes(`'${name}'`)), 'missing tool definition')
  check('role agents defined', ['kentaur-leader', 'kentaur-coordinator', 'kentaur-designer', 'kentaur-deep-scan-editor', 'kentaur-wide-scan-editor', 'kentaur-researcher', 'kentaur-egm', 'kentaur-keeper', 'kentaur-tester', 'kentaur-pentester', 'kentaur-trainer'].every((id) => source.includes(`'${id}'`)), 'missing role agent')
  check('no legacy role agents', !source.includes("'kentaur-reviewer'") && !source.includes("'kentaur-custodian'") && !source.includes("'kentaur-editor'") && !source.includes("'kentaur-ptc'"), 'legacy role agents still registered')
  check('editor roles include modes', source.includes('kentaur-deep-scan-editor') && source.includes('kentaur-wide-scan-editor') && source.includes('Standard Mode') && source.includes('PTC Mode'), 'missing Standard/PTC editor modes')
  check('editor graph/keeper permissions', source.includes("const EDITOR_AGENTS = ['kentaur-deep-scan-editor', 'kentaur-wide-scan-editor']") && source.includes("const KEEPER_WRITE_AGENTS = ['kentaur-researcher', 'kentaur-keeper', 'kentaur-deep-scan-editor', 'kentaur-wide-scan-editor']"), 'editor permissions must cover both editors only')
  check('tester subagent role', source.includes("id: 'kentaur-tester'") && source.includes("mode: 'subagent'") && source.includes("resource: 'kentaur-tester'"), 'Tester subagent role missing')
  check('leader role id', source.includes("id: 'kentaur-leader'") && source.includes("id: 'kentaur-keeper'") && source.includes("id: 'kentaur-researcher'"), 'legacy/renamed role ids missing')
  check('internet permission boundary', source.includes("INTERNET_ONLY_ACTIONS = Object.freeze(['websearch', 'webfetch', 'browser'])") && source.includes("const INTERNET_MODE_AGENTS = ['kentaur-researcher', 'kentaur-leader']") && source.includes('internetActionRefusal') && source.includes("ctx.permission.hook('evaluate'"), 'missing strict Researcher+Leader permission hook')
  check('optional Playwright MCP', source.includes('options.playwrightMcp') && source.includes("editor.set('playwright', config)"), 'missing optional Playwright MCP registration')
  check('human question authority', source.includes("HUMAN_QUESTION_ACTIONS = Object.freeze(['question', 'ask_user_question'])") && source.includes('Only Leader (kentaur-leader) may call') && source.includes("action: 'ask_user_question', resource: '*', effect: 'deny'") && source.includes('DECISION REQUEST'), 'missing sole-Leader question-tool guard/denial rules')
  check('model routing prompt policy', source.includes('owner-approved eastern/open-weight allowlisted task-fit models') && source.includes('opencode-zen-free') && source.includes('triple UI approval') && source.includes('taskId') && source.includes('Tiered default-deny allowlist') && source.includes('Coordinator cannot request/approve exceptions') && source.includes('single-use 30-minute grant') && source.includes('$100') && source.includes('$60'), 'missing tiered default-deny model policy, eastern/western rules, budget thresholds and Leader-only hard-task triple approval in role prompts')

  const files = await walk(ROOT, new Set(['.git', 'node_modules']))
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
    const removedLeaderPattern = new RegExp('egm[_-]' + 'reviewer|kentaur-egm-' + 'reviewer', 'iu')
    if (removedLeaderPattern.test(text)) {
      problems.push(`removed hidden reviewer reference found in ${path.relative(ROOT, file)}`)
    }
  }
  passes.push(`scanned ${scanned} text files for secrets and personal host paths`)
  return { passes, problems, filesScanned: scanned }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = await verifyPackage()
  console.log('opencode-kentaur-flow package verification')
  for (const pass of result.passes) console.log(`  PASS  ${pass}`)
  for (const problem of result.problems) console.log(`  FAIL  ${problem}`)
  console.log(`\nchecks: ${result.passes.length + result.problems.length} passed: ${result.passes.length} failed: ${result.problems.length}`)
  if (result.problems.length > 0) process.exit(1)
}
