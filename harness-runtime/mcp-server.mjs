#!/usr/bin/env node
/**
 * Shared dependency-free MCP stdio server for Kentaur Flow harness packages.
 *
 * It exposes the shared native Flow Graph/Keeper/rulebook engine to MCP-capable
 * GUI/CLI harnesses (OpenHands, OpenHarness, Goose, Hermes Agent, OpenClaw,
 * Cline) using newline-delimited JSON-RPC 2.0 on stdin/stdout. Diagnostics go
 * to stderr only. Writes are restricted to the configured Keeper store and,
 * under Custodian Mode, the project-local `.kentaur-flow/keeper/` Markdown
 * knowledge base.
 */

import path from 'node:path'
import process from 'node:process'
import readline from 'node:readline'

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
} from '../opencode-kentaur-flow/src/engine.js'
import { readRulebook, searchRulebook } from '../opencode-kentaur-flow/src/rulebook.js'

const SERVER_PROTOCOL = '2025-06-18'
const MAX_TEXT = 32000
const EDITOR_PRESETS = ['deep-scan-editor', 'wide-scan-editor']
const KEEPER_WRITE_PRESETS = ['research', 'custodian', 'deep-scan-editor', 'wide-scan-editor']

function clip(text, max = MAX_TEXT) {
  const value = typeof text === 'string' ? text : String(text ?? '')
  if (value.length <= max) return value
  return `${value.slice(0, Math.max(0, max - 64))}\n...[truncated ${value.length - max} characters]`
}

function parseArgs(argv) {
  const out = { workspace: '', dataDir: '', role: '' }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--workspace' && argv[i + 1]) { out.workspace = argv[++i]; continue }
    if (arg === '--data-dir' && argv[i + 1]) { out.dataDir = argv[++i]; continue }
    if (arg === '--role' && argv[i + 1]) { out.role = argv[++i]; continue }
  }
  return out
}

function roleName(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (normalized === 'kentaur-keeper') return 'custodian'
  if (normalized === 'kentaur-researcher') return 'research'
  if (normalized === 'kentaur-deep-scan-editor') return 'deep-scan-editor'
  if (normalized === 'kentaur-wide-scan-editor') return 'wide-scan-editor'
  return normalized
}

function toolDefinitions() {
  return [
    {
      name: 'kentaur_flow_graph_status',
      description: 'Read-only: report native Flow Graph index freshness/counts for the configured workspace.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
      name: 'kentaur_flow_graph_index',
      description: 'Editor roles only: build/refresh the native Flow Graph for the configured workspace.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
      name: 'kentaur_flow_graph_query',
      description: 'Read-only: search symbols/files/config/doc sections in the indexed Flow Graph.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          kind: { type: 'string' },
          path: { type: 'string' },
          limit: { type: 'integer', minimum: 1, maximum: 50 },
        },
        required: ['query'],
        additionalProperties: false,
      },
    },
    {
      name: 'kentaur_flow_graph_node',
      description: 'Read-only: return one Flow Graph node with bounded neighbor previews.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' }, path: { type: 'string' }, name: { type: 'string' } },
        additionalProperties: false,
      },
    },
    {
      name: 'kentaur_flow_graph_neighbors',
      description: 'Read-only: bounded imports/calls/references/contains/inheritance edges for a node.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' }, direction: { type: 'string', enum: ['in', 'out', 'both'] }, limit: { type: 'integer' } },
        required: ['id'],
        additionalProperties: false,
      },
    },
    {
      name: 'kentaur_flow_graph_path',
      description: 'Read-only: shortest directed relationship path between two Flow Graph nodes.',
      inputSchema: {
        type: 'object',
        properties: { from: { type: 'string' }, to: { type: 'string' }, maxDepth: { type: 'integer', minimum: 1, maximum: 12 } },
        required: ['from', 'to'],
        additionalProperties: false,
      },
    },
    {
      name: 'kentaur_flow_graph_summary',
      description: 'Read-only: character-budgeted architecture summary of the Flow Graph.',
      inputSchema: { type: 'object', properties: { maxChars: { type: 'integer', minimum: 200, maximum: 12000 } }, additionalProperties: false },
    },
    {
      name: 'kentaur_flow_memory_brief',
      description: 'Read-only: compact graph summary plus recent Keeper records.',
      inputSchema: { type: 'object', properties: { maxChars: { type: 'integer', minimum: 200, maximum: 12000 } }, additionalProperties: false },
    },
    {
      name: 'kentaur_flow_keeper_add',
      description: 'Save one redacted Keeper record (decision, rule-ref, summary, handoff, graph-index, note, research). Keeper Agent writes project Markdown under .kentaur-flow/keeper/.',
      inputSchema: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['decision', 'rule-ref', 'summary', 'handoff', 'graph-index', 'note', 'research'] },
          title: { type: 'string' },
          summary: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } },
          refs: { type: 'array', items: { type: 'string' } },
        },
        required: ['title', 'summary'],
        additionalProperties: false,
      },
    },
    {
      name: 'kentaur_flow_keeper_search',
      description: 'Read-only: search compact Keeper records.',
      inputSchema: {
        type: 'object',
        properties: { query: { type: 'string' }, kind: { type: 'string' }, tag: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 50 } },
        additionalProperties: false,
      },
    },
    {
      name: 'kentaur_flow_keeper_get',
      description: 'Read-only: fetch one Keeper record by id.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
    },
    {
      name: 'kentaur_flow_rulebook_read',
      description: 'Read-only: read the universal Taste or Agent Rules rulebook.',
      inputSchema: { type: 'object', properties: { file: { type: 'string', enum: ['taste', 'agent-rules'] } }, required: ['file'], additionalProperties: false },
    },
    {
      name: 'kentaur_flow_rulebook_search',
      description: 'Read-only: search the universal Taste / Agent Rules rulebook.',
      inputSchema: { type: 'object', properties: { query: { type: 'string' }, file: { type: 'string', enum: ['taste', 'agent-rules'] } }, required: ['query'], additionalProperties: false },
    },
  ]
}

