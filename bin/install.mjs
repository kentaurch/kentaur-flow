#!/usr/bin/env node
/**
 * Installer for the DSH Kentaur Flow bundle (`dsh-kentaur-flow`).
 *
 * This installer is intentionally profile-file based so it works offline and
 * does not require downloading packages or credentials:
 *   - records the package as a local `link:` dependency and a DSH profile bundle
 *   - links the package into the profile's node_modules
 *   - copies the ten Kentaur Flow skills into <DSH_HOME>/skills
 *   - seeds blank rulebook templates only when absent
 *   - optionally links a local dsh-ai-studio checkout into the same profile
 *   - optionally installs the legacy code-only Graphify wrapper when requested
 *   - optionally applies the idempotent dsh-egm compatibility patch
 *
 * It never reads credentials, network state, or live sessions.
 */

import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { applyDshEgmCompat } from '../compat/apply-dsh-egm-compat.mjs'
import {
  MANIFEST_NAME,
  PACKAGE_NAME,
  backupTarget,
  chownTree,
  copyDirectory,
  copyFileWithMode,
  exists,
  parseArgs,
  readJson,
  resolveDshEgmDir,
  sha256File,
  writeJson,
} from './install-utils.mjs'

const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url))

function usage() {
  console.error(
    'usage: node bin/install.mjs [--dsh-home <path>] [--profile <name>] [--package-dir <path>] '
    + '[--ai-studio-dir <path>] [--graphify-bin-dir <path>] [--dsh-egm-dir <path>] '
    + '[--skip-profile] [--skip-skills] [--skip-rulebook] [--skip-graphify] [--skip-compat]',
  )
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const dshHome = path.resolve(args['dsh-home'] || process.env.DSH_HOME || path.join(os.homedir(), '.dsh'))
  const profileName = typeof args.profile === 'string' ? args.profile : 'web'
  const packageDir = path.resolve(args['package-dir'] || PACKAGE_ROOT)
  const profileDir = path.join(dshHome, 'profiles', profileName)
  const manifestPath = path.join(dshHome, MANIFEST_NAME)
  if (await exists(manifestPath)) {
    throw new Error(`${PACKAGE_NAME} is already recorded as installed at ${manifestPath}; run bin/uninstall.mjs first`)
  }
  if (!(await exists(path.join(profileDir, 'package.json')))) {
    throw new Error(`DSH profile not found at ${profileDir}; initialize the profile first (e.g. dsh plugin --profile ${profileName} list)`)
  }

  const dshHomeStat = await fs.stat(dshHome)
  const profileOwner = { uid: dshHomeStat.uid, gid: dshHomeStat.gid }
  const packageInfo = await readJson(path.join(packageDir, 'package.json'))
  if (packageInfo.name !== PACKAGE_NAME) {
    throw new Error(`package at ${packageDir} is ${JSON.stringify(packageInfo.name)}, expected ${PACKAGE_NAME}`)
  }
  let aiStudioDir = null
  if (typeof args['ai-studio-dir'] === 'string' && args['ai-studio-dir'].trim() !== '') {
    aiStudioDir = await fs.realpath(path.resolve(args['ai-studio-dir']))
    const aiStudioInfo = await readJson(path.join(aiStudioDir, 'package.json'))
    if (aiStudioInfo.name !== 'dsh-ai-studio') {
      throw new Error(`package at ${aiStudioDir} is ${JSON.stringify(aiStudioInfo.name)}, expected dsh-ai-studio`)
    }
  }

  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, 'Z')
  const backupsRoot = path.join(dshHome, 'backups')
  await fs.mkdir(backupsRoot, { recursive: true, mode: 0o700 })
  await chownTree(backupsRoot, profileOwner)
  const backupDir = path.join(backupsRoot, `kentaur-flow-install-${stamp}`)
  await fs.mkdir(backupDir, { recursive: true, mode: 0o700 })
  await chownTree(backupDir, profileOwner)

  const manifest = {
    package: PACKAGE_NAME,
    version: packageInfo.version,
    installedAt: new Date().toISOString(),
    dshHome,
    profile: profileName,
    profileDir,
    packageDir,
    backupDir,
    profileState: { packageJsonBackup: null, nodeModulesLink: path.join(profileDir, 'node_modules', PACKAGE_NAME) },
    skillsDirCreated: false,
    skills: {},
    rulebook: { createdFiles: [], createdDir: false },
    qaEvidence: { createdDir: false },
    aiStudio: null,
    graphifyWrapper: null,
    dshEgmCompat: null,
  }

  // Preflight the optional dsh-egm compatibility patch before making changes.
  let dshEgmDir = null
  if (!args['skip-compat']) {
    dshEgmDir = await resolveDshEgmDir(typeof args['dsh-egm-dir'] === 'string' ? args['dsh-egm-dir'] : null, profileDir)
    if (dshEgmDir) {
      await applyDshEgmCompat({ dshEgmDir, dryRun: true })
    }
  }

  if (!args['skip-profile']) {
    const packageJsonPath = path.join(profileDir, 'package.json')
    manifest.profileState.packageJsonBackup = await backupTarget(packageJsonPath, backupDir, 'profile/package.json', profileOwner)
    const profilePackage = await readJson(packageJsonPath)
    profilePackage.dependencies = { ...(profilePackage.dependencies ?? {}), [PACKAGE_NAME]: `link:${packageDir}` }
    profilePackage.dsh = profilePackage.dsh ?? {}
    profilePackage.dsh.profile = profilePackage.dsh.profile ?? {}
    const bundles = Array.isArray(profilePackage.dsh.profile.bundles) ? [...profilePackage.dsh.profile.bundles] : []
    if (!bundles.includes(PACKAGE_NAME)) bundles.push(PACKAGE_NAME)
    let aiStudioState = null
    if (aiStudioDir !== null) {
      const previousDependency = Object.prototype.hasOwnProperty.call(profilePackage.dependencies, 'dsh-ai-studio')
        ? profilePackage.dependencies['dsh-ai-studio']
        : null
      profilePackage.dependencies['dsh-ai-studio'] = `link:${aiStudioDir}`
      const bundleAdded = !bundles.includes('dsh-ai-studio')
      if (bundleAdded) bundles.push('dsh-ai-studio')
      aiStudioState = {
        packageDir: aiStudioDir,
        nodeModulesLink: path.join(profileDir, 'node_modules', 'dsh-ai-studio'),
        dependencyAdded: previousDependency === null,
        previousDependency,
        bundleAdded,
        linkCreated: false,
        previousLinkTarget: null,
      }
    }
    profilePackage.dsh.profile.bundles = bundles
    if (aiStudioState !== null) {
      manifest.aiStudio = { ...aiStudioState, nodeModulesLink: path.join(profileDir, 'node_modules', 'dsh-ai-studio') }
    }
    await writeJson(packageJsonPath, profilePackage)
    await chownTree(packageJsonPath, profileOwner)

    const nodeModules = path.join(profileDir, 'node_modules')
    await fs.mkdir(nodeModules, { recursive: true })
    const linkPath = path.join(nodeModules, PACKAGE_NAME)
    if (await exists(linkPath)) {
      const stat = await fs.lstat(linkPath)
      if (!stat.isSymbolicLink()) {
        throw new Error(`refusing to replace non-symlink at ${linkPath}; move it aside before installing`)
      }
      await fs.unlink(linkPath)
    }
    const linkTarget = path.relative(nodeModules, packageDir)
    await fs.symlink(linkTarget, linkPath)
    await chownTree(linkPath, profileOwner)

    if (aiStudioDir !== null) {
      const aiLink = path.join(nodeModules, 'dsh-ai-studio')
      if (await exists(aiLink)) {
        const stat = await fs.lstat(aiLink)
        if (!stat.isSymbolicLink()) {
          throw new Error(`refusing to replace non-symlink at ${aiLink}; move it aside before installing`)
        }
        manifest.aiStudio.previousLinkTarget = await fs.readlink(aiLink)
        await fs.unlink(aiLink)
      } else {
        manifest.aiStudio.linkCreated = true
      }
      await fs.symlink(path.relative(nodeModules, aiStudioDir), aiLink)
      await chownTree(aiLink, profileOwner)
    }
  }

  if (!args['skip-skills']) {
    const skillsSrc = path.join(packageDir, 'skills')
    const skillsDest = path.join(dshHome, 'skills')
    if (!(await exists(skillsDest))) manifest.skillsDirCreated = true
    await fs.mkdir(skillsDest, { recursive: true })
    await chownTree(skillsDest, profileOwner)
    for (const entry of (await fs.readdir(skillsSrc, { withFileTypes: true })).filter((item) => item.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
      const source = path.join(skillsSrc, entry.name)
      const target = path.join(skillsDest, entry.name)
      let backup = null
      if (await exists(target)) backup = await backupTarget(target, backupDir, path.join('skills', entry.name), profileOwner)
      await copyDirectory(source, target, profileOwner)
      manifest.skills[entry.name] = { path: target, backup }
    }
  }

  if (!args['skip-rulebook']) {
    const rulebookDir = path.join(dshHome, 'rulebook')
    if (!(await exists(rulebookDir))) {
      await fs.mkdir(rulebookDir, { recursive: true, mode: 0o700 })
      await fs.chmod(rulebookDir, 0o700)
      await chownTree(rulebookDir, profileOwner)
      manifest.rulebook.createdDir = true
    }
    for (const name of ['taste.md', 'agent-rules.md']) {
      const source = path.join(packageDir, 'rulebook', name)
      const target = path.join(rulebookDir, name)
      if (!(await exists(target))) {
        await copyFileWithMode(source, target, 0o600, profileOwner)
        manifest.rulebook.createdFiles.push(target)
      }
    }
    const evidenceDir = path.join(dshHome, 'qa-evidence')
    if (!(await exists(evidenceDir))) {
      await fs.mkdir(evidenceDir, { recursive: true, mode: 0o700 })
      await fs.chmod(evidenceDir, 0o700)
      await chownTree(evidenceDir, profileOwner)
      manifest.qaEvidence.createdDir = true
    }
  }

  if (!args['skip-graphify'] && typeof args['graphify-bin-dir'] === 'string') {
    const binDir = path.resolve(args['graphify-bin-dir'])
    const target = path.join(binDir, 'graphify')
    const source = path.join(packageDir, 'bin', 'graphify-code-only')
    let backup = null
    if (await exists(target)) backup = await backupTarget(target, backupDir, 'graphify-wrapper/graphify', profileOwner)
    const owner = binDir === path.join(dshHome, 'bin') || binDir.startsWith(`${dshHome}${path.sep}`)
      ? profileOwner
      : { uid: typeof process.getuid === 'function' ? process.getuid() : profileOwner.uid, gid: typeof process.getgid === 'function' ? process.getgid() : profileOwner.gid }
    await copyFileWithMode(source, target, 0o755, owner)
    manifest.graphifyWrapper = { path: target, backup, sha256: await sha256File(target) }
  }

  if (!args['skip-compat']) {
    if (dshEgmDir) {
      const result = await applyDshEgmCompat({ dshEgmDir, backupDir: path.join(backupDir, 'dsh-egm') })
      manifest.dshEgmCompat = { dshEgmDir, ...result }
    } else {
      manifest.dshEgmCompat = { dshEgmDir: null, skipped: true, reason: 'dsh-egm not installed in this profile' }
    }
  }

  await writeJson(manifestPath, manifest)
  await chmodManifest(manifestPath)
  await chownTree(manifestPath, profileOwner)

  console.log(`${PACKAGE_NAME} ${packageInfo.version} installed into ${profileDir}`)
  console.log(`backup: ${backupDir}`)
  console.log(`manifest: ${manifestPath}`)
  if (manifest.aiStudio) console.log(`dsh-ai-studio linked from ${manifest.aiStudio.packageDir}`)
  if (manifest.dshEgmCompat?.skipped) {
    console.log('dsh-egm compatibility patch skipped: dsh-egm is an optional external dependency not present in this profile')
  } else if (manifest.dshEgmCompat?.alreadyCompatible) {
    console.log('dsh-egm compatibility patch already present (idempotent no-op)')
  } else if (manifest.dshEgmCompat?.changed) {
    console.log('dsh-egm compatibility patch applied')
  }
}

async function chmodManifest(file) {
  await fs.chmod(file, 0o600)
}

main().catch((error) => {
  console.error(`install failed: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
