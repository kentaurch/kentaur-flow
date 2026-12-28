/**
 * Shared Kentaur Flow code-graph engine entry for dsh-kentaur-flow.
 *
 * The single implementation lives in opencode-kentaur-flow/src/engine.js so
 * both installable packages (the DSH plugin bundle and the standalone OpenCode
 * plugin) execute identical graph/Keeper code. This wrapper selects the DSH
 * storage profile (`$DSH_HOME` defaults) for the shared engine.
 */

import { setStorageProfile } from '../opencode-kentaur-flow/src/engine.js'

setStorageProfile('dsh')

export * from '../opencode-kentaur-flow/src/engine.js'
