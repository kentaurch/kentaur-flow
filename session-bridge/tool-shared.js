/**
 * Shared constants, formatting helpers and evidence extractors for
 * dsh-session-bridge tools. Re-exported by tools.js for compatibility.
 */

import { containsSecretShape, redactSecrets } from '../opencode-kentaur-flow/src/secret-patterns.js'

/** Raised for a tool input the caller could have avoided; reported as a normal tool failure. */
export class ToolInputError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ToolInputError'
  }
}

/** Tool names owned by this plugin. Exactly thirteen, all bounded. */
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
  'session_bridge_bootstrap_roles',
  'session_bridge_verify_roles',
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
  cybersecurity: 'Pentester',
  teaching: 'Trainer',
})

/** Per-message text bound: large enough for full fenced code-block reports, small enough for a tool result. */
export const MAX_MESSAGE_CHARS = 64000

/** Per-tool-evidence text bound. */
export const MAX_EVIDENCE_CHARS = 16000

export { containsSecretShape, redactSecrets }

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
    return 'blocked route/region error: stop blind retries, report it verbatim to Leader; Leader/Coordinator may switch to the next eligible owner-approved allowlisted model via session_bridge_select_model (non-allowlisted models require Leader-only triple human approval), or mark BLOCKED if none remains'
  }
  if (/context|token.{0,24}(limit|overflow|exceed)|max.{0,12}tokens/i.test(text)) {
    return 'context-limit error: pause, request fresh context or switch to the next eligible allowlisted policy model via Leader/Coordinator (non-allowlisted exceptions require Leader-only triple human approval), and never fabricate output'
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

export {
  normalizeCwd,
  projectionValues,
  selectedModel,
  rowMetadata,
  normalizeSelection,
  sameSelection,
}
