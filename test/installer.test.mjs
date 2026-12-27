import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, it } from 'node:test'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const tempDirs = []
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

describe('installer and uninstaller', () => {
  it('installs into a throwaway DSH_HOME and uninstalls cleanly', async () => {
    const home = await fs.mkdtemp(path.join(os.tmpdir(), 'kentaur-flow-install-test-'))
    tempDirs.push(home)
    const profileDir = path.join(home, 'profiles', 'web')
    await fs.mkdir(profileDir, { recursive: true })
    const initialPackage = {
      name: 'dsh-profile-web',
      private: true,
      dependencies: {},
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } },
    }
    await fs.writeFile(path.join(profileDir, 'package.json'), `${JSON.stringify(initialPackage, null, 2)}\n`)
    const env = { ...process.env, DSH_HOME: home }
    const install = spawnSync(process.execPath, [
      path.join(ROOT, 'bin', 'install.mjs'),
      '--profile', 'web',
      '--skip-compat',
    ], { env, encoding: 'utf8' })
    assert.equal(install.status, 0, install.stderr)

    const installedPackage = JSON.parse(await fs.readFile(path.join(profileDir, 'package.json'), 'utf8'))
    assert.equal(installedPackage.dependencies['dsh-kentaur-flow'], `link:${path.resolve(ROOT)}`)
    assert.ok(installedPackage.dsh.profile.bundles.includes('dsh-kentaur-flow'))
    const link = path.join(profileDir, 'node_modules', 'dsh-kentaur-flow')
    assert.equal((await fs.lstat(link)).isSymbolicLink(), true)
    assert.equal((await fs.stat(path.join(home, 'skills', 'dsh-reviewer', 'SKILL.md'))).isFile(), true)
    assert.equal((await fs.stat(path.join(home, 'rulebook', 'taste.md'))).isFile(), true)
    assert.equal((await fs.stat(path.join(home, 'bin', 'graphify'))).mode & 0o111, 0o111)
    assert.equal((await fs.stat(path.join(home, '.kentaur-flow-install.json'))).isFile(), true)

    const uninstall = spawnSync(process.execPath, [
      path.join(ROOT, 'bin', 'uninstall.mjs'),
      '--profile', 'web',
    ], { env, encoding: 'utf8' })
    assert.equal(uninstall.status, 0, uninstall.stderr)
    const finalPackage = JSON.parse(await fs.readFile(path.join(profileDir, 'package.json'), 'utf8'))
    assert.deepEqual(finalPackage, initialPackage)
    for (const removed of [
      link,
      path.join(home, 'skills'),
      path.join(home, 'rulebook'),
      path.join(home, 'qa-evidence'),
      path.join(home, 'bin', 'graphify'),
      path.join(home, '.kentaur-flow-install.json'),
    ]) {
      await assert.rejects(fs.access(removed), `${removed} should be removed`)
    }
  })
})
