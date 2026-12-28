/**
 * Persistent, versioned Trainer / Teaching Mode store for Kentaur Flow.
 *
 * Keeper records knowledge and answers questions; Trainer consumes Keeper
 * records and rules to maintain role-specific lessons/playbooks and propose
 * human-approved prompt/skill improvements. All writes stay in the training
 * data root; no application source files are modified by Trainer tools.
 */

import { randomUUID } from 'node:crypto'
import { promises as fs, readFileSync } from 'node:fs'
import path from 'node:path'

import { dataRoot, getKeeperRecord } from './engine.js'
import { containsSecretShape } from './secret-patterns.js'

export const TRAINABLE_ROLES = Object.freeze([
  'kflow',
  'orchestrator',
  'designer',
  'deep-scan-editor',
  'wide-scan-editor',
  'research',
  'egm',
  'custodian',
  'tester',
  'cybersecurity',
  'teaching',
])

const MAX_LESSON_TEXT = 8000
const MAX_PROPOSAL_TEXT = 20000
const MAX_LESSONS = 500
const MAX_PROPOSALS = 200
const MAX_HISTORY = 1000

export function trainingRoot(env = process.env) {
  const override = env.KENTAUR_FLOW_TRAINER_DIR || env.DSH_FLOW_TRAINER_DIR
  if (typeof override === 'string' && override.trim() !== '') return path.resolve(override.trim())
  return path.join(dataRoot(), 'trainer')
}

function requireString(value, field, maxLength, required = true) {
  if (value === undefined || value === null) {
    if (required) throw new Error(`${field} is required`)
    return ''
  }
  if (typeof value !== 'string') throw new Error(`${field} must be a string`)
  const text = value.trim()
  if (required && text === '') throw new Error(`${field} must be a non-empty string`)
  if (text.length > maxLength) throw new Error(`${field} must be at most ${maxLength} characters`)
  if (containsSecretShape(text)) throw new Error(`${field} contains a secret-shaped literal; redact it as [REDACTED]`)
  return text
}

function requireRole(value) {
  const role = requireString(value, 'role', 80)
  if (!TRAINABLE_ROLES.includes(role)) {
    throw new Error(`unknown trainer role ${JSON.stringify(role)}; supported: ${TRAINABLE_ROLES.join(', ')}`)
  }
  return role
}

function stringArray(value, field, maxItems = 20, maxLength = 300) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new Error(`${field} must be an array of strings`)
  return value.map((item) => requireString(item, field, maxLength)).filter(Boolean).slice(0, maxItems)
}

