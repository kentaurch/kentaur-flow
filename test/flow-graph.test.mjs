import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'

import {
  FLOW_GRAPH_TOOL_NAMES,
  apply,
  createToolDefinitions,
  flowToolRefusal,
} from '../flow-graph/index.js'
import {
  FLOW_GRAPH_LIMITS,
  addKeeperRecord,
  getGraphNeighbors,
  getGraphNode,
  getKeeperRecord,
  graphFilePath,
  graphStatus,
  indexWorkspace,
  keeperFilePath,
  loadWorkspaceGraph,
  memoryBrief,
  queryGraph,
  searchKeeperRecords,
  shortestGraphPath,
  summarizeGraph,
} from '../flow-graph/engine.js'

let root
let previousGraphDir
let previousKeeperDir
let previousRecordsDir
let previousDshHome

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'kentaur-flow-graph-test-'))
  previousGraphDir = process.env.DSH_FLOW_GRAPH_DIR
  previousKeeperDir = process.env.DSH_FLOW_KEEPER_DIR
  previousRecordsDir = process.env.DSH_FLOW_RECORDS_DIR
  previousDshHome = process.env.DSH_HOME
  process.env.DSH_FLOW_GRAPH_DIR = path.join(root, 'graph-state')
  process.env.DSH_FLOW_KEEPER_DIR = path.join(root, 'keeper-state')
  delete process.env.DSH_FLOW_RECORDS_DIR
  delete process.env.DSH_HOME
})

afterEach(async () => {
  restore('DSH_FLOW_GRAPH_DIR', previousGraphDir)
  restore('DSH_FLOW_KEEPER_DIR', previousKeeperDir)
  restore('DSH_FLOW_RECORDS_DIR', previousRecordsDir)
  restore('DSH_HOME', previousDshHome)
  await fs.rm(root, { recursive: true, force: true })
})

function restore(name, value) {
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
}

async function makeWorkspace() {
  const ws = path.join(root, 'project')
  await fs.mkdir(path.join(ws, 'src'), { recursive: true })
  await fs.mkdir(path.join(ws, 'docs'), { recursive: true })
  await fs.mkdir(path.join(ws, 'node_modules', 'ignored'), { recursive: true })
  await fs.mkdir(path.join(ws, '.git'), { recursive: true })
  await fs.writeFile(path.join(ws, 'src', 'math.js'), [
    'export function add(a, b) {',
    '  return a + b',
    '}',
    '',
    'export class Calculator {',
    '  sum(a, b) {',
    '    return add(a, b)',
    '  }',
    '}',
    '',
    'export const double = (x) => add(x, x)',
    '',
  ].join('\n'))
  await fs.writeFile(path.join(ws, 'src', 'app.js'), [
    "import { add, Calculator, double } from './math.js'",
    '',
    'export function main() {',
    '  const calc = new Calculator()',
    '  return calc.sum(add(1, 2), double(3))',
    '}',
    '',
  ].join('\n'))
  await fs.writeFile(path.join(ws, 'scripts', 'run.sh').replace('scripts', 'src'), [
    '#!/bin/sh',
    'greet() {',
    '  echo hello',
    '}',
    'source ./helpers.sh',
    '',
  ].join('\n').replace('./helpers.sh', './helpers.sh'))
  await fs.writeFile(path.join(ws, 'src', 'helpers.sh'), '#!/bin/sh\necho helper\n')
  await fs.writeFile(path.join(ws, 'docs', 'guide.md'), '# Guide\n\n## Setup\n\nUse `add` and `main`.\n')
  await fs.writeFile(path.join(ws, 'src', 'tool.py'), 'class Worker:\n    def run(self):\n        return helper()\n\ndef helper():\n    return 1\n')
  await fs.writeFile(path.join(ws, 'config.json'), JSON.stringify({ name: 'demo', entry: 'src/app.js' }, null, 2) + '\n')
  await fs.writeFile(path.join(ws, 'settings.yaml'), 'mode: local\nrecord:\n  enabled: true\n')
  await fs.writeFile(path.join(ws, 'src', 'worker.go'), 'package main\nfunc Start() { helper() }\nfunc helper() {}\n')
  await fs.writeFile(path.join(ws, 'src', 'lib.rs'), 'pub fn start() { helper(); }\nfn helper() {}\n')
  const envName = ['API', 'KEY'].join('_')
  const envValue = ['super', 'secret', 'value', 'that', 'must', 'not', 'be', 'indexed'].join('-')
  await fs.writeFile(path.join(ws, '.env'), `${envName}=${envValue}\n`)
  await fs.writeFile(path.join(ws, '.env.local'), 'tokenvalue=another\n')
  await fs.writeFile(path.join(ws, 'server.key'), 'not real key material\n')
  await fs.writeFile(path.join(ws, 'node_modules', 'ignored', 'index.js'), 'export function ignored() {}\n')
  await fs.writeFile(path.join(ws, '.git', 'config'), '[core]\n')
  await fs.writeFile(path.join(ws, 'src', 'binary.js'), Buffer.from([0, 1, 2, 3, 0, 255]))
  try {
    await fs.symlink(path.join(ws, 'src', 'app.js'), path.join(ws, 'src', 'link.js'))
  } catch {
    // Symlink creation may be unavailable on some platforms; ignore.
  }
  return ws
}

