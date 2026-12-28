/**
 * Kentaur Flow native code-graph engine (OpenCode adapter).
 *
 * A dependency-free, local source index and compact query layer for token-saving
 * workflows. It scans a workspace once, persists a per-workspace graph under the
 * OpenCode/plugin data directory, incrementally refreshes changed files, and
 * serves bounded summaries/queries so agents can avoid repeatedly reading large
 * files. Shared MIT-licensed engine code is also used by dsh-kentaur-flow.
 */

import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { containsSecretShape } from './secret-patterns.js'

export const GRAPH_VERSION = 1

const DEFAULT_MAX_FILES = 2500
const DEFAULT_MAX_FILE_BYTES = 256 * 1024
const MAX_SYMBOLS_PER_FILE = 400
const MAX_IMPORTS_PER_FILE = 200
const MAX_IDENTIFIERS_PER_FILE = 500
const MAX_OCCURRENCES_PER_IDENTIFIER = 8
const MAX_EDGES = 30000
const MAX_QUERY_LIMIT = 50
const MAX_NEIGHBOR_LIMIT = 100
const MAX_SUMMARY_CHARS = 12000

const IGNORED_DIRS = new Set([
  '.git', '.hg', '.svn', 'node_modules', 'bower_components', 'vendor',
  'dist', 'build', 'out', 'coverage', '.next', '.nuxt', '.svelte-kit',
  '.cache', '.parcel-cache', '.turbo', '.vercel', '__pycache__', '.venv',
  'venv', 'env', '.tox', '.mypy_cache', '.pytest_cache', '.ruff_cache',
  'flow-graph-out', '.kentaur-flow', 'target', 'bin', 'obj',
])

const IGNORED_FILES = new Set([
  'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb',
  'uv.lock', 'poetry.lock', 'Cargo.lock', 'Gemfile.lock', 'composer.lock',
])

const JS_KEYWORDS = new Set([
  'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'break',
  'continue', 'return', 'throw', 'try', 'catch', 'finally', 'new', 'delete',
  'typeof', 'instanceof', 'in', 'of', 'void', 'yield', 'await', 'async',
  'function', 'class', 'extends', 'implements', 'interface', 'type', 'enum',
  'const', 'let', 'var', 'static', 'public', 'private', 'protected', 'readonly',
  'abstract', 'import', 'from', 'export', 'as', 'this', 'super', 'true',
  'false', 'null', 'undefined', 'get', 'set', 'constructor', 'require',
  'module', 'exports', 'declare', 'namespace', 'satisfies', 'keyof', 'infer',
])

const PY_KEYWORDS = new Set([
  'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def',
  'del', 'elif', 'else', 'except', 'False', 'finally', 'for', 'from', 'global',
  'if', 'import', 'in', 'is', 'lambda', 'None', 'nonlocal', 'not', 'or',
  'pass', 'raise', 'return', 'True', 'try', 'while', 'with', 'yield', 'self',
  'cls',
])

const GENERIC_KEYWORDS = new Set([
  'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'break',
  'continue', 'return', 'func', 'fn', 'function', 'fun', 'def', 'class',
  'struct', 'interface', 'trait', 'enum', 'type', 'const', 'let', 'var',
  'import', 'use', 'include', 'require', 'package', 'module', 'public',
  'private', 'protected', 'static', 'final', 'abstract', 'virtual', 'override',
  'async', 'await', 'new', 'return', 'this', 'self', 'super', 'true', 'false',
  'null', 'nil', 'None', 'True', 'False', 'using', 'namespace', 'template',
  'typename', 'extern', 'inline', 'constexpr', 'mut', 'pub', 'impl', 'match',
  'where', 'crate', 'mod', 'go', 'defer', 'chan', 'select', 'range', 'map',
  'package', 'int', 'string', 'bool', 'void', 'auto', 'char', 'double', 'float',
])

const EXTENSION_LANGUAGE = new Map(Object.entries({
  '.js': 'javascript', '.jsx': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript',
  '.ts': 'typescript', '.tsx': 'typescript', '.mts': 'typescript', '.cts': 'typescript',
  '.py': 'python', '.sh': 'shell', '.bash': 'shell', '.zsh': 'shell',
  '.md': 'markdown', '.mdx': 'markdown',
  '.json': 'json', '.yaml': 'yaml', '.yml': 'yaml',
  '.go': 'go', '.rs': 'rust', '.java': 'clike', '.kt': 'clike', '.kts': 'clike',
  '.swift': 'clike', '.c': 'clike', '.h': 'clike', '.cc': 'clike', '.cpp': 'clike',
  '.hpp': 'clike', '.cs': 'clike', '.php': 'clike', '.rb': 'ruby', '.lua': 'lua',
  '.sql': 'sql', '.css': 'css', '.scss': 'css', '.html': 'markup', '.htm': 'markup',
  '.vue': 'markup', '.svelte': 'markup', '.xml': 'markup', '.toml': 'toml',
}))

const RESOLVE_EXTENSIONS = [
  '', '.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts',
  '.json', '.py', '.sh', '.md', '/index.js', '/index.jsx', '/index.ts',
  '/index.tsx', '/index.mjs', '/index.cjs', '/__init__.py', '.go', '.rs',
]

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

let dataRootOverride = null
let storageProfile = 'opencode'

/**
 * Select the default storage profile for the shared engine: `dsh` preserves
 * dsh-kentaur-flow's `$DSH_HOME` defaults; `opencode` (default) uses XDG /
 * OpenCode plugin data. Explicit storage env vars always win.
 */
export function setStorageProfile(profile) {
  storageProfile = profile === 'dsh' ? 'dsh' : 'opencode'
}

/** Override the plugin data root for this process (used by plugin options/tests). */
export function setDataRoot(dir) {
  dataRootOverride = typeof dir === 'string' && dir.trim() !== '' ? path.resolve(dir) : null
}

function dshHome() {
  return process.env.DSH_HOME && process.env.DSH_HOME.trim() !== ''
    ? path.resolve(process.env.DSH_HOME)
    : path.join(os.homedir(), '.dsh')
}

export function dataRoot() {
  if (dataRootOverride) return dataRootOverride
  if (process.env.KENTAUR_FLOW_DATA_DIR) return path.resolve(process.env.KENTAUR_FLOW_DATA_DIR)
  if (process.env.OPENCODE_KENTAUR_FLOW_HOME) return path.resolve(process.env.OPENCODE_KENTAUR_FLOW_HOME)
  if (storageProfile === 'dsh') return dshHome()
  const xdg = process.env.XDG_DATA_HOME && process.env.XDG_DATA_HOME.trim() !== ''
    ? path.resolve(process.env.XDG_DATA_HOME)
    : path.join(os.homedir(), '.local', 'share')
  return path.join(xdg, 'opencode', 'kentaur-flow')
}

export function flowGraphRoot() {
  if (storageProfile === 'dsh') {
    if (process.env.DSH_FLOW_GRAPH_DIR) return path.resolve(process.env.DSH_FLOW_GRAPH_DIR)
    if (process.env.KENTAUR_FLOW_GRAPH_DIR) return path.resolve(process.env.KENTAUR_FLOW_GRAPH_DIR)
    return path.join(dataRoot(), 'flow-graph')
  }
  if (process.env.KENTAUR_FLOW_GRAPH_DIR) return path.resolve(process.env.KENTAUR_FLOW_GRAPH_DIR)
  if (process.env.DSH_FLOW_GRAPH_DIR) return path.resolve(process.env.DSH_FLOW_GRAPH_DIR)
  return path.join(dataRoot(), 'flow-graph')
}

