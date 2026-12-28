> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, plus OpenCode agents/subagents/commands. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_harnesses`, `session_bridge_create`, `session_bridge_rename`, `session_bridge_models`, `session_bridge_select_model`, `session_bridge_wait`, `session_bridge_read_tail`, `session_bridge_read_evidence`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator when available. Only Leader asks the human for per-session model choices and recommends; this adapter cannot create/rename sessions or apply model changes, so report that limit honestly. Coordinator names role sessions `(Harness Code) - (Project Code): (Role)` where the host supports it. QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Only Researcher (`kentaur-researcher`, Research Mode) may use `websearch`, `webfetch` and the OpenCode Desktop built-in `browser`; optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent operates under the Custodian Mode preset (`kentaur-keeper`).

# Leader intake, scope lock, and briefs

## Intake question set (G0)

Ask in short, focused steps (grouping into as few questions as the interface
allows). Whenever no interactive choice card is rendered, always present
numbered options (`1`, `2`, `3`...) with `[RECOMMENDED]` and a short `Why:`
on each option; do not announce a run before the answers exist. Adapt the
wording, keep the fields, and never claim a model is available or works
without confirmation/probe.

0. **Preflight** — call `kentaur_flow_preflight` and confirm `permissionPreset: read-only`, `sandbox: read-only`. If it cannot lock read-only, stop with `BLOCKED`; do not ask scope questions while your own boundary is open.
1. **Target & boundary** — "Exact repository/directory (absolute path), host,
   and the OS user/account boundary the work may touch?" Offer numbered
   options from visible workspace paths plus a write-in, with `[RECOMMENDED]`
   and `Why:`. Never assume the current directory or OS user (`ubuntu` vs.
   another service account) is the target.
2. **Services & UI scope** — "Which services, units, containers, ports, or jobs
   are in scope (`none` is valid), and is Web/App UI/layout in scope? (QA is
   always active for code/structure/file budget; Designer (`designer` preset)
   runs only for web/app UI/layout tasks, and QA UI/layout is `N/A` on
   non-UI/automation/MCP runs.)"
3. **Mode, project, harnesses, models & Designer** — "Pipeline mode
   (`backend/infra` or `multi-stage/full-stack`), project code (`KT`, `KS`,
   `KF` or configured uppercase code; read from workspace `.kentaur-flow.json`
   when present), target harness per role (`DSH`/`OPD`/`CLC`/`CDX` from
   `session_bridge_harnesses` + capability registry), Designer (`designer`)
   activation when UI is in scope (`N/A` otherwise), each role session's
   verified preset/permission, and confirmed per-session model from the target
   harness live model list (`session_bridge_models({ harness })`). **Only Leader
   asks the human per-session model choices and recommends** with reasons." Give
   numbered choices with `[RECOMMENDED]` and `Why:`.
4. **Branch & budget** — "Target branch, and the current tracked-file count
   (`git ls-files | wc -l`) if the target is Git-backed?"
5. **Endpoints** — "Which visible root sessions are the Coordinator and the Editor
   (and Designer/QA/Keeper Agent if separate root sessions)? Give a session id, a
   title, or say 'create a Coordinator session' (I will ask before calling
   `session_bridge_create`). Each will be verified with
   `kentaur_flow_session_inspect` for cwd/preset/permission/model."
6. **Authority edges** — "Anything explicitly forbidden this run: a protected
   account or bot, a production system, a push, a migration?"
7. **Preset verification / mismatch** — inspect each role session with `kentaur_flow_session_inspect` and confirm harness, dedicated preset (`kflow` Leader, `orchestrator` Coordinator, `designer` Designer, `deep-scan-editor`/`wide-scan-editor` Editors, `egm` QA/EGM Elephant, `custodian` Keeper Agent, `research` Researcher; Tester is a QA-only subagent, never a root session) and read-only boundary. If any session is mismatched, ask the human: **fix sessions first [RECOMMENDED]**, proceed with an explicit waiver recorded verbatim in the ledger, or abort.

If an answer is missing, ask again in one focused question. Do not infer it "to
save a round trip": an inferred scope is an out-of-scope mutation waiting to
happen.

## LOCKED SCOPE block

Post this as a single fenced block, verbatim values, no abbreviations:

```text
LOCKED SCOPE — confirmed by human at <UTC ISO-8601>
path:       /absolute/path            host: <hostname>
account:    <os user / tenant / account boundary>
services:   <units | containers | ports | jobs | none>
mode:       backend/infra | multi-stage/full-stack
project:    <ProjectCode>             ui: <active | N/A>
permissions: leader=kflow:read-only
             coordinator=orchestrator:<permission>
             editors=deep-scan-editor|wide-scan-editor:<permission>
             merge-owner=<deep-scan-editor|wide-scan-editor|named-role>
             qa=egm:<permission>  keeper=custodian:<permission>
             researcher=research:<permission>  designer=<designer|N/A>:<permission>
