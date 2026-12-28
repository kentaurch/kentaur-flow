import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, it } from 'node:test'

import {
  GENERATED_SKILLS_DIR,
  checkOpenCodeSkills,
  generateOpenCodeSkills,
} from '../scripts/generate-opencode-skills.mjs'

const tempDirs = []
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

async function snapshot(dir) {
  const out = new Map()
  const walk = async (current) => {
    for (const entry of await fs.readdir(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) await walk(full)
      else if (entry.isFile()) out.set(path.relative(dir, full).split(path.sep).join('/'), await fs.readFile(full, 'utf8'))
    }
  }
  await walk(dir)
  return out
}

describe('generated OpenCode skills', () => {
  it('is idempotent, detects drift, and matches the checked-in generated tree', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-skills-'))
    tempDirs.push(dir)
    const first = await generateOpenCodeSkills({ outputDir: dir })
    assert.equal(first.files, 37)
    const snap1 = await snapshot(dir)
    assert.equal(snap1.size, 37)
    const second = await generateOpenCodeSkills({ outputDir: dir })
    assert.equal(second.files, 37)
    const snap2 = await snapshot(dir)
    assert.deepEqual([...snap2.entries()], [...snap1.entries()])

    for (const [rel, text] of snap1) {
      assert.notEqual(text.includes('kentaur_kentaur_'), true, `${rel} has double tool prefix`)
      if (rel.endsWith('SKILL.md')) {
        assert.ok(text.startsWith('---\n'), `${rel} frontmatter missing`)
        assert.ok(text.includes('OpenCode adapter:'), `${rel} adapter note missing`)
      }
      if (rel === 'dsh-coordinator/references/bridge-protocol.md') {
        assert.ok(text.startsWith('> **OpenCode adapter:**'), 'bridge protocol override missing custom note')
      } else {
        assert.ok(text.includes('> **OpenCode adapter:**'), `${rel} adapter note missing`)
      }
    }
    const qa = snap1.get('dsh-qa-egm/SKILL.md')
    assert.match(qa, /kentaur_flow_qa_evidence_write reports/)
    const leader = snap1.get('dsh-leader/SKILL.md')
    assert.match(leader, /optional `expectedTitle`\/`expectedAgent`\/`expectedDirectory` guards/)
    assert.ok(leader.includes('kentaur_flow_graph_status'))
    assert.equal(/(?<!kentaur_)flow_graph_status/.test(leader), false)
    const keeper = snap1.get('dsh-keeper/SKILL.md')
    assert.match(keeper, /optional `expectedTitle`, `expectedAgent` and `expectedDirectory`/)

    const checkClean = await checkOpenCodeSkills({ outputDir: dir })
    assert.deepEqual(checkClean.problems, [])

    await fs.writeFile(path.join(dir, 'dsh-leader', 'SKILL.md'), `${snap1.get('dsh-leader/SKILL.md')}\nstale edit\n`)
    await fs.writeFile(path.join(dir, 'extra.md'), 'unexpected')
    const drift = await checkOpenCodeSkills({ outputDir: dir })
    assert.ok(drift.problems.some((p) => p.includes('stale generated skill file: dsh-leader/SKILL.md')))
    assert.ok(drift.problems.some((p) => p.includes('unexpected generated skill file: extra.md')))

    const actual = await checkOpenCodeSkills({ outputDir: GENERATED_SKILLS_DIR })
    assert.deepEqual(actual.problems, [])
  })
})
