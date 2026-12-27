/**
 * Evaluator operations: role preflight, AI Studio gate, durable run ledger,
 * and universal Taste/Agent rulebook for DSH.
 *
 * Host-scoped plugin shipped by the Evaluator Mode bundle:
 *
 *   evaluator_preflight      lock a read-only role to DSH `read-only` and report boundary.
 *   designer_preflight       verify Designer Mode + DSH AI Studio tools/targets.
 *   evaluator_run_*          durable run ledger (init, gate_set, fix_round,
 *                            finalize, show). gate_set/init support model-typed
 *                            evidence, Host-captured commands, expected exit
 *                            codes and UI-approved WAIVED gates.
 *   rulebook_read/search     read the universal Taste/Agent rules (all sessions).
 *   rulebook_add/update      Custodian Mode-only edits to the rulebook store.
 *   qa_evidence_write        QA/EGM + User Tester report writes under one QA evidence folder.
 *   playwright_target_approve live human-approved Playwright target origin (in-memory allowlist).
 *
 * The ledger is append-oriented JSON under `<DSH_HOME>/evaluator-runs/<run-id>/`
 * (mode 0700/0600). The rulebook is `<DSH_HOME>/rulebook/{taste,agent-rules}.md`
 * (mode 0700 dir / 0600 files) and is injected into every session's system
 * prompt regardless of preset. Evidence/rules are rejected when a secret-shaped
 * literal is detected; redact values as `[REDACTED]` before recording.
 */

import { createHash } from 'node:crypto'
import { constants as fsConstants, promises as fs, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  PLAYWRIGHT_GUARD_PROXY_HOST,
  PLAYWRIGHT_GUARD_PROXY_PORT,
  PlaywrightGuardError,
  assertTargetApprovable,
  createPlaywrightGuardState,
  createPlaywrightProxyServer,
  normalizeApprovedTarget,
} from './playwright-guard.js'

export const name = 'dsh-evaluator-ops'
export const inject = ['tools', 'systemPrompt']

const GATES = Object.freeze(['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G_BUDGET', 'GN'])
const STATUSES = Object.freeze(['PASS', 'FAIL', 'BLOCKED', 'N/A', 'WAIVED'])
const VERDICTS = Object.freeze(['PASS', 'FAIL', 'BLOCKED'])
const REQUIRED_FINAL_GATES = Object.freeze(['G1', 'G2', 'G3', 'G4', 'G5', 'G_BUDGET', 'GN'])
const READ_ONLY_ROLES = Object.freeze(['evaluator', 'orchestrator', 'designer', 'custodian', 'egr', 'egr-readonly', 'user-tester'])
/** Dedicated role presets whose new sessions are locked read-only at creation. */
export const START_LOCKED_PRESETS = Object.freeze(['evaluator', 'orchestrator', 'designer', 'custodian', 'egr', 'egr-readonly', 'user-tester'])
/** QA/EGM presets allowed to use the mounted Playwright browser tools. */
export const QA_BROWSER_PRESETS = Object.freeze(['egr', 'user-tester'])
/** Namespaced prefix of the Playwright MCP tools mounted only in QA presets. */
export const PLAYWRIGHT_TOOL_PREFIX = 'mcp__playwright__'
/** Playwright tools denied in QA presets (arbitrary code or host file access). */
export const PLAYWRIGHT_DENIED_TOOLS = Object.freeze([
  'mcp__playwright__browser_run_code_unsafe',
  'mcp__playwright__browser_file_upload',
  'mcp__playwright__browser_drop',
  'mcp__playwright__browser_evaluate',
])
/** Global CLI delegation tools that must stay out of no-delegation role presets. */
export const EXTERNAL_SUBAGENT_TOOLS = Object.freeze([
  'subagent_claude_code',
  'subagent_codex',
  'subagent_commandcode_review',
])
/** Evaluator-mode role presets that must not expose external CLI delegation tools. */
export const EXTERNAL_SUBAGENT_DENIED_PRESETS = Object.freeze([
  'evaluator',
  'orchestrator',
  'designer',
  'custodian',
  'egr',
  'egr-readonly',
  'user-tester',
])
const QA_EVIDENCE_PRESETS = Object.freeze(['egr', 'user-tester'])
/** Graphify command name registered by the profile's pinned dsh-graphify plugin. */
export const GRAPHIFY_COMMAND_NAME = 'graphify'
/** The only role preset allowed to build or refresh the Graphify graph. */
export const GRAPHIFY_EDITOR_PRESET = 'ptc'
/** Compact-mode Graphify query tools mounted globally by dsh-graphify (graphify_ prefix). */
export const GRAPHIFY_QUERY_TOOLS = Object.freeze([
  'graphify_query_graph',
  'graphify_get_node',
  'graphify_get_neighbors',
  'graphify_shortest_path',
  'graphify_status',
  'graphify_project_resource',
])
const MAX_QA_EVIDENCE_FILENAME = 300
const MAX_QA_EVIDENCE_BYTES = 524288
const QA_EVIDENCE_FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9._@-]*(?:\/[A-Za-z0-9][A-Za-z0-9._@-]*)*$/u
const RULEBOOK_FILES = Object.freeze(['taste', 'agent-rules'])
const MAX_RUN_ID = 81
const MAX_EVIDENCE_OUTPUT = 64000
const MAX_EVIDENCE_ITEMS = 20
const MAX_EXPECTED_EXIT_CODES = 20
const MAX_WAIVER_REASON = 4000
const MAX_REMAINING_RISK = 4000
const MAX_FIX_ROUNDS = 3
const MAX_RULEBOOK_PROMPT_CHARS = 24000
const RUN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/

const SECRET_PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{16,}/,
  /\bghp_[A-Za-z0-9]{20,}/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/,
  /\bBearer\s+[A-Za-z0-9_\-.]{20,}/,
  /\buser_[A-Za-z0-9]{20,}\b/,
  /\boc_sk_[A-Za-z0-9_-]{16,}/,
  /\b(?:api[_-]?key|secret|password|passwd|token)\s*[:=]\s*["']?[A-Za-z0-9_\-/.+=]{16,}/i,
]

/** Raised for invalid or refused tool input; reported as a normal tool failure. */
export class ToolInputError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ToolInputError'
  }
}

/** All tool names owned by this plugin. */
export const TOOL_NAMES = Object.freeze([
  'evaluator_preflight',
  'designer_preflight',
  'egm_reviewer_retire',
  'evaluator_run_init',
  'evaluator_gate_set',
  'evaluator_fix_round',
  'evaluator_run_finalize',
  'evaluator_run_show',
  'rulebook_read',
  'rulebook_search',
  'rulebook_add',
  'rulebook_update',
  'qa_evidence_write',
  'playwright_target_approve',
])

/** In-memory approved Playwright target origins; empty fails closed. */
const playwrightTargetState = createPlaywrightGuardState()
const PLAYWRIGHT_TARGET_APPROVER_PRESETS = Object.freeze(['egr', 'evaluator'])

/** Test helper: clear all in-memory approved Playwright targets. */
export function resetPlaywrightTargetsForTests() {
  playwrightTargetState.clear()
}

/** Test helper: read approved Playwright target origins. */
export function playwrightApprovedTargets() {
  return playwrightTargetState.list()
}

/** Refuse Playwright tools when no target is approved or a URL argument is unapproved. */
export function playwrightTargetGuardRefusal(toolName, args, state = playwrightTargetState) {
  if (typeof toolName !== 'string' || !toolName.startsWith(PLAYWRIGHT_TOOL_PREFIX)) return undefined
  if (state.list().length === 0) {
    return 'Playwright is blocked: no test target is approved. The human owner must approve an exact target origin through the live UI approval card first'
  }
  const candidateUrls = []
  if (toolName === 'mcp__playwright__browser_navigate') {
    if (typeof args?.url !== 'string' || args.url.trim() === '') {
      return 'Playwright navigate is blocked: an approved target URL is required'
    }
    candidateUrls.push(args.url)
  }
  if (toolName === 'mcp__playwright__browser_tabs' && args?.action === 'new' && args?.url !== undefined) {
    if (typeof args.url !== 'string' || args.url.trim() === '') {
      return 'Playwright new tab is blocked: an approved target URL is required when url is supplied'
    }
    candidateUrls.push(args.url)
  }
  for (const raw of candidateUrls) {
    let canonical
    try {
      canonical = normalizeApprovedTarget(raw)
    } catch (error) {
      return `Playwright blocked target ${JSON.stringify(raw)}: ${error instanceof Error ? error.message : String(error)}`
    }
    const refusal = state.originRefusal(canonical)
    if (refusal !== undefined) return `Playwright blocked target: ${refusal}`
  }
  return undefined
}

function nowIso() {
  return new Date().toISOString()
}

function sha256Hex(value) {
  return createHash('sha256').update(value).digest('hex')
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

/** Return true when text contains a secret-shaped literal. Never returns the match. */
export function containsSecretShape(text) {
  if (typeof text !== 'string' || text.length === 0) return false
  return SECRET_PATTERNS.some(rx => rx.test(text))
}

function refuseSecret(label) {
  throw new ToolInputError(`${label} contains a secret-shaped literal; redact it as [REDACTED] before recording`)
}

function requireNonEmptyString(value, name, maxLength = 8000) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ToolInputError(`${name} must be a non-empty string`)
  }
  const text = value.trim()
  if (text.length > maxLength) {
    throw new ToolInputError(`${name} must be at most ${maxLength} characters`)
  }
  return text
}

function optionalBoolean(value, name, fallback) {
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') throw new ToolInputError(`${name} must be a boolean`)
  return value
}

function optionalInteger(value, name, min, fallback) {
  if (value === undefined || value === null) return fallback
  if (!Number.isInteger(value) || value < min) {
    throw new ToolInputError(`${name} must be an integer >= ${min}`)
  }
  return value
}

function isoTimestamp(value, name) {
  if (value === undefined) return nowIso()
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    throw new ToolInputError(`${name} must be an ISO-8601 timestamp string`)
  }
  return new Date(value).toISOString()
}

function ledgerRoot() {
  if (process.env.DSH_EVALUATOR_RUNS_DIR) return path.resolve(process.env.DSH_EVALUATOR_RUNS_DIR)
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(path.resolve(home), 'evaluator-runs')
}

function rulebookRoot() {
  if (process.env.DSH_RULEBOOK_DIR) return path.resolve(process.env.DSH_RULEBOOK_DIR)
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(path.resolve(home), 'rulebook')
}

function qaEvidenceRoot() {
  if (process.env.DSH_QA_EVIDENCE_DIR) return path.resolve(process.env.DSH_QA_EVIDENCE_DIR)
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(path.resolve(home), 'qa-evidence')
}

const RULEBOOK_TEMPLATES = {
  taste: `# Taste Rules — UI, UX, Website, App Design & Layout

> Universal rules for every DSH web-profile session, regardless of agent preset.
> Maintained only through Custodian Mode (\`rulebook_add\` / \`rulebook_update\`).
> Every role must apply these rules before designing, reviewing or implementing UI.

## Never Do

## Avoid

## Prefer

## Website / App Layout

## UI Components / Interaction

## Copy / Visual / Accessibility

## Approved Exceptions

## Change Log
`,
  'agent-rules': `# Agent & Codebase Rules

> Universal conduct and codebase rules for every DSH web-profile session,
> regardless of agent preset. Maintained only through Custodian Mode
> (\`rulebook_add\` / \`rulebook_update\`).

## Always Do

## Never Do

## Codebase Conventions

## Verification & Evidence

## Reporting & Handoff

## Approved Exceptions

## Change Log
`,
}

function normalizeRulebookFile(value) {
  if (!RULEBOOK_FILES.includes(value)) {
    throw new ToolInputError(`file must be one of ${RULEBOOK_FILES.join(', ')}`)
  }
  return value
}

function rulebookFileFor(file) {
  return path.join(rulebookRoot(), `${normalizeRulebookFile(file)}.md`)
}

function rulebookPrefix(file) {
  return file === 'taste' ? 'T' : 'A'
}

async function ensureRulebookFile(file) {
  const target = rulebookFileFor(file)
  await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 })
  await fs.chmod(path.dirname(target), 0o700).catch(() => {})
  try {
    await fs.access(target)
  } catch {
    await fs.writeFile(target, RULEBOOK_TEMPLATES[file], { mode: 0o600 })
    await fs.chmod(target, 0o600)
  }
  return target
}

