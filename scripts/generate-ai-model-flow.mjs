#!/usr/bin/env node
/**
 * Deterministic generator for Kentaur Flow documentation visuals:
 *   - transparent monochrome model routing flowcharts (light/dark)
 *   - transparent monochrome agent-role flowcharts (light/dark)
 *   - original role character SVGs (light/dark)
 *   - monochrome copies of official model/provider/harness logos
 *   - README model, role and provider sections
 *   - self-contained interactive dashboard (docs/interactive.html)
 *
 * Inputs:
 *   capabilities/model-routing.json
 *   capabilities/model-discovery-proposals.json
 *   capabilities/agent-roles.json
 *   capabilities/recommended-providers.json
 *   docs/assets/logos/models/registry.json (+ official source logos)
 *   docs/assets/logos/providers/source/*.svg
 *   scripts/interactive-dashboard.template.html
 *
 * Run with no args to write outputs. Run with --check to fail when stale.
 */

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { ROLE_CHARACTERS, renderRoleCharacterSvg, renderRoleCharacterInner } from './ai-character-art.mjs'
import { THEMES, escXml, buildStandaloneMonoSvg, buildInlineLogoSymbol, fileNameSlug, parseSvgDocument } from './ai-visuals-utils.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

const POLICY_PATH = path.join(ROOT, 'capabilities', 'model-routing.json')
const PROPOSALS_PATH = path.join(ROOT, 'capabilities', 'model-discovery-proposals.json')
const ROLES_PATH = path.join(ROOT, 'capabilities', 'agent-roles.json')
const PROVIDERS_PATH = path.join(ROOT, 'capabilities', 'recommended-providers.json')
const MODEL_REGISTRY_PATH = path.join(ROOT, 'docs', 'assets', 'logos', 'models', 'registry.json')
const MODEL_LOGO_DIR = path.join(ROOT, 'docs', 'assets', 'logos', 'models')
const HARNESS_LOGO_DIR = path.join(ROOT, 'docs', 'assets', 'logos')
const PROVIDER_SOURCE_DIR = path.join(ROOT, 'docs', 'assets', 'logos', 'providers', 'source')
const ROLE_ASSET_DIR = path.join(ROOT, 'docs', 'assets', 'roles')
const MODEL_MONO_DIR = path.join(ROOT, 'docs', 'assets', 'logos', 'mono', 'models')
const HARNESS_MONO_DIR = path.join(ROOT, 'docs', 'assets', 'logos', 'mono', 'harnesses')
const DIAGRAMS_DIR = path.join(ROOT, 'docs', 'assets', 'diagrams')
const MODEL_FLOW_LIGHT = path.join(DIAGRAMS_DIR, 'ai-model-routing-flow-light.svg')
const MODEL_FLOW_DARK = path.join(DIAGRAMS_DIR, 'ai-model-routing-flow-dark.svg')
const ROLE_FLOW_LIGHT = path.join(DIAGRAMS_DIR, 'ai-agent-roles-flow-light.svg')
const ROLE_FLOW_DARK = path.join(DIAGRAMS_DIR, 'ai-agent-roles-flow-dark.svg')
const DASHBOARD_TEMPLATE = path.join(ROOT, 'scripts', 'interactive-dashboard.template.html')
const DASHBOARD_PATH = path.join(ROOT, 'docs', 'interactive.html')
const README_PATH = path.join(ROOT, 'README.md')

const MODEL_MARKER_START = '<!-- AI-MODEL-FLOW:START -->'
const MODEL_MARKER_END = '<!-- AI-MODEL-FLOW:END -->'
const ROLE_MARKER_START = '<!-- AI-ROLE-FLOW:START -->'
const ROLE_MARKER_END = '<!-- AI-ROLE-FLOW:END -->'
const PROVIDER_MARKER_START = '<!-- AI-PROVIDER-DIRECTORY:START -->'
const PROVIDER_MARKER_END = '<!-- AI-PROVIDER-DIRECTORY:END -->'

const HARNESS_LOGOS = [
  { file: 'deepseek-harness.svg', label: 'DeepSeek Harness' },
  { file: 'opencode.svg', label: 'OpenCode' },
  { file: 'openhands.svg', label: 'OpenHands' },
  { file: 'openharness.svg', label: 'OpenHarness', staticOnly: true },
  { file: 'goose.svg', label: 'Goose' },
  { file: 'hermes-agent.svg', label: 'Hermes Agent' },
  { file: 'openclaw.svg', label: 'OpenClaw' },
  { file: 'cline.svg', label: 'Cline' },
  { file: 'kentaur-ai-studio.svg', label: 'Kentaur AI Studio' },
]

const FONT = 'Helvetica, Arial, sans-serif'

function rel(absPath) {
  return path.relative(ROOT, absPath).split(path.sep).join('/')
}

async function readJson(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'))
}

async function readText(file) {
  return fs.readFile(file, 'utf8')
}

function fmtPrice(value) {
  return Number(value).toFixed(3).replace(/0$/, '')
}

function xmlAttr(value) {
  return escXml(value)
}

