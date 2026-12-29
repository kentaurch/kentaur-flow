/**
 * KFlow operations: role preflight, AI Studio gate, durable run ledger,
 * and universal Taste/Agent rulebook for DSH.
 *
 * Host-scoped plugin shipped by the KFlow Mode bundle:
 *
 *   kflow_preflight      lock a read-only role to DSH `read-only` and report boundary.
 *   designer_preflight       verify Designer Mode + Kentaur AI Studio tools/targets.
 *   kflow_run_*          durable run ledger (init, gate_set, fix_round,
 *                            finalize, show). gate_set/init support model-typed
 *                            evidence, Host-captured commands, expected exit
 *                            codes and UI-approved WAIVED gates.
 *   rulebook_read/search     read the universal Taste/Agent rules (all sessions).
 *   rulebook_add/update      Custodian Mode-only edits to the rulebook store.
 *   qa_evidence_write        QA/EGM + Tester report writes under one QA evidence folder.
 *   playwright_target_approve Leader-only direct Playwright target approval for QA/Tester (in-memory allowlist).
 *   kflow_public_api_lookup mandatory read-only lookup of the pinned public-apis catalog for external/network API calls and failure fallbacks.
 *
 * The ledger is append-oriented JSON under `<DSH_HOME>/kflow-runs/<run-id>/`
 * (mode 0700/0600). The rulebook is `<DSH_HOME>/rulebook/{taste,agent-rules}.md`
 * (mode 0700 dir / 0600 files) and is injected into every session's system
 * prompt regardless of preset. Evidence/rules are rejected when a secret-shaped
 * literal is detected; redact values as `[REDACTED]` before recording.
 */

import { createHash, randomUUID } from 'node:crypto'
import { constants as fsConstants, promises as fs, readFileSync } from 'node:fs'
import path from 'node:path'

import { containsSecretShape, redactSecrets } from '../opencode-kentaur-flow/src/secret-patterns.js'
import {
  PLAYWRIGHT_GUARD_PROXY_HOST,
  PLAYWRIGHT_GUARD_PROXY_PORT,
  PlaywrightGuardError,
  assertTargetApprovable,
  createPlaywrightProxyServer,
  normalizeApprovedTarget,
} from './playwright-guard.js'

import {
  EDITOR_PRESETS,
  GRAPHIFY_COMMAND_NAME,
  GRAPHIFY_QUERY_TOOLS,
  INTERNET_ALLOWED_PRESETS,
  INTERNET_MODE_PRESET,
  INTERNET_ONLY_TOOLS,
  MAX_EVIDENCE_ITEMS,
  MAX_QA_EVIDENCE_BYTES,
  MAX_EVIDENCE_OUTPUT,
  MAX_EXPECTED_EXIT_CODES,
  MAX_FIX_ROUNDS,
  MAX_REMAINING_RISK,
  MAX_RULEBOOK_PROMPT_CHARS,
  MAX_RUN_ID,
  MAX_WAIVER_REASON,
  QA_BROWSER_PRESETS,
  QA_EVIDENCE_PRESETS,
  READ_ONLY_ROLES,
  REQUIRED_FINAL_GATES,
  RULEBOOK_FILES,
  RUN_ID_RE,
  START_LOCKED_PRESETS,
  STATUSES,
  TOOL_NAMES,
  ToolInputError,
  VERDICTS,
  GATES,
  PLAYWRIGHT_DENIED_TOOLS,
  PLAYWRIGHT_TOOL_PREFIX,
  isInternetOnlyToolName,
} from './constants.js'
import {
  activePreset,
  callerAgent,
  configurePlaywrightTargetsForTests,
  graphifyCommandRefusal,
  inspectPermission,
  isTesterToolAllowed,
  lockRolePermissionAtStart,
  permissionService,
  playwrightApprovalSessionId,
  playwrightApprovedTargets,
  playwrightTargetGuardRefusal,
  playwrightTargetState,
  PLAYWRIGHT_TARGET_APPROVER_PRESETS,
  HUMAN_QUESTION_TOOLS,
  qaBrowserToolRefusal,
  qaToolRefusal,
  requireKeeperAgent,
  requireKFlow,
  requireQaEvidenceRole,
  requireReadOnlyKFlow,
  resetPlaywrightTargetsForTests,
  restrictDisallowedAgentTools,
  shouldHideGlobalTool,
  syncGraphifyCommandGuard,
} from './guards.js'
import {
  appendChangeLog,
  assertRulebookFits,
  buildRulebookPrompt,
  composeRulebookPrompt,
  ensureRulebookFile,
  ensureSection,
  escapeRegExp,
  formatRuleLine,
  insertIntoSection,
  nextRuleId,
  normalizeRulebookFile,
  parseRuleLine,
  readRulebook,
  rulebookFileFor,
  rulebookPrefix,
  singleLine,
  writeRulebook,
} from './rulebook.js'
import { requestRulebookApproval, requestWaiverApproval } from './approvals.js'
import {
  assertNaEligible,
  assertPassEvidence,
  captureHostEvidence,
  collectEvidenceBlocks,
  isGitRepositoryPath,
  latestRunForSession,
  normalizeHostCapturesInput,
  normalizeModelEvidenceInput,
  readRun,
  renderReport,
  runDirFor,
  runFileFor,
  validateEvidenceInput,
  validateExpectedExitCodes,
  validateHostCaptureInput,
  validateRunId,
  validateScope,
  validateStoredPassEvidence,
  validateStoredWaiver,
  writeJsonAtomic,
} from './ledger.js'
import {
  isoTimestamp,
  ledgerRoot,
  nowIso,
  optionalBoolean,
  optionalInteger,
  qaEvidenceRoot,
  refuseSecret,
  requireNonEmptyString,
  rulebookRoot,
  serviceOf,
  sha256Hex,
  stableJson,
  validateQaEvidenceFilename,
} from './runtime.js'

