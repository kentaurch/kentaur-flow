#!/usr/bin/env node
/**
 * Generate the deterministic AI model routing flowchart and README model/logo
 * section from:
 *   - capabilities/model-routing.json
 *   - capabilities/model-discovery-proposals.json
 *   - docs/assets/logos/models/registry.json + SVG logo files
 *
 * Run with no args to write the SVG and update the marker-bounded README section.
 * Run with --check to fail when generated files/README are stale.
 */

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const POLICY_PATH = path.join(ROOT, 'capabilities', 'model-routing.json')
const PROPOSALS_PATH = path.join(ROOT, 'capabilities', 'model-discovery-proposals.json')
const REGISTRY_PATH = path.join(ROOT, 'docs', 'assets', 'logos', 'models', 'registry.json')
const LOGO_DIR = path.join(ROOT, 'docs', 'assets', 'logos', 'models')
const FLOW_PATH = path.join(ROOT, 'docs', 'assets', 'diagrams', 'ai-model-routing-flow.svg')
const README_PATH = path.join(ROOT, 'README.md')
const START_MARKER = '<!-- AI-MODEL-FLOW:START -->'
const END_MARKER = '<!-- AI-MODEL-FLOW:END -->'
const INSERT_BEFORE = '## Native Flow Graph, Keeper and Trainer tools'

const COLORS = {
  bg: '#F8FAFC', card: '#FFFFFF', ink: '#0F172A', muted: '#64748B', line: '#CBD5E1',
  blue: '#1D4ED8', blueSoft: '#EFF6FF', blueBorder: '#3B82F6',
  green: '#047857', greenSoft: '#ECFDF5', greenBorder: '#10B981',
  amber: '#B45309', amberSoft: '#FFFBEB', amberBorder: '#F59E0B',
  red: '#B91C1C', redSoft: '#FEF2F2', redBorder: '#EF4444',
  navy: '#0B1220', slate: '#334155',
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

async function readJson(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'))
}

function rel(file) {
  return path.relative(ROOT, file).split(path.sep).join('/')
}

function fmtPrice(value) {
  return Number(value).toFixed(3).replace(/0$/, '')
}

async function loadLogo(fileName, slug) {
  const file = path.join(LOGO_DIR, fileName)
  const raw = await fs.readFile(file, 'utf8')
  if (!/^<svg\b/i.test(raw.trim())) throw new Error(`${fileName} is not an SVG`)
  if (/<script\b|<foreignObject\b|<image\b|<style\b|\son[a-z]+\s*=|(?:xlink:)?href\s*=\s*"(?:https?:|data:)/i.test(raw)) {
    throw new Error(`${fileName} contains unsafe or external content`)
  }
  const viewBoxMatch = /viewBox="([^"]+)"/i.exec(raw)
  if (!viewBoxMatch) throw new Error(`${fileName} has no viewBox`)
  let inner = raw.replace(/^[\s\S]*?<svg\b[^>]*>/i, '').replace(/<\/svg>\s*$/i, '')
  const ids = [...inner.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1])
  for (const id of ids) {
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const replacement = `logo-${slug}-${id}`
    inner = inner.replace(new RegExp(`id="${escaped}"`, 'g'), `id="${replacement}"`)
    inner = inner.replace(new RegExp(`#${escaped}`, 'g'), `#${replacement}`)
  }
  return { viewBox: viewBoxMatch[1], inner: inner.trim() }
}

function box(x, y, w, h, { fill = COLORS.card, stroke = COLORS.line, rx = 14, sw = 1.5, dash = '' } = {}) {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`
}

function text(x, y, value, { size = 13, weight = 400, fill = COLORS.ink, anchor = 'start', family = 'Helvetica, Arial, sans-serif', spacing = '' } = {}) {
  return `<text x="${x}" y="${y}" font-family="${family}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${spacing ? ` letter-spacing="${spacing}"` : ''}>${esc(value)}</text>`
}

