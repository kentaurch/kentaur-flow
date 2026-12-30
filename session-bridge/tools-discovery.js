function qualityScoreFromEvidence({ qualityScore, evidenceEntries = [], cached = null }) {
  if (qualityScore !== undefined && qualityScore !== null && qualityScore !== '') {
    const n = Number(qualityScore)
    if (Number.isFinite(n)) return n
  }
  const sources = [
    ...(Array.isArray(evidenceEntries) ? evidenceEntries : []),
    ...(Array.isArray(cached?.sources) ? cached.sources : []),
  ]
  const scores = []
  for (const entry of sources) {
    if (entry?.scores && typeof entry.scores === 'object') {
      for (const value of Object.values(entry.scores)) {
        const n = Number(value)
        if (Number.isFinite(n)) scores.push(n)
      }
    }
  }
  if (scores.length > 0) return scores.reduce((sum, value) => sum + value, 0) / scores.length
  if (cached?.scores && typeof cached.scores === 'object') {
    const values = Object.values(cached.scores).map(Number).filter(Number.isFinite)
    if (values.length > 0) return values.reduce((sum, value) => sum + value, 0) / values.length
  }
  return null
}

/** Require three consecutive fresh Leader UI confirmations for one named model exception. */
async function requestTripleModelApproval(context, exec, {
  provider,
  model,
  role,
  sessionId,
  taskId,
  taskTier,
  reason,
  costImpact,
  budget,
  classification,
  policy,
  env,
}) {
  const approval = context.approvalPolicyFor(policy)
  const audiences = [
    `Model: ${provider}/${model}`,
    `Role: ${role}`,
    `Target session: ${sessionId}`,
    `Task/run: ${taskId}`,
    `Task tier: ${taskTier}`,
    `Vendor scope: ${classification?.westernVendor ? 'western commercial BYOK' : classification?.easternVendor ? 'eastern/open-weight exception' : 'non-eastern BYOK exception'}`,
    `Reason: ${reason}`,
    `Cost/usage impact: ${costImpact}`,
    `Budget/price check: ${budget?.reason ?? 'not verified'}`,
    `Scope: single-use exception bound to this named model, task tier, role, session and task/run for ${approval.ttlMinutes} minutes; no global default, allowlist or policy change.`,
    `Approval authority: Leader (${approval.approverPreset}) only; any No, cancel, timeout, custom text, skipped card or non-exact answer aborts with no model change.`,
  ]
  context.appendModelApprovalAudit({
    type: 'approval-requested',
    provider,
    model,
    role,
    sessionId,
    taskId,
    taskTier,
    reason,
    costImpact,
    budgetStatus: budget?.status ?? null,
    remainingBudgetUsd: budget?.remainingUsd ?? null,
    priceCaps: budget?.caps ?? null,
    confirmationsRequired: approval.confirmations,
    ttlMinutes: approval.ttlMinutes,
  }, { env })
  for (let step = 1; step <= approval.confirmations; step += 1) {
    const question = [
      `Approve non-allowlisted model exception — confirmation ${step} of ${approval.confirmations}?`,
      '',
      ...audiences,
      '',
      `This is fresh confirmation ${step} of ${approval.confirmations}; all ${approval.confirmations} must be approved independently and consecutively.`,
    ].join('\n')
    let selected
    try {
      selected = await context.askHumanQuestion(exec, {
        id: `model-exception-approval-${step}`,
        header: `Approve model exception ${step}/${approval.confirmations}`,
        question,
        options: [
          { label: 'Approve', description: `Confirm this non-allowlisted model exception (${step} of ${approval.confirmations}).` },
          { label: 'No', description: 'Abort; no model change and no approval grant.' },
        ],
      })
    } catch (error) {
      try {
        context.appendModelApprovalAudit({
          type: 'approval-aborted',
          provider,
          model,
          role,
          sessionId,
          taskId,
          step,
          confirmationsRequired: approval.confirmations,
          outcome: 'ui-error-cancel-or-timeout',
          error: error instanceof Error ? error.message : String(error),
        }, { env })
      } catch {}
      throw error
    }
    if (selected !== 'Approve') {
      try {
        context.appendModelApprovalAudit({
          type: 'approval-aborted',
          provider,
          model,
          role,
          sessionId,
          taskId,
          step,
          confirmationsRequired: approval.confirmations,
          outcome: selected === null ? 'no-exact-answer-custom-text-or-timeout' : `selected-${selected}`,
        }, { env })
      } catch {}
      throw context.pauseError(
        `non-allowlisted model exception ${provider}/${model} was not approved at confirmation ${step}/${approval.confirmations}: ` +
          `${selected === null ? 'no exact "Approve" selection (No/cancel/timeout/custom text/skip)' : `human selected ${JSON.stringify(selected)}`}; ` +
          'no model was changed and no exception grant was issued',
      )
    }
    context.appendModelApprovalAudit({
      type: 'approval-confirmed',
      provider,
      model,
      role,
      sessionId,
      taskId,
      step,
      confirmations: approval.confirmations,
    }, { env })
  }
  return { confirmations: approval.confirmations, ttlMinutes: approval.ttlMinutes }
}

