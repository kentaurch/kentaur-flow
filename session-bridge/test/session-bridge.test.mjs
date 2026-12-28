/**
 * Unit tests for dsh-session-bridge tools.js with a mocked sessionController.
 *
 * Covers: list filtering (root vs subagent, query match, sort, limit),
 * send self-loop refusal + valid prompt delivery returning preCursor,
 * wait returning idle / input-required / timeout cleanly with extracted
 * assistant text, and read_tail bounded output + afterSeq filtering.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  MAX_MESSAGE_CHARS,
  TOOL_NAMES,
  ToolInputError,
  createToolDefinitions,
} from '../tools.js'

/** Build the bridge tools around a mocked Host Session Controller. */
function makeTools(overrides = {}) {
  const calls = { list: [], state: [], prompt: [], wait: [], events: [] }
  const sessionController = {
    list: async (request, signal) => {
      calls.list.push({ request, signal })
      return overrides.list ? overrides.list(request) : { items: [] }
    },
    state: async (request, signal) => {
      calls.state.push({ request, signal })
      if (overrides.state) return overrides.state(request)
      return { cursor: 0, active: false, running: false, queue: null, pendingInput: [] }
    },
    prompt: async (request, signal) => {
      calls.prompt.push({ request, signal })
      if (overrides.promptError) throw overrides.promptError
      return overrides.prompt ? overrides.prompt(request) : { accepted: true }
    },
    wait: async (request, signal) => {
      calls.wait.push({ request, signal })
      if (overrides.waitError) throw overrides.waitError
      return overrides.wait
        ? overrides.wait(request)
        : {
            reason: 'idle',
            state: { cursor: 0, active: false, running: false, queue: null, pendingInput: [] },
            output: { records: [], truncated: false },
          }
    },
    events: async (request, signal) => {
      calls.events.push({ request, signal })
      return overrides.events ? overrides.events(request) : { records: [], hasMore: false, cursor: 0 }
    },
  }
  const definitions = createToolDefinitions({ sessionController, log: () => {} })
  const tools = Object.fromEntries(definitions.map((definition) => [definition.name, definition]))
  return { tools, calls }
}

const SELF_EXEC = {
  signal: new AbortController().signal,
  agent: { session: { id: 'sess-self' } },
}

/** One wire history record carrying a user message. */
function userRecord(seq, text) {
  return {
    type: 'event',
    event: {
      type: 'user/message',
      seq,
      time: 1700000000000 + seq * 1000,
      data: { id: `m${seq}`, role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } },
    },
  }
}

/** One wire history record carrying an assistant message. */
function assistantRecord(seq, text) {
  return {
    type: 'event',
    event: {
      type: 'assistant/message',
      seq,
      time: 1700000000000 + seq * 1000,
      data: {
        turn: 1,
        step: 1,
        message: {
          id: `m${seq}`,
          role: 'assistant',
          content: [{ type: 'text', text }],
          source: { kind: 'model' },
        },
        stream: [],
      },
    },
  }
}

describe('tool inventory', () => {
  it('registers exactly the thirteen bounded bridge tools with declared deadlines', () => {
    const { tools } = makeTools()
    assert.deepEqual(Object.keys(tools).sort(), [...TOOL_NAMES].sort())
    assert.equal(tools.session_bridge_wait.timeoutMs, 65000)
    assert.equal(tools.session_bridge_read_tail.timeoutMs, 30000)
    for (const name of TOOL_NAMES) {
      assert.equal(typeof tools[name].execute, 'function', `${name} has execute`)
      assert.equal(typeof tools[name].output?.render, 'function', `${name} has output.render`)
      assert.equal(tools[name].output?.schema?.type, 'object', `${name} declares an output schema`)
    }
  })
})

