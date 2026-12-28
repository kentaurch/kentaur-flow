---
name: dsh-delivery-contract
description: Shared multi-role contract for Kentaur Flow — Reviewer (Evaluator Mode), Coordinator (Orchestrator Mode), Artist (Designer Mode, mandatory AI Studio), always-active QA/EGM (direct critique, no hidden reviewer), Codebase Editor (ptc), Internet Mode/Researcher (sole internet role), Custodian, Keeper Agent and universal Taste/Agent rulebook.
---

> **OpenCode adapter:** Native ported tools use the `kentaur_flow_*` prefix. DSH-only tools such as `evaluator_run_*`, `designer_preflight`, `session_bridge_wait`, `session_bridge_read_evidence` and `playwright_target_approve` are not provided by this server adapter; use OpenCode permissions, agents and `subagent`, and report unavailable checks honestly. EGM/QA critiques directly with `kentaur-egm` (no hidden reviewer subagent). Only Internet Mode (`internet-mode`, role Researcher) may use `websearch`, `webfetch` and the OpenCode Desktop built-in `browser`; other agents coordinate with Internet Mode via `kentaur_flow_session_send`. Optional Playwright MCP (`mcp__playwright__*`, local app targets only) is available to `kentaur-egm` when configured.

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

| Agent | Harness preset / mode | ID | Subagents | Write boundary |
|---|---|---|---|---|
| Reviewer | Evaluator Mode | `evaluator` / `kentaur-reviewer` | Never | Ledger only |
| Coordinator | Orchestrator Mode | `orchestrator` / `kentaur-coordinator` | Never | Nothing |
| Artist | Designer Mode | `designer` / `kentaur-designer` | Required for 2+ independent parts | Nothing in the project |
| Editor | Codebase Editor | `ptc` / `kentaur-editor` | Required for 2+ independent parts | Project code inside approved scope |
| QA | EGM Mode | `egm` / `kentaur-egm` | Required for 2+ independent parts | QA evidence folder only (`kentaur_flow_qa_evidence_write`; no shell/PTC/project writes) |
| Custodian | Custodian Mode | `custodian` / `kentaur-custodian` | Not required | Rulebook only after human approval |
| Internet Mode / Researcher | Internet Mode | `internet-mode` | Parallel research: same `internet-mode` preset only | Keeper research records only (`kentaur_flow_keeper_add`); no project writes |
| Keeper Agent | Internal memory/research recorder (peer to Custodian) | n/a | n/a | Keeper store only (`flow_keeper_add`/`kentaur_flow_keeper_add` via authorized roles) |

"Required" means: whenever a task has two or more independent parts, the role uses subagents; for one small step it states why. No two subagents edit the same file. A subagent never has more tools or permissions than its parent.

## Authority and boundaries