/** Tool definitions for session-bridge discovery. */
export function createDiscoveryTools(context) {
  const {
    CAPABILITY_REGISTRY_PATH,
    COORDINATOR_PRESET,
    GUARD_DECISIONS,
    HARNESS_CODES,
    HarnessCapabilityError,
    HarnessUnavailableError,
    LEADER_PRESET,
    MANAGER_PRESETS,
    MAX_EVIDENCE_CHARS,
    MAX_MESSAGE_CHARS,
    ROLE_LABELS,
    ROW_SCHEMA,
    TOOL_NAMES,
    ToolInputError,
    adapterById,
    adapters,
    applyModelSelection,
    activateModelApprovalGrantSync,
    appendModelApprovalAudit,
    approvalPolicyFor,
    askHumanQuestion,
    askHumanYesNo,
    authorizeSessionMutation,
    autoCreatedSessions,
    boundText,
    bridgeErrorGuidance,
    bridgeRow,
    appendModelRoutingAudit,
    buildRoleSessionTitle,
    callerAgent,
    callerPreset,
    classifyModelRoute,
    containsSecretShape,
    createExternalAdapters,
    deps,
    dshAdapter,
    evaluateModelBudget,
    evaluateModelCandidate,
    evaluateTaskModelPolicy,
    evidenceKeyFor,
    externalAdapters,
    extractEvidenceRecord,
    extractRecord,
    formatModelSelection,
    getService,
    harnessCodeFor,
    isAbsolute,
    issueModelApprovalGrantSync,
    llm,
    loadCapabilityRegistry,
    loadModelRoutingPolicy,
    log,
    modelFreeHint,
    modelBudgetStatus,
    modelUsageCostImpact,
    normalizeBenchmarkEvidence,
    normalizeCwd,
    normalizeHarnessId,
    normalizeSelection,
    optionalInteger,
    parseHumanChoice,
    parseSessionTitle,
    pauseError,
    prepareModelSelection,
    presetOfAgent,
    presetRegistry,
    projectionValues,
    providerPolicyFor,
    randomUUID,
    readModelDiscoveryState,
    readModelRoutingEvidence,
    readModelSelection,
    redactSecrets,
    refreshTargetRow,
    renderHarnessError,
    renderRow,
    requireNonEmptyString,
    resolveAgentRecord,
    resolveTaskTier,
    resolveAncestorForQuestion,
    resolveProjectCode,
    resolveSelectableAgent,
    revokeModelApprovalGrantSync,
    roleTitleForPreset,
    rootAncestorForQuestion,
    routingPolicySummary,
    routeQuestionAgent,
    rowMetadata,
    sameSelection,
    selectSessionModel,
    selectedModel,
    service,
    sessionController,
    stateFields,
    taskProfileForPreset,
    validateModelSelection,
    validateRoleSessionTitle,
  } = context
  return [
    // ── 0. session_bridge_harnesses ─────────────────────────────────────
    {
      name: 'session_bridge_harnesses',
      description:
        'List cross-harness bridge adapters with their fixed harness codes (DSH, OPD, OHD, OHR, GOO, HMA, CLW, CLN), live availability, capability flags, ' +
        'and local benchmark/capability registry notes. Leader uses this plus session_bridge_models to recommend models/harnesses.',
      parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
      timeoutMs: 30000,
      output: {
        schema: {
          type: 'object',
          properties: {
            registryPath: { type: 'string' },
            harnesses: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  code: { type: 'string' },
                  label: { type: 'string' },
                  available: { type: 'boolean' },
                  reason: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                  capabilities: { type: 'object', additionalProperties: true },
                  benchmark: { type: 'object', additionalProperties: true },
                },
                required: ['id', 'code', 'label', 'available', 'reason', 'capabilities', 'benchmark'],
                additionalProperties: false,
              },
            },
          },
          required: ['registryPath', 'harnesses'],
          additionalProperties: false,
        },
        render(_args, value) {
          const lines = [`Harness capability registry: ${value.registryPath}`]
          for (const h of value.harnesses) {
            const state = h.available ? 'available' : `unavailable: ${h.reason ?? 'not configured'}`
            const caps = Object.entries(h.capabilities ?? {}).map(([k, v]) => `${k}=${String(v)}`).join(', ')
            lines.push(`- ${h.code} (${h.id}) ${h.label} — ${state}; capabilities: ${caps}; benchmark: ${JSON.stringify(h.benchmark)}`)
          }
          return [{ type: 'text', text: lines.join('\n') }]
        },
      },
      async execute() {
        const registry = await loadCapabilityRegistry()
        const harnesses = Object.values(adapters).map((adapter) => {
          const av = typeof adapter.availability === 'function' ? adapter.availability() : { available: true, reason: null }
          const registryEntry = registry?.harnesses?.[adapter.id] ?? {}
          return {
            id: adapter.id,
            code: adapter.code ?? harnessCodeFor(adapter.id) ?? adapter.id.toUpperCase(),
            label: adapter.label ?? adapter.id,
            available: av.available === true,
            reason: av.reason ?? null,
            capabilities: { ...(adapter.capabilities ?? {}), ...(registryEntry.capabilities ?? {}) },
            benchmark: registryEntry.benchmark ?? { source: null, asOf: null, scores: {}, notes: 'No benchmark data registered.' },
          }
        })
        return { registryPath: CAPABILITY_REGISTRY_PATH, harnesses }
      },
    },

    // ── 1. session_bridge_list ─────────────────────────────────────────
    {
      name: 'session_bridge_list',
      description:
        'List root chat sessions from DSH and/or an external harness adapter so a bridge caller can pick and verify a target. ' +
        'Optional harness selects dsh, opencode/opd, openhands/ohd, openharness/ohr, goose/goo, hermesagent/hma, openclaw/clw or cline/cln; omit harness to list all available adapters. ' +
        'Returns compact rows including harness/harnessCode, sessionId, title, agentPreset, permissionPreset, provider, model, ' +
        'reasoningEffort, running, agentAvailable, blank, cwd and updatedAt, sorted by updatedAt descending. Subagent children ' +
        'are hidden unless includeSubagents is true; root chat sessions are the only valid session_bridge_send targets. ' +
        'Optional query is a case-insensitive substring match against sessionId, title or harness.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Optional harness filter (dsh, opencode/opd, openhands/ohd, openharness/ohr, goose/goo, hermesagent/hma, openclaw/clw, cline/cln). Omit for all available harnesses.' },
          query: {
            type: 'string',
            description: 'Case-insensitive substring matched against sessionId, title or harness. Omit to match everything.',
          },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: 50,
            description: 'Maximum rows to return after sorting. Defaults to 20.',
          },
          includeSubagents: {
            type: 'boolean',
            description: 'Include subagent child sessions. Defaults to false (root sessions only).',
          },
        },
        required: [],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            sessions: { type: 'array', items: ROW_SCHEMA },
            total: { type: 'integer' },
          },
          required: ['sessions', 'total'],
          additionalProperties: false,
        },
        render(_args, value) {
          const rows = Array.isArray(value.sessions) ? value.sessions : []
          if (rows.length === 0) return [{ type: 'text', text: 'No matching bridge sessions.' }]
          return [{ type: 'text', text: `Bridge sessions (${rows.length} of ${value.total}):\n${rows.map(renderRow).join('\n')}` }]
        },
      },
      async execute(args, exec) {
        const query = typeof args?.query === 'string' ? args.query.toLowerCase() : ''
        const limit = optionalInteger(args?.limit, 'limit', 1, 50, 20)
        const includeSubagents = args?.includeSubagents === true
        const selected = args?.harness === undefined || args.harness === null || String(args.harness).trim() === ''
          ? Object.values(adapters).filter((adapter) => (typeof adapter.availability === 'function' ? adapter.availability().available : true))
          : [adapterById(args.harness)]
        const rows = []
        for (const adapter of selected) {
          let listed
          try {
            listed = await adapter.list({}, exec.signal)
          } catch (error) {
            throw new ToolInputError(renderHarnessError(error, adapter.label))
          }
          for (const item of listed?.items ?? []) {
            if (!item || typeof item.sessionId !== 'string') continue
            if (item.origin === 'subagent' && !includeSubagents) continue
            const row = bridgeRow(item, adapter)
            if (query) {
              const haystack = `${row.harness} ${row.harnessCode} ${row.sessionId} ${row.title ?? ''}`.toLowerCase()
              if (!haystack.includes(query)) continue
            }
            rows.push(row)
          }
        }
        rows.sort((a, b) => b.updatedAt - a.updatedAt)
        return { sessions: rows.slice(0, limit), total: rows.length }
      },
    },

    // ── 2. session_bridge_inspect ───────────────────────────────────────
    {
      name: 'session_bridge_inspect',
      description:
        'Inspect one root bridge session without prompting it. Optional harness defaults to dsh. Returns title, harness/agentPreset, ' +
        'permissionPreset, provider/model/reasoningEffort, cwd, running/agentAvailable/blank/updatedAt, plus live cursor, active, ' +
        'queueLength and pendingInput. Use it at G0 and before dispatch to verify the target matches the locked scope, preset, ' +
        'permission and model instead of trusting a title alone.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Optional harness id/code (defaults to dsh).' },
          sessionId: { type: 'string', minLength: 1, description: 'Target root session id.' },
        },
        required: ['sessionId'],
        additionalProperties: false,
      },
      timeoutMs: 30000,
      output: {
        schema: {
          type: 'object',
          properties: {
            ...ROW_SCHEMA.properties,
            cursor: { type: 'integer' },
            active: { type: 'boolean' },
            queueLength: { type: 'integer' },
            pendingInput: { type: 'array', items: { type: 'string' } },
          },
          required: [...ROW_SCHEMA.required, 'cursor', 'active', 'queueLength', 'pendingInput'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: `session_bridge_inspect:\n${renderRow(value)}\nstate: cursor=${value.cursor}, active=${value.active}, queue=${value.queueLength}, pendingInput=[${value.pendingInput.join(', ')}]` }]
        },
      },
      async execute(args, exec) {
        const adapter = adapterById(args?.harness)
        const sessionId = requireNonEmptyString(args?.sessionId, 'sessionId')
        let listed
        try {
          listed = await adapter.list({}, exec.signal)
        } catch (error) {
          throw new ToolInputError(renderHarnessError(error, adapter.label))
        }
        const item = (listed?.items ?? []).find(row => row?.sessionId === sessionId)
        if (!item) throw new ToolInputError(`session "${sessionId}" was not found in the ${adapter.label} session list`)
        if (item.origin === 'subagent') {
          throw new ToolInputError(`session "${sessionId}" is a subagent child; only root sessions are inspectable bridge endpoints`)
        }
        let state
        try {
          state = await adapter.state({ sessionId }, exec.signal)
        } catch (error) {
          throw new ToolInputError(renderHarnessError(error, adapter.label))
        }
        const row = bridgeRow(item, adapter)
        const { cursor, active, running, queueLength, pendingInput } = stateFields(state)
        return { ...row, running, cursor, active, queueLength, pendingInput }
      },
    },

    // ── 3. session_bridge_create ────────────────────────────────────────
    {
      name: 'session_bridge_create',
      description:
        'Coordinator (orchestrator) only: independently create a new role session in DSH or a supported external harness ' +
        '(opencode/opd, openhands/ohd, openharness/ohr, goose/goo, hermesagent/hma, openclaw/clw, cline/cln), and name it under the required convention ' +
        '(Harness Code) - (Project Code): (Role) (for example DSH - KT: QA). cwd must be absolute. projectCode comes from explicit ' +
        'input or workspace .kentaur-flow.json projectCode; if absent Coordinator asks Leader/human at G0. Optional model route must be ' +
        'on the owner-approved allowlist (banned vendors/excluded providers/non-allowlisted routes are refused; Coordinator cannot approve exceptions), ' +
        'validated against that harness model catalog and read back. Tester is a QA-only subagent and cannot be created as a root session.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Target harness id/code (defaults to dsh): dsh, opencode/opd, openhands/ohd, openharness/ohr, goose/goo, hermesagent/hma, openclaw/clw, cline/cln.' },
          cwd: { type: 'string', minLength: 1, description: 'Absolute workspace path for the new session.' },
          agentPreset: { type: 'string', minLength: 1, description: 'Role preset id: kflow, orchestrator, designer, deep-scan-editor, wide-scan-editor, research, egm, custodian, cybersecurity, or teaching.' },
          projectCode: { type: 'string', description: 'Project code such as KT, KS, KF; optional when .kentaur-flow.json declares projectCode.' },
          title: { type: 'string', description: 'Optional exact title; if provided must equal the naming-convention title.' },
          provider: { type: 'string', description: 'Optional model provider id.' },
          model: { type: 'string', description: 'Optional model id (requires provider).' },
          reasoningEffort: { type: 'string', description: 'Optional model-supported reasoning effort.' },
        },
        required: ['cwd', 'agentPreset'],
        additionalProperties: false,
      },
      timeoutMs: 30000,
      output: {
        schema: {
          type: 'object',
          properties: {
            harness: { type: 'string' },
            harnessCode: { type: 'string' },
            sessionId: { type: 'string' },
            agentPreset: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            title: { type: 'string' },
            projectCode: { type: 'string' },
            cwd: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            provider: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            model: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            reasoningEffort: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            workspaceId: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            workspacePath: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            workspaceTitle: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            workspaceCreated: { type: 'boolean' },
            nextStep: { type: 'string' },
          },
          required: ['harness', 'harnessCode', 'sessionId', 'agentPreset', 'title', 'projectCode', 'cwd', 'provider', 'model', 'reasoningEffort', 'workspaceId', 'workspacePath', 'workspaceTitle', 'workspaceCreated', 'nextStep'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text:
              `Created ${value.harnessCode} (${value.harness}) session ${value.sessionId} titled ${JSON.stringify(value.title)} ` +
              `preset=${value.agentPreset ?? 'default'} project=${value.projectCode} cwd=${value.cwd ?? 'unknown'} ` +
              `model=${value.provider ?? '?'}/${value.model ?? '?'}${value.reasoningEffort ? `:${value.reasoningEffort}` : ''} ` +
              `workspace=${value.workspaceId ?? 'n/a'}${value.workspaceCreated ? ' (created)' : ''}. ` +
              value.nextStep,
          }]
        },
      },
      async execute(args, exec) {
        if (callerPreset(exec) !== COORDINATOR_PRESET) {
          throw new ToolInputError(`session_bridge_create requires Coordinator (${COORDINATOR_PRESET}); active preset: ${callerPreset(exec) ?? 'unknown'}`)
        }
        const adapter = adapterById(args?.harness)
        const cwd = requireNonEmptyString(args?.cwd, 'cwd', 4096)
        if (!isAbsolute(cwd)) throw new ToolInputError('cwd must be an absolute path to the new session workspace')
        const agentPreset = requireNonEmptyString(args?.agentPreset, 'agentPreset', 100)
        if (agentPreset === 'tester') {
          throw new ToolInputError('Tester is a QA-only subagent; Coordinator cannot create a root Tester session')
        }
        if (roleTitleForPreset(agentPreset) === null) {
          throw new ToolInputError(`unknown role preset ${JSON.stringify(agentPreset)}; supported: ${Object.keys(ROLE_LABELS).join(', ')}`)
        }
        let project
        try {
          project = await resolveProjectCode(cwd, args?.projectCode)
        } catch (error) {
          throw new ToolInputError(error instanceof Error ? error.message : String(error))
        }
        if (!project) {
          throw new ToolInputError(
            'project code is missing: pass projectCode or add {"projectCode":"KT"} to .kentaur-flow.json in the workspace; ' +
            'Coordinator must ask Leader/human for the project code at G0 when it is not configured',
          )
        }
        const expectedTitle = buildRoleSessionTitle({ harness: adapter.id, projectCode: project.code, agentPreset })
        const explicitTitle = args?.title === undefined || args.title === null || String(args.title).trim() === ''
          ? null
          : requireNonEmptyString(args.title, 'title', 200)
        if (explicitTitle !== null && explicitTitle !== expectedTitle) {
          throw new ToolInputError(
            `title ${JSON.stringify(explicitTitle)} violates naming convention; expected ${JSON.stringify(expectedTitle)}`,
          )
        }
        const title = expectedTitle
        const provider = typeof args?.provider === 'string' && args.provider.trim() !== '' ? args.provider.trim() : null
        const model = typeof args?.model === 'string' && args.model.trim() !== '' ? args.model.trim() : null
        const reasoningEffort = typeof args?.reasoningEffort === 'string' && args.reasoningEffort.trim() !== '' ? args.reasoningEffort.trim() : null
        if ((provider === null) !== (model === null)) throw new ToolInputError('provider and model must be provided together')
        if (reasoningEffort !== null && (provider === null || model === null)) {
          throw new ToolInputError('provider and model must be provided together when reasoningEffort is set')
        }
        if (provider !== null && model !== null) {
          const routePolicy = loadModelRoutingPolicy()
          const classification = classifyModelRoute({ provider, model }, { policy: routePolicy })
          if (!classification.ok) {
            if (classification.status === 'approval-required') {
              throw new ToolInputError(
                `model route ${provider}/${model} is not on the owner-approved allowlist (${classification.policyReason}); Coordinator cannot create or approve non-allowlisted model exceptions. ` +
                  'Create the session with an allowlisted model and have Leader use session_bridge_select_model with triple human approval for a hard-task BYOK exception if truly required; no session was created.',
              )
            }
            throw new ToolInputError(`model policy refused ${provider}/${model}: ${classification.policyReason}; no session was created`)
          }
          const budgetCheck = evaluateModelBudget({ provider, model, taskTier: 'hard' }, { policy: routePolicy, env: deps?.env ?? process.env })
          if (!budgetCheck.ok) {
            throw new ToolInputError(`model route ${provider}/${model} refused by budget/price policy: ${budgetCheck.reason}; no session was created`)
          }
          await validateModelSelection(provider, model, reasoningEffort, adapter, exec.signal)
        }
        let created
        try {
          created = await adapter.create({ cwd, agentPreset, title }, exec.signal)
        } catch (error) {
          if (error instanceof HarnessUnavailableError || error instanceof HarnessCapabilityError) throw new ToolInputError(error.message)
          throw new ToolInputError(renderHarnessError(error, adapter.label))
        }
        const sessionId = typeof created?.sessionId === 'string' ? created.sessionId : ''
        if (!sessionId) throw new ToolInputError(`${adapter.label} create() returned no sessionId`)
        let renamed
        try {
          renamed = await adapter.rename({ sessionId, title }, exec.signal)
        } catch (error) {
          throw new ToolInputError(renderHarnessError(error, adapter.label))
        }
        const acceptedTitle = typeof renamed?.title === 'string' ? renamed.title : title
        if (acceptedTitle !== title) {
          throw new ToolInputError(`rename read-back mismatch after create: requested ${JSON.stringify(title)} but accepted ${JSON.stringify(acceptedTitle)}`)
        }
        let selected = null
        if (provider !== null && model !== null) {
          try {
            selected = await selectSessionModel(sessionId, provider, model, reasoningEffort, adapter, exec.signal)
          } catch (error) {
            throw new ToolInputError(renderHarnessError(error, adapter.label))
          }
        }
        autoCreatedSessions.set(`${adapter.id}:${sessionId}`, {
          harness: adapter.id,
          projectCode: project.code,
          agentPreset,
          title,
        })
        return {
          harness: adapter.id,
          harnessCode: adapter.code,
          sessionId,
          agentPreset,
          title,
          projectCode: project.code,
          cwd,
          provider: selected?.selected?.provider ?? null,
          model: selected?.selected?.model ?? null,
          reasoningEffort: selected?.selected?.reasoningEffort ?? null,
          workspaceId: typeof created?.workspaceId === 'string' ? created.workspaceId : null,
          workspacePath: typeof created?.workspacePath === 'string' ? created.workspacePath : null,
          workspaceTitle: typeof created?.workspaceTitle === 'string' ? created.workspaceTitle : null,
          workspaceCreated: created?.workspaceCreated === true,
          nextStep: adapter.id === 'dsh'
            ? 'Open/inspect the new DSH session; for read-only roles run kflow_preflight there to lock read-only, then session_bridge_inspect with harness dsh to verify boundary/preset/model/title.'
            : adapter.id === 'opencode'
              ? 'Open/inspect the new OpenCode session; confirm role permissions/agent and run kentaur_flow_preflight inside OpenCode for read-only roles, then session_bridge_inspect with harness opencode to verify boundary/preset/model/title.'
              : `This harness package exposes portable skills/agents/MCP rather than live bridge session control; inspect with session_bridge_inspect harness ${adapter.id} where available, verify permissions manually, and report harness limits honestly.`,
        }
      },
    },

    // ── 4. session_bridge_rename ───────────────────────────────────────
    {
      name: 'session_bridge_rename',
      description:
        'Rename the calling session (omit sessionId) or another root session. Any session may rename itself. Coordinator ' +
        '(orchestrator) may independently rename a role session it created with session_bridge_create using the required naming ' +
        'convention (Harness Code) - (Project Code): (Role) without human approval; Manager presets (Leader kflow / Coordinator ' +
        'orchestrator) may rename other existing root sessions only with an explicit human Yes on the card routed to the unique Leader session (custom text/skip/no answer or no unique Leader pauses with no rename). Keeper Agent and subagent children have no cross-session rename right.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Optional target harness id/code (defaults to dsh).' },
          sessionId: { type: 'string', description: 'Optional target session id; omit to rename the calling session.' },
          title: { type: 'string', minLength: 1, description: 'New title; Coordinator auto-renames must follow (Harness Code) - (Project Code): (Role).' },
        },
        required: ['title'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            harness: { type: 'string' },
            harnessCode: { type: 'string' },
            sessionId: { type: 'string' },
            title: { type: 'string' },
            seq: { type: 'integer' },
            humanApproved: { type: 'boolean' },
            autoNamed: { type: 'boolean' },
          },
          required: ['harness', 'harnessCode', 'sessionId', 'title', 'seq', 'humanApproved', 'autoNamed'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text: `Renamed ${value.harnessCode} session ${value.sessionId} to ${JSON.stringify(value.title)} (seq ${value.seq}); humanApproved=${value.humanApproved}; autoNamed=${value.autoNamed}.`,
          }]
        },
      },
      async execute(args, exec) {
        const adapter = adapterById(args?.harness)
        const caller = callerAgent(exec)
        const targetId = args?.sessionId === undefined || args.sessionId === null || args.sessionId === ''
          ? caller.session.id
          : requireNonEmptyString(args.sessionId, 'sessionId')
        const title = requireNonEmptyString(args?.title, 'title', 500)
        if ((args?.sessionId === undefined || args.sessionId === null || args.sessionId === '') && adapter.id !== 'dsh') {
          throw new ToolInputError('sessionId is required when renaming on an external harness')
        }
        let authorization
        try {
          authorization = await authorizeSessionMutation(exec, targetId, 'rename', adapter)
        } catch (error) {
          throw error instanceof ToolInputError ? error : new ToolInputError(renderHarnessError(error, adapter.label))
        }
        let humanApproved = false
        let autoNamed = false
        if (!authorization.isSelf) {
          const key = `${adapter.id}:${targetId}`
          const meta = autoCreatedSessions.get(key)
          if (meta && callerPreset(exec) === COORDINATOR_PRESET) {
            const expectedRole = roleTitleForPreset(meta.agentPreset)
            const parsed = parseSessionTitle(title)
            if (!parsed || parsed.harnessCode !== adapter.code || parsed.roleTitle !== expectedRole) {
              throw new ToolInputError(
                `Coordinator auto-rename must follow naming convention (Harness Code) - (Project Code): (Role) ` +
                `with harness code ${adapter.code} and role ${JSON.stringify(expectedRole ?? meta.agentPreset)}; got ${JSON.stringify(title)}`,
              )
            }
            meta.projectCode = parsed.projectCode
            meta.title = title
            autoNamed = true
          } else {
            let targetRow = authorization.targetRow
            let notice = ''
            for (;;) {
              const target = bridgeRow(targetRow, adapter)
              const role = target.agentPreset
                ? `${ROLE_LABELS[target.agentPreset] ?? target.agentPreset} (${target.agentPreset})`
                : 'unknown'
              const currentTitle = target.title
              const question = [
                ...(notice === '' ? [] : [notice, '']),
                'Approve cross-session rename?',
                '',
                `Harness: ${adapter.label} (${adapter.code})`,
                `Session: ${currentTitle ?? '(untitled)'}`,
                `Session ID: ${targetId}`,
                `Role: ${role}`,
                `Current title: ${currentTitle ?? '(untitled)'}`,
                `Proposed title: ${title}`,
                '',
                'This renames only the selected root session; the calling session and global defaults are unchanged.',
              ].join('\n')
              const selected = await askHumanYesNo(exec, {
                id: 'bridge-rename-approval',
                header: 'Approve cross-session rename',
                question,
              })
              if (selected !== 'Yes') {
                throw new ToolInputError(
                  `cross-session rename of session ${targetId} requires an explicit human Yes selection; ` +
                    `${selected === null ? 'no answer/custom text/skip was given' : `human selected ${JSON.stringify(selected)}`}; no rename was applied` +
                    `${selected === null ? '; paused' : ''}`,
                )
              }
              const freshRow = await refreshTargetRow(exec, targetId, 'rename', adapter)
              const freshTitle = bridgeRow(freshRow, adapter).title
              if (freshTitle !== currentTitle) {
                notice = `Target title changed while awaiting approval (shown ${JSON.stringify(currentTitle ?? '(untitled)')}, now ${JSON.stringify(freshTitle ?? '(untitled)')}). No rename was applied. Please approve again only for the updated current title.`
                targetRow = freshRow
                continue
              }
              break
            }
            humanApproved = true
          }
        }
        let result
        try {
          result = await adapter.rename({ sessionId: targetId, title }, exec.signal)
        } catch (error) {
          throw pauseError(
            `rename failed for session ${targetId}: ${error instanceof Error ? error.message : String(error)}. ${bridgeErrorGuidance(error)}`,
            error,
          )
        }
        const acceptedTitle = typeof result?.title === 'string' ? result.title : title
        if (acceptedTitle !== title) {
          throw new ToolInputError(
            `rename read-back mismatch for session ${targetId}: requested ${JSON.stringify(title)} but harness accepted ${JSON.stringify(acceptedTitle)}`,
          )
        }
        return {
          harness: adapter.id,
          harnessCode: adapter.code,
          sessionId: targetId,
          title: acceptedTitle,
          seq: Number.isInteger(result?.seq) ? result.seq : 0,
          humanApproved,
          autoNamed,
        }
      },
    },

    // ── 5. session_bridge_models ───────────────────────────────────────
    {
      name: 'session_bridge_models',
      description:
        'List selectable owner-approved allowlisted eastern/open-weight AI models grouped by provider with reasoning effort ids for a harness, plus the default-deny tiered KFlow policy ' +
        '(western banned vendors, excluded providers, explicit allowlist with pricing/billing class, remaining budget status, task tiers, price caps, discount rules, Leader-only hard-task triple-approval exception rules, task profiles and benchmark sources) and cached cited evidence. ' +
        'Banned, excluded and non-allowlisted models are omitted from the selectable catalog. Optional harness defaults to dsh. ' +
        'Coordinator/Orchestrator uses this catalog plus benchmark/budget evidence to choose/switch the best allowlisted model per task; non-allowlisted/western hard-task exceptions require Leader-only triple approval via session_bridge_select_model.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Optional harness id/code (defaults to dsh).' },
        },
        required: [],
        additionalProperties: false,
      },
      timeoutMs: 30000,
      output: {
        schema: {
          type: 'object',
          properties: {
            defaultProvider: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            defaultModel: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            defaultReasoningEffort: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            groups: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  name: { type: 'string' },
                  excluded: { type: 'boolean' },
                  excludedReason: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                  paidPlanProvider: { type: 'boolean' },
                  plan: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                  models: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        id: { type: 'string' },
                        name: { type: 'string' },
                        reasoningEfforts: { type: 'array', items: { type: 'string' } },
                        defaultReasoningEffort: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                        freeHint: { type: 'boolean' },
                        tier: { type: 'string' },
                        billingClass: { type: 'string' },
                        ownerApproved: { type: 'boolean' },
                        remainingBudgetUsd: { oneOf: [{ type: 'number' }, { type: 'null' }] },
                        budgetStatus: { type: 'string' },
                        budgetSource: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                      },
                      required: ['id', 'name', 'reasoningEfforts', 'defaultReasoningEffort', 'freeHint', 'tier', 'billingClass', 'ownerApproved', 'remainingBudgetUsd', 'budgetStatus', 'budgetSource'],
                      additionalProperties: false,
                    },
                  },
                },
                required: ['id', 'name', 'excluded', 'excludedReason', 'paidPlanProvider', 'plan', 'models'],
                additionalProperties: false,
              },
            },
            failures: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  name: { type: 'string' },
                  message: { type: 'string' },
                },
                required: ['id', 'name', 'message'],
                additionalProperties: false,
              },
            },
            routingPolicy: { type: 'object', additionalProperties: true },
            cachedEvidence: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  key: { type: 'string' },
                  provider: { type: 'string' },
                  model: { type: 'string' },
                  checkedAt: { type: 'string' },
                  summary: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                  sourceUrls: { type: 'array', items: { type: 'string' } },
                },
                required: ['key', 'provider', 'model', 'checkedAt', 'summary', 'sourceUrls'],
                additionalProperties: false,
              },
            },
            discovery: {
              type: 'object',
              properties: {
                checkedAt: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                freeCandidateCount: { type: 'integer' },
                budgetWarningCount: { type: 'integer' },
                autoApplyPolicyChanges: { type: 'boolean' },
              },
              required: ['checkedAt', 'freeCandidateCount', 'budgetWarningCount', 'autoApplyPolicyChanges'],
              additionalProperties: false,
            },
          },
          required: ['defaultProvider', 'defaultModel', 'defaultReasoningEffort', 'groups', 'failures', 'routingPolicy', 'cachedEvidence', 'discovery'],
          additionalProperties: false,
        },
        render(_args, value) {
          const budget = value.routingPolicy?.budgetRules ?? {}
          const caps = value.routingPolicy?.priceCaps ?? {}
          const lines = [
            `Default: ${value.defaultProvider === null ? '(not allowlisted — blocked until an allowlisted model is selected)' : `${value.defaultProvider}/${value.defaultModel}${value.defaultReasoningEffort ? `:${value.defaultReasoningEffort}` : ''}`}`,
            `Policy: default-deny; free-first; eastern/open-weight allowlist only; western commercial banned by default (Leader-only triple-approval hard-task BYOK exception only); excluded providers: ${Object.keys(value.routingPolicy?.excludedProviders ?? {}).join(', ') || 'none'}; budgets: normal >= $${budget.normalMinRemainingUsd ?? 100}, hard >= $${budget.hardMinRemainingUsd ?? 60} remaining per model; price caps normal $${caps.normal?.inputPerMillionUsd ?? 0.5}/$${caps.normal?.outputPerMillionUsd ?? 1}/1M, hard $${caps.hard?.inputPerMillionUsd ?? 2}/$${caps.hard?.outputPerMillionUsd ?? 5}/1M, per-task <= $${caps.perTaskUsd ?? 1}; discounts rank eligible models only; unknown/stale budget or pricing blocked.`,
          ]
          for (const group of value.groups) {
            lines.push(`${group.name} (${group.id}) [owner-approved allowlist]:`)
            for (const model of group.models) {
              const efforts = model.reasoningEfforts.length > 0 ? ` [efforts: ${model.reasoningEfforts.join(', ')}${model.defaultReasoningEffort ? `; default ${model.defaultReasoningEffort}` : ''}]` : ''
              const remaining = model.remainingBudgetUsd === null ? 'n/a' : `$${model.remainingBudgetUsd}`
              lines.push(`- ${group.id}/${model.id} — ${model.name} [${model.tier}/${model.billingClass}${model.freeHint ? ', zero-cost' : ''}] budget=${remaining} status=${model.budgetStatus}${model.budgetSource ? ` source=${model.budgetSource}` : ''}${efforts}`)
            }
          }
          for (const failure of value.failures) lines.push(`! ${failure.id}: ${failure.message}`)
          if (value.cachedEvidence.length > 0) {
            lines.push(`Cached cited evidence (${value.cachedEvidence.length}):`)
            for (const item of value.cachedEvidence) lines.push(`- ${item.key} checked ${item.checkedAt}: ${item.summary ?? 'no summary'} [${item.sourceUrls.join(', ')}]`)
          }
          return [{ type: 'text', text: lines.join('\n') }]
        },
      },
      async execute(args, exec) {
        callerAgent(exec)
        const adapter = adapterById(args?.harness)
        let catalog
        try {
          if (typeof adapter.modelCatalog !== 'function') throw new Error(`${adapter.label} adapter has no model catalog`)
          catalog = await adapter.modelCatalog(exec.signal)
        } catch (error) {
          if (error instanceof HarnessUnavailableError || error instanceof HarnessCapabilityError) throw new ToolInputError(error.message)
          throw new ToolInputError(renderHarnessError(error, adapter.label))
        }
        const policy = loadModelRoutingPolicy()
        const env = deps?.env ?? process.env
        let discoveryState = { snapshot: null, proposals: null }
        try {
          discoveryState = readModelDiscoveryState({ env })
        } catch {
          discoveryState = { snapshot: null, proposals: null }
        }
        let cachedEvidence = []
        try {
          const stale = await readModelRoutingEvidence({ env, limit: 20 })
          cachedEvidence = stale.map((item) => ({
            key: item.key,
            provider: item.provider,
            model: item.model,
            checkedAt: item.checkedAt,
            summary: typeof item.summary === 'string' ? item.summary : null,
            sourceUrls: (Array.isArray(item.sources) ? item.sources : []).map((source) => source.sourceUrl).filter(Boolean),
          }))
        } catch {
          cachedEvidence = []
        }
        const def = catalog?.default && typeof catalog.default === 'object' ? catalog.default : {}
        const rawDefaultProvider = typeof def.provider === 'string' ? def.provider : (typeof catalog?.defaultProvider === 'string' ? catalog.defaultProvider : null)
        const rawDefaultModel = typeof def.model === 'string' ? def.model : (typeof catalog?.defaultModel === 'string' ? catalog.defaultModel : null)
        const defaultClassification = rawDefaultProvider !== null && rawDefaultModel !== null
          ? classifyModelRoute({ provider: rawDefaultProvider, model: rawDefaultModel }, { policy })
          : null
        const defaultAllowed = defaultClassification?.ok === true
        const groups = []
        for (const group of catalog?.groups ?? []) {
          const providerId = String(group.id)
          const providerInfo = providerPolicyFor(providerId, policy)
          const models = []
          for (const model of group.models ?? []) {
            const modelId = String(model.id)
            const classification = classifyModelRoute({ provider: providerId, model: modelId }, { policy })
            if (!classification.ok) continue
            const budgetInfo = modelBudgetStatus(providerId, modelId, { policy, env })
            models.push({
              id: modelId,
              name: String(model.name ?? modelId),
              reasoningEfforts: (model.reasoning?.efforts ?? model.reasoningEfforts ?? []).map(effort => typeof effort === 'string' ? effort : String(effort.id)).filter(Boolean),
              defaultReasoningEffort: typeof model.reasoning?.defaultEffort === 'string'
                ? model.reasoning.defaultEffort
                : typeof model.defaultReasoningEffort === 'string' ? model.defaultReasoningEffort : null,
              freeHint: modelFreeHint(providerId, modelId, policy),
              tier: classification.tier,
              billingClass: classification.billingClass ?? (classification.tier === 'free' ? 'free' : 'plan'),
              ownerApproved: true,
              remainingBudgetUsd: budgetInfo.remainingUsd,
              budgetStatus: budgetInfo.status,
              budgetSource: budgetInfo.source,
            })
          }
          if (models.length === 0) continue
          groups.push({
            id: providerId,
            name: String(group.name ?? providerId),
            excluded: providerInfo.excluded === true,
            excludedReason: providerInfo.excluded ? providerInfo.exclusionReason : null,
            paidPlanProvider: models.some((model) => model.billingClass === 'plan'),
            plan: models.some((model) => model.billingClass === 'plan') ? 'owner-approved-plan' : null,
            models,
          })
        }
        return {
          defaultProvider: defaultAllowed ? rawDefaultProvider : null,
          defaultModel: defaultAllowed ? rawDefaultModel : null,
          defaultReasoningEffort: defaultAllowed && typeof def.reasoningEffort === 'string'
            ? def.reasoningEffort
            : defaultAllowed && typeof catalog?.defaultReasoningEffort === 'string' ? catalog.defaultReasoningEffort : null,
          groups,
          failures: (catalog?.failures ?? []).map(failure => ({
            id: String(failure.id ?? ''),
            name: String(failure.name ?? failure.id ?? ''),
            message: String(failure.message ?? ''),
          })),
          routingPolicy: routingPolicySummary(policy),
          cachedEvidence,
          discovery: {
            checkedAt: typeof discoveryState.snapshot?.checkedAt === 'string' ? discoveryState.snapshot.checkedAt : null,
            freeCandidateCount: Array.isArray(discoveryState.proposals?.addFreeModels) ? discoveryState.proposals.addFreeModels.length : 0,
            budgetWarningCount: Array.isArray(discoveryState.proposals?.budgetWarnings) ? discoveryState.proposals.budgetWarnings.length : 0,
            autoApplyPolicyChanges: false,
          },
        }
      },
    },

    // ── 6. session_bridge_select_model ──────────────────────────────────
    {
      name: 'session_bridge_select_model',
      description:
        'Change an AI model and optional reasoning effort for any root role session (or self) on a harness. ' +
        'Coordinator (orchestrator) may select/switch owner-approved allowlisted eastern/open-weight models during task dispatch within the easy/normal/hard tier, budget, benchmark and price-cap policy; Leader may do the same. ' +
        'Free models are preferred; free models need a passing benchmark score for normal/hard tasks; normal tasks require >= $100 remaining per-model budget; $60-$99 is hard-task-only; below $60, unknown/stale budget, unknown pricing or over-cap price is blocked; discounts rank eligible models only. ' +
        'Western commercial vendors (Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT, Microsoft, Mistral, xAI, Meta/Llama, Amazon, Cohere, AI21, Perplexity) are banned by default; excluded providers are refused. ' +
        'Every non-allowlisted route is default-denied and requires Leader-only three consecutive fresh UI confirmations for one named hard-task BYOK exception + target role + task/run, ' +
        'followed by a single-use expiring approval grant stored in the shared ledger and enforced by the Host llm/stream guard. ' +
        'Coordinator cannot approve or create exceptions. All changes are session-local (never global default), validated against the live catalog and policy, ' +
        'verified by model-selection read-back, and recorded in the model-routing audit ledger with rationale and cited benchmark evidence. ' +
        'Use session_bridge_models first for valid allowlisted ids and current budget status.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Optional target harness id/code (defaults to dsh).' },
          sessionId: { type: 'string', description: 'Optional target root session id; omit for the calling DSH session.' },
          provider: { type: 'string', minLength: 1, description: 'Provider id from session_bridge_models or the named model for an exception.' },
          model: { type: 'string', minLength: 1, description: 'Model id under the provider.' },
          reasoningEffort: { type: 'string', description: 'Optional supported reasoning effort id for that model.' },
          taskProfile: { type: 'string', description: 'Optional task profile id from session_bridge_models.routingPolicy.taskProfiles (defaults from target role).' },
          taskTier: { type: 'string', enum: ['easy', 'normal', 'hard'], description: 'Task difficulty tier (defaults to policy defaultTaskTier=normal). Determines budget floor and price caps; western/non-eastern exceptions require hard.' },
          taskId: { type: 'string', description: 'Task/run identifier; required for a non-allowlisted exception and bound single-use into the approval grant.' },
          rationale: { type: 'string', minLength: 1, description: 'Required rationale for this model assignment (task fit, benchmark, budget, and why any exception is needed).' },
          benchmarkEvidence: {
            type: 'array',
            maxItems: 8,
            description: 'Cited benchmark/pricing evidence entries {sourceUrl, checkedAt?, summary, scores?}; trusted benchmark/provider-doc hosts only.',
            items: { type: 'object', additionalProperties: true },
          },
          inputPricePerMillion: { type: 'number', description: 'Optional known input price per 1M tokens (shown in exception cost impact/audit; does not alter allowlist policy).' },
          outputPricePerMillion: { type: 'number', description: 'Optional known output price per 1M tokens (shown in exception cost impact/audit; does not alter allowlist policy).' },
          sourceUrl: { type: 'string', description: 'Optional pricing/benchmark source URL.' },
          qualityScore: { type: 'number', description: 'Optional task-fit quality score from cited benchmark evidence; inferred from benchmark scores when omitted.' },
          estimatedTaskCostUsd: { type: 'number', description: 'Optional estimated/actual task cost in USD; default sample uses policy priceCaps.sampleTokens and must stay within priceCaps.perTaskUsd.' },
          discountPercent: { type: 'number', description: 'Optional temporary discount percent used for ranking eligible models only; discounts never promote ineligible models.' },
        },
        required: ['provider', 'model', 'rationale'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            harness: { type: 'string' },
            harnessCode: { type: 'string' },
            sessionId: { type: 'string' },
            actor: { type: 'string' },
            provider: { type: 'string' },
            model: { type: 'string' },
            reasoningEffort: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            previousProvider: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            previousModel: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            previousReasoningEffort: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            tier: { type: 'string' },
            billingClass: { type: 'string' },
            policyStatus: { type: 'string' },
            policyReason: { type: 'string' },
            taskProfile: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            taskTier: { type: 'string' },
            budget: {
              type: 'object',
              properties: {
                status: { type: 'string' },
                remainingUsd: { oneOf: [{ type: 'number' }, { type: 'null' }] },
                requiredMinUsd: { oneOf: [{ type: 'number' }, { type: 'null' }] },
                source: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                estimatedTaskCostUsd: { oneOf: [{ type: 'number' }, { type: 'null' }] },
              },
              required: ['status', 'remainingUsd', 'requiredMinUsd', 'source', 'estimatedTaskCostUsd'],
              additionalProperties: false,
            },
            modelApproval: {
              type: 'object',
              properties: {
                required: { type: 'boolean' },
                status: { type: 'string' },
                grantId: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                confirmations: { type: 'integer' },
                role: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                taskId: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                reason: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                expiresAt: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                costImpact: { oneOf: [{ type: 'string' }, { type: 'null' }] },
              },
              required: ['required', 'status', 'grantId', 'confirmations', 'role', 'taskId', 'reason', 'expiresAt', 'costImpact'],
              additionalProperties: false,
            },
            rationale: { type: 'string' },
            localOnly: { type: 'boolean' },
            audit: {
              type: 'object',
              properties: {
                recorded: { type: 'boolean' },
                path: { type: 'string' },
                evidencePath: { type: 'string' },
                error: { oneOf: [{ type: 'string' }, { type: 'null' }] },
              },
              required: ['recorded', 'path', 'evidencePath', 'error'],
              additionalProperties: false,
            },
          },
          required: [
            'harness', 'harnessCode', 'sessionId', 'actor', 'provider', 'model', 'reasoningEffort',
            'previousProvider', 'previousModel', 'previousReasoningEffort', 'tier', 'billingClass', 'policyStatus', 'policyReason',
            'taskProfile', 'taskTier', 'budget', 'modelApproval', 'rationale', 'localOnly', 'audit',
          ],
          additionalProperties: false,
        },
        render(_args, value) {
          const auditText = value.audit.recorded ? `audit=${value.audit.path}` : `audit=NOT-RECORDED${value.audit.error ? ` (${value.audit.error})` : ''}`
          const approvalText = value.modelApproval.required
            ? `exception grant=${value.modelApproval.grantId} issued by Leader after ${value.modelApproval.confirmations} fresh confirmations bound to role=${value.modelApproval.role} task=${value.modelApproval.taskId} expires=${value.modelApproval.expiresAt}; cost=${value.modelApproval.costImpact}`
            : 'allowlisted route; no model approval required'
          return [{
            type: 'text',
            text:
              `${value.harnessCode} session ${value.sessionId} model set by ${value.actor} to ${value.provider}/${value.model}` +
              `${value.reasoningEffort === null ? ' (default effort)' : `:${value.reasoningEffort}`} ` +
              `(previous ${value.previousProvider ?? '?'}/${value.previousModel ?? '?'}${value.previousReasoningEffort ? `:${value.previousReasoningEffort}` : ''}); ` +
              `tier=${value.tier}/${value.billingClass} status=${value.policyStatus} (${value.policyReason}); taskTier=${value.taskTier}; budget=${value.budget.status} remaining=${value.budget.remainingUsd ?? 'n/a'} source=${value.budget.source ?? 'none'}; taskProfile=${value.taskProfile ?? 'unspecified'}; localOnly=${value.localOnly}; ` +
              `${approvalText}; verified by read-back; ${auditText}.`,
          }]
        },
      },
      async execute(args, exec) {
        const caller = callerAgent(exec)
        const actorPreset = callerPreset(exec)
        if (actorPreset !== LEADER_PRESET && actorPreset !== COORDINATOR_PRESET) {
          throw new ToolInputError(
            `model changes require Leader (${LEADER_PRESET}) or Coordinator (${COORDINATOR_PRESET}); active preset: ${actorPreset ?? 'unknown'}. ` +
              'Return a structured DECISION REQUEST to Leader through Coordinator instead of changing models or asking the human.',
          )
        }
        const adapter = adapterById(args?.harness)
        const omittedSession = args?.sessionId === undefined || args.sessionId === null || args.sessionId === ''
        if (omittedSession && adapter.id !== 'dsh') {
          throw new ToolInputError('sessionId is required when changing a model on an external harness')
        }
        const targetId = omittedSession ? caller.session.id : requireNonEmptyString(args.sessionId, 'sessionId')
        const provider = requireNonEmptyString(args?.provider, 'provider', 200)
        const model = requireNonEmptyString(args?.model, 'model', 200)
        const rationale = requireNonEmptyString(args?.rationale, 'rationale', 2000)
        if (containsSecretShape(rationale)) {
          throw new ToolInputError('rationale must not contain secret-shaped text; redact secrets as [REDACTED]. No model was changed.')
        }
        const reasoningEffort = args?.reasoningEffort === undefined ? undefined : String(args.reasoningEffort).trim()
        const isSelf = adapter.id === 'dsh' && targetId === caller.session.id
        let authorization = null
        if (!isSelf) {
          try {
            authorization = await authorizeSessionMutation(exec, targetId, 'model change', adapter)
          } catch (error) {
            throw error instanceof ToolInputError ? error : new ToolInputError(renderHarnessError(error, adapter.label))
          }
        }
        const targetPreset = !isSelf && authorization?.targetRow
          ? rowMetadata(authorization.targetRow).agentPreset ?? null
          : presetOfAgent(exec.agent) ?? null
        const policy = loadModelRoutingPolicy()
        const env = deps?.env ?? process.env
        const rawTaskTier = args?.taskTier === undefined || args?.taskTier === null || String(args.taskTier).trim() === ''
          ? null
          : String(args.taskTier).trim().toLowerCase()
        const taskTier = resolveTaskTier(rawTaskTier ?? undefined, policy)
        if (taskTier === null) {
          throw new ToolInputError(`unknown taskTier ${JSON.stringify(args?.taskTier)}; use easy, normal or hard. No model was changed.`)
        }
        let estimatedTaskCostUsd
        if (args?.estimatedTaskCostUsd !== undefined && args?.estimatedTaskCostUsd !== null) {
          estimatedTaskCostUsd = Number(args.estimatedTaskCostUsd)
          if (!Number.isFinite(estimatedTaskCostUsd) || estimatedTaskCostUsd < 0) {
            throw new ToolInputError('estimatedTaskCostUsd must be a non-negative number; no model was changed')
          }
        }
        let discountPercent = 0
        if (args?.discountPercent !== undefined && args?.discountPercent !== null) {
          discountPercent = Number(args.discountPercent)
          if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {
            throw new ToolInputError('discountPercent must be between 0 and 100; no model was changed')
          }
        }
        let evidenceEntries
        try {
          evidenceEntries = normalizeBenchmarkEvidence(args?.benchmarkEvidence, { policy })
        } catch (error) {
          throw new ToolInputError(error instanceof Error ? error.message : String(error))
        }
        let cached = null
        try {
          cached = await evidenceKeyFor(provider, model, { env })
        } catch {
          cached = null
        }
        let effectiveEvidence = evidenceEntries
        if (effectiveEvidence.length === 0 && cached) {
          try {
            effectiveEvidence = normalizeBenchmarkEvidence(cached.sources ?? [], { policy })
          } catch {
            effectiveEvidence = []
          }
        }
        if (effectiveEvidence.length === 0) {
          throw new ToolInputError(
            'benchmarkEvidence with at least one cited trusted benchmark or provider-doc source is required before changing a model ' +
              `(allowed hosts: ${(policy.benchmarkSources ?? []).concat(policy.providerDocSources ?? []).join(', ')}); no model was changed`,
          )
        }
        const qualityScore = qualityScoreFromEvidence({ qualityScore: args?.qualityScore, evidenceEntries: effectiveEvidence, cached })
        const classification = classifyModelRoute({
          provider,
          model,
          reasoningEffort,
          inputPricePerMillion: args?.inputPricePerMillion,
          outputPricePerMillion: args?.outputPricePerMillion,
          sourceUrl: args?.sourceUrl ?? effectiveEvidence[0]?.sourceUrl ?? cached?.sources?.[0]?.sourceUrl,
          qualityScore,
        }, { policy })
        if (classification.status === 'banned' || classification.status === 'excluded' || classification.status === 'invalid') {
          throw new ToolInputError(`model policy refused ${provider}/${model}: ${classification.policyReason}`)
        }
        const requiresApproval = classification.status === 'approval-required'
        let taskId = null
        if (requiresApproval) {
          if (actorPreset !== LEADER_PRESET) {
            throw new ToolInputError(
              `model route ${provider}/${model} is not on the owner-approved allowlist; only Leader (${LEADER_PRESET}) may request the triple human approval exception. ` +
                'Coordinator cannot approve or create model exceptions; no model was changed.',
            )
          }
          if (args?.taskId === undefined || args.taskId === null || String(args.taskId).trim() === '') {
            throw new ToolInputError(
              'taskId is required for a non-allowlisted model exception so the single-use approval binds the named model to one role/session/task; no model was changed',
            )
          }
          taskId = requireNonEmptyString(args.taskId, 'taskId', 200)
        }
        const rawTaskProfile = args?.taskProfile === undefined || args?.taskProfile === null || String(args.taskProfile).trim() === ''
          ? null
          : String(args.taskProfile).trim().slice(0, 100)
        const availableProfiles = Object.keys(policy.taskProfiles ?? {})
        if (rawTaskProfile !== null && !availableProfiles.includes(rawTaskProfile)) {
          throw new ToolInputError(
            `unknown taskProfile ${JSON.stringify(rawTaskProfile)}; available task profiles: ${availableProfiles.join(', ') || 'none'}. No model was changed.`,
          )
        }
        const defaultProfile = taskProfileForPreset(targetPreset, policy)
        const taskProfile = rawTaskProfile ?? defaultProfile?.id ?? null
        let prepared
        try {
          prepared = await prepareModelSelection(provider, model, reasoningEffort, adapter, exec.signal)
        } catch (error) {
          throw error instanceof ToolInputError ? error : new ToolInputError(renderHarnessError(error, adapter.label))
        }
        const eligibility = evaluateTaskModelPolicy({
          provider,
          model,
          taskTier,
          reasoningEffort,
          inputPricePerMillion: args?.inputPricePerMillion,
          outputPricePerMillion: args?.outputPricePerMillion,
          estimatedTaskCostUsd,
          qualityScore,
          sourceUrl: args?.sourceUrl ?? effectiveEvidence[0]?.sourceUrl ?? cached?.sources?.[0]?.sourceUrl,
        }, { policy, env })
        if (!eligibility.ok) {
          throw new ToolInputError(`model policy refused ${provider}/${model} for ${taskTier}: ${eligibility.reason}; no model was changed`)
        }
        const finalClassification = eligibility.classification ?? classification
        if ((finalClassification.status === 'approval-required') !== requiresApproval) {
          throw new ToolInputError(`model policy classification changed during validation for ${provider}/${model}; no model was changed`)
        }
        let applied
        let modelApproval = {
          required: false,
          status: 'not-required',
          grantId: null,
          confirmations: 0,
          role: targetPreset,
          taskId: null,
          reason: null,
          expiresAt: null,
          costImpact: null,
        }
        if (requiresApproval) {
          if (typeof targetPreset !== 'string' || targetPreset === '') {
            throw new ToolInputError('target role could not be resolved from the live session; refusing a non-allowlisted model exception. No model was changed.')
          }
          const costImpact = modelUsageCostImpact({
            provider,
            model,
            inputPricePerMillion: args?.inputPricePerMillion,
            outputPricePerMillion: args?.outputPricePerMillion,
          }, { policy })
          await requestTripleModelApproval(context, exec, {
            provider,
            model,
            role: targetPreset,
            sessionId: targetId,
            taskId,
            taskTier,
            reason: rationale,
            costImpact,
            budget: eligibility.budget,
            classification: finalClassification,
            policy,
            env,
          })
          let grant
          try {
            grant = issueModelApprovalGrantSync({
              provider,
              model,
              role: targetPreset,
              sessionId: targetId,
              taskId,
            }, {
              reason: rationale,
              approvedBy: actorPreset,
              confirmations: approvalPolicyFor(policy).confirmations,
              taskTier,
              inputPricePerMillion: args?.inputPricePerMillion,
              outputPricePerMillion: args?.outputPricePerMillion,
              estimatedTaskCostUsd,
              qualityScore,
              env,
              policy,
            })
          } catch (error) {
            throw new ToolInputError(`could not issue model exception approval grant: ${error instanceof Error ? error.message : String(error)}; no model was changed`)
          }
          try {
            applied = await adapter.applyModelSelection(targetId, prepared.selection, exec.signal)
          } catch (error) {
            try { revokeModelApprovalGrantSync(grant.id, 'model selection application failed after approval', { env }) } catch {}
            throw new ToolInputError(renderHarnessError(error, adapter.label))
          }
          const activation = activateModelApprovalGrantSync(grant.id, {
            provider,
            model,
            role: targetPreset,
            sessionId: targetId,
            taskId,
          }, { env })
          if (!activation.ok) {
            try { revokeModelApprovalGrantSync(grant.id, `activation failed: ${activation.reason}`, { env }) } catch {}
            try {
              if (applied?.previous) await adapter.applyModelSelection(targetId, applied.previous, exec.signal)
            } catch {}
            throw new ToolInputError(`model exception grant could not be activated (${activation.reason}); selection was reverted where possible and the Host guard fails closed. No exception is active.`)
          }
          modelApproval = {
            required: true,
            status: 'approved',
            grantId: grant.id,
            confirmations: activation.grant.confirmations,
            role: targetPreset,
            taskId,
            reason: rationale,
            expiresAt: activation.grant.expiresAt,
            costImpact,
          }
        } else {
          try {
            applied = await adapter.applyModelSelection(targetId, prepared.selection, exec.signal)
          } catch (error) {
            throw new ToolInputError(renderHarnessError(error, adapter.label))
          }
        }
        const budgetSnapshot = {
          status: eligibility.budget?.status ?? 'unknown',
          remainingUsd: eligibility.budget?.remainingUsd ?? null,
          requiredMinUsd: eligibility.budget?.requiredMinUsd ?? null,
          source: eligibility.budget?.budgetSource ?? null,
          estimatedTaskCostUsd: eligibility.budget?.estimatedTaskCostUsd ?? null,
        }
        const policyReason = finalClassification.ok
          ? `${finalClassification.policyReason}; ${eligibility.budget?.reason ?? ''}`.trim()
          : `Leader triple-approved single-use hard-task exception; ${finalClassification.policyReason}`
        const auditRecord = {
          at: new Date().toISOString(),
          type: 'model-selection',
          actor: actorPreset,
          actorSessionId: caller.session.id,
          harness: adapter.id,
          harnessCode: adapter.code,
          sessionId: targetId,
          targetRole: targetPreset,
          previous: applied.previous
            ? { provider: applied.previous.provider ?? null, model: applied.previous.model ?? null, reasoningEffort: applied.previous.reasoningEffort ?? null }
            : null,
          selected: {
            provider: applied.selected.provider,
            model: applied.selected.model,
            reasoningEffort: applied.selected.reasoningEffort ?? null,
          },
          tier: finalClassification.tier,
          billingClass: finalClassification.billingClass ?? (finalClassification.tier === 'free' ? 'free' : 'plan'),
          policyStatus: finalClassification.policyStatus,
          policyReason,
          taskProfile,
          taskTier,
          budget: budgetSnapshot,
          qualityScore,
          discountPercent,
          taskId: taskId ?? null,
          modelApproval,
          rationale,
          benchmarkEvidence: effectiveEvidence,
          localOnly: true,
        }
        let audit = { recorded: false, path: '', evidencePath: '', error: null }
        try {
          const written = await appendModelRoutingAudit(auditRecord, evidenceEntries, { env })
          audit = { recorded: true, path: written.auditPath, evidencePath: written.evidencePath, error: null }
        } catch (error) {
          audit = { recorded: false, path: '', evidencePath: '', error: renderHarnessError(error, 'Model routing audit') }
        }
        return {
          harness: adapter.id,
          harnessCode: adapter.code,
          sessionId: targetId,
          actor: actorPreset,
          provider: applied.selected.provider,
          model: applied.selected.model,
          reasoningEffort: applied.selected.reasoningEffort ?? null,
          previousProvider: applied.previous?.provider ?? null,
          previousModel: applied.previous?.model ?? null,
          previousReasoningEffort: applied.previous?.reasoningEffort ?? null,
          tier: finalClassification.tier,
          billingClass: finalClassification.billingClass ?? (finalClassification.tier === 'free' ? 'free' : 'plan'),
          policyStatus: finalClassification.policyStatus,
          policyReason,
          taskProfile,
          taskTier,
          budget: budgetSnapshot,
          modelApproval,
          rationale,
          localOnly: true,
          audit,
        }
      },
    },


  ]
}
