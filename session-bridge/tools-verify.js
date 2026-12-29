/**
 * Leader-only role-session verification and quarantine.
 *
 * Verifies each current-roster root session against the expected agent preset,
 * workspace cwd, permission boundary, approved model/provider and naming title.
 * Mismatched current-roster sessions are quarantined: renamed to "." and
 * archived when the adapter supports archiveSession; the Leader session itself
 * is never quarantined.
 */

import path from 'node:path'

import { buildRoleSessionTitle, inferProjectCode, resolveProjectCode, roleTitleForPreset, validateProjectCode } from './naming.js'
import { appendRoleVerificationAudit } from './role-audit.js'
import { classifyModelRoute, loadModelRoutingPolicy } from './model-policy.js'
import { findValidModelApprovalSync } from './model-approval-ledger.js'
import { requireNonEmptyString, ToolInputError } from './tool-shared.js'

const READ_ONLY_ROLE_PRESETS = new Set([
  'kflow', 'orchestrator', 'designer', 'custodian', 'egm', 'tester', 'research', 'cybersecurity', 'teaching',
])

function optionalString(value, field, maxLength) {
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string') throw new ToolInputError(`${field} must be a string`)
  const text = value.trim()
  if (text === '') return null
  if (text.length > maxLength) throw new ToolInputError(`${field} must be at most ${maxLength} characters`)
  return text
}

function normalizeRoleEntry(entry, index) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    throw new ToolInputError(`roles[${index}] must be an object`)
  }
  const agentPreset = requireNonEmptyString(entry.agentPreset, `roles[${index}].agentPreset`, 100)
  if (agentPreset === 'tester') throw new ToolInputError(`roles[${index}]: Tester is a QA-only subagent, not a root role session`)
  if (agentPreset === 'kflow') throw new ToolInputError(`roles[${index}]: Leader (kflow) is not a role-session roster entry`)
  if (roleTitleForPreset(agentPreset) === null) throw new ToolInputError(`roles[${index}]: unknown role preset ${JSON.stringify(agentPreset)}`)
  const sessionId = requireNonEmptyString(entry.sessionId, `roles[${index}].sessionId`, 300)
  const provider = optionalString(entry.provider, `roles[${index}].provider`, 200)
  const model = optionalString(entry.model, `roles[${index}].model`, 200)
  if ((provider === null) !== (model === null)) throw new ToolInputError(`roles[${index}]: provider and model must be provided together`)
  if (provider !== null) {
    const classification = classifyModelRoute({ provider, model }, { policy: loadModelRoutingPolicy() })
    if (classification.status === 'banned') {
      throw new ToolInputError(`roles[${index}] model route ${provider}/${model} is unconditionally banned: ${classification.policyReason}`)
    }
    if (classification.status === 'excluded') {
      throw new ToolInputError(`roles[${index}].provider ${provider} is excluded from KFlow routing; select an eligible allowlisted model or a Leader-approved exception before verification`)
    }
  }
  const reasoningEffort = optionalString(entry.reasoningEffort, `roles[${index}].reasoningEffort`, 100)
  if (reasoningEffort !== null && (provider === null || model === null)) {
    throw new ToolInputError(`roles[${index}]: provider and model are required when reasoningEffort is set`)
  }
  const expectedPermission = optionalString(entry.expectedPermission, `roles[${index}].expectedPermission`, 100)
  return { agentPreset, sessionId, provider, model, reasoningEffort, expectedPermission }
}

function archiveSupport(adapter) {
  if (typeof adapter.supportsArchive === 'function') {
    try {
      return adapter.supportsArchive() === true
    } catch {
      return false
    }
  }
  return typeof adapter.archiveSession === 'function'
}

async function quarantineSession(adapter, sessionId, exec, context) {
  let renamedToDot = false
  let renamedTitle = null
  let archiveSupported = archiveSupport(adapter)
  let archived = false
  const errors = []
  try {
    const renamed = await adapter.rename({ sessionId, title: '.' }, exec.signal)
    renamedTitle = typeof renamed?.title === 'string' ? renamed.title : '.'
    if (renamedTitle === '.') renamedToDot = true
    else errors.push(`rename read-back mismatch: expected ".", got ${JSON.stringify(renamedTitle)}`)
  } catch (error) {
    errors.push(`rename "." failed: ${context.renderHarnessError(error, adapter.label)}`)
  }
  if (archiveSupported) {
    try {
      await adapter.archiveSession(sessionId, exec.signal)
      archived = true
    } catch (error) {
      errors.push(`archive failed: ${context.renderHarnessError(error, adapter.label)}`)
    }
  } else {
    errors.push('archive not supported by adapter (rename-to-dot fallback applied)')
  }
  return {
    renamedToDot,
    archived,
    archiveSupported,
    quarantineError: errors.length > 0 ? errors.join('; ').slice(0, 1000) : null,
    quarantined: renamedToDot || archived,
  }
}

