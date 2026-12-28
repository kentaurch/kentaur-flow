/**
 * Session naming and project-code helpers for the cross-harness session bridge.
 *
 * Naming convention (required for Coordinator-created role sessions):
 *   (Harness Code) - (Project Code): (Agent Role)
 * Example: DSH - KT: QA
 */

import { promises as fs } from 'node:fs'
import path from 'node:path'

export const HARNESS_CODES = Object.freeze({
  dsh: 'DSH',
  opencode: 'OPD',
  openhands: 'OHD',
  openharness: 'OHR',
  goose: 'GOO',
  hermesagent: 'HMA',
  openclaw: 'CLW',
  cline: 'CLN',
})

export const HARNESS_ALIASES = Object.freeze({
  dsh: 'dsh',
  deepseek: 'dsh',
  'deepseek-harness': 'dsh',
  opd: 'opencode',
  opencode: 'opencode',
  'opencode-desktop': 'opencode',
  ohd: 'openhands',
  openhands: 'openhands',
  'open-hands': 'openhands',
  ohr: 'openharness',
  openharness: 'openharness',
  'open-harness': 'openharness',
  goo: 'goose',
  goose: 'goose',
  'goose-ai': 'goose',
  hma: 'hermesagent',
  hermes: 'hermesagent',
  hermesagent: 'hermesagent',
  'hermes-agent': 'hermesagent',
  clw: 'openclaw',
  openclaw: 'openclaw',
  cln: 'cline',
  cline: 'cline',
})

export const ROLE_TITLES = Object.freeze({
  kflow: 'Leader',
  orchestrator: 'Coordinator',
  designer: 'Designer',
  'deep-scan-editor': 'DS Editor',
  'wide-scan-editor': 'WS Editor',
  research: 'Researcher',
  egm: 'QA',
  custodian: 'Keeper',
  tester: 'Tester',
  cybersecurity: 'Pentester',
  teaching: 'Trainer',
})

export const TITLE_ROLE_LABELS = Object.freeze(Object.values(ROLE_TITLES))
const TITLE_ROLE_SET = new Set(TITLE_ROLE_LABELS)
const PROJECT_CODE_RE = /^[A-Z][A-Z0-9]{1,7}$/u
const HARNESS_CODE_SET = new Set(Object.values(HARNESS_CODES))

export const SESSION_TITLE_RE = /^([A-Z]{2,8}) - ([A-Z][A-Z0-9]{1,7}): ([A-Za-z][A-Za-z0-9 ]*)$/u

/** Normalize a harness id or code; returns null when unknown/empty. */
export function normalizeHarnessId(raw) {
  if (typeof raw !== 'string') return null
  const key = raw.trim().toLowerCase()
  if (key === '') return null
  return HARNESS_ALIASES[key] ?? null
}

/** Return the fixed harness code for a normalized harness id. */
export function harnessCodeFor(harness) {
  const id = normalizeHarnessId(harness)
  return id === null ? null : HARNESS_CODES[id] ?? null
}

/** Return the naming role label for a preset id. */
export function roleTitleForPreset(preset) {
  return typeof preset === 'string' && typeof ROLE_TITLES[preset] === 'string'
    ? ROLE_TITLES[preset]
    : null
}

/** Validate a project code such as KT, KS, KF or a future uppercase code. */
export function validateProjectCode(code) {
  if (typeof code !== 'string') return null
  const normalized = code.trim().toUpperCase()
  return PROJECT_CODE_RE.test(normalized) ? normalized : null
}

/** Build the required role-session title, or null when inputs are incomplete. */
export function buildRoleSessionTitle({ harness, projectCode, agentPreset }) {
  const harnessId = normalizeHarnessId(harness)
  const code = harnessId === null ? null : HARNESS_CODES[harnessId]
  const project = validateProjectCode(projectCode)
  const role = roleTitleForPreset(agentPreset)
  if (code === null || project === null || role === null) return null
  return `${code} - ${project}: ${role}`
}