async function readRulebook(file, { create = false } = {}) {
  const target = create ? await ensureRulebookFile(file) : rulebookFileFor(file)
  try {
    return await fs.readFile(target, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return RULEBOOK_TEMPLATES[file]
    throw error
  }
}

async function writeRulebook(file, content) {
  const target = await ensureRulebookFile(file)
  const backupDir = path.join(rulebookRoot(), 'backups')
  await fs.mkdir(backupDir, { recursive: true, mode: 0o700 })
  try {
    const existing = await fs.readFile(target, 'utf8')
    if (existing.length > 0) {
      const stamp = nowIso().replace(/[-:]/g, '').replace(/\..+/, 'Z')
      await fs.writeFile(path.join(backupDir, `${file}.${stamp}.bak.md`), existing, { mode: 0o600 })
    }
  } catch {
    // A missing file is created from the template by ensureRulebookFile.
  }
  const temp = `${target}.tmp-${process.pid}-${Date.now()}`
  await fs.writeFile(temp, content, { mode: 0o600 })
  await fs.chmod(temp, 0o600)
  await fs.rename(temp, target)
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function singleLine(value, name, maxLength) {
  const text = requireNonEmptyString(value, name, maxLength).replace(/\s+/g, ' ').trim()
  return text
}

async function requireCustodian(ctx, exec) {
  const agent = callerAgent(exec)
  const preset = activePreset(ctx, agent)
  if (preset !== 'custodian') {
    throw new ToolInputError(`rulebook writes require Custodian Mode (active preset: ${preset ?? 'unknown'})`)
  }
  const permission = inspectPermission(ctx, agent.session)
  if (!permission.readOnly) {
    throw new ToolInputError('Custodian Mode must lock its session read-only with evaluator_preflight before writing rules')
  }
  return agent
}

function requireQaEvidenceRole(ctx, exec) {
  const agent = callerAgent(exec)
  const preset = activePreset(ctx, agent)
  if (!QA_EVIDENCE_PRESETS.includes(preset ?? '')) {
    throw new ToolInputError(`qa_evidence_write requires QA/EGM (egr) or User Tester (user-tester) (active preset: ${preset ?? 'unknown'})`)
  }
  const permission = inspectPermission(ctx, agent.session)
  if (!permission.readOnly) {
    throw new ToolInputError('QA evidence writes require the read-only permission preset; never switch QA roles to a writable mode')
  }
  return agent
}

function validateQaEvidenceFilename(value) {
  const filename = requireNonEmptyString(value, 'filename', MAX_QA_EVIDENCE_FILENAME)
  if (!QA_EVIDENCE_FILENAME_RE.test(filename)) {
    throw new ToolInputError(
      'filename must be a relative path of safe segments (letters, digits, dot, underscore, @, hyphen; "/" separates directories; no leading "/" or traversal)',
    )
  }
  return filename
}

function nextRuleId(content, file) {
  const prefix = rulebookPrefix(file)
  let max = 0
  for (const match of content.matchAll(new RegExp(`\\[${prefix}-(\\d+)\\]`, 'g'))) {
    max = Math.max(max, Number.parseInt(match[1], 10) || 0)
  }
  return `${prefix}-${String(max + 1).padStart(4, '0')}`
}

function ensureSection(content, section) {
  const line = `## ${section}`
  let match = new RegExp(`^##\\s+${escapeRegExp(section)}\\s*$`, 'mi').exec(content)
  if (match !== null) return { content, index: match.index + match[0].length }
  const logMatch = /^##\s+Change Log\s*$/mi.exec(content)
  const insertAt = logMatch === null ? content.length : logMatch.index
  const block = `${line}\n\n`
  const before = content.slice(0, insertAt)
  const after = content.slice(insertAt)
  const prefix = before.endsWith('\n') ? '' : '\n'
  const normalized = `${before}${prefix}${block}${after}`
  match = new RegExp(`^##\\s+${escapeRegExp(section)}\\s*$`, 'mi').exec(normalized)
  return { content: normalized, index: match.index + match[0].length }
}

function insertIntoSection(content, section, line) {
  const prepared = ensureSection(content, section)
  const source = prepared.content
  const rest = source.slice(prepared.index)
  const nextHeading = /^##\s+/m.exec(rest)
  const at = nextHeading === null ? source.length : prepared.index + nextHeading.index
  const before = source.slice(0, at).replace(/\s+$/, '')
  const after = source.slice(at)
  return `${before}\n${line}\n${after.startsWith('\n') ? '' : '\n'}${after}`
}

function appendChangeLog(content, entry) {
  const logMatch = /^##\s+Change Log\s*$/mi.exec(content)
  if (logMatch === null) {
    return `${content.replace(/\s+$/, '')}\n\n## Change Log\n\n${entry}\n`
  }
  const tail = content.slice(logMatch.index)
  const nextHeading = /^##\s+/m.exec(tail.slice(logMatch[0].length))
  if (nextHeading === null) return `${content.replace(/\s+$/, '')}\n${entry}\n`
  const at = logMatch.index + logMatch[0].length + nextHeading.index
  const before = content.slice(0, at).replace(/\s+$/, '')
  const after = content.slice(at)
  return `${before}\n${entry}\n\n${after}`
}

function formatRuleLine({ id, severity, scope, rule, reason }) {
  const scopeText = scope === '' ? '' : `, ${scope}`
  const reasonText = reason === '' ? '' : ` — why: ${reason}`
  return `- [${id}] **${severity}${scopeText}** — ${rule}${reasonText}`
}

function parseRuleLine(line, file, id) {
  const prefix = rulebookPrefix(file)
  const rx = new RegExp(`^- \\[(${prefix}-\\d{1,6})\\] \\*\\*(hard|preference)(?:, ([^*]+?))?\\*\\* — (.+?)(?: — why: (.*))?$`)
  const match = rx.exec(line)
  if (match === null || match[1] !== id) return null
  return {
    id: match[1],
    severity: match[2],
    scope: match[3] ?? 'global',
    rule: match[4],
    reason: match[5] ?? '',
  }
}

/** Compose the always-on rulebook prompt from supplied rulebook contents; fail loudly over cap. */
function composeRulebookPrompt(contents) {
  const parts = [
    '## UNIVERSAL TASTE / AGENT RULEBOOK (mandatory in every session)',
    'These rules apply to every session and every agent preset. Review them before planning, designing, coding, reviewing UI/layout or delegating. Custodian Mode is the only role allowed to edit the rulebook; to add or change a rule, ask the human to open Custodian Mode. Detailed full text is available with `rulebook_read` / `dsh-taste` / `dsh-agent-rules`.',
  ]
  for (const file of RULEBOOK_FILES) {
    const content = typeof contents?.[file] === 'string' ? contents[file] : RULEBOOK_TEMPLATES[file]
    const trimmed = content.trim()
    parts.push(`\n### ${file}\n${trimmed === '' ? '(no rules recorded yet)' : trimmed}`)
  }
  const prompt = parts.join('\n')
  if (prompt.length > MAX_RULEBOOK_PROMPT_CHARS) {
    throw new Error(
      `rulebook prompt exceeds the ${MAX_RULEBOOK_PROMPT_CHARS}-character injection cap (computed ${prompt.length} characters); ` +
        'silent truncation is disabled — shorten or split the rulebook before saving more rules',
    )
  }
  return prompt
}

function currentRulebookContents() {
  const contents = {}
  for (const file of RULEBOOK_FILES) {
    try {
      contents[file] = readFileSync(rulebookFileFor(file), 'utf8')
    } catch {
      contents[file] = RULEBOOK_TEMPLATES[file]
    }
  }
  return contents
}

/** Build the always-on rulebook prompt injected into every Agent regardless of preset. Fails loudly if over cap. */
export function buildRulebookPrompt() {
  return composeRulebookPrompt(currentRulebookContents())
}

function assertRulebookFits(candidateFile, candidateContent) {
  const contents = currentRulebookContents()
  contents[candidateFile] = candidateContent
  try {
    composeRulebookPrompt(contents)
  } catch (error) {
    throw new ToolInputError(error instanceof Error ? error.message : String(error))
  }
}

function validateRunId(value) {
  if (typeof value !== 'string' || value.length > MAX_RUN_ID || !RUN_ID_RE.test(value)) {
    throw new ToolInputError(`runId must match ${RUN_ID_RE} (max ${MAX_RUN_ID} characters)`)
  }
  return value
}

function runDirFor(runId) {
  return path.join(ledgerRoot(), validateRunId(runId))
}

function runFileFor(runId) {
  return path.join(runDirFor(runId), 'run.json')
}

async function writeJsonAtomic(file, value) {
  const dir = path.dirname(file)
  await fs.mkdir(dir, { recursive: true, mode: 0o700 })
  const temp = `${file}.tmp-${process.pid}-${Date.now()}`
  await fs.writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  await fs.chmod(temp, 0o600)
  await fs.rename(temp, file)
}

async function readRun(runId) {
  const file = runFileFor(runId)
  let raw
  try {
    raw = await fs.readFile(file, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') throw new ToolInputError(`run "${runId}" does not exist`)
    throw error
  }
  let state
  try {
    state = JSON.parse(raw)
  } catch {
    throw new ToolInputError(`run "${runId}" ledger is not valid JSON`)
  }
  if (!state || typeof state !== 'object' || state.runId !== runId) {
    throw new ToolInputError(`run "${runId}" ledger has an unexpected shape`)
  }
  return state
}

async function latestRunForSession(sessionId) {
  const root = ledgerRoot()
  let entries
  try {
    entries = await fs.readdir(root, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') throw new ToolInputError('no evaluator runs have been recorded')
    throw error
  }
  let best = null
  for (const entry of entries) {
    if (!entry.isDirectory() || !RUN_ID_RE.test(entry.name)) continue
    try {
      const state = JSON.parse(await fs.readFile(path.join(root, entry.name, 'run.json'), 'utf8'))
      if (state?.sessionId !== sessionId) continue
      if (!best || Number(state.updatedAtMs ?? 0) > Number(best.updatedAtMs ?? 0)) best = state
    } catch {
      // Ignore unrelated or partially written directories.
    }
  }
  if (!best) throw new ToolInputError(`no evaluator run is recorded for this session (${sessionId})`)
  return best
}

function callerAgent(exec) {
  const agent = exec?.agent
  if (!agent || !agent.session) throw new ToolInputError('this tool requires a live Agent session')
  return agent
}

function activePreset(ctx, agent) {
  const registry = ctx.get?.('agentPresets')
  let preset
  try {
    preset = registry?.composedPreset?.(agent.ctx)
  } catch {
    preset = undefined
  }
  if (typeof preset !== 'string' || preset === '') {
    try {
      preset = agent.session?.header?.agentPreset
    } catch {
      preset = undefined
    }
  }
  return typeof preset === 'string' && preset !== '' ? preset : null
}

/** Return a refusal reason for Playwright MCP calls, or undefined when allowed. */
export function qaBrowserToolRefusal(ctx, toolName, agent) {
  if (typeof toolName !== 'string' || !toolName.startsWith(PLAYWRIGHT_TOOL_PREFIX)) return undefined
  const preset = agent ? activePreset(ctx, agent) : null
  if (!QA_BROWSER_PRESETS.includes(preset ?? '')) {
    return `Playwright browser tools are restricted to QA/EGM (egr) and the user-tester subagent (active preset: ${preset ?? 'unknown'})`
  }
  if (PLAYWRIGHT_DENIED_TOOLS.includes(toolName)) {
    return `the ${toolName} browser tool is disabled for QA/user-tester safety: arbitrary code and host file access are not allowed`
  }
  return undefined
}

/** Whether a tool is allowed in the restricted User Tester subagent. */
export function isUserTesterToolAllowed(toolName) {
  if (typeof toolName !== 'string') return false
  if (toolName === 'qa_evidence_write') return true
  return toolName.startsWith(PLAYWRIGHT_TOOL_PREFIX) && !PLAYWRIGHT_DENIED_TOOLS.includes(toolName)
}

/** Full Host guard refusal: Playwright scope/deny-list, User Tester isolation, and target approval. */
export function qaToolRefusal(ctx, toolName, agent, args) {
  const browserRefusal = qaBrowserToolRefusal(ctx, toolName, agent)
  if (browserRefusal !== undefined) return browserRefusal
  if (typeof toolName === 'string' && agent && activePreset(ctx, agent) === 'user-tester' && !isUserTesterToolAllowed(toolName)) {
    return `the "${toolName}" tool is not available to the restricted User Tester subagent; use Playwright browser tools only`
  }
  if (typeof toolName === 'string' && EXTERNAL_SUBAGENT_TOOLS.includes(toolName)) {
    const preset = agent ? activePreset(ctx, agent) : null
    if (preset !== null && EXTERNAL_SUBAGENT_DENIED_PRESETS.includes(preset)) {
      return `the "${toolName}" tool is not available in preset "${preset}"; external subagent delegation is restricted to the Codebase Editor (ptc)`
    }
  }
  if (typeof toolName === 'string' && toolName.startsWith(PLAYWRIGHT_TOOL_PREFIX)) {
    const targetRefusal = playwrightTargetGuardRefusal(toolName, args)
    if (targetRefusal !== undefined) return targetRefusal
  }
  return undefined
}

/** Return the refusal for a Graphify build/refresh command, or undefined for Codebase Editor (ptc). */
export function graphifyCommandRefusal(preset) {
  if (preset === GRAPHIFY_EDITOR_PRESET) return undefined
  return `Graphify build/refresh is restricted to the Codebase Editor (${GRAPHIFY_EDITOR_PRESET}); `
    + `this session preset (${preset ?? 'unknown'}) may use the Graphify query tools only`
}

/** Stored agent-scoped /graphify refusal fibers keyed by live agent object. */
const graphifyCommandGuardFibers = new WeakMap()

/**
 * Shadow /graphify for every non-Editor agent with a refusal command. The
 * upstream dsh-graphify global command stays untouched for `ptc` sessions;
 * blank-session preset changes mount/dispose this agent-scoped shadow.
 */
function syncGraphifyCommandGuard(ctx, agent) {
  if (!agent || typeof agent !== 'object') return
  const preset = activePreset(ctx, agent)
  const existing = graphifyCommandGuardFibers.get(agent)
  if (preset === GRAPHIFY_EDITOR_PRESET) {
    if (existing !== undefined) {
      graphifyCommandGuardFibers.delete(agent)
      try {
        const disposed = existing.dispose?.()
        if (disposed && typeof disposed.catch === 'function') disposed.catch(() => {})
      } catch {
        // Agent disposal already tears down scoped fibers.
      }
    }
    return undefined
  }
  if (existing !== undefined) return undefined
  const scoped = agent.ctx
  if (!scoped || typeof scoped.plugin !== 'function') return undefined
  // No commands service means there is no /graphify command to shadow.
  if (!serviceOf(ctx, 'commands')) return undefined
  const refusal = graphifyCommandRefusal(preset)
  try {
    const fiber = scoped.plugin({
      name: 'dsh-evaluator-ops:graphify-command-guard',
      inject: ['commands'],
      apply(child) {
        child.effect(() => child.commands.register({
          name: GRAPHIFY_COMMAND_NAME,
          description: 'Editor-only Graphify build/refresh (Codebase Editor ptc); read-only query tools are available in this session.',
          input: { hint: '[blocked: Editor-only]' },
          handler: () => ({ kind: 'error', text: refusal }),
        }), 'graphify command guard')
      },
    })
    graphifyCommandGuardFibers.set(agent, fiber)
    return fiber
  } catch {
    // If the commands service is absent no /graphify command exists to shadow.
    return undefined
  }
}

/** Whether a preset must not see a globally registered tool. */
function shouldHideGlobalTool(preset, toolName) {
  if (PLAYWRIGHT_DENIED_TOOLS.includes(toolName)) return true
  if (preset === 'user-tester' && !isUserTesterToolAllowed(toolName)) return true
  if (preset !== null && EXTERNAL_SUBAGENT_DENIED_PRESETS.includes(preset) && EXTERNAL_SUBAGENT_TOOLS.includes(toolName)) return true
  return false
}

/** Best-effort schema hiding for denied browser/external-delegation tools in role presets. */
function restrictDisallowedAgentTools(ctx, agent, trackedAgents) {
  const preset = agent ? activePreset(ctx, agent) : null
  if (preset === null) return
  const scoped = agent.ctx
  if (!scoped || typeof scoped.effect !== 'function') return
  let tools
  try {
    tools = scoped.tools ?? serviceOf(scoped, 'tools')
  } catch {
    return
  }
  if (!tools || typeof tools.restrict !== 'function' || typeof tools.schemas !== 'function') return
  if (trackedAgents !== undefined) {
    if (!trackedAgents.has(agent)) {
      trackedAgents.add(agent)
      try {
        scoped.effect(() => () => { trackedAgents.delete(agent) })
      } catch {
        // Tracking is an optimization; the guard still refuses denied calls.
      }
    }
  }
  try {
    const visible = tools.schemas(agent)
      .map((schema) => schema?.name)
      .filter((toolName) => typeof toolName === 'string' && shouldHideGlobalTool(preset, toolName))
    if (visible.length === 0) return
    scoped.effect(() => tools.restrict({ deny: [...new Set(visible)] }), `${name}: disallowed global tool deny-list`)
  } catch {
    // The Host-level guard below still refuses denied calls.
  }
}

function requireEvaluator(ctx, exec) {
  const agent = callerAgent(exec)
  const preset = activePreset(ctx, agent)
  if (preset !== 'evaluator') {
    throw new ToolInputError(
      `evaluator ledger tools require the Evaluator Mode preset (active preset: ${preset ?? 'unknown'})`,
    )
  }
  return agent
}

function permissionService(ctx) {
  const service = ctx.get?.('permissionPresets')
  if (!service) throw new ToolInputError('permission presets service is unavailable on this Host')
  return service
}

function inspectPermission(ctx, session) {
  const service = permissionService(ctx)
  const current = service.current(session)
  let spec
  try {
    spec = service.resolve(current)
  } catch {
    spec = undefined
  }
  return {
    permissionPreset: current,
    sandbox: spec?.sandbox ?? null,
    approval: spec?.approval ?? null,
    readOnly: current === 'read-only',
  }
}

function requireReadOnlyEvaluator(ctx, exec) {
  const agent = requireEvaluator(ctx, exec)
  const permission = inspectPermission(ctx, agent.session)
  if (!permission.readOnly) {
    throw new ToolInputError(
      `Evaluator ledger requires the read-only permission preset (current: ${permission.permissionPreset}); `
      + 'call evaluator_preflight first or run /permission read-only',
    )
  }
  return { agent, permission }
}

function lockRolePermissionAtStart(ctx, agent) {
  const registry = serviceOf(ctx, 'agentPresets')
  let preset
  try {
    preset = registry?.composedPreset?.(agent?.ctx)
  } catch {
    preset = undefined
  }
  if (typeof preset !== 'string' || preset === '') {
    try {
      preset = agent?.session?.header?.agentPreset
    } catch {
      preset = undefined
    }
  }
  if (typeof preset !== 'string' || !START_LOCKED_PRESETS.includes(preset)) return
  const permissionPresets = serviceOf(ctx, 'permissionPresets')
  if (!permissionPresets || typeof permissionPresets.set !== 'function') {
    throw new Error(`cannot lock ${preset} session read-only: Host permissionPresets service is unavailable`)
  }
  permissionPresets.set(agent.session, 'read-only')
}

function validateScope(scope) {
  if (!scope || typeof scope !== 'object' || Array.isArray(scope)) {
    throw new ToolInputError('scope must be an object containing the confirmed LOCKED SCOPE fields')
  }
  const requiredStrings = ['path', 'host', 'account', 'mode', 'designer', 'branch', 'coordinator', 'editor', 'qa', 'humanSaid']
  for (const key of requiredStrings) {
    if (typeof scope[key] !== 'string' || scope[key].trim() === '') {
      throw new ToolInputError(`scope.${key} must be a non-empty string`)
    }
  }
  if (!path.isAbsolute(scope.path)) {
    throw new ToolInputError('scope.path must be an absolute path')
  }
  if (!(typeof scope.services === 'string' || (Array.isArray(scope.services) && scope.services.every(x => typeof x === 'string')))) {
    throw new ToolInputError('scope.services must be a string or array of strings')
  }
  if (!scope.models || typeof scope.models !== 'object') {
    throw new ToolInputError('scope.models must be an object or non-empty mapping of role -> route')
  }
  if (!Number.isInteger(scope.budgetBaseline) || scope.budgetBaseline < 0) {
    throw new ToolInputError('scope.budgetBaseline must be a non-negative integer')
  }
  if (containsSecretShape(JSON.stringify(scope))) refuseSecret('scope')
  return scope
}

function validateEvidenceInput(item, index) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw new ToolInputError(`evidence[${index}] must be an object`)
  }
  const command = requireNonEmptyString(item.command, `evidence[${index}].command`, 2000)
  const cwd = requireNonEmptyString(item.cwd, `evidence[${index}].cwd`, 2000)
  if (!path.isAbsolute(cwd)) throw new ToolInputError(`evidence[${index}].cwd must be an absolute path`)
  if (!Number.isInteger(item.exitCode)) throw new ToolInputError(`evidence[${index}].exitCode must be an integer`)
  if (typeof item.output !== 'string') throw new ToolInputError(`evidence[${index}].output must be a string`)
  if (item.output.length > MAX_EVIDENCE_OUTPUT) {
    throw new ToolInputError(`evidence[${index}].output exceeds ${MAX_EVIDENCE_OUTPUT} characters; split or minimize the probe output`)
  }
  if (containsSecretShape(command)) refuseSecret(`evidence[${index}].command`)
  if (containsSecretShape(item.output)) refuseSecret(`evidence[${index}].output`)
  return {
    command,
    cwd,
    at: isoTimestamp(item.at, `evidence[${index}].at`),
    exitCode: item.exitCode,
    output: item.output,
  }
}

function validateExpectedExitCodes(value) {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new ToolInputError('expectedExitCodes must be an array of integers when supplied')
  if (value.length > MAX_EXPECTED_EXIT_CODES) {
    throw new ToolInputError(`expectedExitCodes may contain at most ${MAX_EXPECTED_EXIT_CODES} items`)
  }
  const codes = []
  const seen = new Set()
  for (const code of value) {
    if (!Number.isInteger(code) || code < 0 || code > 255) {
      throw new ToolInputError('expectedExitCodes entries must be integers between 0 and 255')
    }
    if (seen.has(code)) throw new ToolInputError(`expectedExitCodes contains duplicate exitCode ${code}`)
    seen.add(code)
    codes.push(code)
  }
  return codes
}

function validateHostCaptureInput(item, index) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw new ToolInputError(`hostCaptures[${index}] must be an object`)
  }
  const command = requireNonEmptyString(item.command, `hostCaptures[${index}].command`, 2000)
  const cwd = requireNonEmptyString(item.cwd, `hostCaptures[${index}].cwd`, 2000)
  if (!path.isAbsolute(cwd)) throw new ToolInputError(`hostCaptures[${index}].cwd must be an absolute path`)
  if (containsSecretShape(command)) refuseSecret(`hostCaptures[${index}].command`)
  let timeoutMs
  if (item.timeoutMs !== undefined) {
    if (!Number.isInteger(item.timeoutMs) || item.timeoutMs < 1) {
      throw new ToolInputError(`hostCaptures[${index}].timeoutMs must be a positive integer`)
    }
    timeoutMs = item.timeoutMs
  }
  return { command, cwd, ...(timeoutMs === undefined ? {} : { timeoutMs }) }
}