describe('session_bridge_list', () => {
  const items = [
    {
      sessionId: 'sess-alpha',
      updatedAt: 300,
      running: false,
      agentAvailable: true,
      blank: false,
      cwd: '/work/project-a',
      projections: { kind: 'sequenced', asOfSeq: 9, values: { title: 'Alpha Report' } },
    },
    {
      sessionId: 'sess-child',
      updatedAt: 400,
      running: true,
      agentAvailable: true,
      blank: false,
      parentSessionId: 'sess-alpha',
      origin: 'subagent',
    },
    {
      sessionId: 'sess-beta',
      updatedAt: 200,
      running: true,
      agentAvailable: false,
      blank: true,
      projections: { kind: 'cached', asOfSeq: 3, values: { title: 'beta build notes' } },
    },
  ]

  it('hides subagent children by default and sorts by updatedAt descending', async () => {
    const { tools } = makeTools({ list: () => ({ items }) })
    const result = await tools.session_bridge_list.execute({}, SELF_EXEC)
    assert.equal(result.total, 2)
    assert.deepEqual(
      result.sessions.map((row) => row.sessionId),
      ['sess-alpha', 'sess-beta'],
    )
    assert.equal(result.sessions[0].title, 'Alpha Report')
    assert.equal(result.sessions[1].title, 'beta build notes')
  })

  it('includes subagent children when asked', async () => {
    const { tools } = makeTools({ list: () => ({ items }) })
    const result = await tools.session_bridge_list.execute({ includeSubagents: true }, SELF_EXEC)
    assert.equal(result.total, 3)
    assert.equal(result.sessions[0].sessionId, 'sess-child')
  })

  it('matches query case-insensitively against sessionId or title', async () => {
    const { tools } = makeTools({ list: () => ({ items }) })
    const byTitle = await tools.session_bridge_list.execute({ query: 'ALPHA' }, SELF_EXEC)
    assert.deepEqual(
      byTitle.sessions.map((row) => row.sessionId),
      ['sess-alpha'],
    )
    const byId = await tools.session_bridge_list.execute({ query: 'sess-b' }, SELF_EXEC)
    assert.deepEqual(
      byId.sessions.map((row) => row.sessionId),
      ['sess-beta'],
    )
    const none = await tools.session_bridge_list.execute({ query: 'no-such-thing' }, SELF_EXEC)
    assert.equal(none.total, 0)
    assert.deepEqual(none.sessions, [])
  })

  it('applies the limit after filtering and sorting', async () => {
    const { tools } = makeTools({ list: () => ({ items }) })
    const result = await tools.session_bridge_list.execute({ limit: 1 }, SELF_EXEC)
    assert.equal(result.sessions.length, 1)
    assert.equal(result.sessions[0].sessionId, 'sess-alpha')
    assert.equal(result.total, 2)
  })

  it('rejects an out-of-range limit', async () => {
    const { tools } = makeTools({ list: () => ({ items }) })
    await assert.rejects(
      tools.session_bridge_list.execute({ limit: 51 }, SELF_EXEC),
      (error) => error instanceof ToolInputError,
    )
  })
})

