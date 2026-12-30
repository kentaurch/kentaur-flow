#!/usr/bin/env node
/**
 * Generate opencode-kentaur-flow/skills from the canonical root skills/ tree.
 *
 * Transformations:
 *   - apply the DSH -> OpenCode tool-name map (without double-prefixing names
 *     that already carry `kentaur_flow_`);
 *   - replace DSH-only bridge guard wording with the OpenCode adapter contract;
 *   - inject the shared OpenCode adapter note after frontmatter (or at the top
 *     of reference files);
 *   - copy the one intentional adapter-specific override
 *     (dsh-coordinator/references/bridge-protocol.md).
 *
 * Run with no arguments to write generated files; run with `--check` to fail
 * with a diff list when the checked-in generated tree is stale or not
 * idempotent. Writes are deterministic (sorted traversal, LF endings).
 */

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
export const SOURCE_SKILLS_DIR = path.join(ROOT, 'skills')
export const GENERATED_SKILLS_DIR = path.join(ROOT, 'opencode-kentaur-flow', 'skills')
const OVERRIDES_DIR = path.join(ROOT, 'scripts', 'skill-overrides')

export const OPENCODE_ADAPTER_NOTE = "This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, `kentaur_flow_trainer_lesson_search`, `kentaur_flow_trainer_lesson_add`, `kentaur_flow_trainer_proposal_create`, `kentaur_flow_trainer_proposal_approve`, plus OpenCode agents/subagents/commands. Only Leader (`kentaur-leader`, KFlow Mode) may call `question`/`ask_user_question` or display any human question/approval card; every other agent denies those tools and must return a structured `DECISION REQUEST` (context, exact question, options with `[RECOMMENDED]`, recommendation/why, evidence/rule IDs, impact) through Coordinator to Leader. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_*` including `session_bridge_bootstrap_roles`/`session_bridge_select_model`/`session_bridge_verify_roles`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator/bridge when available. This adapter cannot create/rename/workgroup/archive/quarantine sessions, select models, route Leader-session approval cards, or provide Playwright target approval. Model policy when coordinated through the DSH bridge: tiered default-deny for every role/subagent/default/harness route. Auto allowlist only eastern/open-weight `opencode-go/beam-contributor`, `iceman-contributor-free` (free/$0), `deepseek-v4.1-flash` ($0.15/$0.60 per 1M) and `hy4-flash` ($0.07/$0.281 per 1M); stale aliases excluded. Western commercial vendors (Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT/GPT, Microsoft, Mistral, xAI, Meta/Llama, Amazon, Cohere) are banned by default; `opencode-zen-free` excluded; non-allowlisted/western routes require Leader hard-task triple approval. Free-first; free normal/hard need benchmark score >=75/85; normal >= $100 remaining per-model budget, $60-$99 hard-only, < $60/unknown/stale/over-cap/unknown-price blocked; caps normal $0.50/$1, hard $2/$5 per 1M, $1/task; discounts rank eligible only. Coordinator/Orchestrator and Leader may apply allowlisted tiered changes with rationale/cited evidence; Coordinator cannot request/approve exceptions. Non-allowlisted/western hard-task BYOK exceptions require Leader only + `taskTier: hard` + taskId + known prices + >= $60 budget, three fresh UI cards exact `Approve` (any abort fails closed), single-use 30-min grant in `<DSH_HOME>/kflow-runs/model-approval-ledger.json` audited in `model-approval-audit.jsonl`, and Host `llm/stream` guard; allowlisted changes audit to `model-routing-audit.jsonl` + `model-routing-evidence.json`, budgets `model-budget-ledger.json`, discovery `model-discovery-proposals.json`. Leader selects allowlisted tiered models automatically; one batch approval card approves session creation only. Playwright target approval is Leader-only direct via DSH for the QA/Tester session (no human card); denied/unavailable -> QA records UI/smoke `BLOCKED`. Prefer a DSH Coordinator for those actions. Leader (`kentaur-leader`, KFlow Mode) has read-only project tools plus `websearch`/`webfetch`/Desktop `browser`; Researcher (`kentaur-researcher`, Research Mode) shares internet access with Leader and both save sourced findings via Keeper research records. All other roles are denied internet tools. Pentester (`kentaur-pentester`, Cybersecurity Mode) is read-only, local-only and non-destructive; Trainer (`kentaur-trainer`, Teaching Mode) maintains versioned lessons and proposals (Leader-session approval requires DSH Host routing; local OpenCode permission prompt is not Leader-session approval). QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent (`kentaur-keeper`, Custodian Mode) mirrors Keeper records to project `.kentaur-flow/keeper/*.md` plus the JSON store; rulebook approval requires DSH Leader-session routing where available. Session start order: auto-detect/review the current workspace (never ask for a directory when workspace is known), confirm workspace, ask auto vs manual role-session provisioning, select allowlisted eastern/open-weight models automatically with tier/budget/price checks and cited evidence (no human model-choice card; non-allowlisted/western hard-task exceptions are Leader-only x3 fresh UI approval), verify preset/cwd/permission/model/title (this adapter has no archive/quarantine/model tools; report limits honestly), then ask the goal and brainstorm with human approval before dispatch."

