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

function upstreamSource() {
  return [
    "import { apply as applyReviewerTools } from './reviewer-tools.js'",
    '',
    "export const name = 'dsh-egm-reviewer'",
    "export const inject = ['tools', 'subagents', 'agents']",
    '',
    "const REVIEWER_PRESET = 'egm-reviewer'",
    '',
    'function reviewerSupportError(ctx) {',
    "  if (!ctx.subagents.list().includes('spawn')) {",
    '    return \'no in-process "spawn" subagent provider is composed\'',
    '  }',
    "  if (ctx.get('agentPresets') === undefined) {",
    "    return 'the agent-presets service is not composed, so the read-only egm-reviewer preset cannot be selected'",
    '  }',
    '  return undefined',
    '}',
    '',
    'export function apply(ctx) {',
    "  const presets = ctx.get('agentPresets')",
    '  const reviewers = new Set()',
    "  ctx.effect(() => ctx.on('agent/created', ({ agent }) => {",
    '    if (presets === undefined) return',
    '    try {',
    "      if (agent.session?.header?.origin !== 'subagent') return",
    '      if (presets.composedPreset(agent.ctx) !== REVIEWER_PRESET) return',
    '      applyReviewerTools(agent.ctx)',
    '    } catch (error) {',
    '      throw new Error(`egm_reviewer isolation failed: ${error instanceof Error ? error.message : String(error)}`, { cause: error })',
    '    }',
    '  }))',
    '  const definition = {',
    "    name: 'egm_reviewer',",
    "    description: 'The child runs in the read-only `egm-reviewer` agent preset: it can read and search files but cannot write, edit, run commands, ask the user, read this conversation, or delegate. '",
    '    execute: async (args, exec) => {',
    '      const supportError = reviewerSupportError(ctx)',
    '      if (supportError !== undefined) throw new Error(`egm_reviewer unavailable: ${supportError}`)',
    '      const parent = exec.agent',
    "      if (parent === undefined) throw new Error('egm_reviewer requires a calling agent')",
    "      const declared = await ctx.get('agentPresets').list()",
    '      const preset = declared.find((preset) => preset.id === REVIEWER_PRESET)',
    '      if (preset === undefined) {',
    '        throw new Error(`egm_reviewer unavailable: the "${REVIEWER_PRESET}" agent preset is not installed; reinstall dsh-egm`)',
    '      }',
    '      if (preset.broken !== undefined) throw new Error(`egm_reviewer unavailable: the reviewer preset is broken: ${String(preset.broken)}`)',
    "      if (typeof args.prompt !== 'string' || args.prompt.trim() === '') {",
    "        throw new Error('egm_reviewer requires a non-empty prompt')",
    '      }',
    '      const activation = await ctx.subagents.startActivation({',
    "        provider: 'spawn',",
    "        label: typeof args.description === 'string' && args.description.trim() !== '' ? args.description : 'EGM Goldfish reviewer',",
    '        request: {',
    "          prompt: [{ type: 'text', text: args.prompt }],",
    '          parent,',
    '          agentPreset: REVIEWER_PRESET,',
    '          // Depth 1 admits this child and forbids it from delegating further.',
    '          maxDepth: 1,',
    '        },',
    '        signal: exec.signal,',
    "        delivery: 'parent',",
    '      })',
    '      reviewers.add(activation.childId)',
    "      return { kind: 'activation', subagentId: activation.childId }",
    '    },',
    '  }',
    '  ctx.effect(() => ctx.tools.register(definition))',
    '}',
    '',
  ].join('\n')
}

async function fixture(source = upstreamSource()) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'kentaur-flow-compat-'))
  tempDirs.push(root)
  const egm = path.join(root, 'dsh-egm')
  const file = path.join(egm, 'adapters', 'dsh', 'reviewer-host.js')
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, source)
  return { root, egm, file }
}

