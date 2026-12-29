/**
 * Central routing for human questions/approval cards. Only the Leader (kflow)
 * session may present a human UI card; non-Leader callers route their request
 * to the unique live Leader root in the same workspace or fail closed.
 */

import path from 'node:path'

import { ToolInputError } from './constants.js'
import { activePreset } from './guards.js'
import { serviceOf } from './runtime.js'

function normalizeWorkspacePath(value) {
  if (typeof value !== 'string' || value.trim() === '') return null
  const trimmed = value.trim()
  if (!path.isAbsolute(trimmed)) return null
  return path.resolve(trimmed)
}

function rowPreset(item) {
  const values = item?.projections?.values
  if (values && typeof values === 'object' && typeof values.agentPreset === 'string') return values.agentPreset
  return typeof item?.agentPreset === 'string' ? item.agentPreset : null
}

/** Resolve the live Leader root session in the caller's workspace. */
export async function resolveLeaderQuestionAgent(ctx, exec) {
  const caller = exec?.agent
  if (!caller || !caller.session || typeof caller.session.id !== 'string') {
    throw new ToolInputError('human question routing requires a live Agent session')
  }
  if (activePreset(ctx, caller) === 'kflow') return caller
  const callerCwd = normalizeWorkspacePath(caller.session.header?.cwd)
  if (callerCwd === null) {
    throw new ToolInputError(
      'Only Leader (kflow) may show a human question/approval card; the calling session has no workspace cwd to locate its Leader. No question was shown to the human.',
    )
  }
  const controller = serviceOf(ctx, 'sessionController')
  if (!controller || typeof controller.list !== 'function' || typeof controller.resolveAgent !== 'function') {
    throw new ToolInputError(
      'Only Leader (kflow) may show a human question/approval card; the Host sessionController service is unavailable to route to Leader. No question was shown to the human.',
    )
  }
  let listed
  try {
    listed = await controller.list({}, exec?.signal)
  } catch (error) {
    throw new ToolInputError(
      `Only Leader (kflow) may show a human question/approval card; session list failed while locating Leader: ${error instanceof Error ? error.message : String(error)}. No question was shown to the human.`,
    )
  }
  const matches = (Array.isArray(listed?.items) ? listed.items : []).filter((item) => {
    if (!item || typeof item.sessionId !== 'string' || item.origin === 'subagent' || item.agentAvailable !== true) return false
    if (item.sessionId === caller.session.id) return false
    if (rowPreset(item) !== 'kflow') return false
    return normalizeWorkspacePath(item.cwd) === callerCwd
  })
  if (matches.length !== 1) {
    throw new ToolInputError(
      `Only Leader (kflow) may show a human question/approval card; expected exactly one live Leader session in workspace ${callerCwd}, found ${matches.length}. No question was shown to the human; return a structured DECISION REQUEST through Coordinator to Leader.`,
    )
  }
  let resolved
  try {
    resolved = await controller.resolveAgent(matches[0].sessionId)
  } catch (error) {
    throw new ToolInputError(
      `Only Leader (kflow) may show a human question/approval card; resolving Leader session ${matches[0].sessionId} failed: ${error instanceof Error ? error.message : String(error)}. No question was shown to the human.`,
    )
  }
  const leader = resolved?.agent ?? (resolved?.session ? resolved : null)
  if (!leader?.session || leader.session.header?.origin === 'subagent' || activePreset(ctx, leader) !== 'kflow') {
    throw new ToolInputError(
      `Only Leader (kflow) may show a human question/approval card; Leader session ${matches[0].sessionId} is not a live Leader root. No question was shown to the human.`,
    )
  }
  return leader
}
