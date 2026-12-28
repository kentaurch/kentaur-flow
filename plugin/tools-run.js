/** Tool definitions for Kestrel Flow run operations. */
import { spawnSync } from 'node:child_process'

import { graphStatus } from '../flow-graph/engine.js'
import { inferProjectCode, resolveProjectCode } from '../session-bridge/naming.js'

const WORKSPACE_MANIFESTS = Object.freeze([
  'package.json', 'pnpm-workspace.yaml', 'yarn.lock', 'package-lock.json', 'pyproject.toml',
  'requirements.txt', 'Cargo.toml', 'go.mod', 'pom.xml', 'build.gradle', 'Gemfile', 'composer.json',
  'Dockerfile', 'docker-compose.yml', 'compose.yml', 'Makefile', '.kentaur-flow.json',
])
const WORKSPACE_README_CANDIDATES = Object.freeze(['README.md', 'README', 'readme.md', 'readme.markdown'])

function gitReadOnly(cwd, args) {
  const result = spawnSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    timeout: 5000,
    maxBuffer: 4 * 1024 * 1024,
  })
  if (result.status !== 0) return { ok: false, output: '', error: (result.stderr || result.error?.message || 'git failed').trim().slice(0, 300) }
  return { ok: true, output: result.stdout ?? '', error: null }
}