function arrow(d, { color = COLORS.slate, marker = 'arrow', dash = '' } = {}) {
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ''} marker-end="url(#${marker})"/>`
}

function useLogo(id, x, y, w, h) {
  return `<use href="#${id}" xlink:href="#${id}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet"/>`
}

function splitVendorLabel(label) {
  const parts = String(label).split(' / ')
  return { line1: parts[0], line2: parts.slice(1).join(' / ') }
}

async function buildFlowchart({ policy, proposals, registry }) {
  const approvedEntries = policy.allowlist.map((entry) => {
    const key = `${entry.provider}/${entry.model}`
    const reg = registry.approvedModels[key]
    if (!reg) throw new Error(`registry.approvedModels missing ${key}`)
    return { ...entry, key, reg }
  })
  const blocked = policy.bannedVendors.map((vendor) => {
    const reg = registry.blockedVendors[vendor.id]
    if (!reg) throw new Error(`registry.blockedVendors missing ${vendor.id}`)
    return { vendor, reg }
  })
  const discovered = (proposals.addFreeModels ?? []).map((proposal) => {
    const vendorKey = proposal.easternVendor
    const reg = vendorKey ? registry.easternVendorLogos?.[vendorKey] : null
    return { proposal, reg: reg ?? null }
  })

  const logoNames = new Map()
  for (const item of approvedEntries) logoNames.set(item.reg.logo, true)
  for (const item of blocked) logoNames.set(item.reg.logo, true)
  for (const item of discovered) if (item.reg?.logo) logoNames.set(item.reg.logo, true)

  const symbols = []
  for (const logo of [...logoNames.keys()].sort()) {
    const slug = logo.replace(/\.svg$/i, '').replace(/[^a-z0-9-]+/gi, '-').toLowerCase()
    const loaded = await loadLogo(logo, slug)
    symbols.push(`<symbol id="logo-${slug}" viewBox="${loaded.viewBox}" preserveAspectRatio="xMidYMid meet">${loaded.inner}</symbol>`)
  }
  const slugFor = (logo) => `logo-${logo.replace(/\.svg$/i, '').replace(/[^a-z0-9-]+/gi, '-').toLowerCase()}`

  const svgHeight = 1760 + Math.max(0, Math.ceil(discovered.length / 2) - 1) * 86
  const parts = []
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1440" height="${svgHeight}" viewBox="0 0 1440 ${svgHeight}" role="img" aria-labelledby="flow-title flow-desc">`)
  parts.push(`<title id="flow-title">Kentaur Flow AI model routing and budget policy</title>`)
  parts.push(`<desc id="flow-desc">Flowchart of tiered default-deny model routing: approved eastern/open-weight allowlist, free-first benchmark gate, remaining budget thresholds, price caps, blocked western vendors, Leader-only hard-task triple approval exception grants, Host stream guard and automatic discovery evidence.</desc>`)
  parts.push(`<defs>
    <marker id="arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="${COLORS.slate}"/></marker>
    <marker id="arrow-green" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="${COLORS.greenBorder}"/></marker>
    <marker id="arrow-red" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="${COLORS.redBorder}"/></marker>
    <marker id="arrow-blue" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="${COLORS.blueBorder}"/></marker>
    ${symbols.join('\n    ')}
  </defs>`)
  parts.push(box(0, 0, 1440, svgHeight, { fill: COLORS.bg, stroke: 'none', rx: 0, sw: 0 }))
  parts.push(text(60, 58, 'Kentaur Flow - AI Model Routing & Budget Policy', { size: 31, weight: 700, fill: COLORS.navy }))
  parts.push(text(60, 88, 'Default-deny · tiered task routing · free-first · eastern/open-weight allowlist · budget/price caps · discovery proposals · Leader-only hard-task BYOK exceptions', { size: 13.5, fill: COLORS.muted }))
  parts.push(box(60, 104, 350, 26, { fill: COLORS.blueSoft, stroke: COLORS.blueBorder, rx: 13, sw: 1 }))
  parts.push(text(235, 121, 'Policy v3 · Host llm/stream guard active', { size: 11.5, weight: 700, fill: COLORS.blue, anchor: 'middle' }))
  parts.push(box(424, 104, 380, 26, { fill: COLORS.greenSoft, stroke: COLORS.greenBorder, rx: 13, sw: 1 }))
  parts.push(text(614, 121, 'Normal >= $100 remaining · $60-$99 hard-only · < $60 blocked', { size: 11.5, weight: 700, fill: COLORS.green, anchor: 'middle' }))
  parts.push(box(818, 104, 380, 26, { fill: COLORS.amberSoft, stroke: COLORS.amberBorder, rx: 13, sw: 1 }))
  parts.push(text(1008, 121, 'Discovery writes proposals only · owner approval required', { size: 11.5, weight: 700, fill: COLORS.amber, anchor: 'middle' }))

  // Main allowed path
  parts.push(arrow('M 510 202 V 226'))
  parts.push(box(290, 140, 440, 62, { fill: COLORS.navy, stroke: COLORS.navy }))
  parts.push(text(510, 168, 'Task dispatch request', { size: 16, weight: 700, fill: '#FFFFFF', anchor: 'middle' }))
  parts.push(text(510, 188, 'from Coordinator / Orchestrator', { size: 11.5, fill: '#CBD5E1', anchor: 'middle' }))

  parts.push(arrow('M 510 294 V 320'))
  parts.push(box(290, 226, 440, 68, { fill: COLORS.blueSoft, stroke: COLORS.blueBorder }))
  parts.push(text(510, 252, '1. Classify taskTier', { size: 15.5, weight: 700, fill: COLORS.blue, anchor: 'middle' }))
  parts.push(text(510, 274, 'easy  ·  normal  ·  hard', { size: 12.5, fill: COLORS.slate, anchor: 'middle' }))

  parts.push(arrow('M 510 398 V 424'))
  parts.push(box(290, 320, 440, 78, { fill: COLORS.card, stroke: COLORS.blueBorder }))
  parts.push(text(510, 349, '2. Default-deny policy gate', { size: 15.5, weight: 700, fill: COLORS.navy, anchor: 'middle' }))
  parts.push(text(510, 371, 'Only owner-approved eastern/open-weight allowlisted routes run automatically', { size: 11.2, fill: COLORS.slate, anchor: 'middle' }))
  parts.push(text(510, 387, 'Western commercial vendors -> blocked lane at right', { size: 10.5, fill: COLORS.red, anchor: 'middle' }))

  // Allowlist card container
  parts.push(box(60, 424, 840, 156, { fill: COLORS.greenSoft, stroke: COLORS.greenBorder }))
  parts.push(text(78, 447, 'Owner-approved allowlist - automatic, free-first', { size: 14, weight: 700, fill: COLORS.green }))
  parts.push(text(882, 447, 'OPD policy: capabilities/model-routing.json v3', { size: 10.5, fill: COLORS.muted, anchor: 'end' }))
  const cardPositions = [[76, 456], [486, 456], [76, 528], [486, 528]]
  approvedEntries.forEach((entry, index) => {
    const [cx, cy] = cardPositions[index]
    parts.push(box(cx, cy, 398, 64, { fill: COLORS.card, stroke: '#A7F3D0', rx: 11, sw: 1 }))
    parts.push(useLogo(slugFor(entry.reg.logo), cx + 8, cy + 8, 48, 48))
    parts.push(text(cx + 64, cy + 24, entry.name, { size: 13, weight: 700, fill: COLORS.navy }))
    const price = entry.tier === 'free'
      ? 'OpenCode Go free endpoint · $0 input/$0 output · provider mark'
      : `${entry.provider}/${entry.model} · $${fmtPrice(entry.inputPricePerMillion)} in / $${fmtPrice(entry.outputPricePerMillion)} out per 1M`
    parts.push(text(cx + 64, cy + 42, price.length > 64 ? price.slice(0, 61) + '...' : price, { size: 9.8, fill: COLORS.muted }))
    const planLine = entry.tier === 'free'
      ? 'free route · $0/$0'
      : `${entry.plan ?? entry.billingClass} plan · ${entry.tier}`
    parts.push(text(cx + 64, cy + 56, planLine, { size: 9.2, fill: COLORS.green, weight: 700 }))
  })

  parts.push(arrow('M 510 580 V 612', { color: COLORS.greenBorder, marker: 'arrow-green' }))
  parts.push(box(235, 612, 560, 66, { fill: COLORS.card, stroke: COLORS.greenBorder }))
  parts.push(text(515, 639, '3. Free-first benchmark gate', { size: 14.5, weight: 700, fill: COLORS.green, anchor: 'middle' }))
  parts.push(text(515, 660, 'Free route: easy 0 · normal score >= 75 · hard score >= 85; missing/low score blocks free route', { size: 10.8, fill: COLORS.slate, anchor: 'middle' }))

  parts.push(arrow('M 515 678 V 704', { color: COLORS.greenBorder, marker: 'arrow-green' }))
  parts.push(box(235, 704, 560, 78, { fill: COLORS.card, stroke: COLORS.blueBorder }))
  parts.push(text(515, 732, '4. Remaining per-model budget & freshness gate', { size: 14.5, weight: 700, fill: COLORS.blue, anchor: 'middle' }))
  parts.push(text(515, 753, 'normal/easy >= $100   ·   $60-$99 = hard-task-only   ·   < $60 = blocked', { size: 11, fill: COLORS.slate, anchor: 'middle' }))
  parts.push(text(515, 771, 'unknown / stale / corrupt budget -> fail closed', { size: 10.5, fill: COLORS.red, anchor: 'middle' }))

  parts.push(arrow('M 515 782 V 808', { color: COLORS.greenBorder, marker: 'arrow-green' }))
  parts.push(box(235, 808, 560, 78, { fill: COLORS.card, stroke: COLORS.blueBorder }))
  parts.push(text(515, 836, '5. Price caps & task ceiling', { size: 14.5, weight: 700, fill: COLORS.blue, anchor: 'middle' }))
  parts.push(text(515, 857, 'normal <= $0.50 / $1.00 per 1M   ·   hard <= $2.00 / $5.00 per 1M', { size: 11, fill: COLORS.slate, anchor: 'middle' }))
  parts.push(text(515, 875, 'per-task <= $1.00   ·   unknown pricing blocked   ·   discounts rank eligible only', { size: 10.5, fill: COLORS.slate, anchor: 'middle' }))

  parts.push(arrow('M 515 886 V 912', { color: COLORS.greenBorder, marker: 'arrow-green' }))
  parts.push(box(235, 912, 560, 66, { fill: COLORS.greenSoft, stroke: COLORS.greenBorder }))
  parts.push(text(515, 939, '6. Apply allowlisted model (Coordinator/Orchestrator or Leader)', { size: 14, weight: 700, fill: COLORS.green, anchor: 'middle' }))
  parts.push(text(515, 960, 'taskTier + rationale + cited benchmarkEvidence · session-local · read-back verified', { size: 10.8, fill: COLORS.slate, anchor: 'middle' }))

  parts.push(arrow('M 515 978 V 1004', { color: COLORS.greenBorder, marker: 'arrow-green' }))
  parts.push(box(235, 1004, 560, 76, { fill: COLORS.navy, stroke: COLORS.navy }))
  parts.push(text(515, 1034, '7. Host llm/stream guard (primary synchronous gate)', { size: 14.5, weight: 700, fill: '#FFFFFF', anchor: 'middle' }))
  parts.push(text(515, 1056, 'allowlist / budget / price checks · exact session+role+model grant binding · fails closed', { size: 10.6, fill: '#CBD5E1', anchor: 'middle' }))

  parts.push(arrow('M 515 1080 V 1106', { color: COLORS.greenBorder, marker: 'arrow-green' }))
  parts.push(box(235, 1106, 560, 64, { fill: COLORS.greenSoft, stroke: COLORS.greenBorder }))
  parts.push(text(515, 1133, 'Stream allowed + audited', { size: 14.5, weight: 700, fill: COLORS.green, anchor: 'middle' }))
  parts.push(text(515, 1153, 'model-routing-audit.jsonl + model-routing-evidence.json · model-budget-audit.jsonl', { size: 10.4, fill: COLORS.slate, anchor: 'middle' }))

  // Blocked western lane and exception path (right column)
  parts.push(arrow('M 730 359 H 954', { color: COLORS.redBorder, marker: 'arrow-red' }))
  parts.push(box(954, 320, 426, 66, { fill: COLORS.redSoft, stroke: COLORS.redBorder }))
  parts.push(text(1167, 347, 'Western commercial vendors - blocked by default', { size: 14, weight: 700, fill: COLORS.red, anchor: 'middle' }))
  parts.push(text(1167, 368, 'never automatic · logos for identification only', { size: 10.5, fill: COLORS.red, anchor: 'middle' }))

  const blockedStartY = 398
  blocked.forEach((item, index) => {
    const col = index % 3
    const row = Math.floor(index / 3)
    const x = 960 + col * 138
    const y = blockedStartY + row * 72
    const { line1, line2 } = splitVendorLabel(item.vendor.label)
    parts.push(box(x, y, 132, 66, { fill: COLORS.card, stroke: '#FECACA', rx: 10, sw: 1 }))
    parts.push(useLogo(slugFor(item.reg.logo), x + 6, y + 12, 34, 38))
    parts.push(text(x + 43, y + 22, line1, { size: 9.6, weight: 700, fill: COLORS.navy }))
    if (line2) parts.push(text(x + 43, y + 35, line2.length > 22 ? line2.slice(0, 21) + '...' : line2, { size: 7.6, fill: COLORS.muted }))
    parts.push(text(x + 43, y + 50, 'blocked', { size: 8, weight: 700, fill: COLORS.red }))
  })
  parts.push(arrow('M 1167 684 V 700', { color: COLORS.redBorder, marker: 'arrow-red' }))
  parts.push(box(954, 700, 426, 86, { fill: COLORS.redSoft, stroke: COLORS.redBorder }))
  parts.push(text(1167, 727, 'Leader-only hard-task BYOK exception', { size: 14, weight: 700, fill: COLORS.red, anchor: 'middle' }))
  parts.push(text(1167, 747, 'taskTier: hard · named taskId · known prices', { size: 10.5, fill: COLORS.slate, anchor: 'middle' }))
  parts.push(text(1167, 765, 'fresh remaining budget >= $60 · Leader (kflow) only', { size: 10.5, fill: COLORS.slate, anchor: 'middle' }))

  parts.push(arrow('M 1167 786 V 810', { color: COLORS.redBorder, marker: 'arrow-red' }))
  parts.push(box(954, 810, 426, 72, { fill: COLORS.amberSoft, stroke: COLORS.amberBorder }))
  parts.push(text(1167, 837, 'Three consecutive fresh UI cards - exact Approve x3', { size: 13, weight: 700, fill: COLORS.amber, anchor: 'middle' }))
  parts.push(text(1167, 856, 'model/tier/vendor/role/session/task/reason/cost/budget', { size: 9.8, fill: COLORS.slate, anchor: 'middle' }))
  parts.push(text(1167, 872, 'any No/cancel/timeout/custom text/skip/unavailable UI aborts', { size: 9.8, fill: COLORS.red, anchor: 'middle' }))

  parts.push(arrow('M 1167 882 V 906', { color: COLORS.redBorder, marker: 'arrow-red' }))
  parts.push(box(954, 906, 426, 62, { fill: COLORS.card, stroke: COLORS.redBorder }))
  parts.push(text(1167, 932, 'Single-use 30-minute grant', { size: 13.5, weight: 700, fill: COLORS.red, anchor: 'middle' }))
  parts.push(text(1167, 952, 'model-approval-ledger.json · model-approval-audit.jsonl', { size: 10, fill: COLORS.muted, anchor: 'middle' }))

  parts.push(arrow('M 954 937 H 882 V 1042 H 795', { color: COLORS.redBorder, marker: 'arrow-red' }))
  parts.push(box(804, 1008, 128, 30, { fill: COLORS.card, stroke: COLORS.redBorder, rx: 8, sw: 1 }))
  parts.push(text(868, 1028, 'matching grant only', { size: 9.4, weight: 700, fill: COLORS.red, anchor: 'middle' }))

  // Bottom monitor / discovery
  const monitorBoxH = 342 + Math.max(0, Math.ceil(discovered.length / 2) - 1) * 86
  parts.push(box(60, 1212, 1320, monitorBoxH + 92, { fill: '#F1F5F9', stroke: COLORS.line, rx: 16, sw: 1 }))
  parts.push(text(80, 1245, 'Budget, audit and automatic discovery loop', { size: 17, weight: 700, fill: COLORS.navy }))
  parts.push(text(80, 1266, 'Evidence refreshes automatically; policy/allowlist changes require owner/Leader approval and are never silently applied.', { size: 11, fill: COLORS.muted }))

  // Left monitor box
  parts.push(box(78, 1282, 620, monitorBoxH, { fill: COLORS.card, stroke: COLORS.blueBorder, rx: 12, sw: 1.2 }))
  parts.push(text(96, 1310, 'Budget ledger & freshness', { size: 14, weight: 700, fill: COLORS.blue }))
  const budgetLines = [
    'Balance sources: provider API/CLI first -> authenticated dashboard -> owner-configured/manual',
    'Freshness defaults: API 60m · CLI 120m · dashboard 360m · owner/manual 30d',
    'Fail closed on unknown, stale, corrupt, below-floor budget or unknown pricing',
    'Per-task ceiling $1.00; discounts rank eligible models only; no eligibility promotion',
    'usage-recorded debits remainingUsd; model-budget-ledger.json + model-budget-audit.jsonl',
    'Current gates: Budget & freshness (4) and Price caps (5) in the main flow',
  ]
  budgetLines.forEach((line, index) => parts.push(text(96, 1338 + index * 24, '• ' + line, { size: 10.6, fill: COLORS.slate })))
  parts.push(box(96, 1506, 168, 56, { fill: COLORS.blueSoft, stroke: COLORS.blueBorder, rx: 10 }))
  parts.push(text(180, 1528, 'Provider API / CLI', { size: 11, weight: 700, fill: COLORS.blue, anchor: 'middle' }))
  parts.push(text(180, 1544, 'first choice', { size: 9.5, fill: COLORS.muted, anchor: 'middle' }))
  parts.push(arrow('M 264 1534 H 294', { color: COLORS.blueBorder, marker: 'arrow-blue' }))
  parts.push(box(300, 1506, 180, 56, { fill: COLORS.amberSoft, stroke: COLORS.amberBorder, rx: 10 }))
  parts.push(text(390, 1528, 'Dashboard / manual', { size: 11, weight: 700, fill: COLORS.amber, anchor: 'middle' }))
  parts.push(text(390, 1544, 'fallback source', { size: 9.5, fill: COLORS.muted, anchor: 'middle' }))
  parts.push(arrow('M 480 1534 H 508', { color: COLORS.greenBorder, marker: 'arrow-green' }))
  parts.push(box(514, 1501, 166, 66, { fill: COLORS.greenSoft, stroke: COLORS.greenBorder, rx: 10 }))
  parts.push(text(597, 1525, 'Budget ledger', { size: 11.5, weight: 700, fill: COLORS.green, anchor: 'middle' }))
  parts.push(text(597, 1542, 'remaining + fresh?', { size: 9.5, fill: COLORS.muted, anchor: 'middle' }))
  parts.push(text(597, 1556, 'fail closed if unknown', { size: 8.8, fill: COLORS.red, anchor: 'middle' }))
  parts.push(text(96, 1603, 'Provider balance snapshot freshness is enforced at selection and at the Host stream guard.', { size: 10, fill: COLORS.muted }))

  // Right monitor box
  parts.push(box(724, 1282, 638, monitorBoxH, { fill: COLORS.card, stroke: COLORS.amberBorder, rx: 12, sw: 1.2 }))
  parts.push(text(742, 1310, 'Automatic model discovery - evidence only (Host timer every 360m)', { size: 13.4, weight: 700, fill: COLORS.amber }))
  const discoveryLines = [
    '1. Host live model catalog + OpenRouter public /models (pinned public-apis lookup first)',
    '2. Filter: free + eastern/open-weight only; exclude western commercial and paid routes',
    '3. Write model-discovery-snapshot.json + model-discovery-proposals.json + audit',
    '4. Owner approval required; no auto-apply to policy/allowlist/defaults',
  ]
  discoveryLines.forEach((line, index) => parts.push(text(742, 1338 + index * 24, line, { size: 10.6, fill: COLORS.slate })))
  parts.push(text(742, 1458, 'Current discovered free models - pending owner approval', { size: 12, weight: 700, fill: COLORS.amber }))
  const discY = 1474
  const discCardW = 292
  discovered.forEach((item, index) => {
    const col = index % 2
    const row = Math.floor(index / 2)
    const x = 742 + col * (discCardW + 14)
    const y = discY + row * 86
    parts.push(box(x, y, discCardW, 76, { fill: COLORS.amberSoft, stroke: COLORS.amberBorder, rx: 10, sw: 1 }))
    if (item.reg?.logo) parts.push(useLogo(slugFor(item.reg.logo), x + 8, y + 14, 44, 44))
    else {
      parts.push(box(x + 8, y + 14, 44, 44, { fill: COLORS.amberSoft, stroke: COLORS.amberBorder, rx: 8 }))
      parts.push(text(x + 30, y + 42, '?', { size: 18, weight: 700, fill: COLORS.amber, anchor: 'middle' }))
    }
    const label = item.proposal.name || item.proposal.model
    parts.push(text(x + 60, y + 29, label.length > 34 ? label.slice(0, 31) + '...' : label, { size: 10.6, weight: 700, fill: COLORS.navy }))
    const modelLine = item.proposal.model.length > 38 ? item.proposal.model.slice(0, 35) + '...' : item.proposal.model
    parts.push(text(x + 60, y + 45, modelLine, { size: 8.8, fill: COLORS.muted }))
    parts.push(text(x + 60, y + 61, 'PENDING OWNER APPROVAL · free · $0/$0', { size: 8.4, weight: 700, fill: COLORS.amber }))
  })
  const discRows = Math.max(1, Math.ceil(discovered.length / 2))
  const notesY = discY + discRows * 86 + 18
  if (discovered.length === 0) {
    parts.push(text(742, discY + 30, 'No free candidates pending owner approval in the committed snapshot.', { size: 10.6, fill: COLORS.muted }))
  }
  parts.push(text(742, notesY, 'Fallback: official parent/provider logo with exact model label, else labeled badge + note.', { size: 9.6, fill: COLORS.muted }))
  parts.push(text(742, notesY + 18, 'Refresh command: node scripts/model-policy-refresh.mjs --network (never auto-approves).', { size: 9.6, fill: COLORS.muted }))

  // Footer
  const outerBottom = 1212 + monitorBoxH + 92
  const footerLineY = outerBottom + 22
  parts.push(`<line x1="60" y1="${footerLineY}" x2="1380" y2="${footerLineY}" stroke="${COLORS.line}" stroke-width="1"/>`)
  parts.push(text(60, footerLineY + 27, 'Audit/evidence files under <DSH_HOME>/kflow-runs/: model-routing-audit.jsonl · model-routing-evidence.json · model-budget-ledger.json · model-budget-audit.jsonl', { size: 10.3, fill: COLORS.slate }))
  parts.push(text(60, footerLineY + 46, 'model-approval-ledger.json · model-approval-audit.jsonl · model-discovery-snapshot.json · model-discovery-proposals.json · model-discovery-audit.jsonl', { size: 10.3, fill: COLORS.slate }))
  parts.push(text(60, footerLineY + 70, 'Generated by scripts/generate-ai-model-flow.mjs from capabilities/model-routing.json, capabilities/model-discovery-proposals.json and docs/assets/logos/models/registry.json', { size: 9.5, fill: COLORS.muted }))
  parts.push('</svg>\n')
  return parts.join('\n')
}

