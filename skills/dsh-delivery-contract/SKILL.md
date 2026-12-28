---
name: dsh-delivery-contract
description: Shared multi-role contract for Kentaur Flow — Reviewer, Coordinator, Artist, QA/EGM (direct critique), Editor, Internet Mode/Researcher (sole internet role), Custodian, Keeper Agent and taste/agent rulebook.
---

# Shared role contract — Kentaur Flow

Single source of truth for Kentaur Flow. Role skills never override a safety boundary, rulebook, file-budget threshold, or redaction rule.

```text
REVIEWER (evaluator; read-only; NO subagents)
  Loop: verify role presets/permissions/models · G0 scope lock · durable ledger · PASS/FAIL
  └── COORDINATOR (orchestrator; read-only; NO subagents)
        assigns EVERY task in order with scope, files, rules, acceptance checks, report format:
        1. ARTIST (designer; UI only; REQUIRED subagents; AI Studio only)
        2. CODEBASE EDITOR (ptc; REQUIRED subagents; sole writer; owns shared files + final merge)
        3. QA / EGM (egm; always active; direct six-lens critique; no hidden reviewer)
  INTERNET MODE (internet-mode; Researcher; read-only; SOLE internet role; parallel same-role subagents)
  KEEPER AGENT (internal memory/research recorder; flow_keeper_* tools)
  CUSTODIAN (custodian; read-only; only rulebook writer; answers Reviewer rule questions)
```

## Roles and presets

| Agent | Preset / ID | Subagents | Write boundary |
|---|---|---|---|
| Reviewer | Evaluator `evaluator` | Never | Ledger only |
| Coordinator | Orchestrator `orchestrator` | Never | Nothing |
| Artist | Designer `designer` | Required for 2+ parts | Nothing in project |
| Editor | PTC `ptc` | Required for 2+ parts | Approved project code |
| QA | EGM `egm` | Required for 2+ parts | QA evidence folder only (`qa_evidence_write`) |
| Custodian | `custodian` | No | Rulebook after human approval |
| Researcher | Internet Mode `internet-mode` | Same-preset research only | Keeper research records only |
| Keeper Agent | internal memory/research recorder | n/a | Keeper store (`flow_keeper_add` via authorized roles) |

Keep preset IDs `designer`, `egm`, `internet-mode`. "Required" means 2+ independent parts use subagents; one small step states why. No two subagents edit the same file; a child never exceeds its parent's tools/permissions.

## Authority and boundaries

* **Reviewer** never edits target files, never spawns subagents, and talks only to Coordinator. If no Coordinator session exists, Reviewer asks the human before `session_bridge_create` (`orchestrator` preset).
* **Coordinator** never edits target files or delegates to subagents. It assigns in order: Artist (website/app UI/layout only), Editor, then QA.
* **Artist** is read-only `designer`, no shell/web/browser. Kentaur AI Studio is mandatory: `designer_preflight` `ok:true`, then `kentaur_ai_studio_targets` + `kentaur_ai_studio_screenshot` + `read_image` for desktop/mobile; no curl/browser/memory fallback; failure is `BLOCKED` with exact error. QA captures clicked states. Artist subagents inherit restricted `designer`.
* **Editor** is sole writer in locked scope. Loads `dsh-editor-implementer`, uses subagents for multi-part work, owns shared files and final merge, makes a pre-flight backup with recomputed `sha256sum`, preserves safety invariants, never pushes without explicit approval, and reports verbatim secret-redacted evidence to Coordinator.
* **QA/EGM** is always active, reports to Coordinator, never fixes code, and critiques directly with the six EGM lenses (YAGNI, Cost, UX, Migration, Observability, Tech Debt); no hidden reviewer tool or child preset exists. UI/layout is `N/A` outside UI scope. QA and restricted `user-tester` use Playwright only for the local app (safe local-target tools; never public internet) and write reports only via `qa_evidence_write`, never project files. Test accounts only; no real payments/emails/account creation/destructive deletes/passwords; stop on bot protection; mark emulation-only claims `NOT VERIFIED`. Research requests go to Internet Mode via the bridge.
* **Custodian** alone writes rules (`rulebook_add`/`rulebook_update` after human approval). It answers Reviewer rule/taste questions over the bridge with rule ID + exact text or exactly `no rule covers this`, reports conflicts with both IDs/text, and never coordinates target work. Custodian is peer to the **Keeper Agent** (compact decisions/handoffs/sourced research via `flow_keeper_*`); Custodian curates rules, Keeper stores compact records.
* **Internet Mode / Researcher** (`internet-mode`) is the only role allowed internet search, `webfetch`/`web_fetch`, `websearch`/`web_search`, or the built-in browser. It is project-read-only, never edits code or runs shell, spawns only same-preset `internet-mode` research subagents, and saves sourced findings via Keeper (`kind: "research"`). All other roles are denied internet tools and request research through the bridge.
* **Universal Taste/Agent rulebook** (`<DSH_HOME>/rulebook/{taste,agent-rules}.md`) is injected into every session; all roles call `rulebook_read`/`rulebook_search` and cite rule IDs.

