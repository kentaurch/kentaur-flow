/**
 * Universal taste / agent-rules rulebook for the OpenCode adapter.
 * Files live under the plugin data root (or KENTAUR_FLOW_RULEBOOK_DIR).
 */

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { containsKeeperSecret, dataRoot } from './engine.js'

export const RULEBOOK_FILES = Object.freeze(['taste', 'agent-rules'])
export const MAX_RULEBOOK_PROMPT_CHARS = 24000

const TEMPLATES = {
  taste: `# Taste Rules — UI, UX, Website, App Design & Layout

> Universal rules for every OpenCode session.
> Maintained only through the Keeper Agent (Custodian Mode preset; kentaur_flow_rulebook_add / kentaur_flow_rulebook_update).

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

> Universal conduct and codebase rules for every OpenCode session.
> Maintained only through the Keeper Agent (Custodian Mode preset; kentaur_flow_rulebook_add / kentaur_flow_rulebook_update).

## Always Do

## Never Do

## Codebase Conventions

## Verification & Evidence

## Reporting & Handoff

## Approved Exceptions

## Change Log
`,
}

export function normalizeRulebookFile(value) {
  if (!RULEBOOK_FILES.includes(value)) throw new Error(`file must be one of ${RULEBOOK_FILES.join(', ')}`)
  return value
}

export function rulebookRoot() {
  if (process.env.KENTAUR_FLOW_RULEBOOK_DIR) return path.resolve(process.env.KENTAUR_FLOW_RULEBOOK_DIR)
  return path.join(dataRoot(), 'rulebook')
}

export function rulebookFileFor(file) {
  return path.join(rulebookRoot(), `${normalizeRulebookFile(file)}.md`)
}

function prefixFor(file) {
  return file === 'taste' ? 'T' : 'A'
}

async function ensureFile(file) {
  const target = rulebookFileFor(file)
  await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 })
  await fs.chmod(path.dirname(target), 0o700).catch(() => {})
  try {
    await fs.access(target)
  } catch {
    await fs.writeFile(target, TEMPLATES[file], { mode: 0o600 })
    await fs.chmod(target, 0o600)
  }
  return target
}

export async function readRulebook(file, { create = false } = {}) {
  const normalized = normalizeRulebookFile(file)
  const target = create ? await ensureFile(normalized) : rulebookFileFor(normalized)
  try {
    return await fs.readFile(target, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return TEMPLATES[normalized]
    throw error
  }
}

async function writeRulebook(file, content) {
  if (content.length > MAX_RULEBOOK_PROMPT_CHARS) {
    throw new Error(`rulebook exceeds ${MAX_RULEBOOK_PROMPT_CHARS} characters; shorten or split rules before saving`)
  }
  const target = await ensureFile(file)
  const backupDir = path.join(rulebookRoot(), 'backups')
  await fs.mkdir(backupDir, { recursive: true, mode: 0o700 })
  try {
    const existing = await fs.readFile(target, 'utf8')
    if (existing.length > 0) {
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, 'Z')
      await fs.writeFile(path.join(backupDir, `${file}.${stamp}.bak.md`), existing, { mode: 0o600 })
    }
  } catch {
    // Missing file will be created by ensureFile.
  }
  const temp = `${target}.tmp-${process.pid}-${Date.now()}`
  await fs.writeFile(temp, content, { mode: 0o600 })
  await fs.chmod(temp, 0o600)
  await fs.rename(temp, target)
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function oneLine(value, field, maxLength = 4000) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${field} must be a non-empty string`)
  const text = value.trim().replace(/\s+/g, ' ')
  if (text.length > maxLength) throw new Error(`${field} must be at most ${maxLength} characters`)
  if (containsKeeperSecret(text)) throw new Error(`${field} contains a secret-shaped literal; redact it as [REDACTED] before recording`)
  return text
}

function nextRuleId(content, file) {
  const prefix = prefixFor(file)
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
  if (logMatch === null) return `${content.replace(/\s+$/, '')}\n\n## Change Log\n\n${entry}\n`
  const tail = content.slice(logMatch.index)
  const nextHeading = /^##\s+/m.exec(tail.slice(logMatch[0].length))
  if (nextHeading === null) return `${content.replace(/\s+$/, '')}\n${entry}\n`
  const at = logMatch.index + logMatch[0].length + nextHeading.index
  const before = content.slice(0, at).replace(/\s+$/, '')
  const after = content.slice(at)
  return `${before}\n${entry}\n\n${after}`
}

