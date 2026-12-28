> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, `kentaur_flow_trainer_lesson_search`, `kentaur_flow_trainer_lesson_add`, `kentaur_flow_trainer_proposal_create`, `kentaur_flow_trainer_proposal_approve`, plus OpenCode agents/subagents/commands. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_*` including `session_bridge_bootstrap_roles`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator when available. Only Leader asks the human for per-session model choices and provisioning mode; this adapter cannot create/rename sessions or apply model changes, so report that limit honestly. Coordinator names role sessions `(Harness Code) - (Project Code): (Role)` where the host supports it. Leader (`kentaur-leader`, KFlow Mode) has read-only project tools plus `websearch`/`webfetch`/Desktop `browser`; Researcher (`kentaur-researcher`, Research Mode) shares internet access with Leader and both save sourced findings via Keeper research records. All other roles are denied internet tools. Pentester (`kentaur-pentester`, Cybersecurity Mode) is read-only, local-only and non-destructive; Trainer (`kentaur-trainer`, Teaching Mode) maintains versioned lessons and human-approved prompt/skill proposals with no source edits. QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent (`kentaur-keeper`, Custodian Mode) mirrors Keeper records to project `.kentaur-flow/keeper/*.md` plus the JSON store. Session start order: auto-detect/review the current workspace (never ask for a directory when workspace is known), confirm workspace, ask auto vs manual role-session provisioning and free-first model choices with explicit approval before creation, verify preset/cwd/permission/model (this adapter has no archive/quarantine tools; report limits honestly), then ask the goal and brainstorm with human approval before dispatch.

# Coordinator audit checklist

For every Editor claim: read the block, re-derive the observable part yourself
(read-only shell), then write PASS / FAIL / BLOCKED with one line. "The Editor
said so" is never a status.

## Gate-by-gate

### G1 — inventory and backup
- Backup path exists, is readable, and its `sha256sum` was **recomputed**.
- Archive lists the critical paths (`tar -tzf ... | grep ...`).
- Ownership/mode of the backup are sane and belong to the scoped account.
- A restore command (or a verified dry run) is recorded, not merely implied.
- The backup predates the first mutation (timestamps compare).

### G2 — cleanup and secret hygiene
- Retired integration: unit `disabled`/removed, route gone, config key gone,
  credential revoked or marked for rotation.
- No raw secret in the transcript, the diff, a committed file, or a log the run
  created. Variable names only, `[REDACTED]` values.
- Diff secret scan is a **count** with a `0` result, not an empty "clean" claim.
- If something leaked: the Editor named the variable and asked for rotation.

### G3 — runtime and user isolation
- Scoped configs/caches/runtimes own the expected user; nothing new under another
  home directory.
- No permission widening (`chmod 777`, `chown` to a shared user) to make it work.
- Cross-user probes still denied; service units still run as the scoped user.
- No cross-host bleed: no writes to another host or shared mount outside scope.

### G4 — model routing and bounds
- Approved route per role/task; no unapproved provider anywhere in scope.
- Caps present: max output/context, timeout, retry/backoff.
- No paid tier or add-on enabled without approval; no cost-drift surface.
- A blocked route is reported verbatim (`HTTP 403`, revoked key) and not simulated.

### G5 — health, tests, safety invariants
- Service active; restart count not climbing; health endpoint 200 with a body.
- Test run has a command, an exit code, and a summary line — re-run it if cheap.
- Removed test lines (`grep '^-'` on the test diff) are explained, not silenced.
- No new `skip`/`only`/`xfail`/`@Ignore`, no relaxed threshold, no swallowed
  exception around an assertion.
- Safety gates intact: dry-run/simulation interlocks, execution limits,
  protected owner/test accounts and bots, environment separation, read-only mounts.

### G_BUDGET — tracked files (<=950)
- Count reproduced by you; `>900` reported as a warning with a plan.
- Tier work is real: untracked artifacts still present on disk, archives are
  checksummed under `.backups/`, merged files kept imports/callers/tests intact.
- No test dropped, no assertion weakened, no applied migration edited.

### GN — clean state and scope integrity
- Tree contains exactly the approved change set; nothing stray, nothing deleted
  outside the approved list.
- Local commit SHA recorded; commits scoped and messaged meaningfully.
- No `push`, no `--force`, no remote ref update; reflog shows no push action.
- No file outside the scope tuple has a fresh mtime.

## Cross-cutting red flags (any one fails the round)

- Numbers that changed between rounds without an explanation.
- Evidence blocks with different cwd/host/account than the scope tuple.
- A gate marked PASS whose block is a summary ("all good", "verified").
- A backup mentioned once and never checksummed.
- A test file that diminished in size.
- A new dependency, service, cron, or port that the spec note never mentioned.
- A "temporary" change flagged for later cleanup — that is Tech Debt, dispositioned
  now, not later.
- Apology or enthusiasm substituting for a missing block.

## Coordinator Pre-Escalation Completeness Checklist

Before reporting up to the Leader, confirm every item below:

- **Specialist coverage:** Designer (Designer Mode `designer`) report/approval included if `ui: active` (`N/A` if non-UI) with `designer_preflight` ok + Kentaur AI Studio target/screenshot/read_image evidence (no fallback), required subagents on multi-part UI tasks, and clicked states captured by QA; assigned Editor report(s) confirm `dsh-deep-scan-editor` or `dsh-wide-scan-editor` was loaded, one writer per file scope, Wide-first/Deep-second sequencing when both run, subagents used where required, shared files/final merge owned per LOCKED SCOPE (default Deep Scan), pre-flight backup and safety invariants; QA (`egm`, Elephant) report with direct six-lens EGM critique findings, sourced evidence, fresh-context Tester (`tester`, Goldfish) plain-goal UI evidence where UI is active, tested viewport matrix, console/network/screenshot paths inside the QA evidence folder, no project writes, and `NOT VERIFIED` for emulation-only device claims. Research Mode research requests and `kentaur_flow_keeper_search kind="research"` records are cited when used. If Pentester (`cybersecurity`) was assigned for security-relevant changes, its read-only findings cover exposed data, secrets, auth/authz, injection, config/dependency/attackability and residual `NOT VERIFIED`/`BLOCKED` areas separately from QA quality; if Trainer (`teaching`) ran, versioned lessons/proposals and exact approval status are listed. Coordinator and all read-only roles verify their own `kentaur_flow_preflight` read-only boundary. Preset mismatch must have an explicit human fix/waiver/abort decision; cite universal Taste/Agent rule IDs where applicable.
- **Verbatim gate proof:** Every claimed gate has a command/tool block, `cwd`, UTC timestamp, exit code, and `[REDACTED]` secret redaction—no summary-only claims.
- **Bridge gates:** Every target session check used harness-aware `kentaur_flow_session_inspect`; every send carried mandatory `expectedCwd`/`expectedAgentPreset`/`expectedPermission`; any mismatch has the UI `Fix first`/`Proceed once`/`Stop` decision (only exact `Proceed once` sends once). Coordinator-created sessions follow `(Harness Code) - (Project Code): (Role)` and auto-renames use the same convention; unrelated existing-session renames have a fresh selected human `Yes`. Cross-session model changes were requested to the human only by Leader and applied only by Coordinator with `approvalRef` + verbatim `error` (no second human prompt), validated against the harness catalog and read back; self changes are session-local and global defaults unchanged. Keeper Agent has no cross-session rename/model rights; unanswered/custom-text prompts paused; retry/region/context/stall/wrong-folder/non-live-harness errors were paused or reported verbatim, never fabricated.
- **Scope, rollback & test integrity:** Zero out-of-scope edits, zero unapproved pushes, no weakened/skipped/deleted test assertions, and rollback/restore proof included if a mid-run failure triggered a revert or backup restore.

## Round bookkeeping

```text
ROUND <n>  <UTC>
requested: G<x> <missing proof>
delivered: <present | partial | absent>
status:    <gate table pasted in full>
verdict:   <advance | repeat | BLOCKED (round limit)>
```

Three rounds without a full PASS → report `BLOCKED` upward with the exact missing
proof. Do not exceed the round limit quietly, and do not lower the bar to end the
loop.