export function flowKeeperRoot() {
  if (storageProfile === 'dsh') {
    if (process.env.DSH_FLOW_KEEPER_DIR) return path.resolve(process.env.DSH_FLOW_KEEPER_DIR)
    if (process.env.DSH_FLOW_RECORDS_DIR) return path.resolve(process.env.DSH_FLOW_RECORDS_DIR)
    if (process.env.KENTAUR_FLOW_KEEPER_DIR) return path.resolve(process.env.KENTAUR_FLOW_KEEPER_DIR)
    if (process.env.KENTAUR_FLOW_RECORDS_DIR) return path.resolve(process.env.KENTAUR_FLOW_RECORDS_DIR)
    return path.join(dataRoot(), 'flow-keeper')
  }
  if (process.env.KENTAUR_FLOW_KEEPER_DIR) return path.resolve(process.env.KENTAUR_FLOW_KEEPER_DIR)
  if (process.env.KENTAUR_FLOW_RECORDS_DIR) return path.resolve(process.env.KENTAUR_FLOW_RECORDS_DIR)
  if (process.env.DSH_FLOW_KEEPER_DIR) return path.resolve(process.env.DSH_FLOW_KEEPER_DIR)
  if (process.env.DSH_FLOW_RECORDS_DIR) return path.resolve(process.env.DSH_FLOW_RECORDS_DIR)
  return path.join(dataRoot(), 'flow-keeper')
}

export function workspaceKey(workspace) {
  return sha256(workspace).slice(0, 24)
}

export function graphFilePath(workspace) {
  const abs = path.resolve(workspace)
  return path.join(flowGraphRoot(), 'workspaces', workspaceKey(abs), 'graph.json')
}

export function keeperFilePath() {
  return path.join(flowKeeperRoot(), 'keeper.json')
}

function isSensitiveName(name) {
  const lower = name.toLowerCase()
  if (lower === '.env' || lower.startsWith('.env.')) return true
  if (lower === '.npmrc' || lower === '.netrc' || lower === '.pypirc') return true
  if (lower.startsWith('id_rsa') || lower.startsWith('id_ed25519') || lower.startsWith('id_ecdsa')) return true
  return /\.(pem|key|p12|pfx|jks|keystore|sqlite|db|sqlite3)$/u.test(lower)
}

function isIgnoredFile(name) {
  if (IGNORED_FILES.has(name)) return true
  if (isSensitiveName(name)) return true
  return false
}

export function languageForPath(rel) {
  return EXTENSION_LANGUAGE.get(path.extname(rel).toLowerCase()) ?? null
}

function stripCommentsAndStrings(source, language) {
  let out = ''
  let i = 0
  let state = 'code'
  let quote = ''
  while (i < source.length) {
    const ch = source[i]
    const next = source[i + 1]
    if (state === 'code') {
      if (ch === '/' && next === '/' && language !== 'python' && language !== 'shell') {
        state = 'line-comment'
        out += '  '
        i += 2
        continue
      }
      if (ch === '/' && next === '*' && language !== 'python' && language !== 'shell') {
        state = 'block-comment'
        out += '  '
        i += 2
        continue
      }
      if (ch === '#' && (language === 'python' || language === 'shell' || language === 'yaml' || language === 'ruby')) {
        state = 'line-comment'
        out += ' '
        i += 1
        continue
      }
      if (ch === '"' || ch === "'" || (ch === '`' && (language === 'javascript' || language === 'typescript'))) {
        quote = ch
        state = 'string'
        out += ch === '`' ? ' ' : ' '
        i += 1
        continue
      }
      out += ch
      i += 1
      continue
    }
    if (state === 'line-comment') {
      if (ch === '\n') {
        state = 'code'
        out += '\n'
      } else {
        out += ' '
      }
      i += 1
      continue
    }
    if (state === 'block-comment') {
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
    // string state
    if (ch === '\\') {
      out += '  '
      i += 2
      continue
    }
    if (ch === quote) {
      state = 'code'
      out += ' '
      i += 1
      continue
    }
    out += ch === '\n' ? '\n' : ' '
    i += 1
  }
  return out
}

function lineNumberAt(text, index) {
  let line = 1
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1
  }
  return line
}

function findBraceEnd(lines, startLine) {
  let depth = 0
  let sawBrace = false
  const end = Math.min(lines.length, startLine + 240)
  for (let i = startLine - 1; i < end; i += 1) {
    const line = lines[i] ?? ''
    for (const ch of line) {
      if (ch === '{') {
        depth += 1
        sawBrace = true
      } else if (ch === '}') {
        depth -= 1
      }
    }
    if (sawBrace && depth <= 0) return i + 1
    if (!sawBrace && i >= startLine) return startLine
  }
  return sawBrace ? end : startLine
}

function findIndentEnd(lines, startLine, baseIndent) {
  const end = Math.min(lines.length, startLine + 300)
  let last = startLine
  for (let i = startLine; i < end; i += 1) {
    const raw = lines[i] ?? ''
    if (raw.trim() === '') continue
    const indent = raw.match(/^\s*/u)?.[0].length ?? 0
    if (indent <= baseIndent) break
    last = i + 1
  }
  return last
}

function makeSymbol(rel, language, kind, name, startLine, endLine, extra = {}) {
  const id = `sym:${rel}:${startLine}:${name}`
  return {
    id,
    kind,
    name,
    path: rel,
    language,
    line: startLine,
    endLine: Math.max(startLine, endLine),
    ...extra,
  }
}

