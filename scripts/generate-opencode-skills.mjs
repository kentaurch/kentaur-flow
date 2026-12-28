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

export const OPENCODE_ADAPTER_NOTE = "This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, `kentaur_flow_trainer_lesson_search`, `kentaur_flow_trainer_lesson_add`, `kentaur_flow_trainer_proposal_create`, `kentaur_flow_trainer_proposal_approve`, plus OpenCode agents/subagents/commands. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_*` including `session_bridge_bootstrap_roles`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator when available. Only Leader asks the human for per-session model choices and provisioning mode; this adapter cannot create/rename sessions or apply model changes, so report that limit honestly. Coordinator names role sessions `(Harness Code) - (Project Code): (Role)` where the host supports it. Leader (`kentaur-leader`, KFlow Mode) has read-only project tools plus `websearch`/`webfetch`/Desktop `browser`; Researcher (`kentaur-researcher`, Research Mode) shares internet access with Leader and both save sourced findings via Keeper research records. All other roles are denied internet tools. Pentester (`kentaur-pentester`, Cybersecurity Mode) is read-only, local-only and non-destructive; Trainer (`kentaur-trainer`, Teaching Mode) maintains versioned lessons and human-approved prompt/skill proposals with no source edits. QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent (`kentaur-keeper`, Custodian Mode) mirrors Keeper records to project `.kentaur-flow/keeper/*.md` plus the JSON store. Session start order: auto-detect/review the current workspace (never ask for a directory when workspace is known), confirm workspace, ask auto vs manual role-session provisioning and free-first model choices with explicit approval before creation, verify preset/cwd/permission/model (this adapter has no archive/quarantine tools; report limits honestly), then ask the goal and brainstorm with human approval before dispatch."

const TOOL_NAME_RULES = [["(?<!kentaur_flow_)\\bsession_bridge_read_tail\\b", "kentaur_flow_session_context"], ["(?<!kentaur_flow_)\\bsession_bridge_inspect\\b", "kentaur_flow_session_inspect"], ["(?<!kentaur_flow_)\\bsession_bridge_send\\b", "kentaur_flow_session_send"], ["(?<!kentaur_flow_)\\bsession_bridge_list\\b", "kentaur_flow_session_list"], ["(?<!kentaur_flow_)\\bflow_graph_status\\b", "kentaur_flow_graph_status"], ["(?<!kentaur_flow_)\\bflow_graph_index\\b", "kentaur_flow_graph_index"], ["(?<!kentaur_flow_)\\bflow_graph_query\\b", "kentaur_flow_graph_query"], ["(?<!kentaur_flow_)\\bflow_graph_node\\b", "kentaur_flow_graph_node"], ["(?<!kentaur_flow_)\\bflow_graph_neighbors\\b", "kentaur_flow_graph_neighbors"], ["(?<!kentaur_flow_)\\bflow_graph_path\\b", "kentaur_flow_graph_path"], ["(?<!kentaur_flow_)\\bflow_graph_summary\\b", "kentaur_flow_graph_summary"], ["(?<!kentaur_flow_)\\bflow_memory_brief\\b", "kentaur_flow_memory_brief"], ["(?<!kentaur_flow_)\\bflow_keeper_add\\b", "kentaur_flow_keeper_add"], ["(?<!kentaur_flow_)\\bflow_keeper_search\\b", "kentaur_flow_keeper_search"], ["(?<!kentaur_flow_)\\bflow_keeper_get\\b", "kentaur_flow_keeper_get"], ["(?<!kentaur_flow_)\\brulebook_read\\b", "kentaur_flow_rulebook_read"], ["(?<!kentaur_flow_)\\brulebook_search\\b", "kentaur_flow_rulebook_search"], ["(?<!kentaur_flow_)\\brulebook_add\\b", "kentaur_flow_rulebook_add"], ["(?<!kentaur_flow_)\\brulebook_update\\b", "kentaur_flow_rulebook_update"], ["(?<!kentaur_flow_)\\bqa_evidence_write\\b", "kentaur_flow_qa_evidence_write"], ["(?<!kentaur_flow_)\\bkflow_preflight\\b", "kentaur_flow_preflight"], ["(?<!kentaur_flow_)\\bflow_keeper_\\*", "kentaur_flow_keeper_*"], ["(?<!kentaur_flow_)\\bflow_graph_\\*", "kentaur_flow_graph_*"], ["(?<!kentaur_flow_)\\brulebook_\\*", "kentaur_flow_rulebook_*"]]

