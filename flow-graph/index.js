/**
 * dsh-kentaur-flow-flow-graph — native code-graph and Keeper Agent memory Host plugin.
 *
 * Registers read-only graph query tools for every primary role, permits only
 * the Codebase Editor presets (`deep-scan-editor` Standard Mode and
 * `wide-scan-editor` PTC Mode) to build/refresh a workspace graph, and exposes
 * the internal Keeper Agent store plus Researcher, Keeper Agent and
 * Editor record writes outside the target workspace. No external runtime,
 * binary, network, or API key is used.
 */

import path from 'node:path'

import {
  addKeeperRecord,
  getGraphNeighbors,
  getGraphNode,
  getKeeperRecord,
  graphStatus,
  indexWorkspace,
  loadWorkspaceGraph,
  memoryBrief,
  queryGraph,
  searchKeeperRecords,
  shortestGraphPath,
  summarizeGraph,
} from './engine.js'

export const name = 'dsh-kentaur-flow-flow-graph'
export const inject = ['tools', 'systemPrompt']

export const FLOW_GRAPH_TOOL_NAMES = Object.freeze([
  'flow_graph_status',
  'flow_graph_index',
  'flow_graph_query',
  'flow_graph_node',
  'flow_graph_neighbors',
  'flow_graph_path',
  'flow_graph_summary',
  'flow_memory_brief',
  'flow_keeper_add',
  'flow_keeper_search',
  'flow_keeper_get',
])

const FLOW_TOOL_NAMES = new Set(FLOW_GRAPH_TOOL_NAMES)
export const EDITOR_PRESETS = Object.freeze(['deep-scan-editor', 'wide-scan-editor'])

export class FlowToolInputError extends Error {
  constructor(message) {
    super(message)
    this.name = 'FlowToolInputError'
  }
}

function callerAgent(exec) {
  const agent = exec?.agent
  if (!agent || !agent.session) throw new FlowToolInputError('this tool requires a live Agent session')
  return agent
}

function activePreset(ctx, agent) {
  const registry = ctx.get?.('agentPresets')
  let preset
  try {
    preset = registry?.composedPreset?.(agent.ctx)
  } catch {
    preset = undefined
  }
  if (typeof preset !== 'string' || preset === '') {
    try {
      preset = agent.session?.header?.agentPreset
    } catch {
      preset = undefined
    }
  }
  return typeof preset === 'string' && preset !== '' ? preset : null
}

export function flowToolRefusal(ctx, toolName, agent) {
  if (typeof toolName !== 'string' || !FLOW_TOOL_NAMES.has(toolName)) return undefined
  const preset = agent ? activePreset(ctx, agent) : null
  if (preset === 'tester') {
    return `the "${toolName}" tool is not available to the restricted Tester subagent; use Playwright browser tools only`
  }
  return undefined
}

function agentWorkspace(agent) {
  let cwd
  try {
    cwd = agent.session?.header?.cwd
  } catch {
    cwd = undefined
  }
  if (typeof cwd !== 'string' || cwd.trim() === '') {
    throw new FlowToolInputError('the current session has no workspace cwd; set a working directory before using Flow Graph tools')
  }
  return path.resolve(cwd)
}

function requireRole(ctx, exec, allowed, message) {
  const agent = callerAgent(exec)
  const preset = activePreset(ctx, agent)
  if (!allowed.includes(preset ?? '')) throw new FlowToolInputError(`${message} (active preset: ${preset ?? 'unknown'})`)
  return agent
}

function safeString(value, field, maxLength = 400, required = false) {
  if (value === undefined || value === null) {
    if (required) throw new FlowToolInputError(`${field} is required`)
    return ''
  }
  if (typeof value !== 'string') throw new FlowToolInputError(`${field} must be a string`)
  const text = value.trim()
  if (required && text === '') throw new FlowToolInputError(`${field} must be a non-empty string`)
  if (text.length > maxLength) throw new FlowToolInputError(`${field} must be at most ${maxLength} characters`)
  return text
}

function optionalLimit(value, field, fallback, max) {
  if (value === undefined) return fallback
  if (!Number.isInteger(value) || value <= 0) throw new FlowToolInputError(`${field} must be a positive integer`)
  return Math.min(value, max)
}