describe('session_bridge_send', () => {
  const GUARDS = {
    expectedCwd: '/work/project',
    expectedAgentPreset: 'orchestrator',
    expectedPermission: 'read-only',
  }
  const rootRow = (sessionId) => ({
    sessionId,
    updatedAt: 1,
    origin: undefined,
    cwd: '/work/project',
    projections: {
      kind: 'sequenced',
      asOfSeq: 1,
      values: {
        agentPreset: 'orchestrator',
        permissions: { currentValue: 'read-only' },
      },
    },
  })

  it('refuses self-send so a bridge poller cannot feed itself', async () => {
    const { tools, calls } = makeTools({
      list: () => ({ items: [rootRow('sess-self')] }),
    })
    await assert.rejects(
      tools.session_bridge_send.execute(
        { sessionId: 'sess-self', text: 'loop?', ...GUARDS },
        SELF_EXEC,
      ),
      (error) => error instanceof ToolInputError && /own session|itself/i.test(error.message),
    )
    assert.equal(calls.prompt.length, 0, 'no prompt was dispatched')
    assert.equal(calls.state.length, 0, 'refusal happens before any dispatch work')
  })

  it('delivers a valid prompt and returns preCursor and wasRunning', async () => {
    const { tools, calls } = makeTools({
      list: () => ({ items: [rootRow('sess-target')] }),
      state: () => ({ cursor: 41, active: true, running: true, queue: [], pendingInput: [] }),
    })
    const result = await tools.session_bridge_send.execute(
      { sessionId: 'sess-target', text: 'Please run the review.', ...GUARDS },
      SELF_EXEC,
    )
    assert.equal(result.accepted, true)
    assert.equal(result.guardDecision, 'match')
    assert.equal(result.sessionId, 'sess-target')
    assert.match(result.requestId, /^bridge-[0-9a-f-]{36}$/)
    assert.equal(result.mode, 'queue')
    assert.equal(result.preCursor, 41, 'caller passes this as afterSeq to session_bridge_wait')
    assert.equal(result.wasRunning, true)

    assert.equal(calls.prompt.length, 1)
    const dispatched = calls.prompt[0].request
    assert.equal(dispatched.requestId, result.requestId)
    assert.equal(dispatched.sessionId, 'sess-target')
    assert.equal(dispatched.mode, 'queue')
    assert.deepEqual(dispatched.content, [{ type: 'text', text: 'Please run the review.' }])
  })

  it('honours mode steer and pre-dispatch state read order', async () => {
    const order = []
    const { tools } = makeTools({
      list: () => {
        order.push('list')
        return { items: [rootRow('sess-target')] }
      },
      state: () => {
        order.push('state')
        return { cursor: 7, active: false, running: false, queue: null, pendingInput: [] }
      },
      prompt: () => {
        order.push('prompt')
        return { accepted: true }
      },
    })
    const result = await tools.session_bridge_send.execute(
      { sessionId: 'sess-target', text: 'steer this', mode: 'steer', ...GUARDS },
      SELF_EXEC,
    )
    assert.equal(result.mode, 'steer')
    assert.equal(result.preCursor, 7)
    assert.equal(result.wasRunning, false)
    assert.deepEqual(order, ['state', 'list', 'prompt'], 'state is read before dispatch')
  })

  it('refuses subagent targets', async () => {
    const { tools, calls } = makeTools({
      list: () => ({ items: [{ sessionId: 'sess-child', origin: 'subagent' }] }),
    })
    await assert.rejects(
      tools.session_bridge_send.execute({ sessionId: 'sess-child', text: 'hi', ...GUARDS }, SELF_EXEC),
      (error) => error instanceof ToolInputError && /subagent/i.test(error.message),
    )
    assert.equal(calls.prompt.length, 0)
  })

  it('reports an unreadable target as a clean refusal', async () => {
    const { tools, calls } = makeTools({
      state: () => {
        throw Object.assign(new Error('session not found'), { code: 'session/not-found' })
      },
    })
    await assert.rejects(
      tools.session_bridge_send.execute({ sessionId: 'sess-gone', text: 'hi', ...GUARDS }, SELF_EXEC),
      (error) => error instanceof ToolInputError && /not readable/i.test(error.message),
    )
    assert.equal(calls.prompt.length, 0)
  })

  it('rejects empty text and an invalid mode', async () => {
    const { tools } = makeTools({ list: () => ({ items: [] }) })
    await assert.rejects(
      tools.session_bridge_send.execute({ sessionId: 'sess-x', text: '   ', ...GUARDS }, SELF_EXEC),
      (error) => error instanceof ToolInputError,
    )
    await assert.rejects(
      tools.session_bridge_send.execute(
        { sessionId: 'sess-x', text: 'ok', mode: 'shout', ...GUARDS },
        SELF_EXEC,
      ),
      (error) => error instanceof ToolInputError && /mode/i.test(error.message),
    )
  })

  it('requires all three expected guards before reading or queueing anything', async () => {
    const { tools, calls } = makeTools({ list: () => ({ items: [rootRow('sess-target')] }) })
    const base = { sessionId: 'sess-target', text: 'hi' }
    for (const missing of ['expectedCwd', 'expectedAgentPreset', 'expectedPermission']) {
      const args = { ...base, ...GUARDS }
      delete args[missing]
      await assert.rejects(
        tools.session_bridge_send.execute(args, SELF_EXEC),
        (error) => error instanceof ToolInputError && error.message.includes(missing),
      )
    }
    await assert.rejects(
      tools.session_bridge_send.execute({ ...base, ...GUARDS, expectedCwd: 'relative/path' }, SELF_EXEC),
      (error) => error instanceof ToolInputError && /absolute path/.test(error.message),
    )
    assert.equal(calls.state.length, 0)
    assert.equal(calls.list.length, 0)
    assert.equal(calls.prompt.length, 0)
  })
})

