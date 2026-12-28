/**
 * Small shared runtime helpers, path roots and input validators for the KFlow
 * operations Host plugin.
 */

import { createHash } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'

import {
  MAX_QA_EVIDENCE_FILENAME,
  QA_EVIDENCE_FILENAME_RE,
  ToolInputError,
} from './constants.js'

export function nowIso() {
  return new Date().toISOString()
}

export function sha256Hex(value) {
  return createHash('sha256').update(value).digest('hex')
}

export function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

export function refuseSecret(label) {
  throw new ToolInputError(`${label} contains a secret-shaped literal; redact it as [REDACTED] before recording`)
}

export function requireNonEmptyString(value, name, maxLength = 8000) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ToolInputError(`${name} must be a non-empty string`)
  }
  const text = value.trim()
  if (text.length > maxLength) {
    throw new ToolInputError(`${name} must be at most ${maxLength} characters`)
  }
  return text
}

export function optionalBoolean(value, name, fallback) {
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') throw new ToolInputError(`${name} must be a boolean`)
  return value
}

export function optionalInteger(value, name, min, fallback) {
  if (value === undefined || value === null) return fallback
  if (!Number.isInteger(value) || value < min) {
    throw new ToolInputError(`${name} must be an integer >= ${min}`)
  }
  return value
}

export function isoTimestamp(value, name) {
  if (value === undefined) return nowIso()
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    throw new ToolInputError(`${name} must be an ISO-8601 timestamp string`)
  }
  return new Date(value).toISOString()
}

export function ledgerRoot() {
  if (process.env.DSH_KFLOW_RUNS_DIR) return path.resolve(process.env.DSH_KFLOW_RUNS_DIR)
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(path.resolve(home), 'kflow-runs')
}

export function rulebookRoot() {
  if (process.env.DSH_RULEBOOK_DIR) return path.resolve(process.env.DSH_RULEBOOK_DIR)
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(path.resolve(home), 'rulebook')
}

export function qaEvidenceRoot() {
  if (process.env.DSH_QA_EVIDENCE_DIR) return path.resolve(process.env.DSH_QA_EVIDENCE_DIR)
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(path.resolve(home), 'qa-evidence')
}


export function serviceOf(ctx, name) {
  return typeof ctx.get === 'function' ? ctx.get(name) : ctx[name]
}


export function validateQaEvidenceFilename(value) {
  const filename = requireNonEmptyString(value, 'filename', MAX_QA_EVIDENCE_FILENAME)
  if (!QA_EVIDENCE_FILENAME_RE.test(filename)) {
    throw new ToolInputError(
      'filename must be a relative path of safe segments (letters, digits, dot, underscore, @, hyphen; "/" separates directories; no leading "/" or traversal)',
    )
  }
  return filename
}

