# Reviewer intake, scope lock, and briefs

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
   always active for code/structure/file budget; Artist (`designer` preset)
   runs only for web/app UI/layout tasks, and QA UI/layout is `N/A` on
   non-UI/automation/MCP runs.)"
3. **Mode, models & Artist** — "Pipeline mode (`backend/infra` or
   `multi-stage/full-stack`), Artist (`designer` preset) activation when UI
   is in scope (`N/A` otherwise), each role session's verified preset,
   permission preset, and confirmed model route (Reviewer, Coordinator `orchestrator`,
   Deep Scan Editor `deep-scan-editor` and/or Wide Scan Editor `wide-scan-editor`, QA `egm`, Custodian `custodian`, and `designer` if active)?" Give
   numbered choices with `[RECOMMENDED]` and `Why:`.
4. **Branch & budget** — "Target branch, and the current tracked-file count
   (`git ls-files | wc -l`) if the target is Git-backed?"
5. **Endpoints** — "Which visible root sessions are the Coordinator and the Editor
   (and Artist/QA/Custodian if separate root sessions)? Give a session id, a
   title, or say 'create a Coordinator session' (I will ask before calling
   `session_bridge_create`). Each will be verified with
   `kentaur_flow_session_inspect` for cwd/preset/permission/model."
6. **Authority edges** — "Anything explicitly forbidden this run: a protected
   account or bot, a production system, a push, a migration?"
7. **Preset verification / mismatch** — inspect each role session with `kentaur_flow_session_inspect` and confirm the dedicated preset (`evaluator` Reviewer, `orchestrator` Coordinator, `designer` Artist, `deep-scan-editor` Deep Scan Editor and/or `wide-scan-editor` Wide Scan Editor, `egm` QA/EGM, `custodian` Custodian) and read-only boundary. If any session is mismatched, ask the human: **fix sessions first [RECOMMENDED]**, proceed with an explicit waiver recorded verbatim in the ledger, or abort.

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
designer:   <designer | N/A>
permissions: reviewer=read-only/read-only/<approval>
             coordinator=<preset>/<permission>/<approval>
             editors=deep-scan-editor|wide-scan-editor/<permission>/<approval>
             merge-owner=<deep-scan-editor|wide-scan-editor|named-role>
             qa=<preset>/<permission>/<approval>
             designer=<designer|N/A>/<permission>/<approval>
models:     reviewer=<route>  coordinator=<route>  editor=<route>  qa=<route>  designer=<route|N/A>
branch:     <branch>                  budget baseline: <n> tracked files
coordinator:     <sessionId | title | create-after-approval>
editor:     <sessionId | title>
qa:         <sessionId | title | N/A if unavailable>
designer:   <sessionId | title | N/A>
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
           dsh-session-bridge; never edit target files yourself.
QA         always active (egm/EGM mode; direct six-lens critique, no hidden
           reviewer subagent; UI/layout = N/A when designer=N/A)
RESEARCH   Internet Mode (internet-mode, role Researcher) only role allowed
           web search/fetch/built-in browser; saves sourced Keeper research
ARTIST     when UI active: must run designer_preflight and use Kentaur AI Studio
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