export function createVerifyTools(context) {
  const {
    adapterById,
    bridgeRow,
    callerAgent,
    callerPreset,
    renderHarnessError,
  } = context

  return [
    {
      name: 'session_bridge_verify_roles',
      description:
        'Leader (kflow) only: verify current-roster root role sessions for the expected agent preset, workspace cwd, permission boundary, ' +
        'approved provider/model/reasoningEffort (owner-approved allowlist; non-allowlisted requires an active Leader-approved exception grant) and naming title when projectCode is provided. Automatically quarantine mismatched current-roster ' +
        'sessions by renaming the title to "." and archiving where supported (DSH workspaceRegistry archive when available); never quarantines ' +
        'the Leader session itself or unrelated sessions not in the roster. Returns per-role results and blocks dispatch until all roles verify.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Target harness id/code (defaults to dsh).' },
          cwd: { type: 'string', minLength: 1, description: 'Expected absolute workspace/project directory for every role session.' },
          projectCode: { type: 'string', description: 'Optional project code used to verify the (Harness Code) - (Project Code): (Role) title.' },
          quarantineMismatches: { type: 'boolean', description: 'Quarantine mismatched current-roster sessions (default true). Set false for check-only.' },
          roles: {
            type: 'array',
            minItems: 1,
            items: {
              type: 'object',
              properties: {
                agentPreset: { type: 'string' },
                sessionId: { type: 'string' },
                provider: { type: 'string' },
                model: { type: 'string' },
                reasoningEffort: { type: 'string' },
                expectedPermission: { type: 'string' },
              },
              required: ['agentPreset', 'sessionId'],
              additionalProperties: false,
            },
          },
        },
        required: ['cwd', 'roles'],
        additionalProperties: false,
      },
      timeoutMs: 60000,
      output: {
        schema: {
          type: 'object',
          properties: {
            ok: { type: 'boolean' },
            allVerified: { type: 'boolean' },
            harness: { type: 'string' },
            harnessCode: { type: 'string' },
            cwd: { type: 'string' },
            projectCode: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            verifiedCount: { type: 'integer' },
            quarantinedCount: { type: 'integer' },
            failedCount: { type: 'integer' },
            audit: {
              type: 'object',
              properties: {
                recorded: { type: 'boolean' },
                path: { type: 'string' },
                error: { oneOf: [{ type: 'string' }, { type: 'null' }] },
              },
              required: ['recorded', 'path', 'error'],
              additionalProperties: false,
            },
            results: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  agentPreset: { type: 'string' },
                  sessionId: { type: 'string' },
                  status: { type: 'string' },
                  ok: { type: 'boolean' },
                  mismatches: { type: 'array', items: { type: 'string' } },
                  actualPreset: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                  title: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                  cwd: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                  permissionPreset: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                  provider: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                  model: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                  reasoningEffort: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                  workspace: {
                    oneOf: [
                      {
                        type: 'object',
                        properties: {
                          workspaceId: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                          workspacePath: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                          workspaceTitle: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                          registered: { type: 'boolean' },
                          attached: { type: 'boolean' },
                          repaired: { type: 'boolean' },
                          created: { type: 'boolean' },
                          error: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                        },
                        required: ['workspaceId', 'workspacePath', 'workspaceTitle', 'registered', 'attached', 'repaired', 'created', 'error'],
                        additionalProperties: false,
                      },
                      { type: 'null' },
                    ],
                  },
                  renamedToDot: { type: 'boolean' },
                  archived: { type: 'boolean' },
                  archiveSupported: { type: 'boolean' },
                  quarantineError: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                },
                required: [
                  'agentPreset', 'sessionId', 'status', 'ok', 'mismatches', 'actualPreset', 'title', 'cwd',
                  'permissionPreset', 'provider', 'model', 'reasoningEffort', 'workspace', 'renamedToDot', 'archived',
                  'archiveSupported', 'quarantineError',
                ],
                additionalProperties: false,
              },
            },
          },
          required: ['ok', 'allVerified', 'harness', 'harnessCode', 'cwd', 'projectCode', 'verifiedCount', 'quarantinedCount', 'failedCount', 'audit', 'results'],
          additionalProperties: false,
        },
        render(_args, value) {
          const lines = [
            `session_bridge_verify_roles: allVerified=${value.allVerified} verified=${value.verifiedCount} quarantined=${value.quarantinedCount} failed=${value.failedCount} harness=${value.harnessCode} cwd=${value.cwd}`,
            `audit=${value.audit.recorded ? 'recorded' : 'NOT-RECORDED'} path=${value.audit.path}${value.audit.error ? ` error=${value.audit.error}` : ''}`,
          ]
          for (const row of value.results) {
            const workspaceNote = row.workspace
              ? ` workspace=${row.workspace.workspaceId ?? 'unregistered'}${row.workspace.repaired ? ' repaired' : ''}${row.workspace.created ? ' created' : ''}${row.workspace.attached ? '' : ' not-attached'}${row.workspace.error ? ` workspaceError=${row.workspace.error}` : ''}`
              : ''
            lines.push(`- ${row.agentPreset} ${row.sessionId}: ${row.status}${row.mismatches.length ? ` [${row.mismatches.join('; ')}]` : ''}${workspaceNote}${row.renamedToDot ? ' renamed="."' : ''}${row.archived ? ' archived=true' : ''}${row.quarantineError ? ` note=${row.quarantineError}` : ''}`)
          }
          return [{ type: 'text', text: lines.join('\n') }]
        },
      },
      async execute(args, exec) {
        const caller = callerAgent(exec)
        if (callerPreset(exec) !== 'kflow') {
          throw new ToolInputError(`session_bridge_verify_roles requires Leader (kflow); active preset: ${callerPreset(exec) ?? 'unknown'}`)
        }
        const adapter = adapterById(args?.harness)
        const expectedCwd = path.resolve(requireNonEmptyString(args?.cwd, 'cwd', 4096))
        if (!path.isAbsolute(requireNonEmptyString(args?.cwd, 'cwd', 4096))) throw new ToolInputError('cwd must be an absolute path')
        const rawProjectCode = typeof args?.projectCode === 'string' && args.projectCode.trim() !== '' ? args.projectCode.trim() : null
        let projectCode = rawProjectCode === null ? null : validateProjectCode(rawProjectCode)
        if (rawProjectCode !== null && projectCode === null) {
          throw new ToolInputError('projectCode must be 2-8 uppercase letters/digits starting with a letter')
        }
        if (projectCode === null) {
          try {
            const resolved = await resolveProjectCode(expectedCwd)
            projectCode = resolved?.code ?? null
          } catch {
            projectCode = null
          }
          if (projectCode === null) projectCode = inferProjectCode(expectedCwd)
        }
        if (projectCode === null) {
          throw new ToolInputError('projectCode could not be resolved from workspace config or folder name; pass projectCode so the role-session title can be verified')
        }
        if (!Array.isArray(args?.roles) || args.roles.length === 0 || args.roles.length > 20) {
          throw new ToolInputError('roles must be a non-empty array of at most 20 role entries')
        }
        const quarantineMismatches = args?.quarantineMismatches !== false
        const roles = args.roles.map((entry, index) => normalizeRoleEntry(entry, index))
        const seen = new Set()
        for (const role of roles) {
          if (seen.has(role.agentPreset)) throw new ToolInputError(`duplicate role ${role.agentPreset} in verify request`)
          seen.add(role.agentPreset)
          if (role.sessionId === caller.session.id) {
            throw new ToolInputError(`the Leader session (${caller.session.id}) cannot be verified or quarantined as a role session`)
          }
        }
        let listed
        try {
          listed = await adapter.list({}, exec.signal)
        } catch (error) {
          throw new ToolInputError(renderHarnessError(error, adapter.label))
        }
        const items = Array.isArray(listed?.items) ? listed.items : []
        const byId = new Map(items.map((item) => [item?.sessionId, item]))
        const results = []
        for (const role of roles) {
          const item = byId.get(role.sessionId)
          const base = {
            agentPreset: role.agentPreset,
            sessionId: role.sessionId,
            status: 'not-found',
            ok: false,
            mismatches: ['session was not found in the adapter session list'],
            actualPreset: null,
            title: null,
            cwd: null,
            permissionPreset: null,
            provider: null,
            model: null,
            reasoningEffort: null,
            workspace: null,
            renamedToDot: false,
            archived: false,
            archiveSupported: archiveSupport(adapter),
            quarantineError: null,
          }
          if (!item) {
            results.push(base)
            continue
          }
          if (item.origin === 'subagent') {
            base.status = 'invalid-target'
            base.mismatches = ['target is a subagent child; role sessions must be root sessions']
            results.push(base)
            continue
          }
          let row
          try {
            row = bridgeRow(item, adapter)
          } catch (error) {
            base.status = 'inspect-failed'
            base.mismatches = [`could not read session metadata: ${error instanceof Error ? error.message : String(error)}`]
            results.push(base)
            continue
          }
          const mismatches = []
          if (row.agentPreset !== role.agentPreset) {
            mismatches.push(`preset mismatch: expected ${role.agentPreset}, got ${row.agentPreset ?? 'unknown'}`)
          }
          const rowCwd = typeof row.cwd === 'string' && row.cwd.trim() !== '' ? path.resolve(row.cwd) : null
          if (rowCwd === null || rowCwd !== expectedCwd) {
            mismatches.push(`cwd mismatch: expected ${expectedCwd}, got ${row.cwd ?? 'unknown'}`)
          }
          const expectedPermission = role.expectedPermission ?? (READ_ONLY_ROLE_PRESETS.has(role.agentPreset) ? 'read-only' : null)
          if (expectedPermission !== null && row.permissionPreset !== expectedPermission) {
            mismatches.push(`permission mismatch: expected ${expectedPermission}, got ${row.permissionPreset ?? 'unknown'}`)
          }
          if (expectedPermission === null && row.permissionPreset === 'read-only') {
            mismatches.push('permission mismatch: writer/editor role session must not be locked read-only')
          }
          if (expectedPermission === null && (row.permissionPreset === null || row.permissionPreset === undefined)) {
            mismatches.push('permission mismatch: writer/editor role permission preset is unknown')
          }
          if (role.provider !== null && row.provider !== role.provider) {
            mismatches.push(`provider mismatch: expected ${role.provider}, got ${row.provider ?? 'unknown'}`)
          }
          if (typeof row.provider === 'string' && typeof row.model === 'string') {
            const actualPolicy = loadModelRoutingPolicy()
            const actualClassification = classifyModelRoute({ provider: row.provider, model: row.model }, { policy: actualPolicy })
            if (actualClassification.status === 'banned') {
              mismatches.push(`model policy violation: ${row.provider}/${row.model} is banned (${actualClassification.bannedVendor?.label ?? 'banned vendor'})`)
            } else if (actualClassification.status === 'excluded') {
              mismatches.push(`provider policy violation: ${row.provider} is excluded from KFlow routing`)
            } else if (actualClassification.status === 'approval-required') {
              const grant = findValidModelApprovalSync({
                provider: row.provider,
                model: row.model,
                role: row.agentPreset ?? role.agentPreset,
                sessionId: role.sessionId,
              }, { env: context.deps?.env ?? process.env })
              if (!grant) {
                mismatches.push(`model policy violation: ${row.provider}/${row.model} is not on the owner-approved allowlist and has no active Leader-approved exception grant`)
              }
            }
          }
          if (role.model !== null && row.model !== role.model) {
            mismatches.push(`model mismatch: expected ${role.model}, got ${row.model ?? 'unknown'}`)
          }
          if (role.reasoningEffort !== null && row.reasoningEffort !== role.reasoningEffort) {
            mismatches.push(`reasoningEffort mismatch: expected ${role.reasoningEffort}, got ${row.reasoningEffort ?? 'default'}`)
          }
          if (projectCode !== null) {
            const expectedTitle = buildRoleSessionTitle({ harness: adapter.id, projectCode, agentPreset: role.agentPreset })
            if (expectedTitle !== null && row.title !== expectedTitle) {
              mismatches.push(`title mismatch: expected ${JSON.stringify(expectedTitle)}, got ${JSON.stringify(row.title)}`)
            }
          }
          let workspace = null
          if (rowCwd === expectedCwd && typeof adapter.workspaceMembership === 'function') {
            try {
              const before = await adapter.workspaceMembership(role.sessionId, expectedCwd)
              if (before !== null && before !== undefined) {
                workspace = {
                  workspaceId: before.workspaceId ?? null,
                  workspacePath: before.workspacePath ?? null,
                  workspaceTitle: before.workspaceTitle ?? null,
                  registered: before.registered === true,
                  attached: before.attached === true,
                  repaired: false,
                  created: false,
                  error: null,
                }
                if (mismatches.length === 0 && !workspace.attached) {
                  if (!quarantineMismatches) {
                    mismatches.push(`workspace grouping mismatch: session is not attached to workspace ${workspace.workspaceId ?? '(unregistered)'} for ${expectedCwd}`)
                  } else if (typeof adapter.ensureSessionWorkspace === 'function') {
                    try {
                      const after = await adapter.ensureSessionWorkspace(role.sessionId, expectedCwd)
                      workspace = {
                        workspaceId: after.workspaceId ?? workspace.workspaceId,
                        workspacePath: after.workspacePath ?? workspace.workspacePath,
                        workspaceTitle: after.workspaceTitle ?? workspace.workspaceTitle,
                        registered: after.registered !== false,
                        attached: after.attached === true,
                        repaired: after.repaired === true,
                        created: after.workspaceCreated === true,
                        error: null,
                      }
                      if (!workspace.attached) {
                        mismatches.push('workspace grouping mismatch: automatic workspace attach did not confirm membership')
                      }
                    } catch (error) {
                      workspace.error = context.renderHarnessError(error, adapter.label)
                      mismatches.push(`workspace grouping repair failed: ${workspace.error}`)
                    }
                  } else {
                    mismatches.push('workspace grouping mismatch: adapter cannot attach sessions to workspaces')
                  }
                }
              }
            } catch (error) {
              workspace = {
                workspaceId: null,
                workspacePath: null,
                workspaceTitle: null,
                registered: false,
                attached: false,
                repaired: false,
                created: false,
                error: context.renderHarnessError(error, adapter.label),
              }
              mismatches.push(`workspace grouping verification failed: ${workspace.error}`)
            }
          }
          base.actualPreset = row.agentPreset ?? null
          base.title = row.title ?? null
          base.cwd = row.cwd ?? null
          base.permissionPreset = row.permissionPreset ?? null
          base.provider = row.provider ?? null
          base.model = row.model ?? null
          base.reasoningEffort = row.reasoningEffort ?? null
          base.workspace = workspace
          base.mismatches = mismatches
          if (mismatches.length === 0) {
            results.push({ ...base, status: 'verified', ok: true })
            continue
          }
          base.mismatches = mismatches
          if (!quarantineMismatches) {
            results.push({ ...base, status: 'mismatch' })
            continue
          }
          const quarantine = await quarantineSession(adapter, role.sessionId, exec, context)
          results.push({
            ...base,
            status: quarantine.quarantined ? 'quarantined' : 'quarantine-failed',
            ok: false,
            renamedToDot: quarantine.renamedToDot,
            archived: quarantine.archived,
            archiveSupported: quarantine.archiveSupported,
            quarantineError: quarantine.quarantineError,
          })
        }
        const verifiedCount = results.filter((row) => row.status === 'verified').length
        const quarantinedCount = results.filter((row) => row.status === 'quarantined').length
        const failedCount = results.length - verifiedCount - quarantinedCount
        const allVerified = verifiedCount === results.length
        const clean = (value) => typeof value === 'string' ? context.redactSecrets(value).slice(0, 1000) : value
        const auditRecord = {
          at: new Date().toISOString(),
          type: 'role-session-verification',
          callerSessionId: caller.session.id,
          harness: adapter.id,
          harnessCode: adapter.code,
          cwd: clean(expectedCwd),
          projectCode,
          quarantineMismatches,
          allVerified,
          verifiedCount,
          quarantinedCount,
          failedCount,
          results: results.map((row) => ({
            agentPreset: row.agentPreset,
            sessionId: row.sessionId,
            status: row.status,
            ok: row.ok,
            mismatches: row.mismatches.map(clean),
            actualPreset: row.actualPreset,
            title: clean(row.title),
            cwd: clean(row.cwd),
            permissionPreset: row.permissionPreset,
            provider: clean(row.provider),
            model: clean(row.model),
            reasoningEffort: row.reasoningEffort,
            workspace: row.workspace
              ? {
                  workspaceId: clean(row.workspace.workspaceId),
                  workspacePath: clean(row.workspace.workspacePath),
                  workspaceTitle: clean(row.workspace.workspaceTitle),
                  registered: row.workspace.registered,
                  attached: row.workspace.attached,
                  repaired: row.workspace.repaired,
                  created: row.workspace.created,
                  error: clean(row.workspace.error),
                }
              : null,
            renamedToDot: row.renamedToDot,
            archived: row.archived,
            archiveSupported: row.archiveSupported,
            quarantineError: clean(row.quarantineError),
          })),
        }
        let audit = { recorded: false, path: '', error: null }
        try {
          audit = {
            recorded: true,
            path: await appendRoleVerificationAudit(auditRecord, { env: context.deps?.env ?? process.env }),
            error: null,
          }
        } catch (error) {
          audit = {
            recorded: false,
            path: '',
            error: context.renderHarnessError(error, 'Role audit ledger'),
          }
        }
        return {
          ok: allVerified,
          allVerified,
          harness: adapter.id,
          harnessCode: adapter.code,
          cwd: expectedCwd,
          projectCode,
          verifiedCount,
          quarantinedCount,
          failedCount,
          audit,
          results,
        }
      },
    },
  ]
}
