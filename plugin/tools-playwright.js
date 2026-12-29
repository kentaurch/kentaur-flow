/** Tool definitions for Kestrel Flow playwright operations. */
export function createPlaywrightTools(context) {
  const {
    DEFAULT_PLAYWRIGHT_APPROVAL_TTL_MS,
    DEFAULT_PLAYWRIGHT_BLOCKED_PORTS,
    EDITOR_PRESETS,
    GATES,
    GRAPHIFY_COMMAND_NAME,
    GRAPHIFY_QUERY_TOOLS,
    INTERNET_MODE_PRESET,
    INTERNET_ONLY_TOOLS,
    MAX_EVIDENCE_ITEMS,
    MAX_EVIDENCE_OUTPUT,
    MAX_EXPECTED_EXIT_CODES,
    MAX_FIX_ROUNDS,
    MAX_QA_EVIDENCE_BYTES,
    MAX_QA_EVIDENCE_FILENAME,
    MAX_REMAINING_RISK,
    MAX_RULEBOOK_PROMPT_CHARS,
    MAX_RUN_ID,
    MAX_WAIVER_REASON,
    PLAYWRIGHT_BLOCKED_HOSTNAMES,
    PLAYWRIGHT_BLOCKED_PORTS,
    PLAYWRIGHT_DENIED_TOOLS,
    PLAYWRIGHT_GUARD_PROXY_HOST,
    PLAYWRIGHT_GUARD_PROXY_PORT,
    PLAYWRIGHT_TARGET_APPROVER_PRESETS,
    PLAYWRIGHT_TOOL_PREFIX,
    PlaywrightGuardError,
    QA_BROWSER_PRESETS,
    QA_EVIDENCE_FILENAME_RE,
    QA_EVIDENCE_PRESETS,
    READ_ONLY_ROLES,
    REQUIRED_FINAL_GATES,
    RULEBOOK_FILES,
    RULEBOOK_TEMPLATES,
    RUN_ID_RE,
    SECRET_PATTERN_RULES,
    START_LOCKED_PRESETS,
    STATUSES,
    TOOL_NAMES,
    ToolInputError,
    VERDICTS,
    activePreset,
    appendChangeLog,
    assertNaEligible,
    assertPassEvidence,
    assertRulebookFits,
    assertTargetApprovable,
    assertTargetResolutionSafe,
    blockedTargetReason,
    buildRulebookPrompt,
    callerAgent,
    captureHostEvidence,
    collectEvidenceBlocks,
    composeRulebookPrompt,
    configurePlaywrightTargetsForTests,
    containsSecretShape,
    createHash,
    createPlaywrightGuardState,
    createPlaywrightProxyServer,
    ctx,
    currentRulebookContents,
    deps,
    ensureRulebookFile,
    ensureSection,
    escapeRegExp,
    formatRuleLine,
    fs,
    fsConstants,
    graphifyCommandRefusal,
    insertIntoSection,
    inspectPermission,
    isGitRepositoryPath,
    isInternetOnlyToolName,
    isTesterToolAllowed,
    isoTimestamp,
    latestRunForSession,
    ledgerRoot,
    lockRolePermissionAtStart,
    name,
    nextRuleId,
    normalizeApprovedTarget,
    normalizeHostCapturesInput,
    normalizeModelEvidenceInput,
    normalizeRulebookFile,
    nowIso,
    optionalBoolean,
    optionalInteger,
    os,
    parseRuleLine,
    path,
    permissionService,
    playwrightApprovalSessionId,
    playwrightApprovedTargets,
    playwrightTargetGuardRefusal,
    playwrightTargetState,
    qaBrowserToolRefusal,
    qaEvidenceRoot,
    qaToolRefusal,
    randomUUID,
    readFileSync,
    readRulebook,
    readRun,
    redactSecrets,
    refuseSecret,
    renderReport,
    requestRulebookApproval,
    requestWaiverApproval,
    requireKFlow,
    requireKeeperAgent,
    requireNonEmptyString,
    requireQaEvidenceRole,
    requireReadOnlyKFlow,
    resetPlaywrightTargetsForTests,
    resolveAllowedTargetAddress,
    resolveApprovalTtlMs,
    resolveConfiguredBlockedPorts,
    restrictDisallowedAgentTools,
    rulebookFileFor,
    rulebookPrefix,
    rulebookRoot,
    runDirFor,
    runFileFor,
    serviceOf,
    sha256Hex,
    shouldHideGlobalTool,
    singleLine,
    stableJson,
    syncGraphifyCommandGuard,
    validateEvidenceInput,
    validateExpectedExitCodes,
    validateHostCaptureInput,
    validateQaEvidenceFilename,
    validateRunId,
    validateScope,
    validateStoredPassEvidence,
    validateStoredWaiver,
    writeJsonAtomic,
    writeRulebook,
  } = context
  return [
    {
      name: 'playwright_target_approve',
      description:
        'Leader (kflow) only: authorize one exact Playwright test target origin for a QA/EGM (egm) root session (or the Leader session when sessionId is omitted). ' +
        'Leader validates scope and policy directly with no human approval card; the approval is stored for the target QA session (inherited by its Tester subagents) ' +
        'and expires automatically after the configured approval TTL. QA/EGM cannot approve targets itself; it must request Leader authorization through Coordinator. ' +
        'Targets on DSH/internal ports or hosts (including configured blocked ports, localhost, private/link-local/internal addresses), or hostnames resolving to non-public ' +
        'addresses are refused before approval. Approval is in memory only and is lost on restart (fail closed); the guard proxy allows only approved exact origins ' +
        'and blocks redirects/new tabs/page requests to everything else.',
      parameters: {
        type: 'object',
        properties: {
          target: {
            type: 'string',
            description: 'Exact target URL or origin to approve, for example http://127.0.0.1:4321.',
          },
          sessionId: {
            type: 'string',
            description: 'Optional QA/EGM root session id receiving the approval; omit to approve for the Leader session.',
          },
        },
        required: ['target'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            origin: { type: 'string' },
            approved: { type: 'boolean' },
            alreadyApproved: { type: 'boolean' },
            targets: { type: 'array', items: { type: 'string' } },
          },
          required: ['origin', 'approved', 'alreadyApproved', 'targets'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text: `playwright_target_approve: ${value.origin} approved=${value.approved}; alreadyApproved=${value.alreadyApproved}; ` +
              `approved targets=[${value.targets.join(', ')}]`,
          }]
        },
      },
      async execute(args, exec) {
        const agent = callerAgent(exec)
        const preset = activePreset(ctx, agent)
        if (preset !== 'kflow') {
          throw new ToolInputError(
            `playwright_target_approve requires Leader (kflow); active preset: ${preset ?? 'unknown'}. QA/EGM must request target authorization through Coordinator to Leader; no card was shown to the human.`,
          )
        }
        let targetSessionId = playwrightApprovalSessionId(agent)
        if (targetSessionId === '') throw new ToolInputError('playwright_target_approve requires a live agent session id; no target was approved')
        const requestedSessionId = typeof args?.sessionId === 'string' && args.sessionId.trim() !== ''
          ? args.sessionId.trim()
          : null
        if (requestedSessionId !== null && requestedSessionId !== agent.session.id) {
          const sessionController = serviceOf(ctx, 'sessionController')
          if (!sessionController || typeof sessionController.resolveAgent !== 'function') {
            throw new ToolInputError('playwright_target_approve cannot resolve target QA session: Host sessionController is unavailable; no target was approved')
          }
          let resolved
          try {
            resolved = await sessionController.resolveAgent(requestedSessionId)
          } catch (error) {
            throw new ToolInputError(`playwright_target_approve target QA session ${requestedSessionId} could not be resolved: ${error instanceof Error ? error.message : String(error)}; no target was approved`)
          }
          const targetAgent = resolved?.agent ?? (resolved?.session ? resolved : null)
          if (!targetAgent?.session || targetAgent.session.header?.origin === 'subagent') {
            throw new ToolInputError(`playwright_target_approve target ${requestedSessionId} is not a live root QA/EGM session; no target was approved`)
          }
          const targetPreset = activePreset(ctx, targetAgent)
          if (targetPreset !== 'egm') {
            throw new ToolInputError(`playwright_target_approve target session must be QA/EGM (egm); got ${targetPreset ?? 'unknown'}; no target was approved`)
          }
          const leaderCwd = typeof agent.session.header?.cwd === 'string' ? path.resolve(agent.session.header.cwd) : null
          const targetCwd = typeof targetAgent.session.header?.cwd === 'string' ? path.resolve(targetAgent.session.header.cwd) : null
          if (leaderCwd === null || targetCwd === null || leaderCwd !== targetCwd) {
            throw new ToolInputError(`playwright_target_approve target QA session workspace must match Leader workspace; no target was approved`)
          }
          targetSessionId = playwrightApprovalSessionId(targetAgent)
        }
        let origin
        try {
          origin = await assertTargetApprovable(args?.target, { blockedPorts: playwrightTargetState.blockedPorts })
        } catch (error) {
          if (error instanceof PlaywrightGuardError) throw new ToolInputError(error.message)
          throw error
        }
        if (playwrightTargetState.has(origin, targetSessionId)) {
          return { origin, approved: true, alreadyApproved: true, targets: playwrightTargetState.list(targetSessionId) }
        }
        playwrightTargetState.approve(origin, targetSessionId)
        return { origin, approved: true, alreadyApproved: false, targets: playwrightTargetState.list(targetSessionId) }
      },
    },
  ]
}
