/** Leader-led automatic/manual role session provisioning with model policy approval. */

import { isAbsolute } from 'node:path'

import { chooseModelCandidate, loadModelRoutingPolicy } from './model-policy.js'
import { evaluateTaskModelPolicy, resolveTaskTier } from './model-budget.js'
import { inferProjectCode, resolveProjectCode, roleTitleForPreset, buildRoleSessionTitle } from './naming.js'
import { ROLE_LABELS, ToolInputError, requireNonEmptyString } from './tool-shared.js'

const AUTO_LABEL = 'Create automatically under workspace (Recommended)'
const MANUAL_LABEL = 'Provide session IDs manually'
const APPROVE_LABEL = 'Approve'

function normalizeRoleCandidate(role, index) {
  if (!role || typeof role !== 'object' || Array.isArray(role)) {
    throw new ToolInputError(`roles[${index}] must be an object containing agentPreset and modelCandidates`)
  }
  const agentPreset = requireNonEmptyString(role.agentPreset, `roles[${index}].agentPreset`, 100)
  const candidates = Array.isArray(role.modelCandidates) && role.modelCandidates.length > 0
    ? role.modelCandidates
    : (role.candidate && typeof role.candidate === 'object' ? [role.candidate] : [])
  if (candidates.length === 0) {
    throw new ToolInputError(
      `roles[${index}] (${agentPreset}) requires modelCandidates with provider/model from the owner-approved allowlist ` +
      '(from the configured harness model list plus cited benchmark/pricing research)',
    )
  }
  return { agentPreset, candidates }
}

function isInsideOrSame(target, base) {
  if (!isAbsolute(target) || !isAbsolute(base)) return false
  const baseNorm = base.replace(/\/+$/u, '') || '/'
  const targetNorm = target.replace(/\/+$/u, '') || '/'
  return targetNorm === baseNorm || targetNorm.startsWith(`${baseNorm}/`)
}