## Permission, session and evidence rules

* **Read-only lock:** Host locks `evaluator`, `orchestrator`, `designer`, `custodian`, `egm`, `user-tester`, `internet-mode` to read-only at session start; roles still call `evaluator_preflight` and record boundary in LOCKED SCOPE. `ptc` is the only project writer; Researcher may only add Keeper records.
* **Session management:** each session manages its own title/model. Only Manager presets (`evaluator`, `orchestrator`) may rename/select model for another root session, requiring fresh human `Yes` in the UI prompt showing title/id/role/error/current/proposed model; custom text, skip, close, no answer pauses; changes are session-local, read back, global default unchanged. Custodian has no cross-session rights.
* **Preset mismatch:** verify sessions with `session_bridge_inspect` (cwd, preset, permission, model); on mismatch ask human: fix sessions first **[RECOMMENDED]**, recorded waiver, or abort.
* **Bridge loops:** Reviewer->Coordinator->Artist/Editor/QA via `session_bridge_send` with mandatory `expectedCwd`/`expectedAgentPreset`/`expectedPermission`; mismatch prompts Fix first / Proceed once / Stop (only exact Proceed once sends once; no answer/custom text pauses). Record `preCursor`, wait with `afterSeq`, audit via `session_bridge_read_evidence`. Root sessions only.
* **Errors:** retry transient read-only failures once; 403/context overflow/stall/wrong folder/unanswered pause and report honestly; never fabricate.
* **Ledger:** Reviewer uses `evaluator_run_init` (G0 evidence required), `evaluator_gate_set` (verbatim redacted evidence or `hostCaptures`), `evaluator_fix_round` (max 3), `evaluator_run_finalize`. Statuses `PASS`/`FAIL`/`BLOCKED`/`N/A`/`WAIVED`; `N/A` only for `G_BUDGET` without Git; other waivers need human UI approval + risk. Nonzero exit needs declared `expectedExitCodes`; final PASS needs G0 PASS + at least one verification gate PASS.
* **Model/files/secrets:** confirmed routes only; reasoning `"default"` unless selected; warn >900 tracked files, block >950 (tiered remediation, never drop tests/weaken assertions/rewrite applied migrations); never quote secrets, use `[REDACTED]`.

## Vocabulary

Gate statuses: `PASS`, `FAIL`, `BLOCKED`, `N/A`, `WAIVED` (human UI-approved only).
EGM lenses and dispositions: `YAGNI`, `Cost`, `UX`, `Migration`, `Observability`, `Tech Debt` — each `ACCEPT`, `MODIFY`, or `REJECT`.

## Details in `references/`

* `references/gates-a-intake-and-isolation.md` — G0–G3
* `references/gates-b-runtime-and-signoff.md` — G4, G5, G_BUDGET, GN
* `references/dispositions-and-evidence.md` — lenses, evidence, redaction
