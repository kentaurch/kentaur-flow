/**
 * Role/session guards, Playwright target approval state, QA/Tester tool
 * boundaries and Graphify command restrictions for the KFlow operations plugin.
 */

import {
  createPlaywrightGuardState,
  normalizeApprovedTarget,
} from './playwright-guard.js'
import {
  EDITOR_PRESETS,
  EXTERNAL_SUBAGENT_DENIED_PRESETS,
  EXTERNAL_SUBAGENT_TOOLS,
  GRAPHIFY_COMMAND_NAME,
  INTERNET_ALLOWED_PRESETS,
  INTERNET_MODE_PRESET,
  INTERNET_ONLY_TOOLS,
  PLAYWRIGHT_DENIED_TOOLS,
  PLAYWRIGHT_TOOL_PREFIX,
  QA_BROWSER_PRESETS,
  QA_EVIDENCE_PRESETS,
  START_LOCKED_PRESETS,
  ToolInputError,
  isInternetOnlyToolName,
} from './constants.js'
import { serviceOf } from './runtime.js'

/** In-memory, session-scoped, expiring approved Playwright target origins; empty fails closed. */
export const playwrightTargetState = createPlaywrightGuardState()
export const PLAYWRIGHT_TARGET_APPROVER_PRESETS = Object.freeze(['egm', 'kflow'])

/**
 * Session scope used for Playwright approvals. A QA subagent (Tester) shares
 * its parent QA session's approvals; all other sessions are isolated.
 */
export function playwrightApprovalSessionId(agent) {
  const sessionId = typeof agent?.session?.id === 'string' ? agent.session.id.trim() : ''
  if (sessionId === '') return ''
  const header = agent?.session?.header
  if (header && typeof header === 'object' && typeof header.parentSession === 'string' && header.parentSession.trim() !== '') {
    return header.parentSession.trim()
  }
  return sessionId
}

/** Test helper: clear approvals and restore default guard state configuration. */
export function resetPlaywrightTargetsForTests() {
  playwrightTargetState.reset()
}

/** Test helper: configure guard state (TTL, clock, blocked ports) for one test. */
export function configurePlaywrightTargetsForTests(options = {}) {
  playwrightTargetState.configure(options)
  if (options.clear === true) playwrightTargetState.clear()
}

/** Test helper: read approved Playwright target origins (optionally for one session). */
export function playwrightApprovedTargets(sessionId) {
  return playwrightTargetState.list(sessionId)
}

/** Refuse Playwright tools when no target is approved for the session or a URL argument is unapproved. */
export function playwrightTargetGuardRefusal(toolName, args, state = playwrightTargetState, agent = undefined) {
  if (typeof toolName !== 'string' || !toolName.startsWith(PLAYWRIGHT_TOOL_PREFIX)) return undefined
  let sessionId
  if (agent !== undefined) {
    sessionId = playwrightApprovalSessionId(agent)
    if (sessionId === '') {
      return 'Playwright is blocked: a live agent session id is required before any test target is approved'
    }
  }
  const targets = sessionId === undefined ? state.list() : state.list(sessionId)
  if (targets.length === 0) {
    return 'Playwright is blocked: no test target is approved. The human owner must approve an exact target origin through the live UI approval card first'
  }
  const candidateUrls = []
  if (toolName === 'mcp__playwright__browser_navigate') {
    if (typeof args?.url !== 'string' || args.url.trim() === '') {
      return 'Playwright navigate is blocked: an approved target URL is required'
    }
    candidateUrls.push(args.url)
  }
  if (toolName === 'mcp__playwright__browser_tabs' && args?.action === 'new' && args?.url !== undefined) {
    if (typeof args.url !== 'string' || args.url.trim() === '') {
      return 'Playwright new tab is blocked: an approved target URL is required when url is supplied'
    }
    candidateUrls.push(args.url)
  }
  for (const raw of candidateUrls) {
    let canonical
    try {
      canonical = normalizeApprovedTarget(raw, { blockedPorts: state.blockedPorts })
    } catch (error) {
      return `Playwright blocked target ${JSON.stringify(raw)}: ${error instanceof Error ? error.message : String(error)}`
    }
    const refusal = state.originRefusal(canonical, sessionId)
    if (refusal !== undefined) return `Playwright blocked target: ${refusal}`
  }
  return undefined
}