async function workspaceContextFor(cwd, { fs, path, redactSecrets }) {
  const resolved = path.resolve(cwd)
  const base = {
    cwd: resolved,
    workspaceAvailable: false,
    workspaceName: path.basename(resolved) || resolved,
    git: { isRepository: false, branch: null, trackedFiles: null, dirty: null, root: null, error: null },
    projectCode: null,
    projectCodeSource: null,
    inferredProjectCode: inferProjectCode(resolved),
    manifests: [],
    readme: { path: null, title: null, excerpt: null },
    topLevel: { entries: 0, directories: 0, files: 0, sample: [] },
    flowGraph: null,
    warnings: [],
  }
  let stat
  try {
    stat = await fs.stat(resolved)
  } catch {
    base.warnings.push('workspace directory is not readable')
    return base
  }
  if (!stat.isDirectory()) {
    base.warnings.push('workspace path is not a directory')
    return base
  }
  base.workspaceAvailable = true
  try { await fs.realpath(resolved) } catch { base.warnings.push('workspace realpath could not be resolved') }
  try {
    const entries = await fs.readdir(resolved, { withFileTypes: true })
    const names = entries.map((entry) => entry.name).sort()
    const dirs = entries.filter((entry) => entry.isDirectory())
    const files = entries.filter((entry) => entry.isFile())
    base.topLevel = {
      entries: entries.length,
      directories: dirs.length,
      files: files.length,
      sample: names.slice(0, 20),
    }
    for (const manifest of WORKSPACE_MANIFESTS) {
      if (names.includes(manifest)) base.manifests.push(manifest)
    }
    const readmeName = WORKSPACE_README_CANDIDATES.find((name) => files.some((entry) => entry.name === name))
    if (readmeName) {
      try {
        const readmePath = path.join(resolved, readmeName)
        const info = await fs.lstat(readmePath)
        if (info.isFile() && !info.isSymbolicLink() && info.size <= 262144) {
          const text = await fs.readFile(readmePath, 'utf8')
          const firstHeading = /^#{1,3}\s+(.+)$/mu.exec(text)
          const plain = text.replace(/```[\s\S]*?```/gu, ' ').replace(/[#>*_`\-]/gu, ' ').replace(/\s+/gu, ' ').trim()
          base.readme = {
            path: readmeName,
            title: firstHeading ? redactSecrets(firstHeading[1].trim()).slice(0, 160) : null,
            excerpt: redactSecrets(plain).slice(0, 240) || null,
          }
        }
      } catch {
        base.warnings.push('README could not be read')
      }
    } else {
      base.warnings.push('no README found at workspace root')
    }
  } catch {
    base.warnings.push('workspace top-level scan failed')
  }
  const gitRoot = gitReadOnly(resolved, ['rev-parse', '--show-toplevel'])
  if (gitRoot.ok) {
    base.git.isRepository = true
    base.git.root = path.resolve(gitRoot.output.trim())
    const branch = gitReadOnly(resolved, ['symbolic-ref', '--short', '-q', 'HEAD'])
    if (branch.ok && branch.output.trim() !== '') base.git.branch = branch.output.trim()
    else {
      const detached = gitReadOnly(resolved, ['rev-parse', '--short', 'HEAD'])
      if (detached.ok) base.git.branch = `detached:${detached.output.trim()}`
    }
    const tracked = gitReadOnly(resolved, ['ls-files'])
    if (tracked.ok) base.git.trackedFiles = tracked.output === '' ? 0 : tracked.output.split(/\r?\n/u).filter(Boolean).length
    else base.git.error = tracked.error
    const dirty = gitReadOnly(resolved, ['status', '--porcelain', '--untracked-files=no'])
    if (dirty.ok) base.git.dirty = dirty.output.trim() !== ''
  } else if (gitRoot.error && !/not a git repository/i.test(gitRoot.error)) {
    base.git.error = gitRoot.error
  }
  try {
    const project = await resolveProjectCode(resolved)
    if (project) {
      base.projectCode = project.code
      base.projectCodeSource = project.source
    }
  } catch { /* invalid project config falls back to inference */ }
  try {
    const status = await graphStatus(resolved, { checkFreshness: true })
    base.flowGraph = {
      indexed: status.indexed === true,
      fresh: status.fresh === true,
      stats: status.stats ?? { files: 0, symbols: 0, modules: 0, edges: 0, byLanguage: {} },
      generatedAt: typeof status.generatedAt === 'string' ? status.generatedAt : '',
      message: typeof status.message === 'string' ? status.message : '',
    }
    if (!base.flowGraph.indexed) base.warnings.push('Flow Graph index not built yet (Codebase Editors can build it)')
    else if (!base.flowGraph.fresh) base.warnings.push('Flow Graph index is stale')
  } catch {
    base.warnings.push('Flow Graph status unavailable')
  }
  if (base.projectCode === null && base.inferredProjectCode !== null) {
    base.projectCode = base.inferredProjectCode
    base.projectCodeSource = 'inferred'
  }
  return base
}
export function createRunTools(context) {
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
      name: 'kflow_preflight',
      description:
        'Verify and optionally enforce the current role session boundary before kflow pipeline work. ' +
        'For read-only roles (Leader/KFlow, Coordinator/Orchestrator, Designer Mode, QA/EGM, Keeper Agent, Researcher) this switches the current session ' +
        'to the DSH `read-only` permission preset (when enforceReadOnly is true, the default), then reports ' +
        'sessionId, active agentPreset, permissionPreset, sandbox, approval, enforcedReadOnly, readOnly, cwd, ' +
        'provider, model and reasoningEffort. It refuses to lock Deep Scan/Wide Scan Editor sessions. Call this at G0 and record ' +
        'the reported boundary in the LOCKED SCOPE.',
      parameters: {
        type: 'object',
        properties: {
          enforceReadOnly: {
            type: 'boolean',
            description: 'Switch the current session to the read-only permission preset when needed. Defaults to true.',
          },
        },
        required: [],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            sessionId: { type: 'string' },
            agentPreset: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            permissionPreset: { type: 'string' },
            sandbox: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            approval: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            enforcedReadOnly: { type: 'boolean' },
            readOnly: { type: 'boolean' },
            cwd: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            provider: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            model: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            reasoningEffort: { oneOf: [{ type: 'string' }, { type: 'null' }] },
          },
          required: [
            'sessionId',
            'agentPreset',
            'permissionPreset',
            'sandbox',
            'approval',
            'enforcedReadOnly',
            'readOnly',
            'cwd',
            'provider',
            'model',
            'reasoningEffort',
          ],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text:
              `kflow_preflight(${value.sessionId}): preset=${value.agentPreset ?? 'unknown'}, ` +
              `permission=${value.permissionPreset}, sandbox=${value.sandbox ?? 'unknown'}, ` +
              `approval=${value.approval ?? 'unknown'}, readOnly=${value.readOnly}, ` +
              `enforcedReadOnly=${value.enforcedReadOnly}, model=${value.provider ?? '?'}/${value.model ?? '?'} ` +
              `effort=${value.reasoningEffort ?? 'default'}, cwd=${value.cwd ?? 'unknown'}`,
          }]
        },
      },
      async execute(args, exec) {
        const agent = callerAgent(exec)
        const session = agent.session
        const enforce = optionalBoolean(args?.enforceReadOnly, 'enforceReadOnly', true)
        const preset = activePreset(ctx, agent)
        const service = permissionService(ctx)
        if (enforce && EDITOR_PRESETS.includes(preset)) {
          throw new ToolInputError(`Codebase Editor preset "${preset}" is a writer role; refusing to force it read-only from this tool`)
        }
        let enforced = false
        let permission = inspectPermission(ctx, session)
        if (enforce && !permission.readOnly) {
          if (!READ_ONLY_ROLES.includes(preset ?? '') && preset !== null) {
            throw new ToolInputError(`refusing to force preset "${preset}" read-only (not a read-only role preset)`)
          }
          if (!service.names?.includes('read-only')) {
            throw new ToolInputError('the Host does not configure a read-only permission preset')
          }
          service.set(session, 'read-only')
          enforced = true
          permission = inspectPermission(ctx, session)
          if (!permission.readOnly) {
            throw new ToolInputError(`failed to lock session to read-only (effective: ${permission.permissionPreset})`)
          }
        }
        let selection
        try {
          selection = typeof agent.model?.current === 'function' ? agent.model.current() : undefined
        } catch {
          selection = undefined
        }
        let cwd = null
        try {
          cwd = typeof session.header?.cwd === 'string' ? session.header.cwd : null
        } catch {
          cwd = null
        }
        return {
          sessionId: session.id,
          agentPreset: preset,
          permissionPreset: permission.permissionPreset,
          sandbox: permission.sandbox,
          approval: permission.approval,
          enforcedReadOnly: enforced,
          readOnly: permission.readOnly,
          cwd,
          provider: typeof selection?.provider === 'string' ? selection.provider : null,
          model: typeof selection?.model === 'string' ? selection.model : null,
          reasoningEffort: typeof selection?.reasoningEffort === 'string' ? selection.reasoningEffort : null,
        }
      },
    },
    {
      name: 'kflow_workspace_context',
      description:
        'Leader (kflow) read-only workspace review for the current session workspace. Returns resolved cwd, workspace name, ' +
        'Git branch/tracked-file/dirty state when present, manifests, README title/excerpt, top-level sample, configured or ' +
        'inferred project code and native Flow Graph freshness. Call immediately after kflow_preflight before asking the human ' +
        'for a repository or directory; do not ask for a target path when the session already has a valid cwd.',
      parameters: {
        type: 'object',
        properties: {
          cwd: { type: 'string', description: 'Optional absolute workspace override; defaults to the current session cwd.' },
        },
        required: [],
        additionalProperties: false,
      },
      timeoutMs: 30000,
      output: {
        schema: {
          type: 'object',
          properties: {
            sessionId: { type: 'string' },
            cwd: { type: 'string' },
            workspaceAvailable: { type: 'boolean' },
            workspaceName: { type: 'string' },
            git: {
              type: 'object',
              properties: {
                isRepository: { type: 'boolean' },
                branch: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                trackedFiles: { oneOf: [{ type: 'integer' }, { type: 'null' }] },
                dirty: { oneOf: [{ type: 'boolean' }, { type: 'null' }] },
                root: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                error: { oneOf: [{ type: 'string' }, { type: 'null' }] },
              },
              required: ['isRepository', 'branch', 'trackedFiles', 'dirty', 'root', 'error'],
              additionalProperties: false,
            },
            projectCode: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            projectCodeSource: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            inferredProjectCode: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            manifests: { type: 'array', items: { type: 'string' } },
            readme: {
              type: 'object',
              properties: {
                path: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                title: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                excerpt: { oneOf: [{ type: 'string' }, { type: 'null' }] },
              },
              required: ['path', 'title', 'excerpt'],
              additionalProperties: false,
            },
            topLevel: {
              type: 'object',
              properties: {
                entries: { type: 'integer' },
                directories: { type: 'integer' },
                files: { type: 'integer' },
                sample: { type: 'array', items: { type: 'string' } },
              },
              required: ['entries', 'directories', 'files', 'sample'],
              additionalProperties: false,
            },
            flowGraph: {
              oneOf: [
                {
                  type: 'object',
                  properties: {
                    indexed: { type: 'boolean' },
                    fresh: { type: 'boolean' },
                    stats: { type: 'object', additionalProperties: true },
                    generatedAt: { type: 'string' },
                    message: { type: 'string' },
                  },
                  required: ['indexed', 'fresh', 'stats', 'generatedAt', 'message'],
                  additionalProperties: false,
                },
                { type: 'null' },
              ],
            },
            warnings: { type: 'array', items: { type: 'string' } },
          },
          required: ['sessionId', 'cwd', 'workspaceAvailable', 'workspaceName', 'git', 'projectCode', 'projectCodeSource', 'inferredProjectCode', 'manifests', 'readme', 'topLevel', 'flowGraph', 'warnings'],
          additionalProperties: false,
        },
        render(_args, value) {
          const lines = [
            `kflow_workspace_context(${value.sessionId}): cwd=${value.cwd} name=${value.workspaceName} available=${value.workspaceAvailable}`,
            `projectCode=${value.projectCode ?? 'unknown'} (${value.projectCodeSource ?? 'none'}); inferred=${value.inferredProjectCode ?? 'none'}`,
            `git=${value.git.isRepository ? `yes branch=${value.git.branch ?? 'unknown'} tracked=${value.git.trackedFiles ?? 'unknown'} dirty=${value.git.dirty ?? 'unknown'}` : 'no'}`,
            `manifests=[${value.manifests.join(', ')}]; readme=${value.readme.path ? `${value.readme.path} title=${JSON.stringify(value.readme.title)}` : 'none'}`,
            `flowGraph=${value.flowGraph ? `indexed=${value.flowGraph.indexed} fresh=${value.flowGraph.fresh}` : 'unavailable'}`,
            `warnings=${value.warnings.length ? value.warnings.join('; ') : 'none'}`,
          ]
          return [{ type: 'text', text: lines.join('\n') }]
        },
      },
      async execute(args, exec) {
        const agent = callerAgent(exec)
        requireKFlow(ctx, exec)
        const permission = inspectPermission(ctx, agent.session)
        if (!permission.readOnly) {
          throw new ToolInputError(`kflow_workspace_context requires the read-only permission preset (current: ${permission.permissionPreset}); call kflow_preflight first`)
        }
        let sessionCwd = null
        try {
          sessionCwd = typeof agent.session?.header?.cwd === 'string' && agent.session.header.cwd.trim() !== ''
            ? agent.session.header.cwd.trim()
            : null
        } catch {
          sessionCwd = null
        }
        const requested = args?.cwd === undefined || args.cwd === null || args.cwd === ''
          ? sessionCwd
          : requireNonEmptyString(args.cwd, 'cwd', 4096)
        if (requested === null) throw new ToolInputError('current session has no workspace cwd; ask the human for the target directory')
        if (!path.isAbsolute(requested)) throw new ToolInputError('workspace cwd must be an absolute path')
        const contextInfo = await workspaceContextFor(requested, { fs, path, redactSecrets })
        return { sessionId: agent.session.id, ...contextInfo }
      },
    },
    {
      name: 'designer_preflight',
      description:
        'Mandatory preflight for Designer Mode. Verifies the caller is in the `designer` preset, the session is ' +
        'read-only (call kflow_preflight first), Kentaur AI Studio tools (`kentaur_ai_studio_targets` and ' +
        '`kentaur_ai_studio_screenshot`) are mounted, screenshot capability is enabled, and at least one workspace ' +
        'AI Studio target exists. Returns ok, reason and the AI Studio targets/capabilities JSON. Designer Mode ' +
        'must report BLOCKED and make no visual claims when ok is false; no fallback to other browser tools.',
      parameters: {
        type: 'object',
        properties: {},
        required: [],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            ok: { type: 'boolean' },
            reason: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            json: { type: 'string' },
          },
          required: ['ok', 'reason', 'json'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text: `designer_preflight: ok=${value.ok}${value.reason === null ? '' : ` reason=${value.reason}`}\n${value.json}`,
          }]
        },
      },
      async execute(_args, exec) {
        const agent = callerAgent(exec)
        const preset = activePreset(ctx, agent)
        if (preset !== 'designer') {
          throw new ToolInputError(`designer_preflight requires Designer Mode (active preset: ${preset ?? 'unknown'})`)
        }
        const permission = inspectPermission(ctx, agent.session)
        if (!permission.readOnly) {
          throw new ToolInputError('Designer Mode must be read-only; call kflow_preflight first')
        }
        const tools = ctx.tools ?? ctx.get?.('tools')
        if (!tools || typeof tools.get !== 'function') {
          return { ok: false, reason: 'tool registry unavailable', json: '{}' }
        }
        const targetsDef = tools.get('kentaur_ai_studio_targets', agent)
        const screenshotDef = tools.get('kentaur_ai_studio_screenshot', agent)
        if (!targetsDef || !screenshotDef) {
          const reason = 'Kentaur AI Studio tools are not mounted for this session (need kentaur_ai_studio_targets and kentaur_ai_studio_screenshot)'
          return {
            ok: false,
            reason,
            json: JSON.stringify({ tools: { targets: Boolean(targetsDef), screenshot: Boolean(screenshotDef) } }, null, 2),
          }
        }
        try {
          const raw = await targetsDef.execute({}, exec)
          const capabilities = raw?.capabilities && typeof raw.capabilities === 'object' ? raw.capabilities : {}
          const targetCount = Array.isArray(raw?.targets) ? raw.targets.length : 0
          let reason = null
          if (raw?.ok !== true) reason = typeof raw?.error === 'string' ? raw.error : 'kentaur_ai_studio_targets failed'
          else if (capabilities.screenshot !== true) reason = 'Kentaur AI Studio screenshot capability is disabled'
          else if (targetCount === 0) reason = 'no workspace-scoped AI Studio preview target was discovered'
          return {
            ok: reason === null,
            reason,
            json: JSON.stringify({ tools: { targets: true, screenshot: true }, result: raw }, null, 2).slice(0, 24000),
          }
        } catch (error) {
          return {
            ok: false,
            reason: `Kentaur AI Studio target discovery failed: ${error instanceof Error ? error.message : String(error)}`,
            json: JSON.stringify({ tools: { targets: true, screenshot: true } }, null, 2),
          }
        }
      },
    },
    {
      name: 'kflow_run_init',
      description:
        'Create the durable KFlow run ledger under the Host DSH home (outside the locked target). ' +
        'KFlow Mode + a read-only session are required. Records the confirmed LOCKED SCOPE, its SHA-256, ' +
        'session id, permission boundary, and requires at least one G0 evidence block (model-typed evidence or ' +
        'Host-captured commands) before initializing G0 PASS. Ledger tools are the only sanctioned place ' +
        'to persist gate status and verbatim evidence; they never write inside scope.path.',
      parameters: {
        type: 'object',
        properties: {
          runId: { type: 'string', description: 'Stable run id (letters, digits, dot, underscore, hyphen).' },
          scope: {
            type: 'object',
            additionalProperties: true,
            description:
              'Confirmed LOCKED SCOPE object: path, host, account, services, mode, designer, models, branch, ' +
              'budgetBaseline, coordinator, editor, qa, humanSaid (plus optional designerSession, qaSession, forbidden).',
          },
          expectedExitCodes: {
            type: 'array',
            maxItems: MAX_EXPECTED_EXIT_CODES,
            items: { type: 'integer' },
            description: 'Exit codes explicitly expected for G0 PASS evidence (nonzero codes must be declared here).',
          },
          evidence: {
            type: 'array',
            maxItems: MAX_EVIDENCE_ITEMS,
            description: 'Model-typed G0 evidence blocks (stored with source: model-typed). At least one evidence block is required for G0 PASS.',
            items: {
              type: 'object',
              properties: {
                command: { type: 'string' },
                cwd: { type: 'string' },
                exitCode: { type: 'integer' },
                output: { type: 'string' },
                at: { type: 'string' },
              },
              required: ['command', 'cwd', 'exitCode', 'output'],
              additionalProperties: false,
            },
          },
          hostCaptures: {
            type: 'array',
            maxItems: MAX_EVIDENCE_ITEMS,
            description: 'Commands executed and captured by the Host shell under this read-only session sandbox (stored with source: host).',
            items: {
              type: 'object',
              properties: {
                command: { type: 'string' },
                cwd: { type: 'string' },
                timeoutMs: { type: 'integer' },
              },
              required: ['command', 'cwd'],
              additionalProperties: false,
            },
          },
        },
        required: ['runId', 'scope'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            runId: { type: 'string' },
            status: { type: 'string' },
            scopeHash: { type: 'string' },
            gates: { type: 'array', items: { type: 'string' } },
          },
          required: ['runId', 'status', 'scopeHash', 'gates'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text:
              `kflow_run_init(${value.runId}): status=${value.status}, scopeHash=${value.scopeHash}, ` +
              `gates=[${value.gates.join(', ')}]. G0 evidence recorded; record each remaining gate with kflow_gate_set.`,
          }]
        },
      },
      async execute(args, exec) {
        const { agent, permission } = requireReadOnlyKFlow(ctx, exec)
        const runId = validateRunId(args?.runId)
        const scope = validateScope(args?.scope)
        const expectedExitCodes = validateExpectedExitCodes(args?.expectedExitCodes)
        const modelInputs = normalizeModelEvidenceInput(args?.evidence)
        const hostCaptures = normalizeHostCapturesInput(args?.hostCaptures)
        const existing = runFileFor(runId)
        try {
          await fs.access(existing)
          throw new ToolInputError(`run "${runId}" already exists; use kflow_run_show to read it`)
        } catch (error) {
          if (error instanceof ToolInputError) throw error
          if (error?.code !== 'ENOENT') throw error
        }
        const newEvidence = await collectEvidenceBlocks(ctx, exec, agent, 'G0', modelInputs, hostCaptures, 0)
        assertPassEvidence('PASS', 'G0', newEvidence, expectedExitCodes)
        const created = nowIso()
        const gateList = [...GATES]
        const scopeHash = sha256Hex(stableJson(scope))
        const state = {
          version: 1,
          runId,
          createdAt: created,
          updatedAt: created,
          updatedAtMs: Date.now(),
          sessionId: agent.session.id,
          permission,
          scope,
          scopeHash,
          status: 'active',
          gates: {
            G0: {
              status: 'PASS',
              justification: `LOCKED SCOPE confirmed by human and recorded at ${created}; scopeHash ${scopeHash}`,
              evidenceIds: newEvidence.map((item) => item.id),
              expectedExitCodes,
              updatedAt: created,
            },
          },
          evidence: newEvidence,
          rounds: [],
          result: null,
        }
        await writeJsonAtomic(existing, state)
        return {
          runId,
          status: state.status,
          scopeHash: state.scopeHash,
          gates: gateList,
        }
      },
    },
    {
      name: 'kflow_gate_set',
      description:
        'Record one gate status (PASS, FAIL, BLOCKED, N/A, or WAIVED) and evidence blocks in the KFlow run ' +
        'ledger. PASS requires at least one evidence block for every gate including G0. Evidence may be model-typed ' +
        'or Host-captured via hostCaptures; every block records its source. Nonzero exit codes cannot support PASS ' +
        'unless declared in expectedExitCodes for that gate. N/A is allowed only for G_BUDGET when the scope has no ' +
        'Git repository; all other inapplicable gates require human-approved WAIVED. WAIVED requires remainingRisk, ' +
        'an exact Yes selection in the live UI prompt, and a separate human reason; typed text never approves and ' +
        'model-written claims are not approval. G0 can never be WAIVED. Secrets are rejected.',
      parameters: {
        type: 'object',
        properties: {
          runId: { type: 'string' },
          gate: { type: 'string', enum: [...GATES] },
          status: { type: 'string', enum: [...STATUSES] },
          justification: { type: 'string', description: 'One-line reason for the gate status.' },
          remainingRisk: { type: 'string', description: 'Required for WAIVED: remaining risk accepted by the human.' },
          expectedExitCodes: {
            type: 'array',
            maxItems: MAX_EXPECTED_EXIT_CODES,
            items: { type: 'integer' },
            description: 'Exit codes explicitly expected for this gate so nonzero evidence can support PASS.',
          },
          evidence: {
            type: 'array',
            maxItems: MAX_EVIDENCE_ITEMS,
            description: 'Model-typed evidence blocks (stored with source: model-typed).',
            items: {
              type: 'object',
              properties: {
                command: { type: 'string' },
                cwd: { type: 'string' },
                exitCode: { type: 'integer' },
                output: { type: 'string' },
                at: { type: 'string' },
              },
              required: ['command', 'cwd', 'exitCode', 'output'],
              additionalProperties: false,
            },
          },
          hostCaptures: {
            type: 'array',
            maxItems: MAX_EVIDENCE_ITEMS,
            description: 'Commands executed and captured by the Host shell under this read-only session sandbox (stored with source: host).',
            items: {
              type: 'object',
              properties: {
                command: { type: 'string' },
                cwd: { type: 'string' },
                timeoutMs: { type: 'integer' },
              },
              required: ['command', 'cwd'],
              additionalProperties: false,
            },
          },
        },
        required: ['runId', 'gate', 'status', 'justification'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            runId: { type: 'string' },
            gate: { type: 'string' },
            status: { type: 'string' },
            evidenceRecorded: { type: 'integer' },
            evidenceIds: { type: 'array', items: { type: 'string' } },
          },
          required: ['runId', 'gate', 'status', 'evidenceRecorded', 'evidenceIds'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text:
              `kflow_gate_set(${value.runId}): ${value.gate}=${value.status}; ` +
              `${value.evidenceRecorded} evidence block(s) recorded${value.evidenceIds.length ? ` [${value.evidenceIds.join(', ')}]` : ''}.`,
          }]
        },
      },
      async execute(args, exec) {
        const { agent } = requireReadOnlyKFlow(ctx, exec)
        const runId = validateRunId(args?.runId)
        const gate = args?.gate
        if (!GATES.includes(gate)) throw new ToolInputError(`gate must be one of ${GATES.join(', ')}`)
        const status = args?.status
        if (!STATUSES.includes(status)) throw new ToolInputError(`status must be one of ${STATUSES.join(', ')}`)
        const justification = requireNonEmptyString(args?.justification, 'justification', 2000)
        if (containsSecretShape(justification)) refuseSecret('justification')
        const expectedExitCodes = validateExpectedExitCodes(args?.expectedExitCodes)
        const modelInputs = normalizeModelEvidenceInput(args?.evidence)
        const hostCaptures = normalizeHostCapturesInput(args?.hostCaptures)
        let remainingRisk = ''
        if (status === 'WAIVED') {
          remainingRisk = requireNonEmptyString(args?.remainingRisk, 'remainingRisk', MAX_REMAINING_RISK)
          if (containsSecretShape(remainingRisk)) refuseSecret('remainingRisk')
        }
        if (gate === 'G0' && status === 'WAIVED') {
          throw new ToolInputError('G0 cannot be WAIVED; G0 must lock scope with PASS and evidence')
        }
        const state = await readRun(runId)
        if (state.status !== 'active') throw new ToolInputError(`run "${runId}" is already ${state.status}`)
        if (status === 'N/A') await assertNaEligible(gate, state)
        let waiver = null
        if (status === 'WAIVED') {
          waiver = await requestWaiverApproval(ctx, exec, agent, { gate, justification, remainingRisk })
        }
        const baseCount = state.evidence?.length ?? 0
        const newEvidence = await collectEvidenceBlocks(ctx, exec, agent, gate, modelInputs, hostCaptures, baseCount)
        assertPassEvidence(status, gate, newEvidence, expectedExitCodes)
        const evidenceIds = newEvidence.map((item) => item.id)
        const updated = nowIso()
        state.evidence = [...(state.evidence ?? []), ...newEvidence]
        state.gates = state.gates ?? {}
        state.gates[gate] = {
          status,
          justification,
          evidenceIds,
          expectedExitCodes,
          ...(waiver === null ? {} : { waiver }),
          updatedAt: updated,
        }
        state.updatedAt = updated
        state.updatedAtMs = Date.now()
        await writeJsonAtomic(runFileFor(runId), state)
        return { runId, gate, status, evidenceRecorded: newEvidence.length, evidenceIds }
      },
    },
    {
      name: 'kflow_fix_round',
      description:
        'Record one targeted fix round in the KFlow run ledger (maximum three rounds per run). Requires ' +
        'KFlow Mode and a read-only session. The tool does not send the request; it records the round, gate, ' +
        'reason, request text and optional target cursor for auditability.',
      parameters: {
        type: 'object',
        properties: {
          runId: { type: 'string' },
          gate: { type: 'string', enum: [...GATES] },
          reason: { type: 'string', description: 'Exact failed condition being fixed.' },
          request: { type: 'string', description: 'Self-contained fix request sent to the Coordinator.' },
          cursor: { type: 'integer', minimum: -1 },
        },
        required: ['runId', 'gate', 'reason', 'request'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            runId: { type: 'string' },
            round: { type: 'integer' },
            remainingRounds: { type: 'integer' },
          },
          required: ['runId', 'round', 'remainingRounds'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text: `kflow_fix_round(${value.runId}): recorded round ${value.round}/3 (${value.remainingRounds} remaining).`,
          }]
        },
      },
      async execute(args, exec) {
        const { agent } = requireReadOnlyKFlow(ctx, exec)
        const runId = validateRunId(args?.runId)
        const gate = args?.gate
        if (!GATES.includes(gate)) throw new ToolInputError(`gate must be one of ${GATES.join(', ')}`)
        const reason = requireNonEmptyString(args?.reason, 'reason', 2000)
        const request = requireNonEmptyString(args?.request, 'request', 8000)
        if (containsSecretShape(reason)) refuseSecret('reason')
        if (containsSecretShape(request)) refuseSecret('request')
        const cursor = args?.cursor === undefined ? null : optionalInteger(args.cursor, 'cursor', -1, null)
        const state = await readRun(runId)
        if (state.status !== 'active') throw new ToolInputError(`run "${runId}" is already ${state.status}`)
        const rounds = state.rounds ?? []
        if (rounds.length >= MAX_FIX_ROUNDS) {
          throw new ToolInputError(`maximum ${MAX_FIX_ROUNDS} fix rounds reached; report BLOCKED with exact missing proof`)
        }
        const round = rounds.length + 1
        const openedAt = nowIso()
        state.rounds = [...rounds, {
          round,
          gate,
          reason,
          request,
          cursor,
          openedAt,
          sessionId: agent.session.id,
        }]
        state.updatedAt = openedAt
        state.updatedAtMs = Date.now()
        await writeJsonAtomic(runFileFor(runId), state)
        return { runId, round, remainingRounds: MAX_FIX_ROUNDS - round }
      },
    },
    {
      name: 'kflow_run_finalize',
      description:
        'Finalize the KFlow run ledger and write report.md beside run.json. A PASS verdict requires G0 PASS ' +
        'with evidence, every of G1, G2, G3, G4, G5, G_BUDGET, GN recorded as PASS, human-approved WAIVED, or ' +
        'G_BUDGET N/A when there is no Git repository, and at least one verification gate actually PASS. ' +
        'Residual and waiver items are recorded verbatim. KFlow Mode + read-only required.',
      parameters: {
        type: 'object',
        properties: {
          runId: { type: 'string' },
          verdict: { type: 'string', enum: [...VERDICTS] },
          summary: { type: 'string' },
          residual: { type: 'array', items: { type: 'string' } },
        },
        required: ['runId', 'verdict', 'summary'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            runId: { type: 'string' },
            verdict: { type: 'string' },
            status: { type: 'string' },
            reportPath: { type: 'string' },
          },
          required: ['runId', 'verdict', 'status', 'reportPath'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{
            type: 'text',
            text: `kflow_run_finalize(${value.runId}): VERDICT ${value.verdict}; status=${value.status}; report=${value.reportPath}`,
          }]
        },
      },
      async execute(args, exec) {
        requireReadOnlyKFlow(ctx, exec)
        const runId = validateRunId(args?.runId)
        const verdict = args?.verdict
        if (!VERDICTS.includes(verdict)) throw new ToolInputError(`verdict must be one of ${VERDICTS.join(', ')}`)
        const summary = requireNonEmptyString(args?.summary, 'summary', 8000)
        if (containsSecretShape(summary)) refuseSecret('summary')
        const residualInput = args?.residual
        if (residualInput !== undefined && !Array.isArray(residualInput)) {
          throw new ToolInputError('residual must be an array of strings when supplied')
        }
        const residual = (residualInput ?? []).map((entry, index) => {
          const text = requireNonEmptyString(entry, `residual[${index}]`, 4000)
          if (containsSecretShape(text)) refuseSecret(`residual[${index}]`)
          return text
        })
        const state = await readRun(runId)
        if (state.status !== 'active') throw new ToolInputError(`run "${runId}" is already ${state.status}`)
        if (verdict === 'PASS') {
          const problems = []
          const g0 = state.gates?.G0
          if (!g0 || g0.status !== 'PASS') problems.push('G0 (missing or not PASS)')
          else problems.push(...validateStoredPassEvidence(state, 'G0', g0))
          let verificationPasses = 0
          for (const gate of REQUIRED_FINAL_GATES) {
            const entry = state.gates?.[gate]
            if (!entry) {
              problems.push(`${gate} (missing)`)
              continue
            }
            if (entry.status === 'PASS') {
              const gateProblems = validateStoredPassEvidence(state, gate, entry)
              if (gateProblems.length > 0) problems.push(...gateProblems)
              else verificationPasses += 1
            } else if (entry.status === 'WAIVED') {
              const waiverProblem = validateStoredWaiver(entry, gate)
              if (waiverProblem !== null) problems.push(waiverProblem)
            } else if (entry.status === 'N/A') {
              if (gate !== 'G_BUDGET') problems.push(`${gate} (N/A not allowed)`)
              else if (await isGitRepositoryPath(state.scope?.path)) problems.push('G_BUDGET (N/A not allowed for Git repository)')
            } else {
              problems.push(`${gate} (${String(entry.status ?? 'invalid')})`)
            }
          }
          if (problems.length > 0) {
            throw new ToolInputError(`cannot finalize PASS; ${problems.join('; ')}`)
          }
          if (verificationPasses === 0) {
            throw new ToolInputError(
              'cannot finalize PASS; at least one verification gate (G1, G2, G3, G4, G5, G_BUDGET, GN) must be PASS',
            )
          }
        }
        const finalizedAt = nowIso()
        state.status = 'finalized'
        state.result = { verdict, summary, residual, finalizedAt }
        state.updatedAt = finalizedAt
        state.updatedAtMs = Date.now()
        const dir = runDirFor(runId)
        const reportPath = path.join(dir, 'report.md')
        await writeJsonAtomic(runFileFor(runId), state)
        await fs.writeFile(reportPath, renderReport(state), { mode: 0o600 })
        await fs.chmod(reportPath, 0o600)
        return { runId, verdict, status: state.status, reportPath }
      },
    },
    {
      name: 'kflow_run_show',
      description:
        'Read an KFlow run ledger. Pass runId, or omit it to read the latest run recorded for this ' +
        'KFlow session. includeEvidence defaults to false (evidence metadata only); true includes the ' +
        'stored verbatim output blocks. KFlow Mode required.',
      parameters: {
        type: 'object',
        properties: {
          runId: { type: 'string' },
          includeEvidence: { type: 'boolean' },
        },
        required: [],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            runId: { type: 'string' },
            status: { type: 'string' },
            json: { type: 'string' },
          },
          required: ['runId', 'status', 'json'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: value.json }]
        },
      },
      async execute(args, exec) {
        const agent = requireKFlow(ctx, exec)
        const includeEvidence = optionalBoolean(args?.includeEvidence, 'includeEvidence', false)
        let state
        if (args?.runId === undefined) state = await latestRunForSession(agent.session.id)
        else state = await readRun(validateRunId(args.runId))
        const view = JSON.parse(JSON.stringify(state))
        if (!includeEvidence) {
          view.evidence = (view.evidence ?? []).map(item => {
            const copy = { ...item }
            delete copy.output
            return copy
          })
        }
        return {
          runId: state.runId,
          status: state.status,
          json: JSON.stringify(view, null, 2),
        }
      },
    },
  ]
}
