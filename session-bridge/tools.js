/**
 * The thirteen agent tools owned by dsh-session-bridge (DSH plus cross-harness adapters).
 *
 * The implementation is split into:
 *   - tool-shared.js      constants, bounds, projection and evidence helpers
 *   - bridge-context.js   per-plugin closures (agents, questions, adapters, model read-back)
 *   - tools-discovery.js  harnesses/list/inspect/create/rename/models/select_model
 *   - tools-messaging.js  send/wait/read_tail/read_evidence
 *
 * This module keeps the public `createToolDefinitions` entry point and
 * re-exports the historical helper surface for tests and callers.
 *
 * @module dsh-session-bridge/tools
 */

import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'

import * as shared from './tool-shared.js'
import * as naming from './naming.js'
import * as harnesses from './harnesses.js'
import * as secrets from '../opencode-kentaur-flow/src/secret-patterns.js'
import * as modelPolicy from './model-policy.js'
import * as modelBudget from './model-budget.js'
import * as modelDiscovery from './model-discovery.js'
import * as modelApprovalLedger from './model-approval-ledger.js'
import * as routingAudit from './model-routing-audit.js'
import { createBridgeContext } from './bridge-context.js'
import { createDiscoveryTools } from './tools-discovery.js'
import { createMessagingTools } from './tools-messaging.js'
import { createBootstrapTools } from './tools-bootstrap.js'
import { createVerifyTools } from './tools-verify.js'

export {
  ToolInputError,
  TOOL_NAMES,
  MANAGER_PRESETS,
  LEADER_PRESET,
  COORDINATOR_PRESET,
  GUARD_DECISIONS,
  ROLE_LABELS,
  MAX_MESSAGE_CHARS,
  MAX_EVIDENCE_CHARS,
  containsSecretShape,
  redactSecrets,
  boundText,
  extractRecord,
  requireNonEmptyString,
  formatModelSelection,
  bridgeErrorGuidance,
  extractEvidenceRecord,
  optionalInteger,
} from './tool-shared.js'

/**
 * Build the thirteen bounded session bridge tool definitions.
 * @param {object} deps - injected collaborators
 * @returns {Array<object>} tool definitions ready for ctx.tools.register
 */
export function createToolDefinitions(deps) {
  const context = {
    ...createBridgeContext(deps),
    ...shared,
    ...naming,
    ...harnesses,
    ...secrets,
    ...modelPolicy,
    ...modelBudget,
    ...modelDiscovery,
    ...modelApprovalLedger,
    ...routingAudit,
    randomUUID,
    isAbsolute,
    deps,
  }
  return [
    ...createDiscoveryTools(context),
    ...createMessagingTools(context),
    ...createBootstrapTools(context),
    ...createVerifyTools(context),
  ]
}
