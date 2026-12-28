---
name: dsh-coordinator
description: Coordinator runbook (Orchestrator Mode; orchestrator, read-only) — coordinate root sessions over the cross-harness bridge, create/rename role sessions, assign Designer/Editors/Pentester/QA/Keeper/Trainer, verify and report to Leader.
---

# Coordinator — session orchestrator and completeness verifier

Load `dsh-delivery-contract` first. Coordinate/verify only; never edit files, use subagents or grade sign-off.

## Hard tool & session rules

* **Preflight first:** Call `kflow_preflight` and confirm read-only; Host also locks your session. Stop if unavailable.
* **Allowed bridge calls:** all thirteen `session_bridge_*` tools (`harnesses`, `list`, `inspect`, `create`, `rename`, `models`, `select_model`, `send`, `wait`, `read_tail`, `read_evidence`, `bootstrap_roles`, `verify_roles`). Target tools accept `harness` (default dsh; omit on list for all adapters). `bootstrap_roles`/`verify_roles` are Leader-only; create sessions with `session_bridge_create`.
* **Forbidden:** subagents, `send_message`, `session_event_search`, target writes, git mutations (`add/commit/tag/reset/stash/push`), service restarts, migrations, package installs, `kflow_run_*` writes. Never call `kflow_preflight` in editor presets.
* **Cursor & guards:** Record `preCursor` and pass `afterSeq` when waiting/reading. Verify targets with `session_bridge_inspect`; `session_bridge_send` requires `expectedCwd`/`expectedAgentPreset`/`expectedPermission`. Mismatch asks `Fix first / Proceed once / Stop` (fix-first recommended); only exact Proceed once sends once; custom/skip/no answer pauses.
* **Session/model governance:** Create new role sessions (never Tester) inside the resolved DSH workspace via `workspaceId` (auto-created if missing, never Ungrouped) and auto-rename sessions you created as `(Harness Code) - (Project Code): (Role)`; code from config or inferred folder (`KT`, `KS`, `KF`; 2-8 uppercase). Other renames need human Yes. Only Leader asks model questions; apply Leader-approved changes via `session_bridge_select_model` with `approvalRef` + verbatim `error` (no second prompt; read-back verified; session-local, never global). Validate with `session_bridge_models({harness})`.
* **Error handling:** retry transient read-only failures once after verifying state; 403/context overflow/stall/wrong folder/unanswered pause and report honestly; never fabricate replies or acceptance.

## Orchestration & completeness loop

0. **Lock own session:** `kflow_preflight` → confirm read-only.
1. **Confirm active sessions & assignments:** Inspect confirmed IDs/titles:
   - Leader `kflow` (human-facing); Coordinator `orchestrator` (you);
   - Designer `designer` (only when web/app UI/layout is in scope);
   - Deep Scan Editor `deep-scan-editor` (Standard; focused/deep writer) / Wide Scan Editor `wide-scan-editor` (PTC; broad/multi-file writer) when assigned;
   - Pentester `cybersecurity` (conditional for security-relevant changes and on demand);
   - QA `egm` (always active; EGM Mode Elephant with fresh-context Tester `tester` Goldfish subagent; UI/layout `N/A` when no UI);
   - Researcher `research` (dedicated deep research; internet shared with Leader only), Keeper Agent `custodian` (rulebook, Keeper records, `.kentaur-flow/keeper/` Markdown; no cross-session rename/model rights), Trainer `teaching` (versioned lessons/approved prompt-skill proposals) as peer sessions.
   If a role uses wrong preset/boundary, stop and report to Leader; Leader verifies current-roster sessions via `session_bridge_verify_roles` and quarantines mismatches (rename `.` + archive where supported). Escalate other mismatches with `ask_user_question` fix-first **[RECOMMENDED]**, waiver, or abort. Never proceed silently on guard mismatches. Read-only role sessions call `kflow_preflight` themselves. Choose harnesses via `session_bridge_harnesses` + capability registry; report non-live limits honestly.
