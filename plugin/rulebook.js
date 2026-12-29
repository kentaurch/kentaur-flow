/**
 * Universal Taste/Agent rulebook storage, formatting and prompt composition
 * for the KFlow operations Host plugin.
 */

import { promises as fs, readFileSync } from 'node:fs'
import path from 'node:path'

import { MAX_RULEBOOK_PROMPT_CHARS, RULEBOOK_FILES, ToolInputError } from './constants.js'
import { nowIso, requireNonEmptyString, rulebookRoot } from './runtime.js'

export const RULEBOOK_TEMPLATES = {
  taste: `# Taste Rules — UI, UX, Website, App Design & Layout

> Universal rules for every DSH web-profile session, regardless of agent preset.
> Maintained only through the Keeper Agent (Custodian Mode preset; \`rulebook_add\` / \`rulebook_update\`).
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
> regardless of agent preset. Maintained only through the Keeper Agent
> (Custodian Mode preset; \`rulebook_add\` / \`rulebook_update\`).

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
  if (!RULEBOOK_FILES.includes(value)) {
    throw new ToolInputError(`file must be one of ${RULEBOOK_FILES.join(', ')}`)
  }
  return value
}

export function rulebookFileFor(file) {
  return path.join(rulebookRoot(), `${normalizeRulebookFile(file)}.md`)
}

export function rulebookPrefix(file) {
  return file === 'taste' ? 'T' : 'A'
}

export async function ensureRulebookFile(file) {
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

export async function readRulebook(file, { create = false } = {}) {
  const target = create ? await ensureRulebookFile(file) : rulebookFileFor(file)
  try {
    return await fs.readFile(target, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return RULEBOOK_TEMPLATES[file]
    throw error
  }
}

export async function writeRulebook(file, content) {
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

export function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function singleLine(value, name, maxLength) {
  const text = requireNonEmptyString(value, name, maxLength).replace(/\s+/g, ' ').trim()
  return text
}


export function nextRuleId(content, file) {
  const prefix = rulebookPrefix(file)
  let max = 0
  for (const match of content.matchAll(new RegExp(`\\[${prefix}-(\\d+)\\]`, 'g'))) {
    max = Math.max(max, Number.parseInt(match[1], 10) || 0)
  }
  return `${prefix}-${String(max + 1).padStart(4, '0')}`
}

export function ensureSection(content, section) {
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

export function insertIntoSection(content, section, line) {
  const prepared = ensureSection(content, section)
  const source = prepared.content
  const rest = source.slice(prepared.index)
  const nextHeading = /^##\s+/m.exec(rest)
  const at = nextHeading === null ? source.length : prepared.index + nextHeading.index
  const before = source.slice(0, at).replace(/\s+$/, '')
  const after = source.slice(at)
  return `${before}\n${line}\n${after.startsWith('\n') ? '' : '\n'}${after}`
}

export function appendChangeLog(content, entry) {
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

export function formatRuleLine({ id, severity, scope, rule, reason }) {
  const scopeText = scope === '' ? '' : `, ${scope}`
  const reasonText = reason === '' ? '' : ` — why: ${reason}`
  return `- [${id}] **${severity}${scopeText}** — ${rule}${reasonText}`
}

export function parseRuleLine(line, file, id) {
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
export function composeRulebookPrompt(contents) {
  const parts = [
    '## UNIVERSAL TASTE / AGENT RULEBOOK (mandatory in every session)',
    'These rules apply to every session and every agent preset. Review them before planning, designing, coding, reviewing UI/layout or delegating. The Keeper Agent (Custodian Mode preset) is the only role allowed to edit the rulebook, and each write requires exact human `Approve` on the approval card routed to the unique Leader session (never a Keeper-session card). Route rule change requests through Coordinator to Leader; only Leader may ask the human. Detailed full text is available with `rulebook_read` / `dsh-taste` / `dsh-agent-rules`.',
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

export function currentRulebookContents() {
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

export function assertRulebookFits(candidateFile, candidateContent) {
  const contents = currentRulebookContents()
  contents[candidateFile] = candidateContent
  try {
    composeRulebookPrompt(contents)
  } catch (error) {
    throw new ToolInputError(error instanceof Error ? error.message : String(error))
  }
}

