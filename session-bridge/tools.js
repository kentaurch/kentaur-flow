/**
 * The eleven agent tools owned by dsh-session-bridge (DSH plus cross-harness adapters).
 *
 * Purpose: let Multi-role DSH presets visibly coordinate ANOTHER root chat
 * session in DSH (through the Host `sessionController` service) or an external
 * harness adapter (OpenCode live server HTTP API, Claude Code/Codex CLI):
 * discover/inspect role sessions, create/rename under the naming convention,
 * inspect/select session-local models, send prompts, wait, and read bounded
 * messages or redacted tool evidence. Prompts submitted through DSH appear
 * visibly in the target chat session inside the DSH Web UI and resume cold
 * sessions automatically.
 *
 * Contract, applied to every tool here:
 *
 *   1. **Root sessions only.** Subagent children (`origin === 'subagent'`) are
 *      hidden from listings by default and are never valid send targets.
 *   2. **No self-loops.** `session_bridge_send` refuses a target equal to the
 *      calling agent's own session id, so a bridge poller can never feed itself.
 *   3. **Bounded output.** Every extracted message is capped at 64000 chars with
 *      a truthful truncation marker; tool evidence is redacted and bounded so
 *      full fenced code-block reports survive while logs cannot blow up a result.
 *   4. **Bounded time.** `session_bridge_wait` declares `timeoutMs: 65000` and
 *      `session_bridge_read_tail` declares `timeoutMs: 30000`, so DSH's
 *      cooperative timeout policy never aborts before the sessionController
 *      call settles cleanly. Every call forwards `exec.signal`.
 *   5. **Resilient polling.** A `session/wait-timeout` failure degrades to a
 *      passive `state()` read instead of throwing, so caller polling loops stay
 *      alive across long generations.
 *   6. **Mandatory send guards.** `session_bridge_send` requires expectedCwd,
 *      expectedAgentPreset and expectedPermission. A mismatch asks the human in
 *      the UI to choose Fix first / Proceed once / Stop; the tool sends only on
 *      an explicit Proceed once selection. Custom text, a skip, closing, no
 *      answer, or an unavailable UI means paused with no send.
 *   7. **Governed cross-session changes.** Coordinator (`orchestrator`) may
 *      independently create/rename new role sessions it created under
 *      `(Harness Code) - (Project Code): (Role)`; other existing-session
 *      renames require an explicit human "Yes" selection in the UI prompt.
 *      Only Leader (`kflow`) asks the human for per-session model choices and
 *      recommends from the live model list; Coordinator applies the approved
 *      cross-session change with `approvalRef` + verbatim `error` (no second
 *      human prompt; read-back verified; session-local, never global default).
 *      Keeper Agent has no cross-session rename/model rights.
 *   8. **Question routing.** Human prompts are routed through the human-facing
 *      Leader session when a unique live Leader root session exists, or to
 *      the parent root session for a subagent caller, so the UI card is not
 *      stranded in an inactive session. If no answerer/root route exists, the
 *      tool pauses with no side effect and tells the caller to report the open
 *      question upward.
 *
 * @module dsh-session-bridge/tools
 */

import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'

import {
  CAPABILITY_REGISTRY_PATH,
  HarnessCapabilityError,
  HarnessUnavailableError,
  createExternalAdapters,
  loadCapabilityRegistry,
} from './harnesses.js'
import {
  HARNESS_CODES,
  buildRoleSessionTitle,
  harnessCodeFor,
  normalizeHarnessId,
  parseSessionTitle,
  resolveProjectCode,
  roleTitleForPreset,
  validateRoleSessionTitle,
} from './naming.js'

/** Raised for a tool input the caller could have avoided; reported as a normal tool failure. */
export class ToolInputError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ToolInputError'
  }
}

/** Tool names owned by this plugin. Exactly eleven, all bounded. */
export const TOOL_NAMES = Object.freeze([
  'session_bridge_harnesses',
  'session_bridge_list',
  'session_bridge_inspect',
  'session_bridge_create',
  'session_bridge_rename',
  'session_bridge_models',
  'session_bridge_select_model',
  'session_bridge_send',
  'session_bridge_wait',
  'session_bridge_read_tail',
  'session_bridge_read_evidence',
])

/** Presets allowed to manage other root sessions (Leader asks; Coordinator applies changes). */
export const MANAGER_PRESETS = Object.freeze(['kflow', 'orchestrator'])
export const LEADER_PRESET = 'kflow'
export const COORDINATOR_PRESET = 'orchestrator'

/** Exact option labels offered when a send guard mismatches. */
export const GUARD_DECISIONS = Object.freeze(['Fix first', 'Proceed once', 'Stop'])

/** Human role labels shown in approval prompts. */
export const ROLE_LABELS = Object.freeze({
  kflow: 'Leader',
  orchestrator: 'Coordinator',
  designer: 'Designer',
  'deep-scan-editor': 'Deep Scan Editor',
  'wide-scan-editor': 'Wide Scan Editor',
  research: 'Researcher',
  egm: 'QA',
  custodian: 'Keeper Agent',
  tester: 'Tester',
})

/** Per-message text bound: large enough for full fenced code-block reports, small enough for a tool result. */
export const MAX_MESSAGE_CHARS = 64000

/** Per-tool-evidence text bound. */
export const MAX_EVIDENCE_CHARS = 16000

/** Secret shapes redacted from tool evidence before it leaves the bridge. */
const REDACT_PATTERNS = [
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, to: '[REDACTED]' },
  { re: /\bsk-[A-Za-z0-9_-]{16,}/g, to: '[REDACTED]' },
  { re: /\bghp_[A-Za-z0-9]{20,}/g, to: '[REDACTED]' },
  { re: /\bgithub_pat_[A-Za-z0-9_]{20,}/g, to: '[REDACTED]' },
  { re: /\bAKIA[0-9A-Z]{16}\b/g, to: '[REDACTED]' },
  { re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/g, to: '[REDACTED]' },
  { re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g, to: '[REDACTED]' },
  { re: /\b(Bearer\s+)[A-Za-z0-9_\-.]{20,}/g, to: '$1[REDACTED]' },
  { re: /\buser_[A-Za-z0-9]{20,}\b/g, to: '[REDACTED]' },
  { re: /\boc_sk_[A-Za-z0-9_-]{16,}/g, to: '[REDACTED]' },
  { re: /(\b(?:api[_-]?key|secret|password|passwd|token)\s*[:=]\s*["']?)[A-Za-z0-9_\-/.+=]{16,}/gi, to: '$1[REDACTED]' },
]

/**
 * Redact secret-shaped literals from tool evidence text.
 * @param {string} text - raw text
 * @returns {string} redacted text
 */
export function redactSecrets(text) {
  if (typeof text !== 'string' || text.length === 0) return ''
  let out = text
  for (const { re, to } of REDACT_PATTERNS) out = out.replace(re, to)
  return out
}

/** Return true when text contains a secret-shaped literal; never returns the match. */
export function containsSecretShape(text) {
  return typeof text === 'string' && text.length > 0 && redactSecrets(text) !== text
}

function normalizeCwd(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed === '') return null
  return trimmed.length > 1 ? trimmed.replace(/\/+$/u, '') : trimmed
}

function projectionValues(item) {
  const values = item?.projections?.values
  return values && typeof values === 'object' ? values : {}
}

function selectedModel(values) {
  const raw = values.modelSelection
  if (!raw || typeof raw !== 'object') return null
  const selection = raw.next ?? raw.lastUsed ?? raw.pending ?? null
  if (!selection || typeof selection !== 'object') return null
  return {
    provider: typeof selection.provider === 'string' ? selection.provider : null,
    model: typeof selection.model === 'string' ? selection.model : null,
    reasoningEffort: typeof selection.reasoningEffort === 'string' ? selection.reasoningEffort : null,
  }
}

function rowMetadata(item) {
  const values = projectionValues(item)
  const model = selectedModel(values)
  const permissions = values.permissions
  const permissionPreset = permissions && typeof permissions === 'object'
    ? (typeof permissions.currentValue === 'string' ? permissions.currentValue : typeof permissions.preset === 'string' ? permissions.preset : null)
    : null
  const agentPreset = typeof values.agentPreset === 'string'
    ? values.agentPreset
    : typeof item?.agentPreset === 'string'
      ? item.agentPreset
      : null
  return {
    agentPreset,
    permissionPreset,
    provider: model?.provider ?? null,
    model: model?.model ?? null,
    reasoningEffort: model?.reasoningEffort ?? null,
  }
}

/**
 * Cut text down to a cap, keeping the head and appending a truthful marker.
 * @param {string} text - extracted text
 * @param {number} [cap] - maximum characters to keep
 * @returns {string} the kept text, marked when it was cut
 */
export function boundText(text, cap = MAX_MESSAGE_CHARS) {
  if (typeof text !== 'string' || text.length <= cap) return typeof text === 'string' ? text : ''
  return `${text.slice(0, cap)}\n…[truncated ${text.length - cap} characters]`
}

/**
 * Extract one readable message summary from a raw history record.
 *
 * Records are `SessionEventEntry` shapes (`{ type: 'event', event }`); the
 * plain `event` shape is accepted too. Only `user/message` and
 * `assistant/message` carry visible text blocks; other events (tool calls,
 * headers, turns) are intentionally skipped.
 * @param {any} record - one `sessionController.wait`/`events` record
 * @returns {{ seq: number, time: number, role: string, text: string } | null}
 *   the compact message, or null when the record carries no readable text
 */
export function extractRecord(record) {
  const event = record && typeof record.event?.type === 'string' ? record.event : record
  if (!event || typeof event.type !== 'string') return null
  const { type, seq, time, data } = event
  let role
  let content
  if (type === 'user/message') {
    role = 'user'
    content = data?.content
  } else if (type === 'assistant/message') {
    role = 'assistant'
    content = data?.message?.content
  } else {
    return null
  }
  const parts = []
  for (const block of Array.isArray(content) ? content : []) {
    if (block && block.type === 'text' && typeof block.text === 'string' && block.text.length > 0) {
      parts.push(block.text)
    }
  }
  if (parts.length === 0) return null
  return {
    seq: Number.isInteger(seq) ? seq : 0,
    time: typeof time === 'number' ? time : 0,
    role,
    text: boundText(parts.join('\n\n')),
  }
}

/**
 * Require a non-empty string tool argument.
 * @param {unknown} value - raw argument
 * @param {string} name - argument name for the failure message
 * @returns {string} the value
 * @throws {ToolInputError} when the value is not a non-empty string
 */
export function requireNonEmptyString(value, name, maxLength = 8000) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ToolInputError(`${name} must be a non-empty string`)
  }
  if (value.length > maxLength) {
    throw new ToolInputError(`${name} must be at most ${maxLength} characters`)
  }
  return value
}

/** Format a provider/model/effort selection for humans and error messages. */
export function formatModelSelection(selection) {
  if (!selection || typeof selection !== 'object') return 'unknown'
  const provider = typeof selection.provider === 'string' && selection.provider !== '' ? selection.provider : '?'
  const model = typeof selection.model === 'string' && selection.model !== '' ? selection.model : '?'
  const effort = typeof selection.reasoningEffort === 'string' && selection.reasoningEffort !== ''
    ? `:${selection.reasoningEffort}`
    : ''
  return `${provider}/${model}${effort}`
}

function normalizeSelection(value) {
  if (!value || typeof value !== 'object') return null
  if (typeof value.provider !== 'string' || value.provider === '') return null
  if (typeof value.model !== 'string' || value.model === '') return null
  const effort = typeof value.reasoningEffort === 'string' && value.reasoningEffort !== ''
    ? value.reasoningEffort
    : undefined
  return { provider: value.provider, model: value.model, ...(effort === undefined ? {} : { reasoningEffort: effort }) }
}

