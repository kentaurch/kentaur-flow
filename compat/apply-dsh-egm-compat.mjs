#!/usr/bin/env node
/**
 * Compatibility patch for a separately installed `dsh-egm` package (Apache-2.0).
 *
 * dsh-egm is an external dependency and is not bundled in dsh-kentaur-flow.
 * This script applies small, idempotent edits to its
 * `adapters/dsh/reviewer-host.js` so `egm_reviewer` works with the subagent API
 * shipped by DSH 0.2.2-rc.5 and with Kentaur Flow's no-child-preset contract:
 *   1. provider support check uses ctx.subagents.getProvider('spawn')
 *   2. activation fields (prompt/parent/maxDepth) are top-level
 *   3. no child agent-preset id is used or required; the fresh spawn child
 *      inherits its parent's live composition, is identified by a reserved
 *      descriptor label prefix, and receives the read-only reviewer tool guard
 *      and reviewer persona in its own agent scope.
 *
 * The script is idempotent and backs up the original file before writing.
 * It never downloads, copies, or writes third-party source into this package.
 */

import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const OLD_REVIEWER_IMPORT = "import { apply as applyReviewerTools } from './reviewer-tools.js'"
const NEW_REVIEWER_IMPORT = "import { apply as applyReviewerTools, isAllowed } from './reviewer-tools.js'"
const OLD_LIST_CHECK = "if (!ctx.subagents.list().includes('spawn')) {"
const NEW_LIST_CHECK = "if (ctx.subagents.getProvider('spawn') === undefined) {"
const OLD_REQUEST_BLOCK = `        request: {
          prompt: [{ type: 'text', text: args.prompt }],
          parent,
          agentPreset: REVIEWER_PRESET,
          // Depth 1 admits this child and forbids it from delegating further.
          maxDepth: 1,
        },`
const NEW_REQUEST_BLOCK = `        prompt: [{ type: 'text', text: args.prompt }],
        parent,
        agentPreset: REVIEWER_PRESET,
        // Depth 1 admits this child and forbids it from delegating further.
        maxDepth: 1,`

const SCOPED_RESTRICT_FUNCTION = `function restrictReviewerTools(agent) {
  const tools = agent.ctx.tools ?? agent.ctx.get?.('tools')
  if (tools && typeof tools.schemas === 'function' && typeof tools.restrict === 'function') {
    let denied = []
    try {
      denied = tools.schemas(agent).map((schema) => schema.name).filter((name) => !isAllowed(name))
    } catch {
      denied = []
    }
    if (denied.length > 0 && typeof agent.ctx.effect === 'function') {
      agent.ctx.effect(() => tools.restrict({ deny: denied }), 'egm_reviewer scoped tool restriction')
    }
  }
  applyReviewerTools(agent.ctx)
}`

const REVIEWER_CONSTANTS = `const REVIEWER_LABEL_PREFIX = 'EGM Goldfish reviewer: '
const REVIEWER_PERSONA = 'You are a strictly read-only, fresh-context Elephant-Goldfish Model (EGM) reviewer powered by the {{model}} model, following google/elephant-goldfish-model. You can read and search files and use read-only inspection tools; you cannot write or edit files, run shell commands, ask the user, read the parent conversation, or delegate. Output review findings, redlines, and drafts directly in chat.'

function isReviewerChild(agent) {
  if (agent?.session?.header?.origin !== 'subagent') return false
  let events = []
  try {
    events = typeof agent.session.ownEvents === 'function' ? agent.session.ownEvents() : []
  } catch {
    events = []
  }
  const descriptor = events.find((event) => event?.type === 'subagent/descriptor')
  const label = descriptor?.data?.label
  return typeof label === 'string' && label.startsWith(REVIEWER_LABEL_PREFIX)
}`

const NEW_SUPPORT_ERROR = `function reviewerSupportError(ctx) {
  if (ctx.subagents.getProvider('spawn') === undefined) {
    return 'no in-process "spawn" subagent provider is composed'
  }
  return undefined
}`

const NEW_CREATED_LISTENER = `ctx.effect(() => ctx.on('agent/created', ({ agent }) => {
    try {
      if (!isReviewerChild(agent)) return
      reviewers.add(agent.id)
      const systemPrompt = agent.ctx.systemPrompt ?? agent.ctx.get?.('systemPrompt')
      if (systemPrompt && typeof systemPrompt.section === 'function') {
        systemPrompt.section({
          name: 'deployment:persona-prefix',
          order: systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX'),
          text: REVIEWER_PERSONA,
        })
      }
      restrictReviewerTools(agent)
    } catch (error) {
      throw new Error(\`egm_reviewer isolation failed: \${error instanceof Error ? error.message : String(error)}\`, { cause: error })
    }
  }))`