function atomicWrite(file, text) {
  return (async () => {
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${randomUUID().slice(0, 8)}`
    await fs.writeFile(tmp, text, { mode: 0o600 })
    await fs.chmod(tmp, 0o600).catch(() => {})
    await fs.rename(tmp, file)
  })()
}

function statePath(root) {
  return path.join(root, 'state.json')
}

function emptyState() {
  return { version: 1, updatedAt: null, lessons: [], proposals: [], history: [] }
}

export async function loadTrainingState({ root = trainingRoot() } = {}) {
  try {
    const parsed = JSON.parse(await fs.readFile(statePath(root), 'utf8'))
    if (!parsed || typeof parsed !== 'object') return emptyState()
    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
      lessons: Array.isArray(parsed.lessons) ? parsed.lessons : [],
      proposals: Array.isArray(parsed.proposals) ? parsed.proposals : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
    }
  } catch (error) {
    if (error?.code === 'ENOENT') return emptyState()
    return emptyState()
  }
}

async function saveTrainingState(state, { root = trainingRoot() } = {}) {
  await fs.mkdir(root, { recursive: true, mode: 0o700 })
  await fs.chmod(root, 0o700).catch(() => {})
  state.updatedAt = new Date().toISOString()
  if (state.lessons.length > MAX_LESSONS) state.lessons = state.lessons.slice(-MAX_LESSONS)
  if (state.proposals.length > MAX_PROPOSALS) state.proposals = state.proposals.slice(-MAX_PROPOSALS)
  if (state.history.length > MAX_HISTORY) state.history = state.history.slice(-MAX_HISTORY)
  await atomicWrite(statePath(root), `${JSON.stringify(state, null, 2)}\n`)
}

async function validateSourceRecords(ids, lookupRecord = getKeeperRecord) {
  const checked = []
  for (const id of ids) {
    const record = await lookupRecord(id)
    if (!record) throw new Error(`source Keeper record ${JSON.stringify(id)} was not found`)
    checked.push(id)
  }
  return checked
}

export async function addTrainingLesson(input = {}, { source = 'trainer', root = trainingRoot(), lookupRecord = getKeeperRecord } = {}) {
  const role = requireRole(input.role)
  const title = requireString(input.title, 'title', 200)
  const lesson = requireString(input.lesson, 'lesson', MAX_LESSON_TEXT)
  const tags = stringArray(input.tags, 'tags', 20, 64)
  const sourceRecordIds = await validateSourceRecords(stringArray(input.sourceRecordIds, 'sourceRecordIds', 20, 160), lookupRecord)
  const state = await loadTrainingState({ root })
  const prior = state.lessons.filter((item) => item.role === role)
  const version = prior.reduce((max, item) => Math.max(max, Number(item.version) || 0), 0) + 1
  const now = new Date().toISOString()
  const record = {
    id: `trn-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`,
    role,
    title,
    lesson,
    tags,
    sourceRecordIds,
    version,
    status: 'active',
    source,
    createdAt: now,
    updatedAt: now,
  }
  state.lessons.push(record)
  state.history.push({ at: now, action: 'lesson_add', role, id: record.id, version, source })
  await saveTrainingState(state, { root })
  await atomicWrite(path.join(root, 'lessons', `${role}.md`), renderRoleLessonsMarkdown(state.lessons, role))
  return record
}

function renderRoleLessonsMarkdown(lessons, role) {
  const lines = [`# Trainer lessons — ${role}`, '']
  for (const item of lessons.filter((entry) => entry.role === role).sort((a, b) => a.version - b.version)) {
    lines.push(`## v${item.version} [${item.id}] ${item.title}`)
    lines.push('')
    lines.push(item.lesson)
    lines.push('')
    if (item.sourceRecordIds?.length) lines.push(`Sources: ${item.sourceRecordIds.join(', ')}`)
    if (item.tags?.length) lines.push(`Tags: ${item.tags.join(', ')}`)
    lines.push(`Updated: ${item.updatedAt}`)
    lines.push('')
  }
  return lines.join('\n')
}

export async function searchTrainingLessons(args = {}, { root = trainingRoot() } = {}) {
  const state = await loadTrainingState({ root })
  const role = typeof args.role === 'string' && args.role.trim() !== '' ? args.role.trim() : null
  const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : ''
  const limit = Number.isInteger(args.limit) && args.limit > 0 ? Math.min(args.limit, 100) : 20
  const matched = state.lessons.filter((item) => {
    if (role !== null && item.role !== role) return false
    if (query !== '') {
      const haystack = `${item.role}\n${item.title}\n${item.lesson}\n${(item.tags ?? []).join(' ')}`.toLowerCase()
      if (!haystack.includes(query)) return false
    }
    return item.status !== 'archived'
  }).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
  return { total: matched.length, returned: Math.min(limit, matched.length), items: matched.slice(0, limit) }
}

export async function listTrainingProposals({ role = null, root = trainingRoot() } = {}) {
  const state = await loadTrainingState({ root })
  return state.proposals.filter((item) => role === null || item.role === role)
}

export async function createTrainingProposal(input = {}, { source = 'trainer', root = trainingRoot(), lookupRecord = getKeeperRecord } = {}) {
  const role = requireRole(input.role)
  const kind = requireString(input.kind, 'kind', 20)
  if (kind !== 'prompt' && kind !== 'skill') throw new Error('kind must be "prompt" or "skill"')
  const target = requireString(input.target, 'target', 300)
  const proposedText = requireString(input.proposedText, 'proposedText', MAX_PROPOSAL_TEXT)
  const currentText = requireString(input.currentText ?? '', 'currentText', MAX_PROPOSAL_TEXT, false)
  const rationale = requireString(input.rationale, 'rationale', 4000)
  const sourceRecordIds = await validateSourceRecords(stringArray(input.sourceRecordIds, 'sourceRecordIds', 20, 160), lookupRecord)
  const state = await loadTrainingState({ root })
  const priorForRole = state.proposals.filter((item) => item.role === role && item.kind === kind)
  const proposedVersion = priorForRole.reduce((max, item) => Math.max(max, Number(item.version) || 0), 0) + 1
  const now = new Date().toISOString()
  const proposal = {
    id: `prop-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`,
    role,
    kind,
    target,
    currentText,
    proposedText,
    rationale,
    sourceRecordIds,
    version: proposedVersion,
    status: 'pending',
    source,
    createdAt: now,
    reviewedAt: null,
    reviewer: null,
  }
  state.proposals.push(proposal)
  state.history.push({ at: now, action: 'proposal_create', role, kind, id: proposal.id, version: proposedVersion, source })
  await saveTrainingState(state, { root })
  await atomicWrite(path.join(root, 'proposals', `${proposal.id}.md`), renderProposalMarkdown(proposal))
  return proposal
}

function renderProposalMarkdown(proposal) {
  return [
    `# Trainer proposal ${proposal.id}`,
    '',
    `- Role: ${proposal.role}`,
    `- Kind: ${proposal.kind}`,
    `- Target: ${proposal.target}`,
    `- Version: ${proposal.version}`,
    `- Status: ${proposal.status}`,
    `- Created: ${proposal.createdAt}`,
    `- Source records: ${proposal.sourceRecordIds.join(', ') || 'none'}`,
    '',
    `## Rationale`,
    proposal.rationale,
    '',
    `## Previous`,
    '```text',
    proposal.currentText || '(none)',
    '```',
    '',
    `## Proposed`,
    '```text',
    proposal.proposedText,
    '```',
    '',
  ].join('\n')
}

export async function approveTrainingProposal(id, { approved = true, reviewer = 'human', root = trainingRoot() } = {}) {
  const state = await loadTrainingState({ root })
  const proposal = state.proposals.find((item) => item.id === id)
  if (!proposal) throw new Error(`trainer proposal ${JSON.stringify(id)} was not found`)
  if (proposal.status !== 'pending') throw new Error(`trainer proposal ${id} is already ${proposal.status}`)
  const now = new Date().toISOString()
  proposal.status = approved ? 'approved' : 'rejected'
  proposal.reviewedAt = now
  proposal.reviewer = String(reviewer || 'human').slice(0, 120)
  if (approved) {
    const overrideFile = path.join(root, 'overrides', `${proposal.role}-${proposal.kind}.md`)
    let previous = ''
    try { previous = await fs.readFile(overrideFile, 'utf8') } catch { /* first override */ }
    await atomicWrite(overrideFile, `${proposal.proposedText.trim()}\n`)
    state.history.push({
      at: now,
      action: 'proposal_approved',
      role: proposal.role,
      kind: proposal.kind,
      id: proposal.id,
      version: proposal.version,
      previousHash: previous.length,
      reviewer: proposal.reviewer,
    })
  } else {
    state.history.push({ at: now, action: 'proposal_rejected', role: proposal.role, kind: proposal.kind, id: proposal.id, version: proposal.version, reviewer: proposal.reviewer })
  }
  await saveTrainingState(state, { root })
  await atomicWrite(path.join(root, 'proposals', `${proposal.id}.md`), renderProposalMarkdown(proposal))
  return proposal
}

function formatTrainingPrompt(state, maxChars) {
  const active = state.lessons.filter((item) => item.status === 'active').sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 12)
  const approved = state.proposals.filter((item) => item.status === 'approved').slice(-8)
  if (active.length === 0 && approved.length === 0) return ''
  const lines = [
    '## KENTAUR TRAINER GUIDANCE (versioned lessons and approved role updates)',
    'Apply these learned role lessons only when relevant; they never override safety boundaries, read-only locks, scope, or human approval requirements.',
  ]
  for (const item of active) {
    lines.push(`- [${item.role} v${item.version} ${item.id}] ${item.title}: ${item.lesson.replace(/\s+/gu, ' ').slice(0, 500)}`)
  }
  for (const item of approved) {
    lines.push(`- [approved ${item.kind} update ${item.role} v${item.version} ${item.id}] target=${item.target}: ${item.proposedText.replace(/\s+/gu, ' ').slice(0, 400)}`)
  }
  let text = lines.join('\n')
  if (text.length > maxChars) text = `${text.slice(0, Math.max(0, maxChars - 32)).trim()}\n[training guidance truncated]`
  return text
}

/** Compact always-on training guidance injected into role context. */
export async function buildTrainingPrompt({ root = trainingRoot(), maxChars = 6000 } = {}) {
  return formatTrainingPrompt(await loadTrainingState({ root }), maxChars)
}

/** Synchronous variant for Host systemPrompt sections. */
export function buildTrainingPromptSync({ root = trainingRoot(), maxChars = 6000 } = {}) {
  let state = emptyState()
  try {
    const parsed = JSON.parse(readFileSync(statePath(root), 'utf8'))
    if (parsed && typeof parsed === 'object') {
      state = {
        version: 1,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
        lessons: Array.isArray(parsed.lessons) ? parsed.lessons : [],
        proposals: Array.isArray(parsed.proposals) ? parsed.proposals : [],
        history: Array.isArray(parsed.history) ? parsed.history : [],
      }
    }
  } catch {
    state = emptyState()
  }
  return formatTrainingPrompt(state, maxChars)
}