export async function requireKeeperAgent(ctx, exec) {
  const agent = callerAgent(exec)
  const preset = activePreset(ctx, agent)
  if (preset !== 'custodian') {
    throw new ToolInputError(`rulebook writes require the Keeper Agent (Custodian Mode preset; active preset: ${preset ?? 'unknown'})`)
  }
  const permission = inspectPermission(ctx, agent.session)
  if (!permission.readOnly) {
    throw new ToolInputError('Custodian Mode must lock its session read-only with kflow_preflight before writing rules')
  }
  return agent
}

export function requireTrainer(ctx, exec) {
  const agent = callerAgent(exec)
  const preset = activePreset(ctx, agent)
  if (preset !== 'teaching') {
    throw new ToolInputError(`Trainer tools require the Teaching Mode preset (teaching); active preset: ${preset ?? 'unknown'}`)
  }
  const permission = inspectPermission(ctx, agent.session)
  if (!permission.readOnly) {
    throw new ToolInputError('Teaching Mode must lock its session read-only with kflow_preflight before writing training records')
  }
  return agent
}

export function requireQaEvidenceRole(ctx, exec) {
  const agent = callerAgent(exec)
  const preset = activePreset(ctx, agent)
  if (!QA_EVIDENCE_PRESETS.includes(preset ?? '')) {
    throw new ToolInputError(`qa_evidence_write requires QA/EGM (egm) or Tester (tester) (active preset: ${preset ?? 'unknown'})`)
  }
  const permission = inspectPermission(ctx, agent.session)
  if (!permission.readOnly) {
    throw new ToolInputError('QA evidence writes require the read-only permission preset; never switch QA roles to a writable mode')
  }
  return agent
}


export function callerAgent(exec) {
  const agent = exec?.agent
  if (!agent || !agent.session) throw new ToolInputError('this tool requires a live Agent session')
  return agent
}

export function activePreset(ctx, agent) {
  const registry = ctx.get?.('agentPresets')
  let preset
  try {
    preset = registry?.composedPreset?.(agent.ctx)
  } catch {
    preset = undefined
  }
  if (typeof preset !== 'string' || preset === '') {
    try {
      preset = agent.session?.header?.agentPreset
    } catch {
      preset = undefined
    }
  }
  return typeof preset === 'string' && preset !== '' ? preset : null
}

/** Return a refusal reason for Playwright MCP calls, or undefined when allowed. */
export function qaBrowserToolRefusal(ctx, toolName, agent) {
  if (typeof toolName !== 'string' || !toolName.startsWith(PLAYWRIGHT_TOOL_PREFIX)) return undefined
  const preset = agent ? activePreset(ctx, agent) : null
  if (!QA_BROWSER_PRESETS.includes(preset ?? '')) {
    return `Playwright browser tools are restricted to QA/EGM (egm) and the tester subagent (active preset: ${preset ?? 'unknown'})`
  }
  if (PLAYWRIGHT_DENIED_TOOLS.includes(toolName)) {
    return `the ${toolName} browser tool is disabled for QA/tester safety: arbitrary code and host file access are not allowed`
  }
  return undefined
}

/** Whether a tool is allowed in the restricted Tester subagent. */
export function isTesterToolAllowed(toolName) {
  if (typeof toolName !== 'string') return false
  if (toolName === 'qa_evidence_write') return true
  return toolName.startsWith(PLAYWRIGHT_TOOL_PREFIX) && !PLAYWRIGHT_DENIED_TOOLS.includes(toolName)
}

