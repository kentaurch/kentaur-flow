/** Leader-led automatic/manual role session provisioning with model policy approval. */

import { isAbsolute } from 'node:path'

import { chooseModelCandidate } from './model-policy.js'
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
      `roles[${index}] (${agentPreset}) requires modelCandidates with provider/model and pricing/free/subscription evidence ` +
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
    askHumanQuestion,
    autoCreatedSessions,
    callerAgent,
    pauseError,
    selectSessionModel,
    validateModelSelection,
    adapterById: _adapterById,
  } = context

  return [
    {
      name: 'session_bridge_bootstrap_roles',
      description:
        'Leader (kflow) only: ask the human whether to create role sessions automatically under the Leader workspace/project or to provide manual session IDs. ' +
        'In automatic mode, evaluate provided model candidates against the Leader model policy (free first, then subscribed, then cheapest paid; ' +
        'refuse >$1/1M input OR output unless free or owner-subscription-confirmed), show one batch human approval card for the full roster, then create named sessions and apply read-back-verified models. ' +
        'Never spawns subagents or creates Tester root sessions.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Target harness id/code (defaults to dsh). Live create support is required.' },
          cwd: { type: 'string', description: 'Optional absolute project/workspace directory; must be the Leader current workspace or inside it.' },
          projectCode: { type: 'string', description: 'Optional project code such as KT/KS; otherwise resolved from workspace .kentaur-flow.json.' },
          mode: { type: 'string', enum: ['ask', 'automatic', 'manual'], description: 'Provisioning mode; default ask shows the human UI choice.' },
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
            question: 'How should Kentaur Flow create the needed role chat sessions for this workspace/project? Automatic creation uses this workspace folder and the connected harness models (with model/pricing approval next); manual lets you provide existing chat session IDs.',
            options: [
              { label: AUTO_LABEL, description: 'Discover connected models, recommend free-first/cheapest models with cited pricing, and create role sessions after one batch human approval.' },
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
            instructions: `Leader session title set to ${JSON.stringify(leaderTitle)}. Ask the human for existing root chat session IDs and the approved provider/model per role, then verify/quarantine with session_bridge_verify_roles (preset, cwd, permission, model, title, workspace grouping) before G0. No sessions were created.`,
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
            instructions: `Leader session title set to ${JSON.stringify(leaderTitle)}. Automatic provisioning selected. Ask the human which provider/model to use per role (recommend free models first with quality review, then owner-confirmed subscription/token plans, then cheapest paid within the $1/1M input-or-output cap with cited evidence), then call session_bridge_bootstrap_roles again with mode "automatic" and roles [{ agentPreset, modelCandidates: [...] }] for one batch approval card. No sessions were created.`,
          }
        }
        const normalizedRoles = args.roles.map(normalizeRoleCandidate)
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
            choice = chooseModelCandidate(candidates)
          } catch (error) {
            throw new ToolInputError(error instanceof Error ? error.message : String(error))
          }
          const selected = choice.selected.candidate
          try {
            await validateModelSelection(selected.provider, selected.model, selected.reasoningEffort ?? undefined, adapter, exec.signal)
          } catch (error) {
            throw new ToolInputError(`role ${agentPreset}: ${error instanceof Error ? error.message : String(error)}`)
          }
          const title = buildRoleSessionTitle({ harness: adapter.id, projectCode: project.code, agentPreset })
          if (title === null) throw new ToolInputError(`cannot build session title for role ${agentPreset}`)
          selections.push({
            agentPreset,
            title,
            selected,
            tier: choice.selected.tier,
            policyReason: choice.selected.reason,
          })
        }
        const promptLines = [
          'Approve creating these role sessions and model selections under the Leader workspace?',
          '',
          `Harness: ${adapter.label} (${adapter.code})`,
          `Workspace: ${cwd}`,
          `Project code: ${project.code} (${project.source})`,
          `Leader session title: ${leaderTitle}`,
          'Role sessions will be attached to the resolved target workspace (created automatically if missing), never Ungrouped.',
          '',
          ...selections.map((item) => `- ${item.agentPreset} → ${item.title}: ${item.selected.provider}/${item.selected.model}${item.selected.reasoningEffort ? `:${item.selected.reasoningEffort}` : ''} [${item.tier}] — ${item.policyReason}${item.selected.sourceUrl ? ` (${item.selected.sourceUrl})` : ''}`),
          '',
          'Policy: free models first; otherwise subscribed models or paid models at or below $1 per million input AND output tokens. No global default model changes; selections are session-local.',
        ]
        const approval = await askHumanQuestion(exec, {
          id: 'bootstrap-roster-approval',
          header: 'Approve session/model roster?',
          question: promptLines.join('\n'),
          options: [
            { label: APPROVE_LABEL, description: 'Create the listed role sessions and apply only these session-local models.' },
            { label: 'Reject', description: 'Create nothing and apply no model changes.' },
          ],
        })
        if (approval !== APPROVE_LABEL) {
          throw pauseError(`human did not select exact "${APPROVE_LABEL}" for the session/model roster; no sessions were created`)
        }

        const sessions = []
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
          try {
            await selectSessionModel(sessionId, selection.selected.provider, selection.selected.model, selection.selected.reasoningEffort ?? undefined, adapter, exec.signal)
          } catch (error) {
            throw new ToolInputError(`applying model for ${selection.agentPreset} session ${sessionId} failed: ${context.renderHarnessError(error, adapter.label)}`)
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
          instructions: `Leader session title is ${JSON.stringify(leaderTitle)} and all created role sessions are attached to workspace ${workspace.workspaceId ?? cwd}. Immediately call session_bridge_verify_roles with this cwd, projectCode and the approved roster (sessionId, agentPreset, provider, model, reasoningEffort, expectedPermission). It verifies preset, cwd, permission, model, title and workspace grouping and quarantines current-roster mismatches (rename to "." plus archive where supported). Ask the human for replacements for quarantined/missing roles, and record the approved roster/models/pricing evidence in the Leader ledger. For read-only roles, have each session call kflow_preflight. Models remain session-local and never change global defaults.`,
        }
      },
    },
  ]
}
