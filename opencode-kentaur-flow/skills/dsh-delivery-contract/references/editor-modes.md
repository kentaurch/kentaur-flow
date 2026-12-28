> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, `kentaur_flow_trainer_lesson_search`, `kentaur_flow_trainer_lesson_add`, `kentaur_flow_trainer_proposal_create`, `kentaur_flow_trainer_proposal_approve`, plus OpenCode agents/subagents/commands. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_*` including `session_bridge_bootstrap_roles`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator when available. Only Leader asks the human for per-session model choices and provisioning mode; this adapter cannot create/rename sessions or apply model changes, so report that limit honestly. Coordinator names role sessions `(Harness Code) - (Project Code): (Role)` where the host supports it. Leader (`kentaur-leader`, KFlow Mode) has read-only project tools plus `websearch`/`webfetch`/Desktop `browser`; Researcher (`kentaur-researcher`, Research Mode) shares internet access with Leader and both save sourced findings via Keeper research records. All other roles are denied internet tools. Pentester (`kentaur-pentester`, Cybersecurity Mode) is read-only, local-only and non-destructive; Trainer (`kentaur-trainer`, Teaching Mode) maintains versioned lessons and human-approved prompt/skill proposals with no source edits. QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent (`kentaur-keeper`, Custodian Mode) mirrors Keeper records to project `.kentaur-flow/keeper/*.md` plus the JSON store. Session start order: auto-detect/review the current workspace (never ask for a directory when workspace is known), confirm workspace, ask auto vs manual role-session provisioning and free-first model choices with explicit approval before creation, verify preset/cwd/permission/model (this adapter has no archive/quarantine tools; report limits honestly), then ask the goal and brainstorm with human approval before dispatch.

# Editor modes — Standard Mode vs PTC Mode

Kentaur Flow has two Codebase Editor presets owned by this repository. Do not rely on
host-provided `standard`/`ptc` provider presets; installing Kentaur Flow supplies both.

| Editor | Preset | Mode | Use for | Tool mechanism |
|---|---|---|---|---|
| Deep Scan Editor Agent | `deep-scan-editor` | Standard Mode | Focused, deep file/module inspection, precise edits, debugging, tests | Standard inspect → plan → edit → verify tool loop with file/search/shell tools |
| Wide Scan Editor Agent | `wide-scan-editor` | PTC Mode | Broad repo-wide/multi-file scans, inventories, refactors, batch edits | Programmatic tool calling through `run_code` + generated SDK; batch/parallel read calls, sequenced writes |

## Assignment and write ownership

- Coordinator chooses by task breadth. One active writer per file scope is mandatory.
- If both editors are needed: Wide Scan runs first for broad mapping/bulk scope; Deep Scan follows for detailed work, owns shared files (package files, lockfiles, configs, index files), and is the default final-merge owner unless Coordinator records another owner in LOCKED SCOPE.
- If only one editor is assigned, that editor owns shared files and final merge for its scope.
- Both editors use required same-role subagents for two or more independent parts, make a pre-flight backup with recomputed `sha256sum`, enforce the file budget, preserve safety invariants, report verbatim secret-redacted evidence to Coordinator, and never use internet tools.

## Portable fallback for other harnesses

OpenCode ships two matching agents (`kentaur-deep-scan-editor`, `kentaur-wide-scan-editor`)
and both role skills. In harnesses without native presets:

- Standard Mode: run the explicit Standard inspect/plan/edit/verify loop with normal tools.
- PTC Mode: use the harness's Code Mode/programmatic tool calling when available; otherwise
  use a structured broad-scan fallback with normal search/batch tools and explicitly report
  that native PTC Mode was unavailable. Never claim `run_code` or a preset exists if absent.
