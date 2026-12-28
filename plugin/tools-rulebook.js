/** Tool definitions for Kestrel Flow rulebook operations. */
export function createRulebookTools(context) {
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
      name: 'rulebook_read',
      description:
        'Read the universal Taste or Agent Rules rulebook (available to every session). Use before UI/UX/design/layout work, code changes, or delegation. The same rules are injected into the system prompt for every preset; only the Keeper Agent (Custodian Mode preset) may edit them.',
      parameters: {
        type: 'object',
        properties: {
          file: { type: 'string', enum: [...RULEBOOK_FILES], description: 'Rulebook file: taste or agent-rules.' },
        },
        required: ['file'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            file: { type: 'string' },
            text: { type: 'string' },
          },
          required: ['file', 'text'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: value.text }]
        },
      },
      async execute(args, exec) {
        callerAgent(exec)
        const file = normalizeRulebookFile(args?.file)
        const text = await readRulebook(file)
        return { file, text }
      },
    },
    {
      name: 'rulebook_search',
      description:
        'Search the universal Taste / Agent Rules rulebook for matching text. Returns bounded file/line matches; available to every session.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', minLength: 1, description: 'Case-insensitive literal text to find.' },
          file: { type: 'string', enum: [...RULEBOOK_FILES], description: 'Optional rulebook file to search; omit for both.' },
        },
        required: ['query'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            query: { type: 'string' },
            matches: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  file: { type: 'string' },
                  line: { type: 'integer' },
                  text: { type: 'string' },
                },
                required: ['file', 'line', 'text'],
                additionalProperties: false,
              },
            },
          },
          required: ['query', 'matches'],
          additionalProperties: false,
        },
        render(_args, value) {
          if (value.matches.length === 0) return [{ type: 'text', text: `No rulebook matches for ${JSON.stringify(value.query)}.` }]
          return [{
            type: 'text',
            text: value.matches.map(match => `${match.file}:${match.line}: ${match.text}`).join('\n'),
          }]
        },
      },
      async execute(args, exec) {
        callerAgent(exec)
        const query = requireNonEmptyString(args?.query, 'query', 200)
        const files = args?.file === undefined ? [...RULEBOOK_FILES] : [normalizeRulebookFile(args.file)]
        const needle = query.toLowerCase()
        const matches = []
        for (const file of files) {
          const content = await readRulebook(file)
          const lines = content.split(/\r?\n/u)
          for (const [index, line] of lines.entries()) {
            if (line.toLowerCase().includes(needle)) {
              matches.push({ file, line: index + 1, text: line.slice(0, 500) })
              if (matches.length >= 50) break
            }
          }
          if (matches.length >= 50) break
        }
        return { query, matches }
      },
    },
    {
      name: 'qa_evidence_write',
      description:
        'QA/EGM (egm) and Tester (tester) only: write a plain-text report inside the single configured QA ' +
        'evidence folder outside the project. Read-only role session required. Rejects absolute paths, traversal, ' +
        'symlink escapes, secret-shaped text and oversized content. Project files are never writable through this tool.',
      parameters: {
        type: 'object',
        properties: {
          filename: {
            type: 'string',
            minLength: 1,
            description: 'Relative path inside the QA evidence folder, e.g. "run-1/phone-360x640-report.md".',
          },
          content: { type: 'string', description: 'UTF-8 report text; secrets must be redacted as [REDACTED].' },
          append: { type: 'boolean', description: 'Append to an existing evidence file instead of replacing it. Defaults to false.' },
        },
        required: ['filename', 'content'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            relativePath: { type: 'string' },
            path: { type: 'string' },
            bytes: { type: 'integer' },
            sha256: { type: 'string' },
            append: { type: 'boolean' },
            writtenAt: { type: 'string' },
            sessionId: { type: 'string' },
          },
          required: ['relativePath', 'path', 'bytes', 'sha256', 'append', 'writtenAt', 'sessionId'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text:
              `qa_evidence_write: ${value.relativePath} (${value.bytes} bytes, sha256=${value.sha256}, ` +
              `append=${value.append}) at ${value.path} from session ${value.sessionId}.`,
          }]
        },
      },
      async execute(args, exec) {
        const agent = requireQaEvidenceRole(ctx, exec)
        const filename = validateQaEvidenceFilename(args?.filename)
        const content = args?.content
        if (typeof content !== 'string') throw new ToolInputError('content must be a string')
        if (containsSecretShape(content)) refuseSecret('content')
        const append = optionalBoolean(args?.append, 'append', false)
        const contentBytes = Buffer.byteLength(content, 'utf8')
        if (!append && contentBytes > MAX_QA_EVIDENCE_BYTES) {
          throw new ToolInputError(`content must be at most ${MAX_QA_EVIDENCE_BYTES} bytes`)
        }
        const root = qaEvidenceRoot()
        await fs.mkdir(root, { recursive: true, mode: 0o700 })
        try { await fs.chmod(root, 0o700) } catch { /* best effort on existing root */ }
        const rootReal = await fs.realpath(root)
        const target = path.resolve(rootReal, filename)
        if (target === rootReal || !target.startsWith(rootReal + path.sep)) {
          throw new ToolInputError('filename resolves outside the QA evidence folder')
        }
        const parent = path.dirname(target)
        await fs.mkdir(parent, { recursive: true, mode: 0o700 })
        const parentReal = await fs.realpath(parent)
        if (parentReal !== rootReal && !parentReal.startsWith(rootReal + path.sep)) {
          throw new ToolInputError('filename parent resolves outside the QA evidence folder (symlink refused)')
        }
        let existingSize = 0
        try {
          const stat = await fs.lstat(target)
          if (stat.isSymbolicLink()) throw new ToolInputError('evidence target must not be a symlink')
          if (!stat.isFile()) throw new ToolInputError('evidence target must be a regular file')
          existingSize = stat.size
        } catch (error) {
          if (error instanceof ToolInputError) throw error
          if (error?.code !== 'ENOENT') throw error
        }
        if (append && existingSize + contentBytes > MAX_QA_EVIDENCE_BYTES) {
          throw new ToolInputError(`appended content would exceed ${MAX_QA_EVIDENCE_BYTES} bytes for this evidence file`)
        }
        const baseFlags = fsConstants.O_WRONLY | fsConstants.O_CREAT | (append ? fsConstants.O_APPEND : fsConstants.O_TRUNC)
        const flags = fsConstants.O_NOFOLLOW ? (baseFlags | fsConstants.O_NOFOLLOW) : baseFlags
        let handle
        try {
          handle = await fs.open(target, flags, 0o600)
          await handle.writeFile(content, 'utf8')
        } catch (error) {
          throw new ToolInputError(
            `qa_evidence_write failed for ${filename}: ${error instanceof Error ? error.message : String(error)}`,
          )
        } finally {
          if (handle) await handle.close().catch(() => {})
        }
        await fs.chmod(target, 0o600)
        const finalBytes = append ? await fs.readFile(target) : Buffer.from(content, 'utf8')
        return {
          relativePath: filename,
          path: target,
          bytes: finalBytes.length,
          sha256: sha256Hex(finalBytes),
          append,
          writtenAt: nowIso(),
          sessionId: agent.session.id,
        }
      },
    },
    {
      name: 'rulebook_add',
      description:
        'Keeper Agent (Custodian Mode preset) only: add one recorded rule to the universal Taste or Agent Rules rulebook with a stable ID, section, severity, scope and change-log entry. Requires a live human Approve selection in the Host UI prompt showing the exact rule line; custom text/skip/close/unanswered cancels and saves nothing. Refuses writes that would exceed the rulebook prompt cap. Does not modify target code; secrets are rejected.',
      parameters: {
        type: 'object',
        properties: {
          file: { type: 'string', enum: [...RULEBOOK_FILES] },
          section: { type: 'string', description: 'Existing or new markdown section heading.' },
          rule: { type: 'string', description: 'The rule/preference text in one concise statement.' },
          scope: { type: 'string', description: 'Optional applicability scope (default global).' },
          reason: { type: 'string', description: 'Optional rationale/example.' },
          severity: { type: 'string', enum: ['hard', 'preference'], description: 'hard prohibition or preference; default preference.' },
        },
        required: ['file', 'section', 'rule'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            file: { type: 'string' },
            id: { type: 'string' },
            section: { type: 'string' },
            line: { type: 'string' },
            path: { type: 'string' },
          },
          required: ['file', 'id', 'section', 'line', 'path'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: `Recorded ${value.id} in ${value.file}.md (${value.section}): ${value.line}\nPath: ${value.path}` }]
        },
      },
      async execute(args, exec) {
        const agent = await requireKeeperAgent(ctx, exec)
        const file = normalizeRulebookFile(args?.file)
        const section = singleLine(args?.section, 'section', 80)
        const rule = singleLine(args?.rule, 'rule', 4000)
        const scope = args?.scope === undefined ? 'global' : singleLine(args.scope, 'scope', 120)
        const reason = args?.reason === undefined ? '' : singleLine(args.reason, 'reason', 1000)
        const severity = args?.severity === undefined ? 'preference' : args.severity
        if (severity !== 'hard' && severity !== 'preference') throw new ToolInputError('severity must be hard or preference')
        for (const [label, text] of [['section', section], ['rule', rule], ['scope', scope], ['reason', reason]]) {
          if (containsSecretShape(text)) refuseSecret(`rule.${label}`)
        }
        let content = await readRulebook(file)
        const id = nextRuleId(content, file)
        const line = formatRuleLine({ id, severity, scope, rule, reason })
        content = insertIntoSection(content, section, line)
        content = appendChangeLog(content, `- ${nowIso()} — added [${id}] (${severity}, ${scope}) by Keeper Agent session ${agent.session.id} (human-approved UI)`)
        assertRulebookFits(file, content)
        await requestRulebookApproval(ctx, exec, { action: 'add', file, id, line })
        await writeRulebook(file, content)
        return { file, id, section, line, path: rulebookFileFor(file) }
      },
    },
    {
      name: 'rulebook_update',
      description:
        'Keeper Agent (Custodian Mode preset) only: update an existing recorded rule by ID (rule, scope, reason, or severity), preserving its ID and appending a change-log entry. Requires a live human Approve selection in the Host UI prompt showing the previous and exact new rule lines; custom text/skip/close/unanswered cancels and saves nothing. Refuses writes that would exceed the rulebook prompt cap. Secrets are rejected.',
      parameters: {
        type: 'object',
        properties: {
          file: { type: 'string', enum: [...RULEBOOK_FILES] },
          id: { type: 'string', description: 'Existing rule ID (T-0001 or A-0001).' },
          rule: { type: 'string', description: 'Replacement rule text; omit to keep current text.' },
          scope: { type: 'string', description: 'Optional replacement scope.' },
          reason: { type: 'string', description: 'Optional replacement rationale.' },
          severity: { type: 'string', enum: ['hard', 'preference'], description: 'Optional replacement severity.' },
        },
        required: ['file', 'id'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            file: { type: 'string' },
            id: { type: 'string' },
            line: { type: 'string' },
            path: { type: 'string' },
          },
          required: ['file', 'id', 'line', 'path'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: `Updated ${value.id} in ${value.file}.md: ${value.line}\nPath: ${value.path}` }]
        },
      },
      async execute(args, exec) {
        const agent = await requireKeeperAgent(ctx, exec)
        const file = normalizeRulebookFile(args?.file)
        const id = requireNonEmptyString(args?.id, 'id', 32)
        if (!new RegExp(`^${rulebookPrefix(file)}-\\d{1,6}$`).test(id)) {
          throw new ToolInputError(`id must look like ${rulebookPrefix(file)}-0001`)
        }
        const content = await readRulebook(file)
        const lines = content.split(/\r?\n/u)
        const index = lines.findIndex(line => line.trimStart().startsWith(`- [${id}] `))
        if (index < 0) throw new ToolInputError(`rule ${id} was not found in ${file}.md`)
        const existing = parseRuleLine(lines[index].trim(), file, id)
        if (existing === null) throw new ToolInputError(`rule ${id} has an unrecognized format and cannot be updated safely`)
        const rule = args?.rule === undefined ? existing.rule : singleLine(args.rule, 'rule', 4000)
        const scope = args?.scope === undefined ? existing.scope : singleLine(args.scope, 'scope', 120)
        const reason = args?.reason === undefined ? existing.reason : singleLine(args.reason, 'reason', 1000)
        const severity = args?.severity === undefined ? existing.severity : args.severity
        if (severity !== 'hard' && severity !== 'preference') throw new ToolInputError('severity must be hard or preference')
        for (const [label, text] of [['rule', rule], ['scope', scope], ['reason', reason]]) {
          if (containsSecretShape(text)) refuseSecret(`rule.${label}`)
        }
        const previousLine = lines[index].trim()
        const line = formatRuleLine({ id, severity, scope, rule, reason })
        lines[index] = line
        let updated = lines.join('\n')
        updated = appendChangeLog(updated, `- ${nowIso()} — updated [${id}] by Keeper Agent session ${agent.session.id} (human-approved UI)`)
        assertRulebookFits(file, updated)
        await requestRulebookApproval(ctx, exec, { action: 'update', file, id, line, previousLine })
        await writeRulebook(file, updated)
        return { file, id, line, path: rulebookFileFor(file) }
      },
    },
  ]
}