const OLD_EXEC_PRESET_LOOKUP = `      const declared = await ctx.get('agentPresets').list()
      const preset = declared.find((preset) => preset.id === REVIEWER_PRESET)
      if (preset === undefined) {
        throw new Error(\`egm_reviewer unavailable: the "\${REVIEWER_PRESET}" agent preset is not installed; reinstall dsh-egm\`)
      }
      if (preset.broken !== undefined) throw new Error(\`egm_reviewer unavailable: the reviewer preset is broken: \${String(preset.broken)}\`)
`

const OLD_EXEC_LABEL = "        label: typeof args.description === 'string' && args.description.trim() !== '' ? args.description : 'EGM Goldfish reviewer',"
const NEW_EXEC_LABEL = `        label: \`\${REVIEWER_LABEL_PREFIX}\${typeof args.description === 'string' && args.description.trim() !== '' ? args.description.trim() : 'EGM Goldfish reviewer'}\`,`

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

function applyNoPresetTransform(source) {
  let updated = source
  if (updated.includes(OLD_REVIEWER_IMPORT)) {
    updated = updated.replace(OLD_REVIEWER_IMPORT, NEW_REVIEWER_IMPORT)
  }
  // 1. Replace the preset constant with descriptor-label helpers + reviewer persona.
  const constantMatch = /const REVIEWER_PRESET = '[^']+'/u
  if (!constantMatch.test(updated)) {
    throw new Error('unsupported dsh-egm reviewer-host.js layout: REVIEWER_PRESET declaration not found')
  }
  updated = updated.replace(constantMatch, `${REVIEWER_CONSTANTS}\n\n${SCOPED_RESTRICT_FUNCTION}`)

  // 2. Support check no longer requires the agent-presets service.
  const supportMatch = /function reviewerSupportError\(ctx\) \{[\s\S]*?\n\}/u
  if (!supportMatch.test(updated)) {
    throw new Error('unsupported dsh-egm reviewer-host.js layout: reviewerSupportError not found')
  }
  updated = updated.replace(supportMatch, NEW_SUPPORT_ERROR)

  // 3. Remove the unused presets lookup and replace the child-created guard.
  updated = updated.replace(/\n  const presets = ctx\.get\('agentPresets'\)/u, '')
  const createdMatch = /ctx\.effect\(\(\) => ctx\.on\('agent\/created', \(\{ agent \}\) => \{[\s\S]*?\n  \}\)\)/u
  if (!createdMatch.test(updated)) {
    throw new Error('unsupported dsh-egm reviewer-host.js layout: agent/created reviewer isolation listener not found')
  }
  updated = updated.replace(createdMatch, NEW_CREATED_LISTENER)

  // 4. Remove preset existence checks from execute().
  if (!updated.includes(OLD_EXEC_PRESET_LOOKUP)) {
    throw new Error('unsupported dsh-egm reviewer-host.js layout: reviewer preset lookup block not found')
  }
  updated = updated.replace(OLD_EXEC_PRESET_LOOKUP, '')

  // 5. Prefix the durable child label so the host can identify fresh reviewers
  //    without a dedicated child preset id.
  if (!updated.includes(OLD_EXEC_LABEL)) {
    throw new Error('unsupported dsh-egm reviewer-host.js layout: reviewer activation label not found')
  }
  updated = updated.replace(OLD_EXEC_LABEL, NEW_EXEC_LABEL)

  // 6. Omit agentPreset: the spawn child inherits the parent's live composition.
  const agentPresetLine = '        agentPreset: REVIEWER_PRESET,\n'
  if (!updated.includes(agentPresetLine)) {
    throw new Error('unsupported dsh-egm reviewer-host.js layout: agentPreset field not found')
  }
  updated = updated.replace(agentPresetLine, '        // No child preset ID: fresh read-only reviewers inherit the parent composition\n        // and are narrowed in their own scope by isReviewerChild/applyReviewerTools.\n')

  // 7. Update model-facing description to avoid advertising a preset id.
  updated = updated.replace(
    "'The child runs in the read-only `egm-reviewer` agent preset: it can read and search files but cannot write, edit, run commands, ask the user, read this conversation, or delegate. '",
    "'The child runs as a fresh read-only child agent: it can read and search files but cannot write, edit, run commands, ask the user, read this conversation, or delegate. '",
  )
  return updated
}

