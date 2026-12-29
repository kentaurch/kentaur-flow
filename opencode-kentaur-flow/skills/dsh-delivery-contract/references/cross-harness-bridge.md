> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, `kentaur_flow_trainer_lesson_search`, `kentaur_flow_trainer_lesson_add`, `kentaur_flow_trainer_proposal_create`, `kentaur_flow_trainer_proposal_approve`, plus OpenCode agents/subagents/commands. Only Leader (`kentaur-leader`, KFlow Mode) may call `question`/`ask_user_question` or display any human question/approval card; every other agent denies those tools and must return a structured `DECISION REQUEST` (context, exact question, options with `[RECOMMENDED]`, recommendation/why, evidence/rule IDs, impact) through Coordinator to Leader. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_*` including `session_bridge_bootstrap_roles`/`session_bridge_select_model`/`session_bridge_verify_roles`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator/bridge when available. This adapter cannot create/rename/workgroup/archive/quarantine sessions, select models, route Leader-session approval cards, or provide Playwright target approval. Model policy when coordinated through the DSH bridge: default-deny allowlist for every role/subagent/default/harness route. Only `opencode-go/beam-contributor`, `iceman-contributor-free` (free/$0), `deepseek-v4.1-flash` ($0.15/$0.60 per 1M) and `hy4-flash` ($0.07/$0.281 per 1M) run automatically; stale aliases `beam-free`/`longcat-2.5-free` are not allowlisted; Anthropic/Claude, Google/Gemini and OpenAI/ChatGPT/GPT are unconditionally banned; `opencode-zen-free` is excluded; every other route is approval-required. Leader decides routing; Leader and Coordinator may apply allowlisted root-session changes with rationale and cited benchmark/provider-doc evidence. Non-allowlisted, non-banned routes require Leader only + named `taskId`, three consecutive fresh UI cards (model/role/session/task/reason/cost impact) each returning exact `Approve` (any abort fails closed), a single-use 30-minute grant in `<DSH_HOME>/kflow-runs/model-approval-ledger.json` audited in `model-approval-audit.jsonl`, and Host `llm/stream` guard enforcement; Coordinator cannot request or approve exceptions. Allowlisted changes audit to `<DSH_HOME>/kflow-runs/model-routing-audit.jsonl` + `model-routing-evidence.json`. Leader selects allowlisted models automatically; one batch approval card approves session creation only. Playwright target approval is Leader-only direct via DSH for the QA/Tester session (no human card); denied/unavailable -> QA records UI/smoke `BLOCKED`. Prefer a DSH Coordinator for those actions. Leader (`kentaur-leader`, KFlow Mode) has read-only project tools plus `websearch`/`webfetch`/Desktop `browser`; Researcher (`kentaur-researcher`, Research Mode) shares internet access with Leader and both save sourced findings via Keeper research records. All other roles are denied internet tools. Pentester (`kentaur-pentester`, Cybersecurity Mode) is read-only, local-only and non-destructive; Trainer (`kentaur-trainer`, Teaching Mode) maintains versioned lessons and proposals (Leader-session approval requires DSH Host routing; local OpenCode permission prompt is not Leader-session approval). QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent (`kentaur-keeper`, Custodian Mode) mirrors Keeper records to project `.kentaur-flow/keeper/*.md` plus the JSON store; rulebook approval requires DSH Leader-session routing where available. Session start order: auto-detect/review the current workspace (never ask for a directory when workspace is known), confirm workspace, ask auto vs manual role-session provisioning, select allowlisted models automatically with cited evidence (no human model-choice card; non-allowlisted exceptions are Leader-only x3 fresh UI approval), verify preset/cwd/permission/model/title (this adapter has no archive/quarantine/model tools; report limits honestly), then ask the goal and brainstorm with human approval before dispatch.

# Cross-harness bridge, harness packages, naming and model governance

## Harness codes and packages

| Harness id | Code | Integration | Live session bridge |
|---|---|---|---|
| `dsh` | `DSH` | DeepSeek Harness native plugin in this repo | Full (`sessionController`) |
| `opencode` | `OPD` | `opencode-kentaur-flow/` server plugin + HTTP API adapter (`KENTAUR_FLOW_OPENCODE_URL` + auth env) | Full |
| `openhands` | `OHD` | `openhands-kentaur-flow/` portable agent/skills/MCP package | No live adapter (registry-only, honest limit) |
| `openharness` | `OHR` | `openharness-kentaur-flow/` plugin manifest (`.openharness-plugin/plugin.json`) with agents/commands/skills/MCP | No live adapter (registry-only) |
| `goose` | `GOO` | `goose-kentaur-flow/` MCP extension + recipes + `.goosehints` | No live adapter (registry-only) |
| `hermesagent` | `HMA` | `hermesagent-kentaur-flow/` skills, plugin bundle, MCP config | No live adapter (registry-only) |
| `openclaw` | `CLW` | `openclaw-kentaur-flow/` skills, plugin metadata, MCP config | No live adapter (registry-only) |
| `cline` | `CLN` | `cline-kentaur-flow/` `.cline/skills`, `.clinerules`, MCP config, SDK plugin example | No live adapter (registry-only) |

`session_bridge_harnesses` reports registry availability/capabilities honestly; only DSH and
configured OpenCode expose live session control. The other harness packages share the portable
role contract/skills and a local MCP bridge (`flow-keeper-mcp` style stdio server from the
package) so they can use Flow Graph/Keeper/rulebook/trainer tools without pretending to support
live session creation. The editable capability/benchmark registry lives at
`capabilities/harnesses.json` (scores intentionally unset until sourced; Researcher may refresh
sourced notes into Keeper records; never fabricate scores).

## Role-session naming convention

Coordinator-created role sessions MUST be titled exactly:

`(Harness Code) - (Project Code): (Agent Role)`

Examples: `DSH - KT: QA`, `OPD - KS: DS Editor`, `OHD - KF: WS Editor`, `GOO - KT: Designer`,
`DSH - KS: Keeper`, `OPD - KF: Researcher`, `OHD - KT: Pentester`, `GOO - KT: Trainer`.

Role labels: `Leader`, `Coordinator`, `Designer`, `DS Editor`, `WS Editor`, `Pentester`, `QA`,
`Tester`, `Researcher`, `Keeper`, `Trainer`. Tester is a QA-only subagent, never a root session.

Project codes: `KT` = Kentaur Trade, `KS` = Kentaur Soft, `KF` = Kentaur Flow; accept future
uppercase 2-8 character codes. Resolve from explicit input or workspace `.kentaur-flow.json`
(`{"projectCode":"KT"}`), `.kentaur-flow/project.json`, or `.kentaur-flow/config.json`. When absent,
Leader bootstrap infers a safe code from the workspace folder name (for example `kentaursoft-01` ->
`KE01`, `kentaur-flow` -> `KF`) and shows it as `inferred` in the workspace/roster approval card for
human override. Coordinator may create/rename sessions it created under this convention without
permission; unrelated existing-session renames need fresh human Yes shown only in the
unique Leader session (never a non-Leader card).

## Session start, Leader bootstrap, verification and model governance

0. **Automatic workspace first:** On a new conversation Leader calls `kentaur_flow_preflight` then
   `kflow_workspace_context` before asking the human anything. It uses the session cwd automatically
   (read-only scan: path, Git branch/tracked files/dirty, manifests, README, Flow Graph status and
   configured/inferred project code), presents the review summary, and asks one workspace
   confirmation question. It never asks for a repo/directory when cwd is valid.
1. After workspace confirmation **Leader** (`kflow`) calls `session_bridge_bootstrap_roles`.
   It always first canonicalizes the Leader's own title to `(Harness Code) - (Project Code): Leader`
   (for example `DSH - KE01: Leader`) with read-back verification, even overwriting a custom title,
   then asks whether to create needed role sessions automatically under the Leader's current
   workspace/project or to provide existing chat session IDs manually. Only Leader may call it; it
   never creates Tester root sessions. Calling `mode: "ask"` without roles returns pending
   automatic-mode instructions after automatic is selected so Leader can research and select
   allowlisted models itself; manual mode asks only for existing IDs (never model choices).
2. Automatic mode creates sessions after one batch approval card whose exact `Approve` approves
   **creating role sessions only**. Leader-selected allowlisted models, pricing, rationale and cited
   benchmark/provider-doc evidence are informational on the card and are applied and audited
   automatically; no human model-choice card exists for allowlisted models. Project code is resolved from workspace config
   or inferred from the folder and displayed with its source in the card. In DSH, every role session
   is created with `workspaceId` inside the resolved workspace record; if no workspace exists for the
   exact Leader folder, `workspaceRegistry.create(cwd)` auto-creates it first. The adapter never
   falls back to `cwd`-only creation because DSH would show that session under Ungrouped; creation
   verifies membership and returns `workspaceId`, `workspacePath`, `workspaceTitle`,
   `workspaceCreated`.
3. **Default-deny model selection policy** (hard rule across every role/subagent/default/harness
   route; Leader decides allowlisted routing):
   - **Only the explicit owner-approved allowlist runs automatically**: `opencode-go/beam-contributor`,
     `opencode-go/iceman-contributor-free` (free/$0), `opencode-go/deepseek-v4.1-flash`
     ($0.15/$0.60 per 1M) and `opencode-go/hy4-flash` ($0.07/$0.281 per 1M); stale aliases
     `beam-free`/`longcat-2.5-free` are **not** allowlisted;
   - **unconditionally banned vendors** (no approval can override): Anthropic/Claude,
     Google/Gemini and OpenAI/ChatGPT/GPT;
   - **excluded provider**: `opencode-zen-free` (`dsh-opencode-free`) is always refused;
   - **every other non-banned route** (for example `commandcode`, `qwen-token-plan`, stale aliases)
     is `approval-required` and blocked by default; subscription-tier bypasses, missing-pricing
     allowances, price-cap heuristics and automatic expensive fallbacks are removed;
   - never invent prices/scores/models/free endpoints; trusted citations:
     artificialanalysis.ai, arena.ai, openrouter.ai, benchlm.ai and configured provider
     documentation (`opencode.ai`, `commandcode.ai`, `qwen.ai`, `qwenlm.github.io`,
     `platform.qwen.com`); valid new evidence updates
     `<DSH_HOME>/kflow-runs/model-routing-evidence.json`;
   - policy config: `capabilities/model-routing.json` (version 2: banned vendors, excluded
     providers, allowlist with pricing, approval config, task profiles, trusted sources).
4. **Leader and Coordinator may apply allowlisted model changes** on any root role session via
   `session_bridge_select_model({ harness?, sessionId?, provider, model, reasoningEffort?,
   taskProfile?, rationale, benchmarkEvidence?, taskId?, inputPricePerMillion?,
   outputPricePerMillion?, sourceUrl?, qualityScore? })`; `rationale` and cited `benchmarkEvidence`
   (or cached evidence for that `provider/model`) are required, validated, cached and auditable.
   Coordinator may create sessions only with allowlisted models, may apply allowlisted changes, and
   **cannot request or approve exceptions**. Other roles are refused and must return a structured
   `DECISION REQUEST` to Leader. Allowlisted changes are validated against the live catalog,
   applied session-locally, read back, and written to `<DSH_HOME>/kflow-runs/model-routing-audit.jsonl`
   + `model-routing-evidence.json` (bootstrap assignments audited too); changes never alter global
   defaults.
5. **Leader-only triple-approved exceptions:** a non-allowlisted, non-banned route requires Leader
   (`kflow`) to call `session_bridge_select_model` with the named `provider`, `model`, `rationale`,
   and a named `taskId` identifying the task/run plus known pricing. The tool shows three
   consecutive fresh UI confirmation cards naming model, role, session, task/run, reason and
   cost/usage impact; every card must return exact `Approve`. Any No, cancel, timeout, custom text,
   skipped card or unavailable UI aborts with no change and no grant. Success issues a single-use
   30-minute grant (policy hard floors: approver `kflow`, confirmations >= 3) in
   `<DSH_HOME>/kflow-runs/model-approval-ledger.json`, audited in `model-approval-audit.jsonl`,
   activated only after selection read-back, and enforced by the synchronous Host `llm/stream`
   waterfall guard. The first matching stream consumes activation; only follow-up streams for the
   exact same session/role/provider-model binding pass until expiry; reuse for another
   session/role/model/task is refused. Banned/excluded routes, ungated routes, missing live
   session/role or ledger errors fail closed and are audited.
6. `session_bridge_models({ harness })` lists selectable allowlisted models/effort values plus the
   routing policy (banned vendors, exclusions, allowlist pricing, approval rules), task profiles and
   cached cited evidence; banned, excluded and non-allowlisted models are hidden. Leader/Coordinator
   re-evaluate before each task/phase, on task-category changes, on failures
   (quota/HTTP 403/context/tool), and periodically; select the best allowlisted task-fit model and
   switch between turns unless blocked. Reasoning defaults to `"default"` unless a supported level
   is selected. If a model fails, switch to the next allowlisted task-fit model; a non-allowlisted
   fallback requires the separate triple approval flow. If none remains, report `BLOCKED` with exact
   errors.
7. **Verify and quarantine current roster:** Immediately after automatic bootstrap or manual IDs,
   Leader calls `session_bridge_verify_roles({ cwd, projectCode, roles: [{ agentPreset, sessionId,
   provider, model, reasoningEffort?, expectedPermission }] })`. It checks agent preset, matching
   cwd, read-only boundary for read-only roles, approved provider/model/effort, exact naming title
   and DSH workspace membership. A valid current-roster session with matching cwd that is missing
   from its workspace membership is auto-attached/repaired (`workspaceMembership` ->
   `ensureSessionWorkspace`, creating the workspace if missing) and reported with `workspace.*`.
   Other current-roster mismatches are auto-quarantined by renaming the title to `.` and archiving
   where the adapter supports it (DSH uses `workspaceRegistry.archiveSession({ stopActivity: true })`;
   adapters without archive report the limitation and still rename `.`). The tool never deletes
   sessions permanently and never touches the Leader itself or unrelated sessions outside the supplied
   current roster. Missing/quarantined sessions must be replaced by the human or re-provisioned until
   `allVerified: true`. Every call appends one JSONL audit record (including workspace repair,
   failures and quarantine outcomes) to `<DSH_HOME>/kflow-runs/role-verification-audit.jsonl` (or
   under `DSH_KFLOW_RUNS_DIR`); the result includes `audit.recorded`, `audit.path` and `audit.error`.
   Leader must cite the audit path/status, workspace IDs and quarantined/missing roles in G0 evidence
   and the LOCKED SCOPE.
8. Only after role setup verifies does Leader ask the goal/task and run scan-informed brainstorming
   (options with recommendation, why and trade-offs); human approves the brainstorm plan before G0
   lock and Coordinator dispatch.
9. **Only Leader may call `question` or display any human question/approval card.** Host
   guards hide/refuse it in non-Leader presets. Non-Leader roles return structured `DECISION REQUEST`
   messages (context, exact question, options with `[RECOMMENDED]`, recommendation/why,
   evidence/rule IDs, impact) through Coordinator; Leader decides from locked scope/rulebook/policy/
   evidence and sends binding decisions back. Keeper rulebook saves, Trainer proposals, WAIVED
   approvals, cross-session rename prompts and bridge send-guard cards route only to the unique
   live Leader root in the same workspace; if absent they fail closed with no card/no state change.
   **Playwright target approval is Leader-only direct approval (no human card):** QA returns a
   `DECISION REQUEST` through Coordinator to Leader, who validates scope/policy and calls
   `playwright_target_approve({ target, sessionId: <QA root id> })`; approval is stored for the QA
   session (inherited by Tester), expires per TTL, and enforces blocked-port/host/non-public safety
   checks. Denied/invalid/unavailable target -> QA records UI/smoke checks `BLOCKED` and continues.

## Keeper project Markdown knowledge base

In Custodian Mode (`custodian` / Keeper Agent), `kentaur_flow_keeper_add` writes an organized Markdown
record into the active project at:

`<workspace>/.kentaur-flow/keeper/`

Files: `README.md` (index/counts), `decisions.md`, `rules.md`, `summaries.md`, `handoffs.md`,
`graph-index.md`, `notes.md`, `research.md`. Each file is path-confined (symlink refused, no
traversal), atomically written (0600), secret-checked, and keeps newest records first with a
bounded size/history. The JSON Keeper store remains the backward-compatible mirror and search
index. Researcher/Editors writing Keeper records may opt into project Markdown with
`projectMarkdown: true`; Keeper Agent writes there by default. Keeper writes nowhere else in the
project. Keeper records answers rule/taste questions from the rulebook and never acts as Trainer.
