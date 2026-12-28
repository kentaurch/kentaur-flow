#!/usr/bin/env node
/**
 * Dependency-free source lint and import/export type-contract checks shared by
 * the dsh-kentaur-flow and opencode-kentaur-flow packages.
 *
 * `lintProject` runs `node --check` on every source file plus safety-hygiene
 * rules. `typecheckProject` statically verifies every relative import resolves
 * inside the package, every named import/export exists in the target module,
 * and package.json exports/bin targets exist. No network or external tools.
 */

import { spawnSync } from 'node:child_process'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { SECRET_PATTERN_RULES } from '../src/secret-patterns.js'

const BUILTINS = new Set([
  'assert', 'assert/strict', 'async_hooks', 'buffer', 'child_process', 'cluster', 'console', 'constants',
  'crypto', 'dgram', 'diagnostics_channel', 'dns', 'dns/promises', 'domain', 'events', 'fs', 'fs/promises',
  'http', 'http2', 'https', 'inspector', 'module', 'net', 'os', 'path', 'path/posix', 'path/win32',
  'perf_hooks', 'process', 'punycode', 'querystring', 'readline', 'readline/promises', 'repl', 'stream',
  'stream/consumers', 'stream/promises', 'stream/web', 'string_decoder', 'sys', 'timers', 'timers/promises',
  'tls', 'trace_events', 'tty', 'url', 'util', 'util/types', 'v8', 'vm', 'wasi', 'worker_threads', 'zlib',
  'test', 'node:test',
])

async function walk(dir, out = []) {
  let entries = []
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) await walk(full, out)
    else if (entry.isFile() && /\.(?:m?js)$/u.test(entry.name)) out.push(full)
  }
  return out
}

function rel(root, file) {
  return path.relative(root, file).split(path.sep).join('/')
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length
}

function stripCommentsAndStrings(code) {
  // Preserve line count while removing comment bodies so static rules do not
  // fire on documentation/examples. Regex literals are left in place.
  let out = ''
  let i = 0
  let state = 'code'
  let quote = ''
  while (i < code.length) {
    const ch = code[i]
    const next = code[i + 1]
    if (state === 'code') {
      if (ch === '/' && next === '/') {
        state = 'line'
        out += '  '
        i += 2
        continue
      }
      if (ch === '/' && next === '*') {
        state = 'block'
        out += '  '
        i += 2
        continue
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        state = 'string'
        quote = ch
        out += ch
        i += 1
        continue
      }
      out += ch
      i += 1
      continue
    }
    if (state === 'line') {
      if (ch === '\n') {
        state = 'code'
        out += '\n'
      } else {
        out += ' '
      }
      i += 1
      continue
    }
    if (state === 'block') {
      if (ch === '*' && next === '/') {
        state = 'code'
        out += '  '
        i += 2
      } else {
        out += ch === '\n' ? '\n' : ' '
        i += 1
      }
      continue
    }
    if (state === 'string') {
      if (ch === '\\') {
        out += code.slice(i, i + 2)
        i += 2
        continue
      }
      out += ch
      if (ch === quote) {
        state = 'code'
        quote = ''
      } else if (ch === '\n' && quote !== '`') {
        state = 'code'
        quote = ''
      }
      i += 1
    }
  }
  return out
}