function mdText(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function svgText(x, y, value, theme, {
  size = 12, weight = 400, fill = theme.ink, anchor = 'start', opacity = null, spacing = null,
} = {}) {
  return `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${xmlAttr(fill)}" text-anchor="${anchor}"${opacity !== null ? ` opacity="${opacity}"` : ''}${spacing ? ` letter-spacing="${spacing}"` : ''}>${escXml(value)}</text>`
}

function svgBox(x, y, w, h, theme, {
  stroke = theme.line, rx = 12, sw = 1.4, dash = '', fill = 'none', className = '',
} = {}) {
  const cls = className ? ` class="${className}"` : ''
  return `<rect${cls} x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`
}

function svgArrow(d, theme, {
  stroke = theme.muted, sw = 1.8, markerEnd = 'mf-arrow', markerStart = null, dash = '',
} = {}) {
  return `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ''}${markerStart ? ` marker-start="url(#${markerStart})"` : ''}${markerEnd ? ` marker-end="url(#${markerEnd})"` : ''}/>`
}

function svgLine(x1, y1, x2, y2, theme, { stroke = theme.subtle, sw = 1, dash = '' } = {}) {
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${sw}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`
}

function svgPill(x, y, w, h, label, theme, { size = 10.5, weight = 700 } = {}) {
  return `${svgBox(x, y, w, h, theme, { rx: h / 2, stroke: theme.faint, sw: 1.1 })}${svgText(x + w / 2, y + h / 2 + size * 0.36, label, theme, { size, weight, anchor: 'middle' })}`
}

function wrapText(value, maxChars) {
  const words = String(value ?? '').split(/\s+/).filter(Boolean)
  const lines = []
  let current = ''
  for (const word of words) {
    if (!current.length) current = word
    else if (`${current} ${word}`.length <= maxChars) current += ` ${word}`
    else { lines.push(current); current = word }
  }
  if (current) lines.push(current)
  return lines
}

function truncate(value, max) {
  const text = String(value ?? '')
  return text.length > max ? `${text.slice(0, Math.max(0, max - 3))}...` : text
}

function logoSlugForModel(file) {
  return `model-${fileNameSlug(file)}`
}

function logoKeyForModel(file) {
  return `model:${fileNameSlug(file)}`
}

function logoKeyForProvider(id) {
  return `provider:${id}`
}

function useLogo(symbols, key, x, y, w, h) {
  const symbol = symbols.get(key)
  if (!symbol) throw new Error(`missing inline logo symbol ${key}`)
  return `<use href="#${symbol.symbolId}" xlink:href="#${symbol.symbolId}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet"/>`
}

async function buildSymbolSet(logoSpecs, theme) {
  const symbols = new Map()
  const markups = []
  const sorted = [...logoSpecs.values()].sort((a, b) => a.key.localeCompare(b.key))
  for (const spec of sorted) {
    const raw = await fs.readFile(path.join(ROOT, spec.sourcePath), 'utf8')
    const built = buildInlineLogoSymbol(raw, { theme, slug: spec.slug, label: spec.label })
    symbols.set(spec.key, built)
    markups.push(built.symbol)
  }
  return { symbols, defs: markups.join('\n    ') }
}

function modelLogoSpecs({ policy, proposals, registry, providers }) {
  const specs = new Map()
  const add = (key, sourcePath, slug, label) => {
    if (!specs.has(key)) specs.set(key, { key, sourcePath, slug, label })
  }
  for (const entry of policy.allowlist) {
    const reg = registry.approvedModels[`${entry.provider}/${entry.model}`]
    if (!reg) throw new Error(`registry.approvedModels missing ${entry.provider}/${entry.model}`)
    add(logoKeyForModel(reg.logo), `docs/assets/logos/models/${reg.logo}`, logoSlugForModel(reg.logo), `${entry.name} logo`)
  }
  for (const vendor of policy.bannedVendors) {
    const reg = registry.blockedVendors[vendor.id]
    if (!reg) throw new Error(`registry.blockedVendors missing ${vendor.id}`)
    add(logoKeyForModel(reg.logo), `docs/assets/logos/models/${reg.logo}`, logoSlugForModel(reg.logo), `${vendor.label} logo`)
  }
  for (const proposal of proposals.addFreeModels ?? []) {
    const reg = registry.easternVendorLogos?.[proposal.easternVendor]
    if (!reg) throw new Error(`registry.easternVendorLogos missing ${proposal.easternVendor}`)
    add(logoKeyForModel(reg.logo), `docs/assets/logos/models/${reg.logo}`, logoSlugForModel(reg.logo), `${proposal.name || proposal.model} logo`)
  }
  for (const provider of providers.providers) {
    add(logoKeyForProvider(provider.id), provider.sourceLogo, `provider-${fileNameSlug(provider.id)}`, `${provider.name} logo`)
  }
  return specs
}

function providerCardStatus(provider) {
  if (provider.status === 'approved-route') return 'ALLOWLIST ROUTE'
  if (provider.status === 'approved-vendor') return 'APPROVED VENDOR'
  if (provider.status === 'pending') return 'PENDING APPROVAL'
  if (provider.status === 'discovery-source') return 'DISCOVERY SOURCE'
  return provider.group === 'named' ? 'OWNER-NAMED' : 'VETTED EASTERN'
}

/** Build the transparent monochrome model routing SVG for one theme. */
async function buildModelFlowSvg({ policy, proposals, registry, providers, logoSpecs, theme }) {
  const { symbols, defs } = await buildSymbolSet(logoSpecs, theme)
  const discovered = (proposals.addFreeModels ?? []).map((proposal) => {
    const reg = registry.easternVendorLogos?.[proposal.easternVendor]
    if (!reg) throw new Error(`registry.easternVendorLogos missing ${proposal.easternVendor}`)
    return { proposal, reg, symbolKey: logoKeyForModel(reg.logo) }
  })
  const approved = policy.allowlist.map((entry) => {
    const key = `${entry.provider}/${entry.model}`
    const reg = registry.approvedModels[key]
    if (!reg) throw new Error(`registry.approvedModels missing ${key}`)
    return { ...entry, key, reg, symbolKey: logoKeyForModel(reg.logo) }
  })
  const blocked = policy.bannedVendors.map((vendor) => {
    const reg = registry.blockedVendors[vendor.id]
    if (!reg) throw new Error(`registry.blockedVendors missing ${vendor.id}`)
    return { vendor, reg, symbolKey: logoKeyForModel(reg.logo) }
  })

  const discRows = Math.max(1, Math.ceil(discovered.length / 2))
  const discoveryInnerH = 342 + Math.max(0, discRows - 1) * 86
  const discoveryOuterH = discoveryInnerH + 92
  const discoveryTop = 1210
  const providerRows = Math.max(1, Math.ceil(providers.providers.length / 4))
  const providerPanelH = 204 + Math.max(0, providerRows - 1) * 106
  const providerPanelY = discoveryTop + discoveryOuterH + 26
  const footerLineY = providerPanelY + providerPanelH + 26
  const svgHeight = footerLineY + 92
  const W = 1440

  const parts = []
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${svgHeight}" viewBox="0 0 ${W} ${svgHeight}" role="img" aria-labelledby="model-flow-title model-flow-desc">`)
  parts.push('<title id="model-flow-title">Kentaur Flow AI model routing and recommended providers</title>')
  parts.push('<desc id="model-flow-desc">Transparent monochrome flowchart of the tiered default-deny model policy: owner-approved allowlist, free-first benchmark gate, budget and price gates, pending discovered free models, blocked western commercial vendors, Leader-only triple UI approval, Host llm/stream guard, discovery loop and recommended provider directory.</desc>')
  parts.push(`<defs>
    <marker id="mf-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="${theme.muted}"/></marker>
    <marker id="mf-arrow-strong" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="${theme.ink}"/></marker>
    <style>
      .mf-card { transition: opacity 0.16s ease; }
      .mf-card rect { transition: stroke-width 0.16s ease; }
      .mf-card:hover rect { stroke-width: 2.4; }
      .mf-card:hover { opacity: 1; }
    </style>
    ${defs}
  </defs>`)

  // Header (no background rectangle: fully transparent canvas)
  parts.push(svgText(60, 56, 'Kentaur Flow - AI model routing & provider map', theme, { size: 28, weight: 700 }))
  parts.push(svgText(60, 84, 'Default-deny · tiered task routing · free-first benchmark · budget and price gates · owner-approved allowlist · Leader-only hard-task exceptions', theme, { size: 12.4, fill: theme.muted }))
  parts.push(svgPill(60, 104, 344, 26, 'Policy v3 · Host llm/stream guard active', theme))
  parts.push(svgPill(420, 104, 382, 26, 'Normal/easy >= $100 · $60-$99 hard-only · < $60 blocked', theme))
  parts.push(svgPill(818, 104, 404, 26, 'Discovery proposals only · owner approval required', theme))
  parts.push(svgLine(60, 148, 1380, 148, theme))

  // Main allowed path (center x = 440)
  const flowX = 190
  const flowW = 500
  const flowCx = 440
  parts.push(svgBox(230, 166, 420, 58, theme, { stroke: theme.ink, sw: 1.7 }))
  parts.push(svgText(440, 192, 'Task dispatch request', theme, { size: 15, weight: 700, anchor: 'middle' }))
  parts.push(svgText(440, 210, 'Coordinator / Orchestrator selects a task-fit route', theme, { size: 10.4, fill: theme.muted, anchor: 'middle' }))
  parts.push(svgArrow(`M ${flowCx} 224 V 248`, theme))

  parts.push(svgBox(flowX, 248, flowW, 64, theme, { sw: 1.5 }))
  parts.push(svgText(flowCx, 274, '1. Classify task tier', theme, { size: 14.5, weight: 700, anchor: 'middle' }))
  parts.push(svgText(flowCx, 295, 'easy  ·  normal  ·  hard  ·  required rationale + cited benchmark evidence', theme, { size: 10.5, fill: theme.muted, anchor: 'middle' }))
  parts.push(svgArrow(`M ${flowCx} 312 V 336`, theme))

  parts.push(svgBox(flowX, 336, flowW, 76, theme, { stroke: theme.ink, sw: 1.6 }))
  parts.push(svgText(flowCx, 364, '2. Default-deny policy + provider gate', theme, { size: 14.5, weight: 700, anchor: 'middle' }))
  parts.push(svgText(flowCx, 385, 'Only owner-approved eastern/open-weight allowlisted routes run automatically', theme, { size: 10.3, fill: theme.muted, anchor: 'middle' }))
  parts.push(svgText(flowCx, 401, 'Western commercial vendors are blocked by default -> blocked lane at right', theme, { size: 9.6, fill: theme.faint, anchor: 'middle' }))
  parts.push(svgArrow(`M ${flowCx} 412 V 436`, theme))

  // Approved allowlist panel
  const allowPanel = { x: 60, y: 436, w: 780, h: 176 }
  parts.push(svgBox(allowPanel.x, allowPanel.y, allowPanel.w, allowPanel.h, theme, { stroke: theme.ink, sw: 1.5 }))
  parts.push(svgText(78, 460, 'Owner-approved allowlist - automatic, free-first', theme, { size: 13.5, weight: 700 }))
  parts.push(svgText(822, 460, 'automatic routing policy v3', theme, { size: 9.6, fill: theme.muted, anchor: 'end' }))
  const allowPositions = [[72, 470], [456, 470], [72, 540], [456, 540]]
  approved.forEach((entry, index) => {
    const [cx, cy] = allowPositions[index] ?? [72, 540]
    const cardW = 372
    const cardH = 62
    parts.push('<g class="mf-card">')
    parts.push(svgBox(cx, cy, cardW, cardH, theme, { rx: 10, sw: 1.2, stroke: theme.line }))
    parts.push(useLogo(symbols, entry.symbolKey, cx + 8, cy + 8, 46, 46))
    parts.push(svgText(cx + 62, cy + 18, entry.name, theme, { size: 12.2, weight: 700 }))
    const price = entry.tier === 'free'
      ? 'OpenCode Go free · $0 input/$0 output · provider mark'
      : `${entry.provider}/${entry.model} · $${fmtPrice(entry.inputPricePerMillion)} in / $${fmtPrice(entry.outputPricePerMillion)} out per 1M`
    parts.push(svgText(cx + 62, cy + 34, truncate(price, 68), theme, { size: 8.4, fill: theme.muted }))
    const plan = entry.tier === 'free' ? 'free route · $0/$0' : `${entry.plan ?? entry.billingClass ?? 'plan'} plan · ${entry.tier}`
    parts.push(svgText(cx + 62, cy + 49, plan, theme, { size: 8.4, weight: 700, fill: theme.muted }))
    parts.push('</g>')
  })
  parts.push(svgArrow(`M ${flowCx} 612 V 644`, theme))

  parts.push(svgBox(flowX, 646, flowW, 62, theme, { sw: 1.4 }))
  parts.push(svgText(flowCx, 671, '3. Free-first benchmark gate', theme, { size: 13.8, weight: 700, anchor: 'middle' }))
  parts.push(svgText(flowCx, 692, 'Free route: easy score >= 0 · normal >= 75 · hard >= 85 · missing/low score blocks free route', theme, { size: 9.8, fill: theme.muted, anchor: 'middle' }))
  parts.push(svgArrow(`M ${flowCx} 708 V 728`, theme))

  parts.push(svgBox(flowX, 730, flowW, 68, theme, { sw: 1.4 }))
  parts.push(svgText(flowCx, 756, '4. Remaining per-model budget & freshness gate', theme, { size: 13.8, weight: 700, anchor: 'middle' }))
  parts.push(svgText(flowCx, 777, 'normal/easy >= $100 · $60-$99 = hard-task-only · < $60 = blocked', theme, { size: 10.1, fill: theme.muted, anchor: 'middle' }))
  parts.push(svgText(flowCx, 791, 'unknown / stale / corrupt budget fails closed', theme, { size: 9.4, fill: theme.faint, anchor: 'middle' }))
  parts.push(svgArrow(`M ${flowCx} 798 V 818`, theme))

  parts.push(svgBox(flowX, 820, flowW, 68, theme, { sw: 1.4 }))
  parts.push(svgText(flowCx, 846, '5. Price caps, task ceiling & eligibility ranking', theme, { size: 13.8, weight: 700, anchor: 'middle' }))
  parts.push(svgText(flowCx, 867, 'normal <= $0.50 / $1.00 per 1M · hard <= $2.00 / $5.00 per 1M', theme, { size: 10.1, fill: theme.muted, anchor: 'middle' }))
  parts.push(svgText(flowCx, 881, 'per-task <= $1.00 · unknown pricing blocked · discounts rank eligible models only', theme, { size: 9.4, fill: theme.faint, anchor: 'middle' }))
  parts.push(svgArrow(`M ${flowCx} 888 V 908`, theme))

  parts.push(svgBox(flowX, 910, flowW, 60, theme, { sw: 1.4 }))
  parts.push(svgText(flowCx, 935, '6. Apply allowlisted model (Coordinator / Orchestrator or Leader)', theme, { size: 13.2, weight: 700, anchor: 'middle' }))
  parts.push(svgText(flowCx, 955, 'taskTier + rationale + cited benchmarkEvidence · session-local · read-back verified', theme, { size: 9.7, fill: theme.muted, anchor: 'middle' }))
  parts.push(svgArrow(`M ${flowCx} 970 V 990`, theme))

  parts.push(svgBox(flowX, 992, flowW, 70, theme, { stroke: theme.ink, sw: 1.7 }))
  parts.push(svgText(flowCx, 1020, '7. Host llm/stream guard (primary synchronous gate)', theme, { size: 13.8, weight: 700, anchor: 'middle' }))
  parts.push(svgText(flowCx, 1041, 'allowlist / budget / price checks · exact session+role+model grant binding', theme, { size: 9.8, fill: theme.muted, anchor: 'middle' }))
  parts.push(svgText(flowCx, 1055, 'fails closed', theme, { size: 9.2, fill: theme.faint, anchor: 'middle' }))
  parts.push(svgArrow(`M ${flowCx} 1062 V 1082`, theme))

  parts.push(svgBox(flowX, 1084, flowW, 56, theme, { stroke: theme.ink, sw: 1.6 }))
  parts.push(svgText(flowCx, 1109, 'Stream allowed + audited', theme, { size: 13.6, weight: 700, anchor: 'middle' }))
  parts.push(svgText(flowCx, 1128, 'model-routing-audit.jsonl · model-routing-evidence.json · model-budget-audit.jsonl', theme, { size: 9.3, fill: theme.muted, anchor: 'middle' }))

  // Blocked western vendor lane (right)
  const laneX = 900
  const laneW = 480
  const laneCx = laneX + laneW / 2
  parts.push(svgArrow(`M ${flowX + flowW} 374 H ${laneX}`, theme))
  parts.push(svgBox(laneX, 336, laneW, 68, theme, { stroke: theme.ink, sw: 1.6 }))
  parts.push(svgText(laneCx, 363, 'Western commercial vendors - blocked by default', theme, { size: 13.4, weight: 700, anchor: 'middle' }))
  parts.push(svgText(laneCx, 383, 'never automatic · logos identify only · exception only below', theme, { size: 9.4, fill: theme.muted, anchor: 'middle' }))
  blocked.forEach((item, index) => {
    const col = index % 3
    const row = Math.floor(index / 3)
    const x = 912 + col * 156
    const y = 420 + row * 68
    const parts2 = item.vendor.label.split(' / ')
    const line1 = parts2[0]
    const line2 = parts2.slice(1).join(' / ')
    parts.push('<g class="mf-card">')
    parts.push(svgBox(x, y, 144, 60, theme, { rx: 9, sw: 1.1, dash: '4 3' }))
    parts.push(useLogo(symbols, item.symbolKey, x + 7, y + 14, 32, 32))
    parts.push(svgText(x + 45, y + 20, truncate(line1, 13), theme, { size: 9.2, weight: 700 }))
    if (line2) parts.push(svgText(x + 45, y + 33, truncate(line2, 16), theme, { size: 7.6, fill: theme.muted }))
    parts.push(svgText(x + 45, y + 48, 'blocked', theme, { size: 7.2, weight: 700, fill: theme.faint }))
    parts.push('</g>')
  })
  parts.push(svgArrow(`M ${laneCx} 696 V 720`, theme))
  parts.push(svgBox(laneX, 722, laneW, 78, theme, { sw: 1.4, stroke: theme.ink }))
  parts.push(svgText(laneCx, 748, 'Leader-only hard-task BYOK exception', theme, { size: 13.2, weight: 700, anchor: 'middle' }))
  parts.push(svgText(laneCx, 768, 'taskTier: hard · named taskId · known prices', theme, { size: 9.6, fill: theme.muted, anchor: 'middle' }))
  parts.push(svgText(laneCx, 784, 'fresh remaining budget >= $60 · Leader (kflow) only', theme, { size: 9.6, fill: theme.muted, anchor: 'middle' }))
  parts.push(svgArrow(`M ${laneCx} 800 V 818`, theme))
  parts.push(svgBox(laneX, 820, laneW, 78, theme, { sw: 1.3 }))
  parts.push(svgText(laneCx, 845, 'Three consecutive fresh UI cards - exact Approve x3', theme, { size: 12.6, weight: 700, anchor: 'middle' }))
  parts.push(svgText(laneCx, 865, 'model / tier / vendor / role / session / task / reason / cost / budget', theme, { size: 8.8, fill: theme.muted, anchor: 'middle' }))
  parts.push(svgText(laneCx, 881, 'any No / cancel / timeout / custom text / skip / unavailable UI aborts', theme, { size: 8.8, fill: theme.faint, anchor: 'middle' }))
  parts.push(svgArrow(`M ${laneCx} 898 V 916`, theme))
  parts.push(svgBox(laneX, 918, laneW, 58, theme, { sw: 1.3 }))
  parts.push(svgText(laneCx, 943, 'Single-use 30-minute grant', theme, { size: 12.6, weight: 700, anchor: 'middle' }))
  parts.push(svgText(laneCx, 962, 'model-approval-ledger.json · model-approval-audit.jsonl', theme, { size: 9.2, fill: theme.muted, anchor: 'middle' }))
  parts.push(svgArrow(`M ${laneX} 947 H 872 V 1027 H ${flowX + flowW}`, theme, { stroke: theme.ink, markerEnd: 'mf-arrow-strong' }))
  parts.push(svgBox(708, 1002, 150, 28, theme, { rx: 8, sw: 1.1, stroke: theme.ink }))
  parts.push(svgText(783, 1020, 'matching grant only', theme, { size: 8.6, weight: 700, anchor: 'middle' }))

  // Discovery and budget monitoring band
  parts.push(svgBox(60, discoveryTop, 1320, discoveryOuterH, theme, { rx: 16, sw: 1.2, stroke: theme.line }))
  parts.push(svgText(80, discoveryTop + 32, 'Budget, audit and automatic discovery loop', theme, { size: 16, weight: 700 }))
  parts.push(svgText(80, discoveryTop + 53, 'Evidence refreshes automatically; policy and allowlist changes require owner approval and are never applied by discovery.', theme, { size: 10.2, fill: theme.muted }))
  const innerTop = discoveryTop + 70
  const innerLeftX = 78
  const innerLeftW = 610
  const innerRightX = 706
  const innerRightW = 656
  parts.push(svgBox(innerLeftX, innerTop, innerLeftW, discoveryInnerH, theme, { rx: 12, sw: 1.2, stroke: theme.line }))
  parts.push(svgText(innerLeftX + 18, innerTop + 30, 'Budget ledger & freshness', theme, { size: 13.5, weight: 700 }))
  const budgetLines = [
    'Balance sources: provider API/CLI first -> authenticated dashboard -> owner-configured/manual',
    'Freshness defaults: API 60m · CLI 120m · dashboard 360m · owner/manual 30d',
    'Fail closed on unknown, stale, corrupt, below-floor budget or unknown pricing',
    'Per-task ceiling $1.00; discounts rank eligible models only; no eligibility promotion',
    'usage-recorded debits remainingUsd; model-budget-ledger.json + model-budget-audit.jsonl',
    'Current gates: Budget & freshness (4) and Price caps (5) in the main flow',
  ]
  budgetLines.forEach((line, index) => {
    parts.push(svgText(innerLeftX + 18, innerTop + 56 + index * 23, `- ${line}`, theme, { size: 9.7, fill: theme.muted }))
  })
  const budgetFlowY = innerTop + 204
  parts.push(svgBox(innerLeftX + 18, budgetFlowY, 160, 52, theme, { rx: 9, sw: 1.1 }))
  parts.push(svgText(innerLeftX + 98, budgetFlowY + 22, 'Provider API / CLI', theme, { size: 10.2, weight: 700, anchor: 'middle' }))
  parts.push(svgText(innerLeftX + 98, budgetFlowY + 37, 'first choice', theme, { size: 8.6, fill: theme.faint, anchor: 'middle' }))
  parts.push(svgArrow(`M ${innerLeftX + 178} ${budgetFlowY + 26} H ${innerLeftX + 194}`, theme))
  parts.push(svgBox(innerLeftX + 196, budgetFlowY, 170, 52, theme, { rx: 9, sw: 1.1, dash: '4 3' }))
  parts.push(svgText(innerLeftX + 281, budgetFlowY + 22, 'Dashboard / manual', theme, { size: 10.2, weight: 700, anchor: 'middle' }))
  parts.push(svgText(innerLeftX + 281, budgetFlowY + 37, 'fallback source', theme, { size: 8.6, fill: theme.faint, anchor: 'middle' }))
  parts.push(svgArrow(`M ${innerLeftX + 366} ${budgetFlowY + 26} H ${innerLeftX + 382}`, theme))
  parts.push(svgBox(innerLeftX + 384, budgetFlowY, 208, 52, theme, { rx: 9, sw: 1.2, stroke: theme.ink }))
  parts.push(svgText(innerLeftX + 488, budgetFlowY + 22, 'Budget ledger', theme, { size: 10.5, weight: 700, anchor: 'middle' }))
  parts.push(svgText(innerLeftX + 488, budgetFlowY + 37, 'remaining + fresh? fail closed if unknown', theme, { size: 8.3, fill: theme.faint, anchor: 'middle' }))
  parts.push(svgText(innerLeftX + 18, innerTop + 286, 'Provider balance snapshot freshness is enforced at selection and at the Host stream guard.', theme, { size: 9.2, fill: theme.faint }))

  parts.push(svgBox(innerRightX, innerTop, innerRightW, discoveryInnerH, theme, { rx: 12, sw: 1.2, stroke: theme.line }))
  parts.push(svgText(innerRightX + 18, innerTop + 30, 'Automatic model discovery - evidence only (Host timer every 360m)', theme, { size: 12.6, weight: 700 }))
  const discoveryLines = [
    '1. Host live model catalog + OpenRouter public /models (pinned public-apis lookup first)',
    '2. Filter: free + eastern/open-weight only; exclude western commercial and paid routes',
    '3. Write model-discovery-snapshot.json + model-discovery-proposals.json + audit',
    '4. Owner approval required; no auto-apply to policy/allowlist/defaults',
  ]
  discoveryLines.forEach((line, index) => {
    parts.push(svgText(innerRightX + 18, innerTop + 56 + index * 22, line, theme, { size: 9.7, fill: theme.muted }))
  })
  parts.push(svgText(innerRightX + 18, innerTop + 162, 'Current discovered free models - pending owner approval', theme, { size: 11.8, weight: 700 }))
  const discY = innerTop + 178
  const discCardW = 300
  if (discovered.length === 0) {
    parts.push(svgText(innerRightX + 18, discY + 28, 'No free candidates pending owner approval in the committed snapshot.', theme, { size: 9.8, fill: theme.muted }))
  }
  discovered.forEach((item, index) => {
    const col = index % 2
    const row = Math.floor(index / 2)
    const x = innerRightX + 18 + col * (discCardW + 14)
    const y = discY + row * 86
    parts.push('<g class="mf-card">')
    parts.push(svgBox(x, y, discCardW, 76, theme, { rx: 9, sw: 1.1, dash: '5 3', stroke: theme.line }))
    parts.push(useLogo(symbols, item.symbolKey, x + 8, y + 16, 42, 42))
    const label = item.proposal.name || item.proposal.model
    parts.push(svgText(x + 60, y + 22, truncate(label, 32), theme, { size: 10.2, weight: 700 }))
    parts.push(svgText(x + 60, y + 39, truncate(item.proposal.model, 40), theme, { size: 8.4, fill: theme.muted }))
    parts.push(svgText(x + 60, y + 56, 'PENDING OWNER APPROVAL · free · $0/$0', theme, { size: 7.9, weight: 700, fill: theme.faint }))
    parts.push('</g>')
  })
  const notesY = discY + discRows * 86 + 20
  parts.push(svgText(innerRightX + 18, notesY, 'Fallback: official parent/provider logo with exact model label, else labeled neutral badge + note.', theme, { size: 9.0, fill: theme.faint }))
  parts.push(svgText(innerRightX + 18, notesY + 17, 'Refresh: node scripts/model-policy-refresh.mjs --network (never auto-approves).', theme, { size: 9.0, fill: theme.faint }))

  // Recommended providers band
  parts.push(svgBox(60, providerPanelY, 1320, providerPanelH, theme, { rx: 16, sw: 1.2, stroke: theme.line }))
  parts.push(svgText(80, providerPanelY + 32, 'Recommended AI providers - verified directory, not an allowlist', theme, { size: 16, weight: 700 }))
  parts.push(svgText(80, providerPanelY + 53, 'Owner-named: opencode.ai · commandcode.ai · qwencloud.com · tencentcloud.com · mimo.mi.com. Plus vetted eastern providers; model routes remain governed by policy.', theme, { size: 9.8, fill: theme.muted }))
  const provGridY = providerPanelY + 74
  const provCardW = 312
  const provCardH = 98
  providers.providers.forEach((provider, index) => {
    const col = index % 4
    const row = Math.floor(index / 4)
    const x = 78 + col * (provCardW + 12)
    const y = provGridY + row * 106
    parts.push('<g class="mf-card">')
    parts.push(svgBox(x, y, provCardW, provCardH, theme, { rx: 10, sw: 1.1, stroke: theme.line }))
    parts.push(useLogo(symbols, logoKeyForProvider(provider.id), x + 12, y + 14, 80, 38))
    parts.push(svgText(x + 104, y + 28, truncate(provider.name, 24), theme, { size: 11.8, weight: 700 }))
    parts.push(svgText(x + 104, y + 43, provider.domain, theme, { size: 8.8, fill: theme.muted }))
    parts.push(svgText(x + 104, y + 59, providerCardStatus(provider), theme, { size: 7.6, weight: 700, fill: theme.faint, spacing: '0.3' }))
    const short = provider.group === 'named' ? 'Owner-named recommendation' : provider.statusLabel
    parts.push(svgText(x + 104, y + 74, truncate(short, 32), theme, { size: 8.1, fill: theme.muted }))
    parts.push(svgText(x + 12, y + 88, truncate(provider.summary, 64), theme, { size: 7.4, fill: theme.faint }))
    parts.push('</g>')
  })

  // Footer
  parts.push(svgLine(60, footerLineY, 1380, footerLineY, theme))
  parts.push(svgText(60, footerLineY + 27, 'Audit/evidence under <DSH_HOME>/kflow-runs/: model-routing-audit.jsonl · model-routing-evidence.json · model-budget-ledger.json · model-budget-audit.jsonl', theme, { size: 9.4, fill: theme.muted }))
  parts.push(svgText(60, footerLineY + 46, 'model-approval-ledger.json · model-approval-audit.jsonl · model-discovery-snapshot.json · model-discovery-proposals.json · model-discovery-audit.jsonl', theme, { size: 9.4, fill: theme.muted }))
  parts.push(svgText(60, footerLineY + 70, 'Generated by scripts/generate-ai-model-flow.mjs from capabilities/model-routing.json, capabilities/model-discovery-proposals.json, docs/assets/logos/models/registry.json and capabilities/recommended-providers.json', theme, { size: 8.7, fill: theme.faint }))
  parts.push('</svg>\n')
  return parts.join('\n')
}

