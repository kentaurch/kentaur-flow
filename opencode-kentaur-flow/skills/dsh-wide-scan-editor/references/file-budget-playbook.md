> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, `kentaur_flow_trainer_lesson_search`, `kentaur_flow_trainer_lesson_add`, `kentaur_flow_trainer_proposal_create`, `kentaur_flow_trainer_proposal_approve`, plus OpenCode agents/subagents/commands. Only Leader (`kentaur-leader`, KFlow Mode) may call `question`/`ask_user_question` or display any human question/approval card; every other agent denies those tools and must return a structured `DECISION REQUEST` (context, exact question, options with `[RECOMMENDED]`, recommendation/why, evidence/rule IDs, impact) through Coordinator to Leader. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_*` including `session_bridge_bootstrap_roles`/`session_bridge_select_model`/`session_bridge_verify_roles`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator/bridge when available. This adapter cannot create/rename/workgroup/archive/quarantine sessions, select models, route Leader-session approval cards, or provide Playwright target approval. Model policy when coordinated through the DSH bridge: tiered default-deny for every role/subagent/default/harness route. Auto allowlist only eastern/open-weight `opencode-go/beam-contributor`, `iceman-contributor-free` (free/$0), `deepseek-v4.1-flash` ($0.15/$0.60 per 1M) and `hy4-flash` ($0.07/$0.281 per 1M); stale aliases excluded. Western commercial vendors (Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT/GPT, Microsoft, Mistral, xAI, Meta/Llama, Amazon, Cohere) are banned by default; `opencode-zen-free` excluded; non-allowlisted/western routes require Leader hard-task triple approval. Free-first; free normal/hard need benchmark score >=75/85; normal >= $100 remaining per-model budget, $60-$99 hard-only, < $60/unknown/stale/over-cap/unknown-price blocked; caps normal $0.50/$1, hard $2/$5 per 1M, $1/task; discounts rank eligible only. Coordinator/Orchestrator and Leader may apply allowlisted tiered changes with rationale/cited evidence; Coordinator cannot request/approve exceptions. Non-allowlisted/western hard-task BYOK exceptions require Leader only + `taskTier: hard` + taskId + known prices + >= $60 budget, three fresh UI cards exact `Approve` (any abort fails closed), single-use 30-min grant in `<DSH_HOME>/kflow-runs/model-approval-ledger.json` audited in `model-approval-audit.jsonl`, and Host `llm/stream` guard; allowlisted changes audit to `model-routing-audit.jsonl` + `model-routing-evidence.json`, budgets `model-budget-ledger.json`, discovery `model-discovery-proposals.json`. Leader selects allowlisted tiered models automatically; one batch approval card approves session creation only. Playwright target approval is Leader-only direct via DSH for the QA/Tester session (no human card); denied/unavailable -> QA records UI/smoke `BLOCKED`. Prefer a DSH Coordinator for those actions. Leader (`kentaur-leader`, KFlow Mode) has read-only project tools plus `websearch`/`webfetch`/Desktop `browser`; Researcher (`kentaur-researcher`, Research Mode) shares internet access with Leader and both save sourced findings via Keeper research records. All other roles are denied internet tools. Pentester (`kentaur-pentester`, Cybersecurity Mode) is read-only, local-only and non-destructive; Trainer (`kentaur-trainer`, Teaching Mode) maintains versioned lessons and proposals (Leader-session approval requires DSH Host routing; local OpenCode permission prompt is not Leader-session approval). QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent (`kentaur-keeper`, Custodian Mode) mirrors Keeper records to project `.kentaur-flow/keeper/*.md` plus the JSON store; rulebook approval requires DSH Leader-session routing where available. Session start order: auto-detect/review the current workspace (never ask for a directory when workspace is known), confirm workspace, ask auto vs manual role-session provisioning, select allowlisted eastern/open-weight models automatically with tier/budget/price checks and cited evidence (no human model-choice card; non-allowlisted/western hard-task exceptions are Leader-only x3 fresh UI approval), verify preset/cwd/permission/model/title (this adapter has no archive/quarantine/model tools; report limits honestly), then ask the goal and brainstorm with human approval before dispatch.

# Tracked-file budget playbook (<= 950)

Applies to every Git repository in scope. Count with `git ls-files | wc -l`.
`> 900` is a soft warning that must be reported with a plan. `> 950` is a
blocker: the run cannot be signed `PASS` until the count complies.

Stop as soon as the count is compliant. Never reach for a later tier because it
is easier than the earlier one.

## Tier 1 — untrack generated artifacts (preferred, reversible)

```text
$ git -C "$R" ls-files | grep -E '(^|/)(dist|build|out|\.next|target|coverage|__pycache__|node_modules|\.cache|\.venv)/' | head -20
$ git -C "$R" rm -r --cached <paths>          # keeps files on disk
$ printf '%s\n' '<patterns>' >> "$R/.gitignore" && git -C "$R" add .gitignore
$ git -C "$R" ls-files | wc -l
```

Verify: files still exist on disk, the build/test command still passes from a
clean checkout, and `git check-ignore -v <path>` explains each ignore.

## Tier 2 — archive, then remove zero-reference clutter

```text
$ git -C "$R" tag "pre-budget-$(date -u +%Y%m%dT%H%M%SZ)" HEAD
$ mkdir -p "$R/.backups/budget-<STAMP>" && tar -czf "$R/.backups/budget-<STAMP>/removed.tar.gz" -C "$R" <paths>
$ sha256sum "$R/.backups/budget-<STAMP>/removed.tar.gz" | tee "$R/.backups/budget-<STAMP>/SHA256SUMS"
```

Before deleting, prove **zero references** (all five):

```text
$ grep -rn '<symbol-or-path>' "$R" --include='*.ts' --include='*.js' --include='*.py' --include='*.go' --include='*.md' | grep -v '.backups' | head
$ grep -rn '<module>' "$R"/{index.*,__init__.py,mod.*,lib.rs} 2>/dev/null | head   # barrel exports
$ grep -rn '<name>' "$R" --include='*.json' --include='*.yml' --include='*.yaml' --include='*.toml' --include='*.cfg' --include='*.ini' | head
$ grep -rn '<name>' "$R" --include='*test*' --include='*spec*' | head
$ <runtime callers: grep crontab, systemd units, package scripts, CI workflows, entrypoints>
```

Only when every probe is empty: delete, then re-run the test suite and the count.
A single hit means the file is referenced; do not delete it, fix the reference or
leave it in place with a dispositioned Tech Debt note.

## Tier 3 — merge cohesive same-domain, same-lifecycle files

Merge only when the files share a domain **and** a lifecycle (created, changed,
tested, and retired together). Parity proof required:

```text
$ grep -rn 'from .*<old-path>\|require(.*<old-path>\|import .*<old-path>' "$R" | head -20
$ grep -rn '<old-export>' "$R" | wc -l                     # before and after must match intent
$ <test command> && echo "exit: $?"
$ ls "$R"/migrations | tail -5                             # applied migrations untouched
```

Never: drop a test file, weaken an assertion, renumber or edit an applied
migration, change a public export's semantics, or merge across lifecycle
boundaries just to save a file. If a merge cannot keep all of that, do not merge.

## Tier 4 — split or use an approved temporary branch

Only if source files plus applied migrations still exceed 950 after tiers 1-3, and
only with explicit Leader/human approval routed through Leader:

- Split along an existing ownership/deploy boundary; each resulting repository
  documents how the other is resolved (package, submodule, or published artifact).
- Or work on a clearly named temporary branch, keep it short-lived, and merge back
  before sign-off. Record the branch in the scope tuple so the run stays inside it.

## Reporting the budget gate

```text
$ git -C "$R" ls-files | wc -l
before: <n>   after: <n>   tier used: <1|2|3|4|none>
tier evidence: <the command block that proves the work>
tests: <command> exit 0     migrations: untouched (<proof>)
```

Rules: the before/after counts must come from your own shell, not from memory; a
count that drops without a visible mechanism is a red flag; and a repo that is
still `> 950` is a `BLOCKED` sign-off, not a "known issue".
