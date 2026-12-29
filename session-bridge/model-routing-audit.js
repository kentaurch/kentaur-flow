/**
 * Durable model-routing decision audit and cited benchmark evidence cache.
 * Stored under the shared KFlow ledger root outside the target workspace.
 */

import { promises as fs } from 'node:fs'
import path from 'node:path'

import { resolveKflowRunsRoot } from './role-audit.js'
import { trustedEvidenceSources } from './model-policy.js'
import { containsSecretShape } from '../opencode-kentaur-flow/src/secret-patterns.js'

export const MODEL_ROUTING_AUDIT_FILENAME = 'model-routing-audit.jsonl'
export const MODEL_ROUTING_EVIDENCE_FILENAME = 'model-routing-evidence.json'
export const MAX_EVIDENCE_ITEMS = 8
export const MAX_EVIDENCE_SUMMARY = 500
export const MAX_EVIDENCE_SOURCES = 8

export function resolveModelRoutingAuditPath(env = process.env) {
  return path.join(resolveKflowRunsRoot(env), MODEL_ROUTING_AUDIT_FILENAME)
}

export function resolveModelRoutingEvidencePath(env = process.env) {
  return path.join(resolveKflowRunsRoot(env), MODEL_ROUTING_EVIDENCE_FILENAME)
}

function validHttpUrl(value) {
  if (typeof value !== 'string' || value.trim() === '') return null
  try {
    const url = new URL(value.trim())
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

function isoOrNow(value) {
  if (typeof value === 'string' && value.trim() !== '') {
    const time = Date.parse(value)
    if (!Number.isNaN(time)) return new Date(time).toISOString()
  }
  return new Date().toISOString()
}

function normalizeScores(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const out = {}
  for (const [key, raw] of Object.entries(value)) {
    const n = Number(raw)
    if (typeof key === 'string' && key.trim() !== '' && Number.isFinite(n)) out[key.trim().slice(0, 80)] = n
  }
  return Object.keys(out).length > 0 ? out : null
}

/** Validate and normalize explicit benchmark/pricing evidence entries. */
export function normalizeBenchmarkEvidence(input, { policy = null } = {}) {
  if (input === undefined || input === null) return []
  if (!Array.isArray(input)) throw new Error('benchmarkEvidence must be an array')
  if (input.length > MAX_EVIDENCE_ITEMS) throw new Error(`benchmarkEvidence may contain at most ${MAX_EVIDENCE_ITEMS} entries`)
  const allowedHosts = new Set(trustedEvidenceSources(policy ?? undefined))
  return input.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`benchmarkEvidence[${index}] must be an object`)
    }
    const sourceUrl = validHttpUrl(item.sourceUrl ?? item.url)
    if (!sourceUrl) throw new Error(`benchmarkEvidence[${index}].sourceUrl must be a valid http(s) URL`)
    const host = new URL(sourceUrl).hostname.toLowerCase()
    if (allowedHosts.size > 0 && ![...allowedHosts].some((allowed) => host === allowed || host.endsWith(`.${allowed}`))) {
      throw new Error(`benchmarkEvidence[${index}].sourceUrl host ${host} is not a trusted benchmark source (${[...allowedHosts].join(', ')})`)
    }
    const summary = typeof item.summary === 'string' ? item.summary.trim() : ''
    if (summary === '') throw new Error(`benchmarkEvidence[${index}].summary is required`)
    if (containsSecretShape(summary)) throw new Error(`benchmarkEvidence[${index}].summary must not contain secret-shaped text`)
    return {
      sourceUrl,
      checkedAt: isoOrNow(item.checkedAt),
      summary: summary.slice(0, MAX_EVIDENCE_SUMMARY),
      scores: normalizeScores(item.scores),
    }
  })
}

async function readEvidenceFile(file, fsImpl = fs) {
  try {
    const raw = await fsImpl.readFile(file, 'utf8')
    if (raw.length > 512 * 1024) return { version: 1, updatedAt: null, models: {} }
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || typeof parsed.models !== 'object' || parsed.models === null) {
      return { version: 1, updatedAt: null, models: {} }
    }
    return { version: 1, updatedAt: parsed.updatedAt ?? null, models: parsed.models }
  } catch {
    return { version: 1, updatedAt: null, models: {} }
  }
}

/** Read compact cached evidence entries, newest first. */
export async function readModelRoutingEvidence({ env = process.env, limit = 20, fsImpl = fs } = {}) {
  const data = await readEvidenceFile(resolveModelRoutingEvidencePath(env), fsImpl)
  return Object.values(data.models)
    .filter((entry) => entry && typeof entry === 'object' && typeof entry.key === 'string')
    .sort((a, b) => String(b.checkedAt ?? '').localeCompare(String(a.checkedAt ?? '')))
    .slice(0, Math.max(0, limit))
}

export async function evidenceKeyFor(provider, model, { env = process.env, fsImpl = fs } = {}) {
  const file = resolveModelRoutingEvidencePath(env)
  const data = await readEvidenceFile(file, fsImpl)
  return data.models[`${provider}/${model}`] ?? null
}

/**
 * Append one model-routing audit record and merge cited evidence into the cache.
 * Returns { auditPath, evidencePath, evidenceKeys }.
 */
export async function appendModelRoutingAudit(record, evidenceEntries = [], { env = process.env, fsImpl = fs } = {}) {
  const root = resolveKflowRunsRoot(env)
  try {
    await fsImpl.mkdir(root, { recursive: true, mode: 0o700 })
  } catch (error) {
    throw error
  }
  const auditPath = resolveModelRoutingAuditPath(env)
  const evidencePath = resolveModelRoutingEvidencePath(env)
  const evidenceKeys = []
  const provider = record.provider ?? record.selected?.provider
  const model = record.model ?? record.selected?.model
  const key = typeof provider === 'string' && typeof model === 'string' ? `${provider}/${model}` : null
  if (evidenceEntries.length > 0) {
    if (key === null) throw new Error('model routing audit requires provider and model in the record or selected selection')
    const data = await readEvidenceFile(evidencePath, fsImpl)
    const now = new Date().toISOString()
    const prior = data.models[key]
    const sources = new Map()
    for (const old of Array.isArray(prior?.sources) ? prior.sources : []) {
      if (old?.sourceUrl) sources.set(`${old.sourceUrl}|${old.checkedAt ?? ''}`, old)
    }
    for (const entry of evidenceEntries) sources.set(`${entry.sourceUrl}|${entry.checkedAt}`, entry)
    const merged = [...sources.values()]
      .sort((a, b) => String(b.checkedAt ?? '').localeCompare(String(a.checkedAt ?? '')))
      .slice(0, MAX_EVIDENCE_SOURCES)
    data.updatedAt = now
    data.models[key] = {
      key,
      provider,
      model,
      checkedAt: merged[0]?.checkedAt ?? now,
      sources: merged,
      summary: merged[0]?.summary ?? null,
      scores: merged.reduce((acc, item) => ({ ...acc, ...(item.scores ?? {}) }), {}),
    }
    evidenceKeys.push(key)
    const temp = `${evidencePath}.tmp-${process.pid}-${Date.now()}`
    await fsImpl.writeFile(temp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 })
    await fsImpl.rename(temp, evidencePath)
  } else if (key !== null) {
    const data = await readEvidenceFile(evidencePath, fsImpl)
    if (data.models[key]) evidenceKeys.push(key)
  }
  const line = `${JSON.stringify({ ...record, evidenceKeys })}\n`
  await fsImpl.appendFile(auditPath, line, { encoding: 'utf8', mode: 0o600 })
  return { auditPath, evidencePath, evidenceKeys }
}
