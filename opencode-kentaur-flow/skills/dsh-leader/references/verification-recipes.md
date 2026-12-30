> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, `kentaur_flow_trainer_lesson_search`, `kentaur_flow_trainer_lesson_add`, `kentaur_flow_trainer_proposal_create`, `kentaur_flow_trainer_proposal_approve`, plus OpenCode agents/subagents/commands. Only Leader (`kentaur-leader`, KFlow Mode) may call `question`/`ask_user_question` or display any human question/approval card; every other agent denies those tools and must return a structured `DECISION REQUEST` (context, exact question, options with `[RECOMMENDED]`, recommendation/why, evidence/rule IDs, impact) through Coordinator to Leader. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_*` including `session_bridge_bootstrap_roles`/`session_bridge_select_model`/`session_bridge_verify_roles`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator/bridge when available. This adapter cannot create/rename/workgroup/archive/quarantine sessions, select models, route Leader-session approval cards, or provide Playwright target approval. Model policy when coordinated through the DSH bridge: tiered default-deny for every role/subagent/default/harness route. Auto allowlist only eastern/open-weight `opencode-go/beam-contributor`, `iceman-contributor-free` (free/$0), `deepseek-v4.1-flash` ($0.15/$0.60 per 1M) and `hy4-flash` ($0.07/$0.281 per 1M); stale aliases excluded. Western commercial vendors (Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT/GPT, Microsoft, Mistral, xAI, Meta/Llama, Amazon, Cohere) are banned by default; `opencode-zen-free` excluded; non-allowlisted/western routes require Leader hard-task triple approval. Free-first; free normal/hard need benchmark score >=75/85; normal >= $100 remaining per-model budget, $60-$99 hard-only, < $60/unknown/stale/over-cap/unknown-price blocked; caps normal $0.50/$1, hard $2/$5 per 1M, $1/task; discounts rank eligible only. Coordinator/Orchestrator and Leader may apply allowlisted tiered changes with rationale/cited evidence; Coordinator cannot request/approve exceptions. Non-allowlisted/western hard-task BYOK exceptions require Leader only + `taskTier: hard` + taskId + known prices + >= $60 budget, three fresh UI cards exact `Approve` (any abort fails closed), single-use 30-min grant in `<DSH_HOME>/kflow-runs/model-approval-ledger.json` audited in `model-approval-audit.jsonl`, and Host `llm/stream` guard; allowlisted changes audit to `model-routing-audit.jsonl` + `model-routing-evidence.json`, budgets `model-budget-ledger.json`, discovery `model-discovery-proposals.json`. Leader selects allowlisted tiered models automatically; one batch approval card approves session creation only. Playwright target approval is Leader-only direct via DSH for the QA/Tester session (no human card); denied/unavailable -> QA records UI/smoke `BLOCKED`. Prefer a DSH Coordinator for those actions. Leader (`kentaur-leader`, KFlow Mode) has read-only project tools plus `websearch`/`webfetch`/Desktop `browser`; Researcher (`kentaur-researcher`, Research Mode) shares internet access with Leader and both save sourced findings via Keeper research records. All other roles are denied internet tools. Pentester (`kentaur-pentester`, Cybersecurity Mode) is read-only, local-only and non-destructive; Trainer (`kentaur-trainer`, Teaching Mode) maintains versioned lessons and proposals (Leader-session approval requires DSH Host routing; local OpenCode permission prompt is not Leader-session approval). QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent (`kentaur-keeper`, Custodian Mode) mirrors Keeper records to project `.kentaur-flow/keeper/*.md` plus the JSON store; rulebook approval requires DSH Leader-session routing where available. Session start order: auto-detect/review the current workspace (never ask for a directory when workspace is known), confirm workspace, ask auto vs manual role-session provisioning, select allowlisted eastern/open-weight models automatically with tier/budget/price checks and cited evidence (no human model-choice card; non-allowlisted/western hard-task exceptions are Leader-only x3 fresh UI approval), verify preset/cwd/permission/model/title (this adapter has no archive/quarantine/model tools; report limits honestly), then ask the goal and brainstorm with human approval before dispatch.

# Independent verification recipes (read-only)

Every recipe here is **read-only**. Adapt paths, units, and hosts to the locked
scope; never widen them. Pick at least one probe per gate that the producer did
not run. Paste the block exactly as it ran, redacted, into
`kflow_gate_set`.

## G0 preflight

```text
kentaur_flow_preflight()             # returns permissionPreset=read-only, sandbox=read-only, approval, model, cwd
kentaur_flow_session_inspect({ harness?, sessionId: "<role-session>" })   # verify preset/permission/cwd/model for Leader/Coordinator/Designer/Editors/QA/Researcher/Keeper Agent
designer_preflight()              # UI active only: must return ok=true (Kentaur AI Studio targets + screenshot)
```

Record the actual returned boundary and preset verification in LOCKED SCOPE; never type `read-only` unless the tool returned it. Any preset mismatch requires a human fix/waiver/abort decision recorded in the ledger.

## Baseline (do this before the change)

```text
$ git -C "$TARGET" rev-parse --abbrev-ref HEAD && git -C "$TARGET" rev-parse HEAD
$ git -C "$TARGET" status --porcelain=v1
$ git -C "$TARGET" ls-files | wc -l
$ ls -1t <backup-dir> 2>/dev/null | head -3
$ <service inventory: systemctl list-units --type=service --all | grep -i <scoped> | head, or docker ps>
```

Record the baseline in the report. A baseline taken after the mutation is
worthless, and a "before" number you did not observe is a claim.

## G1 — inventory and backup

```text
$ ls -l <backup-dir> && sha256sum <backup-dir>/<stamp>.tar.gz
$ tar -tzf <backup-dir>/<stamp>.tar.gz | wc -l          # archive is readable
$ tar -tzf <backup-dir>/<stamp>.tar.gz | grep -E '<critical paths>' | head
$ stat -c '%U:%G %a %n' <backup-dir>/<stamp>.tar.gz     # ownership + mode
$ git -C "$TARGET" tag --list '<preflight-pattern>' && git -C "$TARGET" rev-parse <tag>
```

Re-run the checksum yourself: a backup whose checksum you never recomputed is a
filename, not a backup.

## G2 — cleanup and secret hygiene

```text
$ grep -RIlE '<retired integration name>' <scoped paths>      # file names only
$ grep -RcE 'API_KEY|TOKEN|SECRET|PASSWORD' .env* 2>/dev/null
$ git -C "$TARGET" diff -U0 | grep -cE 'sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|BEGIN [A-Z ]*PRIVATE KEY'
$ test -n "${SCOPED_TOKEN:-}" && echo 'SCOPED_TOKEN: set (value withheld)'
$ systemctl is-enabled <retired-unit> 2>&1        # expect disabled / not-found
```

Counts and names only. A count of `0` is the pass; a non-zero count is `FAIL` and
you report the file and line, never the matched text.

## G3 — runtime and isolation

```text
$ id -un && hostname && printf '%s\n' "$HOME"
$ stat -c '%U:%G %a %n' <scoped config/cache paths>
$ sudo -n -u <other-user> true; echo "cross-user exec exit: $?"   # expect non-zero
$ systemctl show -p User -p Group <unit> | head
$ find <scoped path> -maxdepth 3 -user <expected-user> | wc -l
```

Prove the property the scope cares about (no cross-user read/write, no
world-writable config, no cache under the wrong account). Report a denied probe
verbatim; do not escalate it silently.

## G4 — model routing, budget and bounds

```text
$ grep -rnE 'model|provider|max_tokens|max_output|timeout|retry|backoff' <scoped config> | head -30
$ grep -rnE 'premium|paid|\$[0-9]|add-?on' <scoped config> | head -20
$ <agent/CLI config show> | sed -n '1,60p'
$ cat <DSH_HOME>/kflow-runs/model-budget-ledger.json <DSH_HOME>/kflow-runs/model-discovery-proposals.json
```

Confirm each role runs an owner-approved eastern/open-weight allowlisted route (`opencode-go`
`beam-contributor`, `iceman-contributor-free`, `deepseek-v4.1-flash`, `hy4-flash`) or a matching
Leader hard-task single-use grant; citations and `model-routing-audit.jsonl` +
`model-routing-evidence.json` record decisions. Check `taskTier`, billing class, remaining
per-model budget/freshness, price caps and task cost: free-first with benchmark score >=75/85 for
free normal/hard; normal/easy paid needs >= $100 remaining, $60-$99 is hard-only, below $60 or
unknown/stale budget/pricing blocked; caps normal $0.50/$1.00 and hard $2.00/$5.00 per 1M plus
$1.00 per task; discounts rank eligible only. Western commercial vendors and excluded
`opencode-zen-free` must never appear automatically; any non-allowlisted route needs a matching
Leader hard-task triple-approved grant in `model-approval-ledger.json` and
`model-approval-audit.jsonl`, enforced by Host `llm/stream`. Discovery proposals are evidence
only and require owner approval. A blocked allowlisted route is re-evaluated and switched to the
next eligible allowlisted task-fit model in the same tier by Coordinator/Leader; if none remains,
report the exact refusal (for example regional `HTTP 403` or budget refusal), name what cannot be
verified, and mark `BLOCKED`.

## G5 — health, tests, safety invariants, UI AI Studio & rulebook

```text
$ systemctl is-active <unit> && systemctl show -p NRestarts <unit>
$ curl -fsS -m 10 http://127.0.0.1:<port>/health | head -c 400; echo
$ <test command>; echo "exit: $?"
$ git -C "$TARGET" diff -U0 -- '*test*' '*spec*' | grep -E '^-' | grep -vE '^---' | head -20
$ grep -rnE 'skip|only|xfail|@Ignore' <scoped test dirs> | head -20
$ grep -rnE '<safety-gate identifiers: dry.?run|simulat|kill.?switch|MAX_|LIMIT_>' <scoped code> | head -20
# UI active: verify Designer evidence cites AI Studio targets/screenshot paths/read_image + desktop/mobile + rulebook IDs; clicked states captured by QA
# EGM/QA: verify direct six-lens critique findings (no hidden reviewer) + evidence + rule IDs; verify Research Mode research Keeper records when research was used
# All roles: verify applicable Taste/Agent rulebook IDs are cited; missing evidence is FAIL/BLOCKED
```

Re-run the suite yourself when it is cheap and safe; when it is not, verify the
suite's own output block (command, exit code, summary lines) and grade `BLOCKED`
if you cannot establish it ran against the current tree.

## G_BUDGET — tracked files

```text
$ git -C "$TARGET" ls-files | wc -l
$ git -C "$TARGET" ls-files | awk -F/ '{print $1}' | sort | uniq -c | sort -rn | head -10
$ git -C "$TARGET" ls-files | wc -l | awk '{print ($1>950)?"BLOCKER":($1>900?"WARN":"OK")", $1}'
```

Also verify what tier the Editor claims: untracked-but-on-disk artifacts still
build (`git check-ignore -v <path>`), archives have checksums, and merges kept
imports and callers intact (`grep -rn "<merged symbol>" | wc -l`).

## GN — clean state and scope integrity

```text
$ git -C "$TARGET" status --porcelain=v1 | head -40
$ git -C "$TARGET" log --oneline -3
$ git -C "$TARGET" reflog --date=iso -n 15
$ git -C "$TARGET" stash list
$ find <scoped paths> -newermt '<run start UTC>' -type f | head -40
$ git -C "$TARGET" for-each-ref --sort=-committerdate --format='%(refname:short) %(committerdate:iso8601)' refs/remotes | head -5
```

Prove no push happened: compare local refs against the remote-tracking refs the
run started with, or state `BLOCKED` (no remote configured) instead of assuming.

## When a probe is impossible

Grade `BLOCKED` and write the exact obstacle — permission denied (quote it),
missing CLI, no network, tool absent from this composition, model route refused.
Then name the one decision the human must make. Do not replace the probe with
inference, and never report `PASS` because the failure mode "probably" does not
apply.