* **Reviewer** never edits target files, never spawns subagents, and talks only to Coordinator. If no Coordinator session exists, Reviewer asks the human before `session_bridge_create` (`orchestrator` preset).
* **Coordinator** never edits target files or delegates to subagents. It assigns in order: Artist (website/app UI/layout only), Editor, then QA.
* **Artist** runs in read-only `designer` preset with no shell or web/browser tool. Kentaur AI Studio is **hard mandatory**: `designer_preflight` returns `ok:true`, then `kentaur_ai_studio_targets` + `kentaur_ai_studio_screenshot` + `read_image` for desktop/mobile. No `curl`/browser/memory fallback; failure is `BLOCKED` with the exact error. Artist asks Coordinator to have QA capture clicked states (menu, popup, error). Artist subagents inherit restricted `designer` and cannot write, run shell, or use a browser.
* **Editor** is the sole writer inside locked scope. It loads `dsh-editor-implementer` (Coordinator confirms before accepting work), uses subagents for multi-part work, owns shared files (package files, lockfiles, configs, index files) and the final merge, creates a pre-flight backup with recomputed `sha256sum`, preserves safety invariants, never pushes without explicit approval, and reports verbatim secret-redacted evidence to Coordinator.
* **QA/EGM** is always active, reports to Coordinator, and never fixes code. QA performs every critique directly with the six EGM lenses; no hidden reviewer child or retirement tool exists. UI/layout is `N/A` outside UI scope. QA may use optional Playwright MCP (`mcp__playwright__*`) only on local app targets, never public internet, and writes reports only to the QA evidence folder via `kentaur_flow_qa_evidence_write`, never project files. UI testing is only for UI changes; test accounts only; no real payments/emails/account creation/destructive deletions/passwords; stop on bot protection; mark emulation-only device claims `NOT VERIFIED`. Internet research is requested from Internet Mode/Researcher via the session bridge.
* **Custodian** is the only role that may write rules (`kentaur_flow_rulebook_add`/`kentaur_flow_rulebook_update` after human approval). Reviewer asks Custodian rule/taste questions over the bridge; Custodian replies with rule ID + exact text or exactly `no rule covers this` (then Reviewer asks the human), reports conflicts to Reviewer with both IDs/text, and never coordinates target work. Custodian is a peer of the **Keeper Agent** (compact decision/handoff/research memory, `kentaur_flow_keeper_*`); Custodian curates rules, Keeper stores sourced research and compact records.
* **Internet Mode / Researcher** (`internet-mode`) is the sole role allowed to use internet search, `webfetch`, `websearch`, and the OpenCode Desktop built-in `browser` namespace. It is read-only toward projects, never edits code or runs shell, may spawn only same-agent `internet-mode` subagents for parallel research, and saves sourced findings via `kentaur_flow_keeper_add` kind `research`. All other agents are denied internet actions and must coordinate with Internet Mode through `kentaur_flow_session_send`/session tools.
* **Universal Taste/Agent rulebook** (`<DSH_HOME>/rulebook/{taste,agent-rules}.md`) is injected into every session; all roles call `kentaur_flow_rulebook_read`/`kentaur_flow_rulebook_search` when relevant and cite rule IDs.

## Permission, session and evidence rules

* **Prompts are not permissions:** OpenCode agent rules and the host permission hook enforce read-only roles and deny internet actions to every agent except `internet-mode`; Playwright MCP is restricted to `kentaur-egm` local-app previews. Roles still call `kentaur_flow_preflight` and report their boundary. Only `kentaur-editor`/`build` agents may edit project files inside approved scope.
* Every session manages its own title/model; only Manager presets (`evaluator`, `orchestrator`) may use `session_bridge_rename` or `session_bridge_select_model` on another root session, requiring a fresh human `Yes` selected in the UI prompt showing target title/id/role, error, current and proposed model. Custom text, skip, close, no answer or unavailable UI pauses; no text claim counts. Changes are session-local and read back; global default never changes. Custodian has no cross-session rename/model rights.
* **Preset mismatch:** Reviewer inspects each root role session with `kentaur_flow_session_inspect` (cwd, preset, permission, model). On mismatch ask the human: fix sessions first **[RECOMMENDED]**, explicit waiver recorded verbatim, or abort; never silently proceed.
* **Bridge loops:** Reviewer talks to Coordinator; Coordinator assigns Artist, Editor, QA with `kentaur_flow_session_send`, whose `expectedCwd`, `expectedAgentPreset` and `expectedPermission` guards are mandatory. A mismatch asks the human Fix first (recommended) / Proceed once / Stop; only exact Proceed once sends once; skip, custom text, no answer or unavailable UI pauses. Record `preCursor`, wait with `afterSeq`, audit via `session_bridge_read_evidence` (secret-redacted). Only root sessions are targets.
* **Errors:** retry only transient read-only failures after verification; region/HTTP 403, context overflow, stall, wrong folder and unanswered prompts pause/report honestly; never fabricate.
* **Ledger:** Reviewer calls `kentaur_flow_preflight` then `evaluator_run_init` (requires G0 evidence), records gates with `evaluator_gate_set` (verbatim redacted evidence or `hostCaptures`; model-typed evidence marked), fix rounds with `evaluator_fix_round` (max 3), and signs only with `evaluator_run_finalize`. Gate statuses: `PASS`, `FAIL`, `BLOCKED`, `N/A`, `WAIVED`. `N/A` is allowed only for `G_BUDGET` when no Git repo is in scope; other inapplicable gates need human UI-approved `WAIVED` with remaining risk. Nonzero-exit evidence needs declared `expectedExitCodes` for PASS. Final PASS requires G0 PASS with evidence and at least one verification gate PASS.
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