const TOOL_NAME_RULES = [["(?<!kentaur_flow_)\\bask_user_question\\b", "question"], ["(?<!kentaur_flow_)\\bsession_bridge_read_tail\\b", "kentaur_flow_session_context"], ["(?<!kentaur_flow_)\\bsession_bridge_inspect\\b", "kentaur_flow_session_inspect"], ["(?<!kentaur_flow_)\\bsession_bridge_send\\b", "kentaur_flow_session_send"], ["(?<!kentaur_flow_)\\bsession_bridge_list\\b", "kentaur_flow_session_list"], ["(?<!kentaur_flow_)\\bflow_graph_status\\b", "kentaur_flow_graph_status"], ["(?<!kentaur_flow_)\\bflow_graph_index\\b", "kentaur_flow_graph_index"], ["(?<!kentaur_flow_)\\bflow_graph_query\\b", "kentaur_flow_graph_query"], ["(?<!kentaur_flow_)\\bflow_graph_node\\b", "kentaur_flow_graph_node"], ["(?<!kentaur_flow_)\\bflow_graph_neighbors\\b", "kentaur_flow_graph_neighbors"], ["(?<!kentaur_flow_)\\bflow_graph_path\\b", "kentaur_flow_graph_path"], ["(?<!kentaur_flow_)\\bflow_graph_summary\\b", "kentaur_flow_graph_summary"], ["(?<!kentaur_flow_)\\bflow_memory_brief\\b", "kentaur_flow_memory_brief"], ["(?<!kentaur_flow_)\\bflow_keeper_add\\b", "kentaur_flow_keeper_add"], ["(?<!kentaur_flow_)\\bflow_keeper_search\\b", "kentaur_flow_keeper_search"], ["(?<!kentaur_flow_)\\bflow_keeper_get\\b", "kentaur_flow_keeper_get"], ["(?<!kentaur_flow_)\\brulebook_read\\b", "kentaur_flow_rulebook_read"], ["(?<!kentaur_flow_)\\brulebook_search\\b", "kentaur_flow_rulebook_search"], ["(?<!kentaur_flow_)\\brulebook_add\\b", "kentaur_flow_rulebook_add"], ["(?<!kentaur_flow_)\\brulebook_update\\b", "kentaur_flow_rulebook_update"], ["(?<!kentaur_flow_)\\bqa_evidence_write\\b", "kentaur_flow_qa_evidence_write"], ["(?<!kentaur_flow_)\\bkflow_preflight\\b", "kentaur_flow_preflight"], ["(?<!kentaur_flow_)\\bflow_keeper_\\*", "kentaur_flow_keeper_*"], ["(?<!kentaur_flow_)\\bflow_graph_\\*", "kentaur_flow_graph_*"], ["(?<!kentaur_flow_)\\brulebook_\\*", "kentaur_flow_rulebook_*"]]

