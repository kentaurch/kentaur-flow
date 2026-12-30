> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, `kentaur_flow_trainer_lesson_search`, `kentaur_flow_trainer_lesson_add`, `kentaur_flow_trainer_proposal_create`, `kentaur_flow_trainer_proposal_approve`, plus OpenCode agents/subagents/commands. Only Leader (`kentaur-leader`, KFlow Mode) may call `question`/`ask_user_question` or display any human question/approval card; every other agent denies those tools and must return a structured `DECISION REQUEST` (context, exact question, options with `[RECOMMENDED]`, recommendation/why, evidence/rule IDs, impact) through Coordinator to Leader. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_*` including `session_bridge_bootstrap_roles`/`session_bridge_select_model`/`session_bridge_verify_roles`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator/bridge when available. This adapter cannot create/rename/workgroup/archive/quarantine sessions, select models, route Leader-session approval cards, or provide Playwright target approval. Model policy when coordinated through the DSH bridge: tiered default-deny for every role/subagent/default/harness route. Auto allowlist only eastern/open-weight `opencode-go/beam-contributor`, `iceman-contributor-free` (free/$0), `deepseek-v4.1-flash` ($0.15/$0.60 per 1M) and `hy4-flash` ($0.07/$0.281 per 1M); stale aliases excluded. Western commercial vendors (Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT/GPT, Microsoft, Mistral, xAI, Meta/Llama, Amazon, Cohere) are banned by default; `opencode-zen-free` excluded; non-allowlisted/western routes require Leader hard-task triple approval. Free-first; free normal/hard need benchmark score >=75/85; normal >= $100 remaining per-model budget, $60-$99 hard-only, < $60/unknown/stale/over-cap/unknown-price blocked; caps normal $0.50/$1, hard $2/$5 per 1M, $1/task; discounts rank eligible only. Coordinator/Orchestrator and Leader may apply allowlisted tiered changes with rationale/cited evidence; Coordinator cannot request/approve exceptions. Non-allowlisted/western hard-task BYOK exceptions require Leader only + `taskTier: hard` + taskId + known prices + >= $60 budget, three fresh UI cards exact `Approve` (any abort fails closed), single-use 30-min grant in `<DSH_HOME>/kflow-runs/model-approval-ledger.json` audited in `model-approval-audit.jsonl`, and Host `llm/stream` guard; allowlisted changes audit to `model-routing-audit.jsonl` + `model-routing-evidence.json`, budgets `model-budget-ledger.json`, discovery `model-discovery-proposals.json`. Leader selects allowlisted tiered models automatically; one batch approval card approves session creation only. Playwright target approval is Leader-only direct via DSH for the QA/Tester session (no human card); denied/unavailable -> QA records UI/smoke `BLOCKED`. Prefer a DSH Coordinator for those actions. Leader (`kentaur-leader`, KFlow Mode) has read-only project tools plus `websearch`/`webfetch`/Desktop `browser`; Researcher (`kentaur-researcher`, Research Mode) shares internet access with Leader and both save sourced findings via Keeper research records. All other roles are denied internet tools. Pentester (`kentaur-pentester`, Cybersecurity Mode) is read-only, local-only and non-destructive; Trainer (`kentaur-trainer`, Teaching Mode) maintains versioned lessons and proposals (Leader-session approval requires DSH Host routing; local OpenCode permission prompt is not Leader-session approval). QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent (`kentaur-keeper`, Custodian Mode) mirrors Keeper records to project `.kentaur-flow/keeper/*.md` plus the JSON store; rulebook approval requires DSH Leader-session routing where available. Session start order: auto-detect/review the current workspace (never ask for a directory when workspace is known), confirm workspace, ask auto vs manual role-session provisioning, select allowlisted eastern/open-weight models automatically with tier/budget/price checks and cited evidence (no human model-choice card; non-allowlisted/western hard-task exceptions are Leader-only x3 fresh UI approval), verify preset/cwd/permission/model/title (this adapter has no archive/quarantine/model tools; report limits honestly), then ask the goal and brainstorm with human approval before dispatch.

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

### G4 — model routing, budget and bounds
- Task tier, route and billing class match policy: auto allowlist only `opencode-go` `beam-contributor`, `iceman-contributor-free`, `deepseek-v4.1-flash`, `hy4-flash` (eastern/open-weight); western commercial vendors banned by default; `opencode-zen-free` excluded.
- Free-first: free normal/hard need benchmark score >=75/85; normal/easy paid remaining per-model budget >= $100; $60-$99 hard-only; below $60/unknown/stale/corrupt budget, unknown pricing, over-cap or over-$1 task cost blocked; caps normal $0.50/$1.00, hard $2.00/$5.00 per 1M; discounts rank eligible only.
- Non-allowlisted/western route has a valid matching Leader-only hard-task triple-approved single-use grant in `model-approval-ledger.json` (taskTier hard, known prices, >= $60 budget, model + role + session + task/run, audited in `model-approval-audit.jsonl`, Host `llm/stream` guard enforced); otherwise denied by default.
- Evidence: rationale, benchmark/provider-doc citations, `model-routing-audit.jsonl` + `model-routing-evidence.json`, `model-budget-ledger.json` + `model-budget-audit.jsonl`, and discovery proposals `model-discovery-proposals.json` (never auto-applied) present.
- Caps present: max output/context, timeout, retry/backoff, price/task ceilings; no out-of-policy paid tier or unexpected cost drift; subscription/cap bypasses and missing-pricing allowances removed.
- Blocked allowlisted route re-evaluated and switched by Coordinator/Leader to next eligible allowlisted task-fit model in same tier, or reported verbatim as `BLOCKED`; never simulated, never auto-fallback to non-allowlisted.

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

- **Specialist coverage:** Designer (Designer Mode `designer`) report/approval included if `ui: active` (`N/A` if non-UI) with `designer_preflight` ok + Kentaur AI Studio target/screenshot/read_image evidence (no fallback), required subagents on multi-part UI tasks, and clicked states captured by QA; assigned Editor report(s) confirm `dsh-deep-scan-editor` or `dsh-wide-scan-editor` was loaded, one writer per file scope, Wide-first/Deep-second sequencing when both run, subagents used where required, shared files/final merge owned per LOCKED SCOPE (default Deep Scan), pre-flight backup and safety invariants; QA (`egm`, Elephant) report with direct six-lens EGM critique findings, sourced evidence, fresh-context Tester (`tester`, Goldfish) plain-goal UI evidence where UI is active, tested viewport matrix, console/network/screenshot paths inside the QA evidence folder, no project writes, and `NOT VERIFIED` for emulation-only device claims. Research Mode research requests and `kentaur_flow_keeper_search kind="research"` records are cited when used. If Pentester (`cybersecurity`) was assigned for security-relevant changes, its read-only findings cover exposed data, secrets, auth/authz, injection, config/dependency/attackability and residual `NOT VERIFIED`/`BLOCKED` areas separately from QA quality; if Trainer (`teaching`) ran, versioned lessons/proposals and exact approval status are listed. Coordinator and all read-only roles verify their own `kentaur_flow_preflight` read-only boundary. Preset mismatch is routed as a structured `DECISION REQUEST` to Leader (fix-first/waiver/abort); only Leader escalates human-only decisions in the Leader session. Cite universal Taste/Agent rule IDs where applicable.
- **Verbatim gate proof:** Every claimed gate has a command/tool block, `cwd`, UTC timestamp, exit code, and `[REDACTED]` secret redaction—no summary-only claims.
- **Bridge gates:** Every target session check used harness-aware `kentaur_flow_session_inspect`; every send carried mandatory `expectedCwd`/`expectedAgentPreset`/`expectedPermission`; any mismatch routed its `Fix first`/`Proceed once`/`Stop` decision only to the Leader session (only exact `Proceed once` sends once). Coordinator-created sessions follow `(Harness Code) - (Project Code): (Role)` and auto-renames use the same convention; unrelated existing-session renames have a fresh selected human `Yes`. Allowlisted model changes were applied by Leader and/or Coordinator with `session_bridge_select_model` using cited evidence and rationale, validated against the harness catalog and read back, and logged in the model-routing audit; any non-allowlisted, non-banned route has a valid matching Leader-only triple-approved single-use grant in `model-approval-ledger.json` (audited in `model-approval-audit.jsonl`, enforced by the Host `llm/stream` guard). Banned vendors and excluded `opencode-zen-free` were never used; changes are session-local and global defaults unchanged. Non-Leader/non-Coordinator roles cannot change models; Coordinator cannot request or approve exceptions; Keeper Agent has no cross-session rename/model rights. All human-facing cards (rename/send guard/waiver/rulebook/Trainer) appeared only in the unique Leader session; unanswered/custom-text/no-Leader prompts failed closed. Retry/region/context/stall/wrong-folder/non-live-harness errors were handled honestly, never fabricated.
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
