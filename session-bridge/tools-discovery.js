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
    containsSecretShape,
    createExternalAdapters,
    deps,
    dshAdapter,
    evaluateModelCandidate,
    evidenceKeyFor,
    externalAdapters,
    extractEvidenceRecord,
    extractRecord,
    formatModelSelection,
    getService,
    harnessCodeFor,
    isAbsolute,
    llm,
    loadCapabilityRegistry,
    loadModelRoutingPolicy,
    log,
    modelFreeHint,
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
    readModelRoutingEvidence,
    readModelSelection,
    redactSecrets,
    refreshTargetRow,
    renderHarnessError,
    renderRow,
    requireNonEmptyString,
    resolveAgentRecord,
    resolveAncestorForQuestion,
    resolveProjectCode,
    resolveSelectableAgent,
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
        '(opencode/opd, openhands/ohd, openharness/ohr, goose/goo, hermesagent/hma, openclaw/clw, cline/cln) without asking permission, and name it under the required convention ' +
        '(Harness Code) - (Project Code): (Role) (for example DSH - KT: QA). cwd must be absolute. projectCode comes from explicit ' +
        'input or workspace .kentaur-flow.json projectCode; if absent Coordinator asks Leader/human at G0. Optional model route is ' +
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
        if (provider !== null && model !== null) await validateModelSelection(provider, model, reasoningEffort, adapter, exec.signal)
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
        'List currently routable AI models grouped by provider with reasoning effort ids for a harness, plus the KFlow routing policy ' +
        '(provider exclusions, owner-paid plan providers, priority tiers, task profiles, cost cap and benchmark sources) and cached cited evidence. ' +
        'Optional harness defaults to dsh. Leader uses this catalog plus live benchmark research to choose the best eligible model per task/session. ' +
        'Providers marked excluded (for example opencode-zen-free free router) must never be selected.',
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
                      },
                      required: ['id', 'name', 'reasoningEfforts', 'defaultReasoningEffort', 'freeHint'],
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
          },
          required: ['defaultProvider', 'defaultModel', 'defaultReasoningEffort', 'groups', 'failures', 'routingPolicy', 'cachedEvidence'],
          additionalProperties: false,
        },
        render(_args, value) {
          const lines = [
            `Default: ${value.defaultProvider ?? '?'}/${value.defaultModel ?? '?'}${value.defaultReasoningEffort ? `:${value.defaultReasoningEffort}` : ''}`,
            `Policy: cost cap $${value.routingPolicy?.costCapUsdPerMillionInputOrOutput ?? 1}/1M; priority subscription-free > free > subscription > paid; excluded providers: ${Object.keys(value.routingPolicy?.excludedProviders ?? {}).join(', ') || 'none'}`,
          ]
          for (const group of value.groups) {
            lines.push(`${group.name} (${group.id})${group.excluded ? ` [EXCLUDED: ${group.excludedReason ?? 'policy'}]` : group.paidPlanProvider ? ` [paid-plan provider: ${group.plan ?? 'owner-confirmed'}]` : ''}:`)
            for (const model of group.models) {
              const efforts = model.reasoningEfforts.length > 0 ? ` [efforts: ${model.reasoningEfforts.join(', ')}${model.defaultReasoningEffort ? `; default ${model.defaultReasoningEffort}` : ''}]` : ''
              lines.push(`- ${group.id}/${model.id} — ${model.name}${model.freeHint ? ' [free endpoint hint]' : ''}${efforts}`)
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
        return {
          defaultProvider: typeof def.provider === 'string' ? def.provider : (typeof catalog?.defaultProvider === 'string' ? catalog.defaultProvider : null),
          defaultModel: typeof def.model === 'string' ? def.model : (typeof catalog?.defaultModel === 'string' ? catalog.defaultModel : null),
          defaultReasoningEffort: typeof def.reasoningEffort === 'string' ? def.reasoningEffort : (typeof catalog?.defaultReasoningEffort === 'string' ? catalog.defaultReasoningEffort : null),
          groups: (catalog?.groups ?? []).map(group => {
            const providerInfo = providerPolicyFor(String(group.id), policy)
            return {
              id: String(group.id),
              name: String(group.name ?? group.id),
              excluded: providerInfo.excluded === true,
              excludedReason: providerInfo.excluded ? providerInfo.exclusionReason : null,
              paidPlanProvider: providerInfo.paidPlan !== null,
              plan: providerInfo.paidPlan?.plan ?? null,
              models: (group.models ?? []).map(model => ({
                id: String(model.id),
                name: String(model.name ?? model.id),
                reasoningEfforts: (model.reasoning?.efforts ?? model.reasoningEfforts ?? []).map(effort => typeof effort === 'string' ? effort : String(effort.id)).filter(Boolean),
                defaultReasoningEffort: typeof model.reasoning?.defaultEffort === 'string'
                  ? model.reasoning.defaultEffort
                  : typeof model.defaultReasoningEffort === 'string' ? model.defaultReasoningEffort : null,
                freeHint: modelFreeHint(String(group.id), String(model.id), policy),
              })),
            }
          }),
          failures: (catalog?.failures ?? []).map(failure => ({
            id: String(failure.id ?? ''),
            name: String(failure.name ?? failure.id ?? ''),
            message: String(failure.message ?? ''),
          })),
          routingPolicy: routingPolicySummary(policy),
          cachedEvidence,
        }
      },
    },

    // ── 6. session_bridge_select_model ──────────────────────────────────
    {
      name: 'session_bridge_select_model',
      description:
        'Autonomously change an AI model and optional reasoning effort for any root role session (or self) on a harness. ' +
        'Allowed only for Leader (kflow) and Coordinator (orchestrator): no human approval, approvalRef, error prompt or GUI step is required. ' +
        'Changes are session-local (never update the global default), validated against the live catalog and KFlow routing policy ' +
        '(excluded free-router providers refused; paid-plan provider free endpoints first, then other free, subscription-covered paid, ' +
        'then cheapest paid within the $1/1M input OR output cap), verified by model-selection read-back, and recorded in ' +
        'the model-routing audit ledger with rationale and cited benchmark evidence. Use session_bridge_models first for valid ids and policy.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Optional target harness id/code (defaults to dsh).' },
          sessionId: { type: 'string', description: 'Optional target root session id; omit for the calling DSH session.' },
          provider: { type: 'string', minLength: 1, description: 'Provider id from session_bridge_models.' },
          model: { type: 'string', minLength: 1, description: 'Model id under the provider.' },
          reasoningEffort: { type: 'string', description: 'Optional supported reasoning effort id for that model.' },
          taskProfile: { type: 'string', description: 'Optional task profile id from session_bridge_models.routingPolicy.taskProfiles (defaults from target role).' },
          rationale: { type: 'string', minLength: 1, description: 'Required Leader/Coordinator rationale for this model assignment (task fit, evidence, reason).' },
          benchmarkEvidence: {
            type: 'array',
            maxItems: 8,
            description: 'Cited benchmark/pricing evidence entries {sourceUrl, checkedAt?, summary, scores?}; trusted benchmark hosts only.',
            items: { type: 'object', additionalProperties: true },
          },
          isFree: { type: 'boolean', description: 'Optional free-endpoint evidence flag (auto-inferred for configured free endpoint hints when omitted).' },
          subscriptionCovered: { type: 'boolean', description: 'Optional owner-confirmed plan coverage flag for non-free models.' },
          subscriptionPlan: { type: 'string', description: 'Required with subscriptionCovered (owner-confirmed plan name).' },
          inputPricePerMillion: { type: 'number', description: 'Optional paid input price per 1M tokens.' },
          outputPricePerMillion: { type: 'number', description: 'Optional paid output price per 1M tokens.' },
          sourceUrl: { type: 'string', description: 'Optional pricing/benchmark source URL.' },
          qualityScore: { type: 'number', description: 'Optional task-fit quality score from cited benchmark evidence.' },
        },
        required: ['provider', 'model', 'rationale'],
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
            actor: { type: 'string' },
            provider: { type: 'string' },
            model: { type: 'string' },
            reasoningEffort: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            previousProvider: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            previousModel: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            previousReasoningEffort: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            tier: { type: 'string' },
            policyReason: { type: 'string' },
            taskProfile: { oneOf: [{ type: 'string' }, { type: 'null' }] },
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
            'previousProvider', 'previousModel', 'previousReasoningEffort', 'tier', 'policyReason',
            'taskProfile', 'rationale', 'localOnly', 'audit',
          ],
          additionalProperties: false,
        },
        render(_args, value) {
          const auditText = value.audit.recorded ? `audit=${value.audit.path}` : `audit=NOT-RECORDED${value.audit.error ? ` (${value.audit.error})` : ''}`
          return [{
            type: 'text',
            text:
              `${value.harnessCode} session ${value.sessionId} model set by ${value.actor} to ${value.provider}/${value.model}` +
              `${value.reasoningEffort === null ? ' (default effort)' : `:${value.reasoningEffort}`} ` +
              `(previous ${value.previousProvider ?? '?'}/${value.previousModel ?? '?'}${value.previousReasoningEffort ? `:${value.previousReasoningEffort}` : ''}); ` +
              `tier=${value.tier} (${value.policyReason}); taskProfile=${value.taskProfile ?? 'unspecified'}; localOnly=${value.localOnly}; verified by read-back; ${auditText}.`,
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
        const candidateInput = {
          provider,
          model,
          reasoningEffort,
          isFree: args?.isFree,
          subscriptionCovered: args?.subscriptionCovered,
          subscriptionPlan: args?.subscriptionPlan,
          inputPricePerMillion: args?.inputPricePerMillion,
          outputPricePerMillion: args?.outputPricePerMillion,
          sourceUrl: args?.sourceUrl ?? effectiveEvidence[0]?.sourceUrl ?? cached?.sources?.[0]?.sourceUrl,
          qualityScore: args?.qualityScore,
        }
        if (candidateInput.isFree === undefined && modelFreeHint(provider, model, policy) && !providerPolicyFor(provider, policy).excluded) {
          candidateInput.isFree = true
        }
        const policyResult = evaluateModelCandidate(candidateInput, { policy })
        if (!policyResult.ok) {
          throw new ToolInputError(`model policy refused ${provider}/${model}: ${policyResult.reason}`)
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
        let applied
        try {
          applied = await adapter.applyModelSelection(targetId, prepared.selection, exec.signal)
        } catch (error) {
          throw new ToolInputError(renderHarnessError(error, adapter.label))
        }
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
          tier: policyResult.tier,
          policyReason: policyResult.reason,
          taskProfile,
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
          tier: policyResult.tier,
          policyReason: policyResult.reason,
          taskProfile,
          rationale,
          localOnly: true,
          audit,
        }
      },
    },

  ]
}