function roleArtInline(role, theme, x, y, size) {
  const inner = renderRoleCharacterInner(role.artId).replaceAll('currentColor', theme.ink)
  return `<g transform="translate(${x} ${y}) scale(${size / 96})" aria-hidden="true">${inner}</g>`
}

/** Build the transparent monochrome role/preset map for one theme. */
function buildRoleFlowSvg({ rolesData, theme }) {
  const W = 1440
  const H = 1224
  const roles = rolesData.roles
  if (roles.length !== 11) throw new Error(`expected 11 roles, found ${roles.length}`)
  const byId = new Map(roles.map((role) => [role.id, role]))
  const parts = []
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="role-flow-title role-flow-desc">`)
  parts.push('<title id="role-flow-title">Kentaur Flow AI agent roles, preset modes and authority boundaries</title>')
  parts.push('<desc id="role-flow-desc">Transparent monochrome flowchart showing the eleven agent roles and preset modes with original character marks: Leader, Coordinator, Designer, Deep Scan Editor, Wide Scan Editor, Pentester, QA/EGM Elephant, Tester Goldfish, Researcher, Keeper Agent and Trainer, plus the shared graph, Keeper, Trainer and evidence stores.</desc>')
  parts.push(`<defs>
    <marker id="rf-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="${theme.muted}"/></marker>
    <marker id="rf-arrow-strong" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="${theme.ink}"/></marker>
    <style>
      .rf-card { transition: opacity 0.16s ease; }
      .rf-card rect { transition: stroke-width 0.16s ease; }
      .rf-card:hover rect { stroke-width: 2.4; }
      .rf-card text { transition: opacity 0.16s ease; }
      .rf-card:hover text { opacity: 0.88; }
    </style>
  </defs>`)

  parts.push(svgText(60, 56, 'Kentaur Flow - AI agent roles, presets & authority map', theme, { size: 28, weight: 700 }))
  parts.push(svgText(60, 84, '11 roles · original monochrome character marks · preset mapping · write boundaries · internet limits · human interface', theme, { size: 12.4, fill: theme.muted }))
  parts.push(svgPill(60, 104, 286, 26, 'Internet: only Leader + Researcher', theme))
  parts.push(svgPill(362, 104, 314, 26, 'Project code writes: only the two Editors', theme))
  parts.push(svgPill(692, 104, 294, 26, 'Human cards: Leader only', theme))
  parts.push(svgPill(1002, 104, 378, 26, 'Tester: fresh-context local Playwright, no memory', theme))
  parts.push(svgLine(60, 148, 1380, 148, theme))

  // Top authority cards
  parts.push(svgBox(60, 178, 224, 86, theme, { stroke: theme.ink, sw: 1.5 }))
  parts.push(svgText(172, 212, 'Human owner', theme, { size: 14, weight: 700, anchor: 'middle' }))
  parts.push(svgText(172, 231, 'scope · approvals · goal', theme, { size: 9.6, fill: theme.muted, anchor: 'middle' }))
  parts.push(svgText(172, 246, 'final acceptance', theme, { size: 9.6, fill: theme.muted, anchor: 'middle' }))

  const leader = byId.get('leader')
  const coordinator = byId.get('coordinator')
  function topRoleCard(role, x, y, w, h) {
    const out = []
    out.push('<g class="rf-card">')
    out.push(svgBox(x, y, w, h, theme, { rx: 13, sw: 1.6, stroke: theme.ink }))
    out.push(roleArtInline(role, theme, x + 12, y + (h - 86) / 2, 86))
    out.push(svgText(x + 110, y + 26, role.name, theme, { size: 15, weight: 700 }))
    out.push(svgText(x + 110, y + 43, `${role.mode} · preset ${role.preset}`, theme, { size: 9.8, fill: theme.muted }))
    out.push(svgText(x + 110, y + 58, `${role.character} character`, theme, { size: 8.6, fill: theme.faint }))
    wrapText(role.cardSummary, 58).slice(0, 3).forEach((line, index) => {
      out.push(svgText(x + 110, y + 75 + index * 11.2, line, theme, { size: 8.7, fill: theme.muted }))
    })
    out.push('</g>')
    return out.join('')
  }
  parts.push(topRoleCard(leader, 320, 172, 500, 104))
  parts.push(topRoleCard(coordinator, 880, 172, 500, 104))
  parts.push(svgArrow('M 284 221 H 320', theme, { markerStart: 'rf-arrow', markerEnd: 'rf-arrow' }))
  parts.push(svgArrow('M 820 221 H 880', theme, { markerStart: 'rf-arrow', markerEnd: 'rf-arrow' }))
  parts.push(svgText(850, 164, '13-tool session bridge', theme, { size: 8.2, fill: theme.faint, anchor: 'middle' }))

  // Dispatch panel + role cards
  parts.push(svgArrow('M 1130 276 V 336', theme, { stroke: theme.ink, markerEnd: 'rf-arrow-strong' }))
  parts.push(svgText(1142, 308, 'dispatch + evidence', theme, { size: 8.3, fill: theme.faint }))
  parts.push(svgBox(44, 336, 1352, 560, theme, { rx: 16, sw: 1.2, stroke: theme.line }))
  parts.push(svgText(62, 360, 'Coordinator dispatch lane - every role reports through Coordinator', theme, { size: 13, weight: 700 }))
  parts.push(svgText(1378, 360, 'one writer per file scope · children inherit parent limits', theme, { size: 8.8, fill: theme.muted, anchor: 'end' }))

  const cardW = 430
  const cardH = 152
  const cols = [62, 505, 948]
  const rowsY = [380, 550, 720]
  function roleCard(role, x, y) {
    const out = []
    out.push('<g class="rf-card">')
    out.push(svgBox(x, y, cardW, cardH, theme, { rx: 13, sw: 1.3, stroke: theme.line }))
    out.push(roleArtInline(role, theme, x + 15, y + (cardH - 88) / 2, 88))
    out.push(svgText(x + 116, y + 26, role.name, theme, { size: 13.6, weight: 700 }))
    out.push(svgText(x + 116, y + 43, `${role.mode} · preset ${role.preset}`, theme, { size: 9.0, fill: theme.muted }))
    out.push(svgText(x + 116, y + 57, `${role.character} character · ${role.subagents === 'Never' ? 'no subagents' : role.subagents}`, theme, { size: 8.1, fill: theme.faint }))
    wrapText(role.cardSummary, 47).slice(0, 4).forEach((line, index) => {
      out.push(svgText(x + 116, y + 75 + index * 11.6, line, theme, { size: 8.8, fill: theme.muted }))
    })
    out.push('</g>')
    return out.join('')
  }
  const layout = [
    'designer', 'deep-scan-editor', 'wide-scan-editor',
    'pentester', 'qa-egm', 'tester',
    'research', 'keeper', 'teaching',
  ]
  layout.forEach((id, index) => {
    const role = byId.get(id)
    if (!role) throw new Error(`role missing ${id}`)
    const row = Math.floor(index / 3)
    const col = index % 3
    parts.push(roleCard(role, cols[col], rowsY[row]))
  })
  // QA/EGM -> Tester subagent connection (gap between columns is small; draw bracket above)
  parts.push(svgArrow('M 935 625 H 948', theme, { stroke: theme.ink, markerEnd: 'rf-arrow-strong' }))
  // Column group labels in the gaps between card rows
  parts.push(svgText(64, 546, 'ASSURANCE', theme, { size: 7.6, weight: 700, fill: theme.faint, spacing: '1.1', opacity: 0.95 }))
  parts.push(svgText(64, 716, 'KNOWLEDGE & RESEARCH', theme, { size: 7.6, weight: 700, fill: theme.faint, spacing: '1.1' }))

  // Shared context band
  parts.push(svgArrow('M 720 896 V 934', theme, { stroke: theme.ink, markerEnd: 'rf-arrow-strong' }))
  parts.push(svgText(735, 919, 'shared context', theme, { size: 8.3, fill: theme.faint }))
  parts.push(svgBox(44, 936, 1352, 170, theme, { rx: 16, sw: 1.2, stroke: theme.line }))
  parts.push(svgText(62, 962, 'Shared context, evidence and memory', theme, { size: 13, weight: 700 }))
  const storeW = 315
  const storeY = 984
  const storeH = 102
  const stores = [
    {
      x: 62, title: 'Native Flow Graph',
      lines: ['symbols · imports · calls · refs', 'indexed by Editors; store outside project', 'compact graph / memory queries for roles'],
    },
    {
      x: 395, title: 'Keeper memory',
      lines: ['rulebook + JSON compatibility mirror', '.kentaur-flow/keeper/*.md records', 'path-confined · symlink-refused · atomic'],
    },
    {
      x: 728, title: 'Trainer store',
      lines: ['versioned lessons + scorecards', 'prompt / skill proposals with history', 'Leader-routed approval + rollback'],
    },
    {
      x: 1061, title: 'Evidence & session bridge',
      lines: ['13-tool bounded session bridge', 'durable run ledger PASS / FAIL / BLOCKED', 'redacted evidence + model/budget/approval audit'],
    },
  ]
  for (const store of stores) {
    parts.push(svgBox(store.x, storeY, storeW, storeH, theme, { rx: 10, sw: 1.1, stroke: theme.line }))
    parts.push(svgText(store.x + 16, storeY + 28, store.title, theme, { size: 10.8, weight: 700 }))
    store.lines.forEach((line, index) => {
      parts.push(svgText(store.x + 16, storeY + 51 + index * 19, line, theme, { size: 8.3, fill: theme.muted }))
    })
  }

  // Footer
  parts.push(svgLine(60, 1134, 1380, 1134, theme))
  parts.push(svgText(60, 1161, 'Role characters are original MIT-licensed Kentaur Flow artwork; QA/EGM keeps the Elephant identity and Tester keeps the fresh-context Goldfish identity.', theme, { size: 9.6, fill: theme.muted }))
  parts.push(svgText(60, 1180, 'Source: capabilities/agent-roles.json · presets/guards in cordis.patch.yml · prompts and skills in prompts/ and skills/ · generated by scripts/generate-ai-model-flow.mjs', theme, { size: 9.0, fill: theme.faint }))
  parts.push(svgText(60, 1200, 'Read-only roles are locked at session start. Only Deep Scan Editor and Wide Scan Editor write project code inside locked scope.', theme, { size: 9.0, fill: theme.faint }))
  parts.push('</svg>\n')
  return parts.join('\n')
}

async function buildAllOutputs() {
  const [policy, proposals, rolesData, providersData, modelRegistry, dashboardTemplate, readme] = await Promise.all([
    readJson(POLICY_PATH),
    readJson(PROPOSALS_PATH),
    readJson(ROLES_PATH),
    readJson(PROVIDERS_PATH),
    readJson(MODEL_REGISTRY_PATH),
    readText(DASHBOARD_TEMPLATE),
    readText(README_PATH),
  ])
  if (rolesData.roles.length !== 11) throw new Error(`capabilities/agent-roles.json must define 11 roles, found ${rolesData.roles.length}`)
  for (const role of rolesData.roles) {
    if (!ROLE_CHARACTERS[role.artId]) throw new Error(`missing character art for role ${role.id} (${role.artId})`)
  }
  for (const provider of providersData.providers) {
    await fs.access(path.join(ROOT, provider.sourceLogo))
    if (!provider.logo.startsWith('docs/assets/logos/providers/mono/')) throw new Error(`provider ${provider.id}: unexpected mono logo path`)
  }

  const logoSpecs = modelLogoSpecs({ policy, proposals, registry: modelRegistry, providers: providersData })

  // Diagrams for both themes
  const modelFlowLight = await buildModelFlowSvg({ policy, proposals, registry: modelRegistry, providers: providersData, logoSpecs, theme: THEMES.light })
  const modelFlowDark = await buildModelFlowSvg({ policy, proposals, registry: modelRegistry, providers: providersData, logoSpecs, theme: THEMES.dark })
  const roleFlowLight = buildRoleFlowSvg({ rolesData, theme: THEMES.light })
  const roleFlowDark = buildRoleFlowSvg({ rolesData, theme: THEMES.dark })

  const files = new Map()
  files.set(MODEL_FLOW_LIGHT, modelFlowLight)
  files.set(MODEL_FLOW_DARK, modelFlowDark)
  files.set(ROLE_FLOW_LIGHT, roleFlowLight)
  files.set(ROLE_FLOW_DARK, roleFlowDark)

  // Role characters (light/dark transparent SVG files)
  for (const role of rolesData.roles) {
    const lightPath = path.join(ROLE_ASSET_DIR, `${role.artId}-light.svg`)
    const darkPath = path.join(ROLE_ASSET_DIR, `${role.artId}-dark.svg`)
    files.set(lightPath, renderRoleCharacterSvg(role.artId, THEMES.light.ink))
    files.set(darkPath, renderRoleCharacterSvg(role.artId, THEMES.dark.ink))
  }

  // Neutral monochrome logo copies for README tables/cards
  const logoDataUris = new Map()
  for (const [key, spec] of logoSpecs) {
    if (key.startsWith('model:')) {
      const raw = await readText(path.join(ROOT, spec.sourcePath))
      const out = buildStandaloneMonoSvg(raw, { mode: 'neutral', label: 'Monochrome logo' })
      files.set(path.join(MODEL_MONO_DIR, path.basename(spec.sourcePath)), out)
      logoDataUris.set(key, `data:image/svg+xml;base64,${Buffer.from(out).toString('base64')}`)
    } else if (key.startsWith('provider:')) {
      const raw = await readText(path.join(ROOT, spec.sourcePath))
      const out = buildStandaloneMonoSvg(raw, { mode: 'neutral', label: 'Monochrome provider logo' })
      const providerId = key.slice('provider:'.length)
      const provider = providersData.providers.find((item) => item.id === providerId)
      if (!provider) throw new Error(`missing provider ${providerId}`)
      files.set(path.join(ROOT, provider.logo), out)
      logoDataUris.set(key, `data:image/svg+xml;base64,${Buffer.from(out).toString('base64')}`)
    }
  }
  // Harness monochrome logos for README table (openharness is a static traced file)
  for (const item of HARNESS_LOGOS) {
    const outputPath = path.join(HARNESS_MONO_DIR, item.file)
    if (item.staticOnly) {
      await fs.access(outputPath)
      continue
    }
    const raw = await readText(path.join(HARNESS_LOGO_DIR, item.file))
    const out = buildStandaloneMonoSvg(raw, { mode: 'neutral', label: `${item.label} monochrome logo` })
    files.set(outputPath, out)
  }

  // README sections
  const modelSection = buildModelSection({ policy, proposals, registry: modelRegistry, providers: providersData })
  const roleSection = buildRoleSection({ rolesData })
  const providerSection = buildProviderSection({ providersData })
  const updatedReadme = replaceMarkedSection(
    replaceMarkedSection(
      replaceMarkedSection(readme, MODEL_MARKER_START, MODEL_MARKER_END, modelSection),
      ROLE_MARKER_START, ROLE_MARKER_END, roleSection,
    ),
    PROVIDER_MARKER_START, PROVIDER_MARKER_END, providerSection,
  )
  files.set(README_PATH, updatedReadme)

  // Dashboard data
  const dashboardData = buildDashboardData({
    policy, proposals, rolesData, providersData, modelRegistry, logoSpecs, logoDataUris,
    modelFlowLight, modelFlowDark, roleFlowLight, roleFlowDark,
  })
  const dashboardHtml = dashboardTemplate.replace('/*__DASHBOARD_DATA__*/', JSON.stringify(dashboardData).replace(/</g, '\\u003c'))
  files.set(DASHBOARD_PATH, dashboardHtml)

  for (const [file, content] of files) {
    if (/\.(?:svg|html)$/i.test(file)) files.set(file, content.replace(/[ \t]+$/gm, ''))
  }

  return { files, policy, proposals, rolesData, providersData, modelRegistry }
}

function replaceMarkedSection(readme, startMarker, endMarker, body) {
  const start = readme.indexOf(startMarker)
  const end = readme.indexOf(endMarker)
  if (start < 0 || end < 0 || end <= start) throw new Error(`README markers not found or out of order: ${startMarker} / ${endMarker}`)
  if (readme.indexOf(startMarker, start + 1) !== -1 || readme.indexOf(endMarker, end + 1) !== -1) {
    throw new Error(`README markers must appear exactly once: ${startMarker} / ${endMarker}`)
  }
  return `${readme.slice(0, start)}${startMarker}\n${body.trim()}\n${endMarker}${readme.slice(end + endMarker.length)}`
}

function modelLogoSrc(logoFile) {
  return `docs/assets/logos/mono/models/${logoFile}`
}

function providerLogoSrc(provider) {
  return provider.logo
}

function roleArtSrc(role, themeKey) {
  return `docs/assets/roles/${role.artId}-${themeKey}.svg`
}

function themeImagePair(lightSrc, darkSrc, alt, { imgAttrs = '', align = 'center' } = {}) {
  const attrs = imgAttrs ? ` ${imgAttrs}` : ''
  return `<p align="${align}">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="${darkSrc}">
    <img src="${lightSrc}" alt="${mdText(alt)}"${attrs}>
  </picture>
</p>`
}

function monochromeInlineLogo(imgSrc, alt, height = 28) {
  return `<img src="${imgSrc}" alt="${mdText(alt)}" height="${height}">`
}

function roleThemeImagePair(role) {
  return `<img src="${roleArtSrc(role, 'light')}#gh-light-mode-only" alt="${mdText(`${role.name} character mark (${role.character})`)}" width="64" height="64">\n<img src="${roleArtSrc(role, 'dark')}#gh-dark-mode-only" alt="${mdText(`${role.name} character mark (${role.character})`)}" width="64" height="64">`
}

function buildModelSection({ policy, proposals, registry, providers }) {
  const approved = policy.allowlist
  const discovered = proposals.addFreeModels ?? []
  const blocked = policy.bannedVendors
  const lines = []
  lines.push('<a id="ai-models"></a>')
  lines.push('## 2. AI models and routing')
  lines.push('')
  lines.push('Transparent, theme-aware flowchart and expandable data lanes generated from the versioned model policy, discovery snapshot, logo registry and recommended-provider directory. Full search/filter/zoom is available in the [interactive dashboard](docs/interactive.html#models).')
  lines.push('')
  lines.push(themeImagePair(
    'docs/assets/diagrams/ai-model-routing-flow-light.svg',
    'docs/assets/diagrams/ai-model-routing-flow-dark.svg',
    'Transparent monochrome AI model routing flowchart with approved allowlist, pending free proposals, blocked western vendors and recommended providers',
    { imgAttrs: 'width="100%"' },
  ))
  lines.push('')
  lines.push(`**At a glance:** ${approved.length} owner-approved allowlist routes · ${discovered.length} discovered free ${discovered.length === 1 ? 'candidate' : 'candidates'} pending owner approval · ${blocked.length} blocked western vendor groups · ${providers.providers.length} recommended providers.`)
  lines.push('')
  lines.push('<details open>')
  lines.push(`<summary><strong>Approved automatic allowlist (${approved.length})</strong></summary>`)
  lines.push('')
  lines.push('| Logo | Model | Route | Billing / pricing |')
  lines.push('|---|---|---|---|')
  for (const entry of approved) {
    const key = `${entry.provider}/${entry.model}`
    const reg = registry.approvedModels[key]
    if (!reg) throw new Error(`registry.approvedModels missing ${key}`)
    const price = entry.tier === 'free'
      ? 'free ($0 input/$0 output); OpenCode Go provider mark'
      : `$${fmtPrice(entry.inputPricePerMillion)} input / $${fmtPrice(entry.outputPricePerMillion)} output per 1M · ${entry.plan ?? entry.billingClass} plan`
    lines.push(`| ${monochromeInlineLogo(modelLogoSrc(reg.logo), `${entry.name} logo`, 28)} | **${mdText(entry.name)}** | \`${mdText(key)}\` | ${mdText(price)} |`)
  }
  lines.push('')
  lines.push('</details>')
  lines.push('')
  lines.push('<details open>')
  lines.push(`<summary><strong>Discovered free models - pending owner approval (${discovered.length})</strong></summary>`)
  lines.push('')
  if (discovered.length === 0) {
    lines.push('No free eastern/open-weight candidates are currently recorded in `capabilities/model-discovery-proposals.json`.')
  } else {
    lines.push('| Logo | Model | Provider / source | Status |')
    lines.push('|---|---|---|---|')
    for (const proposal of discovered) {
      const reg = proposal.easternVendor ? registry.easternVendorLogos?.[proposal.easternVendor] : null
      const logo = reg ? monochromeInlineLogo(modelLogoSrc(reg.logo), `${proposal.name || proposal.model} logo`, 26) : '`none`'
      lines.push(`| ${logo} | **${mdText(proposal.name || proposal.model)}** <br>\`${mdText(proposal.model)}\` | \`${mdText(proposal.provider)}\` / [OpenRouter models](https://openrouter.ai/api/v1/models) | Pending owner approval; not allowlisted, not auto-applied |`)
    }
  }
  lines.push('')
  lines.push('</details>')
  lines.push('')
  lines.push('<details>')
  lines.push(`<summary><strong>Blocked western commercial vendors (${blocked.length})</strong></summary>`)
  lines.push('')
  lines.push('Default-deny for automatic routing. A named western/non-eastern model may be used only for a hard-task BYOK exception after Leader-only triple UI approval (`taskTier: hard`, named `taskId`, known prices, >= $60 verified remaining budget, three fresh exact `Approve` cards, single-use 30-minute grant enforced by the Host `llm/stream` guard).')
  lines.push('')
  lines.push('| Logo | Vendor group | Default status |')
  lines.push('|---|---|---|')
  for (const vendor of blocked) {
    const reg = registry.blockedVendors[vendor.id]
    if (!reg) throw new Error(`registry.blockedVendors missing ${vendor.id}`)
    lines.push(`| ${monochromeInlineLogo(modelLogoSrc(reg.logo), `${vendor.label} logo`, 26)} | **${mdText(vendor.label)}** | Blocked by default; Leader hard-task BYOK exception only |`)
  }
  lines.push('')
  lines.push('</details>')
  lines.push('')
  lines.push('<details>')
  lines.push('<summary><strong>Budget, price caps, authorities and audit rules</strong></summary>')
  lines.push('')
  lines.push('**Budget and freshness:** normal/easy paid routes need fresh remaining per-model budget >= $100; $60-$99 is hard-task-only; below $60, unknown, stale or corrupt budget, unknown pricing, over-cap pricing or estimated task cost over $1 is blocked. Normal price caps are $0.50 input / $1.00 output per 1M; hard caps are $2.00 input / $5.00 output per 1M; discounts rank eligible models only.')
  lines.push('')
  lines.push('**Authorities:** Coordinator (`orchestrator`) and Leader may select/switch allowlisted tiered models during dispatch within policy; Coordinator cannot request or approve exceptions. Only Leader may request a hard-task BYOK exception. **Audit/evidence:** `model-routing-audit.jsonl`, `model-routing-evidence.json`, `model-budget-ledger.json`, `model-budget-audit.jsonl`, `model-approval-ledger.json`, `model-approval-audit.jsonl`, `model-discovery-snapshot.json`, `model-discovery-proposals.json`, `model-discovery-audit.jsonl` under `<DSH_HOME>/kflow-runs/` (discovery proposals snapshot: `capabilities/model-discovery-proposals.json`).')
  lines.push('')
  lines.push('</details>')
  lines.push('')
  lines.push('_Generated by `node scripts/generate-ai-model-flow.mjs` from `capabilities/model-routing.json`, `capabilities/model-discovery-proposals.json`, `docs/assets/logos/models/registry.json` and `capabilities/recommended-providers.json`. Model marks are used for identification only; see `THIRD_PARTY_NOTICES.md`._')
  return lines.join('\n')
}