/** Full Host guard refusal: internet boundary, Playwright scope/deny-list, Tester isolation, and target approval. */
export function qaToolRefusal(ctx, toolName, agent, args) {
  if (isInternetOnlyToolName(toolName)) {
    const preset = agent ? activePreset(ctx, agent) : null
    if (!INTERNET_ALLOWED_PRESETS.includes(preset ?? '')) {
      return `Internet access tool "${toolName}" is restricted to Researcher (preset "research") and Leader (preset "kflow"); active preset: ${preset ?? 'unknown'}. Other roles must coordinate with the session bridge.`
    }
  }
  const browserRefusal = qaBrowserToolRefusal(ctx, toolName, agent)
  if (browserRefusal !== undefined) return browserRefusal
  if (typeof toolName === 'string' && agent && activePreset(ctx, agent) === 'tester' && !isTesterToolAllowed(toolName)) {
    return `the "${toolName}" tool is not available to the restricted Tester subagent; use Playwright browser tools only`
  }
  if (typeof toolName === 'string' && EXTERNAL_SUBAGENT_TOOLS.includes(toolName)) {
    const preset = agent ? activePreset(ctx, agent) : null
    if (preset !== null && EXTERNAL_SUBAGENT_DENIED_PRESETS.includes(preset)) {
      return `the "${toolName}" tool is not available in preset "${preset}"; external subagent delegation is restricted to the Codebase Editor presets (${EDITOR_PRESETS.join(', ')})`
    }
  }
  if (typeof toolName === 'string' && toolName.startsWith(PLAYWRIGHT_TOOL_PREFIX)) {
    const targetRefusal = playwrightTargetGuardRefusal(toolName, args, playwrightTargetState, agent ?? null)
    if (targetRefusal !== undefined) return targetRefusal
  }
  return undefined
}

/** Return the refusal for a Graphify build/refresh command, or undefined for an Editor preset. */
export function graphifyCommandRefusal(preset) {
  if (EDITOR_PRESETS.includes(preset)) return undefined
  return `Graphify build/refresh is restricted to the Codebase Editor presets (${EDITOR_PRESETS.join(', ')}); `
    + `this session preset (${preset ?? 'unknown'}) may use the Graphify query tools only`
}

/** Stored agent-scoped /graphify refusal fibers keyed by live agent object. */
const graphifyCommandGuardFibers = new WeakMap()

/**
 * Shadow /graphify for every non-Editor agent with a refusal command. The
 * upstream dsh-graphify global command stays untouched for `deep-scan-editor`
 * and `wide-scan-editor` sessions; blank-session preset changes mount/dispose
 * this agent-scoped shadow.
 */
export function syncGraphifyCommandGuard(ctx, agent) {
  if (!agent || typeof agent !== 'object') return
  const preset = activePreset(ctx, agent)
  const existing = graphifyCommandGuardFibers.get(agent)
  if (EDITOR_PRESETS.includes(preset)) {
    if (existing !== undefined) {
      graphifyCommandGuardFibers.delete(agent)
      try {
        const disposed = existing.dispose?.()
        if (disposed && typeof disposed.catch === 'function') disposed.catch(() => {})
      } catch {
        // Agent disposal already tears down scoped fibers.
      }
    }
    return undefined
  }
  if (existing !== undefined) return undefined
  const scoped = agent.ctx
  if (!scoped || typeof scoped.plugin !== 'function') return undefined
  // No commands service means there is no /graphify command to shadow.
  if (!serviceOf(ctx, 'commands')) return undefined
  const refusal = graphifyCommandRefusal(preset)
  try {
    const fiber = scoped.plugin({
      name: 'dsh-kflow-ops:graphify-command-guard',
      inject: ['commands'],
      apply(child) {
        child.effect(() => child.commands.register({
          name: GRAPHIFY_COMMAND_NAME,
          description: 'Editor-only Graphify build/refresh (Codebase Editor presets deep-scan-editor/wide-scan-editor); read-only query tools are available in this session.',
          input: { hint: '[blocked: Editor-only]' },
          handler: () => ({ kind: 'error', text: refusal }),
        }), 'graphify command guard')
      },
    })
    graphifyCommandGuardFibers.set(agent, fiber)
    return fiber
  } catch {
    // If the commands service is absent no /graphify command exists to shadow.
    return undefined
  }
}

