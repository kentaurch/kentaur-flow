#!/usr/bin/env node
/**
 * Reproducible local micro-benchmark for the native Flow Graph/Keeper engine.
 *
 * Usage:
 *   node scripts/benchmark-flow-graph.mjs [--workspace /path/to/code] [--json]
 *
 * With no --workspace it builds a deterministic temporary fixture (120 files,
 * 10 functions each). Results are local measurements only; they are not a
 * cross-host or cross-model benchmark and must not be presented as one.
 */

import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { performance } from 'node:perf_hooks'

import {
  graphStatus,
  indexWorkspace,
  memoryBrief,
  queryGraph,
  setDataRoot,
} from '../opencode-kentaur-flow/src/engine.js'

async function buildFixture(root) {
  const src = path.join(root, 'src')
  await fs.mkdir(src, { recursive: true })
  let bytes = 0
  for (let i = 0; i < 120; i += 1) {
    const lines = [`// generated fixture module ${i}`]
    for (let f = 0; f < 10; f += 1) {
      const prev = f === 0 ? '' : ` + fn${i}_${f - 1}()`
      lines.push(`export function fn${i}_${f}(value) { return value${prev} }`)
    }
    const text = `${lines.join('\n')}\n`
    bytes += Buffer.byteLength(text)
    await fs.writeFile(path.join(src, `module-${String(i).padStart(3, '0')}.js`), text)
  }
  return bytes
}

async function walkBytes(dir) {
  let total = 0
  let files = 0
  const entries = await fs.readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      const sub = await walkBytes(full)
      total += sub.bytes
      files += sub.files
    } else if (entry.isFile() && /\.(?:js|mjs|cjs|ts|py|md|json|ya?ml|css|sql)$/u.test(entry.name)) {
      total += (await fs.stat(full)).size
      files += 1
    }
  }
  return { bytes: total, files }
}

function time(fn) {
  return (async () => {
    const start = performance.now()
    const value = await fn()
    return { ms: Number((performance.now() - start).toFixed(2)), value }
  })()
}

async function main() {
  const args = process.argv.slice(2)
  const json = args.includes('--json')
  const wsIndex = args.indexOf('--workspace')
  let workspace = wsIndex >= 0 ? path.resolve(args[wsIndex + 1] ?? '') : ''
  let tempRoot = ''
  const dataRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'kentaur-bench-data-'))
  try {
    if (!workspace) {
      tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'kentaur-bench-fixture-'))
      await buildFixture(tempRoot)
      workspace = tempRoot
    }
    setDataRoot(dataRoot)
    const sourceBytes = await walkBytes(workspace)
    const indexed = await time(() => indexWorkspace(workspace))
    const status = await time(() => graphStatus(workspace, { checkFreshness: true }))
    const query = await time(() => {
      const first = indexed.value.model.nodeList.find((node) => node.kind === 'function')
      return queryGraph(indexed.value.model, { query: first?.name ?? 'main', kind: 'function' })
    })
    const brief = await time(() => memoryBrief(workspace, { maxChars: 4000 }))
    const briefChars = brief.value.text.length
    const result = {
      benchmark: 'kentaur-flow-native-flow-graph',
      kind: 'local micro-benchmark (not cross-host/model)',
      recordedAt: new Date().toISOString(),
      node: process.version,
      platform: `${process.platform}-${process.arch}`,
      workspace: workspace === tempRoot ? 'deterministic-temp-fixture (120 js files)' : 'user-provided workspace',
      sourceFiles: sourceBytes.files,
      sourceBytes: sourceBytes.bytes,
      indexMs: indexed.ms,
      statusMs: status.ms,
      queryMs: query.ms,
      memoryBriefMs: brief.ms,
      memoryBriefChars: briefChars,
      briefToSourceRatio: Number((briefChars / Math.max(1, sourceBytes.bytes)).toFixed(4)),
      graphStats: indexed.value.stats,
      fresh: status.value.fresh,
      topQuery: query.value.items[0]?.name ?? null,
      notes: [
        'Measured locally with scripts/benchmark-flow-graph.mjs on this machine only.',
        'No comparison against other harnesses/models was run; external benchmark claims are NOT VERIFIED.',
      ],
    }
    if (json) {
      console.log(JSON.stringify(result, null, 2))
    } else {
      console.log('# Kentaur Flow native graph benchmark (local measurement)')
      console.log('')
      console.log(`- Recorded: ${result.recordedAt}`)
      console.log(`- Environment: Node ${result.node}, ${result.platform}`)
      console.log(`- Workspace: ${result.workspace} (${result.sourceFiles} files, ${result.sourceBytes} bytes)`)
      console.log(`- Index: ${result.indexMs} ms (${result.graphStats.files} files, ${result.graphStats.symbols} symbols, ${result.graphStats.edges} edges)`)
      console.log(`- Freshness check: ${result.statusMs} ms (fresh=${result.fresh})`)
      console.log(`- Query: ${result.queryMs} ms (top=${result.topQuery ?? 'none'})`)
      console.log(`- Memory brief: ${result.memoryBriefMs} ms, ${result.memoryBriefChars} chars (${(result.briefToSourceRatio * 100).toFixed(2)}% of source bytes)`)
      console.log('')
      console.log('Local micro-benchmark only; cross-harness/model performance is NOT VERIFIED.')
    }
  } finally {
    await fs.rm(dataRoot, { recursive: true, force: true }).catch(() => {})
    if (tempRoot) await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => {})
  }
}

await main()
