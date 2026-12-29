#!/usr/bin/env node
/**
 * Sync the pinned public-apis/public-apis catalog used by
 * kflow_public_api_lookup.
 *
 * Default mode fetches the current master commit metadata and README from
 * GitHub, then writes capabilities/public-apis-catalog.json. For offline or
 * reproducible runs pass --from-readme <file> --source <json-file>, where the
 * source JSON contains repo, commit, commitDate, readmeUrl, readmeSha256,
 * license, and fetchedAt.
 */

import crypto from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const PUBLIC_APIS_REPO = 'https://github.com/public-apis/public-apis'
export const PUBLIC_APIS_LICENSE = 'MIT'
export const PUBLIC_APIS_CATALOG_VERSION = 1

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DEFAULT_OUTPUT = path.join(ROOT, 'capabilities', 'public-apis-catalog.json')
const TABLE_HEADER = ['API', 'Description', 'Auth', 'HTTPS', 'CORS']

const HTML_ENTITIES = Object.freeze({
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
})

function normalizeSpace(value) {
  return String(value ?? '').replace(/\s+/gu, ' ').trim()
}

function decodeHtml(value) {
  return String(value ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/giu, (match, entity) => {
    const lower = entity.toLowerCase()
    if (Object.prototype.hasOwnProperty.call(HTML_ENTITIES, lower)) return HTML_ENTITIES[lower]
    if (lower.startsWith('#x')) {
      const code = Number.parseInt(lower.slice(2), 16)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    if (lower.startsWith('#')) {
      const code = Number.parseInt(lower.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    return match
  })
}

function sanitizeText(value, maxLength = 600) {
  let text = decodeHtml(String(value ?? ''))
  text = text.replace(/<br\s*\/?>/giu, ' ')
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1')
  text = text.replace(/`+/gu, '')
  text = text.replace(/[*_~]+/gu, '')
  text = text.replace(/\p{Extended_Pictographic}\uFE0F?/gu, '')
  text = text.replace(/[\u0000-\u001f\u007f]/gu, ' ')
  text = normalizeSpace(text)
  return text.length > maxLength ? `${text.slice(0, maxLength - 1).trimEnd()}…` : text
}

function splitCells(line) {
  const trimmed = String(line ?? '').trim()
  if (!trimmed.includes('|')) return null
  const withoutLeading = trimmed.startsWith('|') ? trimmed.slice(1) : trimmed
  const withoutTrailing = withoutLeading.endsWith('|') ? withoutLeading.slice(0, -1) : withoutLeading
  return withoutTrailing.split('|').map((cell) => cell.trim())
}

function isSeparatorRow(cells) {
  return Array.isArray(cells) && cells.length >= 3 && cells.every((cell) => /^:?-{3,}:?$/u.test(cell.replace(/\s+/gu, '')))
}

function parseLinkCell(cell) {
  const trimmed = String(cell ?? '').trim()
  const start = trimmed.indexOf('[')
  const middle = trimmed.indexOf('](', start + 1)
  if (start !== 0 || middle < 0 || !trimmed.endsWith(')')) return null
  const name = sanitizeText(trimmed.slice(1, middle), 180)
  const url = trimmed.slice(middle + 2, -1).trim()
  if (name === '' || !/^https?:\/\//iu.test(url)) return null
  return { name, url }
}

function normalizeAuth(raw) {
  const value = String(raw ?? '').trim().replace(/`/gu, '')
  if (value === '' || value.toLowerCase() === 'unknown') return 'Unknown'
  if (value.toLowerCase() === 'no' || value.toLowerCase() === 'none') return 'No'
  if (value.toLowerCase() === 'apikey') return 'apiKey'
  if (value.toLowerCase() === 'oauth') return 'OAuth'
  return value
}

function normalizeCors(raw) {
  const value = String(raw ?? '').trim().replace(/`/gu, '')
  if (value.toLowerCase() === 'yes') return 'Yes'
  if (value.toLowerCase() === 'no') return 'No'
  return 'Unknown'
}

function normalizeHttps(raw) {
  const value = String(raw ?? '').trim().replace(/`/gu, '').toLowerCase()
  if (value === 'yes') return true
  if (value === 'no') return false
  return null
}

function validateSource(source) {
  if (!source || typeof source !== 'object') throw new Error('public-apis source metadata is required')
  const repo = typeof source.repo === 'string' ? source.repo.trim() : ''
  const commit = typeof source.commit === 'string' ? source.commit.trim() : ''
  const readmeSha256 = typeof source.readmeSha256 === 'string' ? source.readmeSha256.trim().toLowerCase() : ''
  if (repo === '') throw new Error('source.repo is required')
  if (!/^[0-9a-f]{40}$/u.test(commit)) throw new Error('source.commit must be a 40-character git SHA')
  if (!/^[0-9a-f]{64}$/u.test(readmeSha256)) throw new Error('source.readmeSha256 must be a SHA-256 hex digest')
  const commitDate = typeof source.commitDate === 'string' ? source.commitDate : ''
  const fetchedAt = typeof source.fetchedAt === 'string' ? source.fetchedAt : new Date().toISOString()
  const readmeUrl = typeof source.readmeUrl === 'string' && source.readmeUrl !== ''
    ? source.readmeUrl
    : `https://raw.githubusercontent.com/public-apis/public-apis/${commit}/README.md`
  return {
    repo,
    commit,
    commitDate,
    readmeUrl,
    readmeSha256,
    license: typeof source.license === 'string' && source.license !== '' ? source.license : PUBLIC_APIS_LICENSE,
    fetchedAt,
  }
}

/**
 * Parse the public-apis README markdown into a deterministic catalog object.
 * @param {string} markdown - README text from the pinned public-apis commit.
 * @param {{source: object}} options - provenance metadata for the snapshot.
 * @returns {object} catalog object with entries and provenance.
 */
export function parsePublicApisReadme(markdown, { source } = {}) {
  if (typeof markdown !== 'string' || markdown.trim() === '') throw new Error('public-apis README is empty')
  const metadata = validateSource(source)
  const lines = markdown.replace(/\r\n?/gu, '\n').split('\n')
  const entries = []
  let category = null
  let skippedRows = 0

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (line.startsWith('## ') && !line.startsWith('### ')) {
      category = null
      continue
    }
    if (line.startsWith('### ')) {
      category = sanitizeText(line.slice(4), 120)
      continue
    }
    const header = splitCells(line)
    if (header === null || header.length < 5) continue
    const normalizedHeader = header.slice(0, 5).map((cell) => cell.replace(/`/gu, '').trim())
    if (!TABLE_HEADER.every((expected, column) => normalizedHeader[column].toLowerCase() === expected.toLowerCase())) continue
    if (category === null || category === '' || category === 'APILayer APIs') continue
    let cursor = index + 1
    const maybeSeparator = splitCells(lines[cursor])
    if (isSeparatorRow(maybeSeparator)) cursor += 1
    while (cursor < lines.length) {
      const cells = splitCells(lines[cursor])
      if (cells === null || cells.length < 5) break
      if (isSeparatorRow(cells)) {
        cursor += 1
        continue
      }
      const link = parseLinkCell(cells[0])
      const description = sanitizeText(cells[1])
      const auth = normalizeAuth(cells[2])
      const https = normalizeHttps(cells[3])
      const cors = normalizeCors(cells[4])
      if (link === null || description === '' || https === null) {
        skippedRows += 1
      } else {
        entries.push({
          name: link.name,
          description,
          category,
          auth,
          https,
          cors,
          url: link.url,
        })
      }
      cursor += 1
    }
    index = cursor - 1
  }

  if (entries.length === 0) throw new Error('public-apis parser found no API entries')
  const categories = [...new Set(entries.map((entry) => entry.category))]
  const authValues = [...new Set(entries.map((entry) => entry.auth))].sort((a, b) => a.localeCompare(b))
  return {
    version: PUBLIC_APIS_CATALOG_VERSION,
    source: metadata,
    entryCount: entries.length,
    categoryCount: categories.length,
    authValues,
    categories,
    skippedRows,
    entries,
  }
}

/** Serialize the catalog with one entry per line for reviewable diffs. */
export function renderCatalogJson(catalog) {
  const head = {
    version: catalog.version,
    source: catalog.source,
    entryCount: catalog.entryCount,
    categoryCount: catalog.categoryCount,
    authValues: catalog.authValues,
    categories: catalog.categories,
  }
  const lines = ['{']
  const prefix = JSON.stringify(head, null, 2).split('\n').slice(1, -1)
  lines.push(...prefix.map((line) => `  ${line}`))
  lines[lines.length - 1] += ','
  lines.push('  "entries": [')
  for (let index = 0; index < catalog.entries.length; index += 1) {
    const comma = index + 1 < catalog.entries.length ? ',' : ''
    lines.push(`    ${JSON.stringify(catalog.entries[index])}${comma}`)
  }
  lines.push('  ]')
  lines.push('}')
  return `${lines.join('\n')}\n`
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

async function fetchLatestSnapshot() {
  const apiHeaders = { 'User-Agent': 'kflow-public-apis-sync', Accept: 'application/vnd.github+json' }
  const commitResponse = await fetch('https://api.github.com/repos/public-apis/public-apis/commits/master', { headers: apiHeaders })
  if (!commitResponse.ok) throw new Error(`GitHub commit lookup failed: HTTP ${commitResponse.status}`)
  const commit = await commitResponse.json()
  const sha = commit?.sha
  if (typeof sha !== 'string' || !/^[0-9a-f]{40}$/u.test(sha)) throw new Error('GitHub commit response missing SHA')
  const readmeUrl = `https://raw.githubusercontent.com/public-apis/public-apis/${sha}/README.md`
  const readmeResponse = await fetch(readmeUrl, { headers: { 'User-Agent': 'kflow-public-apis-sync' } })
  if (!readmeResponse.ok) throw new Error(`public-apis README fetch failed: HTTP ${readmeResponse.status}`)
  const bytes = Buffer.from(await readmeResponse.arrayBuffer())
  return {
    markdown: bytes.toString('utf8'),
    source: {
      repo: PUBLIC_APIS_REPO,
      commit: sha,
      commitDate: typeof commit?.commit?.committer?.date === 'string' ? commit.commit.committer.date : '',
      readmeUrl,
      readmeSha256: sha256(bytes),
      license: PUBLIC_APIS_LICENSE,
      fetchedAt: new Date().toISOString(),
    },
  }
}

function parseArgs(argv) {
  const options = { output: DEFAULT_OUTPUT, fromReadme: null, source: null }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--from-readme') options.fromReadme = argv[++index]
    else if (arg === '--source') options.source = argv[++index]
    else if (arg === '--output') options.output = argv[++index]
    else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/sync-public-apis.mjs [--from-readme FILE --source JSON] [--output FILE]')
      process.exit(0)
    } else {
      throw new Error(`unknown argument: ${arg}`)
    }
  }
  if ((options.fromReadme === null) !== (options.source === null)) {
    throw new Error('--from-readme and --source must be passed together')
  }
  return options
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  let markdown
  let source
  if (options.fromReadme !== null) {
    markdown = await fs.readFile(options.fromReadme, 'utf8')
    source = JSON.parse(await fs.readFile(options.source, 'utf8'))
    const actual = sha256(Buffer.from(markdown, 'utf8'))
    if (typeof source.readmeSha256 === 'string' && source.readmeSha256.toLowerCase() !== actual) {
      throw new Error(`README SHA-256 mismatch: expected ${source.readmeSha256}, got ${actual}`)
    }
    if (source.readmeSha256 === undefined) source.readmeSha256 = actual
  } else {
    const snapshot = await fetchLatestSnapshot()
    markdown = snapshot.markdown
    source = snapshot.source
  }
  const catalog = parsePublicApisReadme(markdown, { source })
  const output = path.resolve(options.output)
  await fs.mkdir(path.dirname(output), { recursive: true })
  await fs.writeFile(output, renderCatalogJson(catalog), 'utf8')
  console.log(`wrote ${output}`)
  console.log(`source ${catalog.source.repo}@${catalog.source.commit}`)
  console.log(`entries ${catalog.entryCount}; categories ${catalog.categoryCount}; auth ${catalog.authValues.join(', ')}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`sync-public-apis failed: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  })
}
