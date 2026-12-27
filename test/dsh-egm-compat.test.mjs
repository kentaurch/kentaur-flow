import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, it } from 'node:test'

import { applyDshEgmCompat } from '../compat/apply-dsh-egm-compat.mjs'

const tempDirs = []
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'kentaur-flow-compat-'))
  tempDirs.push(root)
  const egm = path.join(root, 'dsh-egm')
  const file = path.join(egm, 'adapters', 'dsh', 'reviewer-host.js')
  await fs.mkdir(path.dirname(file), { recursive: true })
  const source = [
    'function reviewerSupportError(ctx) {',
    "  if (!ctx.subagents.list().includes('spawn')) {",
    "    return 'no in-process spawn provider'",
    '  }',
    '}',
    'async function start(ctx, parent, args, exec) {',
    '  return ctx.subagents.startActivation({',
    '    provider: "spawn",',
    '    label: "reviewer",',
    '        request: {',
    "          prompt: [{ type: 'text', text: args.prompt }],",
    '          parent,',
    '          agentPreset: REVIEWER_PRESET,',
    '          // Depth 1 admits this child and forbids it from delegating further.',
    '          maxDepth: 1,',
    '        },',
    '    signal: exec.signal,',
    '    delivery: "parent",',
    '  })',
    '}',
    '',
  ].join('\n')
  await fs.writeFile(file, source)
  return { root, egm, file }
}

describe('dsh-egm compatibility patch', () => {
  it('applies both API compatibility edits once, backs up, and is idempotent', async () => {
    const { root, egm, file } = await fixture()
    const backupDir = path.join(root, 'backups')
    const first = await applyDshEgmCompat({ dshEgmDir: egm, backupDir })
    assert.equal(first.changed, true)
    assert.equal(first.alreadyCompatible, false)
    assert.ok(first.backup)
    const updated = await fs.readFile(file, 'utf8')
    assert.ok(updated.includes("ctx.subagents.getProvider('spawn') === undefined"))
    assert.ok(updated.includes("        prompt: [{ type: 'text', text: args.prompt }],\n        parent,\n        agentPreset: REVIEWER_PRESET,"))
    assert.equal(updated.includes('request: {'), false)
    const backup = await fs.readFile(first.backup, 'utf8')
    assert.ok(backup.includes("ctx.subagents.list().includes('spawn')"))

    const second = await applyDshEgmCompat({ dshEgmDir: egm, backupDir })
    assert.equal(second.changed, false)
    assert.equal(second.alreadyCompatible, true)
    assert.equal(await fs.readFile(file, 'utf8'), updated)
  })

  it('refuses an unexpected upstream layout without writing', async () => {
    const { root, egm, file } = await fixture()
    await fs.writeFile(file, 'export function apply() {}\n')
    await assert.rejects(
      applyDshEgmCompat({ dshEgmDir: egm, backupDir: path.join(root, 'backups') }),
      /unsupported dsh-egm reviewer-host/,
    )
    assert.equal(await fs.readFile(file, 'utf8'), 'export function apply() {}\n')
  })
})