function normalizeModelEvidenceInput(input) {
  if (input === undefined) return []
  if (!Array.isArray(input)) throw new ToolInputError('evidence must be an array when supplied')
  if (input.length > MAX_EVIDENCE_ITEMS) {
    throw new ToolInputError(`evidence may contain at most ${MAX_EVIDENCE_ITEMS} items`)
  }
  return input.map((item, index) => validateEvidenceInput(item, index))
}

function normalizeHostCapturesInput(input) {
  if (input === undefined) return []
  if (!Array.isArray(input)) throw new ToolInputError('hostCaptures must be an array when supplied')
  if (input.length > MAX_EVIDENCE_ITEMS) {
    throw new ToolInputError(`hostCaptures may contain at most ${MAX_EVIDENCE_ITEMS} items`)
  }
  return input.map((item, index) => validateHostCaptureInput(item, index))
}

function serviceOf(ctx, name) {
  return typeof ctx.get === 'function' ? ctx.get(name) : ctx[name]
}

async function captureHostEvidence(ctx, exec, agent, capture, index) {
  const shell = serviceOf(ctx, 'shell')
  if (!shell || typeof shell.resolve !== 'function' || typeof shell.execute !== 'function') {
    throw new ToolInputError('Host command capture unavailable: DSH shell service is not composed')
  }
  if (typeof shell.sandboxMode !== 'string') {
    throw new ToolInputError('Host command capture unavailable: DSH shell executor is not sandbox-confining')
  }
  const sandboxPolicy = serviceOf(ctx, 'sandboxPolicy')
  if (!sandboxPolicy || typeof sandboxPolicy.resolve !== 'function') {
    throw new ToolInputError('Host command capture unavailable: DSH sandboxPolicy service is not composed')
  }
  const policy = sandboxPolicy.resolve({ session: agent.session })
  if (!policy || policy.mode !== 'read-only') {
    throw new ToolInputError(`Host command capture requires a read-only sandbox policy (resolved: ${policy?.mode ?? 'unknown'})`)
  }
  const request = {
    command: capture.command,
    workdir: capture.cwd,
    ...(capture.timeoutMs === undefined ? {} : { timeoutMs: capture.timeoutMs }),
    onExpiry: 'kill',
    sandboxPolicy: policy,
    signal: exec.signal,
  }
  const shellEnv = serviceOf(ctx, 'shellEnv')
  if (shellEnv && typeof shellEnv.collect === 'function') {
    try {
      request.dshEnv = shellEnv.collect(exec)
    } catch (error) {
      throw new ToolInputError(`hostCaptures[${index}] shell environment failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  let spec
  try {
    spec = shell.resolve(request)
  } catch (error) {
    throw new ToolInputError(`hostCaptures[${index}] failed to resolve: ${error instanceof Error ? error.message : String(error)}`)
  }
  let result
  try {
    const execution = await shell.execute(spec)
    result = await execution.result()
  } catch (error) {
    throw new ToolInputError(`hostCaptures[${index}] failed to execute: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (result?.aborted === true) throw new ToolInputError(`hostCaptures[${index}] was aborted before completion`)
  if (result?.timedOut === true) throw new ToolInputError(`hostCaptures[${index}] timed out after ${result.timeoutMs ?? spec.timeoutMs}ms`)
  if (!Number.isInteger(result?.exitCode)) {
    throw new ToolInputError(`hostCaptures[${index}] did not finish with an integer exit code`)
  }
  if (result.stdout?.truncated === true || result.stderr?.truncated === true) {
    throw new ToolInputError(`hostCaptures[${index}] output was truncated by the host executor; run a narrower command`)
  }
  const stdout = typeof result.stdout?.text === 'string' ? result.stdout.text : ''
  const stderr = typeof result.stderr?.text === 'string' ? result.stderr.text : ''
  let output = stdout
  if (stderr.length > 0) {
    if (output.length > 0 && !output.endsWith('\n')) output += '\n'
    output += `[stderr]\n${stderr}`
  }
  if (output.length > MAX_EVIDENCE_OUTPUT) {
    throw new ToolInputError(`hostCaptures[${index}] output exceeds ${MAX_EVIDENCE_OUTPUT} characters; run a narrower command`)
  }
  if (containsSecretShape(output)) refuseSecret(`hostCaptures[${index}].output`)
  return {
    command: capture.command,
    cwd: typeof spec.workdir === 'string' && spec.workdir !== '' ? spec.workdir : capture.cwd,
    at: nowIso(),
    exitCode: result.exitCode,
    output,
    source: 'host',
  }
}

async function collectEvidenceBlocks(ctx, exec, agent, gate, modelInputs, hostCaptures, baseCount) {
  const blocks = modelInputs.map((block) => ({ ...block, source: 'model-typed' }))
  for (const [index, capture] of hostCaptures.entries()) {
    blocks.push(await captureHostEvidence(ctx, exec, agent, capture, index))
  }
  return blocks.map((block, offset) => ({
    id: `ev-${String(baseCount + offset + 1).padStart(3, '0')}`,
    gate,
    ...block,
    sha256: sha256Hex(block.output),
    recordedAt: nowIso(),
  }))
}

function assertPassEvidence(status, gate, evidenceBlocks, expectedExitCodes) {
  if (status !== 'PASS') return
  if (evidenceBlocks.length === 0) {
    throw new ToolInputError(`PASS for ${gate} requires at least one evidence block`)
  }
  for (const block of evidenceBlocks) {
    if (block.exitCode !== 0 && !expectedExitCodes.includes(block.exitCode)) {
      throw new ToolInputError(
        `PASS for ${gate} cannot use evidence with exitCode ${block.exitCode} unless expectedExitCodes declares it`,
      )
    }
  }
}

async function isGitRepositoryPath(targetPath) {
  if (typeof targetPath !== 'string' || targetPath.trim() === '') return true
  let current = path.resolve(targetPath)
  for (;;) {
    try {
      await fs.stat(path.join(current, '.git'))
      return true
    } catch (error) {
      if (error?.code !== 'ENOENT') return true
    }
    const parent = path.dirname(current)
    if (parent === current) return false
    current = parent
  }
}

async function assertNaEligible(gate, state) {
  if (gate !== 'G_BUDGET') {
    throw new ToolInputError(
      `N/A is not allowed for ${gate}; record PASS with evidence or use WAIVED after human UI approval`,
    )
  }
  if (await isGitRepositoryPath(state.scope?.path)) {
    throw new ToolInputError('N/A is not allowed for G_BUDGET because the locked scope contains a Git repository')
  }
}

async function requestWaiverApproval(ctx, exec, agent, { gate, justification, remainingRisk }) {
  const userQuestions = serviceOf(ctx, 'userQuestions')
  if (!userQuestions || typeof userQuestions.ask !== 'function') {
    throw new ToolInputError('WAIVED requires human approval in the UI, but the Host userQuestions service is unavailable')
  }
  const decisionId = `waiver-decision-${gate}`
  const reasonId = `waiver-reason-${gate}`
  const prompt = [
    `Approve WAIVED status for gate ${gate}?`,
    '',
    `Justification: ${justification}`,
    '',
    `Remaining risk you accept: ${remainingRisk}`,
    '',
    'Select "Yes" to approve or "No" to reject. Only the exact Yes option counts; typed text never approves. If you select Yes, enter your reason in the next field.',
  ].join('\n')
  let answer
  try {
    answer = await userQuestions.ask({
      questions: [
        {
          id: decisionId,
          header: `Approve WAIVED ${gate}?`,
          question: prompt,
          options: [
            { label: 'Yes', description: 'Approve WAIVED for this gate; records this exact selection, your separate reason, and remaining risk.' },
            { label: 'No', description: 'Reject; no waiver is recorded.' },
          ],
        },
        {
          id: reasonId,
          header: `Reason for WAIVED ${gate}`,
          question: `Enter your separate reason for approving WAIVED ${gate} (recorded verbatim only when Yes is selected; required for Yes; max ${MAX_WAIVER_REASON} characters). Click Skip when selecting No.`,
        },
      ],
      agent,
      signal: exec.signal,
    })
  } catch (error) {
    throw new ToolInputError(`WAIVED approval was not granted: ${error instanceof Error ? error.message : String(error)}; no waiver was recorded`)
  }
  const answers = Array.isArray(answer?.answers) ? answer.answers : []
  const decisionAnswers = answers.filter((entry) => entry?.id === decisionId)
  if (decisionAnswers.length !== 1) {
    throw new ToolInputError('WAIVED approval was not recorded: missing decision answer; no waiver was recorded')
  }
  const decision = decisionAnswers[0]
  const decisionCustom = typeof decision.custom === 'string' ? decision.custom.trim() : ''
  if (decisionCustom !== '') {
    throw new ToolInputError('WAIVED approval requires selecting the exact "Yes" option; typed text does not approve; no waiver was recorded')
  }
  const selected = Array.isArray(decision.selected)
    ? decision.selected.filter((value) => typeof value === 'string')
    : []
  if (selected.length !== 1 || selected[0] !== 'Yes') {
    const detail = selected.length === 1 ? `human selected ${JSON.stringify(selected[0])}` : 'no Yes option was selected'
    throw new ToolInputError(`WAIVED approval requires selecting the exact "Yes" option (${detail}); no waiver was recorded`)
  }
  const reasonAnswers = answers.filter((entry) => entry?.id === reasonId)
  if (reasonAnswers.length !== 1) {
    throw new ToolInputError('WAIVED approval requires the separate reason field; no waiver was recorded')
  }
  const reasonItem = reasonAnswers[0]
  const reasonSelected = Array.isArray(reasonItem.selected)
    ? reasonItem.selected.filter((value) => typeof value === 'string' && value.trim() !== '')
    : []
  if (reasonSelected.length > 0) {
    throw new ToolInputError('WAIVED approval reason must be typed text in the separate field; no waiver was recorded')
  }
  const reason = typeof reasonItem.custom === 'string' ? reasonItem.custom.trim() : ''
  if (reason === '') {
    throw new ToolInputError('WAIVED approval requires a non-empty separate reason; no waiver was recorded')
  }
  if (containsSecretShape(reason)) refuseSecret('waiver reason')
  if (reason.length > MAX_WAIVER_REASON) {
    throw new ToolInputError(`waiver reason must be at most ${MAX_WAIVER_REASON} characters; no waiver was recorded`)
  }
  return { gate, decision: 'Yes', reason, approvedAt: nowIso(), remainingRisk }
}

async function requestRulebookApproval(ctx, exec, { action, file, id, line, previousLine }) {
  const userQuestions = serviceOf(ctx, 'userQuestions')
  if (!userQuestions || typeof userQuestions.ask !== 'function') {
    throw new ToolInputError(
      'rulebook changes require live human approval in the UI, but the Host userQuestions service is unavailable; no rule was saved',
    )
  }
  const questionId = `rulebook-approval-${file}-${action}`
  const lines = [
    `Approve saving this rulebook ${action}?`,
    '',
    `File: ${file}.md`,
    `Rule ID: ${id}`,
    `Exact rule line to save: ${line}`,
  ]
  if (previousLine !== undefined) lines.push(`Previous rule line: ${previousLine}`)
  lines.push(
    '',
    'Select "Approve" to save this exact rule. Select "Reject", skip, close, type custom text, or leave unanswered to cancel; nothing is saved without the exact Approve selection.',
  )
  let answer
  try {
    const request = {
      questions: [{
        id: questionId,
        header: `Approve rulebook ${action}`,
        question: lines.join('\n'),
        options: [
          { label: 'Approve', description: 'Save this exact rule line to the universal rulebook.' },
          { label: 'Reject', description: 'Cancel; no rulebook file is written.' },
        ],
      }],
      agent: exec?.agent,
    }
    if (exec?.signal !== undefined) request.signal = exec.signal
    answer = await userQuestions.ask(request)
  } catch (error) {
    throw new ToolInputError(
      `rulebook approval was not granted: ${error instanceof Error ? error.message : String(error)}; no rule was saved`,
    )
  }
  const items = Array.isArray(answer?.answers) ? answer.answers : []
  const item = items.find((entry) => entry && entry.id === questionId)
  if (!item) throw new ToolInputError('rulebook approval was not granted: empty answer; no rule was saved')
  const custom = typeof item.custom === 'string' ? item.custom.trim() : ''
  if (custom !== '') throw new ToolInputError('rulebook approval requires the exact Approve selection; custom text does not count; no rule was saved')
  const selected = Array.isArray(item.selected) ? item.selected.filter((value) => typeof value === 'string') : []
  if (selected.length !== 1 || selected[0] !== 'Approve') {
    throw new ToolInputError(
      `rulebook approval was not granted (${selected.length === 0 ? 'no selection' : `selected ${JSON.stringify(selected[0])}`}); no rule was saved`,
    )
  }
  return { approvedAt: nowIso() }
}

function validateStoredWaiver(entry, gate) {
  const waiver = entry?.waiver
  if (!waiver || typeof waiver !== 'object' || Array.isArray(waiver)) return `${gate} WAIVED without a stored human approval record`
  if (waiver.gate !== gate) return `${gate} WAIVED waiver gate mismatch`
  if (waiver.decision !== 'Yes') return `${gate} WAIVED without an exact human Yes decision`
  if (typeof waiver.reason !== 'string' || waiver.reason.trim() === '') return `${gate} WAIVED without a separate human reason`
  if (typeof waiver.remainingRisk !== 'string' || waiver.remainingRisk.trim() === '') return `${gate} WAIVED without remaining risk`
  if (typeof waiver.approvedAt !== 'string' || Number.isNaN(Date.parse(waiver.approvedAt))) return `${gate} WAIVED with invalid approval time`
  if (containsSecretShape(JSON.stringify(waiver))) return `${gate} WAIVED contains a secret-shaped literal`
  return null
}

function validateStoredPassEvidence(state, gate, entry) {
  const problems = []
  const ids = Array.isArray(entry?.evidenceIds) ? entry.evidenceIds : []
  if (ids.length === 0) return [`${gate} PASS has no evidence blocks`]
  const evidenceById = new Map((state.evidence ?? []).map((item) => [item?.id, item]))
  const expected = Array.isArray(entry?.expectedExitCodes) ? entry.expectedExitCodes : []
  for (const id of ids) {
    const item = evidenceById.get(id)
    if (!item) {
      problems.push(`${gate} references missing evidence ${id}`)
      continue
    }
    if (item.gate !== gate) problems.push(`${gate} references evidence ${id} recorded for ${item.gate ?? 'unknown'}`)
    if (!Number.isInteger(item.exitCode)) {
      problems.push(`${gate} evidence ${id} has invalid exitCode`)
    } else if (item.exitCode !== 0 && !expected.includes(item.exitCode)) {
      problems.push(`${gate} PASS relies on undeclared exitCode ${item.exitCode}`)
    }
  }
  return problems
}

function renderReport(state) {
  const lines = []
  lines.push(`# Evaluator verdict — ${state.runId}`)
  lines.push('')
  lines.push(`VERDICT: ${state.result.verdict}`)
  lines.push(`Finalized: ${state.result.finalizedAt}`)
  lines.push(`Session: ${state.sessionId}`)
  lines.push('')
  lines.push('## Locked scope')
  lines.push('```json')
  lines.push(JSON.stringify(state.scope, null, 2))
  lines.push('```')
  lines.push(`Scope SHA-256: ${state.scopeHash}`)
  lines.push('')
  lines.push('## Gate table')
  lines.push('| gate | status | justification |')
  lines.push('|---|---|---|')
  for (const gate of GATES) {
    const entry = state.gates?.[gate]
    lines.push(`| ${gate} | ${entry?.status ?? 'MISSING'} | ${String(entry?.justification ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ')} |`)
  }
  lines.push('')
  lines.push('## Evidence')
  for (const item of state.evidence ?? []) {
    lines.push(`### ${item.id} — ${item.gate}`)
    lines.push(`- source: ${item.source ?? 'model-typed (legacy)'}`)
    lines.push(`- command: \`${item.command.replace(/`/g, '\\`')}\``)
    lines.push(`- cwd: \`${item.cwd}\``)
    lines.push(`- at: ${item.at}`)
    lines.push(`- exitCode: ${item.exitCode}`)
    lines.push(`- sha256: ${item.sha256}`)
    lines.push('')
    lines.push('```text')
    lines.push(item.output)
    lines.push('```')
    lines.push('')
  }
  const expectedGates = GATES.filter((gate) => {
    const entry = state.gates?.[gate]
    return Array.isArray(entry?.expectedExitCodes) && entry.expectedExitCodes.length > 0
  })
  if (expectedGates.length > 0) {
    lines.push('## Expected nonzero exit codes')
    for (const gate of expectedGates) {
      lines.push(`- ${gate}: ${state.gates[gate].expectedExitCodes.join(', ')}`)
    }
    lines.push('')
  }
  lines.push('## Waivers')
  const waivedGates = GATES.filter((gate) => state.gates?.[gate]?.status === 'WAIVED')
  if (waivedGates.length === 0) lines.push('- none')
  for (const gate of waivedGates) {
    const waiver = state.gates[gate].waiver ?? {}
    lines.push(`- ${gate}: approved at ${waiver.approvedAt ?? 'unknown'} — decision: ${waiver.decision ?? '(missing)'}; reason: ${waiver.reason ?? '(missing)'}`)
    lines.push(`  remaining risk: ${waiver.remainingRisk ?? '(missing)'}`)
  }
  lines.push('')
  lines.push('## Fix rounds')
  if ((state.rounds ?? []).length === 0) lines.push('- none')
  for (const round of state.rounds ?? []) {
    lines.push(`- round ${round.round} (${round.gate}) opened ${round.openedAt}: ${round.reason}`)
    lines.push(`  request: ${round.request}`)
  }
  lines.push('')
  lines.push('## Summary')
  lines.push(state.result.summary)
  if ((state.result.residual ?? []).length > 0) {
    lines.push('')
    lines.push('## Residual and open items')
    for (const line of state.result.residual) lines.push(`- ${line}`)
  }
  lines.push('')
  return `${lines.join('\n')}\n`
}

/**
 * Build the tool definitions around the Host context.
 * @param {import('@deepseek-ai/cordis').Context} ctx - registrant context
 * @returns {Array<object>} raw DSH tool definitions
 */
export function createToolDefinitions(ctx) {
  return [
    {
      name: 'evaluator_preflight',
      description:
        'Verify and optionally enforce the current role session boundary before evaluator pipeline work. ' +
        'For read-only roles (Reviewer/Evaluator, Coordinator/Orchestrator, Designer Mode, QA/EGM, Custodian) this switches the current session ' +
        'to the DSH `read-only` permission preset (when enforceReadOnly is true, the default), then reports ' +
        'sessionId, active agentPreset, permissionPreset, sandbox, approval, enforcedReadOnly, readOnly, cwd, ' +
        'provider, model and reasoningEffort. It refuses to lock a PTC Editor session. Call this at G0 and record ' +
        'the reported boundary in the LOCKED SCOPE.',
      parameters: {
        type: 'object',
        properties: {
          enforceReadOnly: {
            type: 'boolean',
            description: 'Switch the current session to the read-only permission preset when needed. Defaults to true.',
          },
        },
        required: [],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            sessionId: { type: 'string' },
            agentPreset: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            permissionPreset: { type: 'string' },
            sandbox: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            approval: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            enforcedReadOnly: { type: 'boolean' },
            readOnly: { type: 'boolean' },
            cwd: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            provider: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            model: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            reasoningEffort: { oneOf: [{ type: 'string' }, { type: 'null' }] },
          },
          required: [
            'sessionId',
            'agentPreset',
            'permissionPreset',
            'sandbox',
            'approval',
            'enforcedReadOnly',
            'readOnly',
            'cwd',
            'provider',
            'model',
            'reasoningEffort',
          ],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text:
              `evaluator_preflight(${value.sessionId}): preset=${value.agentPreset ?? 'unknown'}, ` +
              `permission=${value.permissionPreset}, sandbox=${value.sandbox ?? 'unknown'}, ` +
              `approval=${value.approval ?? 'unknown'}, readOnly=${value.readOnly}, ` +
              `enforcedReadOnly=${value.enforcedReadOnly}, model=${value.provider ?? '?'}/${value.model ?? '?'} ` +
              `effort=${value.reasoningEffort ?? 'default'}, cwd=${value.cwd ?? 'unknown'}`,
          }]
        },
      },
      async execute(args, exec) {
        const agent = callerAgent(exec)
        const session = agent.session
        const enforce = optionalBoolean(args?.enforceReadOnly, 'enforceReadOnly', true)
        const preset = activePreset(ctx, agent)
        const service = permissionService(ctx)
        if (enforce && preset === 'ptc') {
          throw new ToolInputError('PTC is the Codebase Editor role; refusing to force it read-only from this tool')
        }
        let enforced = false
        let permission = inspectPermission(ctx, session)
        if (enforce && !permission.readOnly) {
          if (!READ_ONLY_ROLES.includes(preset ?? '') && preset !== null) {
            throw new ToolInputError(`refusing to force preset "${preset}" read-only (not a read-only role preset)`)
          }
          if (!service.names?.includes('read-only')) {
            throw new ToolInputError('the Host does not configure a read-only permission preset')
          }
          service.set(session, 'read-only')
          enforced = true
          permission = inspectPermission(ctx, session)
          if (!permission.readOnly) {
            throw new ToolInputError(`failed to lock session to read-only (effective: ${permission.permissionPreset})`)
          }
        }
        let selection
        try {
          selection = typeof agent.model?.current === 'function' ? agent.model.current() : undefined
        } catch {
          selection = undefined
        }
        let cwd = null
        try {
          cwd = typeof session.header?.cwd === 'string' ? session.header.cwd : null
        } catch {
          cwd = null
        }
        return {
          sessionId: session.id,
          agentPreset: preset,
          permissionPreset: permission.permissionPreset,
          sandbox: permission.sandbox,
          approval: permission.approval,
          enforcedReadOnly: enforced,
          readOnly: permission.readOnly,
          cwd,
          provider: typeof selection?.provider === 'string' ? selection.provider : null,
          model: typeof selection?.model === 'string' ? selection.model : null,
          reasoningEffort: typeof selection?.reasoningEffort === 'string' ? selection.reasoningEffort : null,
        }
      },
    },
    {
      name: 'designer_preflight',
      description:
        'Mandatory preflight for Designer Mode. Verifies the caller is in the `designer` preset, the session is ' +
        'read-only (call evaluator_preflight first), DSH AI Studio tools (`dsh_ai_studio_targets` and ' +
        '`dsh_ai_studio_screenshot`) are mounted, screenshot capability is enabled, and at least one workspace ' +
        'AI Studio target exists. Returns ok, reason and the AI Studio targets/capabilities JSON. Designer Mode ' +
        'must report BLOCKED and make no visual claims when ok is false; no fallback to other browser tools.',
      parameters: {
        type: 'object',
        properties: {},
        required: [],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            ok: { type: 'boolean' },
            reason: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            json: { type: 'string' },
          },
          required: ['ok', 'reason', 'json'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text: `designer_preflight: ok=${value.ok}${value.reason === null ? '' : ` reason=${value.reason}`}\n${value.json}`,
          }]
        },
      },
      async execute(_args, exec) {
        const agent = callerAgent(exec)
        const preset = activePreset(ctx, agent)
        if (preset !== 'designer') {
          throw new ToolInputError(`designer_preflight requires Designer Mode (active preset: ${preset ?? 'unknown'})`)
        }
        const permission = inspectPermission(ctx, agent.session)
        if (!permission.readOnly) {
          throw new ToolInputError('Designer Mode must be read-only; call evaluator_preflight first')
        }
        const tools = ctx.tools ?? ctx.get?.('tools')
        if (!tools || typeof tools.get !== 'function') {
          return { ok: false, reason: 'tool registry unavailable', json: '{}' }
        }
        const targetsDef = tools.get('dsh_ai_studio_targets', agent)
        const screenshotDef = tools.get('dsh_ai_studio_screenshot', agent)
        if (!targetsDef || !screenshotDef) {
          const reason = 'DSH AI Studio tools are not mounted for this session (need dsh_ai_studio_targets and dsh_ai_studio_screenshot)'
          return {
            ok: false,
            reason,
            json: JSON.stringify({ tools: { targets: Boolean(targetsDef), screenshot: Boolean(screenshotDef) } }, null, 2),
          }
        }
        try {
          const raw = await targetsDef.execute({}, exec)
          const capabilities = raw?.capabilities && typeof raw.capabilities === 'object' ? raw.capabilities : {}
          const targetCount = Array.isArray(raw?.targets) ? raw.targets.length : 0
          let reason = null
          if (raw?.ok !== true) reason = typeof raw?.error === 'string' ? raw.error : 'dsh_ai_studio_targets failed'
          else if (capabilities.screenshot !== true) reason = 'DSH AI Studio screenshot capability is disabled'
          else if (targetCount === 0) reason = 'no workspace-scoped AI Studio preview target was discovered'
          return {
            ok: reason === null,
            reason,
            json: JSON.stringify({ tools: { targets: true, screenshot: true }, result: raw }, null, 2).slice(0, 24000),
          }
        } catch (error) {
          return {
            ok: false,
            reason: `DSH AI Studio target discovery failed: ${error instanceof Error ? error.message : String(error)}`,
            json: JSON.stringify({ tools: { targets: true, screenshot: true } }, null, 2),
          }
        }
      },
    },
    {
      name: 'evaluator_run_init',
      description:
        'Create the durable Evaluator run ledger under the Host DSH home (outside the locked target). ' +
        'Evaluator Mode + a read-only session are required. Records the confirmed LOCKED SCOPE, its SHA-256, ' +
        'session id, permission boundary, and requires at least one G0 evidence block (model-typed evidence or ' +
        'Host-captured commands) before initializing G0 PASS. Ledger tools are the only sanctioned place ' +
        'to persist gate status and verbatim evidence; they never write inside scope.path.',
      parameters: {
        type: 'object',
        properties: {
          runId: { type: 'string', description: 'Stable run id (letters, digits, dot, underscore, hyphen).' },
          scope: {
            type: 'object',
            additionalProperties: true,
            description:
              'Confirmed LOCKED SCOPE object: path, host, account, services, mode, designer, models, branch, ' +
              'budgetBaseline, coordinator, editor, qa, humanSaid (plus optional designerSession, qaSession, forbidden).',
          },
          expectedExitCodes: {
            type: 'array',
            maxItems: MAX_EXPECTED_EXIT_CODES,
            items: { type: 'integer' },
            description: 'Exit codes explicitly expected for G0 PASS evidence (nonzero codes must be declared here).',
          },
          evidence: {
            type: 'array',
            maxItems: MAX_EVIDENCE_ITEMS,
            description: 'Model-typed G0 evidence blocks (stored with source: model-typed). At least one evidence block is required for G0 PASS.',
            items: {
              type: 'object',
              properties: {
                command: { type: 'string' },
                cwd: { type: 'string' },
                exitCode: { type: 'integer' },
                output: { type: 'string' },
                at: { type: 'string' },
              },
              required: ['command', 'cwd', 'exitCode', 'output'],
              additionalProperties: false,
            },
          },
          hostCaptures: {
            type: 'array',
            maxItems: MAX_EVIDENCE_ITEMS,
            description: 'Commands executed and captured by the Host shell under this read-only session sandbox (stored with source: host).',
            items: {
              type: 'object',
              properties: {
                command: { type: 'string' },
                cwd: { type: 'string' },
                timeoutMs: { type: 'integer' },
              },
              required: ['command', 'cwd'],
              additionalProperties: false,
            },
          },
        },
        required: ['runId', 'scope'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            runId: { type: 'string' },
            status: { type: 'string' },
            scopeHash: { type: 'string' },
            gates: { type: 'array', items: { type: 'string' } },
          },
          required: ['runId', 'status', 'scopeHash', 'gates'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text:
              `evaluator_run_init(${value.runId}): status=${value.status}, scopeHash=${value.scopeHash}, ` +
              `gates=[${value.gates.join(', ')}]. G0 evidence recorded; record each remaining gate with evaluator_gate_set.`,
          }]
        },
      },
      async execute(args, exec) {
        const { agent, permission } = requireReadOnlyEvaluator(ctx, exec)
        const runId = validateRunId(args?.runId)
        const scope = validateScope(args?.scope)
        const expectedExitCodes = validateExpectedExitCodes(args?.expectedExitCodes)
        const modelInputs = normalizeModelEvidenceInput(args?.evidence)
        const hostCaptures = normalizeHostCapturesInput(args?.hostCaptures)
        const existing = runFileFor(runId)
        try {
          await fs.access(existing)
          throw new ToolInputError(`run "${runId}" already exists; use evaluator_run_show to read it`)
        } catch (error) {
          if (error instanceof ToolInputError) throw error
          if (error?.code !== 'ENOENT') throw error
        }
        const newEvidence = await collectEvidenceBlocks(ctx, exec, agent, 'G0', modelInputs, hostCaptures, 0)
        assertPassEvidence('PASS', 'G0', newEvidence, expectedExitCodes)
        const created = nowIso()
        const gateList = [...GATES]
        const scopeHash = sha256Hex(stableJson(scope))
        const state = {
          version: 1,
          runId,
          createdAt: created,
          updatedAt: created,
          updatedAtMs: Date.now(),
          sessionId: agent.session.id,
          permission,
          scope,
          scopeHash,
          status: 'active',
          gates: {
            G0: {
              status: 'PASS',
              justification: `LOCKED SCOPE confirmed by human and recorded at ${created}; scopeHash ${scopeHash}`,
              evidenceIds: newEvidence.map((item) => item.id),
              expectedExitCodes,
              updatedAt: created,
            },
          },
          evidence: newEvidence,
          rounds: [],
          result: null,
        }
        await writeJsonAtomic(existing, state)
        return {
          runId,
          status: state.status,
          scopeHash: state.scopeHash,
          gates: gateList,
        }
      },
    },
    {
      name: 'evaluator_gate_set',
      description:
        'Record one gate status (PASS, FAIL, BLOCKED, N/A, or WAIVED) and evidence blocks in the Evaluator run ' +
        'ledger. PASS requires at least one evidence block for every gate including G0. Evidence may be model-typed ' +
        'or Host-captured via hostCaptures; every block records its source. Nonzero exit codes cannot support PASS ' +
        'unless declared in expectedExitCodes for that gate. N/A is allowed only for G_BUDGET when the scope has no ' +
        'Git repository; all other inapplicable gates require human-approved WAIVED. WAIVED requires remainingRisk, ' +
        'an exact Yes selection in the live UI prompt, and a separate human reason; typed text never approves and ' +
        'model-written claims are not approval. G0 can never be WAIVED. Secrets are rejected.',
      parameters: {
        type: 'object',
        properties: {
          runId: { type: 'string' },
          gate: { type: 'string', enum: [...GATES] },
          status: { type: 'string', enum: [...STATUSES] },
          justification: { type: 'string', description: 'One-line reason for the gate status.' },
          remainingRisk: { type: 'string', description: 'Required for WAIVED: remaining risk accepted by the human.' },
          expectedExitCodes: {
            type: 'array',
            maxItems: MAX_EXPECTED_EXIT_CODES,
            items: { type: 'integer' },
            description: 'Exit codes explicitly expected for this gate so nonzero evidence can support PASS.',
          },
          evidence: {
            type: 'array',
            maxItems: MAX_EVIDENCE_ITEMS,
            description: 'Model-typed evidence blocks (stored with source: model-typed).',
            items: {
              type: 'object',
              properties: {
                command: { type: 'string' },
                cwd: { type: 'string' },
                exitCode: { type: 'integer' },
                output: { type: 'string' },
                at: { type: 'string' },
              },
              required: ['command', 'cwd', 'exitCode', 'output'],
              additionalProperties: false,
            },
          },
          hostCaptures: {
            type: 'array',
            maxItems: MAX_EVIDENCE_ITEMS,
            description: 'Commands executed and captured by the Host shell under this read-only session sandbox (stored with source: host).',
            items: {
              type: 'object',
              properties: {
                command: { type: 'string' },
                cwd: { type: 'string' },
                timeoutMs: { type: 'integer' },
              },
              required: ['command', 'cwd'],
              additionalProperties: false,
            },
          },
        },
        required: ['runId', 'gate', 'status', 'justification'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            runId: { type: 'string' },
            gate: { type: 'string' },
            status: { type: 'string' },
            evidenceRecorded: { type: 'integer' },
            evidenceIds: { type: 'array', items: { type: 'string' } },
          },
          required: ['runId', 'gate', 'status', 'evidenceRecorded', 'evidenceIds'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text:
              `evaluator_gate_set(${value.runId}): ${value.gate}=${value.status}; ` +
              `${value.evidenceRecorded} evidence block(s) recorded${value.evidenceIds.length ? ` [${value.evidenceIds.join(', ')}]` : ''}.`,
          }]
        },
      },
      async execute(args, exec) {
        const { agent } = requireReadOnlyEvaluator(ctx, exec)
        const runId = validateRunId(args?.runId)
        const gate = args?.gate
        if (!GATES.includes(gate)) throw new ToolInputError(`gate must be one of ${GATES.join(', ')}`)
        const status = args?.status
        if (!STATUSES.includes(status)) throw new ToolInputError(`status must be one of ${STATUSES.join(', ')}`)
        const justification = requireNonEmptyString(args?.justification, 'justification', 2000)
        if (containsSecretShape(justification)) refuseSecret('justification')
        const expectedExitCodes = validateExpectedExitCodes(args?.expectedExitCodes)
        const modelInputs = normalizeModelEvidenceInput(args?.evidence)
        const hostCaptures = normalizeHostCapturesInput(args?.hostCaptures)
        let remainingRisk = ''
        if (status === 'WAIVED') {
          remainingRisk = requireNonEmptyString(args?.remainingRisk, 'remainingRisk', MAX_REMAINING_RISK)
          if (containsSecretShape(remainingRisk)) refuseSecret('remainingRisk')
        }
        if (gate === 'G0' && status === 'WAIVED') {
          throw new ToolInputError('G0 cannot be WAIVED; G0 must lock scope with PASS and evidence')
        }
        const state = await readRun(runId)
        if (state.status !== 'active') throw new ToolInputError(`run "${runId}" is already ${state.status}`)
        if (status === 'N/A') await assertNaEligible(gate, state)
        let waiver = null
        if (status === 'WAIVED') {
          waiver = await requestWaiverApproval(ctx, exec, agent, { gate, justification, remainingRisk })
        }
        const baseCount = state.evidence?.length ?? 0
        const newEvidence = await collectEvidenceBlocks(ctx, exec, agent, gate, modelInputs, hostCaptures, baseCount)
        assertPassEvidence(status, gate, newEvidence, expectedExitCodes)
        const evidenceIds = newEvidence.map((item) => item.id)
        const updated = nowIso()
        state.evidence = [...(state.evidence ?? []), ...newEvidence]
        state.gates = state.gates ?? {}
        state.gates[gate] = {
          status,
          justification,
          evidenceIds,
          expectedExitCodes,
          ...(waiver === null ? {} : { waiver }),
          updatedAt: updated,
        }
        state.updatedAt = updated
        state.updatedAtMs = Date.now()
        await writeJsonAtomic(runFileFor(runId), state)
        return { runId, gate, status, evidenceRecorded: newEvidence.length, evidenceIds }
      },
    },
    {
      name: 'evaluator_fix_round',
      description:
        'Record one targeted fix round in the Evaluator run ledger (maximum three rounds per run). Requires ' +
        'Evaluator Mode and a read-only session. The tool does not send the request; it records the round, gate, ' +
        'reason, request text and optional target cursor for auditability.',
      parameters: {
        type: 'object',
        properties: {
          runId: { type: 'string' },
          gate: { type: 'string', enum: [...GATES] },
          reason: { type: 'string', description: 'Exact failed condition being fixed.' },
          request: { type: 'string', description: 'Self-contained fix request sent to the Coordinator.' },
          cursor: { type: 'integer', minimum: -1 },
        },
        required: ['runId', 'gate', 'reason', 'request'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            runId: { type: 'string' },
            round: { type: 'integer' },
            remainingRounds: { type: 'integer' },
          },
          required: ['runId', 'round', 'remainingRounds'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text: `evaluator_fix_round(${value.runId}): recorded round ${value.round}/3 (${value.remainingRounds} remaining).`,
          }]
        },
      },
      async execute(args, exec) {
        const { agent } = requireReadOnlyEvaluator(ctx, exec)
        const runId = validateRunId(args?.runId)
        const gate = args?.gate
        if (!GATES.includes(gate)) throw new ToolInputError(`gate must be one of ${GATES.join(', ')}`)
        const reason = requireNonEmptyString(args?.reason, 'reason', 2000)
        const request = requireNonEmptyString(args?.request, 'request', 8000)
        if (containsSecretShape(reason)) refuseSecret('reason')
        if (containsSecretShape(request)) refuseSecret('request')
        const cursor = args?.cursor === undefined ? null : optionalInteger(args.cursor, 'cursor', -1, null)
        const state = await readRun(runId)
        if (state.status !== 'active') throw new ToolInputError(`run "${runId}" is already ${state.status}`)
        const rounds = state.rounds ?? []
        if (rounds.length >= MAX_FIX_ROUNDS) {
          throw new ToolInputError(`maximum ${MAX_FIX_ROUNDS} fix rounds reached; report BLOCKED with exact missing proof`)
        }
        const round = rounds.length + 1
        const openedAt = nowIso()
        state.rounds = [...rounds, {
          round,
          gate,
          reason,
          request,
          cursor,
          openedAt,
          sessionId: agent.session.id,
        }]
        state.updatedAt = openedAt
        state.updatedAtMs = Date.now()
        await writeJsonAtomic(runFileFor(runId), state)
        return { runId, round, remainingRounds: MAX_FIX_ROUNDS - round }
      },
    },
    {
      name: 'evaluator_run_finalize',
      description:
        'Finalize the Evaluator run ledger and write report.md beside run.json. A PASS verdict requires G0 PASS ' +
        'with evidence, every of G1, G2, G3, G4, G5, G_BUDGET, GN recorded as PASS, human-approved WAIVED, or ' +
        'G_BUDGET N/A when there is no Git repository, and at least one verification gate actually PASS. ' +
        'Residual and waiver items are recorded verbatim. Evaluator Mode + read-only required.',
      parameters: {
        type: 'object',
        properties: {
          runId: { type: 'string' },
          verdict: { type: 'string', enum: [...VERDICTS] },
          summary: { type: 'string' },
          residual: { type: 'array', items: { type: 'string' } },
        },
        required: ['runId', 'verdict', 'summary'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            runId: { type: 'string' },
            verdict: { type: 'string' },
            status: { type: 'string' },
            reportPath: { type: 'string' },
          },
          required: ['runId', 'verdict', 'status', 'reportPath'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text: `evaluator_run_finalize(${value.runId}): VERDICT ${value.verdict}; status=${value.status}; report=${value.reportPath}`,
          }]
        },
      },
      async execute(args, exec) {
        requireReadOnlyEvaluator(ctx, exec)
        const runId = validateRunId(args?.runId)
        const verdict = args?.verdict
        if (!VERDICTS.includes(verdict)) throw new ToolInputError(`verdict must be one of ${VERDICTS.join(', ')}`)
        const summary = requireNonEmptyString(args?.summary, 'summary', 8000)
        if (containsSecretShape(summary)) refuseSecret('summary')
        const residualInput = args?.residual
        if (residualInput !== undefined && !Array.isArray(residualInput)) {
          throw new ToolInputError('residual must be an array of strings when supplied')
        }
        const residual = (residualInput ?? []).map((entry, index) => {
          const text = requireNonEmptyString(entry, `residual[${index}]`, 4000)
          if (containsSecretShape(text)) refuseSecret(`residual[${index}]`)
          return text
        })
        const state = await readRun(runId)
        if (state.status !== 'active') throw new ToolInputError(`run "${runId}" is already ${state.status}`)
        if (verdict === 'PASS') {
          const problems = []
          const g0 = state.gates?.G0
          if (!g0 || g0.status !== 'PASS') problems.push('G0 (missing or not PASS)')
          else problems.push(...validateStoredPassEvidence(state, 'G0', g0))
          let verificationPasses = 0
          for (const gate of REQUIRED_FINAL_GATES) {
            const entry = state.gates?.[gate]
            if (!entry) {
              problems.push(`${gate} (missing)`)
              continue
            }
            if (entry.status === 'PASS') {
              const gateProblems = validateStoredPassEvidence(state, gate, entry)
              if (gateProblems.length > 0) problems.push(...gateProblems)
              else verificationPasses += 1
            } else if (entry.status === 'WAIVED') {
              const waiverProblem = validateStoredWaiver(entry, gate)
              if (waiverProblem !== null) problems.push(waiverProblem)
            } else if (entry.status === 'N/A') {
              if (gate !== 'G_BUDGET') problems.push(`${gate} (N/A not allowed)`)
              else if (await isGitRepositoryPath(state.scope?.path)) problems.push('G_BUDGET (N/A not allowed for Git repository)')
            } else {
              problems.push(`${gate} (${String(entry.status ?? 'invalid')})`)
            }
          }
          if (problems.length > 0) {
            throw new ToolInputError(`cannot finalize PASS; ${problems.join('; ')}`)
          }
          if (verificationPasses === 0) {
            throw new ToolInputError(
              'cannot finalize PASS; at least one verification gate (G1, G2, G3, G4, G5, G_BUDGET, GN) must be PASS',
            )
          }
        }
        const finalizedAt = nowIso()
        state.status = 'finalized'
        state.result = { verdict, summary, residual, finalizedAt }
        state.updatedAt = finalizedAt
        state.updatedAtMs = Date.now()
        const dir = runDirFor(runId)
        const reportPath = path.join(dir, 'report.md')
        await writeJsonAtomic(runFileFor(runId), state)
        await fs.writeFile(reportPath, renderReport(state), { mode: 0o600 })
        await fs.chmod(reportPath, 0o600)
        return { runId, verdict, status: state.status, reportPath }
      },
    },
    {
      name: 'evaluator_run_show',
      description:
        'Read an Evaluator run ledger. Pass runId, or omit it to read the latest run recorded for this ' +
        'Evaluator session. includeEvidence defaults to false (evidence metadata only); true includes the ' +
        'stored verbatim output blocks. Evaluator Mode required.',
      parameters: {
        type: 'object',
        properties: {
          runId: { type: 'string' },
          includeEvidence: { type: 'boolean' },
        },
        required: [],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            runId: { type: 'string' },
            status: { type: 'string' },
            json: { type: 'string' },
          },
          required: ['runId', 'status', 'json'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: value.json }]
        },
      },
      async execute(args, exec) {
        const agent = requireEvaluator(ctx, exec)
        const includeEvidence = optionalBoolean(args?.includeEvidence, 'includeEvidence', false)
        let state
        if (args?.runId === undefined) state = await latestRunForSession(agent.session.id)
        else state = await readRun(validateRunId(args.runId))
        const view = JSON.parse(JSON.stringify(state))
        if (!includeEvidence) {
          view.evidence = (view.evidence ?? []).map(item => {
            const copy = { ...item }
            delete copy.output
            return copy
          })
        }
        return {
          runId: state.runId,
          status: state.status,
          json: JSON.stringify(view, null, 2),
        }
      },
    },
    {
      name: 'egm_reviewer_retire',
      description:
        'EGM mode only: retire one live Goldfish reviewer child created by this EGM session, disposing its ' +
        'activation and releasing maxActiveSubagents capacity. Only descendants of the calling EGM session are ' +
        'eligible. Settled local reviewer children are also auto-retired by DSH natural settlement; use this to ' +
        'stop/stale-clean a running or retained reviewer after capturing its findings. Does not delete history.',
      parameters: {
        type: 'object',
        properties: {
          subagentId: { type: 'string', minLength: 1, description: 'Reviewer child session id returned by egm_reviewer.' },
        },
        required: ['subagentId'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            subagentId: { type: 'string' },
            retired: { type: 'boolean' },
            reason: { type: 'string' },
          },
          required: ['subagentId', 'retired', 'reason'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text: `egm_reviewer_retire(${value.subagentId}): retired=${value.retired}${value.reason ? ` (${value.reason})` : ''}`,
          }]
        },
      },
      async execute(args, exec) {
        const agent = callerAgent(exec)
        const preset = activePreset(ctx, agent)
        if (preset !== 'egr') {
          throw new ToolInputError(`egm_reviewer_retire requires EGM mode (active preset: ${preset ?? 'unknown'})`)
        }
        const subagentId = requireNonEmptyString(args?.subagentId, 'subagentId', 200)
        const subagents = ctx.get?.('subagents') ?? ctx.subagents
        if (!subagents || typeof subagents.retireDescendant !== 'function') {
          throw new ToolInputError('Host subagent retirement is unavailable (retire patch missing or service unavailable)')
        }
        const result = await subagents.retireDescendant(agent, subagentId)
        return {
          subagentId,
          retired: result?.retired === true,
          reason: typeof result?.reason === 'string' ? result.reason : '',
        }
      },
    },
    {
      name: 'rulebook_read',
      description:
        'Read the universal Taste or Agent Rules rulebook (available to every session). Use before UI/UX/design/layout work, code changes, or delegation. The same rules are injected into the system prompt for every preset; only Custodian Mode may edit them.',
      parameters: {
        type: 'object',
        properties: {
          file: { type: 'string', enum: [...RULEBOOK_FILES], description: 'Rulebook file: taste or agent-rules.' },
        },
        required: ['file'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            file: { type: 'string' },
            text: { type: 'string' },
          },
          required: ['file', 'text'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: value.text }]
        },
      },
      async execute(args, exec) {
        callerAgent(exec)
        const file = normalizeRulebookFile(args?.file)
        const text = await readRulebook(file)
        return { file, text }
      },
    },
    {
      name: 'rulebook_search',
      description:
        'Search the universal Taste / Agent Rules rulebook for matching text. Returns bounded file/line matches; available to every session.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', minLength: 1, description: 'Case-insensitive literal text to find.' },
          file: { type: 'string', enum: [...RULEBOOK_FILES], description: 'Optional rulebook file to search; omit for both.' },
        },
        required: ['query'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            query: { type: 'string' },
            matches: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  file: { type: 'string' },
                  line: { type: 'integer' },
                  text: { type: 'string' },
                },
                required: ['file', 'line', 'text'],
                additionalProperties: false,
              },
            },
          },
          required: ['query', 'matches'],
          additionalProperties: false,
        },
        render(_args, value) {
          if (value.matches.length === 0) return [{ type: 'text', text: `No rulebook matches for ${JSON.stringify(value.query)}.` }]
          return [{
            type: 'text',
            text: value.matches.map(match => `${match.file}:${match.line}: ${match.text}`).join('\n'),
          }]
        },
      },
      async execute(args, exec) {
        callerAgent(exec)
        const query = requireNonEmptyString(args?.query, 'query', 200)
        const files = args?.file === undefined ? [...RULEBOOK_FILES] : [normalizeRulebookFile(args.file)]
        const needle = query.toLowerCase()
        const matches = []
        for (const file of files) {
          const content = await readRulebook(file)
          const lines = content.split(/\r?\n/u)
          for (const [index, line] of lines.entries()) {
            if (line.toLowerCase().includes(needle)) {
              matches.push({ file, line: index + 1, text: line.slice(0, 500) })
              if (matches.length >= 50) break
            }
          }
          if (matches.length >= 50) break
        }
        return { query, matches }
      },
    },
    {
      name: 'qa_evidence_write',
      description:
        'QA/EGM (egr) and User Tester (user-tester) only: write a plain-text report inside the single configured QA ' +
        'evidence folder outside the project. Read-only role session required. Rejects absolute paths, traversal, ' +
        'symlink escapes, secret-shaped text and oversized content. Project files are never writable through this tool.',
      parameters: {
        type: 'object',
        properties: {
          filename: {
            type: 'string',
            minLength: 1,
            description: 'Relative path inside the QA evidence folder, e.g. "run-1/phone-360x640-report.md".',
          },
          content: { type: 'string', description: 'UTF-8 report text; secrets must be redacted as [REDACTED].' },
          append: { type: 'boolean', description: 'Append to an existing evidence file instead of replacing it. Defaults to false.' },
        },
        required: ['filename', 'content'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            relativePath: { type: 'string' },
            path: { type: 'string' },
            bytes: { type: 'integer' },
            sha256: { type: 'string' },
            append: { type: 'boolean' },
            writtenAt: { type: 'string' },
            sessionId: { type: 'string' },
          },
          required: ['relativePath', 'path', 'bytes', 'sha256', 'append', 'writtenAt', 'sessionId'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text:
              `qa_evidence_write: ${value.relativePath} (${value.bytes} bytes, sha256=${value.sha256}, ` +
              `append=${value.append}) at ${value.path} from session ${value.sessionId}.`,
          }]
        },
      },
      async execute(args, exec) {
        const agent = requireQaEvidenceRole(ctx, exec)
        const filename = validateQaEvidenceFilename(args?.filename)
        const content = args?.content
        if (typeof content !== 'string') throw new ToolInputError('content must be a string')
        if (containsSecretShape(content)) refuseSecret('content')
        const append = optionalBoolean(args?.append, 'append', false)
        const contentBytes = Buffer.byteLength(content, 'utf8')
        if (!append && contentBytes > MAX_QA_EVIDENCE_BYTES) {
          throw new ToolInputError(`content must be at most ${MAX_QA_EVIDENCE_BYTES} bytes`)
        }
        const root = qaEvidenceRoot()
        await fs.mkdir(root, { recursive: true, mode: 0o700 })
        try { await fs.chmod(root, 0o700) } catch { /* best effort on existing root */ }
        const rootReal = await fs.realpath(root)
        const target = path.resolve(rootReal, filename)
        if (target === rootReal || !target.startsWith(rootReal + path.sep)) {
          throw new ToolInputError('filename resolves outside the QA evidence folder')
        }
        const parent = path.dirname(target)
        await fs.mkdir(parent, { recursive: true, mode: 0o700 })
        const parentReal = await fs.realpath(parent)
        if (parentReal !== rootReal && !parentReal.startsWith(rootReal + path.sep)) {
          throw new ToolInputError('filename parent resolves outside the QA evidence folder (symlink refused)')
        }
        let existingSize = 0
        try {
          const stat = await fs.lstat(target)
          if (stat.isSymbolicLink()) throw new ToolInputError('evidence target must not be a symlink')
          if (!stat.isFile()) throw new ToolInputError('evidence target must be a regular file')
          existingSize = stat.size
        } catch (error) {
          if (error instanceof ToolInputError) throw error
          if (error?.code !== 'ENOENT') throw error
        }
        if (append && existingSize + contentBytes > MAX_QA_EVIDENCE_BYTES) {
          throw new ToolInputError(`appended content would exceed ${MAX_QA_EVIDENCE_BYTES} bytes for this evidence file`)
        }
        const baseFlags = fsConstants.O_WRONLY | fsConstants.O_CREAT | (append ? fsConstants.O_APPEND : fsConstants.O_TRUNC)
        const flags = fsConstants.O_NOFOLLOW ? (baseFlags | fsConstants.O_NOFOLLOW) : baseFlags
        let handle
        try {
          handle = await fs.open(target, flags, 0o600)
          await handle.writeFile(content, 'utf8')
        } catch (error) {
          throw new ToolInputError(
            `qa_evidence_write failed for ${filename}: ${error instanceof Error ? error.message : String(error)}`,
          )
        } finally {
          if (handle) await handle.close().catch(() => {})
        }
        await fs.chmod(target, 0o600)
        const finalBytes = append ? await fs.readFile(target) : Buffer.from(content, 'utf8')
        return {
          relativePath: filename,
          path: target,
          bytes: finalBytes.length,
          sha256: sha256Hex(finalBytes),
          append,
          writtenAt: nowIso(),
          sessionId: agent.session.id,
        }
      },
    },
    {
      name: 'rulebook_add',
      description:
        'Custodian Mode only: add one recorded rule to the universal Taste or Agent Rules rulebook with a stable ID, section, severity, scope and change-log entry. Requires a live human Approve selection in the Host UI prompt showing the exact rule line; custom text/skip/close/unanswered cancels and saves nothing. Refuses writes that would exceed the rulebook prompt cap. Does not modify target code; secrets are rejected.',
      parameters: {
        type: 'object',
        properties: {
          file: { type: 'string', enum: [...RULEBOOK_FILES] },
          section: { type: 'string', description: 'Existing or new markdown section heading.' },
          rule: { type: 'string', description: 'The rule/preference text in one concise statement.' },
          scope: { type: 'string', description: 'Optional applicability scope (default global).' },
          reason: { type: 'string', description: 'Optional rationale/example.' },
          severity: { type: 'string', enum: ['hard', 'preference'], description: 'hard prohibition or preference; default preference.' },
        },
        required: ['file', 'section', 'rule'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            file: { type: 'string' },
            id: { type: 'string' },
            section: { type: 'string' },
            line: { type: 'string' },
            path: { type: 'string' },
          },
          required: ['file', 'id', 'section', 'line', 'path'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: `Recorded ${value.id} in ${value.file}.md (${value.section}): ${value.line}\nPath: ${value.path}` }]
        },
      },
      async execute(args, exec) {
        const agent = await requireCustodian(ctx, exec)
        const file = normalizeRulebookFile(args?.file)
        const section = singleLine(args?.section, 'section', 80)
        const rule = singleLine(args?.rule, 'rule', 4000)
        const scope = args?.scope === undefined ? 'global' : singleLine(args.scope, 'scope', 120)
        const reason = args?.reason === undefined ? '' : singleLine(args.reason, 'reason', 1000)
        const severity = args?.severity === undefined ? 'preference' : args.severity
        if (severity !== 'hard' && severity !== 'preference') throw new ToolInputError('severity must be hard or preference')
        for (const [label, text] of [['section', section], ['rule', rule], ['scope', scope], ['reason', reason]]) {
          if (containsSecretShape(text)) refuseSecret(`rule.${label}`)
        }
        let content = await readRulebook(file)
        const id = nextRuleId(content, file)
        const line = formatRuleLine({ id, severity, scope, rule, reason })
        content = insertIntoSection(content, section, line)
        content = appendChangeLog(content, `- ${nowIso()} — added [${id}] (${severity}, ${scope}) by Custodian session ${agent.session.id} (human-approved UI)`)
        assertRulebookFits(file, content)
        await requestRulebookApproval(ctx, exec, { action: 'add', file, id, line })
        await writeRulebook(file, content)
        return { file, id, section, line, path: rulebookFileFor(file) }
      },
    },
    {
      name: 'rulebook_update',
      description:
        'Custodian Mode only: update an existing recorded rule by ID (rule, scope, reason, or severity), preserving its ID and appending a change-log entry. Requires a live human Approve selection in the Host UI prompt showing the previous and exact new rule lines; custom text/skip/close/unanswered cancels and saves nothing. Refuses writes that would exceed the rulebook prompt cap. Secrets are rejected.',
      parameters: {
        type: 'object',
        properties: {
          file: { type: 'string', enum: [...RULEBOOK_FILES] },
          id: { type: 'string', description: 'Existing rule ID (T-0001 or A-0001).' },
          rule: { type: 'string', description: 'Replacement rule text; omit to keep current text.' },
          scope: { type: 'string', description: 'Optional replacement scope.' },
          reason: { type: 'string', description: 'Optional replacement rationale.' },
          severity: { type: 'string', enum: ['hard', 'preference'], description: 'Optional replacement severity.' },
        },
        required: ['file', 'id'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            file: { type: 'string' },
            id: { type: 'string' },
            line: { type: 'string' },
            path: { type: 'string' },
          },
          required: ['file', 'id', 'line', 'path'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: `Updated ${value.id} in ${value.file}.md: ${value.line}\nPath: ${value.path}` }]
        },
      },
      async execute(args, exec) {
        const agent = await requireCustodian(ctx, exec)
        const file = normalizeRulebookFile(args?.file)
        const id = requireNonEmptyString(args?.id, 'id', 32)
        if (!new RegExp(`^${rulebookPrefix(file)}-\\d{1,6}$`).test(id)) {
          throw new ToolInputError(`id must look like ${rulebookPrefix(file)}-0001`)
        }
        const content = await readRulebook(file)
        const lines = content.split(/\r?\n/u)
        const index = lines.findIndex(line => line.trimStart().startsWith(`- [${id}] `))
        if (index < 0) throw new ToolInputError(`rule ${id} was not found in ${file}.md`)
        const existing = parseRuleLine(lines[index].trim(), file, id)
        if (existing === null) throw new ToolInputError(`rule ${id} has an unrecognized format and cannot be updated safely`)
        const rule = args?.rule === undefined ? existing.rule : singleLine(args.rule, 'rule', 4000)
        const scope = args?.scope === undefined ? existing.scope : singleLine(args.scope, 'scope', 120)
        const reason = args?.reason === undefined ? existing.reason : singleLine(args.reason, 'reason', 1000)
        const severity = args?.severity === undefined ? existing.severity : args.severity
        if (severity !== 'hard' && severity !== 'preference') throw new ToolInputError('severity must be hard or preference')
        for (const [label, text] of [['rule', rule], ['scope', scope], ['reason', reason]]) {
          if (containsSecretShape(text)) refuseSecret(`rule.${label}`)
        }
        const previousLine = lines[index].trim()
        const line = formatRuleLine({ id, severity, scope, rule, reason })
        lines[index] = line
        let updated = lines.join('\n')
        updated = appendChangeLog(updated, `- ${nowIso()} — updated [${id}] by Custodian session ${agent.session.id} (human-approved UI)`)
        assertRulebookFits(file, updated)
        await requestRulebookApproval(ctx, exec, { action: 'update', file, id, line, previousLine })
        await writeRulebook(file, updated)
        return { file, id, line, path: rulebookFileFor(file) }
      },
    },
    {
      name: 'playwright_target_approve',
      description:
        'Approve one exact Playwright test target origin for this running service only. Allowed for QA/EGM (egr) and Reviewer (evaluator) ' +
        'sessions. The live UI approval card shows the exact origin and requires the human to select the exact Approve option with no ' +
        'custom text; typed text (including Approve/No), Reject, Skip, close, or no answer approves nothing. Targets on DSH/internal ' +
        'ports or hosts (including DSH/internal ports, localhost, private/link-local/internal addresses), or hostnames ' +
        'resolving to non-public addresses are refused before the card. Approval is in memory only and is lost on restart (fail closed); ' +
        'the guard proxy allows only approved exact origins and blocks redirects/new tabs/page requests to everything else.',
      parameters: {
        type: 'object',
        properties: {
          target: {
            type: 'string',
            description: 'Exact target URL or origin to approve, for example http://127.0.0.1:4321.',
          },
        },
        required: ['target'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            origin: { type: 'string' },
            approved: { type: 'boolean' },
            alreadyApproved: { type: 'boolean' },
            targets: { type: 'array', items: { type: 'string' } },
          },
          required: ['origin', 'approved', 'alreadyApproved', 'targets'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text: `playwright_target_approve: ${value.origin} approved=${value.approved}; alreadyApproved=${value.alreadyApproved}; ` +
              `approved targets=[${value.targets.join(', ')}]`,
          }]
        },
      },
      async execute(args, exec) {
        const agent = callerAgent(exec)
        const preset = activePreset(ctx, agent)
        if (!PLAYWRIGHT_TARGET_APPROVER_PRESETS.includes(preset ?? '')) {
          throw new ToolInputError(
            `playwright_target_approve requires QA/EGM (egr) or Reviewer (evaluator) preset; active preset: ${preset ?? 'unknown'}`,
          )
        }
        let origin
        try {
          origin = await assertTargetApprovable(args?.target)
        } catch (error) {
          if (error instanceof PlaywrightGuardError) throw new ToolInputError(error.message)
          throw error
        }
        if (playwrightTargetState.has(origin)) {
          return { origin, approved: true, alreadyApproved: true, targets: playwrightTargetState.list() }
        }
        const userQuestions = serviceOf(ctx, 'userQuestions')
        if (!userQuestions || typeof userQuestions.ask !== 'function') {
          throw new ToolInputError(
            'Playwright target approval requires the live Host userQuestions UI service, which is unavailable; no target was approved',
          )
        }
        const questionId = 'playwright-target-approval'
        const prompt = [
          'Approve this Playwright test target origin for this running service?',
          '',
          `Target origin: ${origin}`,
          '',
          'Select "Approve" to allow exactly this origin in the Playwright guard proxy. Only the exact Approve option counts; ' +
            'typed text including "Approve" or "No", Reject, Skip, close, or no answer approves nothing. No other origin becomes allowed, ' +
            'and approval is lost on service restart.',
        ].join('\n')
        let answer
        try {
          answer = await userQuestions.ask({
            questions: [{
              id: questionId,
              header: 'Approve Playwright target?',
              question: prompt,
              options: [
                { label: 'Approve', description: `Allow only ${origin} for Playwright; no other origin is approved.` },
                { label: 'Reject', description: 'Refuse; nothing is approved.' },
              ],
            }],
            agent,
            signal: exec.signal,
          })
        } catch (error) {
          throw new ToolInputError(
            `Playwright target approval was not granted: ${error instanceof Error ? error.message : String(error)}; no target was approved`,
          )
        }
        const items = Array.isArray(answer?.answers) ? answer.answers : []
        const item = items.find((entry) => entry && entry.id === questionId)
        if (!item) throw new ToolInputError('Playwright target approval was not granted: empty answer; no target was approved')
        const custom = typeof item.custom === 'string' ? item.custom.trim() : ''
        if (custom !== '') {
          throw new ToolInputError('Playwright target approval requires the exact Approve option; typed text does not approve; no target was approved')
        }
        const selected = Array.isArray(item.selected) ? item.selected.filter((value) => typeof value === 'string') : []
        if (selected.length !== 1 || selected[0] !== 'Approve') {
          throw new ToolInputError(
            `Playwright target approval was not granted (${selected.length === 0 ? 'no selection' : `selected ${JSON.stringify(selected[0])}`}); no target was approved`,
          )
        }
        playwrightTargetState.approve(origin)
        return { origin, approved: true, alreadyApproved: false, targets: playwrightTargetState.list() }
      },
    },
  ]
}

