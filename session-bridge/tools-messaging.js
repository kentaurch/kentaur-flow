/** Tool definitions for session-bridge messaging. */
export function createMessagingTools(context) {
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
    buildRoleSessionTitle,
    callerAgent,
    callerPreset,
    containsSecretShape,
    createExternalAdapters,
    deps,
    dshAdapter,
    externalAdapters,
    extractEvidenceRecord,
    extractRecord,
    formatModelSelection,
    getService,
    harnessCodeFor,
    isAbsolute,
    llm,
    loadCapabilityRegistry,
    log,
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
    randomUUID,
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
    routeQuestionAgent,
    rowMetadata,
    sameSelection,
    selectSessionModel,
    selectedModel,
    service,
    sessionController,
    stateFields,
    validateModelSelection,
    validateRoleSessionTitle,
  } = context
  return [
    // ── 7. session_bridge_send ─────────────────────────────────────────
    {
      name: 'session_bridge_send',
      description:
        'Send one text prompt into another root chat session in DSH or an external harness adapter (harness defaults to dsh). ' +
        'The prompt appears visibly in that session and resumes a cold session when supported. On success returns accepted, requestId, ' +
        'mode, preCursor and guardDecision: pass preCursor as afterSeq to session_bridge_wait to read exactly the ' +
        'replies that follow. expectedCwd (absolute), expectedAgentPreset and expectedPermission are MANDATORY ' +
        'guards. A mismatch does not queue anything until the unique live Leader session receives its card and selects Fix first, Proceed once or Stop; ' +
        'only an exact Proceed once selection sends once, while custom text, skip, close, no answer, unavailable UI or no unique Leader session ' +
        'pauses with no send. Refuses the caller\'s own session id (self-loop), subagent child targets and missing ' +
        'target metadata. mode "queue" appends to the inbox; "steer" steers a running turn. Delivery errors are ' +
        'reported with retry/region/context/stall/wrong-folder guidance; an unacknowledged prompt is never assumed ' +
        'accepted.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Optional target harness id/code (defaults to dsh): dsh, opencode/opd, openhands/ohd, openharness/ohr, goose/goo, hermesagent/hma, openclaw/clw, cline/cln.' },
          sessionId: {
            type: 'string',
            minLength: 1,
            description: 'Target root session id from session_bridge_list.',
          },
          text: {
            type: 'string',
            minLength: 1,
            description: 'Non-empty prompt text delivered to the target session.',
          },
          mode: {
            type: 'string',
            enum: ['queue', 'steer'],
            description: 'Delivery mode. Defaults to "queue".',
          },
          expectedCwd: {
            type: 'string',
            minLength: 1,
            description: 'Required absolute target cwd (trailing slashes ignored).',
          },
          expectedAgentPreset: {
            type: 'string',
            minLength: 1,
            description: 'Required target agentPreset id (kflow, orchestrator, designer, deep-scan-editor, wide-scan-editor, egm, custodian, research).',
          },
          expectedPermission: {
            type: 'string',
            minLength: 1,
            description: 'Required target permission preset (read-only, workspace-write, ...).',
          },
        },
        required: ['sessionId', 'text', 'expectedCwd', 'expectedAgentPreset', 'expectedPermission'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            accepted: { type: 'boolean' },
            sessionId: { type: 'string' },
            requestId: { type: 'string' },
            mode: { type: 'string' },
            preCursor: { type: 'integer' },
            wasRunning: { type: 'boolean' },
            guardDecision: { type: 'string', enum: ['match', 'Proceed once'] },
          },
          required: ['accepted', 'sessionId', 'requestId', 'mode', 'preCursor', 'wasRunning', 'guardDecision'],
          additionalProperties: false,
        },
        render(_args, value) {
          const approval = value.guardDecision === 'Proceed once'
            ? 'Guard mismatch was explicitly approved once by the human. '
            : ''
          return [
            {
              type: 'text',
              text:
                `${approval}Prompt ${value.requestId} accepted by ${value.sessionId} (mode ${value.mode}). ` +
                `preCursor ${value.preCursor}; session was ${value.wasRunning ? 'running' : 'idle'} before dispatch. ` +
                `Call session_bridge_wait with afterSeq ${value.preCursor} to read the replies.`,
            },
          ]
        },
      },
      async execute(args, exec) {
        const adapter = adapterById(args?.harness)
        const sessionId = requireNonEmptyString(args?.sessionId, 'sessionId')
        const text = requireNonEmptyString(args?.text, 'text')
        const mode = args?.mode === undefined ? 'queue' : args.mode
        if (mode !== 'queue' && mode !== 'steer') {
          throw new ToolInputError(`mode must be 'queue' or 'steer', got ${JSON.stringify(mode)}`)
        }
        const expectedCwdValue = requireNonEmptyString(args?.expectedCwd, 'expectedCwd', 4096)
        const expectedCwd = normalizeCwd(expectedCwdValue)
        if (expectedCwd === null || !isAbsolute(expectedCwd)) {
          throw new ToolInputError('expectedCwd must be an absolute path')
        }
        const expectedAgentPreset = requireNonEmptyString(args?.expectedAgentPreset, 'expectedAgentPreset', 100)
        const expectedPermission = requireNonEmptyString(args?.expectedPermission, 'expectedPermission', 100)

        // Safety guard 1: never let a DSH session prompt itself.
        const selfId = exec?.agent?.session?.id
        if (adapter.id === 'dsh' && typeof selfId === 'string' && selfId === sessionId) {
          throw new ToolInputError(
            `refusing to send to my own session (${sessionId}): a session cannot prompt itself. ` +
              'Pick a different target session from session_bridge_list.',
          )
        }

        // Safety guard 2: pre-dispatch passive state — confirms the target
        // exists and captures preCursor for the follow-up wait.
        let state
        try {
          state = await adapter.state({ sessionId }, exec.signal)
        } catch (error) {
          throw new ToolInputError(
            `target session ${sessionId} is not readable: ${error?.message ?? String(error)}. ${bridgeErrorGuidance(error)}`,
          )
        }

        // Mandatory verified metadata guards: no prompt is queued unless the
        // target row is available and all three expected values match, or the
        // Leader-session card receives exact Proceed once.
        let targetRow
        try {
          const listed = await adapter.list({}, exec.signal)
          targetRow = (listed?.items ?? []).find((item) => item?.sessionId === sessionId)
        } catch (error) {
          throw pauseError(
            `cannot verify mandatory guards for ${sessionId}: Host session list failed: ${error instanceof Error ? error.message : String(error)}; no prompt was sent. ${bridgeErrorGuidance(error)}`,
            error,
          )
        }
        if (targetRow?.origin === 'subagent') {
          throw new ToolInputError(
            `refusing to send to subagent session ${sessionId}: only root chat sessions accept bridge prompts. ` +
              'Pick a root session from session_bridge_list.',
          )
        }
        if (!targetRow) {
          throw new ToolInputError(
            `refusing to send: target ${sessionId} was not found in the Host session list for mandatory guard verification`,
          )
        }
        const metadata = rowMetadata(targetRow)
        const actualCwd = normalizeCwd(targetRow?.cwd)
        const mismatches = []
        if (actualCwd === null || actualCwd !== expectedCwd) {
          mismatches.push(`cwd: expected ${JSON.stringify(expectedCwd)} but target has ${JSON.stringify(targetRow?.cwd ?? null)}`)
        }
        if (metadata.agentPreset !== expectedAgentPreset) {
          mismatches.push(`agentPreset: expected ${JSON.stringify(expectedAgentPreset)} but target has ${JSON.stringify(metadata.agentPreset)}`)
        }
        if (metadata.permissionPreset !== expectedPermission) {
          mismatches.push(`permission: expected ${JSON.stringify(expectedPermission)} but target has ${JSON.stringify(metadata.permissionPreset)}`)
        }

        let guardDecision = 'match'
        if (mismatches.length > 0) {
          const target = bridgeRow(targetRow, adapter)
          const role = target.agentPreset
            ? `${ROLE_LABELS[target.agentPreset] ?? target.agentPreset} (${target.agentPreset})`
            : 'unknown'
          const question = [
            'Session guard mismatch before sending a prompt.',
            '',
            `Harness: ${adapter.label} (${adapter.code})`,
            `Target title: ${target.title ?? '(untitled)'}`,
            `Target session ID: ${sessionId}`,
            `Target role: ${role}`,
            `Target cwd: ${target.cwd ?? 'unknown'}`,
            '',
            'Mismatches:',
            ...mismatches.map((item) => `- ${item}`),
            '',
            'Choose exactly one option: Fix first (recommended: do not send; fix the target session or guards, then retry), ' +
              'Proceed once (send this one prompt despite the mismatch; no waiver is persisted), or Stop (do not send; pause the run). ' +
              'Custom text, skip, close, or no answer sends nothing and pauses.',
          ].join('\n')
          const decision = await askHumanQuestion(exec, {
            id: 'bridge-send-guard-mismatch',
            header: 'Send guard mismatch',
            question,
            options: [
              { label: GUARD_DECISIONS[0], description: 'Do not send; fix the target session or guards, then retry.' },
              { label: GUARD_DECISIONS[1], description: 'Send this one prompt despite the mismatch; nothing persists.' },
              { label: GUARD_DECISIONS[2], description: 'Abort this send and pause the run.' },
            ],
          })
          if (decision === null) {
            throw new ToolInputError(
              'guard mismatch human decision was skipped, closed, unanswered, or used custom text; no prompt was sent; paused. ' +
                'Select Fix first, Proceed once or Stop through the Leader-session card.',
            )
          }
          if (decision === 'Fix first') {
            throw new ToolInputError(
              'guard mismatch: human selected Fix first; no prompt was sent. Fix the target session/guards so expectedCwd, ' +
                'expectedAgentPreset and expectedPermission match, then retry.',
            )
          }
          if (decision === 'Stop') {
            throw new ToolInputError(
              'guard mismatch: human selected Stop; no prompt was sent. Stop and report the mismatch to the human/Leader.',
            )
          }
          guardDecision = decision
        }

        // Safety guard 3: unique request identity for the accepted inbox input.
        const requestId = `bridge-${randomUUID()}`
        try {
          await adapter.prompt(
            { requestId, sessionId, mode, content: [{ type: 'text', text }] },
            exec.signal,
          )
        } catch (error) {
          throw pauseError(
            `prompt delivery to session ${sessionId} failed: ${redactSecrets(error instanceof Error ? error.message : String(error))}. ` +
              `No accepted delivery can be assumed. ${bridgeErrorGuidance(error)}`,
            error,
          )
        }

        return {
          accepted: true,
          sessionId,
          requestId,
          mode,
          preCursor: Number.isInteger(state?.cursor) ? state.cursor : 0,
          wasRunning: state?.running === true,
          guardDecision,
        }
      },
    },

    // ── 8. session_bridge_wait ─────────────────────────────────────────
    {
      name: 'session_bridge_wait',
      description:
        'Wait until the target session goes idle, needs input, or the timeout expires, then return a compact ' +
        'summary: reason, cursor, active, running, queueLength, pendingInput, truncated and the assistant ' +
        'messages produced after afterSeq (seq, time, role and extracted text, bounded at 64000 chars per ' +
        'message). A wait timeout is reported as reason "timeout" with a fresh passive state instead of an ' +
        'error, so polling loops stay resilient. Pass afterSeq from session_bridge_send to read exactly the ' +
        'replies to that prompt. A timeout is not proof of completion: retry bounded waits, and after 3 consecutive ' +
        'timeouts with no new message pause and report a stall with the observed state; never invent the missing reply.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Optional target harness id/code (defaults to dsh).' },
          sessionId: {
            type: 'string',
            minLength: 1,
            description: 'Target root session id.',
          },
          afterSeq: {
            type: 'integer',
            minimum: -1,
            description: 'Exclusive output cursor: only messages with seq > afterSeq are returned.',
          },
          timeoutMs: {
            type: 'integer',
            minimum: 1000,
            maximum: 55000,
            description: 'Wait budget in milliseconds. Defaults to 45000.',
          },
          maxMessages: {
            type: 'integer',
            minimum: 1,
            maximum: 20,
            description: 'Assistant-message budget. Defaults to 6.',
          },
        },
        required: ['sessionId'],
        additionalProperties: false,
      },
      timeoutMs: 65000,
      output: {
        schema: {
          type: 'object',
          properties: {
            reason: { type: 'string', enum: ['idle', 'input-required', 'timeout'] },
            sessionId: { type: 'string' },
            cursor: { type: 'integer' },
            active: { type: 'boolean' },
            running: { type: 'boolean' },
            queueLength: { type: 'integer' },
            pendingInput: { type: 'array', items: { type: 'string' } },
            truncated: { type: 'boolean' },
            assistantMessages: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  seq: { type: 'integer' },
                  time: { type: 'number' },
                  role: { type: 'string' },
                  text: { type: 'string' },
                },
                required: ['seq', 'time', 'role', 'text'],
                additionalProperties: false,
              },
            },
          },
          required: [
            'reason',
            'sessionId',
            'cursor',
            'active',
            'running',
            'queueLength',
            'pendingInput',
            'truncated',
            'assistantMessages',
          ],
          additionalProperties: false,
        },
        render(_args, value) {
          const messages = Array.isArray(value.assistantMessages) ? value.assistantMessages : []
          const tail = messages
            .map((message) => `--- seq ${message.seq} ---\n${message.text}`)
            .join('\n')
          return [
            {
              type: 'text',
              text:
                `session_bridge_wait(${value.sessionId}): reason ${value.reason}, cursor ${value.cursor}, ` +
                `running ${value.running}, queue ${value.queueLength}, pendingInput [${value.pendingInput.join(', ')}], ` +
                `truncated ${value.truncated}, ${messages.length} assistant message(s).` +
                (tail ? `\n${tail}` : ''),
            },
          ]
        },
      },
      async execute(args, exec) {
        const adapter = adapterById(args?.harness)
        const sessionId = requireNonEmptyString(args?.sessionId, 'sessionId')
        const afterSeq =
          args?.afterSeq === undefined ? undefined : optionalInteger(args.afterSeq, 'afterSeq', -1)
        const timeoutMs = optionalInteger(args?.timeoutMs, 'timeoutMs', 1000, 55000, 45000)
        const maxMessages = optionalInteger(args?.maxMessages, 'maxMessages', 1, 20, 6)

        const request = { sessionId, timeoutMs, maxMessages }
        if (afterSeq !== undefined) request.afterSeq = afterSeq

        let res
        try {
          res = await adapter.wait(request, exec.signal)
        } catch (error) {
          if (error?.code === 'session/wait-timeout') {
            // No stopping state arrived before the deadline: degrade to a fresh
            // passive read instead of throwing, so polling loops stay alive.
            const state = await adapter.state({ sessionId }, exec.signal)
            return {
              // The wait observed no stopping state, so the session is conservatively
              // reported as still running at the deadline.
              reason: 'timeout',
              sessionId,
              ...stateFields(state),
              running: true,
              truncated: false,
              assistantMessages: [],
            }
          }
          throw error
        }

        const messages = (res?.output?.records ?? [])
          .map(extractRecord)
          .filter((message) => message && message.role === 'assistant')
          .sort((a, b) => a.seq - b.seq)

        return {
          reason: res?.reason,
          sessionId,
          ...stateFields(res?.state),
          truncated: res?.output?.truncated === true,
          assistantMessages: messages,
        }
      },
    },

    // ── 9. session_bridge_read_tail ────────────────────────────────────
    {
      name: 'session_bridge_read_tail',
      description:
        'Read the tail of another root session without waiting: passive state (cursor, active, running, ' +
        'queueLength, pendingInput) plus the most recent user and assistant messages (seq, time, role and ' +
        'extracted text, bounded at 64000 chars per message), filtered to seq > afterSeq when given. Returns ' +
        'hasMore when older history exists. Use it to monitor a session between session_bridge_wait calls.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Optional target harness id/code (defaults to dsh).' },
          sessionId: {
            type: 'string',
            minLength: 1,
            description: 'Target root session id.',
          },
          maxMessages: {
            type: 'integer',
            minimum: 1,
            maximum: 20,
            description: 'History message budget for the tail page. Defaults to 6.',
          },
          afterSeq: {
            type: 'integer',
            minimum: -1,
            description: 'When given, only messages with seq > afterSeq are returned.',
          },
        },
        required: ['sessionId'],
        additionalProperties: false,
      },
      timeoutMs: 30000,
      output: {
        schema: {
          type: 'object',
          properties: {
            sessionId: { type: 'string' },
            cursor: { type: 'integer' },
            active: { type: 'boolean' },
            running: { type: 'boolean' },
            queueLength: { type: 'integer' },
            pendingInput: { type: 'array', items: { type: 'string' } },
            hasMore: { type: 'boolean' },
            messages: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  seq: { type: 'integer' },
                  time: { type: 'number' },
                  role: { type: 'string' },
                  text: { type: 'string' },
                },
                required: ['seq', 'time', 'role', 'text'],
                additionalProperties: false,
              },
            },
          },
          required: [
            'sessionId',
            'cursor',
            'active',
            'running',
            'queueLength',
            'pendingInput',
            'hasMore',
            'messages',
          ],
          additionalProperties: false,
        },
        render(_args, value) {
          const messages = Array.isArray(value.messages) ? value.messages : []
          const tail = messages
            .map((message) => `--- seq ${message.seq} (${message.role}) ---\n${message.text}`)
            .join('\n')
          return [
            {
              type: 'text',
              text:
                `session_bridge_read_tail(${value.sessionId}): cursor ${value.cursor}, running ${value.running}, ` +
                `queue ${value.queueLength}, pendingInput [${value.pendingInput.join(', ')}], ` +
                `hasMore ${value.hasMore}, ${messages.length} message(s).` +
                (tail ? `\n${tail}` : ''),
            },
          ]
        },
      },
      async execute(args, exec) {
        const adapter = adapterById(args?.harness)
        const sessionId = requireNonEmptyString(args?.sessionId, 'sessionId')
        const maxMessages = optionalInteger(args?.maxMessages, 'maxMessages', 1, 20, 6)
        const afterSeq =
          args?.afterSeq === undefined ? undefined : optionalInteger(args.afterSeq, 'afterSeq', -1)

        const state = await adapter.state({ sessionId }, exec.signal)
        const page = await adapter.events(
          { address: { kind: 'session', sessionId }, maxMessages },
          exec.signal,
        )

        const messages = (page?.records ?? [])
          .filter((record) => {
            if (afterSeq === undefined) return true
            const seq = record?.event?.seq
            return typeof seq === 'number' && seq > afterSeq
          })
          .map(extractRecord)
          .filter(Boolean)
          .sort((a, b) => a.seq - b.seq)

        return {
          sessionId,
          ...stateFields(state),
          hasMore: page?.hasMore === true,
          messages,
        }
      },
    },

    // ── 10. session_bridge_read_evidence ────────────────────────────────
    {
      name: 'session_bridge_read_evidence',
      description:
        'Read bounded, secret-redacted tool-call and tool-result evidence from the tail of another root ' +
        'session. Returns session state plus records (seq, time, kind, callId, name, text, isError, redacted) ' +
        'for tool/call and tool/result events with seq > afterSeq; use it to audit what a Coordinator, ' +
        'Designer, Editor or QA/EGM session actually ran instead of trusting a prose summary. Text is redacted and capped; ' +
        'passwords/tokens/keys never leave the bridge.',
      parameters: {
        type: 'object',
        properties: {
          harness: { type: 'string', description: 'Optional target harness id/code (defaults to dsh).' },
          sessionId: { type: 'string', minLength: 1, description: 'Target root session id.' },
          maxRecords: {
            type: 'integer',
            minimum: 1,
            maximum: 20,
            description: 'Maximum tool evidence records to return from the tail. Defaults to 10.',
          },
          afterSeq: {
            type: 'integer',
            minimum: -1,
            description: 'When given, only tool events with seq > afterSeq are returned.',
          },
        },
        required: ['sessionId'],
        additionalProperties: false,
      },
      timeoutMs: 30000,
      output: {
        schema: {
          type: 'object',
          properties: {
            sessionId: { type: 'string' },
            cursor: { type: 'integer' },
            active: { type: 'boolean' },
            running: { type: 'boolean' },
            queueLength: { type: 'integer' },
            pendingInput: { type: 'array', items: { type: 'string' } },
            hasMore: { type: 'boolean' },
            records: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  seq: { type: 'integer' },
                  time: { type: 'number' },
                  kind: { type: 'string' },
                  callId: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                  name: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                  text: { type: 'string' },
                  isError: { oneOf: [{ type: 'boolean' }, { type: 'null' }] },
                  redacted: { type: 'boolean' },
                },
                required: ['seq', 'time', 'kind', 'callId', 'name', 'text', 'isError', 'redacted'],
                additionalProperties: false,
              },
            },
          },
          required: ['sessionId', 'cursor', 'active', 'running', 'queueLength', 'pendingInput', 'hasMore', 'records'],
          additionalProperties: false,
        },
        render(_args, value) {
          const rows = Array.isArray(value.records) ? value.records : []
          const body = rows.map((row) => {
            const label = row.kind === 'tool-call'
              ? `tool-call ${row.name ?? '?'} (${row.callId ?? 'no-call-id'})`
              : `tool-result (${row.callId ?? 'no-call-id'})${row.isError === true ? ' ERROR' : ''}`
            return `--- seq ${row.seq} ${label}${row.redacted ? ' [redacted]' : ''} ---\n${row.text}`
          }).join('\n')
          return [{
            type: 'text',
            text:
              `session_bridge_read_evidence(${value.sessionId}): cursor ${value.cursor}, running ${value.running}, ` +
              `queue ${value.queueLength}, pendingInput [${value.pendingInput.join(', ')}], ` +
              `hasMore ${value.hasMore}, ${rows.length} tool record(s).` +
              (body ? `\n${body}` : ''),
          }]
        },
      },
      async execute(args, exec) {
        const adapter = adapterById(args?.harness)
        const sessionId = requireNonEmptyString(args?.sessionId, 'sessionId')
        const maxRecords = optionalInteger(args?.maxRecords, 'maxRecords', 1, 20, 10)
        const afterSeq =
          args?.afterSeq === undefined ? undefined : optionalInteger(args.afterSeq, 'afterSeq', -1)
        const state = await adapter.state({ sessionId }, exec.signal)
        const page = await adapter.events(
          { address: { kind: 'session', sessionId }, maxMessages: Math.min(20, maxRecords * 4) },
          exec.signal,
        )
        const records = (page?.records ?? [])
          .filter((record) => {
            if (afterSeq === undefined) return true
            const seq = record?.event?.seq
            return typeof seq === 'number' && seq > afterSeq
          })
          .map(extractEvidenceRecord)
          .filter(Boolean)
          .sort((a, b) => a.seq - b.seq)
          .slice(-maxRecords)
        return {
          sessionId,
          ...stateFields(state),
          hasMore: page?.hasMore === true,
          records,
        }
      },
    },
  ]
}