describe('native Flow Graph engine', () => {
  it('indexes supported source/config/doc files, ignores secrets/build dirs/symlinks and stores outside the workspace', async () => {
    const ws = await makeWorkspace()
    const result = await indexWorkspace(ws)
    assert.ok(result.stats.files >= 8)
    assert.ok(result.stats.symbols >= 10)
    assert.equal(result.stats.byLanguage.javascript >= 2, true)
    assert.equal(result.stats.byLanguage.python, 1)
    assert.equal(result.stats.byLanguage.shell >= 2, true)
    assert.equal(result.stats.byLanguage.markdown, 1)
    assert.equal(result.stats.byLanguage.json, 1)
    assert.equal(result.stats.byLanguage.yaml, 1)
    assert.equal(result.stats.byLanguage.go, 1)
    assert.equal(result.stats.byLanguage.rust, 1)
    assert.equal(result.delta.added.includes('.env'), false)
    assert.equal(result.delta.added.includes('.env.local'), false)
    assert.equal(result.delta.added.includes('server.key'), false)
    assert.equal(result.delta.added.some((file) => file.includes('node_modules')), false)
    assert.equal(result.delta.added.some((file) => file.startsWith('.git/')), false)
    assert.equal(result.delta.added.includes('src/link.js'), false)
    assert.equal(result.delta.added.includes('src/binary.js'), false)
    const graphFile = graphFilePath(await fs.realpath(ws))
    assert.equal(graphFile.startsWith(path.join(root, 'graph-state', 'workspaces')), true)
    assert.equal(graphFile.startsWith(ws), false)
    assert.equal((await fs.stat(graphFile)).mode & 0o777, 0o600)
    const stored = JSON.parse(await fs.readFile(graphFile, 'utf8'))
    assert.equal(stored.version, 1)
    assert.equal(stored.workspace, await fs.realpath(ws))
    assert.equal(stored.files['.env'], undefined)
  })

  it('extracts symbols, imports, references, calls, inheritance and traverses the graph', async () => {
    const ws = await makeWorkspace()
    await indexWorkspace(ws)
    const loaded = await loadWorkspaceGraph(ws)
    assert.ok(loaded.model)
    const add = queryGraph(loaded.model, { query: 'add', kind: 'function' }).items[0]
    const main = queryGraph(loaded.model, { query: 'main', kind: 'function' }).items[0]
    const calc = queryGraph(loaded.model, { query: 'Calculator', kind: 'class' }).items[0]
    const sum = queryGraph(loaded.model, { query: 'Calculator.sum', kind: 'method' }).items[0]
    assert.ok(add && main && calc && sum)
    assert.equal(add.exported, true)
    assert.equal(sum.path, 'src/math.js')
    const node = getGraphNode(loaded.model, { id: main.id })
    assert.ok(node)
    assert.ok(node.outgoing >= 1)
    assert.ok(node.neighbors.length >= 1)
    const neighbors = getGraphNeighbors(loaded.model, { id: main.id, direction: 'out' })
    assert.ok(neighbors.items.some((item) => item.kind === 'calls'))
    const pathResult = shortestGraphPath(loaded.model, { from: main.id, to: add.id })
    assert.equal(pathResult.found, true)
    assert.ok(pathResult.path.length >= 2)
    const imports = getGraphNeighbors(loaded.model, { id: 'file:src/app.js', kinds: ['imports'] })
    assert.equal(imports.items.some((item) => item.node.path === 'src/math.js'), true)
    const pyClass = queryGraph(loaded.model, { query: 'Worker', kind: 'class' }).items[0]
    assert.ok(pyClass)
    const workerMethod = queryGraph(loaded.model, { query: 'Worker.run', kind: 'method' }).items[0]
    assert.ok(workerMethod)
    const guideHeading = queryGraph(loaded.model, { query: 'Setup', kind: 'section' }).items[0]
    assert.ok(guideHeading)
    const configKey = queryGraph(loaded.model, { query: 'entry', kind: 'config' }).items[0]
    assert.ok(configKey)
    const summary = summarizeGraph(loaded.model, { maxChars: 1200 })
    assert.ok(summary.chars <= 1200)
    assert.match(summary.text, /FLOW GRAPH SUMMARY/)
    assert.ok(summary.estimatedTokens > 0)
    assert.ok(summary.chars <= 1200)
    const compactQuery = JSON.stringify(queryGraph(loaded.model, { query: 'Calculator', kind: 'class', limit: 5 }).items)
    assert.ok(compactQuery.length < 500)
  })

  it('incrementally refreshes changed, added and removed files and reports freshness', async () => {
    const ws = await makeWorkspace()
    const first = await indexWorkspace(ws)
    assert.equal(first.delta.added.length > 0, true)
    const second = await indexWorkspace(ws)
    assert.equal(second.delta.added.length, 0)
    assert.equal(second.delta.changed.length, 0)
    assert.equal(second.delta.removed.length, 0)
    assert.equal(second.delta.unchanged, first.stats.files)
    const initialStatus = await graphStatus(ws)
    assert.equal(initialStatus.indexed, true)
    assert.equal(initialStatus.fresh, true)
    const appPath = path.join(ws, 'src', 'app.js')
    const oldStat = await fs.stat(appPath)
    await fs.writeFile(appPath, "import { add } from './math.js'\nexport function main() { return add(2, 3) }\nexport function extra() { return main() }\n")
    const future = new Date(oldStat.mtimeMs + 5000)
    await fs.utimes(appPath, future, future)
    await fs.writeFile(path.join(ws, 'src', 'new.js'), 'export function brandNew() {}\n')
    await fs.rm(path.join(ws, 'src', 'tool.py'))
    const stale = await graphStatus(ws)
    assert.equal(stale.fresh, false)
    assert.deepEqual(stale.delta.changed, ['src/app.js'])
    assert.deepEqual(stale.delta.added, ['src/new.js'])
    assert.deepEqual(stale.delta.removed, ['src/tool.py'])
    const third = await indexWorkspace(ws)
    assert.deepEqual(third.delta.changed, ['src/app.js'])
    assert.deepEqual(third.delta.added, ['src/new.js'])
    assert.deepEqual(third.delta.removed, ['src/tool.py'])
    const loaded = await loadWorkspaceGraph(ws)
    assert.ok(queryGraph(loaded.model, { query: 'extra', kind: 'function' }).items.length === 1)
    assert.ok(queryGraph(loaded.model, { query: 'brandNew', kind: 'function' }).items.length === 1)
    assert.equal(queryGraph(loaded.model, { query: 'Worker', kind: 'class' }).items.length, 0)
    assert.equal((await graphStatus(ws)).fresh, true)
  })

  it('bounds file scanning and result sizes with caps', async () => {
    const ws = await makeWorkspace()
    const result = await indexWorkspace(ws, { maxFiles: 2 })
    assert.equal(result.truncated, true)
    assert.equal(result.stats.files, 2)
    assert.ok(result.warnings.some((warning) => warning.includes('file cap')))
    await indexWorkspace(ws)
    const loaded = await loadWorkspaceGraph(ws)
    const resultQuery = queryGraph(loaded.model, { query: 'a', limit: 2 })
    assert.equal(resultQuery.returned, 2)
    assert.ok(resultQuery.total >= 2)
    const summary = summarizeGraph(loaded.model, { maxChars: 220 })
    assert.ok(summary.chars <= 220)
    assert.equal(FLOW_GRAPH_LIMITS.MAX_QUERY_LIMIT, 50)
  })

  it('stores compact Keeper Agent memory, rejects secret shapes, trims old records and searches', async () => {
    const first = await addKeeperRecord({ kind: 'decision', title: 'Use native graph', summary: 'Query graph before reading whole files', tags: ['perf', 'graph'], refs: ['src/app.js:1'] })
    assert.match(first.id, /^keep-/)
    assert.equal((await searchKeeperRecords({ query: 'native' })).total, 1)
    assert.equal((await searchKeeperRecords({ kind: 'decision', tag: 'perf' })).total, 1)
    const research = await addKeeperRecord({ kind: 'research', title: 'Official docs', summary: 'Researcher findings with sources.', refs: ['https://example.com/docs'] })
    assert.equal(research.kind, 'research')
    assert.equal((await searchKeeperRecords({ kind: 'research' })).total, 1)
    const got = await getKeeperRecord(first.id)
    assert.equal(got.title, 'Use native graph')
    await assert.rejects(
      addKeeperRecord({ title: 'Bad', summary: ['api', '_key=', 'abcdefghijklmnopqrstuvwx'].join('') }),
      /secret-shaped/,
    )
    await assert.rejects(addKeeperRecord({ title: '', summary: 'x' }), /title/)
    const keeperFile = keeperFilePath()
    assert.equal((await fs.stat(keeperFile)).mode & 0o777, 0o600)
    const ws = await makeWorkspace()
    const indexed = await indexWorkspace(ws)
    const recent = await searchKeeperRecords({ kind: 'graph-index' })
    assert.equal(recent.total, 1)
    assert.match(recent.items[0].summary, /FLOW GRAPH SUMMARY/)
    assert.ok((await searchKeeperRecords({ tag: 'keeper-agent' })).total >= 1)
    const brief = await memoryBrief(ws, { maxChars: 1500 })
    assert.equal(brief.graphIndexed, true)
    assert.equal(brief.graphFresh, true)
    assert.ok(brief.chars <= 1500)
    assert.match(brief.text, /KENTAUR FLOW MEMORY BRIEF/)
    assert.ok(brief.estimatedTokens > 0)
    assert.equal(indexed.stats.files > 0, true)
  })
})

