#!/usr/bin/env node
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { installHarnessPackage } from '../../harness-runtime/install.mjs'

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
await installHarnessPackage({
  packageDir,
  packageName: "openclaw-kentaur-flow",
  harness: "OpenClaw",
  skillSubdir: ".openclaw/skills",
})
