import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

export const PACKAGE_NAME = 'dsh-kentaur-flow'
export const MANIFEST_NAME = '.kentaur-flow-install.json'

export function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (!arg.startsWith('--')) throw new Error(`unexpected argument: ${arg}`)
    const key = arg.slice(2)
    const next = argv[i + 1]
    if (next !== undefined && !next.startsWith('--')) {
      args[key] = next
      i += 1
    } else {
      args[key] = true
    }
  }
  return args
}

export function sha256Buffer(value) {
  return createHash('sha256').update(value).digest('hex')
}

export async function sha256File(file) {
  return sha256Buffer(await fs.readFile(file))
}

export async function exists(file) {
  try {
    await fs.lstat(file)
    return true
  } catch {
    return false
  }
}

export async function readJson(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'))
}

export async function writeJson(file, value) {
  await fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`)
}

export async function chownTree(target, owner) {
  if (!owner || typeof process.getuid !== 'function' || process.getuid() !== 0) return
  const stat = await fs.lstat(target)
  if (stat.isSymbolicLink()) {
    await fs.lchown(target, owner.uid, owner.gid)
    return
  }
  if (stat.uid !== owner.uid || stat.gid !== owner.gid) await fs.chown(target, owner.uid, owner.gid)
  if (stat.isDirectory()) {
    for (const entry of await fs.readdir(target)) {
      await chownTree(path.join(target, entry), owner)
    }
  }
}

export async function copyFileWithMode(source, target, mode, owner) {
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.copyFile(source, target)
  if (mode !== undefined) await fs.chmod(target, mode)
  if (owner) await chownTree(target, owner)
}

export async function backupTarget(source, backupDir, relativeName, owner) {
  await fs.mkdir(backupDir, { recursive: true, mode: 0o700 })
  await fs.chmod(backupDir, 0o700)
  if (owner) await chownTree(backupDir, owner)
  const target = path.join(backupDir, relativeName)
  await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 })
  await fs.cp(source, target, { recursive: true, preserveTimestamps: true })
  await chmodPrivate(target)
  if (owner) await chownTree(target, owner)
  return target
}

async function chmodPrivate(target) {
  const stat = await fs.lstat(target)
  if (stat.isSymbolicLink()) return
  if (stat.isDirectory()) {
    await fs.chmod(target, 0o700)
    for (const entry of await fs.readdir(target)) {
      await chmodPrivate(path.join(target, entry))
    }
  } else {
    await fs.chmod(target, 0o600)
  }
}

export async function copyDirectory(source, target, owner) {
  await fs.rm(target, { recursive: true, force: true })
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.cp(source, target, { recursive: true, preserveTimestamps: true })
  if (owner) await chownTree(target, owner)
}

export async function resolveDshEgmDir(explicit, profileDir) {
  if (typeof explicit === 'string' && explicit.trim() !== '') return explicit
  const linked = path.join(profileDir, 'node_modules', 'dsh-egm')
  if (!(await exists(linked))) return null
  try {
    return await fs.realpath(linked)
  } catch {
    return null
  }
}

export function packageRootFrom(importMetaUrl) {
  return path.resolve(path.dirname(new URL(importMetaUrl).pathname), '..')
}
