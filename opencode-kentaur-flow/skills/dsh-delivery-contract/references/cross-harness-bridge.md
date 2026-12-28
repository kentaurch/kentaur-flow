> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, `kentaur_flow_trainer_lesson_search`, `kentaur_flow_trainer_lesson_add`, `kentaur_flow_trainer_proposal_create`, `kentaur_flow_trainer_proposal_approve`, plus OpenCode agents/subagents/commands. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_*` including `session_bridge_bootstrap_roles`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator when available. Only Leader asks the human for per-session model choices and provisioning mode; this adapter cannot create/rename sessions or apply model changes, so report that limit honestly. Coordinator names role sessions `(Harness Code) - (Project Code): (Role)` where the host supports it. Leader (`kentaur-leader`, KFlow Mode) has read-only project tools plus `websearch`/`webfetch`/Desktop `browser`; Researcher (`kentaur-researcher`, Research Mode) shares internet access with Leader and both save sourced findings via Keeper research records. All other roles are denied internet tools. Pentester (`kentaur-pentester`, Cybersecurity Mode) is read-only, local-only and non-destructive; Trainer (`kentaur-trainer`, Teaching Mode) maintains versioned lessons and human-approved prompt/skill proposals with no source edits. QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent (`kentaur-keeper`, Custodian Mode) mirrors Keeper records to project `.kentaur-flow/keeper/*.md` plus the JSON store.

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
(`{"projectCode":"KT"}`), `.kentaur-flow/project.json`, or `.kentaur-flow/config.json`; if absent,
ask Leader/human at G0. Coordinator may create/rename sessions it created under this convention
without permission; unrelated existing-session renames need fresh human Yes.

## Leader bootstrap and model governance

1. At G0 **Leader** (`kflow`) asks the human whether to create needed role sessions automatically
   under the Leader's current workspace/project or to provide existing chat session IDs manually.
   `session_bridge_bootstrap_roles` implements this choice. Only Leader may call it; it never
   creates Tester root sessions.
2. Automatic mode creates sessions under the Leader workspace (or a subfolder) and uses one batch
   human approval card for the full role roster, sessions and models.
3. **Model selection policy** (Leader only asks the human):
   - prefer currently free models, after reviewing quality/benchmarks;
   - otherwise models covered by an explicitly human-confirmed subscription/token plan;
   - otherwise the cheapest acceptable paid model with cited pricing evidence from
     artificialanalysis.ai, arena.ai, openrouter.ai or benchlm.ai when available;
   - **cap: any model priced above US$1 per million input OR output tokens is refused** unless it
     is currently free or the owner confirms a subscription/token plan covering it;
   - missing pricing evidence is refused for paid selection; never invent prices/scores/models.
4. Leader relays an approved change (target harness/session, current→proposed model/effort,
   verbatim error/reason, `approvalRef`) to Coordinator, who calls `session_bridge_select_model`
   without a second human prompt; the adapter validates against the model catalog and reads the
   selection back. Changes are session-local and never alter global defaults.
5. `session_bridge_models({ harness })` lists selectable models/effort values. Reasoning defaults
   to `"default"` unless a supported level is explicitly selected.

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
