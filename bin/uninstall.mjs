#!/usr/bin/env node
/**
 * Uninstaller for dsh-kentaur-flow.
 * Removes only the package entries, links, copied skills, wrapper and blank
 * rulebook files recorded by the installer manifest. Never deletes workspaces,
 * sessions, unrelated skills, or existing rulebook files.
 */

import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  MANIFEST_NAME,
  PACKAGE_NAME,
  chownTree,
  copyDirectory,
  copyFileWithMode,
  exists,
  parseArgs,
  readJson,
  sha256File,
  writeJson,
} from './install-utils.mjs'

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const dshHome = path.resolve(args['dsh-home'] || process.env.DSH_HOME || path.join(os.homedir(), '.dsh'))
  const manifestPath = path.join(dshHome, MANIFEST_NAME)
  if (!(await exists(manifestPath))) {
    throw new Error(`${PACKAGE_NAME} is not installed (manifest missing at ${manifestPath})`)
  }
  const manifest = await readJson(manifestPath)
  if (manifest.package !== PACKAGE_NAME) throw new Error(`manifest package mismatch: ${String(manifest.package)}`)
  const profileDir = manifest.profileDir || path.join(dshHome, 'profiles', manifest.profile || args.profile || 'web')
  const profileOwnerStat = await fs.stat(profileDir)
  const profileOwner = { uid: profileOwnerStat.uid, gid: profileOwnerStat.gid }
  const dshHomeStat = await fs.stat(dshHome)
  const dshOwner = { uid: dshHomeStat.uid, gid: dshHomeStat.gid }
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, 'Z')
  const backupsRoot = path.join(dshHome, 'backups')
  await fs.mkdir(backupsRoot, { recursive: true, mode: 0o700 })
  await chownTree(backupsRoot, dshOwner)
  const backupDir = path.join(backupsRoot, `kentaur-flow-uninstall-${stamp}`)
  await fs.mkdir(backupDir, { recursive: true, mode: 0o700 })
  await chownTree(backupDir, dshOwner)

  // 1. Profile package.json dependency + bundle entry.
  const packageJsonPath = path.join(profileDir, 'package.json')
  if (await exists(packageJsonPath)) {
    await fs.copyFile(packageJsonPath, path.join(backupDir, 'package.json'))
    await fs.chmod(path.join(backupDir, 'package.json'), 0o600)
    const profilePackage = await readJson(packageJsonPath)
    if (profilePackage.dependencies && Object.prototype.hasOwnProperty.call(profilePackage.dependencies, PACKAGE_NAME)) {
      delete profilePackage.dependencies[PACKAGE_NAME]
    }
    const bundles = profilePackage.dsh?.profile?.bundles
    if (Array.isArray(bundles)) {
      let filtered = bundles.filter((name) => name !== PACKAGE_NAME)
      if (manifest.aiStudio?.bundleAdded) filtered = filtered.filter((name) => name !== 'dsh-ai-studio')
      profilePackage.dsh.profile.bundles = filtered
    }
    if (manifest.aiStudio) {
      const deps = profilePackage.dependencies ?? {}
      if (manifest.aiStudio.dependencyAdded) {
        delete deps['dsh-ai-studio']
      } else if (manifest.aiStudio.previousDependency !== null && manifest.aiStudio.previousDependency !== undefined) {
        deps['dsh-ai-studio'] = manifest.aiStudio.previousDependency
      }
      profilePackage.dependencies = deps
    }
    await writeJson(packageJsonPath, profilePackage)
    await chownTree(packageJsonPath, profileOwner)
  }

  // 2. Profile node_modules link.
  const linkPath = manifest.profileState?.nodeModulesLink || path.join(profileDir, 'node_modules', PACKAGE_NAME)
  if (await exists(linkPath)) {
    const stat = await fs.lstat(linkPath)
    if (stat.isSymbolicLink()) {
      await fs.unlink(linkPath)
    } else {
      console.warn(`warning: leaving non-symlink installation at ${linkPath}`)
    }
  }

  // 2b. Optional dsh-ai-studio profile link added by --ai-studio-dir.
  if (manifest.aiStudio?.nodeModulesLink) {
    const link = manifest.aiStudio.nodeModulesLink
    if (await exists(link)) {
      const stat = await fs.lstat(link)
      if (stat.isSymbolicLink()) {
        await fs.unlink(link)
        if (manifest.aiStudio.previousLinkTarget) {
          await fs.symlink(manifest.aiStudio.previousLinkTarget, link)
          await chownTree(link, profileOwner)
        }
      } else {
        console.warn(`warning: leaving non-symlink dsh-ai-studio installation at ${link}`)
      }
    }
  }

  // 3. Skills: restore pre-install backup or remove only the installed copies.
  for (const [name, info] of Object.entries(manifest.skills ?? {})) {
    const target = info?.path || path.join(dshHome, 'skills', name)
    if (!(await exists(target))) continue
    if (info?.backup && await exists(info.backup)) {
      await copyDirectory(info.backup, target, dshOwner)
    } else {
      await fs.rm(target, { recursive: true, force: true })
    }
  }
  if (manifest.skillsDirCreated) {
    const dir = path.join(dshHome, 'skills')
    try {
      const remaining = await fs.readdir(dir)
      if (remaining.length === 0) await fs.rmdir(dir)
    } catch {
      // leave non-empty or missing directory
    }
  }

  // 4. Rulebook files created by installer (never remove pre-existing files).
  for (const file of manifest.rulebook?.createdFiles ?? []) {
    await fs.rm(file, { force: true })
  }
  if (manifest.rulebook?.createdDir) {
    const dir = path.join(dshHome, 'rulebook')
    try {
      const remaining = await fs.readdir(dir)
      if (remaining.length === 0) await fs.rmdir(dir)
    } catch {
      // leave non-empty or missing directory
    }
  }
  if (manifest.qaEvidence?.createdDir) {
    const dir = path.join(dshHome, 'qa-evidence')
    try {
      const remaining = await fs.readdir(dir)
      if (remaining.length === 0) await fs.rmdir(dir)
    } catch {
      // leave non-empty or missing directory
    }
  }

  // 5. Graphify wrapper: remove/restore only when current file matches installed hash.
  if (manifest.graphifyWrapper?.path) {
    const target = manifest.graphifyWrapper.path
    if (await exists(target)) {
      const same = (await sha256File(target)) === manifest.graphifyWrapper.sha256
      if (same) {
        if (manifest.graphifyWrapper.backup && await exists(manifest.graphifyWrapper.backup)) {
          const ownerStat = await fs.stat(target)
          await copyFileWithMode(manifest.graphifyWrapper.backup, target, ownerStat.mode & 0o777, { uid: ownerStat.uid, gid: ownerStat.gid })
        } else {
          await fs.rm(target, { force: true })
        }
      } else {
        console.warn(`warning: leaving modified graphify wrapper at ${target}`)
      }
    }
  }

  // 6. dsh-egm compatibility patch: restore only when this install changed it.
  if (manifest.dshEgmCompat?.changed && manifest.dshEgmCompat.backup && await exists(manifest.dshEgmCompat.backup)) {
    const file = manifest.dshEgmCompat.file
    const stat = await fs.stat(file)
    await copyFileWithMode(manifest.dshEgmCompat.backup, file, stat.mode & 0o777, { uid: stat.uid, gid: stat.gid })
  }

  await fs.rm(manifestPath, { force: true })
  console.log(`${PACKAGE_NAME} uninstalled from ${profileDir}`)
  console.log(`uninstall backup: ${backupDir}`)
}

main().catch((error) => {
  console.error(`uninstall failed: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