describe('session_bridge_wait', () => {
  it('returns idle cleanly with extracted assistant text and state fields', async () => {
    const report = 'Result:\n```json\n{"ok":true}\n```'
    const { tools, calls } = makeTools({
      wait: () => ({
        reason: 'idle',
        state: { cursor: 60, active: false, running: false, queue: [], pendingInput: [] },
        output: {
          records: [assistantRecord(55, report), userRecord(50, 'original ask')],
          truncated: false,
        },
      }),
    })
    const result = await tools.session_bridge_wait.execute(
      { sessionId: 'sess-target', afterSeq: 41 },
      SELF_EXEC,
    )
    assert.equal(result.reason, 'idle')
    assert.equal(result.sessionId, 'sess-target')
    assert.equal(result.cursor, 60)
    assert.equal(result.active, false)
    assert.equal(result.running, false)
    assert.equal(result.queueLength, 0)
    assert.deepEqual(result.pendingInput, [])
    assert.equal(result.truncated, false)
    assert.equal(result.assistantMessages.length, 1, 'user records are excluded')
    assert.equal(result.assistantMessages[0].seq, 55)
    assert.equal(result.assistantMessages[0].role, 'assistant')
    assert.equal(result.assistantMessages[0].text, report, 'full fenced report survives intact')
    assert.deepEqual(calls.wait[0].request, {
      sessionId: 'sess-target',
      timeoutMs: 45000,
      maxMessages: 6,
      afterSeq: 41,
    })
  })

  it('returns input-required with pendingInput and queueLength', async () => {
    const { tools } = makeTools({
      wait: () => ({
        reason: 'input-required',
        state: {
          cursor: 80,
          active: true,
          running: false,
          queue: [{ id: 'q1' }, { id: 'q2' }],
          pendingInput: ['question'],
        },
        output: { records: [assistantRecord(78, 'Which option?')], truncated: true },
      }),
    })
    const result = await tools.session_bridge_wait.execute({ sessionId: 'sess-target' }, SELF_EXEC)
    assert.equal(result.reason, 'input-required')
    assert.equal(result.queueLength, 2)
    assert.deepEqual(result.pendingInput, ['question'])
    assert.equal(result.truncated, true)
    assert.equal(result.assistantMessages[0].text, 'Which option?')
  })

  it('degrades a session/wait-timeout failure to a resilient timeout summary', async () => {
    const { tools, calls } = makeTools({
      waitError: Object.assign(new Error('no state before deadline'), {
        code: 'session/wait-timeout',
      }),
      state: () => ({ cursor: 70, active: true, running: true, queue: [{ id: 'q' }], pendingInput: [] }),
    })
    const result = await tools.session_bridge_wait.execute({ sessionId: 'sess-target' }, SELF_EXEC)
    assert.equal(result.reason, 'timeout')
    assert.equal(result.sessionId, 'sess-target')
    assert.equal(result.running, true, 'a timeout with no stopping state reports running')
    assert.equal(result.cursor, 70)
    assert.equal(result.active, true)
    assert.equal(result.queueLength, 1)
    assert.deepEqual(result.assistantMessages, [])
    assert.equal(result.truncated, false)
    assert.equal(calls.state.length, 1, 'fallback passive state was read')
  })

  it('bounds huge assistant messages at 64000 chars with a truthful marker', async () => {
    const huge = 'x'.repeat(200000)
    const { tools } = makeTools({
      wait: () => ({
        reason: 'idle',
        state: { cursor: 90, active: false, running: false, queue: null, pendingInput: [] },
        output: { records: [assistantRecord(88, huge)], truncated: false },
      }),
    })
    const result = await tools.session_bridge_wait.execute({ sessionId: 'sess-target' }, SELF_EXEC)
    const text = result.assistantMessages[0].text
    assert.equal(text.length <= MAX_MESSAGE_CHARS + 80, true)
    assert.match(text, /…\[truncated 136000 characters\]$/)
  })

  it('propagates non-timeout failures', async () => {
    const { tools } = makeTools({
      waitError: Object.assign(new Error('agent busy'), { code: 'session/agent-busy' }),
    })
    await assert.rejects(
      tools.session_bridge_wait.execute({ sessionId: 'sess-target' }, SELF_EXEC),
      (error) => error.code === 'session/agent-busy',
    )
  })

  it('validates timeoutMs and maxMessages bounds', async () => {
    const { tools } = makeTools()
    await assert.rejects(
      tools.session_bridge_wait.execute({ sessionId: 's', timeoutMs: 56000 }, SELF_EXEC),
      (error) => error instanceof ToolInputError,
    )
    await assert.rejects(
      tools.session_bridge_wait.execute({ sessionId: 's', maxMessages: 21 }, SELF_EXEC),
      (error) => error instanceof ToolInputError,
    )
  })
})

