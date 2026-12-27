import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { verifyPackage } from '../scripts/verify-package.mjs'

describe('dsh-kentaur-flow package', () => {
  it('passes the structural, secret and personal-path verification', async () => {
    const result = await verifyPackage()
    assert.deepEqual(result.problems, [])
    assert.ok(result.passes.length >= 15)
  })
})