function sameSelection(left, right) {
  if (!left || !right) return false
  return left.provider === right.provider &&
    left.model === right.model &&
    (left.reasoningEffort ?? null) === (right.reasoningEffort ?? null)
}

/** Actionable guidance appended to bridge tool errors for common failure classes. */
export function bridgeErrorGuidance(error) {
  const text = `${error?.code ?? ''} ${error?.message ?? String(error)}`
  if (/HTTP\s*403|\b403\b|region|geographic|blocked route|forbidden/i.test(text)) {
    return 'blocked route/region error: stop blind retries, report it verbatim to Leader; only Leader asks the human about a model change and relays approval to Coordinator for session_bridge_select_model'
  }
  if (/context|token.{0,24}(limit|overflow|exceed)|max.{0,12}tokens/i.test(text)) {
    return 'context-limit error: pause, request fresh context or a human-approved model change, and never fabricate output'
  }
  if (/timeout|timed out|stall|wait-timeout/i.test(text)) {
    return 'stall/timeout: pause and report the observed state; retry bounded waits only, and never invent the missing reply'
  }
  if (/cwd|folder|directory|workspace|wrong folder/i.test(text)) {
    return 'wrong-folder error: fix the target or guards first, then retry'
  }
  if (/ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|\b50[234]\b|temporar|unavailable|retry/i.test(text)) {
    return 'transient error: verify target state, then retry bounded read-only/wait calls once; do not retry send blindly or assume the prompt was accepted'
  }
  return 'verify target state before retrying; never assume an unacknowledged prompt was accepted'
}

/**
 * Extract one redacted tool call/result evidence record.
 * Supports wire records (`{type:'event', event}`) and plain events.
 * @param {any} record - one Session event record
 * @returns {{seq:number,time:number,kind:string,callId:string|null,name:string|null,text:string,isError:boolean|null,redacted:boolean}|null}
 */
export function extractEvidenceRecord(record) {
  const event = record && typeof record.event?.type === 'string' ? record.event : record
  if (!event || typeof event.type !== 'string') return null
  const data = event.data ?? {}
  if (event.type === 'tool/call') {
    const raw = typeof data.arguments === 'string' ? data.arguments : JSON.stringify(data.arguments ?? '')
    const redacted = redactSecrets(raw)
    return {
      seq: Number.isInteger(event.seq) ? event.seq : 0,
      time: typeof event.time === 'number' ? event.time : 0,
      kind: 'tool-call',
      callId: typeof data.callId === 'string' ? data.callId : null,
      name: typeof data.name === 'string' ? data.name : null,
      text: boundText(redacted, MAX_EVIDENCE_CHARS),
      isError: null,
      redacted: redacted !== raw,
    }
  }
  if (event.type === 'tool/result') {
    const message = data.message && typeof data.message === 'object' ? data.message : {}
    const content = message.content
    const rawParts = []
    for (const block of Array.isArray(content) ? content : []) {
      if (block && block.type === 'text' && typeof block.text === 'string' && block.text.length > 0) {
        rawParts.push(block.text)
      }
    }
    if (rawParts.length === 0) return null
    const raw = rawParts.join('\n\n')
    const redacted = redactSecrets(raw)
    return {
      seq: Number.isInteger(event.seq) ? event.seq : 0,
      time: typeof event.time === 'number' ? event.time : 0,
      kind: 'tool-result',
      callId: typeof message.toolCallId === 'string'
        ? message.toolCallId
        : typeof data.toolCallId === 'string' ? data.toolCallId : null,
      name: typeof message.name === 'string' ? message.name : (typeof data.name === 'string' ? data.name : null),
      text: boundText(redacted, MAX_EVIDENCE_CHARS),
      isError: typeof message.isError === 'boolean' ? message.isError : (typeof data.isError === 'boolean' ? data.isError : null),
      redacted: redacted !== raw,
    }
  }
  return null
}

/**
 * Validate an optional integer tool argument and apply a default.
 * @param {unknown} value - raw argument (undefined selects the default)
 * @param {string} name - argument name for the failure message
 * @param {number} min - inclusive minimum (also the default when no fallback is given)
 * @param {number} [max] - inclusive maximum
 * @param {number} [fallback] - default when the argument is omitted
 * @returns {number | undefined} the validated value, or undefined when omitted and no fallback applies
 * @throws {ToolInputError} when the value is outside the bounds or not an integer
 */
export function optionalInteger(value, name, min, max, fallback) {
  if (value === undefined || value === null) return fallback
  if (!Number.isInteger(value) || value < min || (max !== undefined && value > max)) {
    const range = max === undefined ? `>= ${min}` : `between ${min} and ${max}`
    throw new ToolInputError(`${name} must be an integer ${range}`)
  }
  return value
}

/**
 * Build the eleven tool definitions around the DSH sessionController and
 * external harness adapters.
 *
 * `deps` carries the Host Session Controller service and the registration
 * logger. The controller is called exactly as the Host API documents:
 * `list({}, signal)`, `state({ sessionId }, signal)`,
 * `prompt({ requestId, sessionId, mode, content }, signal)`,
 * `wait({ sessionId, afterSeq, timeoutMs, maxMessages }, signal)`,
 * `events({ address: { kind: 'session', sessionId }, maxMessages }, signal)`,
 * and (for create) `create`, `rename`, `selectModel` when exposed.
 * @param {object} deps - injected collaborators
 * @param {{ list: Function, state: Function, prompt: Function, wait: Function, events: Function }} deps.sessionController - Host Session Controller service
 * @param {(line: string) => void} [deps.log] - host logger
 * @returns {Array<object>} the tool definitions, ready for `ctx.tools.register`
 */