const SENTENCE_REPLACEMENTS = [
  ["* **Cursor & guards:** Record `preCursor` and pass `afterSeq` when waiting/reading. Verify targets with `session_bridge_inspect`; `session_bridge_send` requires `expectedCwd`/`expectedAgentPreset`/`expectedPermission`. Mismatch goes to Leader only; never show a non-Leader card; pause/report honestly.", "* **Cursor & guards (OpenCode adapter):** `kentaur_flow_session_send` accepts optional `expectedTitle`, `expectedAgent` and `expectedDirectory` guards and refuses a mismatch with no send (no interactive UI prompt). There is no wait/cursor or raw tool-evidence tool; re-read with `kentaur_flow_session_context`/`inspect`. Never show a human card; return blockers/decisions as a structured `DECISION REQUEST` through Coordinator to Leader."],
  ["* **Bridge loops:** Leader→Coordinator→Designer/Editors/QA via harness-aware `session_bridge_send` with mandatory `expectedCwd`/`expectedAgentPreset`/`expectedPermission`; mismatch prompts Fix first / Proceed once / Stop (only exact Proceed once sends once; no answer/custom text pauses). Record `preCursor`, wait with `afterSeq`, audit via `session_bridge_read_evidence`; root sessions only.", "* **Bridge loops (OpenCode adapter):** Leader→Coordinator→Designer/Editors/QA via `kentaur_flow_session_send` with optional `expectedTitle`/`expectedAgent`/`expectedDirectory`; mismatch refuses with no send (no interactive UI prompt). There is no wait/cursor/raw evidence tool; use `kentaur_flow_session_context` reads and report unavailable verification honestly."],
]
const LINE_REPLACEMENTS = [
  [/^\* \*\*Allowed bridge calls:\*\*.*$/m, "* **Allowed bridge calls (OpenCode adapter):** `kentaur_flow_session_list`, `inspect`, `context`, `send` only. DSH-only `session_bridge_*` tools (harness listing, create/rename, models/select_model, bootstrap/verify, wait/raw evidence) are unavailable here; report limits honestly or coordinate via a DSH bridge. Never call `question` outside Leader; return blockers as structured `DECISION REQUEST`s to Leader."],
  [/^\* \*\*Sessions & model routing:\*\*.*$/m, "* **Sessions & model routing (OpenCode adapter):** This adapter cannot create/rename/workgroup/archive/quarantine sessions or select models; report those limits honestly or coordinate via DSH. Tiered default-deny: auto allowlist only eastern/open-weight `opencode-go/beam-contributor`, `iceman-contributor-free` (free/$0), `deepseek-v4.1-flash`, `hy4-flash` (stale aliases excluded); western commercial vendors banned by default; `opencode-zen-free` excluded; non-allowlisted/western requires Leader hard-task triple approval. Free-first; free normal/hard score >=75/85; normal >= $100 remaining per-model budget, $60-$99 hard-only, < $60/unknown/stale/over-cap blocked; caps normal $0.50/$1, hard $2/$5 per 1M, $1/task; discounts rank eligible only. Coordinator/Orchestrator and Leader may apply allowlisted tiered changes through `session_bridge_select_model` when DSH is connected; Coordinator cannot request/approve exceptions. Non-allowlisted/western hard-task BYOK exceptions require Leader only + `taskTier: hard` + taskId + known prices + >= $60 budget, three fresh UI cards exact `Approve` (any abort fails closed), single-use 30-min grant in `kflow-runs/model-approval-ledger.json` audited in `model-approval-audit.jsonl`, Host `llm/stream` guard; allowlisted changes audit `model-routing-audit.jsonl` + `model-routing-evidence.json`, budgets `model-budget-ledger.json`, discovery `model-discovery-proposals.json`."],
  [/^\* \*\*Playwright\/approvals:\*\*.*$/m, "* **Playwright/approvals (OpenCode adapter):** QA/EGM and Tester never display human cards. Target approval is Leader-only direct via DSH `playwright_target_approve({ target, sessionId: <QA root id> })` (inherited by Tester, TTL, blocked-port checks, no human card); this adapter does not provide it. Request through Coordinator to Leader when DSH bridge is available; otherwise record live UI/smoke checks `BLOCKED` and continue. Cross-session rulebook/Trainer approval cards also require DSH Host routing; local OpenCode permission prompts are not Leader-session approval."],
  [/^\* \*\*Errors:\*\*.*$/m, "* **Errors (OpenCode adapter):** retry transient read-only failures once after verifying state; 403/context overflow/stall/wrong folder/unanswered pause honestly; never fabricate. Model failure -> use DSH Leader/Coordinator to switch to the next eligible allowlisted task-fit model in same tier or report `BLOCKED`; non-allowlisted/western fallback needs Leader-only hard-task triple approval."],
  [/^\* The Leader \(`kflow`\) may send you a rule\/taste question.*$/m, "* The Leader (`kentaur-leader`) may send you a rule/taste question when a rule is unclear. Read it with `kentaur_flow_session_inspect` / `kentaur_flow_session_context` and reply with `kentaur_flow_session_send` using optional `expectedTitle`, `expectedAgent` and `expectedDirectory` guards; a mismatch refuses the send with no change. If a route/region/context error or stall blocks the reply, pause and report honestly; never fabricate."],
  [/^   - \*\*Leader-session human approval:\*\*.*$/m, "   - **Approval (OpenCode adapter):** OpenCode's local permission prompt cannot be routed to the Leader session; use a DSH Host bridge for Leader-only exact `Approve` or report `BLOCKED` rather than treating a local prompt as Leader approval. If no unique DSH Leader exists, fail closed with no file change; reject/skip/custom text cancels; over-cap writes are refused loudly."],
  [/^5\. Call `trainer_proposal_approve`.*$/m, "5. Call `kentaur_flow_trainer_proposal_approve` for the approval step; this OpenCode adapter's local permission prompt cannot be routed to the Leader session, so use a DSH Host bridge for Leader-only exact `Approve` (or report `BLOCKED`) and never call `question` or display a human card. Only exact Leader-session **Approve** applies the override; Reject/no answer/custom text applies nothing. Preserve version numbers and rollback history."],
]

const GLOBAL_PHRASE_REPLACEMENTS = [
  ['mandatory-guarded', 'guarded'],
]

