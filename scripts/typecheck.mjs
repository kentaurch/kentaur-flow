#!/usr/bin/env node
import { fileURLToPath } from 'node:url'
import { typecheckProject } from '../opencode-kentaur-flow/scripts/check-source.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const result = await typecheckProject(ROOT, {
  dirs: ['plugin', 'session-bridge', 'flow-graph', 'bin', 'scripts', 'test', 'opencode-kentaur-flow/src', 'opencode-kentaur-flow/scripts', 'opencode-kentaur-flow/test'],
})
for (const problem of result.problems) console.error(`TYPECHECK FAIL  ${problem}`)
console.log(`dsh-kentaur-flow typecheck: ${result.files} files, ${result.importsChecked} imports, ${result.problems.length} problem(s)`)
if (result.problems.length > 0) process.exitCode = 1
