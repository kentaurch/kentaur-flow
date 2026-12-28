/** Tool definitions for Kestrel Flow playwright operations. */
export function createPlaywrightTools(context) {
  const {
    DEFAULT_PLAYWRIGHT_APPROVAL_TTL_MS,
    DEFAULT_PLAYWRIGHT_BLOCKED_PORTS,
    EDITOR_PRESETS,
    EXTERNAL_SUBAGENT_DENIED_PRESETS,
    EXTERNAL_SUBAGENT_TOOLS,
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
        'Approve one exact Playwright test target origin for this running service only. Allowed for QA/EGM (egm) and Leader (kflow) ' +
        'sessions. Approvals are scoped to the approving session (inherited by its subagents) and expire automatically after the ' +
        'configured approval TTL. The live UI approval card shows the exact origin and requires the human to select the exact Approve option with no ' +
        'custom text; typed text (including Approve/No), Reject, Skip, close, or no answer approves nothing. Targets on DSH/internal ' +
        'ports or hosts (including configured blocked ports, localhost, private/link-local/internal addresses), or hostnames ' +
        'resolving to non-public addresses are refused before the card. Approval is in memory only and is lost on restart (fail closed); ' +
        'the guard proxy allows only approved exact origins and blocks redirects/new tabs/page requests to everything else.',
      parameters: {
        type: 'object',
        properties: {
          target: {
            type: 'string',
            description: 'Exact target URL or origin to approve, for example http://127.0.0.1:4321.',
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
        if (!PLAYWRIGHT_TARGET_APPROVER_PRESETS.includes(preset ?? '')) {
          throw new ToolInputError(
            `playwright_target_approve requires QA/EGM (egm) or Leader (kflow) preset; active preset: ${preset ?? 'unknown'}`,
          )
        }
        const sessionId = playwrightApprovalSessionId(agent)
        if (sessionId === '') {
          throw new ToolInputError('playwright_target_approve requires a live agent session id; no target was approved')
        }
        let origin
        try {
          origin = await assertTargetApprovable(args?.target, { blockedPorts: playwrightTargetState.blockedPorts })
        } catch (error) {
          if (error instanceof PlaywrightGuardError) throw new ToolInputError(error.message)
          throw error
        }
        if (playwrightTargetState.has(origin, sessionId)) {
          return { origin, approved: true, alreadyApproved: true, targets: playwrightTargetState.list(sessionId) }
        }
        const userQuestions = serviceOf(ctx, 'userQuestions')
        if (!userQuestions || typeof userQuestions.ask !== 'function') {
          throw new ToolInputError(
            'Playwright target approval requires the live Host userQuestions UI service, which is unavailable; no target was approved',
          )
        }
        const questionId = 'playwright-target-approval'
        const ttlSeconds = Math.max(1, Math.round(playwrightTargetState.ttlMs / 1000))
        const prompt = [
          'Approve this Playwright test target origin for this running service?',
          '',
          `Target origin: ${origin}`,
          '',
          'Select "Approve" to allow exactly this origin in the Playwright guard proxy for this session (and its subagents) only. ' +
            `Only the exact Approve option counts; typed text including "Approve" or "No", Reject, Skip, close, or no answer approves nothing. ` +
            `No other origin becomes allowed, the approval expires in about ${ttlSeconds} second${ttlSeconds === 1 ? '' : 's'}, and it is lost on service restart.`,
        ].join('\n')
        let answer
        try {
          answer = await userQuestions.ask({
            questions: [{
              id: questionId,
              header: 'Approve Playwright target?',
              question: prompt,
              options: [
                { label: 'Approve', description: `Allow only ${origin} for Playwright; no other origin is approved.` },
                { label: 'Reject', description: 'Refuse; nothing is approved.' },
              ],
            }],
            agent,
            signal: exec.signal,
          })
        } catch (error) {
          throw new ToolInputError(
            `Playwright target approval was not granted: ${error instanceof Error ? error.message : String(error)}; no target was approved`,
          )
        }
        const items = Array.isArray(answer?.answers) ? answer.answers : []
        const item = items.find((entry) => entry && entry.id === questionId)
        if (!item) throw new ToolInputError('Playwright target approval was not granted: empty answer; no target was approved')
        const custom = typeof item.custom === 'string' ? item.custom.trim() : ''
        if (custom !== '') {
          throw new ToolInputError('Playwright target approval requires the exact Approve option; typed text does not approve; no target was approved')
        }
        const selected = Array.isArray(item.selected) ? item.selected.filter((value) => typeof value === 'string') : []
        if (selected.length !== 1 || selected[0] !== 'Approve') {
          throw new ToolInputError(
            `Playwright target approval was not granted (${selected.length === 0 ? 'no selection' : `selected ${JSON.stringify(selected[0])}`}); no target was approved`,
          )
        }
        playwrightTargetState.approve(origin, sessionId)
        return { origin, approved: true, alreadyApproved: false, targets: playwrightTargetState.list(sessionId) }
      },
    },
  ]
}