sessions:   leader=<harness:id|title>  coordinator=<harness:id|title>
             editors=<harness:id|title>  qa=<harness:id|title>
             keeper=<harness:id|title>  researcher=<harness:id|title>
             designer=<harness:id|title|N/A>
models:     per-session routes approved by human via Leader; Coordinator applies
            with session_bridge_select_model(approvalRef + verbatim error)
branch:     <branch>                  budget baseline: <n> tracked files
forbidden:  <everything the human ruled out this run>
human said: "<quoted confirmation>"
```

Then one sentence: "Anything outside this tuple is out of scope; I will report
what I see there and change nothing."

## Dispatch brief to the Coordinator

Self-contained — the Coordinator must not need the main conversation. Keep it under a
screenful and machine-checkable:

```text
INTAKE <run-id>

SCOPE      <the LOCKED SCOPE block, pasted>
DO         <one sentence: what the assigned Editor(s) must produce>
EDITOR(S)  sessionId=<id>  (or: title=<title>)  — you drive this session over
           cross-harness session bridge; never edit target files yourself.
QA         always active (egm, EGM Mode, Elephant; retains EGM memory, owns
           Playwright and final judgment; direct six-lens critique, no hidden
           reviewer subagent; spawns fresh-context Tester Goldfish subagent for
           UI/UX walkthroughs; UI/layout = N/A when designer=N/A)
RESEARCH   Research Mode (research, role Researcher) only role allowed
           web search/fetch/built-in browser; saves sourced Keeper research
DESIGNER   when UI active: must run designer_preflight and use Kentaur AI Studio
           (kentaur_ai_studio_targets + kentaur_ai_studio_screenshot + read_image),
           desktop/mobile annotated screenshots, no shell/web/browser tools,
           no fallback; human "go" before Editor layout edits; clicked states
           captured by QA through Coordinator.
RULEBOOK   Apply universal Taste/Agent rules; cite relevant rule IDs.
SPEC       Require a short spec note with dispositions per EGM lens
           (YAGNI, Cost, UX, Migration, Observability, Tech Debt):
           ACCEPT | MODIFY | REJECT, one line of reason each.
GATES      G1 inventory+backup · G2 cleanup+secret hygiene · G3 runtime/isolation
           G4 model routing+bounds · G5 health/tests/safety invariants
           G_BUDGET tracked files (<=950, warn >900) · GN clean state/scope
EVIDENCE   For each gate: fenced block with $ command, cwd, UTC time, exit code,
           verbatim output, secrets as [REDACTED]. No summaries.
ROUNDS     Max 3 fix rounds. Then report BLOCKED with the exact missing proof.
RETURN     Gate table (status + one line each), verbatim evidence, actions taken,
           residual risks, and an explicit per-gate status. Do not grade PASS on
           a claim you did not run.
```

## Targeted fix request (to the Coordinator)

```text
FIX ROUND <n> — run <run-id>
gate:        G<n> (<name>)
status:      FAIL | BLOCKED
why:         <the exact sentence that failed the audit, e.g. "backup named but
             sha256sum never shown"; "test summary quoted without exit code">
produce:     <the exact acceptance shape, e.g. "the block from
             `sha256sum /abs/backup/<stamp>.tar.gz` with cwd and exit code">
also:        re-run the independent probe you listed, so we can compare blocks.
do not:      weaken a test, skip a check, change scope, or answer with a summary.
```

One fix request per failed gate, and each round restates the full gate table so a
regression cannot hide between rounds.

## Escalation to the human

```text
ESCALATION — run <run-id>
state:    <stalled | no-permission | unsafe | out-of-scope-request | route-blocked>
observed: <verbatim state: last bridge reason, last message seq, exit code>
blocked:  <gate and the precise proof that cannot be produced>
options:  1) <narrower action>  2) <substitution>  3) accept residual
need:     your explicit decision; I do not waive a gate on your behalf.
```

Never escalate with a fabricated placeholder result attached. An escalation that
guesses what the answer "would have been" is worse than a stall.