function logoImg(file, alt) {
  if (!file) return '`no official logo registry entry`'
  return `<img src="docs/assets/logos/models/${esc(file)}" alt="${esc(alt)} logo" height="34">`
}

function buildReadmeSection({ policy, proposals, registry }) {
  const lines = []
  lines.push(START_MARKER)
  lines.push('## AI model routing flow and model logos')
  lines.push('')
  lines.push('![Kentaur Flow AI model routing and budget policy flowchart](docs/assets/diagrams/ai-model-routing-flow.svg)')
  lines.push('')
  lines.push('The flowchart and model tables in this section are generated from the versioned policy, current discovery proposals and the model logo registry. They show the hard default-deny gate, free-first benchmark checks, per-model remaining-budget thresholds, price caps, Leader-only hard-task BYOK exception path, Host `llm/stream` guard, and the automatic evidence/discovery loop that never auto-applies policy changes.')
  lines.push('')
  lines.push('### Approved automatic allowlist')
  lines.push('')
  lines.push('| Logo | Model | Route | Billing / pricing |')
  lines.push('|---|---|---|---|')
  for (const entry of policy.allowlist) {
    const key = `${entry.provider}/${entry.model}`
    const reg = registry.approvedModels[key]
    if (!reg) throw new Error(`registry.approvedModels missing ${key}`)
    const price = entry.tier === 'free'
      ? 'free ($0 input/$0 output); OpenCode Go provider mark'
      : `$${fmtPrice(entry.inputPricePerMillion)} input / $${fmtPrice(entry.outputPricePerMillion)} output per 1M · ${entry.plan ?? entry.billingClass} plan`
    lines.push(`| ${logoImg(reg.logo, entry.name)} | **${esc(entry.name)}** | \`${esc(key)}\` | ${esc(price)} |`)
  }
  lines.push('')
  lines.push('### Discovered free models - pending owner approval')
  lines.push('')
  const discovered = proposals.addFreeModels ?? []
  if (discovered.length === 0) {
    lines.push('No free eastern/open-weight proposals are currently recorded in `capabilities/model-discovery-proposals.json`.')
  } else {
    lines.push('| Logo | Model | Provider / source | Status |')
    lines.push('|---|---|---|---|')
    for (const proposal of discovered) {
      const reg = proposal.easternVendor ? registry.easternVendorLogos?.[proposal.easternVendor] : null
      lines.push(`| ${logoImg(reg?.logo, proposal.name || proposal.model)} | **${esc(proposal.name || proposal.model)}** <br>\`${esc(proposal.model)}\` | \`${esc(proposal.provider)}\` / \`${esc(proposal.sourceUrl)}\` | Pending owner approval; not allowlisted, not auto-applied |`)
    }
  }
  lines.push('')
  lines.push('### Blocked western commercial vendors')
  lines.push('')
  lines.push('Default-deny for automatic routing. A named western/non-eastern model may be used only for a hard-task BYOK exception after Leader-only triple UI approval (`taskTier: hard`, named `taskId`, known prices, >= $60 verified remaining budget, three fresh exact `Approve` cards, single-use 30-minute grant enforced by the Host `llm/stream` guard).')
  lines.push('')
  lines.push('| Logo | Vendor group | Default status |')
  lines.push('|---|---|---|')
  for (const vendor of policy.bannedVendors) {
    const reg = registry.blockedVendors[vendor.id]
    if (!reg) throw new Error(`registry.blockedVendors missing ${vendor.id}`)
    lines.push(`| ${logoImg(reg.logo, vendor.label)} | **${esc(vendor.label)}** | Blocked by default; Leader hard-task BYOK exception only |`)
  }
  lines.push('')
  lines.push('**Budget and freshness:** normal/easy paid routes need fresh remaining per-model budget >= $100; $60-$99 is hard-task-only; below $60, unknown, stale or corrupt budget, unknown pricing, over-cap pricing or estimated task cost over $1 is blocked. Normal price caps are $0.50 input / $1.00 output per 1M; hard caps are $2.00 / $5.00 per 1M; discounts rank eligible models only.')
  lines.push('')
  lines.push('**Authorities:** Coordinator (`orchestrator`) and Leader may select/switch allowlisted tiered models during dispatch within policy; Coordinator cannot request or approve exceptions. Only Leader may request a hard-task BYOK exception. **Audit/evidence:** `model-routing-audit.jsonl`, `model-routing-evidence.json`, `model-budget-ledger.json`, `model-budget-audit.jsonl`, `model-approval-ledger.json`, `model-approval-audit.jsonl`, `model-discovery-snapshot.json`, `model-discovery-proposals.json`, `model-discovery-audit.jsonl` under `<DSH_HOME>/kflow-runs/` (discovery proposals snapshot: `capabilities/model-discovery-proposals.json`).')
  lines.push('')
  lines.push('_Generated by `node scripts/generate-ai-model-flow.mjs` from `capabilities/model-routing.json`, `capabilities/model-discovery-proposals.json` and `docs/assets/logos/models/registry.json`. Model marks are used for identification only; see `THIRD_PARTY_NOTICES.md`._')
  lines.push(END_MARKER)
  return lines.join('\n')
}

