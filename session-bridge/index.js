/**
 * dsh-session-bridge — Host half.
 *
 * A DeepSeek Harness Cordis plugin that exposes thirteen bounded tools so role
 * sessions can visibly coordinate root chat sessions in DSH or an external
 * harness adapter (OpenCode live server HTTP API; registry packages for other harnesses):
 *
 *   - `session_bridge_harnesses`   — adapter availability, capabilities and registry notes
 *   - `session_bridge_list`        — list root sessions across adapters (opt-in subagents)
 *   - `session_bridge_inspect`     — harness-aware verified metadata + passive state
 *   - `session_bridge_create`      — Coordinator-only role-session creation under the naming convention
 *   - `session_bridge_rename`      — rename self, auto-rename Coordinator-created sessions, or human-Yes other renames
 *   - `session_bridge_models`      — list routable models and supported efforts per harness
 *   - `session_bridge_select_model`— Leader/Coordinator direct session-local model change with cited evidence, read-back and audit
 *   - `session_bridge_send`        — queue/steer one prompt with mandatory guards; mismatch card routes only to Leader session (Fix first/Proceed once/Stop)
 *   - `session_bridge_wait`        — bounded wait with compact assistant summary
 *   - `session_bridge_read_tail`   — bounded tail read with afterSeq filtering
 *   - `session_bridge_read_evidence`— bounded redacted tool call/result evidence
 *   - `session_bridge_bootstrap_roles`— Leader model-aware batch role-session provisioning
 *   - `session_bridge_verify_roles`  — Leader preset/cwd/permission/model verification and quarantine
 *
 * Nothing else is exposed: no shell, no caller-supplied paths, no arbitrary
 * command. DSH state flows through the Host `sessionController` service, so
 * bridge prompts appear visibly in the target chat session inside the DSH Web
 * UI and cold sessions resume automatically. External adapters use the
 * configured HTTP/CLI surface and report their capability limits honestly.
 *
 * Registration follows the same Host plugin tool-registration contract as
 * plugin uses: `ctx.tools.register(definition)` inside a `ctx.effect`, so the
 * tools are disposed with this plugin's fiber. The package declares no
 * `dsh.client`, so it contributes no browser half and no client bundle is
 * built for it.
 *
 * @module dsh-session-bridge
 */

import { createToolDefinitions } from './tools.js'
import { createModelStreamGuard } from './model-stream-guard.js'

/** Loader entry id and package name. */
export const name = 'dsh-session-bridge'

/** Services this plugin needs before `apply` runs. */
export const inject = ['tools', 'sessionController']

/**
 * Register the session bridge tools on `ctx.tools`.
 * @param {import('@deepseek-ai/cordis').Context} ctx - registrant context carrying `tools` and `sessionController`
 * @param {Record<string, any>} _config - raw plugin config (unused; the bridge is stateless)
 * @returns {void}
 */
export function apply(ctx, _config) {
  /** Host logger, tolerant of a composition that provides no `logging` service. */
  const log = (line) => {
    try {
      const logging = typeof ctx.get === 'function' ? ctx.get('logging') : undefined
      if (logging && typeof logging.log === 'function') logging.log(line)
      else console.log(`[${name}] ${line}`)
    } catch {
      // Logging must never break registration.
      console.log(`[${name}] ${line}`)
    }
  }

  const definitions = createToolDefinitions({
    sessionController: ctx.sessionController,
    getService: typeof ctx.get === 'function' ? (serviceName) => ctx.get(serviceName) : undefined,
    log,
  })

  for (const definition of definitions) {
    ctx.effect(() => ctx.tools.register(definition), `${name}: tool ${definition.name}`)
  }

  const guard = createModelStreamGuard({
    getService: typeof ctx.get === 'function' ? (serviceName) => ctx.get(serviceName) : undefined,
    env: process.env,
    log,
  })
  if (typeof ctx.on === 'function') {
    ctx.on('llm/stream', (options, next) => guard(options, next), { global: true, prepend: true })
  }

  log(
    `registered ${definitions.length} tools (${definitions.map((definition) => definition.name).join(', ')}) and default-deny llm/stream model guard`,
  )
}