function buildRoleSection({ rolesData }) {
  const roles = rolesData.roles
  const lines = []
  lines.push('<a id="ai-agent-roles"></a>')
  lines.push('## 3. AI agent roles and preset modes')
  lines.push('')
  lines.push('Each role has an original transparent monochrome character SVG and a fixed preset/mode boundary. The **Elephant** remains the QA/EGM identity and the fresh-context **Goldfish** remains the Tester subagent. Open the [interactive role explorer](docs/interactive.html#roles) for search, filtering and role cards with full details.')
  lines.push('')
  lines.push(themeImagePair(
    'docs/assets/diagrams/ai-agent-roles-flow-light.svg',
    'docs/assets/diagrams/ai-agent-roles-flow-dark.svg',
    'Transparent monochrome AI agent roles flowchart with original character marks for Leader, Coordinator, Designer, Deep Scan Editor, Wide Scan Editor, Pentester, QA/EGM Elephant, Tester Goldfish, Researcher, Keeper Agent and Trainer',
    { imgAttrs: 'width="100%"' },
  ))
  lines.push('')
  lines.push('| Character | Role | Preset / mode | Character name | Boundary summary |')
  lines.push('|---|---|---|---|---|')
  for (const role of roles) {
    lines.push(`| ${roleThemeImagePair(role)} | **${mdText(role.name)}** | \`${mdText(role.preset)}\` · ${mdText(role.mode)} | ${mdText(role.character)} | ${mdText(role.cardSummary)} |`)
  }
  lines.push('')
  lines.push('<details>')
  lines.push(`<summary><strong>Role responsibilities, permissions and restrictions (${roles.length} roles)</strong></summary>`)
  lines.push('')
  for (const role of roles) {
    lines.push(`<details>`)
    lines.push(`<summary><strong>${mdText(role.name)}</strong> · ${mdText(role.mode)} (\`${mdText(role.preset)}\`) · ${mdText(role.character)}</summary>`)
    lines.push('')
    lines.push(`- **Character:** ${mdText(role.character)} · **Focus:** ${mdText(role.focus)}`)
    lines.push(`- **Boundary:** ${mdText(role.boundary)}`)
    lines.push(`- **Subagents:** ${mdText(role.subagents)} · **Internet:** ${mdText(role.internet)}`)
    lines.push(`- **Responsibilities:** ${role.responsibilities.map((item) => mdText(String(item).replace(/[.;]+$/, ''))).join('; ')}.`)
    lines.push(`- **Permissions:** ${role.permissions.map(escXml).join('; ')}.`)
    lines.push(`- **Denied:** ${role.denied.map(escXml).join('; ')}.`)
    lines.push(`- **Relationships:** ${mdText(role.relationships)}`)
    lines.push('')
    lines.push('</details>')
    lines.push('')
  }
  lines.push('</details>')
  lines.push('')
  lines.push('Character artwork under `docs/assets/roles/` is original MIT-licensed Kentaur Flow artwork; see `THIRD_PARTY_NOTICES.md`.')
  return lines.join('\n')
}