function applyReadmeSection(readme, section) {
  const start = readme.indexOf(START_MARKER)
  const end = readme.indexOf(END_MARKER)
  if (start >= 0 && end > start) {
    return readme.slice(0, start) + section + readme.slice(end + END_MARKER.length)
  }
  const target = readme.indexOf(INSERT_BEFORE)
  if (target < 0) throw new Error(`could not find README insertion point: ${INSERT_BEFORE}`)
  return readme.slice(0, target) + section + '\n\n' + readme.slice(target)
}

export async function generateAiModelFlow({ write = true } = {}) {
  const [policy, proposals, registry, readme] = await Promise.all([
    readJson(POLICY_PATH), readJson(PROPOSALS_PATH), readJson(REGISTRY_PATH), fs.readFile(README_PATH, 'utf8'),
  ])
  const flowchart = await buildFlowchart({ policy, proposals, registry })
  const section = buildReadmeSection({ policy, proposals, registry })
  const updatedReadme = applyReadmeSection(readme, section)
  if (write) {
    await fs.mkdir(path.dirname(FLOW_PATH), { recursive: true })
    await fs.writeFile(FLOW_PATH, flowchart, 'utf8')
    await fs.writeFile(README_PATH, updatedReadme, 'utf8')
  }
  return { flowchart, updatedReadme, section, flowPath: rel(FLOW_PATH), readmePath: rel(README_PATH) }
}

