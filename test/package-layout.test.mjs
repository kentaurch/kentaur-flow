import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'

import { lintProject, typecheckProject } from '../opencode-kentaur-flow/scripts/check-source.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

function packFiles(cwd) {
  const result = spawnSync('npm', ['pack', '--dry-run', '--json'], { cwd, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr || result.stdout)
  const parsed = JSON.parse(result.stdout)
  const entry = Array.isArray(parsed) ? parsed[0] : Object.values(parsed)[0]
  return new Set((entry.files ?? []).map((file) => file.path))
}

describe('standalone package layout and source checks', () => {
  it('ships shared modules, prompts and generated outputs in the Flow package', () => {
    const files = packFiles(ROOT)
    for (const required of [
      'plugin/index.js',
      'plugin/guards.js',
      'plugin/tools-run.js',
      'flow-graph/engine.js',
      'session-bridge/tools.js',
      'session-bridge/bridge-context.js',
      'opencode-kentaur-flow/src/engine.js',
      'opencode-kentaur-flow/src/secret-patterns.js',
      'cordis.patch.yml',
      'cordis.patch.template.yml',
      'prompts/kflow.md',
      'scripts/skill-overrides/dsh-coordinator/references/bridge-protocol.md',
      'scripts/generate-opencode-skills.mjs',
      'scripts/build-cordis-patch.mjs',
      'scripts/verify-harness-matrix.mjs',
      'scripts/generate-ai-model-flow.mjs',
      'scripts/ai-character-art.mjs',
      'scripts/ai-visuals-utils.mjs',
      'scripts/interactive-dashboard.template.html',
      'docs/interactive.html',
      'docs/guides/dsh.md',
      'docs/data/harness-comparison.json',
      'docs/assets/charts/harness-comparison.svg',
      'docs/assets/charts/harness-comparison-light.svg',
      'docs/assets/charts/harness-comparison-dark.svg',
      'docs/assets/diagrams/ai-model-routing-flow-light.svg',
      'docs/assets/diagrams/ai-model-routing-flow-dark.svg',
      'docs/assets/diagrams/ai-agent-roles-flow-light.svg',
      'docs/assets/diagrams/ai-agent-roles-flow-dark.svg',
      'docs/assets/roles/leader-light.svg',
      'docs/assets/roles/leader-dark.svg',
      'docs/assets/logos/providers/mono/opencode.svg',
      'docs/assets/logos/providers/source/opencode.svg',
      'docs/assets/logos/mono/models/deepseek.svg',
      'docs/assets/logos/mono/harnesses/opencode.svg',
      'capabilities/agent-roles.json',
      'capabilities/recommended-providers.json',
      'docs/assets/logos/opencode.svg',
      'docs/assets/branding/kentaur-flow-mark-dark.svg',
    ]) {
      assert.equal(files.has(required), true, `Flow package missing ${required}`)
    }
  })

  it('ships all standalone OpenCode adapter modules, skills and checks', () => {
    const files = packFiles(path.join(ROOT, 'opencode-kentaur-flow'))
    for (const required of [
      'src/index.js',
      'src/engine.js',
      'src/rulebook.js',
      'src/secret-patterns.js',
      'skills/dsh-leader/SKILL.md',
      'skills/dsh-coordinator/references/bridge-protocol.md',
      'scripts/check-source.mjs',
      'scripts/lint.mjs',
      'scripts/typecheck.mjs',
      'package.json',
    ]) {
      assert.equal(files.has(required), true, `OpenCode package missing ${required}`)
    }
    assert.equal([...files].some((file) => file.includes('..')), false)
  })

  it('passes dependency-free lint and import/export type contracts', async () => {
    const lint = await lintProject(ROOT, {
      dirs: ['plugin', 'session-bridge', 'flow-graph', 'bin', 'scripts', 'test', 'opencode-kentaur-flow/src', 'opencode-kentaur-flow/scripts', 'opencode-kentaur-flow/test'],
    })
    assert.deepEqual(lint.problems, [])
    const rootTypes = await typecheckProject(ROOT, {
      dirs: ['plugin', 'session-bridge', 'flow-graph', 'bin', 'scripts', 'test', 'opencode-kentaur-flow/src', 'opencode-kentaur-flow/scripts', 'opencode-kentaur-flow/test'],
    })
    assert.deepEqual(rootTypes.problems, [])
    const opencodeRoot = path.join(ROOT, 'opencode-kentaur-flow')
    const ocTypes = await typecheckProject(opencodeRoot, { dirs: ['src', 'scripts', 'test'] })
    assert.deepEqual(ocTypes.problems, [])
  })
})