function buildProviderSection({ providersData }) {
  const providers = providersData.providers
  const lines = []
  lines.push('<a id="ai-providers"></a>')
  lines.push('## 4. Recommended AI providers')
  lines.push('')
  lines.push(mdText(providersData.policyNote))
  lines.push('')
  lines.push('`opencode.ai`, `commandcode.ai`, `qwencloud.com`, `tencentcloud.com` and `mimo.mi.com` are the owner-named recommendations. Additional vetted eastern/open-weight providers are listed with their official domains. Open the [interactive provider explorer](docs/interactive.html#providers) to search and filter the directory.')
  lines.push('')
  lines.push('| Logo | Provider | Official domain | Directory group | Policy status | Focus |')
  lines.push('|---|---|---|---|---|---|')
  for (const provider of providers) {
    const group = provider.group === 'named' ? 'Owner-named' : 'Vetted eastern'
    const logo = monochromeInlineLogo(providerLogoSrc(provider), `${provider.name} logo`, 28)
    const safeUrl = /^https:\/\//.test(provider.url) ? provider.url : '#'
    lines.push(`| ${logo} | **[${mdText(provider.name)}](${safeUrl})** | \`${mdText(provider.domain)}\` | ${mdText(group)} | ${mdText(provider.statusLabel)} | ${mdText(provider.summary)} |`)
  }
  lines.push('')
  lines.push('<details>')
  lines.push('<summary><strong>Provider notes and policy separation</strong></summary>')
  lines.push('')
  for (const provider of providers) {
    lines.push(`- **${mdText(provider.name)}** (\`${mdText(provider.domain)}\`): ${mdText(provider.summary)} ${mdText(provider.note)}`)
  }
  lines.push('')
  lines.push('</details>')
  lines.push('')
  lines.push('_Generated by `node scripts/generate-ai-model-flow.mjs` from `capabilities/recommended-providers.json`; official logo sources and monochrome conversion notes are recorded in `THIRD_PARTY_NOTICES.md`._')
  return lines.join('\n')
}

