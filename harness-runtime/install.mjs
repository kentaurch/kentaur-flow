#!/usr/bin/env node
/**
 * Shared installer for Kentaur Flow harness packages.
 *
 * Copies the canonical repository skills plus the package's harness entry skill
 * into the harness's project skill directory. Dry-run and path confinement are
 * built in; nothing outside `--target` is written and existing symlinks are
 * refused.
 */

import { promises as fs } from 'node:fs'
import path from 'node:path'

async function copyTree(sourceDir, targetDir) {
  const entries = await fs.readdir(sourceDir, { withFileTypes: true })
  await fs.mkdir(targetDir, { recursive: true, mode: 0o755 })
  const files = []
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const source = path.join(sourceDir, entry.name)
    const target = path.join(targetDir, entry.name)
    if (entry.isDirectory()) {
      files.push(...await copyTree(source, target))
    } else if (entry.isFile()) {
      await fs.copyFile(source, target)
      files.push(target)
    }
  }
  return files
}

function parseArgs(argv) {
  const out = { target: process.cwd(), dryRun: false, help: false, skillsDir: '' }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--target' && argv[i + 1]) { out.target = argv[++i]; continue }
    if (arg === '--skills-dir' && argv[i + 1]) { out.skillsDir = argv[++i]; continue }
    if (arg === '--dry-run') { out.dryRun = true; continue }
    if (arg === '--help' || arg === '-h') { out.help = true; continue }
  }
  return out
}

async function assertSafeTarget(target) {
  const resolved = path.resolve(target)
  await fs.mkdir(resolved, { recursive: true })
  const real = await fs.realpath(resolved)
  return real
}

export async function installHarnessPackage({
  packageDir,
  packageName,
  harness,
  skillSubdir,
  mcpRelative = 'mcp/server.mjs',
  argv = process.argv.slice(2),
}) {
  const options = parseArgs(argv)
  const repoRoot = path.resolve(packageDir, '..')
  const canonicalSkills = path.join(repoRoot, 'skills')
  const entrySkill = path.join(packageDir, 'skills', 'kentaur-flow', 'SKILL.md')
  if (options.help) {
    console.log(`Usage: node ${packageName}/bin/install.mjs [--target <project-dir>] [--skills-dir <relative-dir>] [--dry-run]`)
    console.log(`Installs canonical Kentaur Flow skills into <target>/${skillSubdir} (override with --skills-dir) plus the ${harness} entry skill.`)
    return { installed: false, help: true }
  }
  const target = await assertSafeTarget(options.target)
  const relativeSkillDir = options.skillsDir || skillSubdir
  if (path.isAbsolute(relativeSkillDir) || relativeSkillDir.includes('..')) throw new Error('--skills-dir must be a relative path without ..')
  const destination = path.join(target, ...relativeSkillDir.split('/'))
  if (!destination.startsWith(target + path.sep)) throw new Error('skill target escapes --target')
  const skillNames = (await fs.readdir(canonicalSkills, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('dsh-'))
    .map((entry) => entry.name)
    .sort()
  if (options.dryRun) {
    console.log(JSON.stringify({ dryRun: true, harness, packageName, target, destination, skills: [...skillNames, 'kentaur-flow'] }, null, 2))
    return { installed: false, dryRun: true, destination, skills: skillNames }
  }
  const existing = await fs.lstat(destination).catch(() => null)
  if (existing?.isSymbolicLink()) throw new Error(`refusing to install through symlinked skill directory: ${destination}`)
  let count = 0
  for (const name of skillNames) {
    const files = await copyTree(path.join(canonicalSkills, name), path.join(destination, name))
    count += files.length
  }
  const entryDest = path.join(destination, 'kentaur-flow', 'SKILL.md')
  await fs.mkdir(path.dirname(entryDest), { recursive: true, mode: 0o755 })
  await fs.copyFile(entrySkill, entryDest)
  count += 1
  const mcpServer = path.resolve(packageDir, ...mcpRelative.split('/'))
  const displayTarget = target.startsWith(repoRoot + path.sep) ? target.slice(repoRoot.length + 1) : target
  console.log(JSON.stringify({
    installed: true,
    harness,
    packageName,
    target: displayTarget,
    destination: path.relative(target, destination).split(path.sep).join('/'),
    skills: [...skillNames, 'kentaur-flow'],
    filesCopied: count,
    mcp: { command: 'node', args: [mcpServer, '--workspace', target] },
  }, null, 2))
  return { installed: true, destination, skills: [...skillNames, 'kentaur-flow'], mcpServer, target }
}
