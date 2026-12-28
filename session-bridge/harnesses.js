/**
 * Cross-harness session bridge adapters.
 *
 * DSH is wrapped in tools.js around the Host sessionController. This module
 * supplies external adapters for OpenCode Desktop (live server HTTP API) and
 * Claude Code / Codex CLI adapters with honest capability limits.
 */

import { randomUUID } from 'node:crypto'
import { spawn as spawnChild } from 'node:child_process'
import { promises as fs, accessSync, constants as fsConstants } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { redactSecrets } from '../opencode-kentaur-flow/src/secret-patterns.js'

export const CAPABILITY_REGISTRY_PATH = fileURLToPath(new URL('../capabilities/harnesses.json', import.meta.url))

export class HarnessUnavailableError extends Error {
  constructor(message) {
    super(message)
    this.name = 'HarnessUnavailableError'
  }
}

export class HarnessCapabilityError extends Error {
  constructor(message) {
    super(message)
    this.name = 'HarnessCapabilityError'
  }
}

/** Explicit role-preset to CLI sandbox mapping; unknown/missing presets are refused. */
export const CLI_SANDBOX_BY_PRESET = Object.freeze({
  kflow: 'read-only',
  orchestrator: 'read-only',
  designer: 'read-only',
  custodian: 'read-only',
  egm: 'read-only',
  tester: 'read-only',
  research: 'read-only',
  'deep-scan-editor': 'workspace-write',
  'wide-scan-editor': 'workspace-write',
})

/** Return the CLI sandbox mode for a role preset, refusing unknown/missing values. */
export function cliSandboxForPreset(preset) {
  if (typeof preset !== 'string' || !Object.prototype.hasOwnProperty.call(CLI_SANDBOX_BY_PRESET, preset)) {
    throw new HarnessCapabilityError(`CLI adapter requires a known role preset; unknown or missing preset ${JSON.stringify(preset)}`)
  }
  return CLI_SANDBOX_BY_PRESET[preset]
}

export async function loadCapabilityRegistry(registryPath = CAPABILITY_REGISTRY_PATH) {
  try {
    const text = await fs.readFile(registryPath, 'utf8')
    const parsed = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object' || typeof parsed.harnesses !== 'object') return { harnesses: {}, roleGuidance: {} }
    return parsed
  } catch {
    return { harnesses: {}, roleGuidance: {} }
  }
}

function normalizeItem({ harnessId, sessionId, title, agentPreset, permissionPreset, provider, model, reasoningEffort, running, agentAvailable, blank, cwd, updatedAt, origin }) {
  return {
    harnessId,
    sessionId,
    origin,
    title: title ?? null,
    updatedAt: typeof updatedAt === 'number' ? updatedAt : 0,
    running: running === true,
    agentAvailable: agentAvailable !== false,
    blank: blank === true,
    cwd: typeof cwd === 'string' ? cwd : null,
    projections: {
      kind: 'sequenced',
      values: {
        title: title ?? null,
        agentPreset: agentPreset ?? null,
        permissions: { currentValue: permissionPreset ?? null },
        modelSelection: {
          lastUsed: {
            provider: provider ?? null,
            model: model ?? null,
            reasoningEffort: reasoningEffort ?? null,
          },
        },
      },
    },
  }
}

function combinedSignal(signal, timeoutMs) {
  const signals = []
  if (signal !== undefined) signals.push(signal)
  if (Number.isInteger(timeoutMs) && timeoutMs > 0 && typeof AbortSignal.timeout === 'function') {
    signals.push(AbortSignal.timeout(timeoutMs))
  }
  if (signals.length === 0) return undefined
  if (signals.length === 1) return signals[0]
  return typeof AbortSignal.any === 'function' ? AbortSignal.any(signals) : signals[0]
}

function abortError(error) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
    const out = new Error(error.message || 'operation aborted')
    out.code = 'session/wait-timeout'
    return out
  }
  return error
}

const OPENCODE_AGENT_BY_PRESET = Object.freeze({
  kflow: 'kentaur-leader',
  orchestrator: 'kentaur-coordinator',
  designer: 'kentaur-designer',
  'deep-scan-editor': 'kentaur-deep-scan-editor',
  'wide-scan-editor': 'kentaur-wide-scan-editor',
  research: 'kentaur-researcher',
  egm: 'kentaur-egm',
  custodian: 'kentaur-keeper',
  tester: 'kentaur-tester',
})

const ROLE_BY_OPENCODE_AGENT = Object.freeze(Object.fromEntries(
  Object.entries(OPENCODE_AGENT_BY_PRESET).map(([preset, agent]) => [agent, preset]),
))

