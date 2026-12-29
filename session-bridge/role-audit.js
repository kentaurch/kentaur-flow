/**
 * Durable append-only audit ledger for Leader role-session verification and
 * quarantine actions. Stored outside the target workspace beside the KFlow run
 * ledgers so pre-G0 setup decisions remain recoverable and can be cited in G0
 * evidence.
 */

import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const ROLE_AUDIT_FILENAME = 'role-verification-audit.jsonl'

/** Resolve the shared KFlow audit/ledger root from environment overrides. */
export function resolveKflowRunsRoot(env = process.env) {
  const home = env?.DSH_HOME && String(env.DSH_HOME).trim() !== ''
    ? path.resolve(String(env.DSH_HOME))
    : path.join(os.homedir(), '.dsh')
  return env?.DSH_KFLOW_RUNS_DIR && String(env.DSH_KFLOW_RUNS_DIR).trim() !== ''
    ? path.resolve(String(env.DSH_KFLOW_RUNS_DIR))
    : path.join(home, 'kflow-runs')
}

/** Resolve the audit ledger path from the same environment roots as KFlow ledgers. */
export function resolveRoleAuditPath(env = process.env) {
  return path.join(resolveKflowRunsRoot(env), ROLE_AUDIT_FILENAME)
}

/** Append one JSONL audit record with owner-only permissions; returns the ledger path. */
export async function appendRoleVerificationAudit(record, { env = process.env, fsImpl = fs } = {}) {
  const file = resolveRoleAuditPath(env)
  const dir = path.dirname(file)
  await fsImpl.mkdir(dir, { recursive: true, mode: 0o700 })
  const line = `${JSON.stringify(record)}\n`
  await fsImpl.appendFile(file, line, { encoding: 'utf8', mode: 0o600 })
  return file
}
