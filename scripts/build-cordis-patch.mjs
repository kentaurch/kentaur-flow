#!/usr/bin/env node
/**
 * Build cordis.patch.yml from cordis.patch.template.yml and prompts/*.md.
 *
 * Role prompts live as plain Markdown files under prompts/ so they are easy to
 * review, lint and diff; the generated YAML keeps the static DSH bundle format.
 * `--check` fails when cordis.patch.yml is stale.
 */

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
export const TEMPLATE_PATH = path.join(ROOT, 'cordis.patch.template.yml')
export const PROMPTS_DIR = path.join(ROOT, 'prompts')
export const PATCH_PATH = path.join(ROOT, 'cordis.patch.yml')
const PLACEHOLDER_RE = /^(\s*)\{\{PROMPT:([a-z0-9-]+)\}\}\s*$/

export async function renderCordisPatch({ templatePath = TEMPLATE_PATH, promptsDir = PROMPTS_DIR } = {}) {
  const template = await fs.readFile(templatePath, 'utf8')
  const cache = new Map()
  const lines = template.split('\n')
  const out = []
  for (const line of lines) {
    const match = PLACEHOLDER_RE.exec(line)
    if (!match) {
      out.push(line)
      continue
    }
    const indent = match[1]
    const name = match[2]
    if (!cache.has(name)) {
      const prompt = await fs.readFile(path.join(promptsDir, `${name}.md`), 'utf8')
      cache.set(name, prompt.replace(/\n+$/u, '').split('\n'))
    }
    for (const promptLine of cache.get(name)) {
      out.push(promptLine === '' ? '' : `${indent}${promptLine}`)
    }
  }
  return out.join('\n')
}

export async function checkCordisPatch({ templatePath = TEMPLATE_PATH, promptsDir = PROMPTS_DIR, patchPath = PATCH_PATH } = {}) {
  const expected = await renderCordisPatch({ templatePath, promptsDir })
  let actual = ''
  try {
    actual = await fs.readFile(patchPath, 'utf8')
  } catch {
    return { ok: false, reason: 'cordis.patch.yml is missing' }
  }
  if (actual !== expected) {
    return { ok: false, reason: 'cordis.patch.yml is out of date with cordis.patch.template.yml/prompts (run node scripts/build-cordis-patch.mjs)' }
  }
  return { ok: true, reason: null }
}

async function main() {
  if (process.argv.includes('--check')) {
    const result = await checkCordisPatch()
    if (!result.ok) {
      console.error(result.reason)
      process.exitCode = 1
      return
    }
    console.log('cordis.patch.yml matches template and prompts')
    return
  }
  const text = await renderCordisPatch()
  await fs.writeFile(PATCH_PATH, text, 'utf8')
  console.log(`built cordis.patch.yml (${Buffer.byteLength(text)} bytes)`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}