function boundedText(text, max = 18000) {
  const value = typeof text === 'string' ? text : ''
  return value.length > max ? `${value.slice(0, max - 24)}\n[output truncated]` : value
}

function nodeLine(item) {
  const signature = item.signature ? ` ${item.signature}` : ''
  const loc = item.path ? `${item.path}:${item.line}` : item.id
  return `${item.id} [${item.kind}] ${item.name} — ${loc}${signature}`
}

const STRING_ARRAY = { type: 'array', maxItems: 20, items: { type: 'string' } }

export function createToolDefinitions(ctx) {
  return [
    {
      name: 'flow_graph_status',
      description:
        'Report the native Kentaur Flow code-graph status for this session workspace: indexed/fresh state, file/symbol/module/edge counts, language breakdown, and pending changes. ' +
        'Read-only; available to every primary role. Use before reading large source files or asking for a graph rebuild.',
      parameters: {
        type: 'object',
        properties: {
          checkFreshness: { type: 'boolean', description: 'Compare workspace file metadata against the index (default true).' },
        },
        required: [],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            indexed: { type: 'boolean' },
            fresh: { type: 'boolean' },
            message: { type: 'string' },
            statsJson: { type: 'string' },
            deltaJson: { type: 'string' },
            text: { type: 'string' },
          },
          required: ['indexed', 'fresh', 'message', 'statsJson', 'deltaJson', 'text'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: value.text }]
        },
      },
      async execute(args, exec) {
        const agent = callerAgent(exec)
        const workspace = agentWorkspace(agent)
        const checkFreshness = args?.checkFreshness === undefined ? true : args.checkFreshness
        if (typeof checkFreshness !== 'boolean') throw new FlowToolInputError('checkFreshness must be a boolean')
        const status = await graphStatus(workspace, { checkFreshness })
        const statsJson = JSON.stringify({ stats: status.stats, generatedAt: status.generatedAt, estimatedIndexTokens: status.estimatedIndexTokens ?? 0 }, null, 2)
        const deltaJson = JSON.stringify(status.delta, null, 2)
        const text = boundedText(
          `flow_graph_status(${status.workspace}): indexed=${status.indexed} fresh=${status.fresh} files=${status.stats.files} ` +
            `symbols=${status.stats.symbols} modules=${status.stats.modules} edges=${status.stats.edges} ` +
            `generatedAt=${status.generatedAt || 'never'}\n${status.message}\n` +
            `languages: ${Object.entries(status.stats.byLanguage).sort((a, b) => b[1] - a[1]).map(([key, value]) => `${key}=${value}`).join(', ') || 'none'}\n` +
            `pending: added=${status.delta.added.length} changed=${status.delta.changed.length} removed=${status.delta.removed.length}`,
        )
        return {
          indexed: status.indexed,
          fresh: status.fresh,
          message: status.message,
          statsJson,
          deltaJson,
          text,
        }
      },
    },
    {
      name: 'flow_graph_index',
      description:
        'Build or incrementally refresh the native Kentaur Flow code graph for this workspace. Codebase Editor presets (deep-scan-editor, wide-scan-editor) only. ' +
        'Parses source symbols/imports/references locally with no external binary, network, Docker, or API key; writes only to the Host Flow Graph state directory outside the project. ' +
        'The Keeper Agent stores a compact graph-index record automatically.',
      parameters: {
        type: 'object',
        properties: {
          force: { type: 'boolean', description: 'Rebuild every file even when size/mtime metadata is unchanged.' },
        },
        required: [],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            workspace: { type: 'string' },
            generatedAt: { type: 'string' },
            statsJson: { type: 'string' },
            deltaJson: { type: 'string' },
            text: { type: 'string' },
          },
          required: ['workspace', 'generatedAt', 'statsJson', 'deltaJson', 'text'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: value.text }]
        },
      },
      async execute(args, exec) {
        const agent = requireRole(ctx, exec, EDITOR_PRESETS, 'flow_graph_index requires a Codebase Editor preset (deep-scan-editor or wide-scan-editor)')
        const workspace = agentWorkspace(agent)
        const force = args?.force === undefined ? false : args.force
        if (typeof force !== 'boolean') throw new FlowToolInputError('force must be a boolean')
        const result = await indexWorkspace(workspace, { force })
        const record = result.record
        const statsJson = JSON.stringify(result.stats, null, 2)
        const deltaJson = JSON.stringify(result.delta, null, 2)
        const text = boundedText(
          `flow_graph_index(${result.workspace}): indexed ${result.stats.files} files, ${result.stats.symbols} symbols, ` +
            `${result.stats.modules} modules, ${result.stats.edges} edges in ${result.durationMs}ms; ` +
            `added=${result.delta.added.length} changed=${result.delta.changed.length} removed=${result.delta.removed.length} ` +
            `unchanged=${result.delta.unchanged}${record ? `; record=${record.id}` : ''}` +
            `${result.truncated ? '\nWARNING: file cap reached; index is partial.' : ''}` +
            `${result.warnings?.length ? `\nWarnings: ${result.warnings.slice(0, 5).join('; ')}` : ''}`,
        )
        return {
          workspace: result.workspace,
          generatedAt: result.generatedAt,
          statsJson,
          deltaJson,
          text,
        }
      },
    },
    {
      name: 'flow_graph_query',
      description:
        'Search the indexed workspace graph for files, functions, classes, methods, interfaces, types, config keys, docs sections, and modules by name/path/kind. ' +
        'Returns bounded compact nodes with ids and line numbers so you can avoid reading whole files. Read-only; available to every primary role.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Name or path substring (case-insensitive).' },
          kind: { type: 'string', description: 'Optional node kind filter: file, function, class, method, interface, type, enum, const, config, section, module.' },
          pathPrefix: { type: 'string', description: 'Optional relative path prefix filter.' },
          limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Maximum results (default 20, max 50).' },
        },
        required: [],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            text: { type: 'string' },
            total: { type: 'integer' },
            returned: { type: 'integer' },
            itemsJson: { type: 'string' },
          },
          required: ['text', 'total', 'returned', 'itemsJson'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: value.text }]
        },
      },
      async execute(args, exec) {
        const agent = callerAgent(exec)
        const loaded = await loadWorkspaceGraph(agentWorkspace(agent))
        if (!loaded.model) throw new FlowToolInputError('no native Flow Graph index exists for this workspace; a Codebase Editor preset (deep-scan-editor/wide-scan-editor) must run flow_graph_index first')
        const result = queryGraph(loaded.model, args ?? {})
        const text = result.items.length === 0
          ? `No Flow Graph matches (total=0). Query: ${JSON.stringify(result.query)}`
          : boundedText(result.items.map(nodeLine).join('\n'))
        return {
          text,
          total: result.total,
          returned: result.returned,
          itemsJson: JSON.stringify(result.items),
        }
      },
    },
    {
      name: 'flow_graph_node',
      description:
        'Inspect one Flow Graph node by id, or by path plus symbol name/line. Returns the node summary with bounded incoming/outgoing neighbor previews. Read-only; available to every primary role.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Node id returned by flow_graph_query.' },
          path: { type: 'string', description: 'Workspace-relative file path (when id is omitted).' },
          name: { type: 'string', description: 'Symbol name (optional with path; omit for the file node).' },
          line: { type: 'integer', minimum: 1, description: 'Optional line to disambiguate duplicate symbol names.' },
        },
        required: [],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            found: { type: 'boolean' },
            text: { type: 'string' },
            nodeJson: { type: 'string' },
          },
          required: ['found', 'text', 'nodeJson'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: value.text }]
        },
      },
      async execute(args, exec) {
        const agent = callerAgent(exec)
        const loaded = await loadWorkspaceGraph(agentWorkspace(agent))
        if (!loaded.model) throw new FlowToolInputError('no native Flow Graph index exists for this workspace; a Codebase Editor preset (deep-scan-editor/wide-scan-editor) must run flow_graph_index first')
        const result = getGraphNode(loaded.model, args ?? {})
        if (!result) return { found: false, text: 'Flow Graph node not found.', nodeJson: 'null' }
        const text = boundedText(
          `${nodeLine(result.node)} outgoing=${result.outgoing} incoming=${result.incoming}\n` +
            result.neighbors.map((entry) => `${entry.direction === 'out' ? '->' : '<-'} ${entry.edgeKind ?? entry.kind} ${nodeLine(entry)}`).join('\n'),
        )
        return { found: true, text, nodeJson: JSON.stringify(result) }
      },
    },
    {
      name: 'flow_graph_neighbors',
      description:
        'List bounded incoming/outgoing Flow Graph relationships for a node: imports, calls, references, contains, extends, implements. Read-only; available to every primary role.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Node id returned by flow_graph_query.' },
          direction: { type: 'string', enum: ['both', 'out', 'in'], description: 'Edge direction (default both).' },
          kinds: { ...STRING_ARRAY, description: 'Optional edge-kind filters.' },
          limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Maximum relationships (default 30, max 100).' },
        },
        required: ['id'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            found: { type: 'boolean' },
            text: { type: 'string' },
            total: { type: 'integer' },
            returned: { type: 'integer' },
            itemsJson: { type: 'string' },
          },
          required: ['found', 'text', 'total', 'returned', 'itemsJson'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: value.text }]
        },
      },
      async execute(args, exec) {
        const agent = callerAgent(exec)
        const loaded = await loadWorkspaceGraph(agentWorkspace(agent))
        if (!loaded.model) throw new FlowToolInputError('no native Flow Graph index exists for this workspace; a Codebase Editor preset (deep-scan-editor/wide-scan-editor) must run flow_graph_index first')
        const result = getGraphNeighbors(loaded.model, args ?? {})
        if (!result) return { found: false, text: 'Flow Graph node not found.', total: 0, returned: 0, itemsJson: '[]' }
        const text = result.items.length === 0
          ? `${nodeLine(result.node)} has no matching neighbors.`
          : boundedText(
              `${nodeLine(result.node)} — ${result.total} matching relationships\n` +
                result.items.map((entry) => `${entry.direction === 'out' ? '->' : '<-'} ${entry.kind}${entry.line ? `@${entry.line}` : ''} ${nodeLine(entry.node)}`).join('\n'),
            )
        return { found: true, text, total: result.total, returned: result.returned, itemsJson: JSON.stringify(result.items) }
      },
    },
    {
      name: 'flow_graph_path',
      description:
        'Find the shortest directed path between two Flow Graph nodes up to a bounded depth. Read-only; available to every primary role.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'Source node id.' },
          to: { type: 'string', description: 'Target node id.' },
          maxDepth: { type: 'integer', minimum: 1, maximum: 12, description: 'Maximum edge depth (default 6, max 12).' },
        },
        required: ['from', 'to'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            found: { type: 'boolean' },
            text: { type: 'string' },
            pathJson: { type: 'string' },
          },
          required: ['found', 'text', 'pathJson'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: value.text }]
        },
      },
      async execute(args, exec) {
        const agent = callerAgent(exec)
        const loaded = await loadWorkspaceGraph(agentWorkspace(agent))
        if (!loaded.model) throw new FlowToolInputError('no native Flow Graph index exists for this workspace; a Codebase Editor preset (deep-scan-editor/wide-scan-editor) must run flow_graph_index first')
        const result = shortestGraphPath(loaded.model, args ?? {})
        if (!result.found) {
          return { found: false, text: `No Flow Graph path found: ${result.reason ?? 'unknown'}.`, pathJson: JSON.stringify(result) }
        }
        const lines = []
        for (let i = 0; i < result.path.length; i += 1) {
          lines.push(nodeLine(result.path[i]))
          if (i < result.edges.length) lines.push(`  --${result.edges[i].kind}${result.edges[i].line ? `@${result.edges[i].line}` : ''}-->`)
        }
        return { found: true, text: boundedText(lines.join('\n')), pathJson: JSON.stringify(result) }
      },
    },
    {
      name: 'flow_graph_summary',
      description:
        'Return a compact token-budgeted architecture summary of the indexed workspace graph: top-level modules, languages, exported symbols, central nodes, and tool guidance. Read-only; available to every primary role.',
      parameters: {
        type: 'object',
        properties: {
          maxChars: { type: 'integer', minimum: 200, maximum: 12000, description: 'Character budget for the compact summary.' },
        },
        required: [],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            text: { type: 'string' },
            chars: { type: 'integer' },
            estimatedTokens: { type: 'integer' },
          },
          required: ['text', 'chars', 'estimatedTokens'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: value.text }]
        },
      },
      async execute(args, exec) {
        const agent = callerAgent(exec)
        const loaded = await loadWorkspaceGraph(agentWorkspace(agent))
        if (!loaded.model) throw new FlowToolInputError('no native Flow Graph index exists for this workspace; a Codebase Editor preset (deep-scan-editor/wide-scan-editor) must run flow_graph_index first')
        const summary = summarizeGraph(loaded.model, args ?? {})
        return { text: summary.text, chars: summary.chars, estimatedTokens: summary.estimatedTokens }
      },
    },
    {
      name: 'flow_memory_brief',
      description:
        'Return one compact token-budgeted brief combining Flow Graph status/summary and recent Keeper Agent records. Prefer this over reading whole files and transcripts. Read-only; available to every primary role.',
      parameters: {
        type: 'object',
        properties: {
          maxChars: { type: 'integer', minimum: 300, maximum: 12000, description: 'Character budget for the brief.' },
        },
        required: [],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            text: { type: 'string' },
            chars: { type: 'integer' },
            estimatedTokens: { type: 'integer' },
            graphIndexed: { type: 'boolean' },
            graphFresh: { type: 'boolean' },
            records: { type: 'integer' },
          },
          required: ['text', 'chars', 'estimatedTokens', 'graphIndexed', 'graphFresh', 'records'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: value.text }]
        },
      },
      async execute(args, exec) {
        const agent = callerAgent(exec)
        return memoryBrief(agentWorkspace(agent), args ?? {})
      },
    },
    {
      name: 'flow_keeper_add',
      description:
        'Keeper Agent memory write: save one compact decision, summary, handoff, rule reference, note, graph-index or sourced research. In Custodian Mode (custodian, Keeper Agent) the record is also written as organized Markdown under <workspace>/.kentaur-flow/keeper/; the JSON store remains the compatibility mirror. ' +
        'Allowed in Researcher (research), Custodian Mode (custodian, role Keeper Agent), or Codebase Editor presets (deep-scan-editor/wide-scan-editor). Secrets are rejected; size is bounded; old records are trimmed (max 500).',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['decision', 'rule-ref', 'summary', 'handoff', 'note', 'research'], description: 'Keeper record kind.' },
          title: { type: 'string', description: 'Short record title.' },
          summary: { type: 'string', description: 'Compact redacted summary.' },
          tags: STRING_ARRAY,
          refs: STRING_ARRAY,
        },
        required: ['title', 'summary'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            kind: { type: 'string' },
            title: { type: 'string' },
            text: { type: 'string' },
          },
          required: ['id', 'kind', 'title', 'text'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: value.text }]
        },
      },
      async execute(args, exec) {
        const agent = requireRole(
          ctx,
          exec,
          ['research', 'custodian', ...EDITOR_PRESETS],
          'flow_keeper_add requires Researcher (research), Custodian Mode (custodian), or Codebase Editor presets (deep-scan-editor/wide-scan-editor)',
        )
        const workspace = agentWorkspace(agent)
        const record = await addKeeperRecord({ ...args, workspace }, { source: activePreset(ctx, agent) ?? 'tool' })
        return {
          id: record.id,
          kind: record.kind,
          title: record.title,
          text: `flow_keeper_add: saved ${record.id} [${record.kind}] "${record.title}" (${record.summary.length} chars)`,
        }
      },
    },
    {
      name: 'flow_keeper_search',
      description:
        'Search compact Keeper records saved by the Keeper Agent (Custodian Mode), Researcher and Codebase Editors (decisions, summaries, handoffs, rule references, graph-index snapshots, sourced research). Read-only; available to every primary role.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Case-insensitive text filter.' },
          kind: { type: 'string', description: 'Optional record kind filter.' },
          tag: { type: 'string', description: 'Optional exact tag filter.' },
          limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Maximum records (default 20, max 50).' },
        },
        required: [],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            text: { type: 'string' },
            total: { type: 'integer' },
            returned: { type: 'integer' },
            itemsJson: { type: 'string' },
          },
          required: ['text', 'total', 'returned', 'itemsJson'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: value.text }]
        },
      },
      async execute(args, exec) {
        callerAgent(exec)
        const result = await searchKeeperRecords(args ?? {})
        const text = result.items.length === 0
          ? 'No Keeper records matched.'
          : boundedText(result.items.map((record) => `${record.id} [${record.kind}] ${record.title}: ${record.summary.replace(/\s+/gu, ' ').slice(0, 300)}`).join('\n'))
        return { text, total: result.total, returned: result.returned, itemsJson: JSON.stringify(result.items) }
      },
    },
    {
      name: 'flow_keeper_get',
      description: 'Read one compact record by id from the internal Keeper Agent memory store. Read-only; available to every primary role.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Keeper record id returned by flow_keeper_search.' },
        },
        required: ['id'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            found: { type: 'boolean' },
            text: { type: 'string' },
            recordJson: { type: 'string' },
          },
          required: ['found', 'text', 'recordJson'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: value.text }]
        },
      },
      async execute(args, exec) {
        callerAgent(exec)
        const id = safeString(args?.id, 'id', 200, true)
        const record = await getKeeperRecord(id)
        if (!record) return { found: false, text: `Keeper record ${id} not found.`, recordJson: 'null' }
        const text = boundedText(
          `flow_keeper_get(${record.id}): [${record.kind}] ${record.title}\n${record.summary}\n` +
            `tags: ${record.tags.join(', ') || 'none'}\nrefs: ${record.refs.join(', ') || 'none'}\ncreated: ${record.createdAt}`,
        )
        return { found: true, text, recordJson: JSON.stringify(record) }
      },
    },
  ]
}