/** Whether a preset must not see a globally registered tool. */
export function shouldHideGlobalTool(preset, toolName) {
  if (PLAYWRIGHT_DENIED_TOOLS.includes(toolName)) return true
  if (typeof toolName === 'string' && toolName.startsWith(PLAYWRIGHT_TOOL_PREFIX)) return !QA_BROWSER_PRESETS.includes(preset ?? '')
  if (isInternetOnlyToolName(toolName)) return !INTERNET_ALLOWED_PRESETS.includes(preset ?? '')
  if (preset === 'tester' && !isTesterToolAllowed(toolName)) return true
  if (preset !== null && EXTERNAL_SUBAGENT_DENIED_PRESETS.includes(preset) && EXTERNAL_SUBAGENT_TOOLS.includes(toolName)) return true
  return false
}

/** Best-effort schema hiding for denied browser/external-delegation tools in role presets. */
export function restrictDisallowedAgentTools(ctx, agent, trackedAgents) {
  if (!agent) return
  const preset = activePreset(ctx, agent)
  const scoped = agent.ctx
  if (!scoped || typeof scoped.effect !== 'function') return
  let tools
  try {
    tools = scoped.tools ?? serviceOf(scoped, 'tools')
  } catch {
    return
  }
  if (!tools || typeof tools.restrict !== 'function' || typeof tools.schemas !== 'function') return
  if (trackedAgents !== undefined) {
    if (!trackedAgents.has(agent)) {
      trackedAgents.add(agent)
      try {
        scoped.effect(() => () => { trackedAgents.delete(agent) })
      } catch {
        // Tracking is an optimization; the guard still refuses denied calls.
      }
    }
  }
  try {
    const visible = tools.schemas(agent)
      .map((schema) => schema?.name)
      .filter((toolName) => typeof toolName === 'string' && shouldHideGlobalTool(preset, toolName))
    if (visible.length === 0) return
    scoped.effect(() => tools.restrict({ deny: [...new Set(visible)] }), 'dsh-kflow-ops: disallowed global tool deny-list')
  } catch {
    // The Host-level guard below still refuses denied calls.
  }
}

export function requireKFlow(ctx, exec) {
  const agent = callerAgent(exec)
  const preset = activePreset(ctx, agent)
  if (preset !== 'kflow') {
    throw new ToolInputError(
      `kflow ledger tools require the KFlow Mode preset (active preset: ${preset ?? 'unknown'})`,
    )
  }
  return agent
}

export function permissionService(ctx) {
  const service = ctx.get?.('permissionPresets')
  if (!service) throw new ToolInputError('permission presets service is unavailable on this Host')
  return service
}

export function inspectPermission(ctx, session) {
  const service = permissionService(ctx)
  const current = service.current(session)
  let spec
  try {
    spec = service.resolve(current)
  } catch {
    spec = undefined
  }
  return {
    permissionPreset: current,
    sandbox: spec?.sandbox ?? null,
    approval: spec?.approval ?? null,
    readOnly: current === 'read-only',
  }
}

export function requireReadOnlyKFlow(ctx, exec) {
  const agent = requireKFlow(ctx, exec)
  const permission = inspectPermission(ctx, agent.session)
  if (!permission.readOnly) {
    throw new ToolInputError(
      `KFlow ledger requires the read-only permission preset (current: ${permission.permissionPreset}); `
      + 'call kflow_preflight first or run /permission read-only',
    )
  }
  return { agent, permission }
}

export function lockRolePermissionAtStart(ctx, agent) {
  const registry = serviceOf(ctx, 'agentPresets')
  let preset
  try {
    preset = registry?.composedPreset?.(agent?.ctx)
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
  if (typeof preset !== 'string' || !START_LOCKED_PRESETS.includes(preset)) return
  const permissionPresets = serviceOf(ctx, 'permissionPresets')
  if (!permissionPresets || typeof permissionPresets.set !== 'function') {
    throw new Error(`cannot lock ${preset} session read-only: Host permissionPresets service is unavailable`)
  }
  permissionPresets.set(agent.session, 'read-only')
}

