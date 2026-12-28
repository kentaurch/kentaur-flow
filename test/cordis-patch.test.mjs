import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, it } from 'node:test'

import {
  PATCH_PATH,
  PROMPTS_DIR,
  TEMPLATE_PATH,
  checkCordisPatch,
  renderCordisPatch,
} from '../scripts/build-cordis-patch.mjs'

const tempDirs = []
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

describe('generated cordis.patch.yml role prompts', () => {
  it('renders idempotently from prompts/*.md and matches the checked-in patch', async () => {
    const expected = await renderCordisPatch()
    const actual = await fs.readFile(PATCH_PATH, 'utf8')
    assert.equal(actual, expected)
    assert.equal((await renderCordisPatch()), expected, 'rendering must be idempotent')
    assert.deepEqual(await checkCordisPatch(), { ok: true, reason: null })

    const template = await fs.readFile(TEMPLATE_PATH, 'utf8')
    const placeholders = [...template.matchAll(/\{\{PROMPT:([a-z0-9-]+)\}\}/g)].map((m) => m[1])
    assert.deepEqual(placeholders.sort(), [
      'custodian', 'cybersecurity', 'deep-scan-editor', 'designer', 'egm', 'kflow', 'orchestrator', 'research', 'teaching', 'tester', 'wide-scan-editor',
    ])
    for (const preset of placeholders) {
      const prompt = await fs.readFile(path.join(PROMPTS_DIR, `${preset}.md`), 'utf8')
      assert.ok(prompt.trim().length > 100, `${preset} prompt must be non-empty`)
      assert.ok(actual.includes(prompt.trim().split('\n')[0]), `${preset} prompt content missing from generated patch`)
    }
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-cordis-'))
    tempDirs.push(dir)
    const stale = path.join(dir, 'cordis.patch.yml')
    await fs.writeFile(stale, `${actual}\n# stale\n`)
    const check = await checkCordisPatch({ patchPath: stale })
    assert.equal(check.ok, false)
    assert.match(check.reason, /out of date/)
  })
})