import * as constantsModule from './constants.js'
import * as guardsModule from './guards.js'
import * as rulebookModule from './rulebook.js'
import * as approvalsModule from './approvals.js'
import * as ledgerModule from './ledger.js'
import * as runtimeModule from './runtime.js'
import * as playwrightGuardModule from './playwright-guard.js'
import { createRunTools } from './tools-run.js'
import { createRulebookTools } from './tools-rulebook.js'
import { createPlaywrightTools } from './tools-playwright.js'
import { buildHostTrainingPrompt, createTrainingTools } from './tools-training.js'
import { createPublicApiTools, publicApiPromptSection } from './tools-public-apis.js'

export const name = 'dsh-kflow-ops'
export const inject = ['tools', 'systemPrompt']

export { containsSecretShape }
export {
  START_LOCKED_PRESETS,
  INTERNET_ALLOWED_PRESETS,
  INTERNET_MODE_PRESET,
  INTERNET_ONLY_TOOLS,
  isInternetOnlyToolName,
  QA_BROWSER_PRESETS,
  PLAYWRIGHT_TOOL_PREFIX,
  PLAYWRIGHT_DENIED_TOOLS,
  PLAYWRIGHT_TARGET_APPROVER_PRESETS,
  HUMAN_QUESTION_TOOLS,
  GRAPHIFY_COMMAND_NAME,
  EDITOR_PRESETS,
  GRAPHIFY_QUERY_TOOLS,
  ToolInputError,
  TOOL_NAMES,
  qaBrowserToolRefusal,
  isTesterToolAllowed,
  qaToolRefusal,
  graphifyCommandRefusal,
  shouldHideGlobalTool,
  buildRulebookPrompt,
  playwrightApprovalSessionId,
  resetPlaywrightTargetsForTests,
  configurePlaywrightTargetsForTests,
  playwrightApprovedTargets,
  playwrightTargetGuardRefusal,
}

/**
 * Build the tool definitions around the Host context.
 * @param {import('@deepseek-ai/cordis').Context} ctx - registrant context
 * @returns {Array<object>} raw DSH tool definitions
 */
export function createToolDefinitions(ctx) {
  const context = {
    ctx,
    name,
    fs,
    fsConstants,
    path,
    readFileSync,
    randomUUID,
    createHash,
    containsSecretShape,
    redactSecrets,
    ...constantsModule,
    ...guardsModule,
    ...rulebookModule,
    ...approvalsModule,
    ...ledgerModule,
    ...runtimeModule,
    ...playwrightGuardModule,
  }
  return [
    ...createRunTools(context),
    ...createRulebookTools(context),
    ...createPlaywrightTools(context),
    ...createTrainingTools(ctx),
    ...createPublicApiTools(),
  ]
}

