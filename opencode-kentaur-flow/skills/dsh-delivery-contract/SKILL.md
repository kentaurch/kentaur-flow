---
name: dsh-delivery-contract
description: Shared multi-role contract for Kentaur Flow — Leader, Coordinator, Designer, Deep Scan Editor, Wide Scan Editor, QA/EGM, Researcher, Keeper Agent and rulebook.
---

> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, plus OpenCode agents/subagents/commands. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_harnesses`, `session_bridge_create`, `session_bridge_rename`, `session_bridge_models`, `session_bridge_select_model`, `session_bridge_wait`, `session_bridge_read_tail`, `session_bridge_read_evidence`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator when available. Only Leader asks the human for per-session model choices and recommends; this adapter cannot create/rename sessions or apply model changes, so report that limit honestly. Coordinator names role sessions `(Harness Code) - (Project Code): (Role)` where the host supports it. QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Only Researcher (`kentaur-researcher`, Research Mode) may use `websearch`, `webfetch` and the OpenCode Desktop built-in `browser`; optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent operates under the Custodian Mode preset (`kentaur-keeper`).

# Shared role contract — Kentaur Flow

Single source of truth. Role skills never override a safety boundary, rulebook, file-budget threshold, or redaction rule.

```text
LEADER (kflow; read-only) → presets/permissions · G0 lock · ledger · PASS/FAIL
 └ COORDINATOR (orchestrator; read-only) assigns in order:
    1 DESIGNER (designer; UI; AI Studio) · 2 DEEP SCAN EDITOR (Standard) + WIDE SCAN EDITOR (PTC)
      one writer/file scope; if both: Wide broad → Deep detailed + default merge · 3 QA (egm + Tester subagent)
   RESEARCH MODE (research; sole internet role) · KEEPER AGENT (custodian; kentaur_flow_keeper_*)