/** Parse a candidate title into its naming parts. */
export function parseSessionTitle(title) {
  if (typeof title !== 'string') return null
  const match = SESSION_TITLE_RE.exec(title.trim())
  if (!match) return null
  const [, harnessCode, projectCode, roleTitle] = match
  return {
    harnessCode,
    harnessKnown: HARNESS_CODE_SET.has(harnessCode),
    projectCode,
    roleTitle,
    roleKnown: TITLE_ROLE_SET.has(roleTitle),
  }
}

/**
 * Check whether a title is the exact required title for a role session.
 * Returns { ok, expected, parsed, reason }.
 */
export function validateRoleSessionTitle(title, { harness, projectCode, agentPreset }) {
  const expected = buildRoleSessionTitle({ harness, projectCode, agentPreset })
  const parsed = parseSessionTitle(title)
  if (expected === null) {
    return { ok: false, expected: null, parsed, reason: 'harness, project code or role is unknown' }
  }
  if (typeof title !== 'string' || title !== expected) {
    return { ok: false, expected, parsed, reason: `expected exactly ${JSON.stringify(expected)}` }
  }
  return { ok: true, expected, parsed, reason: null }
}

/**
 * Infer a safe uppercase project code from a workspace directory name.
 * Example: kentaur-flow -> KF; kentaursoft-01 -> KE01.
 * Returns null when no valid 2-8 character code can be derived.
 */
export function inferProjectCode(workspace) {
  if (typeof workspace !== 'string' || workspace.trim() === '') return null
  const base = path.basename(path.resolve(workspace.trim()))
  if (base === '' || base === path.sep) return null
  const tokens = base.split(/[^A-Za-z0-9]+/u).filter(Boolean)
  if (tokens.length === 0) return null
  const alpha = tokens.filter((token) => /[A-Za-z]/u.test(token))
  const numeric = tokens.filter((token) => /^[0-9]+$/u.test(token))
  if (alpha.length === 0) return null
  let letters = ''
  if (alpha.length === 1) letters = alpha[0].replace(/[^A-Za-z]/gu, '').slice(0, 2).toUpperCase()
  else letters = alpha.slice(0, 4).map((token) => token.replace(/[^A-Za-z]/gu, '')[0].toUpperCase()).join('')
  const digits = numeric.join('')
  let code = `${letters}${digits}`.replace(/[^A-Z0-9]/gu, '').slice(0, 8)
  if (code === '') return null
  if (!/^[A-Z]/u.test(code)) code = `K${code}`.slice(0, 8)
  if (code.length === 1) code = `${code}X`
  return validateProjectCode(code)
}

/** Find and read a bounded JSON project config under cwd (never outside it). */
async function readProjectConfig(cwd, fsImpl = fs) {
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) return null
  const candidates = [
    path.join(cwd, '.kentaur-flow.json'),
    path.join(cwd, '.kentaur-flow', 'project.json'),
    path.join(cwd, '.kentaur-flow', 'config.json'),
  ]
  for (const file of candidates) {
    try {
      const stat = await fsImpl.lstat(file)
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16384) continue
      if (typeof fsImpl.realpath === 'function') {
        const [realCwd, realFile] = await Promise.all([fsImpl.realpath(cwd), fsImpl.realpath(file)])
        if (realFile !== realCwd && !realFile.startsWith(realCwd + path.sep)) continue
      }
      const text = await fsImpl.readFile(file, 'utf8')
      const parsed = JSON.parse(text)
      const raw = parsed?.projectCode ?? parsed?.project?.code
      const code = validateProjectCode(raw)
      if (code !== null) return { code, source: path.relative(cwd, file) }
    } catch {
      // Missing or invalid config falls through to the next candidate/G0 fallback.
    }
  }
  return null
}

/**
 * Resolve the project code from explicit input or workspace config.
 * Returns { code, source } or null; explicit invalid codes throw.
 */
export async function resolveProjectCode(cwd, explicit, { fsImpl = fs } = {}) {
  if (explicit !== undefined && explicit !== null && String(explicit).trim() !== '') {
    const code = validateProjectCode(explicit)
    if (code === null) {
      throw new Error('projectCode must be 2-8 uppercase letters/digits starting with a letter (for example KT, KS or KF)')
    }
    return { code, source: 'explicit' }
  }
  const found = await readProjectConfig(cwd, fsImpl)
  return found
}