const SENTENCE_REPLACEMENTS = [["* **Cursor & guards:** Record `preCursor` and pass `afterSeq` when waiting/reading. Verify each target with `kentaur_flow_session_inspect`; `expectedCwd`, `expectedAgentPreset` and `expectedPermission` are mandatory on `kentaur_flow_session_send`. A mismatch opens a UI prompt `Fix first / Proceed once / Stop` (fix-first recommended); only exact Proceed once sends once, while custom text, skip, no answer or unavailable UI pauses with no send.", "* **Cursor & guards:** Record `preCursor` and pass `afterSeq` when waiting/reading. Verify each target with `kentaur_flow_session_inspect`; `kentaur_flow_session_send` accepts optional `expectedTitle`, `expectedAgent` and `expectedDirectory` guards and refuses a mismatch with no send (no interactive UI prompt in this adapter)."], ["* **Bridge loops:** Leader\u2192Coordinator\u2192Designer/Editors/QA via harness-aware `kentaur_flow_session_send` with mandatory `expectedCwd`/`expectedAgentPreset`/`expectedPermission`; mismatch prompts Fix first / Proceed once / Stop (only exact Proceed once sends once; no answer/custom text pauses). Record `preCursor`, wait with `afterSeq`, audit via `session_bridge_read_evidence`; root sessions only.", "* **Bridge loops:** Leader\u2192Coordinator\u2192Designer/Editors/QA via `kentaur_flow_session_send` with optional `expectedTitle`/`expectedAgent`/`expectedDirectory`; a mismatch refuses the send (no interactive UI prompt in this adapter). Record `preCursor`, wait with `afterSeq`, audit via `session_bridge_read_evidence`; root sessions only."], ["* The Leader (`kflow`) may send you a rule/taste question when a rule is unclear. Read it with `kentaur_flow_session_inspect` / `kentaur_flow_session_context` and reply with `kentaur_flow_session_send` using the mandatory `expectedCwd`, `expectedAgentPreset` and `expectedPermission` guards. A mismatch asks the human Fix first / Proceed once / Stop; custom text/skip/no answer pauses with no send. If a route/region/context error or stall blocks the reply, pause and report honestly; never fabricate.", "* The Leader (`kflow`) may send you a rule/taste question when a rule is unclear. Read it with `kentaur_flow_session_inspect` / `kentaur_flow_session_context` and reply with `kentaur_flow_session_send` using optional `expectedTitle`, `expectedAgent` and `expectedDirectory` guards; a mismatch refuses the send with no change. If a route/region/context error or stall blocks the reply, pause and report honestly; never fabricate."], ["   - **Mismatch/wrong preset:** do not proceed; call `ask_user_question` with fix sessions first **[RECOMMENDED]**, proceed with explicit waiver recorded verbatim in the ledger, or abort. On `kentaur_flow_session_send`, the mandatory `expectedCwd`/`expectedAgentPreset`/`expectedPermission` guards trigger a UI prompt on mismatch: Fix first / Proceed once / Stop; only exact Proceed once sends once, and skip/custom text/unanswered pauses with no send.", "   - **Mismatch/wrong preset:** do not proceed; call `ask_user_question` with fix sessions first **[RECOMMENDED]**, proceed with explicit waiver recorded verbatim in the ledger, or abort. On `kentaur_flow_session_send`, the optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse a mismatched send with no change; this adapter has no interactive guard prompt."], ["6. **Dispatch & verify through Coordinator only:** Send a self-contained intake to Coordinator (`orchestrator`) with harness-aware `kentaur_flow_session_send` using mandatory `expectedCwd`, `expectedAgentPreset`, `expectedPermission` guards. Coordinator independently creates/renames new role sessions under `(Harness Code) - (Project Code): (Role)`; unrelated existing-session renames still need human Yes. For a model change: ask the human in your Leader session, then relay the approved target harness/session, current\u2192proposed model/effort, error/reason and `approvalRef` to Coordinator; Coordinator applies it without a second human prompt and records read-back. Error handling: retry transient read-only failures once; 403/context/stall/wrong-folder/unanswered prompts pause or report honestly; never fabricate. Require:", "6. **Dispatch & verify through Coordinator only:** Send a self-contained intake to Coordinator (`orchestrator`) with harness-aware `kentaur_flow_session_send` using optional `expectedTitle`, `expectedAgent`, `expectedDirectory` guards. Coordinator independently creates/renames new role sessions under `(Harness Code) - (Project Code): (Role)`; unrelated existing-session renames still need human Yes. For a model change: ask the human in your Leader session, then relay the approved target harness/session, current\u2192proposed model/effort, error/reason and `approvalRef` to Coordinator; Coordinator applies it without a second human prompt and records read-back. Error handling: retry transient read-only failures once; 403/context/stall/wrong-folder/unanswered prompts pause or report honestly; never fabricate. Require:"], ["- **Bridge gates:** Every target session check used harness-aware `kentaur_flow_session_inspect`; every send carried mandatory `expectedCwd`/`expectedAgentPreset`/`expectedPermission`; any mismatch has the UI `Fix first`/`Proceed once`/`Stop` decision (only exact `Proceed once` sends once). Coordinator-created sessions follow `(Harness Code) - (Project Code): (Role)` and auto-renames use the same convention; unrelated existing-session renames have a fresh selected human `Yes`. Cross-session model changes were requested to the human only by Leader and applied only by Coordinator with `approvalRef` + verbatim `error` (no second human prompt), validated against the harness catalog and read back; self changes are session-local and global defaults unchanged. Keeper Agent has no cross-session rename/model rights; unanswered/custom-text prompts paused; retry/region/context/stall/wrong-folder/CLI-limit errors were paused or reported verbatim, never fabricated.", "- **Bridge gates (OpenCode adapter):** Sessions were inspected with `kentaur_flow_session_inspect`; every `kentaur_flow_session_send` used its optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards and refused mismatches sent nothing; `kentaur_flow_session_context` reads were bounded/redacted and no tool-evidence claim was invented. Naming `(Harness Code) - (Project Code): (Role)` was applied where supported; session create/rename/model-selection limits were reported honestly because this adapter does not provide those DSH bridge tools."]]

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
