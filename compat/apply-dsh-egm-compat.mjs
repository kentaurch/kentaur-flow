#!/usr/bin/env node
/**
 * Compatibility patch for a separately installed `dsh-egm` package (Apache-2.0).
 *
 * dsh-egm is an external dependency and is not bundled in dsh-kentaur-flow.
 * This script applies two small API-compatibility edits to its
 * `adapters/dsh/reviewer-host.js` so `egm_reviewer` works with the subagent API
 * shipped by DSH 0.2.2-rc.5:
 *   1. provider support check uses ctx.subagents.getProvider('spawn')
 *   2. activation fields (prompt/parent/agentPreset/maxDepth) are top-level
 *
 * The script is idempotent and backs up the original file before writing.
 * It never downloads, copies, or writes third-party source into this package.
 */

import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const OLD_LIST_CHECK = 'if (!ctx.subagents.list().includes(\'spawn\')) {'
const NEW_LIST_CHECK = 'if (ctx.subagents.getProvider(\'spawn\') === undefined) {'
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

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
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

  if (hasNewList && hasNewRequest && !hasOldList && !hasOldRequest) {
    return { changed: false, alreadyCompatible: true, file, backup: null }
  }
  if (!hasOldList || !hasOldRequest) {
    throw new Error(
      `unsupported dsh-egm reviewer-host.js layout at ${file}; expected both known compatibility hunks or an already patched file`,
    )
  }

  const updated = original.replace(OLD_LIST_CHECK, NEW_LIST_CHECK).replace(OLD_REQUEST_BLOCK, NEW_REQUEST_BLOCK)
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