export async function applyDshEgmCompat({ dshEgmDir, backupDir, dryRun = false } = {}) {
  if (typeof dshEgmDir !== 'string' || dshEgmDir.trim() === '') {
    throw new Error('dsh-egm directory is required')
  }
  const file = path.join(dshEgmDir, 'adapters', 'dsh', 'reviewer-host.js')
  let original
  try {
    original = await fs.readFile(file, 'utf8')
  } catch (error) {
    throw new Error(`dsh-egm compatibility target not found at ${file}: ${error instanceof Error ? error.message : String(error)}`)
  }

  const hasOldList = original.includes(OLD_LIST_CHECK)
  const hasNewList = original.includes(NEW_LIST_CHECK)
  const hasOldRequest = original.includes(OLD_REQUEST_BLOCK)
  const hasNewRequest = original.includes(NEW_REQUEST_BLOCK)
  if (hasOldList && !hasNewList && !hasOldRequest && !hasNewRequest) {
    // API-only old fixture with list check but no request block: accept partial old? reject for safety.
    throw new Error(`unsupported dsh-egm reviewer-host.js layout at ${file}; expected both known API compatibility hunks or an already patched file`)
  }
  if ((hasOldList && !hasNewList) !== (hasOldRequest && !hasNewRequest)) {
    throw new Error(`unsupported dsh-egm reviewer-host.js layout at ${file}; expected both known API compatibility hunks or an already patched file`)
  }

  let updated = original
  if (hasOldList && hasOldRequest) {
    updated = updated.replace(OLD_LIST_CHECK, NEW_LIST_CHECK).replace(OLD_REQUEST_BLOCK, NEW_REQUEST_BLOCK)
  }

  const alreadyNoPreset = updated.includes('const REVIEWER_LABEL_PREFIX =') &&
    updated.includes('function isReviewerChild(agent)') &&
    !updated.includes('REVIEWER_PRESET')
  if (!alreadyNoPreset) {
    updated = applyNoPresetTransform(updated)
  }

  // Upgrade a previously no-preset-patched file to the scoped reviewer-tool
  // restriction that also hides inherited parent-preset tools.
  if (updated.includes(OLD_REVIEWER_IMPORT)) {
    updated = updated.replace(OLD_REVIEWER_IMPORT, NEW_REVIEWER_IMPORT)
  }
  if (!updated.includes('function restrictReviewerTools(agent)')) {
    if (!updated.includes('function isReviewerChild(agent) {') || !updated.includes(NEW_REVIEWER_IMPORT)) {
      throw new Error('unsupported dsh-egm reviewer-host.js layout: cannot install scoped reviewer tool restriction')
    }
    updated = updated.replace('function isReviewerChild(agent) {', `${SCOPED_RESTRICT_FUNCTION}\n\nfunction isReviewerChild(agent) {`)
  }
  if (!updated.includes('restrictReviewerTools(agent)\n    } catch (error)') && updated.includes('applyReviewerTools(agent.ctx)\n    } catch (error)')) {
    updated = updated.replace('applyReviewerTools(agent.ctx)\n    } catch (error)', 'restrictReviewerTools(agent)\n    } catch (error)')
  }
  if (!updated.includes('restrictReviewerTools(agent)')) {
    throw new Error('unsupported dsh-egm reviewer-host.js layout: reviewer listener does not call scoped restriction')
  }

  if (updated === original) {
    return { changed: false, alreadyCompatible: true, file, backup: null }
  }
  if (dryRun) {
    return { changed: true, alreadyCompatible: false, file, backup: null, dryRun: true }
  }

  const destination = backupDir || path.join(os.homedir(), '.dsh', 'backups', 'kentaur-flow')
  await fs.mkdir(destination, { recursive: true, mode: 0o700 })
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, 'Z')
  const backup = path.join(destination, `dsh-egm-reviewer-host.${stamp}.${sha256(original).slice(0, 12)}.bak`)
  await fs.writeFile(backup, original, { mode: 0o600 })

  const stat = await fs.stat(file)
  const temp = `${file}.kentaur-flow-tmp-${process.pid}`
  await fs.writeFile(temp, updated, { mode: stat.mode & 0o777 })
  await fs.rename(temp, file)
  return { changed: true, alreadyCompatible: false, file, backup, sha256: sha256(updated) }
}

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i]
    if (key === '--check' || key === '--dry-run') {
      args.dryRun = true
    } else if (key.startsWith('--')) {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) throw new Error(`missing value for ${key}`)
      args[key.slice(2)] = value
      i += 1
    } else {
      throw new Error(`unexpected argument: ${key}`)
    }
  }
  return args
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const args = parseArgs(process.argv.slice(2))
    const dshEgmDir = args['dsh-egm-dir'] || process.env.DSH_EGM_DIR
    if (!dshEgmDir) {
      console.error('usage: apply-dsh-egm-compat.mjs --dsh-egm-dir <path> [--backup-dir <path>] [--check]')
      process.exit(2)
    }
    const result = await applyDshEgmCompat({
      dshEgmDir,
      backupDir: args['backup-dir'],
      dryRun: Boolean(args.dryRun || args.check),
    })
    console.log(JSON.stringify(result, null, 2))
  } catch (error) {
    console.error(`dsh-egm compatibility failed: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
}