function opencodeConfig(env = process.env) {
  const rawUrl = typeof env.KENTAUR_FLOW_OPENCODE_URL === 'string' ? env.KENTAUR_FLOW_OPENCODE_URL.trim() : ''
  const url = rawUrl.replace(/\/+$/u, '')
  const headers = {}
  const auth = typeof env.KENTAUR_FLOW_OPENCODE_AUTH === 'string' ? env.KENTAUR_FLOW_OPENCODE_AUTH.trim() : ''
  if (auth !== '') {
    headers.Authorization = auth
  } else {
    const password = typeof env.KENTAUR_FLOW_OPENCODE_PASSWORD === 'string' ? env.KENTAUR_FLOW_OPENCODE_PASSWORD : ''
    const username = typeof env.KENTAUR_FLOW_OPENCODE_USERNAME === 'string' && env.KENTAUR_FLOW_OPENCODE_USERNAME !== ''
      ? env.KENTAUR_FLOW_OPENCODE_USERNAME
      : 'opencode'
    if (password !== '') {
      headers.Authorization = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`
    }
  }
  return { url, headers }
}

function mapOpencodeSession(session, activeSessions = null) {
  const model = session?.model && typeof session.model === 'object'
    ? {
        provider: typeof session.model.providerID === 'string' ? session.model.providerID : null,
        model: typeof session.model.id === 'string' ? session.model.id : null,
        reasoningEffort: typeof session.model.variant === 'string' ? session.model.variant : null,
      }
    : { provider: null, model: null, reasoningEffort: null }
  const t = session?.time && typeof session.time === 'object' ? session.time : {}
  const busy = typeof t.busy === 'number'
  const idle = typeof t.idle === 'number'
  const sessionId = String(session?.id ?? '')
  const running = activeSessions && typeof activeSessions === 'object'
    ? activeSessions[sessionId] !== undefined
    : Boolean(busy && (!idle || t.busy > t.idle))
  return normalizeItem({
    harnessId: 'opencode',
    sessionId,
    title: typeof session?.title === 'string' ? session.title : null,
    agentPreset: session?.agent ? (ROLE_BY_OPENCODE_AGENT[session.agent] ?? session.agent) : null,
    permissionPreset: 'opencode-session',
    provider: model.provider,
    model: model.model,
    reasoningEffort: model.reasoningEffort,
    running,
    agentAvailable: Boolean(session?.agent),
    blank: false,
    cwd: typeof session?.location?.directory === 'string' ? session.location.directory : null,
    updatedAt: typeof t.updated === 'number' ? t.updated : (typeof t.created === 'number' ? t.created : 0),
    origin: session?.parentID ? 'subagent' : undefined,
  })
}

function textFromOpencodeContent(content) {
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block && block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
  }
  return parts.join('\n\n')
}

function textFromOpencodeToolState(state) {
  if (!state || typeof state !== 'object') return undefined
  if (state.content !== undefined) {
    if (Array.isArray(state.content)) {
      const text = textFromOpencodeContent(state.content)
      if (text !== '') return text
      const json = JSON.stringify(state.content)
      return json !== '[]' ? json : undefined
    }
    if (typeof state.content === 'string') return state.content
    return JSON.stringify(state.content)
  }
  for (const key of ['output', 'result', 'error']) {
    if (state[key] === undefined) continue
    return typeof state[key] === 'string' ? state[key] : JSON.stringify(state[key])
  }
  return undefined
}

function opencodeEvents(messages) {
  const events = []
  let seq = 0
  for (const msg of Array.isArray(messages) ? messages : []) {
    const time = typeof msg?.time?.created === 'number' ? msg.time.created : 0
    if (!msg || typeof msg !== 'object') continue
    if (msg.type === 'user') {
      const text = typeof msg.text === 'string' ? msg.text : ''
      if (text !== '') {
        seq += 1
        events.push({
          type: 'event',
          event: { type: 'user/message', seq, time, data: { content: [{ type: 'text', text }] } },
        })
      }
      continue
    }
    if (msg.type !== 'assistant') continue
    const text = textFromOpencodeContent(msg.content)
    if (text !== '') {
      seq += 1
      events.push({
        type: 'event',
        event: {
          type: 'assistant/message',
          seq,
          time,
          data: { message: { content: [{ type: 'text', text }] } },
        },
      })
    }
    for (const block of Array.isArray(msg.content) ? msg.content : []) {
      if (!block || block.type !== 'tool') continue
      const callId = typeof block.id === 'string' ? block.id : null
      const name = typeof block.name === 'string' ? block.name : null
      const state = block.state && typeof block.state === 'object' ? block.state : {}
      const args = state.input !== undefined ? state.input : (block.input !== undefined ? block.input : {})
      seq += 1
      events.push({
        type: 'event',
        event: {
          type: 'tool/call',
          seq,
          time,
          data: { callId, name, arguments: typeof args === 'string' ? args : JSON.stringify(args) },
        },
      })
      const outText = textFromOpencodeToolState(state)
      if (outText !== undefined) {
        seq += 1
        events.push({
          type: 'event',
          event: {
            type: 'tool/result',
            seq,
            time,
            data: {
              message: {
                toolCallId: callId,
                name,
                content: [{ type: 'text', text: outText }],
                isError: state.status === 'error' || (state.error !== undefined && state.status !== 'completed'),
              },
            },
          },
        })
      }
    }
  }
  return events
}

export function createOpenCodeAdapter({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const id = 'opencode'
  const code = 'OPD'
  const label = 'OpenCode Desktop'
  const capabilities = Object.freeze({
    list: true, state: true, create: true, rename: true, prompt: true, wait: true, read: true,
    modelList: true, selectModel: true, liveGui: true,
  })

  const availability = () => {
    const cfg = opencodeConfig(env)
    if (cfg.url === '') {
      return { available: false, reason: 'set KENTAUR_FLOW_OPENCODE_URL (and auth env) to connect to an OpenCode server' }
    }
    if (typeof fetchImpl !== 'function') return { available: false, reason: 'global fetch is unavailable' }
    return { available: true, reason: null }
  }

  const httpRequest = async (method, route, body, signal) => {
    const cfg = opencodeConfig(env)
    const av = availability()
    if (!av.available) throw new HarnessUnavailableError(`OpenCode Desktop adapter unavailable: ${av.reason}`)
    const headers = { ...cfg.headers, Accept: 'application/json' }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    let response
    try {
      response = await fetchImpl(cfg.url + route, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
      })
    } catch (error) {
      throw abortError(error)
    }
    if (!response.ok) {
      let detail = ''
      try { detail = (await response.text()).slice(0, 500) } catch { /* ignore */ }
      const error = new Error(`OpenCode server ${method} ${route} failed: HTTP ${response.status}${detail ? ` ${detail}` : ''}`)
      error.status = response.status
      throw error
    }
    if (response.status === 204) return null
    try { return await response.json() } catch { return null }
  }

  const fetchMessages = async (sessionId, signal) => {
    const result = await httpRequest('GET', `/api/session/${encodeURIComponent(sessionId)}/message?limit=200&order=asc`, undefined, signal)
    return Array.isArray(result?.data) ? result.data : []
  }

  const readSession = async (sessionId, signal) => {
    const result = await httpRequest('GET', `/api/session/${encodeURIComponent(sessionId)}`, undefined, signal)
    if (!result?.data) throw new Error(`OpenCode session ${sessionId} not found`)
    return result.data
  }

  const readActiveSessions = async (signal) => {
    try {
      const result = await httpRequest('GET', '/api/session/active', undefined, signal)
      return result && typeof result.data === 'object' && result.data !== null ? result.data : {}
    } catch {
      return null
    }
  }

  const readModelSelection = async (sessionId, signal) => {
    const session = await readSession(sessionId, signal)
    if (!session.model || typeof session.model !== 'object') return null
    if (typeof session.model.providerID !== 'string' || typeof session.model.id !== 'string') return null
    return {
      provider: session.model.providerID,
      model: session.model.id,
      ...(typeof session.model.variant === 'string' && session.model.variant !== '' ? { reasoningEffort: session.model.variant } : {}),
    }
  }

  return {
    id,
    code,
    label,
    capabilities,
    availability,
    async list(_request, signal) {
      if (!availability().available) throw new HarnessUnavailableError(`OpenCode Desktop adapter unavailable: ${availability().reason}`)
      const [result, active] = await Promise.all([
        httpRequest('GET', '/api/session?limit=100', undefined, signal),
        readActiveSessions(signal),
      ])
      const rows = Array.isArray(result?.data) ? result.data : []
      return { items: rows.map((row) => mapOpencodeSession(row, active)) }
    },
    async state({ sessionId }, signal) {
      const [session, active] = await Promise.all([
        readSession(sessionId, signal),
        readActiveSessions(signal),
      ])
      const messages = await fetchMessages(sessionId, signal)
      const events = opencodeEvents(messages)
      const t = session.time ?? {}
      const running = active !== null
        ? active[sessionId] !== undefined
        : typeof t.busy === 'number' && (typeof t.idle !== 'number' || t.busy > t.idle)
      return { cursor: events.length, active: running, running, queue: [], pendingInput: [] }
    },
    async prompt(request, signal) {
      const text = Array.isArray(request?.content)
        ? request.content.filter((c) => c?.type === 'text' && typeof c.text === 'string').map((c) => c.text).join('\n\n')
        : ''
      const body = { text, delivery: request?.mode === 'steer' ? 'steer' : 'queue' }
      const result = await httpRequest('POST', `/api/session/${encodeURIComponent(request.sessionId)}/prompt`, body, signal)
      return { accepted: true, ...(result?.data ?? {}) }
    },
    async events({ address, maxMessages }, signal) {
      const messages = await fetchMessages(address.sessionId, signal)
      const events = opencodeEvents(messages)
      const limit = Number.isInteger(maxMessages) && maxMessages > 0 ? Math.max(maxMessages * 2, 6) : 20
      return { records: events.slice(-limit), hasMore: events.length > limit, cursor: events.length }
    },
    async wait(request, signal) {
      const timeoutMs = Number.isInteger(request?.timeoutMs) ? request.timeoutMs : 45000
      const waitSignal = combinedSignal(signal, timeoutMs)
      try {
        await httpRequest('POST', `/api/experimental/session/${encodeURIComponent(request.sessionId)}/wait`, undefined, waitSignal)
      } catch (error) {
        const mapped = abortError(error)
        if (mapped?.code === 'session/wait-timeout') throw mapped
        // If the experimental wait endpoint is unavailable, fall back to bounded passive polling.
        if (error?.status === 404 || error?.status === 405) {
          const deadline = Date.now() + timeoutMs
          for (;;) {
            const state = await this.state({ sessionId: request.sessionId }, signal)
            if (!state.running) {
              const messages = await fetchMessages(request.sessionId, signal)
              const events = opencodeEvents(messages)
              return { reason: 'idle', state, output: { records: events, truncated: false } }
            }
            if (Date.now() >= deadline) {
              const timeout = new Error('wait timed out')
              timeout.code = 'session/wait-timeout'
              throw timeout
            }
            await new Promise((resolve) => setTimeout(resolve, 500))
          }
        }
        throw mapped
      }
      const [session, active] = await Promise.all([
        readSession(request.sessionId, signal),
        readActiveSessions(signal),
      ])
      const messages = await fetchMessages(request.sessionId, signal)
      const events = opencodeEvents(messages)
      const t = session.time ?? {}
      const running = active !== null
        ? active[request.sessionId] !== undefined
        : typeof t.busy === 'number' && (typeof t.idle !== 'number' || t.busy > t.idle)
      const state = { cursor: events.length, active: running, running, queue: [], pendingInput: [] }
      return {
        reason: running ? 'timeout' : 'idle',
        state,
        output: { records: events.filter((record) => record.event.seq > (request.afterSeq ?? 0)), truncated: false },
      }
    },
    async create({ cwd, agentPreset, title }, signal) {
      if (agentPreset === 'tester') {
        throw new HarnessCapabilityError('Tester is a QA-only subagent; do not create a root Tester session')
      }
      const agent = OPENCODE_AGENT_BY_PRESET[agentPreset]
      if (!agent) throw new HarnessCapabilityError(`OpenCode adapter has no agent mapping for preset ${JSON.stringify(agentPreset)}`)
      const result = await httpRequest('POST', '/api/session', {
        title,
        agent,
        location: { directory: cwd },
      }, signal)
      const session = result?.data
      if (!session || typeof session.id !== 'string') throw new Error('OpenCode session.create returned no id')
      return { sessionId: session.id, agentPreset, title: session.title ?? title }
    },
    async rename({ sessionId, title }, signal) {
      await httpRequest('PATCH', `/api/session/${encodeURIComponent(sessionId)}`, { title }, signal)
      const session = await readSession(sessionId, signal)
      return { title: typeof session.title === 'string' ? session.title : title, seq: 0 }
    },
    async modelCatalog(signal) {
      const result = await httpRequest('GET', '/api/model', undefined, signal)
      const models = Array.isArray(result?.data) ? result.data : []
      const groups = new Map()
      for (const model of models) {
        if (model?.enabled === false) continue
        const provider = String(model?.providerID ?? 'unknown')
        if (!groups.has(provider)) groups.set(provider, { id: provider, name: provider, models: [] })
        const modelId = String(model?.modelID ?? model?.id ?? '')
        if (modelId === '') continue
        const efforts = Array.isArray(model?.variants)
          ? model.variants.map((variant) => typeof variant === 'string' ? variant : variant?.id).filter((v) => typeof v === 'string' && v !== '')
          : []
        groups.get(provider).models.push({
          id: modelId,
          name: String(model?.name ?? modelId),
          reasoningEfforts: efforts,
          defaultReasoningEffort: null,
        })
      }
      let defaultProvider = null
      let defaultModel = null
      let defaultReasoningEffort = null
      try {
        const def = await httpRequest('GET', '/api/model/default', undefined, signal)
        const data = def?.data ?? def
        const defaultId = typeof data?.modelID === 'string' ? data.modelID : data?.id
        if (typeof data?.providerID === 'string' && typeof defaultId === 'string') {
          defaultProvider = data.providerID
          defaultModel = defaultId
          if (typeof data?.variant === 'string') defaultReasoningEffort = data.variant
        }
      } catch {
        // default model endpoint is optional
      }
      return { defaultProvider, defaultModel, defaultReasoningEffort, groups: [...groups.values()], failures: [] }
    },
    async readModelSelection(sessionId, signal) {
      return readModelSelection(sessionId, signal)
    },
    async applyModelSelection(sessionId, selection, signal) {
      const previous = await readModelSelection(sessionId, signal)
      const ref = {
        providerID: selection.provider,
        id: selection.model,
        ...(selection.reasoningEffort ? { variant: selection.reasoningEffort } : {}),
      }
      await httpRequest('POST', `/api/session/${encodeURIComponent(sessionId)}/model`, { model: ref }, signal)
      const selected = await readModelSelection(sessionId, signal)
      if (!selected || selected.provider !== selection.provider || selected.model !== selection.model ||
        (selected.reasoningEffort ?? null) !== (selection.reasoningEffort ?? null)) {
        throw new Error(`OpenCode model selection read-back mismatch for session ${sessionId}`)
      }
      return { previous, selected }
    },
  }
}

function findExecutableSync(command, env = process.env) {
  if (typeof command !== 'string' || command.trim() === '') return null
  if (command.includes('/')) {
    try {
      accessSync(command, fsConstants.X_OK)
      return command
    } catch {
      return null
    }
  }
  const pathValue = env.PATH || ''
  for (const dir of pathValue.split(path.delimiter)) {
    if (!dir) continue
    const candidate = path.join(dir, command)
    try {
      accessSync(candidate, fsConstants.X_OK)
      return candidate
    } catch {
      // continue
    }
  }
  return null
}

function cliObjectText(obj) {
  if (!obj || typeof obj !== 'object') return ''
  if (typeof obj.result === 'string' && obj.result.trim() !== '') return obj.result
  if (typeof obj.text === 'string' && obj.text.trim() !== '') return obj.text
  if (typeof obj.message === 'string' && obj.message.trim() !== '') return obj.message
  if (Array.isArray(obj.content)) {
    const content = obj.content.map((b) => (typeof b === 'string' ? b : b?.text ?? '')).filter(Boolean).join('\n')
    if (content.trim() !== '') return content
  }
  if (obj.item && typeof obj.item === 'object') {
    // Codex JSONL event shape: item.completed -> item.text (agent_message).
    if (typeof obj.item.text === 'string' && obj.item.text.trim() !== '') return obj.item.text
    if (Array.isArray(obj.item.content)) return cliObjectText({ content: obj.item.content })
  }
  return ''
}

function parseCliOutput(stdout) {
  const trimmed = String(stdout ?? '').trim()
  if (trimmed === '') return { text: '', sessionId: null }
  try {
    const parsed = JSON.parse(trimmed)
    if (parsed && typeof parsed === 'object') {
      const resultText = cliObjectText(parsed) || trimmed
      const sessionId = typeof parsed.session_id === 'string'
        ? parsed.session_id
        : typeof parsed.sessionId === 'string'
          ? parsed.sessionId
          : typeof parsed.thread_id === 'string' ? parsed.thread_id : null
      return { text: resultText, sessionId }
    }
  } catch {
    // Maybe JSONL; inspect lines.
  }
  const lines = trimmed.split(/\r?\n/u).filter(Boolean)
  let sessionId = null
  const texts = []
  for (const line of lines) {
    try {
      const obj = JSON.parse(line)
      if (obj && typeof obj === 'object') {
        if (typeof obj.session_id === 'string') sessionId = obj.session_id
        if (typeof obj.sessionId === 'string') sessionId = obj.sessionId
        if (typeof obj.thread_id === 'string') sessionId = obj.thread_id
        const text = cliObjectText(obj)
        if (text !== '') texts.push(text)
        continue
      }
    } catch { /* not JSON */ }
    texts.push(line)
  }
  return { text: texts.join('\n').trim() || trimmed, sessionId }
}

/** Default CLI run timeout (10 minutes); configurable via adapter options or env. */
export const DEFAULT_CLI_TIMEOUT_MS = 10 * 60 * 1000
const MAX_CLI_TIMEOUT_MS = 24 * 60 * 60 * 1000

/** Resolve one positive timeout value, falling back to the next configured source. */
export function resolveCliTimeoutMs({ timeoutMs, env = process.env, timeoutEnv } = {}) {
  const candidates = [timeoutMs]
  if (timeoutEnv) candidates.push(env?.[timeoutEnv])
  candidates.push(env?.KENTAUR_FLOW_CLI_TIMEOUT_MS)
  for (const raw of candidates) {
    if (raw === undefined || raw === null || raw === '') continue
    const n = Number(raw)
    if (Number.isFinite(n) && n > 0) return Math.min(Math.trunc(n), MAX_CLI_TIMEOUT_MS)
  }
  return DEFAULT_CLI_TIMEOUT_MS
}

/** Directory for persisted CLI session metadata (never credentials or env). */
export function cliSessionsRoot(env = process.env) {
  const override = env?.KENTAUR_FLOW_CLI_SESSIONS_DIR || env?.DSH_FLOW_CLI_SESSIONS_DIR
  if (typeof override === 'string' && override.trim() !== '') return path.resolve(override.trim())
  const home = env?.DSH_HOME && String(env.DSH_HOME).trim() !== ''
    ? path.resolve(String(env.DSH_HOME))
    : env?.HOME && String(env.HOME).trim() !== ''
      ? path.join(path.resolve(String(env.HOME)), '.dsh')
      : path.join(os.homedir(), '.dsh')
  return path.join(home, 'kflow-cli-sessions')
}

const SAFE_SESSION_FILE_RE = /^[A-Za-z0-9._-]{1,128}\.json$/

function storeText(value, max = 64000) {
  if (typeof value !== 'string' || value.length === 0) return ''
  const redacted = redactSecrets(value)
  return redacted.length > max ? redacted.slice(0, max - 24) + '\n[truncated]' : redacted
}

function storedModel(model) {
  if (!model || typeof model !== 'object') return null
  const out = {}
  if (typeof model.provider === 'string') out.provider = model.provider
  if (typeof model.model === 'string') out.model = model.model
  if (typeof model.reasoningEffort === 'string') out.reasoningEffort = model.reasoningEffort
  return Object.keys(out).length === 0 ? null : out
}

function createCliAdapter({

  id, code, label, binEnv, defaultBin, modelEnv, buildArgs, env = process.env, spawnImpl = spawnChild,
  timeoutMs: configuredTimeoutMs, timeoutEnv,
}) {
  const sessions = new Map()
  const sessionStoreDir = path.join(cliSessionsRoot(env), id)
  let loaded = false
  let loadPromise = null

  const sessionRecord = (session) => ({
    version: 1,
    sessionId: session.sessionId,
    remoteSessionId: typeof session.remoteSessionId === 'string' ? session.remoteSessionId : null,
    title: typeof session.title === 'string' ? storeText(session.title, 512) : null,
    cwd: session.cwd,
    agentPreset: session.agentPreset,
    sandbox: session.sandbox,
    model: storedModel(session.model),
    messages: session.messages.map((message) => ({
      role: message.role === 'assistant' ? 'assistant' : 'user',
      text: storeText(message.text),
      time: typeof message.time === 'number' ? message.time : Date.now(),
    })),
    lastError: session.lastError ? storeText(session.lastError, 4000) : null,
    updatedAt: typeof session.updatedAt === 'number' ? session.updatedAt : Date.now(),
  })

  const persistSession = async (session) => {
    await fs.mkdir(sessionStoreDir, { recursive: true, mode: 0o700 })
    await fs.chmod(sessionStoreDir, 0o700).catch(() => {})
    const target = path.join(sessionStoreDir, `${session.sessionId}.json`)
    const temp = `${target}.${process.pid}.${randomUUID()}.tmp`
    const payload = JSON.stringify(sessionRecord(session), null, 2) + '\n'
    await fs.writeFile(temp, payload, { mode: 0o600 })
    await fs.chmod(temp, 0o600).catch(() => {})
    await fs.rename(temp, target)
  }

  const hydrateRecord = (raw, expectedSessionId) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
    const sessionId = typeof raw.sessionId === 'string' ? raw.sessionId : expectedSessionId
    if (!/^[A-Za-z0-9._-]{1,128}$/.test(sessionId) || sessionId.includes('..')) return null
    const agentPreset = typeof raw.agentPreset === 'string' ? raw.agentPreset : ''
    if (!Object.prototype.hasOwnProperty.call(CLI_SANDBOX_BY_PRESET, agentPreset) || agentPreset === 'tester') return null
    const messages = Array.isArray(raw.messages)
      ? raw.messages
          .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string')
          .map((m) => ({
            role: m.role,
            text: redactSecrets(m.text),
            time: typeof m.time === 'number' && Number.isFinite(m.time) ? m.time : 0,
          }))
      : []
    return {
      sessionId,
      remoteSessionId: typeof raw.remoteSessionId === 'string' ? raw.remoteSessionId : null,
      title: typeof raw.title === 'string' ? redactSecrets(raw.title) : null,
      cwd: typeof raw.cwd === 'string' ? raw.cwd : '',
      agentPreset,
      sandbox: CLI_SANDBOX_BY_PRESET[agentPreset],
      model: storedModel(raw.model),
      messages,
      pending: null,
      lastError: null,
      updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
    }
  }

  const ensureLoaded = () => {
    if (loaded) return Promise.resolve()
    if (loadPromise) return loadPromise
    loadPromise = (async () => {
      let entries = []
      try {
        entries = await fs.readdir(sessionStoreDir, { withFileTypes: true })
      } catch {
        entries = []
      }
      for (const entry of entries) {
        if (!entry.isFile() || !SAFE_SESSION_FILE_RE.test(entry.name)) continue
        const expectedId = entry.name.slice(0, -'.json'.length)
        try {
          const text = await fs.readFile(path.join(sessionStoreDir, entry.name), 'utf8')
          const session = hydrateRecord(JSON.parse(text), expectedId)
          if (session && session.sessionId === expectedId && !sessions.has(session.sessionId)) {
            sessions.set(session.sessionId, session)
          }
        } catch {
          // Ignore corrupt/unreadable session files; never fail adapter setup on them.
        }
      }
      loaded = true
      loadPromise = null
    })()
    return loadPromise
  }
  const capabilities = Object.freeze({
    list: true, state: true, create: true, rename: 'local-only', prompt: true, wait: true, read: true,
    modelList: 'configured-only', selectModel: 'local-only', liveGui: false, cliOnly: true,
    standardTools: true, ptcMode: false, browser: false,
  })
  const bin = () => (typeof env[binEnv] === 'string' && env[binEnv].trim() !== '' ? env[binEnv].trim() : defaultBin)
  const availability = () => {
    const executable = findExecutableSync(bin(), env)
    if (executable === null) {
      return { available: false, reason: `${bin()} CLI not found on PATH; install it or set ${binEnv}` }
    }
    return { available: true, reason: null }
  }
  const eventList = (session) => {
    const events = []
    let seq = 0
    for (const msg of session.messages) {
      seq += 1
      events.push({
        type: 'event',
        event: msg.role === 'user'
          ? { type: 'user/message', seq, time: msg.time, data: { content: [{ type: 'text', text: msg.text }] } }
          : { type: 'assistant/message', seq, time: msg.time, data: { message: { content: [{ type: 'text', text: msg.text }] } } },
      })
    }
    return events
  }
  const rowFor = (session) => normalizeItem({
    harnessId: id,
    sessionId: session.sessionId,
    title: session.title,
    agentPreset: session.agentPreset,
    permissionPreset: 'cli-adapter',
    provider: session.model?.provider ?? null,
    model: session.model?.model ?? null,
    reasoningEffort: session.model?.reasoningEffort ?? null,
    running: session.pending !== null,
    agentAvailable: true,
    blank: session.messages.length === 0,
    cwd: session.cwd,
    updatedAt: session.updatedAt,
  })
  const run = (args, cwd, signal, input) => new Promise((resolve, reject) => {
    let stdout = ''
    let stderr = ''
    const runTimeoutMs = resolveCliTimeoutMs({ timeoutMs: configuredTimeoutMs, env, timeoutEnv })
    const child = spawnImpl(bin(), args, { cwd, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] })
    const timeout = setTimeout(() => {
      try { child.kill('SIGKILL') } catch { /* ignore */ }
      reject(new Error(`${label} CLI timed out after ${runTimeoutMs}ms`))
    }, runTimeoutMs)
    const cleanup = () => clearTimeout(timeout)
    if (signal && typeof signal.addEventListener === 'function') {
      const onAbort = () => { try { child.kill('SIGTERM') } catch { /* ignore */ } }
      signal.addEventListener('abort', onAbort, { once: true })
      child.on('close', () => signal.removeEventListener('abort', onAbort))
    }
    child.stdout?.on('data', (chunk) => { stdout += chunk.toString() })
    child.stderr?.on('data', (chunk) => { stderr += chunk.toString() })
    if (child.stdin && typeof child.stdin.end === 'function') {
      child.stdin.on('error', () => {})
      child.stdin.end(input ?? '', 'utf8')
    }
    child.on('error', (error) => { cleanup(); reject(error) })
    child.on('close', (exitCode) => {
      cleanup()
      if (exitCode !== 0) reject(new Error(`${label} CLI exited ${exitCode}: ${stderr.trim().slice(0, 800)}`))
      else resolve({ stdout, stderr })
    })
  })
  const getSession = (sessionId) => {
    const session = sessions.get(sessionId)
    if (!session) throw new Error(`${label} adapter has no registered session ${sessionId}`)
    return session
  }
  return {
    id,
    code,
    label,
    capabilities,
    availability,
    async list() {
      const av = availability()
      if (!av.available) throw new HarnessUnavailableError(`${label} adapter unavailable: ${av.reason}`)
      await ensureLoaded()
      return { items: [...sessions.values()].map(rowFor) }
    },
    async state({ sessionId }) {
      await ensureLoaded()
      const session = getSession(sessionId)
      const events = eventList(session)
      return { cursor: events.length, active: session.pending !== null, running: session.pending !== null, queue: [], pendingInput: [] }
    },
    async prompt(request, signal) {
      await ensureLoaded()
      const session = getSession(request.sessionId)
      const text = Array.isArray(request?.content)
        ? request.content.filter((c) => c?.type === 'text' && typeof c.text === 'string').map((c) => c.text).join('\n\n')
        : ''
      if (text.trim() === '') throw new Error('prompt text is required')
      const now = Date.now()
      session.messages.push({ role: 'user', text, time: now })
      session.updatedAt = now
      session.lastError = null
      const sandbox = cliSandboxForPreset(session.agentPreset)
      const args = buildArgs({ session, sandbox, text })
      await persistSession(session)
      session.pending = (async () => {
        try {
          const { stdout } = await run(args, session.cwd, signal, text)
          const parsed = parseCliOutput(stdout)
          if (parsed.sessionId) session.remoteSessionId = parsed.sessionId
          if (parsed.text !== '') {
            session.messages.push({ role: 'assistant', text: parsed.text, time: Date.now() })
          }
          session.updatedAt = Date.now()
        } catch (error) {
          session.lastError = error instanceof Error ? error.message : String(error)
          throw error
        } finally {
          await persistSession(session).catch(() => {})
          session.pending = null
        }
      })()
      session.pending.catch(() => {})
      return { accepted: true }
    },
    async events({ address, maxMessages }) {
      await ensureLoaded()
      const session = getSession(address.sessionId)
      const events = eventList(session)
      const limit = Number.isInteger(maxMessages) && maxMessages > 0 ? Math.max(maxMessages * 2, 6) : 20
      return { records: events.slice(-limit), hasMore: events.length > limit, cursor: events.length }
    },
    async wait(request, signal) {
      await ensureLoaded()
      const session = getSession(request.sessionId)
      const timeoutMs = Number.isInteger(request?.timeoutMs) ? request.timeoutMs : 45000
      if (session.pending !== null) {
        let timer
        try {
          await Promise.race([
            session.pending,
            new Promise((_, reject) => {
              timer = setTimeout(() => {
                const error = new Error('CLI session wait timed out')
                error.code = 'session/wait-timeout'
                reject(error)
              }, timeoutMs)
            }),
          ])
        } catch (error) {
          if (error?.code === 'session/wait-timeout') throw error
          throw error
        } finally {
          clearTimeout(timer)
        }
      }
      if (session.lastError) throw new Error(`${label} CLI failed: ${session.lastError}`)
      const events = eventList(session)
      return {
        reason: 'idle',
        state: { cursor: events.length, active: false, running: false, queue: [], pendingInput: [] },
        output: { records: events.filter((record) => record.event.seq > (request.afterSeq ?? 0)), truncated: false },
      }
    },
    async create({ cwd, agentPreset, title }) {
      const av = availability()
      if (!av.available) throw new HarnessUnavailableError(`${label} adapter unavailable: ${av.reason}`)
      if (agentPreset === 'tester') throw new HarnessCapabilityError('Tester is a QA-only subagent; do not create a root Tester session')
      const sandbox = cliSandboxForPreset(agentPreset)
      await ensureLoaded()
      const sessionId = randomUUID()
      const session = {
        sessionId,
        remoteSessionId: null,
        title: title ?? null,
        cwd,
        agentPreset,
        sandbox,
        model: null,
        messages: [],
        pending: null,
        lastError: null,
        updatedAt: Date.now(),
      }
      sessions.set(sessionId, session)
      await persistSession(session)
      return { sessionId, agentPreset, title: title ?? null, sandbox }
    },
    async rename({ sessionId, title }) {
      await ensureLoaded()
      const session = getSession(sessionId)
      session.title = title
      session.updatedAt = Date.now()
      await persistSession(session)
      return { title, seq: 0 }
    },
    async modelCatalog() {
      const raw = modelEnv ? env[modelEnv] : undefined
      let models = []
      if (typeof raw === 'string' && raw.trim() !== '') {
        try {
          const parsed = JSON.parse(raw)
          if (Array.isArray(parsed)) models = parsed
        } catch { /* malformed env is reported as empty catalog */ }
      }
      const groups = new Map()
      for (const model of models) {
        if (!model || typeof model !== 'object') continue
        const provider = String(model.provider ?? 'default')
        const modelId = String(model.model ?? model.id ?? '')
        if (modelId === '') continue
        if (!groups.has(provider)) groups.set(provider, { id: provider, name: provider, models: [] })
        groups.get(provider).models.push({
          id: modelId,
          name: String(model.name ?? modelId),
          reasoningEfforts: Array.isArray(model.reasoningEfforts) ? model.reasoningEfforts.map(String) : [],
          defaultReasoningEffort: typeof model.defaultReasoningEffort === 'string' ? model.defaultReasoningEffort : null,
        })
      }
      if (groups.size === 0) {
        return {
          defaultProvider: null,
          defaultModel: null,
          defaultReasoningEffort: null,
          groups: [],
          failures: [{ id, name: label, message: `No model catalog configured; set ${modelEnv} to a JSON array of {provider,model,name?} entries` }],
        }
      }
      return { defaultProvider: null, defaultModel: null, defaultReasoningEffort: null, groups: [...groups.values()], failures: [] }
    },
    async readModelSelection(sessionId) {
      await ensureLoaded()
      return getSession(sessionId).model
    },
    async applyModelSelection(sessionId, selection) {
      await ensureLoaded()
      const session = getSession(sessionId)
      const previous = session.model
      session.model = { ...selection }
      session.updatedAt = Date.now()
      await persistSession(session)
      return { previous, selected: { ...selection } }
    },
  }
}

export function createClaudeCodeAdapter({ env = process.env, spawnImpl = spawnChild, timeoutMs } = {}) {
  return createCliAdapter({
    id: 'claude-code',
    code: 'CLC',
    label: 'Claude Code',
    binEnv: 'KENTAUR_FLOW_CLAUDE_CODE_BIN',
    defaultBin: 'claude',
    modelEnv: 'KENTAUR_FLOW_CLAUDE_CODE_MODELS',
    env,
    spawnImpl,
    timeoutMs,
    timeoutEnv: 'KENTAUR_FLOW_CLAUDE_CODE_TIMEOUT_MS',
    buildArgs: ({ session, sandbox }) => {
      if (sandbox !== 'read-only' && sandbox !== 'workspace-write') {
        throw new HarnessCapabilityError(`unsupported Claude Code sandbox mode ${JSON.stringify(sandbox)}`)
      }
      // Verified against Claude Code 2.1.358 help: --restricted removes code-running/network tools and confines file tools;
      // --permission-prompts none denies anything that would prompt; --tools makes the read-only/workspace tool set explicit.
      const readOnly = sandbox === 'read-only'
      const args = [
        '-p',
        '--output-format', 'json',
        '--restricted',
        '--strict-mcp-config',
        '--permission-mode', readOnly ? 'plan' : 'acceptEdits',
        '--permission-prompts', 'none',
        '--tools', readOnly ? 'Read,Glob,Grep' : 'Read,Write,Edit,Glob,Grep,Bash',
      ]
      if (session.remoteSessionId) args.push('--resume', session.remoteSessionId)
      else args.push('--session-id', session.sessionId)
      if (session.model?.model) args.push('--model', session.model.model)
      return args
    },
  })
}

export function createCodexAdapter({ env = process.env, spawnImpl = spawnChild, timeoutMs } = {}) {
  return createCliAdapter({
    id: 'codex',
    code: 'CDX',
    label: 'Codex',
    binEnv: 'KENTAUR_FLOW_CODEX_BIN',
    defaultBin: 'codex',
    modelEnv: 'KENTAUR_FLOW_CODEX_MODELS',
    env,
    spawnImpl,
    timeoutMs,
    timeoutEnv: 'KENTAUR_FLOW_CODEX_TIMEOUT_MS',
    buildArgs: ({ session, sandbox }) => {
      if (sandbox !== 'read-only' && sandbox !== 'workspace-write') {
        throw new HarnessCapabilityError(`unsupported Codex sandbox mode ${JSON.stringify(sandbox)}`)
      }
      // Verified against saved Codex CLI 0.180.0 help (no CLI probes in this review pass):
      // exec-level --sandbox and --ignore-user-config precede the resume subcommand; --ignore-user-config
      // prevents $CODEX_HOME/config.toml (including MCP server definitions) from loading while auth still uses CODEX_HOME.
      // Both new and resumed sessions pass the concrete mode; prompt text goes through stdin via `-`.
      const args = session.remoteSessionId
        ? ['exec', '--sandbox', sandbox, '--ignore-user-config', 'resume', '--json']
        : ['exec', '--json', '--sandbox', sandbox, '--ignore-user-config']
      if (session.model?.model) args.push('--model', session.model.model)
      if (session.remoteSessionId) args.push(session.remoteSessionId)
      args.push('-')
      return args
    },
  })
}

/** Create external harness adapters (DSH is added by the bridge around Host sessionController). */
export function createExternalAdapters({ env = process.env, fetchImpl = globalThis.fetch, spawnImpl = spawnChild } = {}) {
  return {
    opencode: createOpenCodeAdapter({ env, fetchImpl }),
    'claude-code': createClaudeCodeAdapter({ env, spawnImpl }),
    codex: createCodexAdapter({ env, spawnImpl }),
  }
}