function formatRule({ id, severity, scope, rule, reason }) {
  const scopeText = scope === '' ? '' : `, ${scope}`
  const reasonText = reason === '' ? '' : ` — why: ${reason}`
  return `- [${id}] **${severity}${scopeText}** — ${rule}${reasonText}`
}

function parseRule(line, file, id) {
  const prefix = prefixFor(file)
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

export async function searchRulebook({ query, file } = {}) {
  const needle = typeof query === 'string' ? query.trim().toLowerCase() : ''
  if (needle === '') throw new Error('query must be a non-empty string')
  const files = file === undefined ? [...RULEBOOK_FILES] : [normalizeRulebookFile(file)]
  const matches = []
  for (const name of files) {
    const content = await readRulebook(name)
    for (const [index, line] of content.split(/\r?\n/u).entries()) {
      if (line.toLowerCase().includes(needle)) {
        matches.push({ file: name, line: index + 1, text: line.slice(0, 500) })
        if (matches.length >= 50) return { query, matches }
      }
    }
  }
  return { query, matches }
}

export async function addRule({ file, section, rule, scope, reason, severity, sessionId }) {
  const name = normalizeRulebookFile(file)
  const sectionText = oneLine(section, 'section', 80)
  const ruleText = oneLine(rule, 'rule', 4000)
  const scopeText = scope === undefined ? 'global' : oneLine(scope, 'scope', 120)
  const reasonText = reason === undefined ? '' : oneLine(reason, 'reason', 1000)
  const sev = severity === undefined ? 'preference' : severity
  if (sev !== 'hard' && sev !== 'preference') throw new Error('severity must be hard or preference')
  let content = await readRulebook(name)
  const id = nextRuleId(content, name)
  const line = formatRule({ id, severity: sev, scope: scopeText, rule: ruleText, reason: reasonText })
  content = insertIntoSection(content, sectionText, line)
  content = appendChangeLog(content, `- ${new Date().toISOString()} — added [${id}] (${sev}, ${scopeText}) by Keeper Agent session ${sessionId}`)
  await writeRulebook(name, content)
  return { file: name, id, section: sectionText, line, path: rulebookFileFor(name) }
}

export async function updateRule({ file, id, rule, scope, reason, severity, sessionId }) {
  const name = normalizeRulebookFile(file)
  if (typeof id !== 'string' || !new RegExp(`^${prefixFor(name)}-\\d{1,6}$`).test(id)) {
    throw new Error(`id must look like ${prefixFor(name)}-0001`)
  }
  const content = await readRulebook(name)
  const lines = content.split(/\r?\n/u)
  const index = lines.findIndex((line) => line.trimStart().startsWith(`- [${id}] `))
  if (index < 0) throw new Error(`rule ${id} was not found in ${name}.md`)
  const existing = parseRule(lines[index].trim(), name, id)
  if (existing === null) throw new Error(`rule ${id} has an unrecognized format and cannot be updated safely`)
  const ruleText = rule === undefined ? existing.rule : oneLine(rule, 'rule', 4000)
  const scopeText = scope === undefined ? existing.scope : oneLine(scope, 'scope', 120)
  const reasonText = reason === undefined ? existing.reason : oneLine(reason, 'reason', 1000)
  const sev = severity === undefined ? existing.severity : severity
  if (sev !== 'hard' && sev !== 'preference') throw new Error('severity must be hard or preference')
  const line = formatRule({ id, severity: sev, scope: scopeText, rule: ruleText, reason: reasonText })
  lines[index] = line
  let updated = lines.join('\n')
  updated = appendChangeLog(updated, `- ${new Date().toISOString()} — updated [${id}] by Keeper Agent session ${sessionId}`)
  await writeRulebook(name, updated)
  return { file: name, id, line, path: rulebookFileFor(name) }
}