function buildDashboardData({
  policy, proposals, rolesData, providersData, modelRegistry, logoSpecs, logoDataUris,
  modelFlowLight, modelFlowDark, roleFlowLight, roleFlowDark,
}) {
  const dataUri = (svg) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
  const approved = policy.allowlist.map((entry) => {
    const key = `${entry.provider}/${entry.model}`
    const reg = modelRegistry.approvedModels[key]
    return {
      lane: 'approved',
      key,
      provider: entry.provider,
      model: entry.model,
      name: entry.name,
      tier: entry.tier,
      billingClass: entry.billingClass,
      plan: entry.plan ?? null,
      inputPricePerMillion: entry.inputPricePerMillion,
      outputPricePerMillion: entry.outputPricePerMillion,
      billingClassLabel: entry.tier === 'free'
        ? 'free ($0 input/$0 output); OpenCode Go provider mark'
        : `$${fmtPrice(entry.inputPricePerMillion)} input / $${fmtPrice(entry.outputPricePerMillion)} output per 1M · ${entry.plan ?? entry.billingClass} plan`,
      statusLabel: 'Approved automatic',
      note: entry.notes,
      sourceUrl: entry.sourceUrl,
      logoSvg: logoDataUris.get(logoKeyForModel(reg.logo)) ?? '',
      logoLabel: `${entry.name} logo`,
    }
  })
  const pending = (proposals.addFreeModels ?? []).map((proposal) => {
    const reg = proposal.easternVendor ? modelRegistry.easternVendorLogos?.[proposal.easternVendor] : null
    return {
      lane: 'pending',
      key: `${proposal.provider}/${proposal.model}`,
      provider: proposal.provider,
      model: proposal.model,
      name: proposal.name || proposal.model,
      tier: proposal.tier,
      billingClass: proposal.billingClass,
      inputPricePerMillion: proposal.inputPricePerMillion,
      outputPricePerMillion: proposal.outputPricePerMillion,
      billingClassLabel: 'free ($0 input/$0 output); pending owner approval',
      statusLabel: 'Pending owner approval',
      note: proposal.notes || proposal.reason || 'Free eastern/open-weight candidate; not allowlisted and not auto-applied.',
      sourceUrl: proposal.sourceUrl,
      logoSvg: reg ? logoDataUris.get(logoKeyForModel(reg.logo)) ?? '' : '',
      logoLabel: `${proposal.name || proposal.model} logo`,
    }
  })
  const blocked = policy.bannedVendors.map((vendor) => {
    const reg = modelRegistry.blockedVendors[vendor.id]
    return {
      lane: 'blocked',
      key: vendor.id,
      provider: 'western-commercial',
      model: vendor.patterns.join(', '),
      name: vendor.label,
      tier: 'blocked',
      billingClass: 'blocked',
      inputPricePerMillion: null,
      outputPricePerMillion: null,
      billingClassLabel: 'Blocked by default; Leader-only triple-approved hard-task BYOK exception only',
      statusLabel: 'Blocked by default',
      note: 'Never automatic. Only Leader (kflow) may request a named hard-task exception with three fresh exact Approve UI cards, known prices, fresh remaining budget >= $60 and a single-use 30-minute grant enforced by the Host llm/stream guard.',
      sourceUrl: reg?.sourceUrl ?? '',
      logoSvg: logoDataUris.get(logoKeyForModel(reg.logo)) ?? '',
      logoLabel: `${vendor.label} logo`,
    }
  })
  const providers = providersData.providers.map((provider) => ({
    ...provider,
    logoSvg: logoDataUris.get(logoKeyForProvider(provider.id)) ?? '',
  }))
  const roles = rolesData.roles.map((role) => ({
    ...role,
    artSvg: renderRoleCharacterSvg(role.artId, 'currentColor', { inline: true }),
  }))
  return {
    schemaVersion: 1,
    generatedBy: 'scripts/generate-ai-model-flow.mjs',
    sources: [
      'capabilities/model-routing.json',
      'capabilities/model-discovery-proposals.json',
      'capabilities/agent-roles.json',
      'capabilities/recommended-providers.json',
      'docs/assets/logos/models/registry.json',
    ],
    policySummary: {
      version: policy.version,
      hardRule: policy.hardRule,
      approval: policy.approval,
      budgetRules: policy.budgetRules,
      priceCaps: policy.priceCaps,
      taskTiers: policy.taskTiers,
      discountRules: policy.discountRules,
      discovery: policy.discovery,
      benchmarkSources: policy.benchmarkSources,
      providerDocSources: policy.providerDocSources,
      policyNote: providersData.policyNote,
    },
    counts: {
      approved: approved.length,
      pending: pending.length,
      blocked: blocked.length,
      providers: providers.length,
      roles: roles.length,
    },
    models: { approved, pending, blocked },
    roles,
    providers,
    diagrams: {
      modelLight: dataUri(modelFlowLight),
      modelDark: dataUri(modelFlowDark),
      roleLight: dataUri(roleFlowLight),
      roleDark: dataUri(roleFlowDark),
    },
  }
}

