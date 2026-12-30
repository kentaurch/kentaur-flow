> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, `kentaur_flow_trainer_lesson_search`, `kentaur_flow_trainer_lesson_add`, `kentaur_flow_trainer_proposal_create`, `kentaur_flow_trainer_proposal_approve`, plus OpenCode agents/subagents/commands. Only Leader (`kentaur-leader`, KFlow Mode) may call `question`/`ask_user_question` or display any human question/approval card; every other agent denies those tools and must return a structured `DECISION REQUEST` (context, exact question, options with `[RECOMMENDED]`, recommendation/why, evidence/rule IDs, impact) through Coordinator to Leader. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_*` including `session_bridge_bootstrap_roles`/`session_bridge_select_model`/`session_bridge_verify_roles`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator/bridge when available. This adapter cannot create/rename/workgroup/archive/quarantine sessions, select models, route Leader-session approval cards, or provide Playwright target approval. Model policy when coordinated through the DSH bridge: tiered default-deny for every role/subagent/default/harness route. Auto allowlist only eastern/open-weight `opencode-go/beam-contributor`, `iceman-contributor-free` (free/$0), `deepseek-v4.1-flash` ($0.15/$0.60 per 1M) and `hy4-flash` ($0.07/$0.281 per 1M); stale aliases excluded. Western commercial vendors (Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT/GPT, Microsoft, Mistral, xAI, Meta/Llama, Amazon, Cohere) are banned by default; `opencode-zen-free` excluded; non-allowlisted/western routes require Leader hard-task triple approval. Free-first; free normal/hard need benchmark score >=75/85; normal >= $100 remaining per-model budget, $60-$99 hard-only, < $60/unknown/stale/over-cap/unknown-price blocked; caps normal $0.50/$1, hard $2/$5 per 1M, $1/task; discounts rank eligible only. Coordinator/Orchestrator and Leader may apply allowlisted tiered changes with rationale/cited evidence; Coordinator cannot request/approve exceptions. Non-allowlisted/western hard-task BYOK exceptions require Leader only + `taskTier: hard` + taskId + known prices + >= $60 budget, three fresh UI cards exact `Approve` (any abort fails closed), single-use 30-min grant in `<DSH_HOME>/kflow-runs/model-approval-ledger.json` audited in `model-approval-audit.jsonl`, and Host `llm/stream` guard; allowlisted changes audit to `model-routing-audit.jsonl` + `model-routing-evidence.json`, budgets `model-budget-ledger.json`, discovery `model-discovery-proposals.json`. Leader selects allowlisted tiered models automatically; one batch approval card approves session creation only. Playwright target approval is Leader-only direct via DSH for the QA/Tester session (no human card); denied/unavailable -> QA records UI/smoke `BLOCKED`. Prefer a DSH Coordinator for those actions. Leader (`kentaur-leader`, KFlow Mode) has read-only project tools plus `websearch`/`webfetch`/Desktop `browser`; Researcher (`kentaur-researcher`, Research Mode) shares internet access with Leader and both save sourced findings via Keeper research records. All other roles are denied internet tools. Pentester (`kentaur-pentester`, Cybersecurity Mode) is read-only, local-only and non-destructive; Trainer (`kentaur-trainer`, Teaching Mode) maintains versioned lessons and proposals (Leader-session approval requires DSH Host routing; local OpenCode permission prompt is not Leader-session approval). QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent (`kentaur-keeper`, Custodian Mode) mirrors Keeper records to project `.kentaur-flow/keeper/*.md` plus the JSON store; rulebook approval requires DSH Leader-session routing where available. Session start order: auto-detect/review the current workspace (never ask for a directory when workspace is known), confirm workspace, ask auto vs manual role-session provisioning, select allowlisted eastern/open-weight models automatically with tier/budget/price checks and cited evidence (no human model-choice card; non-allowlisted/western hard-task exceptions are Leader-only x3 fresh UI approval), verify preset/cwd/permission/model/title (this adapter has no archive/quarantine/model tools; report limits honestly), then ask the goal and brainstorm with human approval before dispatch.

# Pre-flight backup and rollback

A backup is a **restorable, checksum-verified copy** made before the first
mutation, with the restore command recorded. Anything less is a filename.

## Minimum ritual (every run)

```text
$ STAMP=$(date -u +%Y%m%dT%H%M%SZ); mkdir -p /abs/repo/.backups/pre-${STAMP}
$ git -C /abs/repo rev-parse HEAD > /abs/repo/.backups/pre-${STAMP}/HEAD
$ git -C /abs/repo tag "pre-${STAMP}" HEAD            # local tag, never pushed
$ git -C /abs/repo archive --format=tar.gz -o "/abs/repo/.backups/pre-${STAMP}/worktree.tar.gz" HEAD
$ sha256sum "/abs/repo/.backups/pre-${STAMP}/worktree.tar.gz" | tee "/abs/repo/.backups/pre-${STAMP}/SHA256SUMS"
$ tar -tzf "/abs/repo/.backups/pre-${STAMP}/worktree.tar.gz" | wc -l
$ stat -c '%U:%G %a %n' /abs/repo/.backups/pre-${STAMP}/*
```

Then state the restore path in the report:

```text
restore: git -C /abs/repo checkout <tag>   (or: tar -xzf <archive> -C <dir>)
check:   sha256sum -c <dir>/SHA256SUMS
```

## Non-Git targets (services, configs, databases)

```text
$ sudo tar -czf /abs/backups/<svc>-<STAMP>.tar.gz -C / <scoped paths>   # scoped only
$ sha256sum /abs/backups/<svc>-<STAMP>.tar.gz
$ <db dump> > /abs/backups/<db>-<STAMP>.sql && sha256sum /abs/backups/<db>-<STAMP>.sql
$ sudo systemctl cat <unit> > /abs/backups/<unit>-<STAMP>.unitfile    # unit definition too
```

Back up the things you will change *and* the things that would break if you
changed them wrongly: unit files, env files, cron entries, reverse-proxy config,
schema dumps. Verify the restore on a scratch copy when the target is production.

## Backup hygiene

- **Ownership and mode**: readable only by the scoped account (`chmod 600` for
  env files and dumps). Never world-readable, never in a public directory.
- **Secrets inside backups**: archives may contain `.env`. Keep them local, mode
  `600`, never `cat`, never paste contents, never commit. Verify with `sha256sum`
  and `tar -t` — never by printing the contents.
- **Scope**: back up only scoped paths. A backup that copies a protected account's
  home or another tenant's data has already breached the scope boundary.
- **Retention**: keep the pre-flight backup until the run is signed off; then let
  Leader decide or escalate to the human in the Leader session. Never delete the only copy to "clean up".
- **Database dumps**: verify they load in a scratch database before mutating the
  real one. A dump that fails to import is not a backup.
- **Rotation-sensitive**: if the change touches credentials, the backup may hold
  the old secret. Record that fact; Leader decides or escalates in the Leader session when the copy is destroyed.

## Rollback proof (before you are asked)

```text
$ git -C /abs/repo tag --list 'pre-*' | tail -3
$ sha256sum -c /abs/repo/.backups/pre-<STAMP>/SHA256SUMS
$ git -C /abs/repo stash list
$ <service-specific restore dry run, e.g. systemd-analyze verify <unit>>
```

Post this once at the start and once at the end. A rollback that is described but
never exercised is a hope; say `BLOCKED` if you cannot exercise it.

## What fails G1

- "Backup created" with no path, no checksum, no restore command.
- A checksum that was copied rather than recomputed.
- A backup taken after the first edit.
- An archive that cannot be listed or extracted.
- A backup of the wrong scope (too wide, or missing the config being changed).
- Backup written under another OS user or into a shared/world-readable location.