export function createToolDefinitions(deps) {
  const { sessionController, agentPresets: presetRegistry, llm, getService, log = () => {} } = deps
  const service = (name, direct) => direct ?? (typeof getService === 'function' ? getService(name) : undefined)

  /** Resolve one Agent's active preset (or null when unavailable). */
  const presetOfAgent = (agent) => {
    let preset
    try {
      preset = service('agentPresets', presetRegistry)?.composedPreset?.(agent?.ctx)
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
    return typeof preset === 'string' && preset !== '' ? preset : null
  }

  /** Resolve the caller's active agent preset (or null when unavailable). */
  const callerPreset = (exec) => presetOfAgent(exec?.agent)

  /** Require a live calling Agent. */
  const callerAgent = (exec) => {
    const agent = exec?.agent
    if (!agent || !agent.session || typeof agent.session.id !== 'string') {
      throw new ToolInputError('this tool requires a live Agent session')
    }
    return agent
  }

  const pauseError = (message, cause) => {
    const error = new ToolInputError(message)
    if (cause !== undefined) error.cause = cause
    return error
  }

  /** Resolve one target Agent (supports the Host's `{agent}|{error}` shape and direct agents). */
  const resolveAgentRecord = async (sessionId) => {
    if (typeof sessionController.resolveAgent !== 'function') {
      throw new ToolInputError('Host sessionController does not expose resolveAgent() on this deployment')
    }
    const found = await sessionController.resolveAgent(sessionId)
    if (found?.error) {
      throw new ToolInputError(`target session ${sessionId} could not be resolved: ${found.error.message ?? 'unknown error'}`)
    }
    const targetAgent = found?.agent ?? (found?.session ? found : null)
    if (!targetAgent?.session) {
      throw new ToolInputError(`target session ${sessionId} could not be resolved to a live Agent`)
    }
    return targetAgent
  }

  /** Best-effort ancestor resolution used only to route a human question to a root session. */
  const resolveAncestorForQuestion = async (parentId) => {
    if (typeof sessionController.resolveAgent !== 'function') return null
    try {
      const found = await sessionController.resolveAgent(parentId)
      if (found?.error) return null
      const agent = found?.agent ?? (found?.session ? found : null)
      return agent?.session ? agent : null
    } catch {
      return null
    }
  }

  /** Walk from a subagent caller to its root ancestor. */
  const rootAncestorForQuestion = async (caller) => {
    let current = caller
    const visited = new Set()
    for (;;) {
      const sessionId = current?.session?.id
      if (typeof sessionId === 'string') {
        if (visited.has(sessionId)) return null
        visited.add(sessionId)
      }
      const header = current?.session?.header ?? {}
      if (header.origin !== 'subagent') return current
      const parentId = typeof header.parentSession === 'string' && header.parentSession !== ''
        ? header.parentSession
        : null
      if (parentId === null) return null
      const parent = await resolveAncestorForQuestion(parentId)
      if (!parent) return null
      current = parent
    }
  }

  /**
   * Pick the session whose UI should show a human question. `userQuestions.ask`
   * is scoped to a live root Agent and the Web UI renders the card in that
   * session's composer; route subagent callers to their root ancestor and route
   * non-Leader callers to the unique live Leader session when one exists.
   */
  const routeQuestionAgent = async (exec, caller) => {
    let base = caller
    let routedFrom = null
    const callerHeader = caller?.session?.header ?? {}
    if (callerHeader.origin === 'subagent') {
      const root = await rootAncestorForQuestion(caller)
      if (!root) {
        throw pauseError(
          'human answer is unavailable from a subagent and no live root ancestor session could be resolved; paused with no action. ' +
            'Include the unresolved question or decision in the child agent result so the parent can ask the human. Nothing was sent or changed.',
        )
      }
      base = root
      routedFrom = typeof caller.session?.id === 'string' ? caller.session.id : null
    }
    if (presetOfAgent(base) === LEADER_PRESET) return { agent: base, routedFrom, routedToLeader: null }

    if (typeof sessionController.list === 'function') {
      try {
        const listed = await sessionController.list({}, exec.signal)
        const items = Array.isArray(listed?.items) ? listed.items : []
        const leaders = items.filter((item) => item &&
          typeof item.sessionId === 'string' &&
          item.sessionId !== base.session.id &&
          item.origin !== 'subagent' &&
          item.agentAvailable === true &&
          rowMetadata(item).agentPreset === LEADER_PRESET)
        if (leaders.length === 1) {
          const leader = await resolveAncestorForQuestion(leaders[0].sessionId)
          if (leader && leader.session.header?.origin !== 'subagent') {
            return { agent: leader, routedFrom, routedToLeader: leaders[0].sessionId }
          }
        }
      } catch (error) {
        log(`dsh-session-bridge: could not inspect for a Leader question route: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    return { agent: base, routedFrom, routedToLeader: null }
  }

  /**
   * Extract one exact menu selection. Custom text never counts as an answer,
   * and multi-select or missing selections are treated as unanswered/paused.
   */
  const parseHumanChoice = (answer, questionId, labels) => {
    const items = Array.isArray(answer?.answers) ? answer.answers : []
    const item = items.find((entry) => entry && entry.id === questionId)
    if (!item) return null
    const custom = typeof item.custom === 'string' ? item.custom.trim() : ''
    if (custom !== '') return null
    const selected = Array.isArray(item.selected)
      ? item.selected.filter((entry) => typeof entry === 'string')
      : []
    if (selected.length !== 1) return null
    return labels.includes(selected[0]) ? selected[0] : null
  }

  /** Ask one structured question through the Host UI; returns the exact label or null. */
  const askHumanQuestion = async (exec, { id, header, question, options }) => {
    const labels = options.map((option) => option.label)
    const userQuestions = service('userQuestions')
    if (!userQuestions || typeof userQuestions.ask !== 'function') {
      throw pauseError(
        `human question "${header}" requires the Host userQuestions UI service, which is unavailable; paused with no action. ` +
          'Nothing was sent or changed. Route the unresolved question to the human through the parent/Leader session; no text claim counts as approval.',
      )
    }
    const caller = callerAgent(exec)
    const route = await routeQuestionAgent(exec, caller)
    const notes = []
    if (route.routedFrom) notes.push(`Routed from child session ${route.routedFrom} to root session ${route.agent.session.id}.`)
    if (route.routedToLeader) notes.push(`Shown in the human-facing Leader session ${route.routedToLeader}.`)
    const text = notes.length > 0 ? `${question}\n\n${notes.join(' ')}` : question
    let answer
    try {
      const request = {
        questions: [{ id, header, question: text, options }],
        agent: route.agent,
      }
      if (exec?.signal !== undefined) request.signal = exec.signal
      answer = await userQuestions.ask(request)
    } catch (error) {
      const code = typeof error?.code === 'string' && error.code !== '' ? `${error.code}: ` : ''
      const message = error instanceof Error ? error.message : String(error)
      throw pauseError(
        `human question "${header}" could not be answered (${code}${message}); paused with no action. ` +
          'Nothing was sent or changed. Route the unresolved question to the parent/Leader session; no text claim counts as approval.',
        error,
      )
    }
    return parseHumanChoice(answer, id, labels)
  }

  const askHumanYesNo = async (exec, { id, header, question, yesLabel = 'Yes', noLabel = 'No' }) => {
    const fullQuestion = `${question}\n\nSelect "${yesLabel}" to approve this one tool call only, or "${noLabel}" to refuse. ` +
      'Any other answer, custom text, skip, close, or no answer applies no change and pauses.'
    const selected = await askHumanQuestion(exec, {
      id,
      header,
      question: fullQuestion,
      options: [
        { label: yesLabel, description: 'Approve this one tool call only; nothing global changes.' },
        { label: noLabel, description: 'Refuse; no change is applied.' },
      ],
    })
    return selected
  }

  /** Authorize self or a privileged manager; managers may only target root sessions. */
  const authorizeSessionMutation = async (exec, sessionId, action, adapter) => {
    const self = callerAgent(exec)
    if (sessionId === self.session.id && adapter.id === 'dsh') {
      return { self, targetId: sessionId, isSelf: true, targetRow: null }
    }
    const preset = callerPreset(exec)
    if (!MANAGER_PRESETS.includes(preset ?? '')) {
      throw new ToolInputError(
        `refusing ${action} for another session (${sessionId}): only self or Manager presets (${MANAGER_PRESETS.join(', ')}) may manage other sessions; active preset: ${preset ?? 'unknown'}`,
      )
    }
    let listed
    try {
      listed = await adapter.list({}, exec.signal)
    } catch (error) {
      throw pauseError(
        `cannot verify target session ${sessionId} for ${action}: ${adapter.label} session list failed: ${error instanceof Error ? error.message : String(error)}; no change was made`,
        error,
      )
    }
    const row = (listed?.items ?? []).find(item => item?.sessionId === sessionId)
    if (!row) throw new ToolInputError(`target session ${sessionId} was not found in the ${adapter.label} session list`)
    if (row.origin === 'subagent') {
      throw new ToolInputError(`refusing ${action} for subagent session ${sessionId}: only root sessions may be managed by a manager`)
    }
    return { self, targetId: sessionId, isSelf: false, targetRow: row }
  }

  /** Fetch and validate the model catalog for a selection. */
  const validateModelSelection = async (provider, model, reasoningEffort, adapter, signal) => {
    if (typeof adapter.modelCatalog !== 'function') {
      throw new ToolInputError(`${adapter.label} adapter does not expose a model catalog`)
    }
    let catalog
    try {
      catalog = await adapter.modelCatalog(signal)
    } catch (error) {
      throw new ToolInputError(`${adapter.label} model catalog failed: ${error instanceof Error ? error.message : String(error)}`)
    }
    const group = (catalog?.groups ?? []).find(item => item.id === provider)
    if (!group) {
      throw new ToolInputError(`provider ${JSON.stringify(provider)} is not in the current model catalog`)
    }
    const entry = (group.models ?? []).find(item => item.id === model)
    if (!entry) {
      throw new ToolInputError(`model ${JSON.stringify(model)} is not available under provider ${JSON.stringify(provider)}`)
    }
    const rawEfforts = entry.reasoning?.efforts ?? entry.reasoningEfforts ?? []
    const supported = (Array.isArray(rawEfforts) ? rawEfforts : [])
      .map(effort => typeof effort === 'string' ? effort : effort?.id)
      .filter(x => typeof x === 'string')
    let effort
    if (reasoningEffort !== undefined && reasoningEffort !== null && String(reasoningEffort).trim() !== '') {
      effort = String(reasoningEffort).trim()
      if (!supported.includes(effort)) {
        throw new ToolInputError(
          `reasoningEffort ${JSON.stringify(effort)} is not supported by ${provider}/${model}; supported: [${supported.join(', ')}]`,
        )
      }
    }
    return { catalog, supported, effort }
  }

  const prepareModelSelection = async (provider, model, reasoningEffort, adapter, signal) => {
    const { effort } = await validateModelSelection(provider, model, reasoningEffort, adapter, signal)
    return {
      selection: { provider, model, ...(effort === undefined ? {} : { reasoningEffort: effort }) },
    }
  }

  const resolveSelectableAgent = async (sessionId) => {
    const targetAgent = await resolveAgentRecord(sessionId)
    if (!targetAgent?.model || typeof targetAgent.model.select !== 'function') {
      throw new ToolInputError(`target session ${sessionId} has no selectable Agent model`)
    }
    if (typeof targetAgent.model.current !== 'function') {
      throw new ToolInputError(`target session ${sessionId} cannot read back its current model`)
    }
    return targetAgent
  }

  const readModelSelection = (targetAgent, sessionId) => {
    let raw
    try {
      raw = targetAgent.model.current()
    } catch (error) {
      throw new ToolInputError(`target session ${sessionId} model read failed: ${error instanceof Error ? error.message : String(error)}`)
    }
    const selection = normalizeSelection(raw)
    if (!selection) {
      throw new ToolInputError(`target session ${sessionId} has no readable current model`)
    }
    return selection
  }

  /** Apply one session-local model selection and verify it by reading the target Agent back. */
  const applyModelSelection = async (sessionId, targetAgent, selection, previous) => {
    const llmRuntime = service('llm', llm)
    if (llmRuntime && typeof llmRuntime.resolveCallConfig === 'function') {
      try {
        await llmRuntime.resolveCallConfig(selection)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        throw new ToolInputError(`model selection rejected by the Host: ${message}. ${bridgeErrorGuidance(error)}`)
      }
    }
    try {
      targetAgent.model.select(selection)
    } catch (error) {
      throw pauseError(
        `model selection failed for session ${sessionId}: ${error instanceof Error ? error.message : String(error)}; no read-back was possible`,
        error,
      )
    }
    const selected = readModelSelection(targetAgent, sessionId)
    if (!sameSelection(selected, selection)) {
      throw new ToolInputError(
        `model selection read-back mismatch for session ${sessionId}: requested ${formatModelSelection(selection)} but target reports ${formatModelSelection(selected)}`,
      )
    }
    return { previous, selected, localOnly: true }
  }

  /** Select and read back a model/effort for one session without touching agent-default-model. */
  const selectSessionModel = async (sessionId, provider, model, reasoningEffort, adapter, signal) => {
    const { selection } = await prepareModelSelection(provider, model, reasoningEffort, adapter, signal)
    const applied = await adapter.applyModelSelection(sessionId, selection, undefined)
    return { previous: applied.previous, selected: applied.selected, localOnly: true }
  }

  /** Shared passive-state projection used by send/wait/read_tail results. */
  const stateFields = (state) => ({
    cursor: Number.isInteger(state?.cursor) ? state.cursor : 0,
    active: state?.active === true,
    running: state?.running === true,
    queueLength: Array.isArray(state?.queue) ? state.queue.length : 0,
    pendingInput: Array.isArray(state?.pendingInput)
      ? state.pendingInput.filter((entry) => typeof entry === 'string')
      : [],
  })

  /** Compact verified row shared by list/inspect. */
  const bridgeRow = (item, adapter = { id: item?.harnessId ?? 'dsh', code: HARNESS_CODES[item?.harnessId] ?? HARNESS_CODES.dsh }) => {
    const values = projectionValues(item)
    const title = typeof values.title === 'string' && values.title !== ''
      ? values.title
      : typeof item?.sessionTitle === 'string' && item.sessionTitle !== ''
        ? item.sessionTitle
        : null
    const metadata = rowMetadata(item)
    return {
      harness: adapter.id,
      harnessCode: adapter.code,
      sessionId: item.sessionId,
      title,
      agentPreset: metadata.agentPreset,
      permissionPreset: metadata.permissionPreset,
      provider: metadata.provider,
      model: metadata.model,
      reasoningEffort: metadata.reasoningEffort,
      running: item.running === true,
      agentAvailable: item.agentAvailable === true,
      blank: item.blank === true,
      cwd: typeof item.cwd === 'string' ? item.cwd : null,
      updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : 0,
    }
  }

  /** Re-read one root target row after a human approval card settles. */
  const refreshTargetRow = async (exec, sessionId, action, adapter) => {
    let listed
    try {
      listed = await adapter.list({}, exec.signal)
    } catch (error) {
      throw pauseError(
        `cannot re-check target session ${sessionId} after ${action} approval: ${adapter.label} session list failed: ` +
          `${error instanceof Error ? error.message : String(error)}; no change was made`,
        error,
      )
    }
    const row = (listed?.items ?? []).find(item => item?.sessionId === sessionId)
    if (!row) {
      throw new ToolInputError(`target session ${sessionId} disappeared after ${action} approval; no change was made`)
    }
    if (row.origin === 'subagent') {
      throw new ToolInputError(`refusing ${action} for subagent session ${sessionId}: only root sessions may be managed by a manager`)
    }
    return row
  }

  const ROW_SCHEMA = {
    type: 'object',
    properties: {
      harness: { type: 'string' },
      harnessCode: { type: 'string' },
      sessionId: { type: 'string' },
      title: { oneOf: [{ type: 'string' }, { type: 'null' }] },
      agentPreset: { oneOf: [{ type: 'string' }, { type: 'null' }] },
      permissionPreset: { oneOf: [{ type: 'string' }, { type: 'null' }] },
      provider: { oneOf: [{ type: 'string' }, { type: 'null' }] },
      model: { oneOf: [{ type: 'string' }, { type: 'null' }] },
      reasoningEffort: { oneOf: [{ type: 'string' }, { type: 'null' }] },
      running: { type: 'boolean' },
      agentAvailable: { type: 'boolean' },
      blank: { type: 'boolean' },
      cwd: { oneOf: [{ type: 'string' }, { type: 'null' }] },
      updatedAt: { type: 'number' },
    },
    required: [
      'harness',
      'harnessCode',
      'sessionId',
      'title',
      'agentPreset',
      'permissionPreset',
      'provider',
      'model',
      'reasoningEffort',
      'running',
      'agentAvailable',
      'blank',
      'cwd',
      'updatedAt',
    ],
    additionalProperties: false,
  }

  const renderRow = (row) => {
    const flags = [
      row.running ? 'running' : 'idle',
      row.agentAvailable ? 'agent' : 'no-agent',
      row.blank ? 'blank' : null,
      row.agentPreset ? `preset=${row.agentPreset}` : null,
      row.permissionPreset ? `permission=${row.permissionPreset}` : null,
      row.provider || row.model ? `model=${row.provider ?? '?'}/${row.model ?? '?'}${row.reasoningEffort ? `:${row.reasoningEffort}` : ''}` : null,
    ]
      .filter(Boolean)
      .join(', ')
    return `- [${row.harnessCode ?? row.harness ?? 'DSH'}] ${row.sessionId}${row.title ? ` — ${row.title}` : ''} [${flags}] (updated ${new Date(row.updatedAt).toISOString()})${row.cwd ? ` cwd=${row.cwd}` : ''}`
  }

  const autoCreatedSessions = new Map()
  const externalAdapters = {
    ...createExternalAdapters({
      env: deps.env ?? process.env,
      fetchImpl: deps.fetchImpl,
      spawnImpl: deps.spawnImpl,
    }),
    ...(deps.harnesses && typeof deps.harnesses === 'object' ? deps.harnesses : {}),
  }
  const dshAdapter = {
    id: 'dsh',
    code: 'DSH',
    label: 'DeepSeek Harness',
    capabilities: Object.freeze({
      list: true, state: true, create: true, rename: true, prompt: true, wait: true, read: true,
      modelList: true, selectModel: true, liveGui: true, standardTools: true, ptcMode: true,
    }),
    availability: () => ({ available: true, reason: null }),
    list: (request, signal) => sessionController.list(request, signal),
    state: (request, signal) => sessionController.state(request, signal),
    prompt: (request, signal) => sessionController.prompt(request, signal),
    events: (request, signal) => sessionController.events(request, signal),
    wait: (request, signal) => sessionController.wait(request, signal),
    async create(request, signal) {
      if (typeof sessionController.create !== 'function') throw new ToolInputError('Host sessionController does not expose create() on this deployment')
      return sessionController.create({ cwd: request.cwd, agentPreset: request.agentPreset }, signal)
    },
    async rename(request, signal) {
      if (typeof sessionController.rename !== 'function') throw new ToolInputError('Host sessionController does not expose rename() on this deployment')
      return sessionController.rename(request, signal)
    },
    async modelCatalog() {
      if (typeof sessionController.modelCatalog !== 'function') {
        throw new ToolInputError('Host sessionController does not expose modelCatalog() on this deployment')
      }
      return sessionController.modelCatalog()
    },
    async readModelSelection(sessionId) {
      const targetAgent = await resolveSelectableAgent(sessionId)
      return readModelSelection(targetAgent, sessionId)
    },
    async applyModelSelection(sessionId, selection) {
      const targetAgent = await resolveSelectableAgent(sessionId)
      const previous = readModelSelection(targetAgent, sessionId)
      return applyModelSelection(sessionId, targetAgent, selection, previous)
    },
  }
  const adapters = { dsh: dshAdapter, ...externalAdapters }
  const adapterById = (raw, { defaultId = 'dsh', allowUnavailable = false } = {}) => {
    const id = raw === undefined || raw === null || String(raw).trim() === ''
      ? defaultId
      : normalizeHarnessId(String(raw))
    if (id === null) {
      throw new ToolInputError(`unknown harness ${JSON.stringify(raw)}; supported harnesses: ${Object.keys(adapters).join(', ')}`)
    }
    const adapter = adapters[id]
    if (!adapter) throw new ToolInputError(`harness ${JSON.stringify(id)} is not installed in this bridge`)
    const av = typeof adapter.availability === 'function' ? adapter.availability() : { available: true, reason: null }
    if (!av.available && !allowUnavailable) {
      throw new ToolInputError(`${adapter.label} adapter unavailable: ${av.reason ?? 'not configured'}`)
    }
    return adapter
  }
  const renderHarnessError = (error, adapterLabel) => {
    if (error instanceof HarnessUnavailableError || error instanceof HarnessCapabilityError) return redactSecrets(error.message)
    return redactSecrets(`${adapterLabel} adapter error: ${error instanceof Error ? error.message : String(error)}`)
  }

  return [
    // ── 0. session_bridge_harnesses ─────────────────────────────────────
    {
      name: 'session_bridge_harnesses',
      description:
        'List cross-harness bridge adapters with their fixed harness codes (DSH, OPD, CLC, CDX), live availability, capability flags, ' +
        'and local benchmark/capability registry notes. Leader uses this plus session_bridge_models to recommend models/harnesses.',
      parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
      timeoutMs: 30000,
      output: {
        schema: {
          type: 'object',
          properties: {
            registryPath: { type: 'string' },
            harnesses: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  code: { type: 'string' },
                  label: { type: 'string' },
                  available: { type: 'boolean' },
                  reason: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                  capabilities: { type: 'object', additionalProperties: true },
                  benchmark: { type: 'object', additionalProperties: true },
                },
                required: ['id', 'code', 'label', 'available', 'reason', 'capabilities', 'benchmark'],
                additionalProperties: false,
              },
            },
          },
          required: ['registryPath', 'harnesses'],
          additionalProperties: false,
        },
        render(_args, value) {
          const lines = [`Harness capability registry: ${value.registryPath}`]
          for (const h of value.harnesses) {
            const state = h.available ? 'available' : `unavailable: ${h.reason ?? 'not configured'}`
            const caps = Object.entries(h.capabilities ?? {}).map(([k, v]) => `${k}=${String(v)}`).join(', ')
            lines.push(`- ${h.code} (${h.id}) ${h.label} — ${state}; capabilities: ${caps}; benchmark: ${JSON.stringify(h.benchmark)}`)
          }
          return [{ type: 'text', text: lines.join('\n') }]
        },
      },
      async execute() {
        const registry = await loadCapabilityRegistry()
        const harnesses = Object.values(adapters).map((adapter) => {
          const av = typeof adapter.availability === 'function' ? adapter.availability() : { available: true, reason: null }
          const registryEntry = registry?.harnesses?.[adapter.id] ?? {}
          return {
            id: adapter.id,
            code: adapter.code ?? harnessCodeFor(adapter.id) ?? adapter.id.toUpperCase(),
            label: adapter.label ?? adapter.id,
            available: av.available === true,
            reason: av.reason ?? null,
            capabilities: { ...(adapter.capabilities ?? {}), ...(registryEntry.capabilities ?? {}) },
            benchmark: registryEntry.benchmark ?? { source: null, asOf: null, scores: {}, notes: 'No benchmark data registered.' },
          }
        })
        return { registryPath: CAPABILITY_REGISTRY_PATH, harnesses }
      },
    },

    // ── 1. session_bridge_list ─────────────────────────────────────────
    {
      name: 'session_bridge_list',
      description:
        'List root chat sessions from DSH and/or an external harness adapter so a bridge caller can pick and verify a target. ' +
        'Optional harness selects dsh, opencode/opd, claude-code/clc, or codex/cdx; omit harness to list all available adapters. ' +
        'Returns compact rows including harness/harnessCode, sessionId, title, agentPreset, permissionPreset, provider, model, ' +
        'reasoningEffort, running, agentAvailable, blank, cwd and updatedAt, sorted by updatedAt descending. Subagent children ' +
        'are hidden unless includeSubagents is true; root chat sessions are the only valid session_bridge_send targets. ' +
        'Optional query is a case-insensitive substring match against sessionId, title or harness.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Optional harness filter (dsh, opencode/opd, claude-code/clc, codex/cdx). Omit for all available harnesses.' },
          query: {
            type: 'string',
            description: 'Case-insensitive substring matched against sessionId, title or harness. Omit to match everything.',
          },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: 50,
            description: 'Maximum rows to return after sorting. Defaults to 20.',
          },
          includeSubagents: {
            type: 'boolean',
            description: 'Include subagent child sessions. Defaults to false (root sessions only).',
          },
        },
        required: [],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            sessions: { type: 'array', items: ROW_SCHEMA },
            total: { type: 'integer' },
          },
          required: ['sessions', 'total'],
          additionalProperties: false,
        },
        render(_args, value) {
          const rows = Array.isArray(value.sessions) ? value.sessions : []
          if (rows.length === 0) return [{ type: 'text', text: 'No matching bridge sessions.' }]
          return [{ type: 'text', text: `Bridge sessions (${rows.length} of ${value.total}):\n${rows.map(renderRow).join('\n')}` }]
        },
      },
      async execute(args, exec) {
        const query = typeof args?.query === 'string' ? args.query.toLowerCase() : ''
        const limit = optionalInteger(args?.limit, 'limit', 1, 50, 20)
        const includeSubagents = args?.includeSubagents === true
        const selected = args?.harness === undefined || args.harness === null || String(args.harness).trim() === ''
          ? Object.values(adapters).filter((adapter) => (typeof adapter.availability === 'function' ? adapter.availability().available : true))
          : [adapterById(args.harness)]
        const rows = []
        for (const adapter of selected) {
          let listed
          try {
            listed = await adapter.list({}, exec.signal)
          } catch (error) {
            throw new ToolInputError(renderHarnessError(error, adapter.label))
          }
          for (const item of listed?.items ?? []) {
            if (!item || typeof item.sessionId !== 'string') continue
            if (item.origin === 'subagent' && !includeSubagents) continue
            const row = bridgeRow(item, adapter)
            if (query) {
              const haystack = `${row.harness} ${row.harnessCode} ${row.sessionId} ${row.title ?? ''}`.toLowerCase()
              if (!haystack.includes(query)) continue
            }
            rows.push(row)
          }
        }
        rows.sort((a, b) => b.updatedAt - a.updatedAt)
        return { sessions: rows.slice(0, limit), total: rows.length }
      },
    },

    // ── 2. session_bridge_inspect ───────────────────────────────────────
    {
      name: 'session_bridge_inspect',
      description:
        'Inspect one root bridge session without prompting it. Optional harness defaults to dsh. Returns title, harness/agentPreset, ' +
        'permissionPreset, provider/model/reasoningEffort, cwd, running/agentAvailable/blank/updatedAt, plus live cursor, active, ' +
        'queueLength and pendingInput. Use it at G0 and before dispatch to verify the target matches the locked scope, preset, ' +
        'permission and model instead of trusting a title alone.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Optional harness id/code (defaults to dsh).' },
          sessionId: { type: 'string', minLength: 1, description: 'Target root session id.' },
        },
        required: ['sessionId'],
        additionalProperties: false,
      },
      timeoutMs: 30000,
      output: {
        schema: {
          type: 'object',
          properties: {
            ...ROW_SCHEMA.properties,
            cursor: { type: 'integer' },
            active: { type: 'boolean' },
            queueLength: { type: 'integer' },
            pendingInput: { type: 'array', items: { type: 'string' } },
          },
          required: [...ROW_SCHEMA.required, 'cursor', 'active', 'queueLength', 'pendingInput'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: `session_bridge_inspect:\n${renderRow(value)}\nstate: cursor=${value.cursor}, active=${value.active}, queue=${value.queueLength}, pendingInput=[${value.pendingInput.join(', ')}]` }]
        },
      },
      async execute(args, exec) {
        const adapter = adapterById(args?.harness)
        const sessionId = requireNonEmptyString(args?.sessionId, 'sessionId')
        let listed
        try {
          listed = await adapter.list({}, exec.signal)
        } catch (error) {
          throw new ToolInputError(renderHarnessError(error, adapter.label))
        }
        const item = (listed?.items ?? []).find(row => row?.sessionId === sessionId)
        if (!item) throw new ToolInputError(`session "${sessionId}" was not found in the ${adapter.label} session list`)
        if (item.origin === 'subagent') {
          throw new ToolInputError(`session "${sessionId}" is a subagent child; only root sessions are inspectable bridge endpoints`)
        }
        let state
        try {
          state = await adapter.state({ sessionId }, exec.signal)
        } catch (error) {
          throw new ToolInputError(renderHarnessError(error, adapter.label))
        }
        const row = bridgeRow(item, adapter)
        const { cursor, active, running, queueLength, pendingInput } = stateFields(state)
        return { ...row, running, cursor, active, queueLength, pendingInput }
      },
    },

    // ── 3. session_bridge_create ────────────────────────────────────────
    {
      name: 'session_bridge_create',
      description:
        'Coordinator (orchestrator) only: independently create a new role session in DSH or a supported external harness ' +
        '(opencode/opd, claude-code/clc, codex/cdx) without asking permission, and name it under the required convention ' +
        '(Harness Code) - (Project Code): (Role) (for example DSH - KT: QA). cwd must be absolute. projectCode comes from explicit ' +
        'input or workspace .kentaur-flow.json projectCode; if absent Coordinator asks Leader/human at G0. Optional model route is ' +
        'validated against that harness model catalog and read back. Tester is a QA-only subagent and cannot be created as a root session.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Target harness id/code (defaults to dsh): dsh, opencode/opd, claude-code/clc, codex/cdx.' },
          cwd: { type: 'string', minLength: 1, description: 'Absolute workspace path for the new session.' },
          agentPreset: { type: 'string', minLength: 1, description: 'Role preset id: kflow, orchestrator, designer, deep-scan-editor, wide-scan-editor, research, egm, or custodian.' },
          projectCode: { type: 'string', description: 'Project code such as KT, KS, KF; optional when .kentaur-flow.json declares projectCode.' },
          title: { type: 'string', description: 'Optional exact title; if provided must equal the naming-convention title.' },
          provider: { type: 'string', description: 'Optional model provider id.' },
          model: { type: 'string', description: 'Optional model id (requires provider).' },
          reasoningEffort: { type: 'string', description: 'Optional model-supported reasoning effort.' },
        },
        required: ['cwd', 'agentPreset'],
        additionalProperties: false,
      },
      timeoutMs: 30000,
      output: {
        schema: {
          type: 'object',
          properties: {
            harness: { type: 'string' },
            harnessCode: { type: 'string' },
            sessionId: { type: 'string' },
            agentPreset: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            title: { type: 'string' },
            projectCode: { type: 'string' },
            cwd: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            provider: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            model: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            reasoningEffort: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            nextStep: { type: 'string' },
          },
          required: ['harness', 'harnessCode', 'sessionId', 'agentPreset', 'title', 'projectCode', 'cwd', 'provider', 'model', 'reasoningEffort', 'nextStep'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text:
              `Created ${value.harnessCode} (${value.harness}) session ${value.sessionId} titled ${JSON.stringify(value.title)} ` +
              `preset=${value.agentPreset ?? 'default'} project=${value.projectCode} cwd=${value.cwd ?? 'unknown'} ` +
              `model=${value.provider ?? '?'}/${value.model ?? '?'}${value.reasoningEffort ? `:${value.reasoningEffort}` : ''}. ` +
              value.nextStep,
          }]
        },
      },
      async execute(args, exec) {
        if (callerPreset(exec) !== COORDINATOR_PRESET) {
          throw new ToolInputError(`session_bridge_create requires Coordinator (${COORDINATOR_PRESET}); active preset: ${callerPreset(exec) ?? 'unknown'}`)
        }
        const adapter = adapterById(args?.harness)
        const cwd = requireNonEmptyString(args?.cwd, 'cwd', 4096)
        if (!isAbsolute(cwd)) throw new ToolInputError('cwd must be an absolute path to the new session workspace')
        const agentPreset = requireNonEmptyString(args?.agentPreset, 'agentPreset', 100)
        if (agentPreset === 'tester') {
          throw new ToolInputError('Tester is a QA-only subagent; Coordinator cannot create a root Tester session')
        }
        if (roleTitleForPreset(agentPreset) === null) {
          throw new ToolInputError(`unknown role preset ${JSON.stringify(agentPreset)}; supported: ${Object.keys(ROLE_LABELS).join(', ')}`)
        }
        let project
        try {
          project = await resolveProjectCode(cwd, args?.projectCode)
        } catch (error) {
          throw new ToolInputError(error instanceof Error ? error.message : String(error))
        }
        if (!project) {
          throw new ToolInputError(
            'project code is missing: pass projectCode or add {"projectCode":"KT"} to .kentaur-flow.json in the workspace; ' +
            'Coordinator must ask Leader/human for the project code at G0 when it is not configured',
          )
        }
        const expectedTitle = buildRoleSessionTitle({ harness: adapter.id, projectCode: project.code, agentPreset })
        const explicitTitle = args?.title === undefined || args.title === null || String(args.title).trim() === ''
          ? null
          : requireNonEmptyString(args.title, 'title', 200)
        if (explicitTitle !== null && explicitTitle !== expectedTitle) {
          throw new ToolInputError(
            `title ${JSON.stringify(explicitTitle)} violates naming convention; expected ${JSON.stringify(expectedTitle)}`,
          )
        }
        const title = expectedTitle
        const provider = typeof args?.provider === 'string' && args.provider.trim() !== '' ? args.provider.trim() : null
        const model = typeof args?.model === 'string' && args.model.trim() !== '' ? args.model.trim() : null
        const reasoningEffort = typeof args?.reasoningEffort === 'string' && args.reasoningEffort.trim() !== '' ? args.reasoningEffort.trim() : null
        if ((provider === null) !== (model === null)) throw new ToolInputError('provider and model must be provided together')
        if (reasoningEffort !== null && (provider === null || model === null)) {
          throw new ToolInputError('provider and model must be provided together when reasoningEffort is set')
        }
        if (provider !== null && model !== null) await validateModelSelection(provider, model, reasoningEffort, adapter, exec.signal)
        let created
        try {
          created = await adapter.create({ cwd, agentPreset, title }, exec.signal)
        } catch (error) {
          if (error instanceof HarnessUnavailableError || error instanceof HarnessCapabilityError) throw new ToolInputError(error.message)
          throw new ToolInputError(renderHarnessError(error, adapter.label))
        }
        const sessionId = typeof created?.sessionId === 'string' ? created.sessionId : ''
        if (!sessionId) throw new ToolInputError(`${adapter.label} create() returned no sessionId`)
        let renamed
        try {
          renamed = await adapter.rename({ sessionId, title }, exec.signal)
        } catch (error) {
          throw new ToolInputError(renderHarnessError(error, adapter.label))
        }
        const acceptedTitle = typeof renamed?.title === 'string' ? renamed.title : title
        if (acceptedTitle !== title) {
          throw new ToolInputError(`rename read-back mismatch after create: requested ${JSON.stringify(title)} but accepted ${JSON.stringify(acceptedTitle)}`)
        }
        let selected = null
        if (provider !== null && model !== null) {
          try {
            selected = await selectSessionModel(sessionId, provider, model, reasoningEffort, adapter, exec.signal)
          } catch (error) {
            throw new ToolInputError(renderHarnessError(error, adapter.label))
          }
        }
        autoCreatedSessions.set(`${adapter.id}:${sessionId}`, {
          harness: adapter.id,
          projectCode: project.code,
          agentPreset,
          title,
        })
        return {
          harness: adapter.id,
          harnessCode: adapter.code,
          sessionId,
          agentPreset,
          title,
          projectCode: project.code,
          cwd,
          provider: selected?.selected?.provider ?? null,
          model: selected?.selected?.model ?? null,
          reasoningEffort: selected?.selected?.reasoningEffort ?? null,
          nextStep: adapter.id === 'dsh'
            ? 'Open/inspect the new DSH session; for read-only roles run kflow_preflight there to lock read-only, then session_bridge_inspect with harness dsh to verify boundary/preset/model/title.'
            : adapter.id === 'opencode'
              ? 'Open/inspect the new OpenCode session; confirm role permissions/agent and run kentaur_flow_preflight inside OpenCode for read-only roles, then session_bridge_inspect with harness opencode to verify boundary/preset/model/title.'
              : `CLI adapter sessions are tracked locally in this Host process only; inspect with session_bridge_inspect harness ${adapter.id}, verify permissions manually, and report CLI limits honestly.`,
        }
      },
    },

    // ── 4. session_bridge_rename ───────────────────────────────────────
    {
      name: 'session_bridge_rename',
      description:
        'Rename the calling session (omit sessionId) or another root session. Any session may rename itself. Coordinator ' +
        '(orchestrator) may independently rename a role session it created with session_bridge_create using the required naming ' +
        'convention (Harness Code) - (Project Code): (Role) without human approval; Manager presets (Leader kflow / Coordinator ' +
        'orchestrator) may rename other existing root sessions only with an explicit human Yes UI selection (custom text/skip/no ' +
        'answer pauses with no rename). Keeper Agent and subagent children have no cross-session rename right.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Optional target harness id/code (defaults to dsh).' },
          sessionId: { type: 'string', description: 'Optional target session id; omit to rename the calling session.' },
          title: { type: 'string', minLength: 1, description: 'New title; Coordinator auto-renames must follow (Harness Code) - (Project Code): (Role).' },
        },
        required: ['title'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            harness: { type: 'string' },
            harnessCode: { type: 'string' },
            sessionId: { type: 'string' },
            title: { type: 'string' },
            seq: { type: 'integer' },
            humanApproved: { type: 'boolean' },
            autoNamed: { type: 'boolean' },
          },
          required: ['harness', 'harnessCode', 'sessionId', 'title', 'seq', 'humanApproved', 'autoNamed'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text: `Renamed ${value.harnessCode} session ${value.sessionId} to ${JSON.stringify(value.title)} (seq ${value.seq}); humanApproved=${value.humanApproved}; autoNamed=${value.autoNamed}.`,
          }]
        },
      },
      async execute(args, exec) {
        const adapter = adapterById(args?.harness)
        const caller = callerAgent(exec)
        const targetId = args?.sessionId === undefined || args.sessionId === null || args.sessionId === ''
          ? caller.session.id
          : requireNonEmptyString(args.sessionId, 'sessionId')
        const title = requireNonEmptyString(args?.title, 'title', 500)
        if ((args?.sessionId === undefined || args.sessionId === null || args.sessionId === '') && adapter.id !== 'dsh') {
          throw new ToolInputError('sessionId is required when renaming on an external harness')
        }
        let authorization
        try {
          authorization = await authorizeSessionMutation(exec, targetId, 'rename', adapter)
        } catch (error) {
          throw error instanceof ToolInputError ? error : new ToolInputError(renderHarnessError(error, adapter.label))
        }
        let humanApproved = false
        let autoNamed = false
        if (!authorization.isSelf) {
          const key = `${adapter.id}:${targetId}`
          const meta = autoCreatedSessions.get(key)
          if (meta && callerPreset(exec) === COORDINATOR_PRESET) {
            const expectedRole = roleTitleForPreset(meta.agentPreset)
            const parsed = parseSessionTitle(title)
            if (!parsed || parsed.harnessCode !== adapter.code || parsed.roleTitle !== expectedRole) {
              throw new ToolInputError(
                `Coordinator auto-rename must follow naming convention (Harness Code) - (Project Code): (Role) ` +
                `with harness code ${adapter.code} and role ${JSON.stringify(expectedRole ?? meta.agentPreset)}; got ${JSON.stringify(title)}`,
              )
            }
            meta.projectCode = parsed.projectCode
            meta.title = title
            autoNamed = true
          } else {
            let targetRow = authorization.targetRow
            let notice = ''
            for (;;) {
              const target = bridgeRow(targetRow, adapter)
              const role = target.agentPreset
                ? `${ROLE_LABELS[target.agentPreset] ?? target.agentPreset} (${target.agentPreset})`
                : 'unknown'
              const currentTitle = target.title
              const question = [
                ...(notice === '' ? [] : [notice, '']),
                'Approve cross-session rename?',
                '',
                `Harness: ${adapter.label} (${adapter.code})`,
                `Session: ${currentTitle ?? '(untitled)'}`,
                `Session ID: ${targetId}`,
                `Role: ${role}`,
                `Current title: ${currentTitle ?? '(untitled)'}`,
                `Proposed title: ${title}`,
                '',
                'This renames only the selected root session; the calling session and global defaults are unchanged.',
              ].join('\n')
              const selected = await askHumanYesNo(exec, {
                id: 'bridge-rename-approval',
                header: 'Approve cross-session rename',
                question,
              })
              if (selected !== 'Yes') {
                throw new ToolInputError(
                  `cross-session rename of session ${targetId} requires an explicit human Yes selection; ` +
                    `${selected === null ? 'no answer/custom text/skip was given' : `human selected ${JSON.stringify(selected)}`}; no rename was applied` +
                    `${selected === null ? '; paused' : ''}`,
                )
              }
              const freshRow = await refreshTargetRow(exec, targetId, 'rename', adapter)
              const freshTitle = bridgeRow(freshRow, adapter).title
              if (freshTitle !== currentTitle) {
                notice = `Target title changed while awaiting approval (shown ${JSON.stringify(currentTitle ?? '(untitled)')}, now ${JSON.stringify(freshTitle ?? '(untitled)')}). No rename was applied. Please approve again only for the updated current title.`
                targetRow = freshRow
                continue
              }
              break
            }
            humanApproved = true
          }
        }
        let result
        try {
          result = await adapter.rename({ sessionId: targetId, title }, exec.signal)
        } catch (error) {
          throw pauseError(
            `rename failed for session ${targetId}: ${error instanceof Error ? error.message : String(error)}. ${bridgeErrorGuidance(error)}`,
            error,
          )
        }
        const acceptedTitle = typeof result?.title === 'string' ? result.title : title
        if (acceptedTitle !== title) {
          throw new ToolInputError(
            `rename read-back mismatch for session ${targetId}: requested ${JSON.stringify(title)} but harness accepted ${JSON.stringify(acceptedTitle)}`,
          )
        }
        return {
          harness: adapter.id,
          harnessCode: adapter.code,
          sessionId: targetId,
          title: acceptedTitle,
          seq: Number.isInteger(result?.seq) ? result.seq : 0,
          humanApproved,
          autoNamed,
        }
      },
    },

    // ── 5. session_bridge_models ───────────────────────────────────────
    {
      name: 'session_bridge_models',
      description:
        'List the currently routable AI models grouped by provider with supported reasoning effort ids for a harness. ' +
        'Optional harness defaults to dsh; use dsh, opencode/opd, claude-code/clc or codex/cdx. Leader uses this list ' +
        '(and session_bridge_harnesses) to recommend the best model per chat session; only Leader asks the human.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Optional harness id/code (defaults to dsh).' },
        },
        required: [],
        additionalProperties: false,
      },
      timeoutMs: 30000,
      output: {
        schema: {
          type: 'object',
          properties: {
            defaultProvider: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            defaultModel: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            defaultReasoningEffort: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            groups: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  name: { type: 'string' },
                  models: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        id: { type: 'string' },
                        name: { type: 'string' },
                        reasoningEfforts: { type: 'array', items: { type: 'string' } },
                        defaultReasoningEffort: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                      },
                      required: ['id', 'name', 'reasoningEfforts', 'defaultReasoningEffort'],
                      additionalProperties: false,
                    },
                  },
                },
                required: ['id', 'name', 'models'],
                additionalProperties: false,
              },
            },
            failures: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  name: { type: 'string' },
                  message: { type: 'string' },
                },
                required: ['id', 'name', 'message'],
                additionalProperties: false,
              },
            },
          },
          required: ['defaultProvider', 'defaultModel', 'defaultReasoningEffort', 'groups', 'failures'],
          additionalProperties: false,
        },
        render(_args, value, ...rest) {
          const lines = [`Default: ${value.defaultProvider ?? '?'}/${value.defaultModel ?? '?'}${value.defaultReasoningEffort ? `:${value.defaultReasoningEffort}` : ''}`]
          for (const group of value.groups) {
            lines.push(`${group.name} (${group.id}):`)
            for (const model of group.models) {
              const efforts = model.reasoningEfforts.length > 0 ? ` [efforts: ${model.reasoningEfforts.join(', ')}${model.defaultReasoningEffort ? `; default ${model.defaultReasoningEffort}` : ''}]` : ''
              lines.push(`- ${group.id}/${model.id} — ${model.name}${efforts}`)
            }
          }
          for (const failure of value.failures) lines.push(`! ${failure.id}: ${failure.message}`)
          return [{ type: 'text', text: lines.join('\n') }]
        },
      },
      async execute(args, exec) {
        callerAgent(exec)
        const adapter = adapterById(args?.harness)
        let catalog
        try {
          if (typeof adapter.modelCatalog !== 'function') throw new Error(`${adapter.label} adapter has no model catalog`)
          catalog = await adapter.modelCatalog(exec.signal)
        } catch (error) {
          if (error instanceof HarnessUnavailableError || error instanceof HarnessCapabilityError) throw new ToolInputError(error.message)
          throw new ToolInputError(renderHarnessError(error, adapter.label))
        }
        const def = catalog?.default && typeof catalog.default === 'object' ? catalog.default : {}
        return {
          defaultProvider: typeof def.provider === 'string' ? def.provider : (typeof catalog?.defaultProvider === 'string' ? catalog.defaultProvider : null),
          defaultModel: typeof def.model === 'string' ? def.model : (typeof catalog?.defaultModel === 'string' ? catalog.defaultModel : null),
          defaultReasoningEffort: typeof def.reasoningEffort === 'string' ? def.reasoningEffort : (typeof catalog?.defaultReasoningEffort === 'string' ? catalog.defaultReasoningEffort : null),
          groups: (catalog?.groups ?? []).map(group => ({
            id: String(group.id),
            name: String(group.name ?? group.id),
            models: (group.models ?? []).map(model => ({
              id: String(model.id),
              name: String(model.name ?? model.id),
              reasoningEfforts: (model.reasoning?.efforts ?? model.reasoningEfforts ?? []).map(effort => typeof effort === 'string' ? effort : String(effort.id)).filter(Boolean),
              defaultReasoningEffort: typeof model.reasoning?.defaultEffort === 'string'
                ? model.reasoning.defaultEffort
                : typeof model.defaultReasoningEffort === 'string' ? model.defaultReasoningEffort : null,
            })),
          })),
          failures: (catalog?.failures ?? []).map(failure => ({
            id: String(failure.id ?? ''),
            name: String(failure.name ?? failure.id ?? ''),
            message: String(failure.message ?? ''),
          })),
        }
      },
    },

    // ── 6. session_bridge_select_model ──────────────────────────────────
    {
      name: 'session_bridge_select_model',
      description:
        'Choose an AI model and optional reasoning effort for the calling DSH session (omit sessionId) or another root session. ' +
        'Changes are session-local, never update the global default, and are verified by reading the target session model back. ' +
        'Only Leader (kflow) asks the human for per-session model choices and recommendations from each harness model list; ' +
        'Leader relays the human-approved target/model/error to Coordinator (orchestrator), and ONLY Coordinator may apply a ' +
        'cross-session change by passing non-empty approvalRef plus the verbatim error/reason. Coordinator applies it without a ' +
        'second human prompt. Self changes need no approval. Use session_bridge_models with harness first for valid ids.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Optional target harness id/code (defaults to dsh).' },
          sessionId: { type: 'string', description: 'Optional target session id; omit for calling DSH session.' },
          provider: { type: 'string', minLength: 1, description: 'Provider id from session_bridge_models.' },
          model: { type: 'string', minLength: 1, description: 'Model id under the provider.' },
          reasoningEffort: { type: 'string', description: 'Optional supported reasoning effort id for that model.' },
          approvalRef: { type: 'string', description: 'Required for cross-session changes: Leader/human approval reference (bridge message id or ledger reference).' },
          error: { type: 'string', description: 'Required for cross-session changes: verbatim error or reason Leader showed to the human.' },
        },
        required: ['provider', 'model'],
        additionalProperties: false,
      },
      timeoutMs: 30000,
      output: {
        schema: {
          type: 'object',
          properties: {
            harness: { type: 'string' },
            harnessCode: { type: 'string' },
            sessionId: { type: 'string' },
            provider: { type: 'string' },
            model: { type: 'string' },
            reasoningEffort: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            previousProvider: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            previousModel: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            previousReasoningEffort: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            localOnly: { type: 'boolean' },
            leaderApproved: { type: 'boolean' },
            approvalRef: { oneOf: [{ type: 'string' }, { type: 'null' }] },
          },
          required: ['harness', 'harnessCode', 'sessionId', 'provider', 'model', 'reasoningEffort', 'previousProvider', 'previousModel', 'previousReasoningEffort', 'localOnly', 'leaderApproved', 'approvalRef'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text:
              `${value.harnessCode} session ${value.sessionId} model set to ${value.provider}/${value.model}` +
              `${value.reasoningEffort === null ? ' (default effort)' : `:${value.reasoningEffort}`} ` +
              `(previous ${value.previousProvider ?? '?'}/${value.previousModel ?? '?'}${value.previousReasoningEffort ? `:${value.previousReasoningEffort}` : ''}); ` +
              `localOnly=${value.localOnly}; verified by read-back; leaderApproved=${value.leaderApproved}` +
              `${value.approvalRef ? `; approvalRef=${value.approvalRef}` : ''}.`,
          }]
        },
      },
      async execute(args, exec) {
        const adapter = adapterById(args?.harness)
        const caller = callerAgent(exec)
        const omittedSession = args?.sessionId === undefined || args.sessionId === null || args.sessionId === ''
        if (omittedSession && adapter.id !== 'dsh') {
          throw new ToolInputError('sessionId is required when changing a model on an external harness')
        }
        const targetId = omittedSession ? caller.session.id : requireNonEmptyString(args.sessionId, 'sessionId')
        const provider = requireNonEmptyString(args?.provider, 'provider')
        const model = requireNonEmptyString(args?.model, 'model')
        const reasoningEffort = args?.reasoningEffort === undefined
          ? undefined
          : String(args.reasoningEffort).trim()
        const isSelf = adapter.id === 'dsh' && targetId === caller.session.id
        let authorization = null
        let approvalRef = null
        let errorContext = ''
        if (!isSelf) {
          if (callerPreset(exec) !== COORDINATOR_PRESET) {
            throw new ToolInputError(
              `cross-session model changes require Coordinator (${COORDINATOR_PRESET}) applying a Leader-approved choice; active preset: ${callerPreset(exec) ?? 'unknown'}. Leader asks the human and relays the approved choice to Coordinator.`,
            )
          }
          approvalRef = requireNonEmptyString(args?.approvalRef, 'approvalRef', 2000).trim()
          if (containsSecretShape(approvalRef)) throw new ToolInputError('approvalRef contains a secret-shaped literal; redact it as [REDACTED]')
          if (args?.error === undefined || typeof args.error !== 'string' || args.error.trim() === '') {
            throw new ToolInputError('error is required for a cross-session model change: pass the verbatim error or reason Leader showed the human')
          }
          errorContext = args.error.trim()
          if (errorContext.length > 4000) throw new ToolInputError('error must be at most 4000 characters; summarize the verbatim error without secrets')
          if (containsSecretShape(errorContext)) throw new ToolInputError('error contains a secret-shaped literal; redact it as [REDACTED] before applying')
          authorization = await authorizeSessionMutation(exec, targetId, 'model change', adapter)
        }
        const { selection } = await prepareModelSelection(provider, model, reasoningEffort, adapter, exec.signal)
        let applied
        try {
          applied = await adapter.applyModelSelection(targetId, selection, exec.signal)
        } catch (error) {
          throw new ToolInputError(renderHarnessError(error, adapter.label))
        }
        return {
          harness: adapter.id,
          harnessCode: adapter.code,
          sessionId: targetId,
          provider: applied.selected.provider,
          model: applied.selected.model,
          reasoningEffort: applied.selected.reasoningEffort ?? null,
          previousProvider: applied.previous?.provider ?? null,
          previousModel: applied.previous?.model ?? null,
          previousReasoningEffort: applied.previous?.reasoningEffort ?? null,
          localOnly: true,
          leaderApproved: !isSelf && authorization !== null,
          approvalRef,
        }
      },
    },

    // ── 7. session_bridge_send ─────────────────────────────────────────
    {
      name: 'session_bridge_send',
      description:
        'Send one text prompt into another root chat session in DSH or an external harness adapter (harness defaults to dsh). ' +
        'The prompt appears visibly in that session and resumes a cold session when supported. On success returns accepted, requestId, ' +
        'mode, preCursor and guardDecision: pass preCursor as afterSeq to session_bridge_wait to read exactly the ' +
        'replies that follow. expectedCwd (absolute), expectedAgentPreset and expectedPermission are MANDATORY ' +
        'guards. A mismatch does not queue anything until the human picks Fix first, Proceed once or Stop in a UI ' +
        'prompt; only an exact Proceed once selection sends once, while custom text, skip, close, no answer or an ' +
        'unavailable UI pauses. Refuses the caller\'s own session id (self-loop), subagent child targets and missing ' +
        'target metadata. mode "queue" appends to the inbox; "steer" steers a running turn. Delivery errors are ' +
        'reported with retry/region/context/stall/wrong-folder guidance; an unacknowledged prompt is never assumed ' +
        'accepted.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Optional target harness id/code (defaults to dsh): dsh, opencode/opd, claude-code/clc, codex/cdx.' },
          sessionId: {
            type: 'string',
            minLength: 1,
            description: 'Target root session id from session_bridge_list.',
          },
          text: {
            type: 'string',
            minLength: 1,
            description: 'Non-empty prompt text delivered to the target session.',
          },
          mode: {
            type: 'string',
            enum: ['queue', 'steer'],
            description: 'Delivery mode. Defaults to "queue".',
          },
          expectedCwd: {
            type: 'string',
            minLength: 1,
            description: 'Required absolute target cwd (trailing slashes ignored).',
          },
          expectedAgentPreset: {
            type: 'string',
            minLength: 1,
            description: 'Required target agentPreset id (kflow, orchestrator, designer, deep-scan-editor, wide-scan-editor, egm, custodian, research).',
          },
          expectedPermission: {
            type: 'string',
            minLength: 1,
            description: 'Required target permission preset (read-only, workspace-write, ...).',
          },
        },
        required: ['sessionId', 'text', 'expectedCwd', 'expectedAgentPreset', 'expectedPermission'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            accepted: { type: 'boolean' },
            sessionId: { type: 'string' },
            requestId: { type: 'string' },
            mode: { type: 'string' },
            preCursor: { type: 'integer' },
            wasRunning: { type: 'boolean' },
            guardDecision: { type: 'string', enum: ['match', 'Proceed once'] },
          },
          required: ['accepted', 'sessionId', 'requestId', 'mode', 'preCursor', 'wasRunning', 'guardDecision'],
          additionalProperties: false,
        },
        render(_args, value) {
          const approval = value.guardDecision === 'Proceed once'
            ? 'Guard mismatch was explicitly approved once by the human. '
            : ''
          return [
            {
              type: 'text',
              text:
                `${approval}Prompt ${value.requestId} accepted by ${value.sessionId} (mode ${value.mode}). ` +
                `preCursor ${value.preCursor}; session was ${value.wasRunning ? 'running' : 'idle'} before dispatch. ` +
                `Call session_bridge_wait with afterSeq ${value.preCursor} to read the replies.`,
            },
          ]
        },
      },
      async execute(args, exec) {
        const adapter = adapterById(args?.harness)
        const sessionId = requireNonEmptyString(args?.sessionId, 'sessionId')
        const text = requireNonEmptyString(args?.text, 'text')
        const mode = args?.mode === undefined ? 'queue' : args.mode
        if (mode !== 'queue' && mode !== 'steer') {
          throw new ToolInputError(`mode must be 'queue' or 'steer', got ${JSON.stringify(mode)}`)
        }
        const expectedCwdValue = requireNonEmptyString(args?.expectedCwd, 'expectedCwd', 4096)
        const expectedCwd = normalizeCwd(expectedCwdValue)
        if (expectedCwd === null || !isAbsolute(expectedCwd)) {
          throw new ToolInputError('expectedCwd must be an absolute path')
        }
        const expectedAgentPreset = requireNonEmptyString(args?.expectedAgentPreset, 'expectedAgentPreset', 100)
        const expectedPermission = requireNonEmptyString(args?.expectedPermission, 'expectedPermission', 100)

        // Safety guard 1: never let a DSH session prompt itself.
        const selfId = exec?.agent?.session?.id
        if (adapter.id === 'dsh' && typeof selfId === 'string' && selfId === sessionId) {
          throw new ToolInputError(
            `refusing to send to my own session (${sessionId}): a session cannot prompt itself. ` +
              'Pick a different target session from session_bridge_list.',
          )
        }

        // Safety guard 2: pre-dispatch passive state — confirms the target
        // exists and captures preCursor for the follow-up wait.
        let state
        try {
          state = await adapter.state({ sessionId }, exec.signal)
        } catch (error) {
          throw new ToolInputError(
            `target session ${sessionId} is not readable: ${error?.message ?? String(error)}. ${bridgeErrorGuidance(error)}`,
          )
        }

        // Mandatory verified metadata guards: no prompt is queued unless the
        // target row is available and all three expected values match, or the
        // human explicitly selects Proceed once in the UI.
        let targetRow
        try {
          const listed = await adapter.list({}, exec.signal)
          targetRow = (listed?.items ?? []).find((item) => item?.sessionId === sessionId)
        } catch (error) {
          throw pauseError(
            `cannot verify mandatory guards for ${sessionId}: Host session list failed: ${error instanceof Error ? error.message : String(error)}; no prompt was sent. ${bridgeErrorGuidance(error)}`,
            error,
          )
        }
        if (targetRow?.origin === 'subagent') {
          throw new ToolInputError(
            `refusing to send to subagent session ${sessionId}: only root chat sessions accept bridge prompts. ` +
              'Pick a root session from session_bridge_list.',
          )
        }
        if (!targetRow) {
          throw new ToolInputError(
            `refusing to send: target ${sessionId} was not found in the Host session list for mandatory guard verification`,
          )
        }
        const metadata = rowMetadata(targetRow)
        const actualCwd = normalizeCwd(targetRow?.cwd)
        const mismatches = []
        if (actualCwd === null || actualCwd !== expectedCwd) {
          mismatches.push(`cwd: expected ${JSON.stringify(expectedCwd)} but target has ${JSON.stringify(targetRow?.cwd ?? null)}`)
        }
        if (metadata.agentPreset !== expectedAgentPreset) {
          mismatches.push(`agentPreset: expected ${JSON.stringify(expectedAgentPreset)} but target has ${JSON.stringify(metadata.agentPreset)}`)
        }
        if (metadata.permissionPreset !== expectedPermission) {
          mismatches.push(`permission: expected ${JSON.stringify(expectedPermission)} but target has ${JSON.stringify(metadata.permissionPreset)}`)
        }

        let guardDecision = 'match'
        if (mismatches.length > 0) {
          const target = bridgeRow(targetRow, adapter)
          const role = target.agentPreset
            ? `${ROLE_LABELS[target.agentPreset] ?? target.agentPreset} (${target.agentPreset})`
            : 'unknown'
          const question = [
            'Session guard mismatch before sending a prompt.',
            '',
            `Harness: ${adapter.label} (${adapter.code})`,
            `Target title: ${target.title ?? '(untitled)'}`,
            `Target session ID: ${sessionId}`,
            `Target role: ${role}`,
            `Target cwd: ${target.cwd ?? 'unknown'}`,
            '',
            'Mismatches:',
            ...mismatches.map((item) => `- ${item}`),
            '',
            'Choose exactly one option: Fix first (recommended: do not send; fix the target session or guards, then retry), ' +
              'Proceed once (send this one prompt despite the mismatch; no waiver is persisted), or Stop (do not send; pause the run). ' +
              'Custom text, skip, close, or no answer sends nothing and pauses.',
          ].join('\n')
          const decision = await askHumanQuestion(exec, {
            id: 'bridge-send-guard-mismatch',
            header: 'Send guard mismatch',
            question,
            options: [
              { label: GUARD_DECISIONS[0], description: 'Do not send; fix the target session or guards, then retry.' },
              { label: GUARD_DECISIONS[1], description: 'Send this one prompt despite the mismatch; nothing persists.' },
              { label: GUARD_DECISIONS[2], description: 'Abort this send and pause the run.' },
            ],
          })
          if (decision === null) {
            throw new ToolInputError(
              'guard mismatch human decision was skipped, closed, unanswered, or used custom text; no prompt was sent; paused. ' +
                'Select Fix first, Proceed once or Stop through the UI.',
            )
          }
          if (decision === 'Fix first') {
            throw new ToolInputError(
              'guard mismatch: human selected Fix first; no prompt was sent. Fix the target session/guards so expectedCwd, ' +
                'expectedAgentPreset and expectedPermission match, then retry.',
            )
          }
          if (decision === 'Stop') {
            throw new ToolInputError(
              'guard mismatch: human selected Stop; no prompt was sent. Stop and report the mismatch to the human/Leader.',
            )
          }
          guardDecision = decision
        }

        // Safety guard 3: unique request identity for the accepted inbox input.
        const requestId = `bridge-${randomUUID()}`
        try {
          await adapter.prompt(
            { requestId, sessionId, mode, content: [{ type: 'text', text }] },
            exec.signal,
          )
        } catch (error) {
          throw pauseError(
            `prompt delivery to session ${sessionId} failed: ${redactSecrets(error instanceof Error ? error.message : String(error))}. ` +
              `No accepted delivery can be assumed. ${bridgeErrorGuidance(error)}`,
            error,
          )
        }

        return {
          accepted: true,
          sessionId,
          requestId,
          mode,
          preCursor: Number.isInteger(state?.cursor) ? state.cursor : 0,
          wasRunning: state?.running === true,
          guardDecision,
        }
      },
    },

    // ── 8. session_bridge_wait ─────────────────────────────────────────
    {
      name: 'session_bridge_wait',
      description:
        'Wait until the target session goes idle, needs input, or the timeout expires, then return a compact ' +
        'summary: reason, cursor, active, running, queueLength, pendingInput, truncated and the assistant ' +
        'messages produced after afterSeq (seq, time, role and extracted text, bounded at 64000 chars per ' +
        'message). A wait timeout is reported as reason "timeout" with a fresh passive state instead of an ' +
        'error, so polling loops stay resilient. Pass afterSeq from session_bridge_send to read exactly the ' +
        'replies to that prompt. A timeout is not proof of completion: retry bounded waits, and after 3 consecutive ' +
        'timeouts with no new message pause and report a stall with the observed state; never invent the missing reply.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Optional target harness id/code (defaults to dsh).' },
          sessionId: {
            type: 'string',
            minLength: 1,
            description: 'Target root session id.',
          },
          afterSeq: {
            type: 'integer',
            minimum: -1,
            description: 'Exclusive output cursor: only messages with seq > afterSeq are returned.',
          },
          timeoutMs: {
            type: 'integer',
            minimum: 1000,
            maximum: 55000,
            description: 'Wait budget in milliseconds. Defaults to 45000.',
          },
          maxMessages: {
            type: 'integer',
            minimum: 1,
            maximum: 20,
            description: 'Assistant-message budget. Defaults to 6.',
          },
        },
        required: ['sessionId'],
        additionalProperties: false,
      },
      timeoutMs: 65000,
      output: {
        schema: {
          type: 'object',
          properties: {
            reason: { type: 'string', enum: ['idle', 'input-required', 'timeout'] },
            sessionId: { type: 'string' },
            cursor: { type: 'integer' },
            active: { type: 'boolean' },
            running: { type: 'boolean' },
            queueLength: { type: 'integer' },
            pendingInput: { type: 'array', items: { type: 'string' } },
            truncated: { type: 'boolean' },
            assistantMessages: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  seq: { type: 'integer' },
                  time: { type: 'number' },
                  role: { type: 'string' },
                  text: { type: 'string' },
                },
                required: ['seq', 'time', 'role', 'text'],
                additionalProperties: false,
              },
            },
          },
          required: [
            'reason',
            'sessionId',
            'cursor',
            'active',
            'running',
            'queueLength',
            'pendingInput',
            'truncated',
            'assistantMessages',
          ],
          additionalProperties: false,
        },
        render(_args, value) {
          const messages = Array.isArray(value.assistantMessages) ? value.assistantMessages : []
          const tail = messages
            .map((message) => `--- seq ${message.seq} ---\n${message.text}`)
            .join('\n')
          return [
            {
              type: 'text',
              text:
                `session_bridge_wait(${value.sessionId}): reason ${value.reason}, cursor ${value.cursor}, ` +
                `running ${value.running}, queue ${value.queueLength}, pendingInput [${value.pendingInput.join(', ')}], ` +
                `truncated ${value.truncated}, ${messages.length} assistant message(s).` +
                (tail ? `\n${tail}` : ''),
            },
          ]
        },
      },
      async execute(args, exec) {
        const adapter = adapterById(args?.harness)
        const sessionId = requireNonEmptyString(args?.sessionId, 'sessionId')
        const afterSeq =
          args?.afterSeq === undefined ? undefined : optionalInteger(args.afterSeq, 'afterSeq', -1)
        const timeoutMs = optionalInteger(args?.timeoutMs, 'timeoutMs', 1000, 55000, 45000)
        const maxMessages = optionalInteger(args?.maxMessages, 'maxMessages', 1, 20, 6)

        const request = { sessionId, timeoutMs, maxMessages }
        if (afterSeq !== undefined) request.afterSeq = afterSeq

        let res
        try {
          res = await adapter.wait(request, exec.signal)
        } catch (error) {
          if (error?.code === 'session/wait-timeout') {
            // No stopping state arrived before the deadline: degrade to a fresh
            // passive read instead of throwing, so polling loops stay alive.
            const state = await adapter.state({ sessionId }, exec.signal)
            return {
              // The wait observed no stopping state, so the session is conservatively
              // reported as still running at the deadline.
              reason: 'timeout',
              sessionId,
              ...stateFields(state),
              running: true,
              truncated: false,
              assistantMessages: [],
            }
          }
          throw error
        }

        const messages = (res?.output?.records ?? [])
          .map(extractRecord)
          .filter((message) => message && message.role === 'assistant')
          .sort((a, b) => a.seq - b.seq)

        return {
          reason: res?.reason,
          sessionId,
          ...stateFields(res?.state),
          truncated: res?.output?.truncated === true,
          assistantMessages: messages,
        }
      },
    },

    // ── 9. session_bridge_read_tail ────────────────────────────────────
    {
      name: 'session_bridge_read_tail',
      description:
        'Read the tail of another root session without waiting: passive state (cursor, active, running, ' +
        'queueLength, pendingInput) plus the most recent user and assistant messages (seq, time, role and ' +
        'extracted text, bounded at 64000 chars per message), filtered to seq > afterSeq when given. Returns ' +
        'hasMore when older history exists. Use it to monitor a session between session_bridge_wait calls.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Optional target harness id/code (defaults to dsh).' },
          sessionId: {
            type: 'string',
            minLength: 1,
            description: 'Target root session id.',
          },
          maxMessages: {
            type: 'integer',
            minimum: 1,
            maximum: 20,
            description: 'History message budget for the tail page. Defaults to 6.',
          },
          afterSeq: {
            type: 'integer',
            minimum: -1,
            description: 'When given, only messages with seq > afterSeq are returned.',
          },
        },
        required: ['sessionId'],
        additionalProperties: false,
      },
      timeoutMs: 30000,
      output: {
        schema: {
          type: 'object',
          properties: {
            sessionId: { type: 'string' },
            cursor: { type: 'integer' },
            active: { type: 'boolean' },
            running: { type: 'boolean' },
            queueLength: { type: 'integer' },
            pendingInput: { type: 'array', items: { type: 'string' } },
            hasMore: { type: 'boolean' },
            messages: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  seq: { type: 'integer' },
                  time: { type: 'number' },
                  role: { type: 'string' },
                  text: { type: 'string' },
                },
                required: ['seq', 'time', 'role', 'text'],
                additionalProperties: false,
              },
            },
          },
          required: [
            'sessionId',
            'cursor',
            'active',
            'running',
            'queueLength',
            'pendingInput',
            'hasMore',
            'messages',
          ],
          additionalProperties: false,
        },
        render(_args, value) {
          const messages = Array.isArray(value.messages) ? value.messages : []
          const tail = messages
            .map((message) => `--- seq ${message.seq} (${message.role}) ---\n${message.text}`)
            .join('\n')
          return [
            {
              type: 'text',
              text:
                `session_bridge_read_tail(${value.sessionId}): cursor ${value.cursor}, running ${value.running}, ` +
                `queue ${value.queueLength}, pendingInput [${value.pendingInput.join(', ')}], ` +
                `hasMore ${value.hasMore}, ${messages.length} message(s).` +
                (tail ? `\n${tail}` : ''),
            },
          ]
        },
      },
      async execute(args, exec) {
        const adapter = adapterById(args?.harness)
        const sessionId = requireNonEmptyString(args?.sessionId, 'sessionId')
        const maxMessages = optionalInteger(args?.maxMessages, 'maxMessages', 1, 20, 6)
        const afterSeq =
          args?.afterSeq === undefined ? undefined : optionalInteger(args.afterSeq, 'afterSeq', -1)

        const state = await adapter.state({ sessionId }, exec.signal)
        const page = await adapter.events(
          { address: { kind: 'session', sessionId }, maxMessages },
          exec.signal,
        )

        const messages = (page?.records ?? [])
          .filter((record) => {
            if (afterSeq === undefined) return true
            const seq = record?.event?.seq
            return typeof seq === 'number' && seq > afterSeq
          })
          .map(extractRecord)
          .filter(Boolean)
          .sort((a, b) => a.seq - b.seq)

        return {
          sessionId,
          ...stateFields(state),
          hasMore: page?.hasMore === true,
          messages,
        }
      },
    },

    // ── 10. session_bridge_read_evidence ────────────────────────────────
    {
      name: 'session_bridge_read_evidence',
      description:
        'Read bounded, secret-redacted tool-call and tool-result evidence from the tail of another root ' +
        'session. Returns session state plus records (seq, time, kind, callId, name, text, isError, redacted) ' +
        'for tool/call and tool/result events with seq > afterSeq; use it to audit what a Coordinator, ' +
        'Designer, Editor or QA/EGM session actually ran instead of trusting a prose summary. Text is redacted and capped; ' +
        'passwords/tokens/keys never leave the bridge.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Optional target harness id/code (defaults to dsh).' },
          sessionId: { type: 'string', minLength: 1, description: 'Target root session id.' },
          maxRecords: {
            type: 'integer',
            minimum: 1,
            maximum: 20,
            description: 'Maximum tool evidence records to return from the tail. Defaults to 10.',
          },
          afterSeq: {
            type: 'integer',
            minimum: -1,
            description: 'When given, only tool events with seq > afterSeq are returned.',
          },
        },
        required: ['sessionId'],
        additionalProperties: false,
      },
      timeoutMs: 30000,
      output: {
        schema: {
          type: 'object',
          properties: {
            sessionId: { type: 'string' },
            cursor: { type: 'integer' },
            active: { type: 'boolean' },
            running: { type: 'boolean' },
            queueLength: { type: 'integer' },
            pendingInput: { type: 'array', items: { type: 'string' } },
            hasMore: { type: 'boolean' },
            records: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  seq: { type: 'integer' },
                  time: { type: 'number' },
                  kind: { type: 'string' },
                  callId: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                  name: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                  text: { type: 'string' },
                  isError: { oneOf: [{ type: 'boolean' }, { type: 'null' }] },
                  redacted: { type: 'boolean' },
                },
                required: ['seq', 'time', 'kind', 'callId', 'name', 'text', 'isError', 'redacted'],
                additionalProperties: false,
              },
            },
          },
          required: ['sessionId', 'cursor', 'active', 'running', 'queueLength', 'pendingInput', 'hasMore', 'records'],
          additionalProperties: false,
        },
        render(_args, value) {
          const rows = Array.isArray(value.records) ? value.records : []
          const body = rows.map((row) => {
            const label = row.kind === 'tool-call'
              ? `tool-call ${row.name ?? '?'} (${row.callId ?? 'no-call-id'})`
              : `tool-result (${row.callId ?? 'no-call-id'})${row.isError === true ? ' ERROR' : ''}`
            return `--- seq ${row.seq} ${label}${row.redacted ? ' [redacted]' : ''} ---\n${row.text}`
          }).join('\n')
          return [{
            type: 'text',
            text:
              `session_bridge_read_evidence(${value.sessionId}): cursor ${value.cursor}, running ${value.running}, ` +
              `queue ${value.queueLength}, pendingInput [${value.pendingInput.join(', ')}], ` +
              `hasMore ${value.hasMore}, ${rows.length} tool record(s).` +
              (body ? `\n${body}` : ''),
          }]
        },
      },
      async execute(args, exec) {
        const adapter = adapterById(args?.harness)
        const sessionId = requireNonEmptyString(args?.sessionId, 'sessionId')
        const maxRecords = optionalInteger(args?.maxRecords, 'maxRecords', 1, 20, 10)
        const afterSeq =
          args?.afterSeq === undefined ? undefined : optionalInteger(args.afterSeq, 'afterSeq', -1)
        const state = await adapter.state({ sessionId }, exec.signal)
        const page = await adapter.events(
          { address: { kind: 'session', sessionId }, maxMessages: Math.min(20, maxRecords * 4) },
          exec.signal,
        )
        const records = (page?.records ?? [])
          .filter((record) => {
            if (afterSeq === undefined) return true
            const seq = record?.event?.seq
            return typeof seq === 'number' && seq > afterSeq
          })
          .map(extractEvidenceRecord)
          .filter(Boolean)
          .sort((a, b) => a.seq - b.seq)
          .slice(-maxRecords)
        return {
          sessionId,
          ...stateFields(state),
          hasMore: page?.hasMore === true,
          records,
        }
      },
    },
  ]
}