describe('session_bridge_read_tail', () => {
  it('returns state plus user and assistant tail messages', async () => {
    const { tools, calls } = makeTools({
      state: () => ({ cursor: 120, active: true, running: true, queue: [], pendingInput: ['approval'] }),
      events: () => ({
        records: [userRecord(118, 'ping'), assistantRecord(119, 'pong')],
        hasMore: true,
        cursor: 120,
      }),
    })
    const result = await tools.session_bridge_read_tail.execute({ sessionId: 'sess-target' }, SELF_EXEC)
    assert.equal(result.sessionId, 'sess-target')
    assert.equal(result.cursor, 120)
    assert.equal(result.active, true)
    assert.equal(result.running, true)
    assert.equal(result.queueLength, 0)
    assert.deepEqual(result.pendingInput, ['approval'])
    assert.equal(result.hasMore, true)
    assert.deepEqual(
      result.messages.map((message) => [message.seq, message.role, message.text]),
      [
        [118, 'user', 'ping'],
        [119, 'assistant', 'pong'],
      ],
    )
    assert.deepEqual(calls.events[0].request, {
      address: { kind: 'session', sessionId: 'sess-target' },
      maxMessages: 6,
    })
  })

  it('filters to seq > afterSeq when given', async () => {
    const { tools } = makeTools({
      events: () => ({
        records: [userRecord(10, 'old'), assistantRecord(11, 'kept'), userRecord(12, 'also kept')],
        hasMore: false,
        cursor: 12,
      }),
    })
    const result = await tools.session_bridge_read_tail.execute(
      { sessionId: 'sess-target', afterSeq: 11 },
      SELF_EXEC,
    )
    assert.deepEqual(
      result.messages.map((message) => message.seq),
      [12],
    )
  })

  it('bounds huge messages and sorts ascending by seq', async () => {
    const huge = 'y'.repeat(70000)
    const { tools } = makeTools({
      events: () => ({
        records: [assistantRecord(30, huge), userRecord(20, 'first')],
        hasMore: false,
        cursor: 30,
      }),
    })
    const result = await tools.session_bridge_read_tail.execute({ sessionId: 'sess-target' }, SELF_EXEC)
    assert.deepEqual(
      result.messages.map((message) => message.seq),
      [20, 30],
    )
    const text = result.messages[1].text
    assert.equal(text.length <= MAX_MESSAGE_CHARS + 80, true)
    assert.match(text, /…\[truncated 6000 characters\]$/)
  })

  it('validates parameter bounds', async () => {
    const { tools } = makeTools()
    await assert.rejects(
      tools.session_bridge_read_tail.execute({ sessionId: 's', maxMessages: 0 }, SELF_EXEC),
      (error) => error instanceof ToolInputError,
    )
    await assert.rejects(
      tools.session_bridge_read_tail.execute({ sessionId: 's', afterSeq: -2 }, SELF_EXEC),
      (error) => error instanceof ToolInputError,
    )
  })
})