function makeContext(meta, argv, env) {
  const parsed = parseArgs(argv)
  const workspace = path.resolve(parsed.workspace || env.KENTAUR_FLOW_WORKSPACE || process.cwd())
  const role = roleName(parsed.role || env.KENTAUR_FLOW_ROLE || 'custodian')
  const dataDir = parsed.dataDir || env.KENTAUR_FLOW_DATA_DIR || ''
  if (dataDir) process.env.KENTAUR_FLOW_DATA_DIR = path.resolve(dataDir)
  return { ...meta, workspace, role }
}

async function loadGraph(ctx) {
  const loaded = await loadWorkspaceGraph(ctx.workspace)
  if (!loaded?.model) throw new Error('Flow Graph is not indexed for this workspace; an Editor preset must run kentaur_flow_graph_index first')
  return loaded.model
}

async function callTool(name, args, ctx) {
  const input = args && typeof args === 'object' ? args : {}
  switch (name) {
    case 'kentaur_flow_graph_status':
      return graphStatus(ctx.workspace, { checkFreshness: true })
    case 'kentaur_flow_graph_index':
      if (!EDITOR_PRESETS.includes(ctx.role)) throw new Error(`kentaur_flow_graph_index is limited to Editor presets (${EDITOR_PRESETS.join(', ')}); active role: ${ctx.role}`)
      {
        const result = await indexWorkspace(ctx.workspace)
        const { model: _model, ...summary } = result
        return summary
      }
    case 'kentaur_flow_graph_query':
      return queryGraph(await loadGraph(ctx), input)
    case 'kentaur_flow_graph_node': {
      const result = getGraphNode(await loadGraph(ctx), input)
      if (!result) throw new Error('Flow Graph node not found')
      return result
    }
    case 'kentaur_flow_graph_neighbors': {
      const result = getGraphNeighbors(await loadGraph(ctx), input)
      if (!result) throw new Error('Flow Graph node not found')
      return result
    }
    case 'kentaur_flow_graph_path': {
      const result = shortestGraphPath(await loadGraph(ctx), input)
      return result
    }
    case 'kentaur_flow_graph_summary':
      return summarizeGraph(await loadGraph(ctx), input)
    case 'kentaur_flow_memory_brief':
      return memoryBrief(ctx.workspace, input)
    case 'kentaur_flow_keeper_add': {
      if (!KEEPER_WRITE_PRESETS.includes(ctx.role)) {
        throw new Error(`kentaur_flow_keeper_add is limited to ${KEEPER_WRITE_PRESETS.join(', ')}; active role: ${ctx.role}`)
      }
      const source = ctx.role === 'custodian' ? 'custodian' : ctx.role
      const record = await addKeeperRecord({ ...input, workspace: ctx.workspace }, { source })
      return {
        id: record.id,
        kind: record.kind,
        title: record.title,
        markdownFile: record.markdownFile ?? null,
        text: `saved ${record.id} [${record.kind}] "${record.title}"${record.markdownFile ? ` -> ${record.markdownFile}` : ''}`,
      }
    }
    case 'kentaur_flow_keeper_search':
      return searchKeeperRecords(input)
    case 'kentaur_flow_keeper_get': {
      const id = typeof input.id === 'string' ? input.id.trim() : ''
      if (!id) throw new Error('id must be a non-empty string')
      const record = await getKeeperRecord(id)
      if (!record) throw new Error(`Keeper record ${id} not found`)
      return record
    }
    case 'kentaur_flow_rulebook_read':
      return { file: input.file, text: await readRulebook(input.file) }
    case 'kentaur_flow_rulebook_search':
      return searchRulebook(input)
    default:
      throw new Error(`unknown tool ${name}`)
  }
}