describe('Flow Graph Host plugin tools', () => {
  function makeFakeContext() {
    const registered = new Map()
    const guards = []
    const sections = []
    const agent = { id: 'sess-agent', session: { id: 'sess-agent', header: { cwd: null, agentPreset: 'evaluator' } }, ctx: { preset: 'evaluator' } }
    const ctx = {
      tools: {
        register(definition) {
          registered.set(definition.name, definition)
          return () => registered.delete(definition.name)
        },
        guard(fn) {
          guards.push(fn)
          return () => {}
        },
      },
      systemPrompt: {
        section(section) {
          sections.push(section)
          return () => {}
        },
      },
      effect(run) {
        run()
      },
      get(key) {
        if (key === 'agentPresets') return { composedPreset: (agentCtx) => agentCtx?.preset }
        if (key === 'logging') return { log() {} }
        return undefined
      },
    }
    return { ctx, registered, guards, sections, agent }
  }

  it('registers 11 tools, a compact prompt section, and guards User Tester calls', () => {
    const { ctx, registered, guards, sections, agent } = makeFakeContext()
    apply(ctx)
    assert.deepEqual([...registered.keys()].sort(), [...FLOW_GRAPH_TOOL_NAMES].sort())
    assert.equal(registered.size, 11)
    assert.equal(sections.length, 1)
    assert.match(sections[0].text, /NATIVE KENTAUR FLOW CODE GRAPH/)
    const fakeToolsCtx = { get: (key) => key === 'agentPresets' ? { composedPreset: (agentCtx) => agentCtx?.preset } : undefined }
    const tester = { ctx: { preset: 'user-tester' }, session: { id: 's-tester' } }
    assert.match(flowToolRefusal(fakeToolsCtx, 'flow_graph_query', tester), /User Tester/)
    assert.equal(flowToolRefusal(fakeToolsCtx, 'flow_graph_query', agent), undefined)
    assert.equal(guards.length, 1)
    assert.match(guards[0]({ name: 'flow_memory_brief', agent: tester }), /User Tester/)
  })

  it('enforces role permissions and returns compact outputs from tools', async () => {
    const ws = await makeWorkspace()
    const { ctx, registered, agent } = makeFakeContext()
    apply(ctx)
    const execFor = (preset) => ({ agent: { ...agent, ctx: { preset }, session: { id: `s-${preset}`, header: { cwd: ws, agentPreset: preset } } } })
    const readOnlyExec = execFor('evaluator')
    const deepExec = execFor('deep-scan-editor')
    const wideExec = execFor('wide-scan-editor')
    const legacyPtcExec = execFor('ptc')
    const standardExec = execFor('standard')
    const custodianExec = execFor('custodian')
    const internetExec = execFor('internet-mode')

    const missing = await registered.get('flow_graph_status').execute({}, readOnlyExec)
    assert.equal(missing.indexed, false)
    await assert.rejects(registered.get('flow_graph_index').execute({}, readOnlyExec), /Codebase Editor/)
    await assert.rejects(registered.get('flow_graph_index').execute({}, custodianExec), /Codebase Editor/)
    await assert.rejects(registered.get('flow_graph_index').execute({}, legacyPtcExec), /Codebase Editor/)
    await assert.rejects(registered.get('flow_graph_index').execute({}, standardExec), /Codebase Editor/)

    const indexed = await registered.get('flow_graph_index').execute({}, deepExec)
    assert.match(indexed.text, /flow_graph_index/)
    assert.equal(JSON.parse(indexed.statsJson).files >= 8, true)
    const indexedWide = await registered.get('flow_graph_index').execute({}, wideExec)
    assert.match(indexedWide.text, /flow_graph_index/)
    assert.equal(JSON.parse(indexedWide.statsJson).files >= 8, true)
    const query = await registered.get('flow_graph_query').execute({ query: 'main', kind: 'function' }, readOnlyExec)
    assert.equal(query.returned, 1)
    assert.match(query.text, /main/)
    const main = JSON.parse(query.itemsJson)[0]
    const node = await registered.get('flow_graph_node').execute({ id: main.id }, readOnlyExec)
    assert.equal(node.found, true)
    assert.match(node.text, /outgoing=/)
    const neighbors = await registered.get('flow_graph_neighbors').execute({ id: main.id }, readOnlyExec)
    assert.equal(neighbors.found, true)
    const addNode = JSON.parse((await registered.get('flow_graph_query').execute({ query: 'add', kind: 'function' }, readOnlyExec)).itemsJson)[0]
    const pathResult = await registered.get('flow_graph_path').execute({ from: main.id, to: addNode.id }, readOnlyExec)
    assert.equal(pathResult.found, true)
    const summary = await registered.get('flow_graph_summary').execute({ maxChars: 900 }, readOnlyExec)
    assert.ok(summary.chars <= 900)
    assert.deepEqual(Object.keys(summary).sort(), ['chars', 'estimatedTokens', 'text'])
    const status = await registered.get('flow_graph_status').execute({}, readOnlyExec)
    assert.equal(status.indexed, true)
    assert.equal(status.fresh, true)
    const brief = await registered.get('flow_memory_brief').execute({ maxChars: 1600 }, readOnlyExec)
    assert.equal(brief.graphIndexed, true)
    assert.equal(brief.records >= 1, true)

    await assert.rejects(
      registered.get('flow_keeper_add').execute({ title: 'Nope', summary: 'x' }, readOnlyExec),
      /Internet Mode|Custodian Mode/,
    )
    const added = await registered.get('flow_keeper_add').execute({ kind: 'decision', title: 'Custodian note', summary: 'Record compactly', tags: ['custodian'] }, custodianExec)
    assert.match(added.id, /^keep-/)
    const research = await registered.get('flow_keeper_add').execute({
      kind: 'research', title: 'Researcher note', summary: 'Sourced finding', tags: ['research'], refs: ['https://example.com'],
    }, internetExec)
    assert.equal(research.kind, 'research')
    const deepNote = await registered.get('flow_keeper_add').execute({
      kind: 'decision', title: 'Deep scan note', summary: 'Focused edit',
    }, deepExec)
    assert.match(deepNote.id, /^keep-/)
    const wideNote = await registered.get('flow_keeper_add').execute({
      kind: 'summary', title: 'Wide scan note', summary: 'Broad sweep',
    }, wideExec)
    assert.match(wideNote.id, /^keep-/)
    const keeperSearch = await registered.get('flow_keeper_search').execute({ query: 'Custodian note' }, readOnlyExec)
    assert.equal(keeperSearch.returned, 1)
    assert.equal((await registered.get('flow_keeper_search').execute({ kind: 'research' }, readOnlyExec)).returned, 1)
    const keeperGet = await registered.get('flow_keeper_get').execute({ id: added.id }, readOnlyExec)
    assert.equal(keeperGet.found, true)
    const definitions = createToolDefinitions(ctx)
    assert.equal(definitions.length, 11)
    for (const definition of definitions) {
      assert.equal(typeof definition.description, 'string')
      assert.equal(typeof definition.output.render, 'function')
    }
  })
})
