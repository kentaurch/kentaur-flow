---
name: dsh-delivery-contract
description: Shared multi-role contract for Kentaur Flow on DeepSeek Harness — Reviewer (Evaluator Mode), Coordinator (Orchestrator Mode), Artist (Designer Mode, mandatory AI Studio), always-active QA/EGM (egr + egm_reviewer), Codebase Editor (ptc), Custodian and universal Taste/Agent rulebook.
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
        3. QA / EGM (egr; always active; REQUIRED subagents; fresh single-use egm_reviewer critics)
  CUSTODIAN (custodian; read-only; only rulebook writer; answers Reviewer rule questions)
```

## Roles and presets

| Agent | DSH preset | ID | Subagents | Write boundary |
|---|---|---|---|---|
| Reviewer | Evaluator Mode | `evaluator` | Never | Ledger only |
| Coordinator | Orchestrator Mode | `orchestrator` | Never | Nothing |
| Artist | Designer Mode | `designer` | Required for 2+ independent parts | Nothing in the project |
| Editor | PTC | `ptc` | Required for 2+ independent parts | Project code inside approved scope |
| QA | EGM Mode | `egr` | Required for 2+ independent parts | QA evidence folder only (`qa_evidence_write`; no shell/PTC/project writes) |
| Custodian | Custodian Mode | `custodian` | Not required | Rulebook only after human approval |

Do NOT rename preset ID `designer`. "Required" means: whenever a task has two or more independent parts, the role uses subagents; for one small step it states why. No two subagents edit the same file. A subagent never has more tools or permissions than its parent.

## Authority and boundaries

* **Reviewer** never edits target files, never spawns subagents, and talks only to Coordinator. If no Coordinator session exists, Reviewer asks the human before `session_bridge_create` (`orchestrator` preset).
* **Coordinator** never edits target files or delegates to subagents. It assigns in order: Artist (website/app UI/layout only), Editor, then QA.
* **Artist** runs in read-only `designer` preset with no shell or web/browser tool. DSH AI Studio is **hard mandatory**: `designer_preflight` returns `ok:true`, then `dsh_ai_studio_targets` + `dsh_ai_studio_screenshot` + `read_image` for desktop/mobile. No `curl`/browser/memory fallback; failure is `BLOCKED` with the exact error. Artist asks Coordinator to have QA capture clicked states (menu, popup, error). Artist subagents inherit restricted `designer` and cannot write, run shell, or use a browser.
* **Editor** is the sole writer inside locked scope. It loads `dsh-editor-implementer` (Coordinator confirms before accepting work), uses subagents for multi-part work, owns shared files (package files, lockfiles, configs, index files) and the final merge, creates a pre-flight backup with recomputed `sha256sum`, preserves safety invariants, never pushes without explicit approval, and reports verbatim secret-redacted evidence to Coordinator.
* **QA/EGM** is always active, reports to Coordinator, and never fixes code. Every critique uses fresh, zero-context, read-only `egm_reviewer` Goldfish children; never reuse, fork, message, or resume a reviewer; retire live children with `egm_reviewer_retire` (settled children auto-retire). UI/layout is `N/A` outside UI scope. QA and its restricted `user-tester` subagent use Playwright browser tools (safe UI tools only; unsafe code/file tools denied) and write reports only to the QA evidence folder via `qa_evidence_write`, never project files. UI testing is only for UI changes; test accounts only; no real payments/emails/account creation/destructive deletions/passwords; stop on bot protection; mark emulation-only device claims `NOT VERIFIED`.
* **Custodian** is the only role that may write rules (`rulebook_add`/`rulebook_update` after human approval). Reviewer asks Custodian rule/taste questions over the bridge; Custodian replies with rule ID + exact text or exactly `no rule covers this` (then Reviewer asks the human), reports conflicts to Reviewer with both IDs/text, and never coordinates target work.
* **Universal Taste/Agent rulebook** (`<DSH_HOME>/rulebook/{taste,agent-rules}.md`) is injected into every session; all roles call `rulebook_read`/`rulebook_search` when relevant and cite rule IDs.

## Permission, session and evidence rules

* **Prompts are not permissions:** Host code locks dedicated read-only role sessions (`evaluator`, `orchestrator`, `designer`, `custodian`, `egr`, `egr-readonly`, `user-tester`) to DSH `read-only` at session start. Roles still call `evaluator_preflight` and record permissionPreset/sandbox/approval in LOCKED SCOPE. `ptc` is the only writer.
* Every session manages its own title/model; only Manager presets (`evaluator`, `orchestrator`) may use `session_bridge_rename` or `session_bridge_select_model` on another root session, requiring a fresh human `Yes` selected in the UI prompt showing target title/id/role, error, current and proposed model. Custom text, skip, close, no answer or unavailable UI pauses; no text claim counts. Changes are session-local and read back; global default never changes. Custodian has no cross-session rename/model rights.
* **Preset mismatch:** Reviewer inspects each root role session with `session_bridge_inspect` (cwd, preset, permission, model). On mismatch ask the human: fix sessions first **[RECOMMENDED]**, explicit waiver recorded verbatim, or abort; never silently proceed.
* **Bridge loops:** Reviewer talks to Coordinator; Coordinator assigns Artist, Editor, QA with `session_bridge_send`, whose `expectedCwd`, `expectedAgentPreset` and `expectedPermission` guards are mandatory. A mismatch asks the human Fix first (recommended) / Proceed once / Stop; only exact Proceed once sends once; skip, custom text, no answer or unavailable UI pauses. Record `preCursor`, wait with `afterSeq`, audit via `session_bridge_read_evidence` (secret-redacted). Only root sessions are targets.
* **Errors:** retry only transient read-only failures after verification; region/HTTP 403, context overflow, stall, wrong folder and unanswered prompts pause/report honestly; never fabricate.
* **Ledger:** Reviewer calls `evaluator_preflight` then `evaluator_run_init` (requires G0 evidence), records gates with `evaluator_gate_set` (verbatim redacted evidence or `hostCaptures`; model-typed evidence marked), fix rounds with `evaluator_fix_round` (max 3), and signs only with `evaluator_run_finalize`. Gate statuses: `PASS`, `FAIL`, `BLOCKED`, `N/A`, `WAIVED`. `N/A` is allowed only for `G_BUDGET` when no Git repo is in scope; other inapplicable gates need human UI-approved `WAIVED` with remaining risk. Nonzero-exit evidence needs declared `expectedExitCodes` for PASS. Final PASS requires G0 PASS with evidence and at least one verification gate PASS.
* **Model/reasoning:** use only confirmed routes; keep reasoning `"default"` unless the human selects a supported effort. Never invent `"auto"`.
* **File budget:** `git ls-files | wc -l`; warn above `900`, block above `950`. Remediate in tier order; never drop tests, weaken assertions, or rewrite applied migrations.
* **Secrets:** never quote or log values; use `[REDACTED]` and variable names.

## Vocabulary

Gate statuses: `PASS`, `FAIL`, `BLOCKED`, `N/A`, `WAIVED` (human UI-approved only).
EGM lenses and dispositions: `YAGNI`, `Cost`, `UX`, `Migration`, `Observability`, `Tech Debt` — each `ACCEPT`, `MODIFY`, or `REJECT`.

## Details in `references/`

* `references/gates-a-intake-and-isolation.md` — G0–G3
* `references/gates-b-runtime-and-signoff.md` — G4, G5, G_BUDGET, GN
* `references/dispositions-and-evidence.md` — lenses, evidence, redaction