function collectIdentifiers(strippedSource, language, limit = MAX_IDENTIFIERS_PER_FILE) {
  const keywords = language === 'python' ? PY_KEYWORDS
    : language === 'javascript' || language === 'typescript' ? JS_KEYWORDS
      : GENERIC_KEYWORDS
  const rx = /[A-Za-z_$][A-Za-z0-9_$]*/gu
  const result = {}
  let count = 0
  let match
  while ((match = rx.exec(strippedSource)) !== null) {
    const name = match[0]
    if (name.length < 2 || name.length > 64 || keywords.has(name)) continue
    if (!(name in result)) {
      if (count >= limit) continue
      result[name] = { lines: [], calls: false }
      count += 1
    }
    const entry = result[name]
    if (entry.lines.length < MAX_OCCURRENCES_PER_IDENTIFIER) {
      const line = lineNumberAt(strippedSource, match.index)
      if (!entry.lines.includes(line)) entry.lines.push(line)
    }
    const after = strippedSource.slice(rx.lastIndex, rx.lastIndex + 24)
    if (/^\s*\(/u.test(after)) entry.calls = true
  }
  return result
}

function pushSymbol(symbols, symbol) {
  if (symbols.length >= MAX_SYMBOLS_PER_FILE) return
  if (!symbol.name || symbol.name.length > 160) return
  if (symbols.some((item) => item.kind === symbol.kind && item.name === symbol.name && item.line === symbol.line)) return
  symbols.push(symbol)
}

function pushImport(imports, specifier, line) {
  if (imports.length >= MAX_IMPORTS_PER_FILE) return
  if (!specifier || specifier.length > 300) return
  if (imports.some((item) => item.specifier === specifier && item.line === line)) return
  imports.push({ specifier, line })
}

function parseJavaScriptTypeScript(rel, language, content, lines, stripped) {
  const symbols = []
  const imports = []
  const importRx = /(?:^|[^\w$])(?:import\s+(?:[^'";]*?\s+from\s+)?|export\s+[^'";]*?\s+from\s+|require\s*\(\s*|import\s*\(\s*)['"]([^'"]+)['"]/gu
  let match
  while ((match = importRx.exec(content)) !== null) {
    pushImport(imports, match[1], lineNumberAt(content, match.index))
  }
  const classes = []
  const classRx = /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)(?:\s+extends\s+([A-Za-z_$][\w$.]*))?(?:\s+implements\s+([^{]+))?/gmu
  while ((match = classRx.exec(content)) !== null) {
    const line = lineNumberAt(content, match.index)
    const name = match[1]
    const endLine = findBraceEnd(lines, line)
    const extendsName = match[2] ? match[2].split('.').pop() : undefined
    const implementsNames = match[3]
      ? match[3].split(',').map((item) => item.trim().split(/\s+/u)[0].split('.').pop()).filter(Boolean)
      : []
    const exported = /^\s*export\b/u.test(match[0])
    pushSymbol(symbols, makeSymbol(rel, language, 'class', name, line, endLine, {
      exported,
      ...(extendsName ? { extends: extendsName } : {}),
      ...(implementsNames.length ? { implements: implementsNames } : {}),
    }))
    classes.push({ name, line, endLine })
  }
  const fnRx = /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/gmu
  while ((match = fnRx.exec(content)) !== null) {
    const line = lineNumberAt(content, match.index)
    const name = match[1]
    const endLine = findBraceEnd(lines, line)
    const exported = /^\s*export\b/u.test(match[0])
    pushSymbol(symbols, makeSymbol(rel, language, 'function', name, line, endLine, {
      exported,
      signature: `${name}(${match[2].replace(/\s+/gu, ' ').trim()})`.slice(0, 240),
    }))
  }
  const arrowRx = /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/gmu
  while ((match = arrowRx.exec(content)) !== null) {
    const line = lineNumberAt(content, match.index)
    const name = match[1]
    const endLine = findBraceEnd(lines, line)
    pushSymbol(symbols, makeSymbol(rel, language, 'function', name, line, endLine, {
      exported: /^\s*export\b/u.test(match[0]),
    }))
  }
  const typeRx = /^\s*(?:export\s+)?(interface|type|enum)\s+([A-Za-z_$][\w$]*)/gmu
  while ((match = typeRx.exec(content)) !== null) {
    const line = lineNumberAt(content, match.index)
    const kind = match[1] === 'interface' ? 'interface' : match[1] === 'enum' ? 'enum' : 'type'
    const endLine = kind === 'enum' || kind === 'interface' ? findBraceEnd(lines, line) : line
    pushSymbol(symbols, makeSymbol(rel, language, kind, match[2], line, Math.max(line, endLine), {
      exported: /^\s*export\b/u.test(match[0]),
    }))
  }
  const constRx = /^\s*(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?![^;\n]*=>)/gmu
  while ((match = constRx.exec(content)) !== null) {
    const line = lineNumberAt(content, match.index)
    pushSymbol(symbols, makeSymbol(rel, language, 'const', match[1], line, line, {
      exported: /^\s*export\b/u.test(match[0]),
    }))
  }
  // Methods inside class ranges (top-level line pattern within class braces).
  const methodRx = /^\s{2,}(?:(?:public|private|protected|static|async|readonly|override|abstract)\s+)*(?:get\s+|set\s+)?([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*(?::[^{]+)?\{/gmu
  while ((match = methodRx.exec(content)) !== null) {
    const line = lineNumberAt(content, match.index)
    const name = match[1]
    if (JS_KEYWORDS.has(name) && name !== 'constructor') continue
    const owner = classes.find((item) => line > item.line && line <= item.endLine)
    if (!owner) continue
    const endLine = findBraceEnd(lines, line)
    pushSymbol(symbols, makeSymbol(rel, language, 'method', `${owner.name}.${name}`, line, endLine, {
      signature: `${name}(${match[2].replace(/\s+/gu, ' ').trim()})`.slice(0, 240),
    }))
  }
  return { symbols, imports, identifiers: collectIdentifiers(stripped, language) }
}

function parsePython(rel, language, content, lines, stripped) {
  const symbols = []
  const imports = []
  const classes = []
  const classRx = /^(\s*)class\s+([A-Za-z_]\w*)(?:\(([^)]*)\))?\s*:/gmu
  let match
  while ((match = classRx.exec(content)) !== null) {
    const line = lineNumberAt(content, match.index)
    const indent = match[1].length
    const name = match[2]
    const endLine = Math.max(line, findIndentEnd(lines, line, indent))
    const bases = match[3]
      ? match[3].split(',').map((item) => item.trim().split('.').pop()).filter((item) => item && item !== 'object')
      : []
    pushSymbol(symbols, makeSymbol(rel, language, 'class', name, line, endLine, {
      ...(bases.length ? { extends: bases[0], implements: bases.slice(1) } : {}),
    }))
    classes.push({ name, line, endLine })
  }
  const defRx = /^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/gmu
  while ((match = defRx.exec(content)) !== null) {
    const line = lineNumberAt(content, match.index)
    const indent = match[1].length
    const name = match[2]
    const endLine = Math.max(line, findIndentEnd(lines, line, indent))
    const owner = indent > 0 ? classes.find((item) => line > item.line && line <= item.endLine) : undefined
    pushSymbol(symbols, makeSymbol(rel, language, owner ? 'method' : 'function', owner ? `${owner.name}.${name}` : name, line, endLine, {
      signature: `${name}(${match[3].replace(/\s+/gu, ' ').trim()})`.slice(0, 240),
    }))
  }
  const constRx = /^([A-Z][A-Z0-9_]{2,})\s*=/gmu
  while ((match = constRx.exec(content)) !== null) {
    const line = lineNumberAt(content, match.index)
    pushSymbol(symbols, makeSymbol(rel, language, 'const', match[1], line, line))
  }
  const importRx = /^\s*(?:from\s+([A-Za-z0-9_.$]+)\s+import\s+[^\n]+|import\s+([A-Za-z0-9_.$,\s]+))/gmu
  while ((match = importRx.exec(content)) !== null) {
    const raw = (match[1] ?? match[2] ?? '').trim()
    if (!raw) continue
    const parts = raw.includes(',') && !match[1] ? raw.split(',').map((item) => item.trim().split(/\s+/u)[0]) : [raw]
    for (const part of parts) {
      if (part) pushImport(imports, part, lineNumberAt(content, match.index))
    }
  }
  return { symbols, imports, identifiers: collectIdentifiers(stripped, language) }
}

function parseShell(rel, language, content, lines, stripped) {
  const symbols = []
  const imports = []
  let match
  const fnRx = /^(?:function\s+)?([A-Za-z_][\w-]*)\s*\(\s*\)\s*\{/gmu
  while ((match = fnRx.exec(content)) !== null) {
    const line = lineNumberAt(content, match.index)
    if (['if', 'for', 'while', 'until', 'case', 'select'].includes(match[1])) continue
    pushSymbol(symbols, makeSymbol(rel, language, 'function', match[1], line, findBraceEnd(lines, line)))
  }
  const varRx = /^(?:export\s+)?([A-Z_][A-Z0-9_]{2,})=/gmu
  while ((match = varRx.exec(content)) !== null) {
    const line = lineNumberAt(content, match.index)
    pushSymbol(symbols, makeSymbol(rel, language, 'const', match[1], line, line))
  }
  const sourceRx = /^\s*(?:source|\.)\s+([^\s;]+)/gmu
  while ((match = sourceRx.exec(content)) !== null) {
    pushImport(imports, match[1].replace(/^['"]|['"]$/gu, ''), lineNumberAt(content, match.index))
  }
  return { symbols, imports, identifiers: collectIdentifiers(stripped, language) }
}

function parseGenericC(rel, language, content, lines, stripped) {
  const symbols = []
  const imports = []
  let match
  const typeRx = /^\s*(?:export\s+)?(?:public\s+|private\s+|protected\s+|abstract\s+|final\s+|static\s+|sealed\s+|data\s+)*(class|struct|interface|trait|enum|record|object|type)\s+([A-Za-z_]\w*)/gmu
  while ((match = typeRx.exec(content)) !== null) {
    const line = lineNumberAt(content, match.index)
    const kind = match[1] === 'struct' ? 'class' : match[1] === 'trait' ? 'interface' : match[1] === 'record' ? 'class' : match[1]
    const tail = (lines[line - 1] ?? '').slice(match[0].length)
    const ext = /(?:extends|:)\s*([A-Za-z_][\w.]*)/u.exec(tail)?.[1]?.split('.').pop()
    const endLine = kind === 'type' ? line : findBraceEnd(lines, line)
    pushSymbol(symbols, makeSymbol(rel, language, kind, match[2], line, Math.max(line, endLine), ext ? { extends: ext } : {}))
  }
  const fnRx = /^\s*(?:export\s+)?(?:public\s+|private\s+|protected\s+|static\s+|final\s+|abstract\s+|async\s+|inline\s+|extern\s+|unsafe\s+|pub(?:\([^)]*\))?\s+|func\s+|fn\s+|fun\s+|def\s+|function\s+)*(?:[A-Za-z_][\w:<>\[\],.?*&\s]*\s+)?([A-Za-z_]\w*)\s*\(([^)]*)\)\s*(?:[A-Za-z_][\w:<>\[\],.?*&\s]*)?(?:\{|$)/gmu
  while ((match = fnRx.exec(content)) !== null) {
    const line = lineNumberAt(content, match.index)
    const name = match[1]
    if (GENERIC_KEYWORDS.has(name)) continue
    if (/^\s*(?:if|for|while|switch|catch|return|else|new|throw|case)\b/u.test(match[0])) continue
    const rawLine = lines[line - 1] ?? ''
    if (!/[({]\s*$/u.test(rawLine.trim()) && !/\{\s*$/u.test(rawLine.trim())) continue
    const endLine = findBraceEnd(lines, line)
    pushSymbol(symbols, makeSymbol(rel, language, 'function', name, line, endLine, {
      signature: `${name}(${match[2].replace(/\s+/gu, ' ').trim()})`.slice(0, 240),
    }))
  }
  const importRx = /^\s*(?:import|use|include|require|#include)\s*(?:\(?\s*['"<]?)([^\s'";>)]+)/gmu
  while ((match = importRx.exec(content)) !== null) {
    pushImport(imports, match[1], lineNumberAt(content, match.index))
  }
  return { symbols, imports, identifiers: collectIdentifiers(stripped, language) }
}

function parseMarkdown(rel, language, content, lines) {
  const symbols = []
  let match
  const headingRx = /^(#{1,6})\s+(.+?)\s*#*\s*$/gmu
  while ((match = headingRx.exec(content)) !== null && symbols.length < 200) {
    const line = lineNumberAt(content, match.index)
    const title = match[2].replace(/[`*_]/gu, '').trim().slice(0, 160)
    pushSymbol(symbols, makeSymbol(rel, language, 'section', title, line, line, { level: match[1].length }))
  }
  return { symbols, imports: [], identifiers: {} }
}

function parseStructured(rel, language, content) {
  const symbols = []
  if (language === 'json') {
    try {
      const parsed = JSON.parse(content)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const key of Object.keys(parsed).slice(0, 200)) {
          const idx = content.indexOf(`${JSON.stringify(key)}`)
          const line = idx >= 0 ? lineNumberAt(content, idx) : 1
          pushSymbol(symbols, makeSymbol(rel, language, 'config', key, line, line))
        }
      }
    } catch {
      // Invalid JSON still gets a file node; no config symbols.
    }
    return { symbols, imports: [], identifiers: {} }
  }
  const keyRx = /^([A-Za-z0-9_.-][A-Za-z0-9_.-]*)\s*:/gmu
  let match
  while ((match = keyRx.exec(content)) !== null && symbols.length < 250) {
    const line = lineNumberAt(content, match.index)
    pushSymbol(symbols, makeSymbol(rel, language, 'config', match[1], line, line))
  }
  return { symbols, imports: [], identifiers: {} }
}

function parseCss(rel, language, content) {
  const symbols = []
  let match
  const selectors = /^([.#][A-Za-z_][\w-]*|[A-Za-z][A-Za-z0-9_-]*)\s*\{/gmu
  while ((match = selectors.exec(content)) !== null && symbols.length < 300) {
    const line = lineNumberAt(content, match.index)
    const kind = match[1].startsWith('.') ? 'class' : match[1].startsWith('#') ? 'id' : 'selector'
    pushSymbol(symbols, makeSymbol(rel, language, kind, match[1], line, line))
  }
  return { symbols, imports: [], identifiers: {} }
}

function parseSql(rel, language, content) {
  const symbols = []
  let match
  const tables = /^\s*create\s+(?:or\s+replace\s+)?(?:table|view|function|procedure|index)\s+(?:if\s+not\s+exists\s+)?([A-Za-z0-9_."`]+)/gimu
  while ((match = tables.exec(content)) !== null) {
    const line = lineNumberAt(content, match.index)
    pushSymbol(symbols, makeSymbol(rel, language, 'table', match[1].replace(/["`]/gu, ''), line, line))
  }
  return { symbols, imports: [], identifiers: {} }
}

export function parseSourceFile(rel, content) {
  const language = languageForPath(rel)
  if (language === null) return null
  const lines = content.split(/\r?\n/u)
  const stripped = stripCommentsAndStrings(content, language)
  let parsed
  if (language === 'javascript' || language === 'typescript') {
    parsed = parseJavaScriptTypeScript(rel, language, content, lines, stripped)
  } else if (language === 'python') {
    parsed = parsePython(rel, language, content, lines, stripped)
  } else if (language === 'shell') {
    parsed = parseShell(rel, language, content, lines, stripped)
  } else if (language === 'markdown') {
    parsed = parseMarkdown(rel, language, content, lines)
  } else if (language === 'json' || language === 'yaml' || language === 'toml') {
    parsed = parseStructured(rel, language, content)
  } else if (language === 'css') {
    parsed = parseCss(rel, language, content)
  } else if (language === 'sql') {
    parsed = parseSql(rel, language, content)
  } else {
    parsed = parseGenericC(rel, language, content, lines, stripped)
  }
  return {
    path: rel,
    language,
    lines: lines.length,
    symbols: parsed.symbols,
    imports: parsed.imports,
    identifiers: parsed.identifiers ?? {},
  }
}

function resolveLocalImport(fromRel, specifier, files) {
  if (!specifier || typeof specifier !== 'string') return null
  const spec = specifier.replace(/[?#].*$/u, '')
  if (spec.startsWith('node:') || spec.startsWith('http://') || spec.startsWith('https://')) return null
  let base
  if (spec.startsWith('.')) base = path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), spec))
  else if (spec.startsWith('/')) base = path.posix.normalize(spec.slice(1))
  else if (fromRel.endsWith('.py')) {
    const rootBase = path.posix.normalize(spec.replace(/\./gu, '/'))
    if (files[rootBase + '.py']) return rootBase + '.py'
    if (files[rootBase + '/__init__.py']) return rootBase + '/__init__.py'
    return null
  } else if (fromRel.endsWith('.sh') || fromRel.endsWith('.bash')) base = path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), spec))
  else return null
  if (files[base]) return base
  for (const ext of RESOLVE_EXTENSIONS) {
    const candidate = base + ext
    if (files[candidate]) return candidate
  }
  const dir = base.endsWith('/') ? base : `${base}/`
  for (const ext of RESOLVE_EXTENSIONS.filter((item) => item.startsWith('/'))) {
    const candidate = dir + ext.slice(1)
    if (files[candidate]) return candidate
  }
  return null
}

function clampLimit(value, fallback, max) {
  if (!Number.isInteger(value) || value <= 0) return fallback
  return Math.min(value, max)
}

export function buildGraphModel(index) {
  const nodes = new Map()
  const edges = []
  const edgeKeys = new Set()
  const addNode = (node) => {
    if (!nodes.has(node.id)) nodes.set(node.id, node)
  }
  const addEdge = (from, to, kind, extra = {}) => {
    if (edges.length >= MAX_EDGES) return
    if (!nodes.has(from) || !nodes.has(to) || from === to) return
    const key = `${from}|${to}|${kind}`
    if (edgeKeys.has(key)) return
    edgeKeys.add(key)
    edges.push({ from, to, kind, ...extra })
  }
  const files = index.files ?? {}
  const symbolById = new Map()
  const symbolsByName = new Map()
  const addName = (name, id) => {
    if (!symbolsByName.has(name)) symbolsByName.set(name, [])
    symbolsByName.get(name).push(id)
  }
  const sortedPaths = Object.keys(files).sort()
  for (const rel of sortedPaths) {
    const file = files[rel]
    addNode({
      id: `file:${rel}`,
      kind: 'file',
      name: path.posix.basename(rel),
      path: rel,
      language: file.language,
      lines: file.lines,
      size: file.size,
    })
    for (const symbol of file.symbols ?? []) {
      addNode(symbol)
      symbolById.set(symbol.id, symbol)
      addName(symbol.name.split('.').pop(), symbol.id)
      addName(symbol.name, symbol.id)
      addEdge(`file:${rel}`, symbol.id, 'contains', { line: symbol.line })
    }
  }
  for (const rel of sortedPaths) {
    const file = files[rel]
    const fileId = `file:${rel}`
    for (const imp of file.imports ?? []) {
      const local = resolveLocalImport(rel, imp.specifier, files)
      if (local) {
        addEdge(fileId, `file:${local}`, 'imports', { line: imp.line, specifier: imp.specifier })
      } else {
        const moduleId = `module:${imp.specifier}`
        addNode({ id: moduleId, kind: 'module', name: imp.specifier, path: '', line: 0, external: true })
        addEdge(fileId, moduleId, 'imports', { line: imp.line, specifier: imp.specifier })
      }
    }
    for (const symbol of file.symbols ?? []) {
      for (const targetName of [...(symbol.extends ? [symbol.extends] : []), ...(symbol.implements ?? [])]) {
        const targets = symbolsByName.get(targetName) ?? []
        for (const targetId of targets) {
          addEdge(symbol.id, targetId, symbol.extends === targetName ? 'extends' : 'implements', { line: symbol.line })
        }
      }
    }
    for (const [identifier, occurrence] of Object.entries(file.identifiers ?? {})) {
      const targets = symbolsByName.get(identifier)
      if (!targets || targets.length === 0) continue
      for (const line of occurrence.lines ?? []) {
        const sourceSymbol = (file.symbols ?? []).find((symbol) => line >= symbol.line && line <= symbol.endLine)
        const sourceId = sourceSymbol?.id ?? fileId
        if (sourceSymbol && sourceSymbol.name.split('.').pop() === identifier && line === sourceSymbol.line) continue
        for (const targetId of targets) {
          if (targetId === sourceId) continue
          const target = symbolById.get(targetId)
          if (!target) continue
          addEdge(sourceId, targetId, occurrence.calls ? 'calls' : 'references', { line })
        }
      }
    }
  }
  const nodeList = [...nodes.values()].sort((a, b) => a.id.localeCompare(b.id))
  edges.sort((a, b) => `${a.from}|${a.kind}|${a.to}`.localeCompare(`${b.from}|${b.kind}|${b.to}`))
  const byLanguage = {}
  let symbolCount = 0
  for (const file of Object.values(files)) {
    byLanguage[file.language] = (byLanguage[file.language] ?? 0) + 1
    symbolCount += file.symbols?.length ?? 0
  }
  return {
    nodes,
    nodeList,
    edges,
    byId: nodes,
    stats: {
      files: Object.keys(files).length,
      symbols: symbolCount,
      modules: nodeList.filter((node) => node.kind === 'module').length,
      edges: edges.length,
      byLanguage,
    },
  }
}

async function scanWorkspaceFiles(workspace, options = {}) {
  const maxFiles = Number.isInteger(options.maxFiles) && options.maxFiles > 0 ? options.maxFiles : DEFAULT_MAX_FILES
  const maxFileBytes = Number.isInteger(options.maxFileBytes) && options.maxFileBytes > 0 ? options.maxFileBytes : DEFAULT_MAX_FILE_BYTES
  const results = []
  const warnings = []
  const stack = ['']
  while (stack.length > 0) {
    const relDir = stack.pop()
    const absDir = relDir ? path.join(workspace, relDir) : workspace
    let entries
    try {
      entries = await fs.readdir(absDir, { withFileTypes: true })
    } catch (error) {
      warnings.push(`cannot read directory ${relDir || '.'}: ${error?.code ?? 'error'}`)
      continue
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (results.length >= maxFiles) {
        warnings.push(`file cap reached at ${maxFiles} files`)
        return { files: results, warnings, truncated: true }
      }
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.')) continue
        stack.push(rel)
        continue
      }
      if (!entry.isFile()) continue
      if (isIgnoredFile(entry.name)) continue
      const language = languageForPath(rel)
      if (language === null) continue
      const abs = path.join(workspace, rel)
      let stat
      try {
        stat = await fs.stat(abs)
      } catch {
        continue
      }
      if (!stat.isFile() || stat.size > maxFileBytes) continue
      results.push({
        rel,
        abs,
        language,
        size: stat.size,
        mtimeMs: Math.trunc(stat.mtimeMs),
      })
    }
  }
  results.sort((a, b) => a.rel.localeCompare(b.rel))
  return { files: results, warnings, truncated: false }
}

async function readFileForIndex(file) {
  const buffer = await fs.readFile(file.abs)
  for (let i = 0; i < Math.min(buffer.length, 4096); i += 1) {
    if (buffer[i] === 0) return null
  }
  return buffer.toString('utf8')
}

async function loadStoredIndex(workspace) {
  const file = graphFilePath(workspace)
  try {
    const raw = await fs.readFile(file, 'utf8')
    const parsed = JSON.parse(raw)
    if (!parsed || parsed.version !== GRAPH_VERSION || parsed.workspace !== workspace || typeof parsed.files !== 'object') {
      return null
    }
    return { file, index: parsed }
  } catch (error) {
    if (error?.code === 'ENOENT') return null
    return null
  }
}

async function writeJsonAtomic(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
  await fs.chmod(path.dirname(file), 0o700).catch(() => {})
  const temp = `${file}.tmp-${process.pid}-${Date.now()}`
  await fs.writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  await fs.chmod(temp, 0o600)
  await fs.rename(temp, file)
}

export async function indexWorkspace(workspace, options = {}) {
  const started = Date.now()
  const workspaceReal = await fs.realpath(path.resolve(workspace))
  const stat = await fs.stat(workspaceReal)
  if (!stat.isDirectory()) throw new Error(`workspace is not a directory: ${workspaceReal}`)
  const stored = options.force ? null : await loadStoredIndex(workspaceReal)
  const previousFiles = stored?.index.files ?? {}
  const scan = await scanWorkspaceFiles(workspaceReal, options)
  const nextFiles = {}
  const skippedFiles = []
  const changed = []
  const added = []
  const removed = Object.keys(previousFiles).filter((rel) => !scan.files.some((file) => file.rel === rel))
  let unchanged = 0
  for (const file of scan.files) {
    const previous = previousFiles[file.rel]
    if (previous && previous.size === file.size && previous.mtimeMs === file.mtimeMs) {
      nextFiles[file.rel] = previous
      unchanged += 1
      continue
    }
    let content
    try {
      content = await readFileForIndex(file)
    } catch {
      skippedFiles.push(file.rel)
      continue
    }
    if (content === null) {
      skippedFiles.push(file.rel)
      continue
    }
    const parsed = parseSourceFile(file.rel, content)
    if (parsed === null) {
      skippedFiles.push(file.rel)
      continue
    }
    const record = {
      ...parsed,
      size: file.size,
      mtimeMs: file.mtimeMs,
      sha256: sha256(content),
    }
    nextFiles[file.rel] = record
    if (previous) changed.push(file.rel)
    else added.push(file.rel)
  }
  const index = {
    version: GRAPH_VERSION,
    workspace: workspaceReal,
    generatedAt: new Date().toISOString(),
    options: {
      maxFiles: Number.isInteger(options.maxFiles) && options.maxFiles > 0 ? options.maxFiles : DEFAULT_MAX_FILES,
      maxFileBytes: Number.isInteger(options.maxFileBytes) && options.maxFileBytes > 0 ? options.maxFileBytes : DEFAULT_MAX_FILE_BYTES,
    },
    files: nextFiles,
    skippedFiles: skippedFiles.sort(),
    warnings: scan.warnings,
    truncated: scan.truncated,
  }
  const model = buildGraphModel(index)
  index.stats = model.stats
  const file = graphFilePath(workspaceReal)
  await writeJsonAtomic(file, index)
  const record = await keeperGraphIndex(workspaceReal, model, index.generatedAt)
  return {
    workspace: workspaceReal,
    graphFile: file,
    generatedAt: index.generatedAt,
    record,
    stats: model.stats,
    delta: {
      added: added.sort(),
      changed: changed.sort(),
      removed: removed.sort(),
      unchanged,
    },
    warnings: scan.warnings,
    truncated: scan.truncated,
    durationMs: Date.now() - started,
    model,
  }
}

export async function loadWorkspaceGraph(workspace) {
  const workspaceReal = await fs.realpath(path.resolve(workspace))
  const stored = await loadStoredIndex(workspaceReal)
  if (stored === null) return { workspace: workspaceReal, index: null, model: null }
  return {
    workspace: workspaceReal,
    index: stored.index,
    model: buildGraphModel(stored.index),
  }
}

export async function checkGraphFreshness(workspace, index) {
  const workspaceReal = await fs.realpath(path.resolve(workspace))
  const scan = await scanWorkspaceFiles(workspaceReal, index.options ?? {})
  const indexed = index.files ?? {}
  const skipped = new Set(index.skippedFiles ?? [])
  const changed = []
  const added = []
  let unchanged = 0
  const seen = new Set()
  for (const file of scan.files) {
    seen.add(file.rel)
    if (skipped.has(file.rel)) {
      unchanged += 1
      continue
    }
    const old = indexed[file.rel]
    if (!old) added.push(file.rel)
    else if (old.size !== file.size || old.mtimeMs !== file.mtimeMs) changed.push(file.rel)
    else unchanged += 1
  }
  const removed = Object.keys(indexed).filter((rel) => !seen.has(rel))
  return {
    fresh: added.length === 0 && changed.length === 0 && removed.length === 0,
    added: added.sort(),
    changed: changed.sort(),
    removed: removed.sort(),
    unchanged,
    scannedFiles: scan.files.length,
  }
}

export async function graphStatus(workspace, options = {}) {
  const workspaceReal = await fs.realpath(path.resolve(workspace))
  const stored = await loadStoredIndex(workspaceReal)
  if (stored === null) {
    return {
      indexed: false,
      workspace: workspaceReal,
      graphFile: graphFilePath(workspaceReal),
      generatedAt: '',
      fresh: false,
      stats: { files: 0, symbols: 0, modules: 0, edges: 0, byLanguage: {} },
      delta: { added: [], changed: [], removed: [], unchanged: 0 },
      message: 'No native Flow Graph index exists for this workspace. The Codebase Editor (deep-scan-editor or wide-scan-editor) can run flow_graph_index.',
    }
  }
  const freshness = options.checkFreshness === false ? { fresh: true, added: [], changed: [], removed: [], unchanged: Object.keys(stored.index.files ?? {}).length } : await checkGraphFreshness(workspaceReal, stored.index)
  const model = buildGraphModel(stored.index)
  const estimatedTokens = Math.ceil(JSON.stringify(stored.index).length / 4)
  return {
    indexed: true,
    workspace: workspaceReal,
    graphFile: stored.file,
    generatedAt: stored.index.generatedAt ?? '',
    fresh: freshness.fresh,
    stats: model.stats,
    delta: {
      added: freshness.added,
      changed: freshness.changed,
      removed: freshness.removed,
      unchanged: freshness.unchanged,
    },
    estimatedIndexTokens: estimatedTokens,
    warnings: stored.index.warnings ?? [],
    truncated: stored.index.truncated === true,
    message: freshness.fresh ? 'Native Flow Graph is fresh.' : 'Native Flow Graph is stale; the Codebase Editor (deep-scan-editor or wide-scan-editor) should run flow_graph_index.',
  }
}

function normalizeQueryResult(model, args = {}) {
  const query = typeof args.query === 'string' ? args.query.trim() : ''
  const kind = typeof args.kind === 'string' && args.kind.trim() !== '' ? args.kind.trim() : null
  const pathPrefix = typeof args.pathPrefix === 'string' && args.pathPrefix.trim() !== '' ? args.pathPrefix.trim() : null
  const limit = clampLimit(args.limit, 20, MAX_QUERY_LIMIT)
  if (query === '' && kind === null && pathPrefix === null) {
    return { query: '', kind: kind ?? '', pathPrefix: pathPrefix ?? '', total: 0, returned: 0, items: [] }
  }
  const needle = query.toLowerCase()
  const scored = []
  for (const node of model.nodeList) {
    if (kind !== null && node.kind !== kind) continue
    if (pathPrefix !== null && !node.path.startsWith(pathPrefix)) continue
    let score = 0
    if (needle !== '') {
      const name = node.name.toLowerCase()
      const pathText = node.path.toLowerCase()
      if (name === needle) score = 100
      else if (name.startsWith(needle)) score = 80
      else if (name.includes(needle)) score = 60
      else if (pathText.includes(needle)) score = 30
      else continue
    }
    if (kind === 'file') score += 1
    scored.push({ node, score })
  }
  scored.sort((a, b) => b.score - a.score || a.node.path.localeCompare(b.node.path) || a.node.line - b.node.line || a.node.name.localeCompare(b.node.name))
  const items = scored.slice(0, limit).map(({ node }) => compactNode(node))
  return {
    query,
    kind: kind ?? '',
    pathPrefix: pathPrefix ?? '',
    total: scored.length,
    returned: items.length,
    items,
  }
}

function compactNode(node) {
  const item = {
    id: node.id,
    kind: node.kind,
    name: node.name,
    path: node.path ?? '',
    line: node.line ?? 0,
  }
  if (node.endLine && node.endLine !== node.line) item.endLine = node.endLine
  if (node.language) item.language = node.language
  if (node.signature) item.signature = node.signature
  if (node.exported) item.exported = true
  return item
}

export function queryGraph(model, args) {
  return normalizeQueryResult(model, args)
}

function findNode(model, args = {}) {
  if (typeof args?.id === 'string' && args.id.trim() !== '') {
    const id = args.id.trim()
    const direct = model.byId.get(id)
    if (direct) return direct
    const prefixed = model.byId.get(`sym:${id}`) ?? model.byId.get(`file:${id}`)
    if (prefixed) return prefixed
    return null
  }
  if (typeof args?.path === 'string' && args.path.trim() !== '') {
    const rel = args.path.trim().replace(/^\.\//u, '')
    if (typeof args.name !== 'string' || args.name.trim() === '') {
      return model.byId.get(`file:${rel}`) ?? null
    }
    const name = args.name.trim()
    const line = Number.isInteger(args.line) ? args.line : null
    const matches = model.nodeList.filter((node) => node.path === rel && node.name === name && (line === null || node.line === line))
    return matches[0] ?? null
  }
  return null
}

export function getGraphNode(model, args) {
  const node = findNode(model, args)
  if (!node) return null
  const outgoing = model.edges.filter((edge) => edge.from === node.id)
  const incoming = model.edges.filter((edge) => edge.to === node.id)
  return {
    node: compactNode(node),
    outgoing: outgoing.length,
    incoming: incoming.length,
    neighbors: [
      ...outgoing.slice(0, 20).map((edge) => ({ direction: 'out', edgeKind: edge.kind, ...compactNode(model.byId.get(edge.to)) })),
      ...incoming.slice(0, 20).map((edge) => ({ direction: 'in', edgeKind: edge.kind, ...compactNode(model.byId.get(edge.from)) })),
    ],
  }
}

export function getGraphNeighbors(model, args = {}) {
  const node = findNode(model, args)
  if (!node) return null
  const direction = args.direction === 'in' || args.direction === 'out' ? args.direction : 'both'
  const allowedKinds = Array.isArray(args.kinds) && args.kinds.length > 0 ? new Set(args.kinds) : null
  const limit = clampLimit(args.limit, 30, MAX_NEIGHBOR_LIMIT)
  const rows = []
  for (const edge of model.edges) {
    if (allowedKinds && !allowedKinds.has(edge.kind)) continue
    if (edge.from === node.id && direction !== 'in') {
      const other = model.byId.get(edge.to)
      if (other) rows.push({ direction: 'out', kind: edge.kind, line: edge.line ?? 0, node: compactNode(other) })
    }
    if (edge.to === node.id && direction !== 'out') {
      const other = model.byId.get(edge.from)
      if (other) rows.push({ direction: 'in', kind: edge.kind, line: edge.line ?? 0, node: compactNode(other) })
    }
  }
  rows.sort((a, b) => a.kind.localeCompare(b.kind) || a.node.path.localeCompare(b.node.path) || a.node.line - b.node.line)
  return {
    node: compactNode(node),
    total: rows.length,
    returned: Math.min(rows.length, limit),
    items: rows.slice(0, limit),
  }
}

export function shortestGraphPath(model, args = {}) {
  const from = findNode(model, { id: args.from })
  const to = findNode(model, { id: args.to })
  if (!from || !to) {
    return { found: false, from: args.from ?? '', to: args.to ?? '', path: [], edges: [], reason: !from ? 'source node not found' : 'target node not found' }
  }
  const maxDepth = Number.isInteger(args.maxDepth) && args.maxDepth > 0 ? Math.min(args.maxDepth, 12) : 6
  const adjacency = new Map()
  for (const edge of model.edges) {
    if (!adjacency.has(edge.from)) adjacency.set(edge.from, [])
    adjacency.get(edge.from).push({ id: edge.to, edge })
  }
  const queue = [{ id: from.id, path: [from.id], edges: [] }]
  const seen = new Set([from.id])
  while (queue.length > 0) {
    const current = queue.shift()
    if (current.path.length - 1 >= maxDepth) continue
    for (const next of adjacency.get(current.id) ?? []) {
      if (seen.has(next.id)) continue
      const pathIds = [...current.path, next.id]
      const edgeList = [...current.edges, next.edge]
      if (next.id === to.id) {
        return {
          found: true,
          from: from.id,
          to: to.id,
          path: pathIds.map((id) => compactNode(model.byId.get(id))),
          edges: edgeList.map((edge) => ({ from: edge.from, to: edge.to, kind: edge.kind, line: edge.line ?? 0 })),
        }
      }
      seen.add(next.id)
      queue.push({ id: next.id, path: pathIds, edges: edgeList })
    }
  }
  return { found: false, from: from.id, to: to.id, path: [], edges: [], reason: `no path within depth ${maxDepth}` }
}

export function summarizeGraph(model, args = {}) {
  const maxChars = Number.isInteger(args.maxChars) && args.maxChars > 0 ? Math.min(args.maxChars, MAX_SUMMARY_CHARS) : 4000
  const files = model.nodeList.filter((node) => node.kind === 'file').sort((a, b) => a.path.localeCompare(b.path))
  const dirs = new Map()
  for (const file of files) {
    const top = file.path.includes('/') ? file.path.split('/')[0] : '.'
    const entry = dirs.get(top) ?? { dir: top, files: 0, symbols: 0 }
    entry.files += 1
    entry.symbols += (model.edges.filter((edge) => edge.from === file.id && edge.kind === 'contains').length)
    dirs.set(top, entry)
  }
  const dirRows = [...dirs.values()].sort((a, b) => b.files - a.files || a.dir.localeCompare(b.dir))
  const exported = model.nodeList
    .filter((node) => node.kind !== 'file' && node.kind !== 'module' && node.exported === true)
    .sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line)
  const hubs = model.nodeList
    .map((node) => ({
      node,
      degree: model.edges.reduce((sum, edge) => sum + (edge.from === node.id || edge.to === node.id ? 1 : 0), 0),
    }))
    .filter((entry) => entry.degree > 0 && entry.node.kind !== 'module')
    .sort((a, b) => b.degree - a.degree || a.node.id.localeCompare(b.node.id))
    .slice(0, 12)
  const lines = [
    `FLOW GRAPH SUMMARY — ${model.stats.files} files, ${model.stats.symbols} symbols, ${model.stats.modules} external modules, ${model.stats.edges} edges`,
    `languages: ${Object.entries(model.stats.byLanguage).sort((a, b) => b[1] - a[1]).map(([key, value]) => `${key}=${value}`).join(', ') || 'none'}`,
    'top-level:',
    ...dirRows.slice(0, 16).map((row) => `  ${row.dir}: ${row.files} files, ${row.symbols} symbols`),
    'exported symbols:',
    ...exported.slice(0, 24).map((node) => `  ${node.kind} ${node.name} — ${node.path}:${node.line}`),
    'central nodes:',
    ...hubs.map((entry) => `  ${entry.node.kind} ${entry.node.name} (${entry.node.path || entry.node.id}) degree=${entry.degree}`),
    'Use flow_graph_query / flow_graph_node / flow_graph_neighbors for bounded lookup; use flow_graph_path for relationships.',
  ]
  let text = lines.join('\n')
  if (text.length > maxChars) {
    text = `${text.slice(0, Math.max(0, maxChars - 32)).replace(/\s+$/u, '')}\n[summary truncated]`
  }
  return {
    text,
    chars: text.length,
    estimatedTokens: Math.ceil(text.length / 4),
    stats: model.stats,
  }
}

// ── Internal Keeper store (Keeper Agent records) ───────────────────────────

const MAX_KEEPER_RECORDS = 500
const MAX_KEEPER_FIELDS = {
  title: 200,
  summary: 4000,
  tag: 64,
  ref: 300,
}
const KEEPER_KINDS = new Set(['decision', 'rule-ref', 'summary', 'handoff', 'graph-index', 'note', 'research'])
export function containsKeeperSecret(text) {
  return containsSecretShape(text)
}

export async function loadKeeperRecords() {
  const file = keeperFilePath()
  try {
    const parsed = JSON.parse(await fs.readFile(file, 'utf8'))
    if (!parsed || !Array.isArray(parsed.records)) return []
    return parsed.records
  } catch (error) {
    if (error?.code === 'ENOENT') return []
    return []
  }
}

async function saveKeeperRecords(records) {
  const file = keeperFilePath()
  await writeJsonAtomic(file, {
    version: 1,
    updatedAt: new Date().toISOString(),
    records,
  })
}

function cleanText(value, field, maxLength, required = false) {
  if (value === undefined || value === null) {
    if (required) throw new Error(`${field} is required`)
    return ''
  }
  if (typeof value !== 'string') throw new Error(`${field} must be a string`)
  const text = value.trim()
  if (required && text === '') throw new Error(`${field} must be a non-empty string`)
  if (text.length > maxLength) throw new Error(`${field} must be at most ${maxLength} characters`)
  return text
}

const KEEPER_MARKDOWN_CATEGORIES = Object.freeze({
  decision: { file: 'decisions.md', title: 'Decisions' },
  'rule-ref': { file: 'rules.md', title: 'Rule References' },
  summary: { file: 'summaries.md', title: 'Summaries' },
  handoff: { file: 'handoffs.md', title: 'Handoffs' },
  'graph-index': { file: 'graph-index.md', title: 'Graph Index Snapshots' },
  note: { file: 'notes.md', title: 'Notes' },
  research: { file: 'research.md', title: 'Research Records' },
})

/** Project-local Keeper Markdown directory: <workspace>/.kentaur-flow/keeper/ */
export function keeperMarkdownDir(workspace) {
  if (typeof workspace !== 'string' || workspace.trim() === '') throw new Error('Keeper Markdown requires an absolute workspace path')
  const root = path.resolve(workspace)
  return path.join(root, '.kentaur-flow', 'keeper')
}

async function ensureProjectMarkdownDir(workspace) {
  const root = path.resolve(workspace)
  const flowDir = path.join(root, '.kentaur-flow')
  const keeperDir = path.join(flowDir, 'keeper')
  for (const [dir, label] of [[flowDir, '.kentaur-flow'], [keeperDir, '.kentaur-flow/keeper']]) {
    try {
      const stat = await fs.lstat(dir)
      if (stat.isSymbolicLink() || !stat.isDirectory()) {
        throw new Error(`${label} must be a real directory inside the project (symlinks are refused)`)
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
      await fs.mkdir(dir, { recursive: true, mode: 0o700 })
      await fs.chmod(dir, 0o700).catch(() => {})
    }
  }
  return keeperDir
}

async function assertKeeperMarkdownFile(file, label) {
  try {
    const stat = await fs.lstat(file)
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new Error(`${label} must be a regular file inside .kentaur-flow/keeper/ (symlinks are refused)`)
    }
    return true
  } catch (error) {
    if (error?.code === 'ENOENT') return false
    throw error
  }
}

/** Write/append one organized Markdown record under <workspace>/.kentaur-flow/keeper/. */
export async function writeKeeperMarkdownRecord(workspace, record) {
  const keeperDir = await ensureProjectMarkdownDir(workspace)
  const category = KEEPER_MARKDOWN_CATEGORIES[record.kind] ?? KEEPER_MARKDOWN_CATEGORIES.note
  const readme = path.join(keeperDir, 'README.md')
  const readmeText = [
    '# Kentaur Flow Keeper Knowledge Base',
    '',
    'Organized Markdown records maintained by the Keeper Agent (Custodian Mode).',
    'Records are grouped by kind; compact machine-readable copies live in the configured Keeper store.',
    '',
    '| File | Contents |',
    '|---|---|',
    ...Object.values(KEEPER_MARKDOWN_CATEGORIES).map((entry) => `| [${entry.file}](${entry.file}) | ${entry.title} |`),
    '',
  ].join('\n')
  if (!(await assertKeeperMarkdownFile(readme, 'keeper README.md'))) {
    await fs.writeFile(readme, readmeText, { mode: 0o600 })
    await fs.chmod(readme, 0o600).catch(() => {})
  }
  const target = path.join(keeperDir, category.file)
  if (!(await assertKeeperMarkdownFile(target, `keeper ${category.file}`))) {
    await fs.writeFile(target, `# ${category.title}\n\n`, { mode: 0o600 })
    await fs.chmod(target, 0o600).catch(() => {})
  }
  const lines = [
    `## [${record.id}] ${record.title}`,
    '',
    `- Kind: ${record.kind}`,
    `- Recorded: ${record.createdAt}`,
    `- Tags: ${(record.tags ?? []).length ? record.tags.join(', ') : 'none'}`,
    `- Refs: ${(record.refs ?? []).length ? record.refs.join(', ') : 'none'}`,
    `- Source: ${record.source ?? 'keeper'}`,
    '',
    record.summary,
    '',
  ].join('\n')
  await fs.appendFile(target, `${lines}\n`, { mode: 0o600 })
  await fs.chmod(target, 0o600).catch(() => {})
  return path.relative(path.resolve(workspace), target).split(path.sep).join('/')
}

export async function addKeeperRecord(input = {}, options = {}) {
  const kindRaw = cleanText(input.kind ?? 'note', 'kind', 40)
  const kind = KEEPER_KINDS.has(kindRaw) ? kindRaw : 'note'
  const title = cleanText(input.title, 'title', MAX_KEEPER_FIELDS.title, true)
  const summary = cleanText(input.summary, 'summary', MAX_KEEPER_FIELDS.summary, true)
  const tags = Array.isArray(input.tags)
    ? input.tags.map((tag) => cleanText(tag, 'tag', MAX_KEEPER_FIELDS.tag)).filter(Boolean).slice(0, 20)
    : []
  const refs = Array.isArray(input.refs)
    ? input.refs.map((ref) => cleanText(ref, 'ref', MAX_KEEPER_FIELDS.ref)).filter(Boolean).slice(0, 20)
    : []
  for (const [label, value] of [['title', title], ['summary', summary], ...tags.map((tag) => ['tag', tag]), ...refs.map((ref) => ['ref', ref])]) {
    if (containsKeeperSecret(value)) throw new Error(`${label} contains a secret-shaped literal; redact it as [REDACTED] before recording`)
  }
  const records = await loadKeeperRecords()
  const now = new Date().toISOString()
  const record = {
    id: `keep-${Date.now().toString(36)}-${sha256(`${title}|${now}|${records.length}`).slice(0, 8)}`,
    kind,
    title,
    summary,
    tags,
    refs,
    ...(typeof input.workspace === 'string' && input.workspace.trim() !== '' ? { workspace: path.resolve(input.workspace.trim()) } : {}),
    ...(typeof options.source === 'string' ? { source: options.source } : {}),
    createdAt: now,
    updatedAt: now,
  }
  const sourceName = typeof options.source === 'string' ? options.source : ''
  const shouldWriteProjectMarkdown = options.projectMarkdown === true || sourceName === 'custodian' || sourceName === 'kentaur-keeper'
  if (record.workspace && shouldWriteProjectMarkdown) {
    record.markdownFile = await writeKeeperMarkdownRecord(record.workspace, record)
  }
  records.push(record)
  const trimmed = records.length > MAX_KEEPER_RECORDS ? records.slice(records.length - MAX_KEEPER_RECORDS) : records
  await saveKeeperRecords(trimmed)
  return record
}

export async function searchKeeperRecords(args = {}) {
  const records = await loadKeeperRecords()
  const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : ''
  const kind = typeof args.kind === 'string' && args.kind.trim() !== '' ? args.kind.trim() : null
  const tag = typeof args.tag === 'string' && args.tag.trim() !== '' ? args.tag.trim().toLowerCase() : null
  const limit = clampLimit(args.limit, 20, MAX_QUERY_LIMIT)
  const matched = records.filter((record) => {
    if (kind !== null && record.kind !== kind) return false
    if (tag !== null && !(record.tags ?? []).some((item) => item.toLowerCase() === tag)) return false
    if (query !== '') {
      const haystack = `${record.title}\n${record.summary}\n${(record.tags ?? []).join(' ')}\n${(record.refs ?? []).join(' ')}`.toLowerCase()
      if (!haystack.includes(query)) return false
    }
    return true
  }).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
  const items = matched.slice(0, limit).map(compactKeeperRecord)
  return { query, kind: kind ?? '', tag: tag ?? '', total: matched.length, returned: items.length, items }
}

function compactKeeperRecord(record) {
  return {
    id: record.id,
    kind: record.kind,
    title: record.title,
    summary: record.summary,
    tags: record.tags ?? [],
    refs: record.refs ?? [],
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...(typeof record.markdownFile === 'string' ? { markdownFile: record.markdownFile } : {}),
  }
}

export async function getKeeperRecord(id) {
  const records = await loadKeeperRecords()
  const record = records.find((item) => item.id === id)
  return record ? compactKeeperRecord(record) : null
}

export async function keeperGraphIndex(workspace, model, generatedAt) {
  try {
    const summary = summarizeGraph(model, { maxChars: 1200 })
    return await addKeeperRecord({
      kind: 'graph-index',
      title: `Flow Graph indexed: ${path.basename(workspace)}`,
      summary: summary.text,
      tags: ['flow-graph', 'index', 'keeper-agent'],
      refs: [`workspace:${path.basename(workspace)}`, `generatedAt:${generatedAt}`],
      workspace,
    }, { source: 'keeper-agent' })
  } catch (error) {
    if (process.env.KENTAUR_FLOW_GRAPH_DEBUG || process.env.DSH_FLOW_GRAPH_DEBUG) console.error('[flow-graph] keeperGraphIndex failed:', error)
    return null
  }
}

export async function memoryBrief(workspace, args = {}) {
  const maxChars = Number.isInteger(args.maxChars) && args.maxChars > 0 ? Math.min(args.maxChars, MAX_SUMMARY_CHARS) : 4000
  const status = await graphStatus(workspace, { checkFreshness: false })
  let graphText = 'No native Flow Graph index exists yet. Codebase Editor (deep-scan-editor or wide-scan-editor) can run flow_graph_index to build one.'
  if (status.indexed) {
    const loaded = await loadWorkspaceGraph(workspace)
    if (loaded.model) {
      const summary = summarizeGraph(loaded.model, { maxChars: Math.max(800, maxChars - 1200) })
      graphText = `${summary.text}\nFreshness: ${status.fresh ? 'fresh' : 'stale'} (${status.stats.files} files, ${status.stats.symbols} symbols)`
    }
  }
  const recent = (await searchKeeperRecords({ limit: 8 })).items
  const recordLines = recent.length === 0
    ? 'No saved Keeper records.'
    : recent.map((record) => `- [${record.kind}] ${record.title}: ${record.summary.slice(0, 220).replace(/\s+/gu, ' ')}`).join('\n')
  let text = `KENTAUR FLOW MEMORY BRIEF\n\n${graphText}\n\nRECENT KEEPER RECORDS\n${recordLines}\n\nUse flow_graph_query/node/neighbors or flow_keeper_search for bounded detail instead of reading whole files.`
  if (text.length > maxChars) text = `${text.slice(0, Math.max(0, maxChars - 24)).replace(/\s+$/u, '')}\n[brief truncated]`
  return { text, chars: text.length, estimatedTokens: Math.ceil(text.length / 4), graphIndexed: status.indexed, graphFresh: status.indexed ? status.fresh : false, records: recent.length }
}

export const FLOW_GRAPH_LIMITS = Object.freeze({
  DEFAULT_MAX_FILES,
  DEFAULT_MAX_FILE_BYTES,
  MAX_QUERY_LIMIT,
  MAX_NEIGHBOR_LIMIT,
  MAX_SUMMARY_CHARS,
  MAX_EDGES,
  MAX_KEEPER_RECORDS,
  KEEPER_KINDS: [...KEEPER_KINDS],
})
