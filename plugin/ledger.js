/**
 * Durable KFlow run ledger persistence, evidence validation/capture, waiver
 * validation and report rendering helpers.
 */

import { constants as fsConstants, promises as fs } from 'node:fs'
import path from 'node:path'

import { containsSecretShape } from '../opencode-kentaur-flow/src/secret-patterns.js'

import {
  GATES,
  MAX_EVIDENCE_ITEMS,
  MAX_EVIDENCE_OUTPUT,
  MAX_EXPECTED_EXIT_CODES,
  MAX_RUN_ID,
  RUN_ID_RE,
  ToolInputError,
} from './constants.js'
import {
  isoTimestamp,
  ledgerRoot,
  nowIso,
  refuseSecret,
  requireNonEmptyString,
  serviceOf,
  sha256Hex,
} from './runtime.js'

export function validateRunId(value) {
  if (typeof value !== 'string' || value.length > MAX_RUN_ID || !RUN_ID_RE.test(value)) {
    throw new ToolInputError(`runId must match ${RUN_ID_RE} (max ${MAX_RUN_ID} characters)`)
  }
  return value
}

export function runDirFor(runId) {
  return path.join(ledgerRoot(), validateRunId(runId))
}

export function runFileFor(runId) {
  return path.join(runDirFor(runId), 'run.json')
}

export async function writeJsonAtomic(file, value) {
  const dir = path.dirname(file)
  await fs.mkdir(dir, { recursive: true, mode: 0o700 })
  const temp = `${file}.tmp-${process.pid}-${Date.now()}`
  await fs.writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  await fs.chmod(temp, 0o600)
  await fs.rename(temp, file)
}

export async function readRun(runId) {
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

export async function latestRunForSession(sessionId) {
  const root = ledgerRoot()
  let entries
  try {
    entries = await fs.readdir(root, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') throw new ToolInputError('no kflow runs have been recorded')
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
  if (!best) throw new ToolInputError(`no kflow run is recorded for this session (${sessionId})`)
  return best
}


export function validateScope(scope) {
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

export function validateEvidenceInput(item, index) {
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

export function validateExpectedExitCodes(value) {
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

export function validateHostCaptureInput(item, index) {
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

export function normalizeModelEvidenceInput(input) {
  if (input === undefined) return []
  if (!Array.isArray(input)) throw new ToolInputError('evidence must be an array when supplied')
  if (input.length > MAX_EVIDENCE_ITEMS) {
    throw new ToolInputError(`evidence may contain at most ${MAX_EVIDENCE_ITEMS} items`)
  }
  return input.map((item, index) => validateEvidenceInput(item, index))
}

export function normalizeHostCapturesInput(input) {
  if (input === undefined) return []
  if (!Array.isArray(input)) throw new ToolInputError('hostCaptures must be an array when supplied')
  if (input.length > MAX_EVIDENCE_ITEMS) {
    throw new ToolInputError(`hostCaptures may contain at most ${MAX_EVIDENCE_ITEMS} items`)
  }
  return input.map((item, index) => validateHostCaptureInput(item, index))
}

export async function captureHostEvidence(ctx, exec, agent, capture, index) {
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

export async function collectEvidenceBlocks(ctx, exec, agent, gate, modelInputs, hostCaptures, baseCount) {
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

export function assertPassEvidence(status, gate, evidenceBlocks, expectedExitCodes) {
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

export async function isGitRepositoryPath(targetPath) {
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

export async function assertNaEligible(gate, state) {
  if (gate !== 'G_BUDGET') {
    throw new ToolInputError(
      `N/A is not allowed for ${gate}; record PASS with evidence or use WAIVED after human UI approval`,
    )
  }
  if (await isGitRepositoryPath(state.scope?.path)) {
    throw new ToolInputError('N/A is not allowed for G_BUDGET because the locked scope contains a Git repository')
  }
}


export function validateStoredWaiver(entry, gate) {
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

export function validateStoredPassEvidence(state, gate, entry) {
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

export function renderReport(state) {
  const lines = []
  lines.push(`# KFlow verdict — ${state.runId}`)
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

