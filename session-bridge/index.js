/**
 * dsh-session-bridge — Host half.
 *
 * A DeepSeek Harness Cordis plugin that exposes ten bounded tools so role
 * sessions can visibly coordinate ANOTHER root DSH chat session:
 *
 *   - `session_bridge_list`         — list root sessions (opt-in subagents)
 *   - `session_bridge_inspect`      — verified metadata + passive state
 *   - `session_bridge_create`       — create a titled role session (absolute cwd)
 *   - `session_bridge_rename`       — rename self, or another root session as Manager with human Yes
 *   - `session_bridge_models`       — list routable models and supported efforts
 *   - `session_bridge_select_model` — session-local model/effort change + read-back; cross-session needs human Yes + error context
 *   - `session_bridge_send`         — queue/steer one prompt with mandatory guards; mismatch asks Fix first/Proceed once/Stop
 *   - `session_bridge_wait`         — bounded wait with compact assistant summary
 *   - `session_bridge_read_tail`    — bounded tail read with afterSeq filtering
 *   - `session_bridge_read_evidence`— bounded redacted tool call/result evidence
 *
 * Nothing else is exposed: no shell, no caller-supplied paths, no arbitrary
 * command. All state flows through the Host `sessionController` service, so
 * bridge prompts appear visibly in the target chat session inside the DSH Web
 * UI and cold sessions resume automatically.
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

  log(
    `registered ${definitions.length} tools (${definitions.map((definition) => definition.name).join(', ')})`,
  )
}
