---
name: dsh-agent-rules
description: Universal Agent & Codebase Rules skill. Read and apply the human's recorded always/never conduct, codebase, verification and reporting rules in every session regardless of agent preset.
---

> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, `kentaur_flow_trainer_lesson_search`, `kentaur_flow_trainer_lesson_add`, `kentaur_flow_trainer_proposal_create`, `kentaur_flow_trainer_proposal_approve`, plus OpenCode agents/subagents/commands. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_*` including `session_bridge_bootstrap_roles`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator when available. Only Leader asks the human for per-session model choices and provisioning mode; this adapter cannot create/rename sessions or apply model changes, so report that limit honestly. Coordinator names role sessions `(Harness Code) - (Project Code): (Role)` where the host supports it. Leader (`kentaur-leader`, KFlow Mode) has read-only project tools plus `websearch`/`webfetch`/Desktop `browser`; Researcher (`kentaur-researcher`, Research Mode) shares internet access with Leader and both save sourced findings via Keeper research records. All other roles are denied internet tools. Pentester (`kentaur-pentester`, Cybersecurity Mode) is read-only, local-only and non-destructive; Trainer (`kentaur-trainer`, Teaching Mode) maintains versioned lessons and human-approved prompt/skill proposals with no source edits. QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent (`kentaur-keeper`, Custodian Mode) mirrors Keeper records to project `.kentaur-flow/keeper/*.md` plus the JSON store. Session start order: auto-detect/review the current workspace (never ask for a directory when workspace is known), confirm workspace, ask auto vs manual role-session provisioning and free-first model choices with explicit approval before creation, verify preset/cwd/permission/model (this adapter has no archive/quarantine tools; report limits honestly), then ask the goal and brainstorm with human approval before dispatch.

# Universal Agent & Codebase Rules

Load `dsh-delivery-contract` first when working in the multi-role pipeline. This skill is the human's durable rulebook for how every agent should behave and how their codebases are to be handled. It applies in **every session and every agent preset**; the core summary is also injected into the system prompt automatically.

## Mandatory procedure

1. **Read the full current rules:** call `kentaur_flow_rulebook_read({ file: "agent-rules" })` (or `kentaur_flow_rulebook_search`) before planning, editing code/config, running commands, delegating or reporting work. Check again after a context change or new scope.
2. **Apply priority:** **hard** recorded rules are prohibitions and remain in force until the human explicitly changes the rulebook; surface any conflict and ask the human. **Always** entries are required and **Never** entries are forbidden; scope-specific entries override global defaults where their scope matches.
3. **Cite rule IDs:** include relevant rule IDs (for example `[A-0001]`) in plans, reports and Leader gate evidence so compliance is auditable.
4. **Follow the contract too:** the recorded rules supplement, never override, the shared safety/evidence contract (`dsh-delivery-contract`) or target scope lock. A blocked route/model/tool is reported honestly, never simulated.
5. **Never silently edit rules:** all agents may read/search, but only the **Keeper Agent** (Custodian Mode preset) may add or update entries through `kentaur_flow_rulebook_add` / `kentaur_flow_rulebook_update`, and only after the human selects `Approve` in the tool's UI prompt showing the exact proposed rule. Suggest or hand off changes rather than claiming a rule is recorded.
6. **Record fresh human preferences:** when the human states a durable rule ("always/never do X"), ask whether it should be recorded; if yes, hand off to the Keeper Agent (Custodian Mode session) with the exact wording and scope.

## Editor conduct (mandatory for Deep Scan and Wide Scan Editors)

* Load `dsh-deep-scan-editor` (Deep Scan Editor, Standard Mode) or `dsh-wide-scan-editor` (Wide Scan Editor, PTC Mode) before editing; the Coordinator confirms it was loaded before accepting work.
* One active writer per file scope. Coordinator selects by breadth: Deep Scan for focused/deep work; Wide Scan for broad repo-wide/multi-file work. If both run, Wide Scan first (broad mapping/bulk non-overlapping scope), then Deep Scan (detailed work, owns shared files and default final merge unless Coordinator names another merge owner). A sole assigned editor owns shared files/final merge for its scope.
* When a task has two or more independent parts, use same-role subagents; no two subagents edit the same file, and a subagent never gets more tools or permissions than its parent.
* Create a pre-flight backup with a recomputed `sha256sum` before mutating files; preserve safety invariants and existing tests; never push without explicit human approval.

## Native Flow Graph & Keeper Agent memory (token saving)

* Use the native token-saving tools before reading large files: `kentaur_flow_graph_status`, `kentaur_flow_graph_query`, `kentaur_flow_graph_node`, `kentaur_flow_graph_neighbors`, `kentaur_flow_graph_path`, `kentaur_flow_graph_summary`, `kentaur_flow_memory_brief`, and `kentaur_flow_keeper_search`/`kentaur_flow_keeper_get`. Report stale/missing indexes honestly and treat source files as authoritative.
* Only the Codebase Editor presets (`deep-scan-editor` or `wide-scan-editor`) may run `kentaur_flow_graph_index` to build or incrementally refresh the local graph. It is deterministic, dependency-free, network-free, writes only under the Host DSH state directory, and never writes project files or reads `.env`/secret files.
* Researcher (`research`), Keeper Agent (`custodian`) and either Editor (`deep-scan-editor`/`wide-scan-editor`) can save compact redacted decisions/summaries/handoffs/research with `kentaur_flow_keeper_add`; the Keeper Agent stores graph-index records automatically. Never save secrets; use `[REDACTED]`.

## Rulebook location

- File: `<DSH_HOME>/rulebook/agent-rules.md`.
- Sections: Always Do, Never Do, Codebase Conventions, Verification & Evidence, Reporting & Handoff, Approved Exceptions, Change Log.
- `kentaur_flow_rulebook_read` / `kentaur_flow_rulebook_search` are available to all sessions; writes are restricted to the Keeper Agent (Custodian Mode preset) and require a live human `Approve` selection for the exact rule; injected rule text over the cap fails loudly instead of truncating.
