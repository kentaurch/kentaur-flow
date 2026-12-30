import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ROLE_CHARACTERS } from '../scripts/ai-character-art.mjs'
import { checkAiModelFlow } from '../scripts/generate-ai-model-flow.mjs'

describe('generated documentation visuals', () => {
  it('ships eleven original role characters and a fresh generated README/dashboard set', async () => {
    assert.equal(Object.keys(ROLE_CHARACTERS).length, 11)
    for (const role of ['leader', 'coordinator', 'designer', 'deep-scan-editor', 'wide-scan-editor', 'pentester', 'qa-egm', 'tester', 'research', 'keeper', 'teaching']) {
      assert.ok(ROLE_CHARACTERS[role], `missing character artwork for ${role}`)
    }
    const { problems } = await checkAiModelFlow()
    assert.deepEqual(problems, [])
  })
})