describe('dsh-egm compatibility patch', () => {
  it('applies API, no-child-preset and reviewer-guard edits once, backs up, and is idempotent', async () => {
    const { root, egm, file } = await fixture()
    const backupDir = path.join(root, 'backups')
    const first = await applyDshEgmCompat({ dshEgmDir: egm, backupDir })
    assert.equal(first.changed, true)
    assert.equal(first.alreadyCompatible, false)
    assert.ok(first.backup)
    const updated = await fs.readFile(file, 'utf8')
    assert.ok(updated.includes("ctx.subagents.getProvider('spawn') === undefined"))
    assert.ok(updated.includes('const REVIEWER_LABEL_PREFIX ='))
    assert.ok(updated.includes('function isReviewerChild(agent)'))
    assert.ok(updated.includes('const REVIEWER_PERSONA ='))
    assert.ok(updated.includes('agent.ctx.systemPrompt'))
    assert.ok(updated.includes("import { apply as applyReviewerTools, isAllowed } from './reviewer-tools.js'"))
    assert.ok(updated.includes('function restrictReviewerTools(agent)'))
    assert.ok(updated.includes('tools.schemas(agent)'))
    assert.ok(updated.includes('restrictReviewerTools(agent)'))
    assert.ok(updated.includes('applyReviewerTools(agent.ctx)'))
    assert.equal(updated.includes('REVIEWER_PRESET'), false)
    assert.equal(updated.includes('agentPresets'), false)
    assert.equal(updated.includes('agentPreset:'), false)
    assert.equal(updated.includes('request: {'), false)
    assert.ok(updated.includes('label: `'))
    assert.ok(updated.includes('REVIEWER_LABEL_PREFIX}'))
    assert.ok(updated.includes('fresh read-only child agent'))
    const backup = await fs.readFile(first.backup, 'utf8')
    assert.ok(backup.includes("ctx.subagents.list().includes('spawn')"))

    const second = await applyDshEgmCompat({ dshEgmDir: egm, backupDir })
    assert.equal(second.changed, false)
    assert.equal(second.alreadyCompatible, true)
    assert.equal(await fs.readFile(file, 'utf8'), updated)
  })

  it('also upgrades a previously API-patched file that still used a child preset', async () => {
    let source = upstreamSource()
    source = source
      .replace("if (!ctx.subagents.list().includes('spawn')) {", "if (ctx.subagents.getProvider('spawn') === undefined) {")
      .replace(`        request: {
          prompt: [{ type: 'text', text: args.prompt }],
          parent,
          agentPreset: REVIEWER_PRESET,
          // Depth 1 admits this child and forbids it from delegating further.
          maxDepth: 1,
        },`, `        prompt: [{ type: 'text', text: args.prompt }],
        parent,
        agentPreset: REVIEWER_PRESET,
        // Depth 1 admits this child and forbids it from delegating further.
        maxDepth: 1,`)
    const { root, egm, file } = await fixture(source)
    const result = await applyDshEgmCompat({ dshEgmDir: egm, backupDir: path.join(root, 'backups') })
    assert.equal(result.changed, true)
    const updated = await fs.readFile(file, 'utf8')
    assert.equal(updated.includes('REVIEWER_PRESET'), false)
    assert.equal(updated.includes('agentPreset:'), false)
    assert.ok(updated.includes('isReviewerChild(agent)'))
  })

  it('upgrades a previous no-preset patch with scoped inherited-tool hiding', async () => {
    const first = await (async () => {
      const { root, egm, file } = await fixture()
      const result = await applyDshEgmCompat({ dshEgmDir: egm, backupDir: path.join(root, 'backups') })
      assert.equal(result.changed, true)
      const full = await fs.readFile(file, 'utf8')
      // Simulate the earlier no-preset patch: old import, no scoped helper, listener calling applyReviewerTools directly.
      const oldStyle = full
        .replace("import { apply as applyReviewerTools, isAllowed } from './reviewer-tools.js'", "import { apply as applyReviewerTools } from './reviewer-tools.js'")
        .replace(/function restrictReviewerTools\(agent\) \{[\s\S]*?\n\}\n\n/, '')
        .replace('      restrictReviewerTools(agent)\n    } catch (error) {', '      applyReviewerTools(agent.ctx)\n    } catch (error) {')
      await fs.writeFile(file, oldStyle)
      const upgraded = await applyDshEgmCompat({ dshEgmDir: egm, backupDir: path.join(root, 'backups2') })
      assert.equal(upgraded.changed, true)
      const updated = await fs.readFile(file, 'utf8')
      assert.ok(updated.includes("import { apply as applyReviewerTools, isAllowed } from './reviewer-tools.js'"))
      assert.ok(updated.includes('function restrictReviewerTools(agent)'))
      assert.ok(updated.includes('tools.schemas(agent)'))
      assert.ok(updated.includes('restrictReviewerTools(agent)'))
      return updated
    })()
    assert.ok(first.includes('egm_reviewer scoped tool restriction'))
  })

  it('refuses an unexpected upstream layout without writing', async () => {
    const { root, egm, file } = await fixture('export function apply() {}\n')
    await assert.rejects(
      applyDshEgmCompat({ dshEgmDir: egm, backupDir: path.join(root, 'backups') }),
      /unsupported dsh-egm reviewer-host/,
    )
    assert.equal(await fs.readFile(file, 'utf8'), 'export function apply() {}\n')
  })
})