export function apply(ctx) {
  const definitions = createToolDefinitions(ctx)
  for (const definition of definitions) {
    ctx.effect(() => ctx.tools.register(definition), `${name}: tool ${definition.name}`)
  }
  if (ctx.tools && typeof ctx.tools.guard === 'function') {
    ctx.effect(
      () => ctx.tools.guard((exec) => flowToolRefusal(ctx, exec?.name, exec?.agent)),
      `${name}: Flow Graph role guard`,
    )
  }
  if (ctx.systemPrompt && typeof ctx.systemPrompt.section === 'function') {
    ctx.effect(() => ctx.systemPrompt.section({
      name: 'kentaur-flow:native-code-graph',
      order: 940,
      interpolate: false,
      text:
        '## NATIVE KENTAUR FLOW CODE GRAPH & RECORD MEMORY\n' +
        'Use the native token-saving tools before reading large files: `flow_graph_status`, `flow_graph_query`, `flow_graph_node`, `flow_graph_neighbors`, `flow_graph_path`, `flow_graph_summary`, and `flow_memory_brief`. ' +
        'Only a Codebase Editor preset (`deep-scan-editor` or `wide-scan-editor`) may run `flow_graph_index` to build or refresh the local graph; the index lives under the Host DSH state directory, requires no external runtime or API key, and never writes project files. ' +
        'Researcher (`research`), Keeper Agent (`custodian`) and either Editor (`deep-scan-editor`/`wide-scan-editor`) can save compact decisions/summaries/handoffs/sourced research with `flow_keeper_add`; every primary role can read them with `flow_keeper_search`/`flow_keeper_get`. ' +
        'The graph and records are compact navigation aids: source files remain authoritative, report stale/missing indexes honestly, and never claim a check you did not run.',
    }), `${name}: native code-graph prompt`)
  }
  try {
    const logging = typeof ctx.get === 'function' ? ctx.get('logging') : undefined
    const line = `[${name}] registered ${definitions.length} tools (${definitions.map((definition) => definition.name).join(', ')})`
    if (logging && typeof logging.log === 'function') logging.log(line)
    else console.log(line)
  } catch {
    // Logging must never break registration.
  }
}
