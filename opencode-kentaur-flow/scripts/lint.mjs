#!/usr/bin/env node
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { lintProject } from './check-source.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const result = await lintProject(ROOT, { dirs: ['src', 'scripts', 'test'] })
for (const problem of result.problems) console.error(`LINT FAIL  ${problem}`)
console.log(`opencode-kentaur-flow lint: ${result.files} files checked, ${result.problems.length} problem(s)`)
if (result.problems.length > 0) process.exitCode = 1