/** Register evaluator, Designer and rulebook tools plus the universal rulebook prompt section. */
export function apply(ctx, config) {
  const definitions = createToolDefinitions(ctx)
  for (const definition of definitions) {
    ctx.effect(() => ctx.tools.register(definition), `${name}: tool ${definition.name}`)
  }
  if (ctx.systemPrompt && typeof ctx.systemPrompt.section === 'function') {
    ctx.effect(() => ctx.systemPrompt.section({
      name: 'rulebook:universal-taste-agent',
      order: 900,
      interpolate: false,
      text: () => buildRulebookPrompt(),
    }), `${name}: universal rulebook prompt`)
  }
  if (ctx.tools && typeof ctx.tools.guard === 'function') {
    ctx.effect(
      () => ctx.tools.guard((exec) => qaToolRefusal(ctx, exec?.name, exec?.agent, exec?.arguments)),
      `${name}: QA Playwright + User Tester tool guard`,
    )
  }
  const guardConfig = config?.playwrightGuard
  if (guardConfig && typeof guardConfig === 'object') {
    const listenHost = typeof guardConfig.listenHost === 'string' && guardConfig.listenHost !== ''
      ? guardConfig.listenHost
      : PLAYWRIGHT_GUARD_PROXY_HOST
    const listenPort = Number.isInteger(guardConfig.listenPort)
      ? guardConfig.listenPort
      : PLAYWRIGHT_GUARD_PROXY_PORT
    const server = createPlaywrightProxyServer({
      state: playwrightTargetState,
      log: (line) => console.log(`[${name}] ${line}`),
    })
    ctx.effect(() => {
      server.on('error', (error) => {
        console.error(`[${name}] Playwright target guard proxy error: ${error instanceof Error ? error.message : String(error)}`)
      })
      server.listen(listenPort, listenHost, () => {
        let boundPort = listenPort
        try {
          const address = server.address()
          if (address && typeof address === 'object') boundPort = address.port
        } catch {
          // keep configured port in log
        }
        console.log(`[${name}] Playwright target guard proxy listening on http://${listenHost}:${boundPort}`)
      })
      return () => {
        try {
          server.close()
        } catch {
          // already closed
        }
      }
    }, `${name}: Playwright target guard proxy`)
  }
  if (typeof ctx.on === 'function') {
    const trackedRestrictedAgents = new Set()
    ctx.effect(() => ctx.on('tools/change', () => {
      for (const agent of trackedRestrictedAgents) {
        restrictDisallowedAgentTools(ctx, agent, trackedRestrictedAgents)
      }
    }), `${name}: late tool registration restrictions`)
    ctx.effect(() => ctx.on('agent/created', ({ agent } = {}) => {
      if (agent === undefined) return undefined
      lockRolePermissionAtStart(ctx, agent)
      restrictDisallowedAgentTools(ctx, agent, trackedRestrictedAgents)
      const guard = syncGraphifyCommandGuard(ctx, agent)
      if (guard && typeof guard.then === 'function') return Promise.resolve(guard).then(() => undefined)
      return undefined
    }), `${name}: read-only role permission lock at session start`)
    ctx.effect(() => ctx.on('agent-preset/selected', (sessionId, agentPreset) => {
      const agents = serviceOf(ctx, 'agents')
      const agent = agents?.get?.(sessionId)
      if (agent === undefined) return
      if (START_LOCKED_PRESETS.includes(agentPreset)) lockRolePermissionAtStart(ctx, agent)
      restrictDisallowedAgentTools(ctx, agent, trackedRestrictedAgents)
      const guard = syncGraphifyCommandGuard(ctx, agent)
      if (guard && typeof guard.then === 'function') return Promise.resolve(guard).then(() => undefined)
    }), `${name}: read-only role permission lock on preset selection`)
  }
  try {
    const logging = typeof ctx.get === 'function' ? ctx.get('logging') : undefined
    const line = `[${name}] registered ${definitions.length} tools (${definitions.map(definition => definition.name).join(', ')})`
    if (logging && typeof logging.log === 'function') logging.log(line)
    else console.log(line)
  } catch {
    // Logging must never break registration.
  }
}
