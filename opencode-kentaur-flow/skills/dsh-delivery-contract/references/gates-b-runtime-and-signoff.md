> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, `kentaur_flow_trainer_lesson_search`, `kentaur_flow_trainer_lesson_add`, `kentaur_flow_trainer_proposal_create`, `kentaur_flow_trainer_proposal_approve`, plus OpenCode agents/subagents/commands. Only Leader (`kentaur-leader`, KFlow Mode) may call `question`/`ask_user_question` or display any human question/approval card; every other agent denies those tools and must return a structured `DECISION REQUEST` (context, exact question, options with `[RECOMMENDED]`, recommendation/why, evidence/rule IDs, impact) through Coordinator to Leader. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_*` including `session_bridge_bootstrap_roles`/`session_bridge_select_model`/`session_bridge_verify_roles`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator/bridge when available. This adapter cannot create/rename/workgroup/archive/quarantine sessions, select models, route Leader-session approval cards, or provide Playwright target approval. Model policy when coordinated through the DSH bridge: default-deny allowlist for every role/subagent/default/harness route. Only `opencode-go/beam-contributor`, `iceman-contributor-free` (free/$0), `deepseek-v4.1-flash` ($0.15/$0.60 per 1M) and `hy4-flash` ($0.07/$0.281 per 1M) run automatically; stale aliases `beam-free`/`longcat-2.5-free` are not allowlisted; Anthropic/Claude, Google/Gemini and OpenAI/ChatGPT/GPT are unconditionally banned; `opencode-zen-free` is excluded; every other route is approval-required. Leader decides routing; Leader and Coordinator may apply allowlisted root-session changes with rationale and cited benchmark/provider-doc evidence. Non-allowlisted, non-banned routes require Leader only + named `taskId`, three consecutive fresh UI cards (model/role/session/task/reason/cost impact) each returning exact `Approve` (any abort fails closed), a single-use 30-minute grant in `<DSH_HOME>/kflow-runs/model-approval-ledger.json` audited in `model-approval-audit.jsonl`, and Host `llm/stream` guard enforcement; Coordinator cannot request or approve exceptions. Allowlisted changes audit to `<DSH_HOME>/kflow-runs/model-routing-audit.jsonl` + `model-routing-evidence.json`. Leader selects allowlisted models automatically; one batch approval card approves session creation only. Playwright target approval is Leader-only direct via DSH for the QA/Tester session (no human card); denied/unavailable -> QA records UI/smoke `BLOCKED`. Prefer a DSH Coordinator for those actions. Leader (`kentaur-leader`, KFlow Mode) has read-only project tools plus `websearch`/`webfetch`/Desktop `browser`; Researcher (`kentaur-researcher`, Research Mode) shares internet access with Leader and both save sourced findings via Keeper research records. All other roles are denied internet tools. Pentester (`kentaur-pentester`, Cybersecurity Mode) is read-only, local-only and non-destructive; Trainer (`kentaur-trainer`, Teaching Mode) maintains versioned lessons and proposals (Leader-session approval requires DSH Host routing; local OpenCode permission prompt is not Leader-session approval). QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent (`kentaur-keeper`, Custodian Mode) mirrors Keeper records to project `.kentaur-flow/keeper/*.md` plus the JSON store; rulebook approval requires DSH Leader-session routing where available. Session start order: auto-detect/review the current workspace (never ask for a directory when workspace is known), confirm workspace, ask auto vs manual role-session provisioning, select allowlisted models automatically with cited evidence (no human model-choice card; non-allowlisted exceptions are Leader-only x3 fresh UI approval), verify preset/cwd/permission/model/title (this adapter has no archive/quarantine/model tools; report limits honestly), then ask the goal and brainstorm with human approval before dispatch.

# Gates B — routing, health, budget, sign-off (G4, G5, G_BUDGET, GN)

Companion to `gates-a-intake-and-isolation.md`. Same rules: grade only from
observable state, paste verbatim (redacted) output, never invent a result.

## G4 — Model routing and execution bounds

**Pass criteria.** Every role/subagent/default/harness route uses an owner-approved
allowlisted model (`opencode-go/beam-contributor`, `opencode-go/iceman-contributor-free`,
`opencode-go/deepseek-v4.1-flash`, `opencode-go/hy4-flash`) with cited benchmark/provider-doc
evidence recorded in the model-routing audit/evidence files, or holds a matching single-use
Leader-approved exception grant from `model-approval-ledger.json` (triple fresh UI approval,
named model + role + session + task/run, audited in `model-approval-audit.jsonl`, enforced by the
Host `llm/stream` guard). Token/context caps, timeouts, retries and backoff are set to the approved
values; no unintended paid tier, add-on, or route drift exists. A blocked allowlisted route is
re-evaluated and switched automatically to the next allowlisted task-fit model by
Leader/Coordinator, or reported `BLOCKED` if none.

**Evidence.**

```text
$ <model config dump, e.g. grep -rn 'model\|provider\|max_tokens\|timeout\|retry\|backoff' <scoped config files>
$ <CLI/agent config show> | sed -n '1,80p'      # route list per role/task
$ grep -rn 'claude\|gemini\|gpt-\|opencode-zen-free\|commandcode\|qwen-token-plan' <scoped config> | head -20
$ cat <DSH_HOME>/kflow-runs/model-routing-audit.jsonl <DSH_HOME>/kflow-runs/model-approval-ledger.json
```

**FAIL if** a banned vendor (Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT/GPT) or excluded
provider (`opencode-zen-free`) is active anywhere in scope, a non-allowlisted model lacks a valid
matching Leader approval grant, model-routing evidence/audit is missing, a cap is missing so a run
can consume unbounded context, or a paid/add-on route was enabled outside policy. **BLOCKED if** the
route is unavailable (for example a regional `HTTP 403`, revoked key, provider outage): report the
exact refusal and switch to the next allowlisted task-fit model; a non-allowlisted fallback requires
Leader-only triple approval. Only when no allowlisted model remains, mark `BLOCKED`. Never simulate
the missing model's output, and never grade a dependent gate on a substitution's word alone.

## G5 — Service health, tests, and safety invariants

**Pass criteria.** Every scoped service is healthy and every scoped test suite
passes, with **no weakened, skipped, or deleted assertions**, and every
safety/execution/isolation gate intact (dry-run or simulation guards, trading or
execution interlocks, protected owner/test accounts and bots, environment
separation, read-only mounts).

**Evidence.**

```text
$ systemctl is-active <unit> && systemctl show -p NRestarts <unit>
$ curl -fsS -m 10 http://127.0.0.1:<port>/health | head -c 400; echo
$ <test command, e.g. npm test -- --reporter=dot>       # verbatim pass/fail summary
$ git -C /abs/repo diff -U0 -- '*test*' '*spec*' | grep -E '^-' | grep -vE '^---' | head -20   # removed assertions
$ grep -rn 'skip\|only\|xfail' <scoped test dirs> | head -20
```

**FAIL if** any scoped check fails, a test was skipped/loosened/deleted to reach
green, a safety interlock was removed or bypassed, or a protected account/bot was
touched. Weakening a test is a scope violation even when the suite goes green.
**Evidence rule.** The test summary must come from the run, with its exit code;
"tests pass" without the run is a claim.

## G_BUDGET — Tracked file count (<= 950)

**Pass criteria.** `git ls-files | wc -l` is at or below **950**. Above **900** is
a soft warning that must be reported with a plan. Above **950** is a blocker and
must be remediated in this order, stopping as soon as the count is compliant:

1. **Untrack** build outputs, compiled mirrors, binaries, caches: `git rm --cached`
   plus ignore rules, files kept on disk, builds and tests still pass.
2. **Archive** a pre-flight tag and a SHA-256-verified archive under `.backups/`,
   then remove only confirmed zero-reference clutter.
3. **Merge** cohesive same-domain, same-lifecycle micro-files into parent modules
   or canonical docs, updating every import/export/caller — never dropping tests,
   weakening assertions, or altering applied migrations.
4. **Split** the repository, or use an explicitly approved temporary editing
   branch, and only if source files plus applied migrations still exceed 950
   after tiers 1-3.

**Evidence.**

```text
$ git -C /abs/repo ls-files | wc -l
$ git -C /abs/repo ls-files | awk -F/ '{print $1}' | sort | uniq -c | sort -rn | head
$ git -C /abs/repo log --oneline -1 && git -C /abs/repo tag --list 'pre-budget-*'
```

The Leader re-runs the count itself; a number quoted by the Editor or the
Coordinator is a claim until reproduced. Deletions additionally require zero-reference
proof (imports, exports, configs, tests, runtime callers); merges additionally
require same-domain and same-lifecycle parity proof (imports, callers, tests, and
applied migrations still intact).

## GN — Clean state and scope integrity

**Pass criteria.** The working tree/state is clean or its remaining changes are
exactly the approved ones; the local commit SHA is recorded where the target is
Git-backed; **zero out-of-scope mutations**; **zero unapproved pushes**.

**Evidence.**

```text
$ git -C /abs/repo status --porcelain=v1
$ git -C /abs/repo rev-parse HEAD && git -C /abs/repo log --oneline -3
$ git -C /abs/repo diff --stat HEAD~1..HEAD
$ git -C /abs/repo reflog --date=iso -n 10            # includes any push-triggering action
$ git -C /abs/repo stash list
$ find <scoped paths> -newermt '<run start UTC>' -type f | head -40   # mutation scope probe
```

**FAIL if** the tree holds unapproved changes, a file outside the scope tuple
changed, an untracked artifact appeared in the target, or any push happened
without explicit human approval routed through Leader. **BLOCKED if** the state cannot be inspected
(permissions, detached or shallow checkout): say which probe failed and why.

## Sign-off rule

All gates `PASS`, or explicitly human-waived with the residual recorded in the
Leader session, is the only state that may be signed `PASS`. Any `FAIL` or `BLOCKED` is a `FAIL`
sign-off with the fix request and the round number attached. There is no partial
pass, no "mostly green", and no conditional pass that expects the reader to
remember the condition.
