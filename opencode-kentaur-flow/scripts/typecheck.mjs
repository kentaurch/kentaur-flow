#!/usr/bin/env node
import { fileURLToPath } from 'node:url'
import { typecheckProject } from './check-source.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const result = await typecheckProject(ROOT, { dirs: ['src', 'scripts', 'test'] })
for (const problem of result.problems) console.error(`TYPECHECK FAIL  ${problem}`)
console.log(`opencode-kentaur-flow typecheck: ${result.files} files, ${result.importsChecked} imports, ${result.problems.length} problem(s)`)
if (result.problems.length > 0) process.exitCode = 1
