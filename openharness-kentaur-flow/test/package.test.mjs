import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

describe('openharness-kentaur-flow package', () => {
  it('declares metadata, installer, MCP wrapper and entry skill', async () => {
    const pkg = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'))
    assert.equal(pkg.name, 'openharness-kentaur-flow')
    assert.equal(pkg.license, 'MIT')
    assert.equal(pkg.bin['openharness-kentaur-flow-install'], './bin/install.mjs')
    const skill = await readFile(path.join(dir, 'skills', 'kentaur-flow', 'SKILL.md'), 'utf8')
    assert.match(skill, /^---\nname: kentaur-flow/)
    assert.match(skill, /OHR/)
    const mcp = await readFile(path.join(dir, 'mcp', 'server.mjs'), 'utf8')
    assert.match(mcp, /runFlowMcpServer/)
    const readme = await readFile(path.join(dir, 'README.md'), 'utf8')
    assert.match(readme, /NOT VERIFIED/)
  })
})
