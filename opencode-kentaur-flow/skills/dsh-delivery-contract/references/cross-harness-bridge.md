> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, plus OpenCode agents/subagents/commands. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_harnesses`, `session_bridge_create`, `session_bridge_rename`, `session_bridge_models`, `session_bridge_select_model`, `session_bridge_wait`, `session_bridge_read_tail`, `session_bridge_read_evidence`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator when available. Only Leader asks the human for per-session model choices and recommends; this adapter cannot create/rename sessions or apply model changes, so report that limit honestly. Coordinator names role sessions `(Harness Code) - (Project Code): (Role)` where the host supports it. QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Only Researcher (`kentaur-researcher`, Research Mode) may use `websearch`, `webfetch` and the OpenCode Desktop built-in `browser`; optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent operates under the Custodian Mode preset (`kentaur-keeper`).

# Cross-harness session bridge, naming and model governance

## Supported harness codes

| Harness id | Code | Notes |
|---|---|---|
| `dsh` | `DSH` | DeepSeek Harness; full live session bridge via Host sessionController |
| `opencode` | `OPD` | OpenCode Desktop/server; live HTTP API adapter via `KENTAUR_FLOW_OPENCODE_URL` (+ auth env) |
| `claude-code` | `CLC` | Claude Code CLI adapter; prompts/resumes locally tracked sessions (redacted metadata persisted under KENTAUR_FLOW_CLI_SESSIONS_DIR/DSH_HOME, configurable timeout); local-only rename/model tracking; configured-only model catalog (`KENTAUR_FLOW_CLAUDE_CODE_MODELS`); no GUI live control or external-session attach; honest errors |
| `codex` | `CDX` | Codex CLI adapter; prompts/resumes locally tracked sessions (redacted metadata persisted under KENTAUR_FLOW_CLI_SESSIONS_DIR/DSH_HOME, configurable timeout); local-only rename/model tracking; configured-only model catalog (`KENTAUR_FLOW_CODEX_MODELS`); no GUI live control or external-session attach; honest errors |

CLI adapter invocations follow the CLIs' documented non-interactive forms (`claude -p`,
`--output-format json`, `--session-id`/`--resume`; `codex exec --json --full-auto` and
`codex exec resume --json`). Verify flags against the installed CLI version; if a flag or output
shape differs, report the error/limit honestly rather than claiming success.

The editable capability/benchmark registry lives at `capabilities/harnesses.json` (source of truth
for harness codes, tooling/capability flags and benchmark notes; scores are intentionally unset
until sourced). Use `session_bridge_harnesses` to inspect availability/capabilities. Researcher may
refresh sourced benchmark notes into Keeper records (`kind: "research"`); never fabricate scores.

## Role-session naming convention

Coordinator-created role sessions MUST be titled exactly:

`(Harness Code) - (Project Code): (Agent Role)`

Examples: `DSH - KT: QA`, `OPD - KS: DS Editor`, `CLC - KF: WS Editor`, `CDX - KT: Designer`,
`DSH - KS: Keeper`, `OPD - KF: Researcher`.

Role labels: `Leader`, `Coordinator`, `Designer`, `DS Editor`, `WS Editor`, `QA`, `Keeper`,
`Researcher`. Tester is a QA-only subagent, not a root role session.

Project codes: `KT` = Kentaur Trade, `KS` = Kentaur Soft, `KF` = Kentaur Flow; accept future
uppercase 2-8 character codes. Coordinator resolves project code from explicit input or workspace
`.kentaur-flow.json` (`{"projectCode":"KT"}`) / `.kentaur-flow/project.json` / `config.json`; if
absent, ask Leader/human at G0 and pass it to `session_bridge_create`.

Coordinator may independently create new role sessions and auto-rename sessions it created under
this naming convention without human permission. Renaming unrelated existing root sessions still
requires explicit human Yes UI approval. Harness capability limits (for example CLI-only adapters)
must be reported honestly.

## Model governance

1. Only **Leader** (`kflow`) asks the human which AI model each chat session should have and
   recommends the best model from the connected harness/provider live model list
   (`session_bridge_models({harness})`) plus capability registry context.
2. Leader records the human-approved choice and relays it to **Coordinator** over the bridge with
   target harness/session, current model, proposed model/effort, verbatim error/reason, and an
   approval reference (`approvalRef`).
3. Coordinator (`orchestrator`) calls `session_bridge_select_model` with `approvalRef` and `error`
   (no second human prompt); the adapter validates against the harness model catalog and reads the
   selected model back. Other roles cannot apply cross-session model changes.
4. Model changes are session-local and never alter global defaults. Stale/blocked routes pause with
   honest reporting; never fabricate model availability.