export async function generateAiModelFlow({ write = true } = {}) {
  const { files } = await buildAllOutputs()
  if (write) {
    for (const [file, content] of files) {
      await fs.mkdir(path.dirname(file), { recursive: true })
      await fs.writeFile(file, content, 'utf8')
    }
  }
  return {
    files: [...files.keys()].map(rel),
    flowPaths: [rel(MODEL_FLOW_LIGHT), rel(MODEL_FLOW_DARK), rel(ROLE_FLOW_LIGHT), rel(ROLE_FLOW_DARK)],
    dashboardPath: rel(DASHBOARD_PATH),
    readmePath: rel(README_PATH),
  }
}

export async function checkAiModelFlow() {
  const problems = []
  const { files } = await buildAllOutputs()
  for (const [file, expected] of files) {
    let actual = null
    try { actual = await fs.readFile(file, 'utf8') } catch { actual = null }
    if (actual === null) problems.push(`missing ${rel(file)}`)
    else if (actual !== expected) problems.push(`${rel(file)} is stale; run node scripts/generate-ai-model-flow.mjs`)
  }
  const readme = await readText(README_PATH)
  for (const [label, start, end] of [
    ['AI-MODEL-FLOW', MODEL_MARKER_START, MODEL_MARKER_END],
    ['AI-ROLE-FLOW', ROLE_MARKER_START, ROLE_MARKER_END],
    ['AI-PROVIDER-DIRECTORY', PROVIDER_MARKER_START, PROVIDER_MARKER_END],
  ]) {
    const s = readme.indexOf(start)
    const e = readme.indexOf(end)
    if (s < 0 || e < 0 || e <= s) problems.push(`README.md missing ordered ${label} markers`)
  }
  return { problems }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const { problems } = await checkAiModelFlow()
    if (problems.length > 0) {
      console.error(problems.join('\n'))
      process.exit(1)
    }
    console.log('AI model flow, role visuals, provider directory, README sections and dashboard are up to date')
  } else {
    const result = await generateAiModelFlow({ write: true })
    console.log(`wrote ${result.files.length} generated outputs (${result.dashboardPath}, ${result.flowPaths.join(', ')}, README sections)`)
  }
}
