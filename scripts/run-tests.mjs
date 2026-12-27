#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const groups = ['test', 'session-bridge/test']
const files = []
for (const group of groups) {
  const dir = path.join(root, group)
  for (const name of (await fs.readdir(dir)).sort()) {
    if (name.endsWith('.test.mjs')) files.push(path.join(dir, name))
  }
}
const result = spawnSync(process.execPath, ['--test', ...files], { cwd: root, stdio: 'inherit' })
process.exit(result.status ?? 1)