function resultText(value) {
  if (typeof value === 'string') return value
  if (value && typeof value.text === 'string' && Object.keys(value).length <= 3) return value.text
  return JSON.stringify(value, null, 2)
}

export function createFlowMcpHandler(meta, { argv = process.argv.slice(2), env = process.env } = {}) {
  const ctx = makeContext(meta, argv, env)
  return async function handle(message) {
    if (!message || typeof message !== 'object' || message.jsonrpc !== '2.0') {
      return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }
    }
    const { id, method, params } = message
    const isNotification = id === undefined || id === null
    try {
      let result
      if (method === 'initialize') {
        result = {
          protocolVersion: typeof params?.protocolVersion === 'string' ? params.protocolVersion : SERVER_PROTOCOL,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: meta.packageName, version: meta.version, harness: meta.harness },
          instructions: 'Kentaur Flow MCP bridge: shared Flow Graph, Keeper and rulebook tools. Internet/web tools are not provided. Only Editor roles may index; only Keeper/Researcher/Editor roles may add Keeper records; Keeper Agent writes .kentaur-flow/keeper/ Markdown.',
        }
      } else if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
        return null
      } else if (method === 'ping') {
        result = {}
      } else if (method === 'tools/list') {
        result = { tools: toolDefinitions() }
      } else if (method === 'tools/call') {
        const name = params?.name
        const allowed = new Set(toolDefinitions().map((tool) => tool.name))
        if (!allowed.has(name)) throw new Error(`unknown tool ${JSON.stringify(name)}`)
        try {
          const value = await callTool(name, params?.arguments, ctx)
          result = { content: [{ type: 'text', text: clip(resultText(value)) }], isError: false }
        } catch (error) {
          result = { content: [{ type: 'text', text: clip(error instanceof Error ? error.message : String(error)) }], isError: true }
        }
      } else {
        return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${String(method)}` } }
      }
      if (isNotification) return null
      return { jsonrpc: '2.0', id, result }
    } catch (error) {
      if (isNotification) return null
      return { jsonrpc: '2.0', id, error: { code: -32603, message: error instanceof Error ? error.message : String(error) } }
    }
  }
}

export function runFlowMcpServer(meta) {
  const handle = createFlowMcpHandler(meta)
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity })
  rl.on('line', async (line) => {
    const trimmed = line.trim()
    if (!trimmed) return
    let response
    try {
      response = await handle(JSON.parse(trimmed))
    } catch {
      response = { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }
    }
    if (response) process.stdout.write(`${JSON.stringify(response)}\n`)
  })
  rl.on('close', () => { process.exitCode = 0 })
  process.on('uncaughtException', (error) => {
    process.stderr.write(`[${meta.packageName}] ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`)
  })
}
