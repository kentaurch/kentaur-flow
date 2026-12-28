/**
 * Isolation test: fresh-context `egm_reviewer` Goldfish children stay strictly
 * read-only and cannot see or invoke any session_bridge_* tool.
 *
 * The allowlist lives in the external dsh-egm package (not bundled here).
 * When DSH_EGM_DIR points to an installed dsh-egm package, this test imports
 * its real `isAllowed` export and proves the bridge tools are denied.
 */

import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, it } from 'node:test'

import { TOOL_NAMES } from '../tools.js'
import { FLOW_GRAPH_TOOL_NAMES } from '../../flow-graph/index.js'

const dshEgmDir = process.env.DSH_EGM_DIR
const reviewerToolsPath = dshEgmDir ? path.join(dshEgmDir, 'adapters', 'dsh', 'reviewer-tools.js') : null
const reviewerTools = reviewerToolsPath !== null && existsSync(reviewerToolsPath)
  ? await import(pathToFileURL(reviewerToolsPath).href)
  : null

describe('egm_reviewer tool isolation', { skip: reviewerTools === null ? 'Set DSH_EGM_DIR to an installed dsh-egm package to run this external-dependency check' : false }, () => {
  const { ALLOWED_TOOLS, isAllowed } = reviewerTools ?? {}
  it('isAllowed denies every session_bridge_* tool', () => {
    for (const name of [...TOOL_NAMES, ...FLOW_GRAPH_TOOL_NAMES]) {
      assert.equal(isAllowed(name), false, `${name} must stay invisible to Goldfish reviewers`)
    }
    assert.equal(isAllowed('session_bridge_send'), false)
    assert.equal(isAllowed('session_bridge_list'), false)
    assert.equal(isAllowed('session_bridge_wait'), false)
    assert.equal(isAllowed('session_bridge_read_tail'), false)
  })

  it('the reviewer allowlist itself matches no session_bridge pattern', () => {
    for (const pattern of ALLOWED_TOOLS) {
      for (const name of TOOL_NAMES) {
        assert.equal(pattern.test(name), false, `${String(pattern)} must not match ${name}`)
      }
    }
  })

  it('the allowlist still admits its read-only tools (guard unchanged)', () => {
    assert.equal(isAllowed('read'), true)
    assert.equal(isAllowed('grep'), true)
    assert.equal(isAllowed('ops_read_pdf'), true)
    assert.equal(isAllowed('write'), false)
    assert.equal(isAllowed('bash'), false)
  })
})
