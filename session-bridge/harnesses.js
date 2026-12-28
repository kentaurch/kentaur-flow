/**
 * Cross-harness session bridge adapters.
 *
 * DSH is wrapped in tools.js around the Host sessionController. This module
 * supplies the live OpenCode adapter (HTTP API) for the bridge; other
 * open-source harnesses integrate through their own Kentaur Flow adapter
 * packages under this repository.
 */

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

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

/** Create external harness adapters (DSH is added by the bridge around Host sessionController). */
export function createExternalAdapters({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  return {
    opencode: createOpenCodeAdapter({ env, fetchImpl }),
  }
}