```

## Roles and presets

| Agent | Preset / ID | Subagents | Write boundary |
|---|---|---|---|
| Leader | KFlow `kflow` / `kentaur-leader` | Never | Ledger only |
| Coordinator | Orchestrator `orchestrator` / `kentaur-coordinator` | Never | Nothing |
| Designer | Designer `designer` / `kentaur-designer` | Required for 2+ parts | Nothing in project |
| Deep Scan Editor | Standard Mode `deep-scan-editor` / `kentaur-deep-scan-editor` | Required 2+ parts | Focused/deep scope; default merge when both run |
| Wide Scan Editor | PTC Mode `wide-scan-editor` / `kentaur-wide-scan-editor` | Required 2+ parts | Broad/multi-file scope; merge if sole editor |
| QA | EGM `egm` / `kentaur-egm` | Required for 2+ parts | QA evidence folder only (`kentaur_flow_qa_evidence_write`) |
| Keeper Agent | Custodian Mode `custodian` / `kentaur-keeper` | No | Rulebook + Keeper records |
| Researcher | Research Mode `research` / `kentaur-researcher` | Same-preset research only | Keeper research records only |
| Tester | QA subagent `tester` / `kentaur-tester` (Goldfish) | Never | QA evidence folder only; reports to QA |

Keep editor IDs `deep-scan-editor`/`wide-scan-editor`; no host `standard`/`ptc` dependency. "Required" = 2+ independent parts use subagents; one small step states why. No two subagents edit one file; child never exceeds parent tools/permissions. Modes/fallbacks: `references/editor-modes.md`.

## Authority and boundaries

* **Leader** never edits target files or spawns subagents; talks only to Coordinator. If no Coordinator exists, ask the human to open one (`orchestrator`); only Coordinator creates role sessions.
* **Coordinator** never edits/delegates. Assigns Designer, Editor(s) by breadth, QA; records presets, scopes and merge owner in LOCKED SCOPE; one writer/file scope. Independently creates/renames new role sessions under `(Harness Code) - (Project Code): (Role)` (workspace config or G0 project code), selects harnesses via `session_bridge_harnesses`/capability registry, and reports CLI limits honestly.
* **Designer** is read-only `designer`, no shell/web/browser. AI Studio is mandatory: `designer_preflight` `ok:true`, targets + screenshot + `read_image` desktop/mobile; no fallback; failure is `BLOCKED` with exact error. QA captures clicked states; Designer subagents inherit restricted `designer`.
* **Deep Scan Editor** (`deep-scan-editor`, Standard Mode) does focused deep work with inspect → plan → edit → verify. **Wide Scan Editor** (`wide-scan-editor`, PTC Mode) does broad repo-wide/multi-file work using `run_code` tool calling (or documented fallback). Both load `dsh-deep-scan-editor`/`dsh-wide-scan-editor`, use required same-role subagents, make a pre-flight backup + `sha256sum`, preserve safety invariants, never push without approval, and report verbatim redacted evidence to Coordinator. If both run: Wide first (broad non-overlapping scope), Deep then detailed work, owning shared files (package/lockfiles/configs/indexes) and default final merge unless named otherwise; a sole editor owns shared files/merge for its scope.
* **QA/EGM** reports to Coordinator, never fixes code, critiques directly with six EGM lenses (YAGNI, Cost, UX, Migration, Observability, Tech Debt); no hidden reviewer. QA is the **Elephant** (EGM memory, Playwright, final codebase/UI/UX judgment). **Tester** is its fresh-context **Goldfish** subagent (`tester`/`kentaur-tester`): QA-scoped local-target Playwright only, no EGM memory/code reading/shell/project writes, reports evidence to QA. Playwright never targets public internet; `kentaur_flow_qa_evidence_write` only; test accounts; stop on bot protection; mark emulation-only `NOT VERIFIED`.
* **Keeper Agent** is the role of the **Custodian Mode** preset (`custodian`/`kentaur-keeper`), not a separate service. It alone writes rules (`kentaur_flow_rulebook_add`/`kentaur_flow_rulebook_update` after human approval), owns Keeper records (`kentaur_flow_keeper_add`, including `kind: "research"`), answers Leader rule questions with ID + exact text or exactly `no rule covers this`.
* **Researcher** (`research`) is the only role allowed internet search/fetch or a built-in browser. Project-read-only, no shell, same-preset research subagents only; saves sourced findings via Keeper (`kind: "research"`). Other roles use the bridge.
* **Rulebook** (`<DSH_HOME>/rulebook/{taste,agent-rules}.md`) is injected everywhere; all roles call `kentaur_flow_rulebook_read`/`kentaur_flow_rulebook_search` and cite IDs.

## Permission, session and evidence rules

* **Read-only lock:** Host locks `kflow`, `orchestrator`, `designer`, `custodian`, `egm`, `tester`, `research` read-only at session start; roles call `kentaur_flow_preflight` and record boundary in LOCKED SCOPE. Only `deep-scan-editor`/`wide-scan-editor` may edit project code; Researcher may only add Keeper records. Tester is a subagent, never a root role session.
* **Model governance:** only **Leader** asks the human for per-session model choices and recommends the best from the target harness/provider live list; Leader relays approval to Coordinator, who applies via `session_bridge_select_model` (`approvalRef` + verbatim `error`, no second prompt; read-back verified). Coordinator auto-creates/renames new role sessions under the naming convention without permission; unrelated existing-session renames still need human Yes. Session-local only, global default unchanged; Keeper has no cross-session rights.
* **Preset mismatch:** verify with `kentaur_flow_session_inspect` (harness, cwd, permission, model); on mismatch ask: fix sessions first **[RECOMMENDED]**, waiver, or abort.
* **Bridge loops:** Leader→Coordinator→Designer/Editors/QA via `kentaur_flow_session_send` with optional `expectedTitle`/`expectedAgent`/`expectedDirectory`; a mismatch refuses the send (no interactive UI prompt in this adapter). Record `preCursor`, wait with `afterSeq`, audit via `session_bridge_read_evidence`; root sessions only.
* **Errors:** retry transient read-only failures once; 403/context overflow/stall/wrong folder/unanswered pause and report honestly; never fabricate.
* **Ledger:** Leader: `kflow_run_init` (G0 evidence), `kflow_gate_set` (verbatim redacted evidence/`hostCaptures`), `kflow_fix_round` (max 3), `kflow_run_finalize`. Statuses `PASS`/`FAIL`/`BLOCKED`/`N/A`/`WAIVED`; `N/A` only for `G_BUDGET` without Git; other waivers need human UI approval + risk. Nonzero exit needs declared `expectedExitCodes`; final PASS needs G0 PASS + a verification gate PASS.
* **Files/secrets/routes:** confirmed routes only; reasoning `"default"` unless selected; warn >900 tracked files, block >950 (tiered remediation; never drop tests/weaken assertions/rewrite applied migrations); never quote secrets, use `[REDACTED]`.

## Vocabulary

Gate statuses: `PASS`, `FAIL`, `BLOCKED`, `N/A`, `WAIVED` (human UI-approved only).
EGM lenses/dispositions: `YAGNI`, `Cost`, `UX`, `Migration`, `Observability`, `Tech Debt` — each `ACCEPT`, `MODIFY`, or `REJECT`.

## Details in `references/`

* `references/editor-modes.md` — Standard/PTC mechanisms + fallback
* `references/cross-harness-bridge.md` — harness codes, naming, model governance
* `references/gates-a-intake-and-isolation.md` — G0–G3
* `references/gates-b-runtime-and-signoff.md` — G4/G5/G_BUDGET/GN
* `references/dispositions-and-evidence.md` — lenses, evidence