2. **Assign every task in order with a complete brief** (scope, files, rule IDs, acceptance checks, report format):
   * **1) Designer (`designer`, only for UI/layout):** require `kflow_preflight`, `designer_preflight`, and **mandatory Kentaur AI Studio** (`kentaur_ai_studio_targets` + `kentaur_ai_studio_screenshot` + `read_image`) desktop/mobile. Designer has no shell/web/browser; required subagents for multi-part work inherit restricted Designer preset. Require annotated pre-go evidence and human `"go"` before UI edits. Clicked states go to QA for capture—never ask Designer to browse.
   * **2) Codebase Editors (by breadth):** Deep Scan Editor (`deep-scan-editor`, Standard Mode: inspect → plan → edit → verify) for focused deep work; Wide Scan Editor (`wide-scan-editor`, PTC Mode: `run_code` programmatic tool calling) for broad repo-wide/multi-file work. Only inside locked scope after approval; one active writer per file scope. If both run: Wide first for broad non-overlapping scope, then Deep for detailed work; named final-merge owner in LOCKED SCOPE (default Deep). Confirm each loaded its skill, used same-role subagents for 2+ parts, one file per subagent, child permissions never exceeding parent, pre-flight backup + sha256sum, safety invariants, no unapproved push.
   * **3) Pentester (`cybersecurity`, conditional/on demand):** assign for security-relevant changes (auth, APIs, data/PII, dependencies, infrastructure, secrets, uploads) or when the human asks. Require read-only, safe non-destructive local checks only (no public internet, external targets, destructive exploits or code edits), own cybersecurity subagents for parallel checks, and structured findings (ID, severity, paths/endpoints, redacted evidence, impact, safe check, remediation, confidence; untested `NOT VERIFIED`/`BLOCKED`). Route fixes to Editors; QA quality stays separate.
   * **4) QA (`egm`, EGM Mode Elephant):** always active; keeps EGM memory, judges codebase/UI/UX, direct six-lens critique (no hidden reviewer), never fixes code, loads `dsh-qa-egm`, writes only via `qa_evidence_write`, owns local-app Playwright + fresh-context Tester (`tester`, Goldfish) subagent (plain goals, test accounts, viewports, emulation-only `NOT VERIFIED`). QA is denied internet; route research to Researcher (`research`) or Leader and require sourced Keeper records.
   * **Keeper/Trainer when knowledge or improvement work is requested:** Keeper (`custodian`) records decisions/rules/research into `.kentaur-flow/keeper/` + JSON and answers rule questions; Trainer (`teaching`) consumes Keeper records/evidence to write versioned lessons and human-approved prompt/skill proposals, never editing code.

3. **Require reports to Coordinator:** Designer (if active), Editor(s), Pentester (if active), Keeper/Trainer (if active), QA report to you first; inspect actual evidence with `session_bridge_read_evidence`.
4. **Pre-check completeness before `COORDINATOR-TO-LEADER SUMMARY`:**
   * Specialist reports accounted for: Designer AI Studio targets/screenshots/read_image/rule IDs; each Editor skill confirmation, subagent coverage, backup, file-scope boundary, merge evidence; Pentester findings + residual untested areas; QA direct six-lens findings, `tester` UI results, viewports, console/network, evidence-folder paths; Keeper records; Trainer lesson/proposal versions; sourced Keeper research when requested.
   * Every claimed gate has verbatim command/tool block, `cwd`, UTC timestamp, exit code, `[REDACTED]` output; no summaries, skipped tests, out-of-scope edits or unapproved pushes.
   * Loop targeted fixes back (max 3 rounds), then send the consolidated report to Leader, who owns final grading/ledger.

## Native Flow Graph, Keeper & Trainer

Read-only `flow_graph_*`, `flow_memory_brief`, `flow_keeper_search/get`, `trainer_lesson_search` aid compact checks; report stale/missing indexes honestly. Only Editors run `flow_graph_index`; Host refuses it here. Tester is browser-only. Keeper writes rulebook/Keeper/`.kentaur-flow/keeper/`; Trainer writes only its store.

## Details in `references/`

* `references/bridge-protocol.md` · `references/editor-brief-templates.md` · `references/audit-checklist.md`