function parseImports(code) {
  const clean = stripCommentsAndStrings(code)
  const imports = []
  // Anchor to statement start so import-like fixture strings inside tests are
  // never mistaken for real module graph edges.
  const patterns = [
    /^[ \t]*import\s+(?:type\s+)?((?:\*\s+as\s+[A-Za-z_$][\w$]*|\{[\s\S]*?\}|[A-Za-z_$][\w$]*(?:\s*,\s*\{[\s\S]*?\})?))\s+from\s+['"]([^'"]+)['"]/gmu,
    /^[ \t]*import\s+['"]([^'"]+)['"]/gmu,
    /^[ \t]*export\s+(?:\*(?:\s+as\s+[A-Za-z_$][\w$]*)?|\{[\s\S]*?\})\s+from\s+['"]([^'"]+)['"]/gmu,
  ]
  for (const match of clean.matchAll(patterns[0])) {
    const clause = match[1]
    const spec = match[2]
    const names = []
    const brace = /\{([\s\S]*?)\}/u.exec(clause)
    if (brace) {
      for (const part of brace[1].split(',')) {
        const token = part.trim()
        if (!token || token.startsWith('type ')) continue
        const imported = token.split(/\s+as\s+/u)[0].trim()
        if (/^[A-Za-z_$][\w$]*$/u.test(imported)) names.push(imported)
      }
    }
    if (/^[A-Za-z_$][\w$]*(?:\s*,|$)/u.test(clause) && !clause.startsWith('{') && !clause.startsWith('*')) names.push('default')
    imports.push({ spec, names, line: lineOf(clean, match.index ?? 0), clause })
  }
  for (const match of clean.matchAll(patterns[1])) {
    imports.push({ spec: match[1], names: [], line: lineOf(clean, match.index ?? 0), clause: '' })
  }
  for (const match of clean.matchAll(patterns[2])) {
    const clause = match[0]
    const spec = match[1]
    const names = []
    const brace = /\{([\s\S]*?)\}/u.exec(clause)
    if (brace) {
      for (const part of brace[1].split(',')) {
        const token = part.trim()
        if (!token || token.startsWith('type ')) continue
        const exportedName = token.split(/\s+as\s+/u)[0].trim()
        if (/^[A-Za-z_$][\w$]*$/u.test(exportedName)) names.push(exportedName)
      }
    }
    imports.push({ spec, names, line: lineOf(clean, match.index ?? 0), clause })
  }
  return imports
}