function applyToolNameMap(text) {
  let out = text
  for (const [pattern, replacement] of TOOL_NAME_RULES) out = out.replace(new RegExp(pattern, 'g'), replacement)
  return out
}

function applyAdapterTransforms(text) {
  let out = applyToolNameMap(text)
  for (const [from, to] of SENTENCE_REPLACEMENTS) out = out.split(from).join(to)
  for (const [pattern, replacement] of LINE_REPLACEMENTS) out = out.replace(pattern, replacement)
  for (const [from, to] of GLOBAL_PHRASE_REPLACEMENTS) out = out.split(from).join(to)
  return out
}

function injectAdapterNote(text) {
  const note = `> **OpenCode adapter:** ${OPENCODE_ADAPTER_NOTE}`
  if (text.startsWith('---\n')) {
    const end = text.indexOf('\n---\n', 4)
    if (end !== -1) {
      const head = text.slice(0, end + '\n---\n'.length)
      const tail = text.slice(end + '\n---\n'.length)
      return `${head}\n${note}\n${tail}`
    }
  }
  return `${note}\n\n${text}`
}

async function walkFiles(dir, base = dir) {
  let entries = []
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const out = []
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...await walkFiles(full, base))
    else if (entry.isFile()) out.push(path.relative(base, full).split(path.sep).join('/'))
  }
  return out
}

export async function generateOpenCodeSkills({
  sourceDir = SOURCE_SKILLS_DIR,
  outputDir = GENERATED_SKILLS_DIR,
  overridesDir = OVERRIDES_DIR,
} = {}) {
  const relativeFiles = await walkFiles(sourceDir)
  const overrideFiles = await walkFiles(overridesDir)
  const allPaths = [...new Set([...relativeFiles, ...overrideFiles])].sort()
  const outputs = new Map()
  for (const rel of allPaths) {
    if (!rel.endsWith('.md')) continue
    if (overrideFiles.includes(rel)) {
      outputs.set(rel, await fs.readFile(path.join(overridesDir, rel), 'utf8'))
      continue
    }
    const rootText = await fs.readFile(path.join(sourceDir, rel), 'utf8')
    outputs.set(rel, injectAdapterNote(applyAdapterTransforms(rootText)))
  }
  await fs.rm(outputDir, { recursive: true, force: true })
  for (const [rel, content] of outputs) {
    const target = path.join(outputDir, ...rel.split('/'))
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.writeFile(target, content, 'utf8')
  }
  return { files: outputs.size, relativeFiles: [...outputs.keys()] }
}

export async function checkOpenCodeSkills({
  sourceDir = SOURCE_SKILLS_DIR,
  outputDir = GENERATED_SKILLS_DIR,
  overridesDir = OVERRIDES_DIR,
} = {}) {
  const problems = []
  const expected = new Map()
  const relativeFiles = await walkFiles(sourceDir)
  const overrideFiles = await walkFiles(overridesDir)
  for (const rel of [...new Set([...relativeFiles, ...overrideFiles])].sort()) {
    if (!rel.endsWith('.md')) continue
    if (overrideFiles.includes(rel)) {
      expected.set(rel, await fs.readFile(path.join(overridesDir, rel), 'utf8'))
    } else {
      const rootText = await fs.readFile(path.join(sourceDir, rel), 'utf8')
      expected.set(rel, injectAdapterNote(applyAdapterTransforms(rootText)))
    }
  }
  const actualFiles = await walkFiles(outputDir)
  const expectedNames = new Set(expected.keys())
  const actualNames = new Set(actualFiles)
  for (const rel of expectedNames) {
    if (!actualNames.has(rel)) {
      problems.push(`missing generated skill file: ${rel}`)
      continue
    }
    const actual = await fs.readFile(path.join(outputDir, ...rel.split('/')), 'utf8')
    if (actual !== expected.get(rel)) problems.push(`stale generated skill file: ${rel}`)
  }
  for (const rel of actualNames) {
    if (!expectedNames.has(rel)) problems.push(`unexpected generated skill file: ${rel}`)
  }
  return { problems, expected: expected.size, actual: actualFiles.length }
}

async function main() {
  const check = process.argv.includes('--check')
  if (check) {
    const result = await checkOpenCodeSkills()
    if (result.problems.length > 0) {
      for (const problem of result.problems) console.error(`FAIL  ${problem}`)
      console.error(`opencode skills generation out of date (${result.problems.length} problem(s)); run node scripts/generate-opencode-skills.mjs`)
      process.exitCode = 1
      return
    }
    console.log(`opencode skills generation OK (${result.expected} files)`)
    return
  }
  const result = await generateOpenCodeSkills()
  console.log(`generated ${result.files} opencode skill files in opencode-kentaur-flow/skills`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}