export async function checkAiModelFlow() {
  const problems = []
  const [policy, proposals, registry, readme] = await Promise.all([
    readJson(POLICY_PATH), readJson(PROPOSALS_PATH), readJson(REGISTRY_PATH), fs.readFile(README_PATH, 'utf8'),
  ])
  const expectedFlow = await buildFlowchart({ policy, proposals, registry })
  const expectedReadme = applyReadmeSection(readme, buildReadmeSection({ policy, proposals, registry }))
  let actualFlow = ''
  try { actualFlow = await fs.readFile(FLOW_PATH, 'utf8') } catch { problems.push(`missing ${rel(FLOW_PATH)}`) }
  if (actualFlow && actualFlow !== expectedFlow) problems.push(`${rel(FLOW_PATH)} is stale; run node scripts/generate-ai-model-flow.mjs`)
  if (readme !== expectedReadme) problems.push('README.md AI model flow section is missing or stale; run node scripts/generate-ai-model-flow.mjs')
  for (const item of policy.allowlist) {
    const key = `${item.provider}/${item.model}`
    const reg = registry.approvedModels[key]
    if (!reg) problems.push(`registry.approvedModels missing ${key}`)
    else if (!(await fs.readFile(path.join(LOGO_DIR, reg.logo)).catch(() => null))) problems.push(`missing logo file ${reg.logo}`)
  }
  for (const vendor of policy.bannedVendors) {
    const reg = registry.blockedVendors[vendor.id]
    if (!reg) problems.push(`registry.blockedVendors missing ${vendor.id}`)
    else if (!(await fs.readFile(path.join(LOGO_DIR, reg.logo)).catch(() => null))) problems.push(`missing logo file ${reg.logo}`)
  }
  for (const proposal of proposals.addFreeModels ?? []) {
    const reg = proposal.easternVendor ? registry.easternVendorLogos?.[proposal.easternVendor] : null
    if (!reg) problems.push(`easternVendorLogos missing for discovered free model ${proposal.provider}/${proposal.model}`)
    else if (!(await fs.readFile(path.join(LOGO_DIR, reg.logo)).catch(() => null))) problems.push(`missing logo file ${reg.logo}`)
  }
  if (!readme.includes('AI model routing flow and model logos')) problems.push('README.md missing AI model routing flow section')
  return { problems }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check')
  if (check) {
    const { problems } = await checkAiModelFlow()
    if (problems.length > 0) {
      console.error(problems.join('\n'))
      process.exit(1)
    }
    console.log('AI model flow and README section are up to date')
  } else {
    const result = await generateAiModelFlow({ write: true })
    console.log(`wrote ${result.flowPath} and updated ${result.readmePath}`)
  }
}