function parseExports(code) {
  const clean = stripCommentsAndStrings(code)
  const names = new Set()
  for (const match of clean.matchAll(/\bexport\s+(?:async\s+)?(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/gu)) {
    names.add(match[1])
  }
  if (/\bexport\s+default\b/u.test(clean)) names.add('default')
  for (const match of clean.matchAll(/\bexport\s*\{([\s\S]*?)\}(?:\s+from\s+['"]([^'"]+)['"])?/gu)) {
    if (match[2]) continue // re-export resolved through its source module
    for (const part of match[1].split(',')) {
      const token = part.trim().replace(/^type\s+/u, '')
      if (!token) continue
      const exported = token.split(/\s+as\s+/u).pop().trim()
      if (/^[A-Za-z_$][\w$]*$/u.test(exported)) names.add(exported)
    }
  }
  return names
}

async function resolveSpec(root, fromFile, spec) {
  if (spec.startsWith('node:')) return { builtin: true }
  if (BUILTINS.has(spec)) return { builtin: true }
  if (spec.startsWith('./') || spec.startsWith('../')) {
    const target = path.resolve(path.dirname(fromFile), spec)
    if (!target.startsWith(path.resolve(root))) return { error: 'relative import escapes package root' }
    const exists = await fs.stat(target).then((s) => s.isFile(), () => false)
    if (!exists) return { error: `missing target ${path.relative(root, target)}` }
    return { target }
  }
  return { error: `external package import ${JSON.stringify(spec)} is not allowed` }
}

function extractAllExports(text) {
  return parseExports(text)
}

export async function lintProject(root, options = {}) {
  const absRoot = path.resolve(root)
  const dirs = options.dirs ?? ['.']
  const files = []
  for (const dir of dirs) await walk(path.resolve(absRoot, dir), files)
  const unique = [...new Set(files)].sort()
  const problems = []
  let checks = 0
  for (const file of unique) {
    const label = rel(absRoot, file)
    const syntax = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
    checks += 1
    if (syntax.status !== 0) {
      problems.push(`${label}: syntax error: ${(syntax.stderr || syntax.stdout || '').trim().split('\n')[0]}`)
      continue
    }
    const text = await fs.readFile(file, 'utf8')
    const isChecker = label === 'scripts/check-source.mjs' || label === 'opencode-kentaur-flow/scripts/check-source.mjs'
    if (!isChecker && !label.includes('/test/') && !label.startsWith('test/') && label !== 'scripts/verify-package.mjs' && !label.startsWith('opencode-kentaur-flow/scripts/verify-package.mjs')) {
      const clean = stripCommentsAndStrings(text)
      if (/\beval\s*\(/u.test(clean)) problems.push(`${label}: eval() is forbidden`)
      if (/\bnew\s+Function\s*\(/u.test(clean)) problems.push(`${label}: new Function() is forbidden`)
      for (const rule of SECRET_PATTERN_RULES) {
        if (rule.pattern.test(text)) {
          problems.push(`${label}: secret-shaped literal (${rule.label})`)
          break
        }
      }
    }
  }
  return { files: unique.length, checks, problems }
}

export async function typecheckProject(root, options = {}) {
  const absRoot = path.resolve(root)
  const dirs = options.dirs ?? ['.']
  const files = []
  for (const dir of dirs) await walk(path.resolve(absRoot, dir), files)
  const unique = [...new Set(files)].sort()
  const problems = []
  const exportCache = new Map()
  const exportsOf = async (file, seen = new Set()) => {
    if (exportCache.has(file)) return exportCache.get(file)
    if (seen.has(file)) return new Set()
    seen.add(file)
    const text = await fs.readFile(file, 'utf8')
    const names = extractAllExports(text)
    const clean = stripCommentsAndStrings(text)
    // Explicit named re-exports are part of this module's public surface.
    for (const match of clean.matchAll(/^[ \t]*export\s*\{([\s\S]*?)\}\s*from\s+['"]([^'"]+)['"]/gmu)) {
      for (const part of match[1].split(',')) {
        const token = part.trim().replace(/^type\s+/u, '')
        if (!token) continue
        const exported = token.split(/\s+as\s+/u).pop().trim()
        if (/^[A-Za-z_$][\w$]*$/u.test(exported)) names.add(exported)
      }
    }
    // Include `export * from './x.js'` surface for named import checks.
    for (const match of clean.matchAll(/^[ \t]*export\s+\*\s+from\s+['"]([^'"]+)['"]/gmu)) {
      const spec = match[1]
      if (spec.startsWith('./') || spec.startsWith('../')) {
        const target = path.resolve(path.dirname(file), spec)
        try {
          for (const name of await exportsOf(target, seen)) names.add(name)
        } catch { /* reported from import resolution */ }
      }
    }
    exportCache.set(file, names)
    return names
  }
  let importCount = 0
  for (const file of unique) {
    const label = rel(absRoot, file)
    const text = await fs.readFile(file, 'utf8')
    let imports = []
    try {
      imports = parseImports(text)
    } catch (error) {
      problems.push(`${label}: could not parse imports: ${error instanceof Error ? error.message : String(error)}`)
      continue
    }
    for (const item of imports) {
      importCount += 1
      const resolved = await resolveSpec(absRoot, file, item.spec)
      if (resolved.builtin) continue
      if (resolved.error) {
        problems.push(`${label}:${item.line}: ${item.spec}: ${resolved.error}`)
        continue
      }
      const names = await exportsOf(resolved.target)
      for (const name of item.names) {
        if (!names.has(name)) {
          problems.push(`${label}:${item.line}: "${name}" is not exported by ${rel(absRoot, resolved.target)}`)
        }
      }
    }
  }
  const pkgPath = path.join(absRoot, 'package.json')
  try {
    const pkg = JSON.parse(await fs.readFile(pkgPath, 'utf8'))
    const targets = []
    const addTarget = (value) => {
      if (typeof value === 'string') targets.push(value)
      else if (value && typeof value === 'object') for (const v of Object.values(value)) addTarget(v)
    }
    if (pkg.exports) addTarget(pkg.exports)
    if (pkg.main) targets.push(pkg.main)
    if (pkg.bin) {
      if (typeof pkg.bin === 'string') targets.push(pkg.bin)
      else for (const value of Object.values(pkg.bin)) addTarget(value)
    }
    for (const target of targets) {
      if (!target.startsWith('./')) continue
      const file = path.join(absRoot, target.slice(2))
      const ok = await fs.stat(file).then((s) => s.isFile(), () => false)
      if (!ok) problems.push(`package.json: export/bin target missing: ${target}`)
    }
  } catch (error) {
    problems.push(`package.json: ${error instanceof Error ? error.message : String(error)}`)
  }
  return { files: unique.length, importsChecked: importCount, problems }
}
