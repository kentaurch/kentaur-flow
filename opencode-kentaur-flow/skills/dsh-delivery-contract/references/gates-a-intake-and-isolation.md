> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, plus OpenCode agents/subagents/commands. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_harnesses`, `session_bridge_create`, `session_bridge_rename`, `session_bridge_models`, `session_bridge_select_model`, `session_bridge_wait`, `session_bridge_read_tail`, `session_bridge_read_evidence`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator when available. Only Leader asks the human for per-session model choices and recommends; this adapter cannot create/rename sessions or apply model changes, so report that limit honestly. Coordinator names role sessions `(Harness Code) - (Project Code): (Role)` where the host supports it. QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Only Researcher (`kentaur-researcher`, Research Mode) may use `websearch`, `webfetch` and the OpenCode Desktop built-in `browser`; optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent operates under the Custodian Mode preset (`kentaur-keeper`).

# Gates A — intake, inventory, hygiene, isolation (G0-G3)

Canonical definitions. A gate is graded only from observable state. Each gate
states its pass criteria, the evidence that satisfies it, and the failures that
must be graded `FAIL` or `BLOCKED`. Commands are templates: adapt paths, unit
names, and hosts to the locked scope, and never paste a secret.

## G0 — Intake and scope lock

**Pass criteria.** `kentaur_flow_preflight` returned `permissionPreset: read-only` for the Leader session and all read-only role sessions; one LOCKED SCOPE block exists quoting the human's confirmed values: absolute path, host, account/OS-user boundary, service scope, pipeline mode, UI scope (`active` vs. `N/A`), active dedicated preset, permission/sandbox/approval and model per role (Leader `kflow`, Coordinator `orchestrator`, Deep Scan Editor `deep-scan-editor` and/or Wide Scan Editor `wide-scan-editor` with file scopes and named merge owner, QA `egm` (Elephant with Tester Goldfish subagent), Keeper Agent `custodian`, Researcher `research`, conditional Designer `designer`), harness assignments (DSH/OPD/CLC/CDX), project code for `(Harness Code) - (Project Code): (Role)` titles, rulebook/Designer status, target branch, tracked-file baseline, verified session harness/IDs/titles when visible sessions are used, and any explicit preset-mismatch waiver. The Host run ledger exists via `kflow_run_init` with the scope hash and UTC timestamp.

**Evidence.**

```text
$ kentaur_flow_preflight()  → permissionPreset=read-only, sandbox=read-only, approval, model, cwd
$ kentaur_flow_session_inspect({ harness, sessionId: "<role-session>" })  (leader/coordinator/designer/editor/qa/keeper/researcher)
$ designer_preflight()  (when UI active: ok=true, AI Studio target/screenshot capability)
LOCKED SCOPE  <UTC ISO-8601>
path:      /abs/repo            host: <host>        account: <user>
services:  <units|containers|ports|jobs|none>
mode:      backend/infra | multi-stage/full-stack   ui: active | N/A   project: <ProjectCode>
permissions: leader=kflow:read-only / coordinator=orchestrator:<...> / editors=deep-scan-editor:<...>|wide-scan-editor:<...> / qa=egm:<...> / designer=designer:<...|N/A> / keeper=custodian:<...> / researcher=research:<...>
models:    leader=<harness:route>  coordinator=<harness:route>  editors=<harness:route(s)>  qa=<harness:route>  designer=<harness:route|N/A>  keeper=<harness:route>  researcher=<harness:route>  (human-approved per session via Leader; applied by Coordinator)
branch:    <branch>             budget baseline: <n> tracked files
sessions:  leader=<harness:id|title>  coordinator=<harness:id|title>  editors=<harness:id|title>{,<harness:id|title>}  qa=<harness:id|title>  designer=<harness:id|title|N/A>  keeper=<harness:id|title>  researcher=<harness:id|title>
preset exceptions: <none | human-approved waiver quoted>
run ledger: kflow-runs/<run-id>/ run.json scopeHash=<sha256>
confirmed by: <human> (quoted confirmation)
```

**FAIL if** any element is missing, inferred, or carried over from an earlier
run, any role is not in its dedicated preset without a recorded human waiver,
the Leader/read-only role is not locked to `read-only`, or UI evidence lacks
mandatory Kentaur AI Studio preflight/evidence.
**BLOCKED if** the human has not answered, the permission boundary cannot be
locked, or Designer (Designer Mode) cannot use AI Studio. Do not proceed on a partial tuple
"to save a round trip".

## G1 — Inventory and backup

**Pass criteria.** A live inventory of the target exists (paths, services/units,
key counts and structures), and a pre-flight backup exists whose **restore
command was executed or dry-run successfully**. Ownership and permissions of the
backup are recorded.

**Evidence.**

```text
$ git -C /abs/repo status --porcelain=v1 && git -C /abs/repo rev-parse HEAD
$ git -C /abs/repo ls-files | wc -l
$ systemctl list-units --type=service --all | grep -E '<scoped names>'
$ ls -l /abs/backup/<stamp>.tar.gz && sha256sum /abs/backup/<stamp>.tar.gz
$ tar -tzf /abs/backup/<stamp>.tar.gz | head -5     # or a verified dry-run restore
```

**FAIL if** the backup is named but not proven to exist, its checksum is absent,
or the restore path was never verified. A backup that cannot be restored is not
a backup. **BLOCKED if** the backup is refused by permissions — report the exact
denial, never work around it silently.

## G2 — Cleanup and secret hygiene

**Pass criteria.** Retired or disallowed integrations, dead routes, and stale
credentials are removed or disabled, with **zero raw secrets printed, logged,
committed, or captured in shell history**. Secret values appear only as
`[REDACTED]`; variable names may appear freely. The `.gitignore`/ignore rules
and the diff are both checked for secret shapes.

**Evidence.** Every probe below prints **names, flags, and counts only** — never
a matched line, because the matched line is the secret.

```text
$ grep -RIlE 'API_KEY|TOKEN|SECRET|PASSWORD' --include='*.env*' .   # file names only
$ grep -RhoE '^[A-Za-z_][A-Za-z0-9_]*[[:space:]]*=' .env* 2>/dev/null   # variable names only
$ test -n "${SERVICE_API_TOKEN:-}" && echo 'SERVICE_API_TOKEN: set (value withheld)' || echo 'SERVICE_API_TOKEN: unset'
$ git -C /abs/repo diff -U0 | grep -cE 'sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|BEGIN [A-Z ]*PRIVATE KEY'
$ systemctl is-enabled <retired-unit>    # expect: disabled / not-found
```

A count of `0` is the PASS evidence. A non-zero count is a FAIL — report the
file and line number, never the matched text.

**FAIL if** any raw value was printed, committed, or left in a log the run
created; if a "disabled" integration still has an enabled unit, a live route, or
a reachable credential; or if the diff contains a secret-shaped literal.
**Rule.** If a secret was exposed, say so plainly, name the variable (not the
value), and escalate to the human for rotation. Never "clean it up quietly".

## G3 — Runtime and user/process isolation

**Pass criteria.** User-scoped runtimes, CLIs, configs, caches, and permissions
live under the intended account, with **zero unintended cross-user or cross-host
bleed**. Anything that runs as another user is named, and anything that must not
be reachable by the scoped account is proven unreachable.

**Evidence.**

```text
$ id -un && hostname && printf '%s\n' "$HOME"
$ ls -ld /home/<other-user> /home/<other-user>/.config 2>&1 | sed 's/^/see: /'
$ sudo -n -u <other-user> true; echo "cross-user exec exit: $?"   # expect non-zero
$ systemctl show -p User -p Group <unit> | head
$ find /abs/scoped -maxdepth 2 -user <expected-user> | wc -l
$ stat -c '%U:%G %a %n' /abs/scoped/config /abs/scoped/cache
```

**FAIL if** a file, cache, or runtime was created under the wrong account, a
permission was widened "just to make it work", or a cross-user read succeeded
without being part of the approved scope. **BLOCKED if** the check needs
elevation that the session does not have: report the denial verbatim and stop.
Adapt the probes to the platform; on hosts without `systemctl`, prove the same
property through the process/container manager actually in use.
