#!/usr/bin/env node
/**
 * Refresh tiered model-policy evidence and optionally seed owner-configured
 * per-model budgets. Never changes the allowlist or policy automatically.
 *
 * Usage:
 *   node scripts/model-policy-refresh.mjs [--network] [--catalog <json>]
 *   node scripts/model-policy-refresh.mjs --set-budget opencode-go/deepseek-v4.1-flash=100
 *   node scripts/model-policy-refresh.mjs --set-budget opencode-go/hy4-flash=100 --source owner-configured
 */

import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { loadModelRoutingPolicy } from '../session-bridge/model-policy.js'
import { refreshModelDiscovery } from '../session-bridge/model-discovery.js'
import { modelBudgetStatus, setModelBudgetEntry } from '../session-bridge/model-budget.js'

function parseArgs(argv) {
  const out = { network: false, catalogPath: null, budgets: [], source: 'owner-configured' }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--network') out.network = true
    else if (arg === '--catalog') out.catalogPath = argv[++i] ?? null
    else if (arg === '--set-budget') out.budgets.push(argv[++i] ?? '')
    else if (arg === '--source') out.source = argv[++i] ?? out.source
    else if (arg === '--help' || arg === '-h') out.help = true
    else throw new Error(`unknown argument: ${arg}`)
  }
  return out
}

const args = parseArgs(process.argv.slice(2))
if (args.help) {
  console.log('Usage: node scripts/model-policy-refresh.mjs [--network] [--catalog <json>] [--set-budget provider/model=usd] [--source owner-configured]')
  process.exit(0)
}

const policy = loadModelRoutingPolicy()
for (const spec of args.budgets) {
  const match = /^([^/=]+)\/([^=]+)=(\d+(?:\.\d+)?)(?:,(\d+(?:\.\d+)?))?$/.exec(spec)
  if (!match) throw new Error(`invalid --set-budget value ${JSON.stringify(spec)}; expected provider/model=remainingUsd[,totalUsd]`)
  const [, provider, model, remaining, total] = match
  const entry = setModelBudgetEntry(provider, model, {
    remainingUsd: Number(remaining),
    totalUsd: total === undefined ? Number(remaining) : Number(total),
    source: args.source,
    note: `Configured via scripts/model-policy-refresh.mjs (${args.source}); verify with provider API/CLI or dashboard when available.`,
  })
  console.log(`budget set: ${entry.provider}/${entry.model} remaining=$${entry.remainingUsd} total=$${entry.totalUsd ?? 'n/a'} source=${entry.source}`)
}

let catalog = null
if (args.catalogPath) {
  catalog = JSON.parse(await readFile(path.resolve(args.catalogPath), 'utf8'))
}
const result = await refreshModelDiscovery({ catalog, network: args.network, policy })
console.log(`discovery snapshot: ${result.snapshotPath}`)
console.log(`discovery proposals: ${result.proposalsPath}`)
console.log(`observed=${result.snapshot.observedModels.length} freeCandidates=${result.proposals.addFreeModels.length} budgetWarnings=${result.proposals.budgetWarnings.length} network=${args.network}`)
for (const entry of policy.allowlist) {
  if (entry.billingClass === 'free' || entry.tier === 'free') continue
  const status = modelBudgetStatus(entry.provider, entry.model, { policy })
  console.log(`budget ` + `${entry.provider}/${entry.model}: status=${status.status} remaining=${status.remainingUsd === null ? 'n/a' : `$${status.remainingUsd}`} source=${status.source ?? 'none'}`)
}