/** Register kflow, Designer and rulebook tools plus the universal rulebook prompt section. */
export function apply(ctx, config) {
  const guardConfig = config?.playwrightGuard && typeof config.playwrightGuard === 'object'
    ? config.playwrightGuard
    : {}
  playwrightTargetState.configure({
    ttlMs: guardConfig.approvalTtlMs,
    blockedPorts: guardConfig.blockedPorts,
  })
  const definitions = createToolDefinitions(ctx)
  for (const definition of definitions) {
    ctx.effect(() => ctx.tools.register(definition), `${name}: tool ${definition.name}`)
  }
  if (ctx.systemPrompt && typeof ctx.systemPrompt.section === 'function') {
    ctx.effect(() => ctx.systemPrompt.section({
      name: 'rulebook:universal-taste-agent',
      order: 900,
      interpolate: false,
      text: () => buildRulebookPrompt(),
    }), `${name}: universal rulebook prompt`)
    ctx.effect(() => ctx.systemPrompt.section({
      name: 'training:approved-lessons',
      order: 910,
      interpolate: false,
      text: () => buildHostTrainingPrompt(),
    }), `${name}: trainer approved lessons prompt`)
    ctx.effect(() => ctx.systemPrompt.section({
      name: 'public-apis:mandatory-network-catalog-check',
      order: 920,
      interpolate: false,
      text: () => publicApiPromptSection(),
    }), `${name}: mandatory public-apis catalog check prompt`)
  }
  if (ctx.tools && typeof ctx.tools.guard === 'function') {
    ctx.effect(
      () => ctx.tools.guard((exec) => qaToolRefusal(ctx, exec?.name, exec?.agent, exec?.arguments)),
      `${name}: QA Playwright + Tester tool guard`,
    )
  }
  if (guardConfig.listenHost !== undefined || guardConfig.listenPort !== undefined || config?.playwrightGuard) {
    const listenHost = typeof guardConfig.listenHost === 'string' && guardConfig.listenHost !== ''
      ? guardConfig.listenHost
      : PLAYWRIGHT_GUARD_PROXY_HOST
    const listenPort = Number.isInteger(guardConfig.listenPort)
      ? guardConfig.listenPort
      : PLAYWRIGHT_GUARD_PROXY_PORT
    const server = createPlaywrightProxyServer({
      state: playwrightTargetState,
      log: (line) => console.log(`[${name}] ${line}`),
    })
    ctx.effect(() => {
      server.on('error', (error) => {
        console.error(`[${name}] Playwright target guard proxy error: ${error instanceof Error ? error.message : String(error)}`)
      })
      server.listen(listenPort, listenHost, () => {
        let boundPort = listenPort
        try {
          const address = server.address()
          if (address && typeof address === 'object') boundPort = address.port
        } catch {
          // keep configured port in log
        }
        console.log(`[${name}] Playwright target guard proxy listening on http://${listenHost}:${boundPort}`)
      })
      return () => {
        try {
          server.close()
        } catch {
          // already closed
        }
      }
    }, `${name}: Playwright target guard proxy`)
  }
  if (typeof ctx.on === 'function') {
    const trackedRestrictedAgents = new Set()
    ctx.effect(() => ctx.on('tools/change', () => {
      for (const agent of trackedRestrictedAgents) {
        restrictDisallowedAgentTools(ctx, agent, trackedRestrictedAgents)
      }
    }), `${name}: late tool registration restrictions`)
    ctx.effect(() => ctx.on('agent/created', ({ agent } = {}) => {
      if (agent === undefined) return undefined
      lockRolePermissionAtStart(ctx, agent)
      restrictDisallowedAgentTools(ctx, agent, trackedRestrictedAgents)
      const guard = syncGraphifyCommandGuard(ctx, agent)
      if (guard && typeof guard.then === 'function') return Promise.resolve(guard).then(() => undefined)
      return undefined
    }), `${name}: read-only role permission lock at session start`)
    ctx.effect(() => ctx.on('agent-preset/selected', (sessionId, agentPreset) => {
      const agents = serviceOf(ctx, 'agents')
      const agent = agents?.get?.(sessionId)
      if (agent === undefined) return
      if (START_LOCKED_PRESETS.includes(agentPreset)) lockRolePermissionAtStart(ctx, agent)
      restrictDisallowedAgentTools(ctx, agent, trackedRestrictedAgents)
      const guard = syncGraphifyCommandGuard(ctx, agent)
      if (guard && typeof guard.then === 'function') return Promise.resolve(guard).then(() => undefined)
    }), `${name}: read-only role permission lock on preset selection`)
  }
  try {
    const logging = typeof ctx.get === 'function' ? ctx.get('logging') : undefined
    const line = `[${name}] registered ${definitions.length} tools (${definitions.map(definition => definition.name).join(', ')})`
    if (logging && typeof logging.log === 'function') logging.log(line)
    else console.log(line)
  } catch {
    // Logging must never break registration.
  }
}
