/**
 * Per-plugin closure context for dsh-session-bridge tool definitions:
 * agent/preset lookup, human question routing, guarded mutations, model
 * selection read-back and harness adapter resolution.
 */

import { randomUUID } from 'node:crypto'
import { isAbsolute, resolve as resolvePath } from 'node:path'

import {
  HarnessCapabilityError,
  HarnessUnavailableError,
  createExternalAdapters,
} from './harnesses.js'
import { HARNESS_CODES, normalizeHarnessId } from './naming.js'
import { redactSecrets } from '../opencode-kentaur-flow/src/secret-patterns.js'
import {
  COORDINATOR_PRESET,
  LEADER_PRESET,
  MANAGER_PRESETS,
  ToolInputError,
  bridgeErrorGuidance,
  formatModelSelection,
  normalizeSelection,
  optionalInteger,
  projectionValues,
  rowMetadata,
  sameSelection,
} from './tool-shared.js'

export function createBridgeContext(deps) {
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
            'Include the unresolved question or decision in the child agent result so the parent can return a structured DECISION REQUEST through Coordinator to Leader. Nothing was sent or changed.',
        )
      }
      base = root
      routedFrom = typeof caller.session?.id === 'string' ? caller.session.id : null
    }
    if (presetOfAgent(base) === LEADER_PRESET) return { agent: base, routedFrom, routedToLeader: null }

    const normalizeWorkspace = (value) => {
      if (typeof value !== 'string' || value.trim() === '') return null
      if (!isAbsolute(value.trim())) return null
      return resolvePath(value.trim())
    }
    const workspaceCwd = normalizeWorkspace(base.session.header?.cwd) ?? normalizeWorkspace(caller?.session?.header?.cwd)
    if (workspaceCwd !== null && typeof sessionController.list === 'function') {
      try {
        const listed = await sessionController.list({}, exec.signal)
        const items = Array.isArray(listed?.items) ? listed.items : []
        const leaders = items.filter((item) => item &&
          typeof item.sessionId === 'string' &&
          item.sessionId !== base.session.id &&
          item.origin !== 'subagent' &&
          item.agentAvailable === true &&
          rowMetadata(item).agentPreset === LEADER_PRESET &&
          normalizeWorkspace(item.cwd) === workspaceCwd)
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
    throw pauseError(
      `Only Leader (${LEADER_PRESET}) may show a human question or approval card; no unique live Leader session was found for workspace ${workspaceCwd ?? 'unknown'}. ` +
        'Nothing was shown to the human and nothing was changed; return the open question as a structured DECISION REQUEST through Coordinator to Leader.',
    )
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
  const workspaceMembers = (workspace) => Array.isArray(workspace?.sessionIds) ? [...workspace.sessionIds] : []
  const resolveOrCreateWorkspace = async (cwd, { create = true } = {}) => {
    const registry = service('workspaceRegistry')
    if (!registry || typeof registry.resolveByPath !== 'function') {
      throw new Error('Host workspaceRegistry is unavailable; cannot resolve or create the workspace for role sessions')
    }
    let workspace = await registry.resolveByPath(cwd)
    let workspaceCreated = false
    if (!workspace && create) {
      if (typeof registry.create !== 'function') {
        throw new Error('Host workspaceRegistry.create() is unavailable; cannot register the workspace for role sessions')
      }
      workspace = await registry.create(cwd)
      workspaceCreated = true
    }
    if (!workspace) return { workspace: null, workspaceCreated: false }
    if (typeof workspace.id !== 'string' || workspace.id === '') {
      throw new Error('Host workspaceRegistry returned a workspace without an id')
    }
    return { workspace, workspaceCreated }
  }
  const attachToWorkspace = async (workspace, sessionId) => {
    if (workspaceMembers(workspace).includes(sessionId)) return false
    if (typeof workspace.attachSession !== 'function') {
      throw new Error(`Host workspace "${workspace.id}" does not expose attachSession()`)
    }
    await workspace.attachSession(sessionId)
    if (!workspaceMembers(workspace).includes(sessionId)) {
      throw new Error(`session "${sessionId}" was not attached to workspace "${workspace.id}" after attachSession()`)
    }
    return true
  }
  const dshAdapter = {
    id: 'dsh',
    code: 'DSH',
    label: 'DeepSeek Harness',
    capabilities: Object.freeze({
      list: true, state: true, create: true, rename: true, archive: true, workspaceGrouping: true, prompt: true, wait: true, read: true,
      modelList: true, selectModel: true, liveGui: true, standardTools: true, ptcMode: true,
    }),
    availability: () => ({ available: true, reason: null }),
    list: (request, signal) => sessionController.list(request, signal),
    state: (request, signal) => sessionController.state(request, signal),
    prompt: (request, signal) => sessionController.prompt(request, signal),
    events: (request, signal) => sessionController.events(request, signal),
    wait: (request, signal) => sessionController.wait(request, signal),
    async workspaceMembership(sessionId, cwd) {
      const registry = service('workspaceRegistry')
      if (!registry || typeof registry.resolveByPath !== 'function') return null
      const workspace = await registry.resolveByPath(cwd)
      if (!workspace) {
        return { workspaceId: null, workspacePath: null, workspaceTitle: null, registered: false, attached: false }
      }
      return {
        workspaceId: workspace.id,
        workspacePath: workspace.path ?? cwd,
        workspaceTitle: workspace.title ?? null,
        registered: true,
        attached: workspaceMembers(workspace).includes(sessionId),
      }
    },
    async ensureSessionWorkspace(sessionId, cwd) {
      const { workspace, workspaceCreated } = await resolveOrCreateWorkspace(cwd, { create: true })
      if (!workspace) throw new Error(`No DSH workspace could be resolved or created for ${cwd}`)
      const repaired = await attachToWorkspace(workspace, sessionId)
      return {
        workspaceId: workspace.id,
        workspacePath: workspace.path ?? cwd,
        workspaceTitle: workspace.title ?? null,
        registered: true,
        attached: true,
        repaired,
        workspaceCreated,
      }
    },
    async create(request, signal) {
      if (typeof sessionController.create !== 'function') throw new ToolInputError('Host sessionController does not expose create() on this deployment')
      if (!isAbsolute(request?.cwd)) throw new ToolInputError('DSH session creation requires an absolute workspace cwd')
      const { workspace, workspaceCreated } = await resolveOrCreateWorkspace(request.cwd, { create: true })
      if (!workspace) throw new Error(`No DSH workspace could be resolved or created for ${request.cwd}`)
      const created = await sessionController.create({ workspaceId: workspace.id, agentPreset: request.agentPreset }, signal)
      const sessionId = typeof created?.sessionId === 'string' ? created.sessionId : ''
      if (!sessionId) throw new Error('Host sessionController.create() returned no sessionId')
      await attachToWorkspace(workspace, sessionId)
      return {
        ...created,
        workspaceId: workspace.id,
        workspacePath: workspace.path ?? request.cwd,
        workspaceTitle: workspace.title ?? null,
        workspaceCreated,
      }
    },
    async rename(request, signal) {
      if (typeof sessionController.rename !== 'function') throw new ToolInputError('Host sessionController does not expose rename() on this deployment')
      return sessionController.rename(request, signal)
    },
    supportsArchive() {
      const registry = service('workspaceRegistry')
      return Boolean(registry && typeof registry.archiveSession === 'function')
    },
    async archiveSession(sessionId) {
      const registry = service('workspaceRegistry')
      if (!registry || typeof registry.archiveSession !== 'function') {
        const error = new Error('Host workspaceRegistry.archiveSession is unavailable on this deployment')
        error.code = 'ARCHIVE_UNAVAILABLE'
        throw error
      }
      await registry.archiveSession(sessionId, { stopActivity: true })
      return { archived: true }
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


  return {
    service,
    presetOfAgent,
    callerPreset,
    callerAgent,
    pauseError,
    resolveAgentRecord,
    resolveAncestorForQuestion,
    rootAncestorForQuestion,
    routeQuestionAgent,
    parseHumanChoice,
    askHumanQuestion,
    askHumanYesNo,
    authorizeSessionMutation,
    validateModelSelection,
    prepareModelSelection,
    resolveSelectableAgent,
    readModelSelection,
    applyModelSelection,
    selectSessionModel,
    stateFields,
    bridgeRow,
    refreshTargetRow,
    ROW_SCHEMA,
    renderRow,
    autoCreatedSessions,
    externalAdapters,
    dshAdapter,
    adapters,
    adapterById,
    renderHarnessError,
    sessionController,
    getService,
    log,
    llm,
    presetRegistry,
  }
}
