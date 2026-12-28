import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'

import {
  FLOW_GRAPH_LIMITS,
  addKeeperRecord,
  dataRoot,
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
  setDataRoot,
  shortestGraphPath,
  summarizeGraph,
} from '../src/engine.js'

let root
let previousGraphDir
let previousKeeperDir
let previousRecordsDir
let previousDataDir
let previousRulebookDir
let previousQaDir

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'opencode-kentaur-flow-graph-test-'))
  previousGraphDir = process.env.KENTAUR_FLOW_GRAPH_DIR
  previousKeeperDir = process.env.KENTAUR_FLOW_KEEPER_DIR
  previousRecordsDir = process.env.KENTAUR_FLOW_RECORDS_DIR
  previousDataDir = process.env.KENTAUR_FLOW_DATA_DIR
  previousRulebookDir = process.env.KENTAUR_FLOW_RULEBOOK_DIR
  previousQaDir = process.env.KENTAUR_FLOW_QA_EVIDENCE_DIR
  setDataRoot(null)
  process.env.KENTAUR_FLOW_GRAPH_DIR = path.join(root, 'graph-state')
  process.env.KENTAUR_FLOW_KEEPER_DIR = path.join(root, 'keeper-state')
  delete process.env.KENTAUR_FLOW_RECORDS_DIR
  delete process.env.KENTAUR_FLOW_DATA_DIR
  delete process.env.KENTAUR_FLOW_RULEBOOK_DIR
  delete process.env.KENTAUR_FLOW_QA_EVIDENCE_DIR
})

afterEach(async () => {
  restore('KENTAUR_FLOW_GRAPH_DIR', previousGraphDir)
  restore('KENTAUR_FLOW_KEEPER_DIR', previousKeeperDir)
  restore('KENTAUR_FLOW_RECORDS_DIR', previousRecordsDir)
  restore('KENTAUR_FLOW_DATA_DIR', previousDataDir)
  restore('KENTAUR_FLOW_RULEBOOK_DIR', previousRulebookDir)
  restore('KENTAUR_FLOW_QA_EVIDENCE_DIR', previousQaDir)
  setDataRoot(null)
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
    const research = await addKeeperRecord({ kind: 'research', title: 'Permission docs', summary: 'Only Researcher may use web tools.', refs: ['https://opencode.ai/docs/'] })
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
    assert.equal(recent.items[0].source, undefined)
    assert.ok((await searchKeeperRecords({ tag: 'keeper-agent' })).total >= 1)
    const brief = await memoryBrief(ws, { maxChars: 1500 })
    assert.equal(brief.graphIndexed, true)
    assert.equal(brief.graphFresh, true)
    assert.ok(brief.chars <= 1500)
    assert.match(brief.text, /KENTAUR FLOW MEMORY BRIEF/)
    assert.ok(brief.estimatedTokens > 0)
    assert.equal(indexed.stats.files > 0, true)
  })

  it('resolves the default OpenCode data root from XDG_DATA_HOME', async () => {
    setDataRoot(null)
    const oldGraph = process.env.KENTAUR_FLOW_GRAPH_DIR
    const oldKeeper = process.env.KENTAUR_FLOW_KEEPER_DIR
    const oldRecords = process.env.KENTAUR_FLOW_RECORDS_DIR
    const oldData = process.env.KENTAUR_FLOW_DATA_DIR
    const oldXdg = process.env.XDG_DATA_HOME
    try {
      delete process.env.KENTAUR_FLOW_GRAPH_DIR
      delete process.env.KENTAUR_FLOW_KEEPER_DIR
      delete process.env.KENTAUR_FLOW_RECORDS_DIR
      delete process.env.KENTAUR_FLOW_DATA_DIR
      process.env.XDG_DATA_HOME = path.join(root, 'xdg-data')
      assert.equal(dataRoot(), path.join(root, 'xdg-data', 'opencode', 'kentaur-flow'))
      assert.equal(keeperFilePath(), path.join(root, 'xdg-data', 'opencode', 'kentaur-flow', 'flow-keeper', 'keeper.json'))
    } finally {
      if (oldGraph !== undefined) process.env.KENTAUR_FLOW_GRAPH_DIR = oldGraph
      if (oldKeeper !== undefined) process.env.KENTAUR_FLOW_KEEPER_DIR = oldKeeper
      if (oldRecords !== undefined) process.env.KENTAUR_FLOW_RECORDS_DIR = oldRecords
      if (oldData !== undefined) process.env.KENTAUR_FLOW_DATA_DIR = oldData
      if (oldXdg !== undefined) process.env.XDG_DATA_HOME = oldXdg
      else delete process.env.XDG_DATA_HOME
    }
  })
})