export function createBootstrapTools(context) {
  const {
    adapterById,
    appendModelRoutingAudit,
    askHumanQuestion,
    autoCreatedSessions,
    callerAgent,
    deps,
    normalizeBenchmarkEvidence,
    pauseError,
    selectSessionModel,
    taskProfileForPreset,
    validateModelSelection,
  } = context

  return [
    {
      name: 'session_bridge_bootstrap_roles',
      description:
        'Leader (kflow) only: canonicalize the Leader title, ask whether to create role sessions automatically under the Leader workspace/project or use manual session IDs, ' +
        'and when automatic roles are supplied evaluate Leader-chosen model candidates against the default-deny owner-approved allowlist policy ' +
        '(banned vendors, excluded providers and all non-allowlisted routes are refused for automatic selection). Allowlisted models are chosen and applied automatically by Leader ' +
        'without a separate model approval; one batch human approval card approves creating/renaming the role sessions only. Non-allowlisted exceptions are never auto-selected here: ' +
        'Leader must use session_bridge_select_model with three fresh human confirmations per named model/role/task. Never spawns subagents or creates Tester root sessions.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Target harness id/code (defaults to dsh). Live create support is required.' },
          cwd: { type: 'string', description: 'Optional absolute project/workspace directory; must be the Leader current workspace or inside it.' },
          projectCode: { type: 'string', description: 'Optional project code such as KT/KS; otherwise resolved from workspace .kentaur-flow.json.' },
          mode: { type: 'string', enum: ['ask', 'automatic', 'manual'], description: 'Provisioning mode; default ask shows the human UI choice.' },
          taskTier: { type: 'string', enum: ['easy', 'normal', 'hard'], description: 'Task difficulty tier used to evaluate automatic role model candidates; defaults to policy defaultTaskTier (normal).' },
          roles: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                agentPreset: { type: 'string' },
                modelCandidates: { type: 'array', items: { type: 'object', additionalProperties: true } },
                candidate: { type: 'object', additionalProperties: true },
              },
              required: ['agentPreset'],
              additionalProperties: true,
            },
          },
        },
        required: [],
        additionalProperties: false,
      },
      timeoutMs: 120000,
      output: {
        schema: {
          type: 'object',
          properties: {
            mode: { type: 'string' },
            approved: { type: 'boolean' },
            harness: { type: 'string' },
            harnessCode: { type: 'string' },
            cwd: { type: 'string' },
            projectCode: { type: 'string' },
            projectCodeSource: { type: 'string' },
            leaderTitle: { type: 'string' },
            workspaceId: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            workspacePath: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            workspaceTitle: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            workspaceCreated: { type: 'boolean' },
            sessions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  agentPreset: { type: 'string' },
                  sessionId: { type: 'string' },
                  title: { type: 'string' },
                  provider: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                  model: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                  reasoningEffort: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                  tier: { type: 'string' },
                  policyReason: { type: 'string' },
                },
                required: ['agentPreset', 'sessionId', 'title', 'provider', 'model', 'reasoningEffort', 'tier', 'policyReason'],
                additionalProperties: false,
              },
            },
            modelAudit: {
              type: 'object',
              properties: {
                recorded: { type: 'boolean' },
                path: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                evidencePath: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                errors: { type: 'array', items: { type: 'string' } },
              },
              required: ['recorded', 'path', 'evidencePath', 'errors'],
              additionalProperties: false,
            },
            instructions: { type: 'string' },
          },
          required: ['mode', 'approved', 'harness', 'harnessCode', 'cwd', 'projectCode', 'projectCodeSource', 'leaderTitle', 'workspaceId', 'workspacePath', 'workspaceTitle', 'workspaceCreated', 'sessions', 'instructions'],
          additionalProperties: false,
        },
        render(_args, value) {
          const lines = [
            `session_bridge_bootstrap_roles: mode=${value.mode} approved=${value.approved} harness=${value.harnessCode} cwd=${value.cwd} project=${value.projectCode} (${value.projectCodeSource}) leaderTitle=${JSON.stringify(value.leaderTitle)} workspace=${value.workspaceId ?? 'n/a'}${value.workspaceCreated ? ' (created)' : ''}`,
          ]
          for (const session of value.sessions) {
            lines.push(`- ${session.agentPreset}: ${session.sessionId} ${JSON.stringify(session.title)} model=${session.provider ?? '?'}/${session.model ?? '?'}${session.reasoningEffort ? `:${session.reasoningEffort}` : ''} tier=${session.tier} (${session.policyReason})`)
          }
          if (value.modelAudit) {
            lines.push(`Model routing audit: recorded=${value.modelAudit.recorded} path=${value.modelAudit.path ?? 'n/a'} evidence=${value.modelAudit.evidencePath ?? 'n/a'}${value.modelAudit.errors.length ? ` errors=${value.modelAudit.errors.join('; ')}` : ''}`)
          }
          if (value.instructions) lines.push(value.instructions)
          return [{ type: 'text', text: lines.join('\n') }]
        },
      },
      async execute(args, exec) {
        const caller = callerAgent(exec)
        if (context.callerPreset(exec) !== 'kflow') {
          throw new ToolInputError(`session_bridge_bootstrap_roles requires Leader (kflow); active preset: ${context.callerPreset(exec) ?? 'unknown'}`)
        }
        const adapter = adapterById(args?.harness)
        if (typeof adapter.create !== 'function') {
          throw new ToolInputError(`${adapter.label} adapter does not support live session creation; choose manual session IDs instead`)
        }
        const leaderCwdRaw = caller?.session?.header?.cwd
        if (typeof leaderCwdRaw !== 'string' || !isAbsolute(leaderCwdRaw)) {
          throw new ToolInputError('Leader session has no absolute workspace cwd; cannot provision role sessions under the current project')
        }
        const requestedCwd = args?.cwd === undefined || args.cwd === null || args.cwd === ''
          ? leaderCwdRaw
          : requireNonEmptyString(args.cwd, 'cwd', 4096)
        if (!isAbsolute(requestedCwd) || !isInsideOrSame(requestedCwd, leaderCwdRaw)) {
          throw new ToolInputError('automatic session creation must use the Leader current workspace/project folder (or a folder inside it)')
        }
        const cwd = requestedCwd
        let project
        try {
          project = await resolveProjectCode(cwd, args?.projectCode)
        } catch (error) {
          throw new ToolInputError(error instanceof Error ? error.message : String(error))
        }
        if (!project) {
          const inferred = inferProjectCode(cwd)
          if (inferred !== null) project = { code: inferred, source: 'inferred' }
        }
        if (!project) {
          throw new ToolInputError('project code missing: pass projectCode or configure {"projectCode":"KT"} in .kentaur-flow.json')
        }
        const leaderTitle = buildRoleSessionTitle({ harness: adapter.id, projectCode: project.code, agentPreset: 'kflow' })
        if (leaderTitle === null) throw new ToolInputError(`cannot build Leader session title for harness ${adapter.id} and project ${project.code}`)
        if (typeof adapter.rename !== 'function') {
          throw new ToolInputError(`${adapter.label} adapter does not expose rename(); cannot canonicalize the Leader session title`)
        }
        let leaderRenamed
        try {
          leaderRenamed = await adapter.rename({ sessionId: caller.session.id, title: leaderTitle }, exec.signal)
        } catch (error) {
          throw new ToolInputError(`renaming Leader session to ${JSON.stringify(leaderTitle)} failed: ${context.renderHarnessError(error, adapter.label)}`)
        }
        const acceptedLeaderTitle = typeof leaderRenamed?.title === 'string' ? leaderRenamed.title : leaderTitle
        if (acceptedLeaderTitle !== leaderTitle) {
          throw new ToolInputError(`Leader session rename read-back mismatch: requested ${JSON.stringify(leaderTitle)} but accepted ${JSON.stringify(acceptedLeaderTitle)}`)
        }

        let mode = typeof args?.mode === 'string' ? args.mode : 'ask'
        if (!['ask', 'automatic', 'manual'].includes(mode)) throw new ToolInputError('mode must be ask, automatic, or manual')
        if (mode === 'ask') {
          const selected = await askHumanQuestion(exec, {
            id: 'bootstrap-session-mode',
            header: 'Provision role sessions?',
            question: 'How should Kentaur Flow create the needed role chat sessions for this workspace/project? Automatic creation uses this workspace folder and Leader selects compliant models automatically; manual lets you provide existing chat session IDs.',
            options: [
              { label: AUTO_LABEL, description: 'Leader selects owner-approved allowlisted task-fit models automatically and creates role sessions after one human approval for session creation.' },
              { label: MANUAL_LABEL, description: 'Do not create sessions; the human will provide existing chat session IDs for inspection.' },
            ],
          })
          if (selected === null) throw pauseError('human did not select an exact provisioning mode; paused with no session created')
          mode = selected === AUTO_LABEL ? 'automatic' : 'manual'
        }
        if (mode === 'manual') {
          return {
            mode: 'manual',
            approved: false,
            harness: adapter.id,
            harnessCode: adapter.code,
            cwd,
            projectCode: project.code,
            projectCodeSource: project.source,
            leaderTitle,
            workspaceId: null,
            workspacePath: null,
            workspaceTitle: null,
            workspaceCreated: false,
            sessions: [],
            instructions: `Leader session title set to ${JSON.stringify(leaderTitle)}. Ask the human for existing root chat session IDs per role (never for model choices); Leader selects and applies the best owner-approved allowlisted model per role automatically using session_bridge_models + cited benchmark evidence, then verifies with session_bridge_verify_roles (preset, cwd, permission, model, title, workspace grouping) before G0. Non-allowlisted routes are blocked by default and require Leader-only triple human approval via session_bridge_select_model. No sessions were created.`,
          }
        }
        if (!Array.isArray(args?.roles) || args.roles.length === 0) {
          return {
            mode: 'automatic',
            approved: false,
            harness: adapter.id,
            harnessCode: adapter.code,
            cwd,
            projectCode: project.code,
            projectCodeSource: project.source,
            leaderTitle,
            workspaceId: null,
            workspacePath: null,
            workspaceTitle: null,
            workspaceCreated: false,
            sessions: [],
            instructions: `Leader session title set to ${JSON.stringify(leaderTitle)}. Automatic provisioning selected. Do not ask the human model questions for allowlisted models. Call session_bridge_models, research current benchmark/pricing evidence from trusted sources, select the best owner-approved allowlisted model per role automatically (banned vendors, excluded providers and all non-allowlisted routes are refused), then call session_bridge_bootstrap_roles again with mode "automatic" and roles [{ agentPreset, modelCandidates: [...] }]. Every selected candidate must include cited benchmarkEvidence (trusted benchmark and provider-doc sources) or a trusted sourceUrl plus rationale. The single approval card approves creating role sessions only; allowlisted models are applied automatically and audited. Non-allowlisted exceptions are never auto-selected here and require session_bridge_select_model with Leader-only triple human approval. No sessions were created.`,
          }
        }
        const normalizedRoles = args.roles.map(normalizeRoleCandidate)
        const policy = loadModelRoutingPolicy()
        const env = deps?.env ?? process.env
        const taskTier = resolveTaskTier(args?.taskTier, policy)
        if (taskTier === null) throw new ToolInputError(`unknown taskTier ${JSON.stringify(args?.taskTier)}; use easy, normal or hard`)
        const seen = new Set()
        const selections = []
        for (const { agentPreset, candidates } of normalizedRoles) {
          if (seen.has(agentPreset)) throw new ToolInputError(`duplicate role ${agentPreset} in provisioning request`)
          seen.add(agentPreset)
          if (agentPreset === 'tester') throw new ToolInputError('Tester is a QA-only subagent; cannot create a root Tester session')
          const roleTitle = roleTitleForPreset(agentPreset)
          if (roleTitle === null) throw new ToolInputError(`unknown role preset ${JSON.stringify(agentPreset)}`)
          let choice
          try {
            choice = chooseModelCandidate(candidates, { policy })
          } catch (error) {
            throw new ToolInputError(error instanceof Error ? error.message : String(error))
          }
          let picked = null
          let lastTierReason = null
          for (const item of choice.allowed) {
            const eligibility = evaluateTaskModelPolicy({
              ...item.candidate,
              taskTier,
              inputPricePerMillion: item.candidate.inputPricePerMillion,
              outputPricePerMillion: item.candidate.outputPricePerMillion,
            }, { policy, env })
            if (eligibility.ok) {
              picked = { ...item, eligibility }
              break
            }
            lastTierReason = eligibility.reason
          }
          if (!picked) {
            throw new ToolInputError(`role ${agentPreset}: no allowlisted candidate satisfies the ${taskTier} tier/budget/price policy: ${lastTierReason ?? 'no eligible candidate'}; no sessions were created.`)
          }
          const selected = picked.candidate
          const selectedEligibility = picked.eligibility
          try {
            await validateModelSelection(selected.provider, selected.model, selected.reasoningEffort ?? undefined, adapter, exec.signal)
          } catch (error) {
            throw new ToolInputError(`role ${agentPreset}: ${error instanceof Error ? error.message : String(error)}`)
          }
          let rawEvidence = Array.isArray(selected.benchmarkEvidence) ? selected.benchmarkEvidence : []
          if (rawEvidence.length === 0 && typeof selected.sourceUrl === 'string' && selected.sourceUrl.trim() !== '') {
            rawEvidence = [{
              sourceUrl: selected.sourceUrl,
              summary: selected.notes ?? `Leader-supplied ${selected.provider}/${selected.model} benchmark or provider-doc evidence`,
            }]
          }
          let evidenceEntries
          try {
            evidenceEntries = normalizeBenchmarkEvidence(rawEvidence, { policy })
          } catch (error) {
            throw new ToolInputError(`role ${agentPreset} (${selected.provider}/${selected.model}): ${error instanceof Error ? error.message : String(error)}. Provide benchmarkEvidence or a trusted sourceUrl; no sessions were created.`)
          }
          if (evidenceEntries.length === 0) {
            throw new ToolInputError(`role ${agentPreset} (${selected.provider}/${selected.model}) requires cited benchmarkEvidence or a trusted sourceUrl before provisioning; no sessions were created.`)
          }
          const title = buildRoleSessionTitle({ harness: adapter.id, projectCode: project.code, agentPreset })
          if (title === null) throw new ToolInputError(`cannot build session title for role ${agentPreset}`)
          selections.push({
            agentPreset,
            title,
            selected,
            tier: picked.tier,
            billingClass: selected.billingClass ?? (picked.tier === 'free' ? 'free' : 'plan'),
            policyReason: `${picked.reason}; ${selectedEligibility.budget?.reason ?? ''}`.trim(),
            rationale: typeof selected.rationale === 'string' && selected.rationale.trim() !== ''
              ? selected.rationale.trim()
              : `Leader automatic policy selection for ${agentPreset}: ${picked.reason}`,
            evidenceEntries,
            taskProfile: taskProfileForPreset(agentPreset, policy)?.id ?? null,
            taskTier,
            budget: {
              status: selectedEligibility.budget?.status ?? 'unknown',
              remainingUsd: selectedEligibility.budget?.remainingUsd ?? null,
              requiredMinUsd: selectedEligibility.budget?.requiredMinUsd ?? null,
              source: selectedEligibility.budget?.budgetSource ?? null,
              estimatedTaskCostUsd: selectedEligibility.budget?.estimatedTaskCostUsd ?? null,
            },
          })
        }
        const promptLines = [
          'Approve creating these role sessions under the Leader workspace?',
          '',
          'Model assignments below are owner-approved eastern/open-weight allowlisted models selected automatically under the tiered budget/benchmark/price policy and are informational; no separate model approval is required for allowlisted routes. Non-allowlisted and western commercial models are never auto-selected and require Leader-only triple human approval for hard-task BYOK only via session_bridge_select_model.',
          '',
          `Harness: ${adapter.label} (${adapter.code})`,
          `Workspace: ${cwd}`,
          `Project code: ${project.code} (${project.source})`,
          `Leader session title: ${leaderTitle}`,
          'Role sessions will be attached to the resolved target workspace (created automatically if missing), never Ungrouped.',
          '',
          ...selections.map((item) => `- ${item.agentPreset} → ${item.title}: ${item.selected.provider}/${item.selected.model}${item.selected.reasoningEffort ? `:${item.selected.reasoningEffort}` : ''} [${item.tier}/${item.billingClass}, taskTier=${item.taskTier}] budget=${item.budget.remainingUsd ?? 'n/a'}/${item.budget.status} — ${item.policyReason}${item.selected.sourceUrl ? ` (${item.selected.sourceUrl})` : ''}`),
          '',
          'Routing policy: default-deny owner-approved allowlist only; eastern/open-weight models are automatic, western commercial vendors are banned by default, excluded providers and non-allowlisted routes are refused for automatic selection. Free models are preferred; normal tasks require >= $100 remaining per-model budget, hard tasks >= $60, and price caps/benchmark rules apply. Discounts rank eligible models only. Exceptions require Leader-only triple human approval for a hard-task BYOK route via session_bridge_select_model. No global default model changes; selections are session-local; every assignment is audited with its cited evidence and budget check.',
        ]
        const approval = await askHumanQuestion(exec, {
          id: 'bootstrap-roster-approval',
          header: 'Approve creating role sessions?',
          question: promptLines.join('\n'),
          options: [
            { label: APPROVE_LABEL, description: 'Create only the listed role sessions; Leader-applied models remain session-local.' },
            { label: 'Reject', description: 'Create nothing and apply no model changes.' },
          ],
        })
        if (approval !== APPROVE_LABEL) {
          throw pauseError(`human did not select exact "${APPROVE_LABEL}" for session creation; no sessions were created`)
        }

        const sessions = []
        const modelAudit = { recorded: true, path: null, evidencePath: null, errors: [] }
        let workspace = { workspaceId: null, workspacePath: null, workspaceTitle: null, workspaceCreated: false }
        for (const selection of selections) {
          let created
          try {
            created = await adapter.create({ cwd, agentPreset: selection.agentPreset, title: selection.title }, exec.signal)
          } catch (error) {
            throw new ToolInputError(`creating ${selection.agentPreset} failed after roster approval: ${context.renderHarnessError(error, adapter.label)}`)
          }
          const sessionId = typeof created?.sessionId === 'string' ? created.sessionId : ''
          if (!sessionId) throw new ToolInputError(`${adapter.label} create() returned no sessionId for ${selection.agentPreset}`)
          if (adapter.id === 'dsh' && typeof created?.workspaceId !== 'string') {
            throw new ToolInputError(`creating ${selection.agentPreset} session ${sessionId} did not confirm workspace attachment; refusing an Ungrouped session`)
          }
          if (typeof created?.workspaceId === 'string') {
            if (workspace.workspaceId === null) {
              workspace = {
                workspaceId: created.workspaceId,
                workspacePath: typeof created.workspacePath === 'string' ? created.workspacePath : null,
                workspaceTitle: typeof created.workspaceTitle === 'string' ? created.workspaceTitle : null,
                workspaceCreated: created.workspaceCreated === true,
              }
            } else if (workspace.workspaceId !== created.workspaceId) {
              throw new ToolInputError(`creating ${selection.agentPreset} session ${sessionId} landed in a different workspace (${created.workspaceId}) than the approved workspace (${workspace.workspaceId})`)
            } else if (created.workspaceCreated === true) {
              workspace.workspaceCreated = true
            }
          }
          try {
            const renamed = await adapter.rename({ sessionId, title: selection.title }, exec.signal)
            const acceptedTitle = typeof renamed?.title === 'string' ? renamed.title : selection.title
            if (acceptedTitle !== selection.title) {
              throw new Error(`rename read-back mismatch: expected ${JSON.stringify(selection.title)} got ${JSON.stringify(acceptedTitle)}`)
            }
          } catch (error) {
            throw new ToolInputError(`naming ${selection.agentPreset} session failed: ${context.renderHarnessError(error, adapter.label)}`)
          }
          let applied
          try {
            applied = await selectSessionModel(sessionId, selection.selected.provider, selection.selected.model, selection.selected.reasoningEffort ?? undefined, adapter, exec.signal)
          } catch (error) {
            throw new ToolInputError(`applying model for ${selection.agentPreset} session ${sessionId} failed: ${context.renderHarnessError(error, adapter.label)}`)
          }
          try {
            const auditRecord = {
              at: new Date().toISOString(),
              type: 'model-selection',
              source: 'bootstrap',
              actor: 'kflow',
              actorSessionId: caller.session.id,
              harness: adapter.id,
              harnessCode: adapter.code,
              sessionId,
              targetRole: selection.agentPreset,
              previous: applied?.previous
                ? { provider: applied.previous.provider ?? null, model: applied.previous.model ?? null, reasoningEffort: applied.previous.reasoningEffort ?? null }
                : null,
              selected: {
                provider: applied?.selected?.provider ?? selection.selected.provider,
                model: applied?.selected?.model ?? selection.selected.model,
                reasoningEffort: applied?.selected?.reasoningEffort ?? selection.selected.reasoningEffort ?? null,
              },
              tier: selection.tier,
              billingClass: selection.billingClass,
              policyReason: selection.policyReason,
              taskProfile: selection.taskProfile,
              taskTier: selection.taskTier,
              budget: selection.budget,
              rationale: selection.rationale,
              benchmarkEvidence: selection.evidenceEntries,
              localOnly: true,
            }
            const written = await appendModelRoutingAudit(auditRecord, selection.evidenceEntries, { env })
            modelAudit.path = written.auditPath
            modelAudit.evidencePath = written.evidencePath
          } catch (error) {
            modelAudit.recorded = false
            modelAudit.errors.push(`${selection.agentPreset}: ${context.renderHarnessError(error, 'Model routing audit')}`)
          }
          autoCreatedSessions.set(`${adapter.id}:${sessionId}`, {
            harness: adapter.id,
            projectCode: project.code,
            agentPreset: selection.agentPreset,
            title: selection.title,
          })
          sessions.push({
            agentPreset: selection.agentPreset,
            sessionId,
            title: selection.title,
            provider: selection.selected.provider,
            model: selection.selected.model,
            reasoningEffort: selection.selected.reasoningEffort ?? null,
            tier: selection.tier,
            policyReason: selection.policyReason,
          })
        }
        return {
          mode: 'automatic',
          approved: true,
          harness: adapter.id,
          harnessCode: adapter.code,
          cwd,
          projectCode: project.code,
          projectCodeSource: project.source,
          leaderTitle,
          ...workspace,
          sessions,
          modelAudit,
          instructions: `Leader session title is ${JSON.stringify(leaderTitle)} and all created role sessions are attached to workspace ${workspace.workspaceId ?? cwd}. Leader selected and applied the initial allowlisted models automatically under the default-deny eastern/open-weight allowlist, tier budget, price caps and cited benchmark evidence; no separate human model approval was required for those allowlisted routes, and no non-allowlisted model was auto-selected. Model-routing audit recorded=${modelAudit.recorded}${modelAudit.path ? ` path=${modelAudit.path}` : ''}${modelAudit.evidencePath ? ` evidence=${modelAudit.evidencePath}` : ''}${modelAudit.errors.length ? ` errors=${modelAudit.errors.join('; ')}` : ''}. Immediately call session_bridge_verify_roles with this cwd, projectCode and the roster (sessionId, agentPreset, provider, model, reasoningEffort, expectedPermission). It verifies preset, cwd, permission, model, title and workspace grouping and quarantines current-roster mismatches (rename to "." plus archive where supported). Ask the human for replacements for quarantined/missing role sessions only, record the roster/models/pricing evidence and model-routing audit path in the Leader ledger, and re-evaluate models per task with session_bridge_select_model as needed (non-allowlisted routes require three fresh Leader UI confirmations per named model/role/task and a single-use expiring grant). For read-only roles, have each session call kflow_preflight. Models remain session-local and never change global defaults.`,
        }
      },
    },
  ]
}
