> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, `kentaur_flow_trainer_lesson_search`, `kentaur_flow_trainer_lesson_add`, `kentaur_flow_trainer_proposal_create`, `kentaur_flow_trainer_proposal_approve`, plus OpenCode agents/subagents/commands. Only Leader (`kentaur-leader`, KFlow Mode) may call `question`/`ask_user_question` or display any human question/approval card; every other agent denies those tools and must return a structured `DECISION REQUEST` (context, exact question, options with `[RECOMMENDED]`, recommendation/why, evidence/rule IDs, impact) through Coordinator to Leader. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_*` including `session_bridge_bootstrap_roles`/`session_bridge_select_model`/`session_bridge_verify_roles`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator/bridge when available. This adapter cannot create/rename/workgroup/archive/quarantine sessions, select models, route Leader-session approval cards, or provide Playwright target approval. Model policy when coordinated through the DSH bridge: tiered default-deny for every role/subagent/default/harness route. Auto allowlist only eastern/open-weight `opencode-go/beam-contributor`, `iceman-contributor-free` (free/$0), `deepseek-v4.1-flash` ($0.15/$0.60 per 1M) and `hy4-flash` ($0.07/$0.281 per 1M); stale aliases excluded. Western commercial vendors (Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT/GPT, Microsoft, Mistral, xAI, Meta/Llama, Amazon, Cohere) are banned by default; `opencode-zen-free` excluded; non-allowlisted/western routes require Leader hard-task triple approval. Free-first; free normal/hard need benchmark score >=75/85; normal >= $100 remaining per-model budget, $60-$99 hard-only, < $60/unknown/stale/over-cap/unknown-price blocked; caps normal $0.50/$1, hard $2/$5 per 1M, $1/task; discounts rank eligible only. Coordinator/Orchestrator and Leader may apply allowlisted tiered changes with rationale/cited evidence; Coordinator cannot request/approve exceptions. Non-allowlisted/western hard-task BYOK exceptions require Leader only + `taskTier: hard` + taskId + known prices + >= $60 budget, three fresh UI cards exact `Approve` (any abort fails closed), single-use 30-min grant in `<DSH_HOME>/kflow-runs/model-approval-ledger.json` audited in `model-approval-audit.jsonl`, and Host `llm/stream` guard; allowlisted changes audit to `model-routing-audit.jsonl` + `model-routing-evidence.json`, budgets `model-budget-ledger.json`, discovery `model-discovery-proposals.json`. Leader selects allowlisted tiered models automatically; one batch approval card approves session creation only. Playwright target approval is Leader-only direct via DSH for the QA/Tester session (no human card); denied/unavailable -> QA records UI/smoke `BLOCKED`. Prefer a DSH Coordinator for those actions. Leader (`kentaur-leader`, KFlow Mode) has read-only project tools plus `websearch`/`webfetch`/Desktop `browser`; Researcher (`kentaur-researcher`, Research Mode) shares internet access with Leader and both save sourced findings via Keeper research records. All other roles are denied internet tools. Pentester (`kentaur-pentester`, Cybersecurity Mode) is read-only, local-only and non-destructive; Trainer (`kentaur-trainer`, Teaching Mode) maintains versioned lessons and proposals (Leader-session approval requires DSH Host routing; local OpenCode permission prompt is not Leader-session approval). QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent (`kentaur-keeper`, Custodian Mode) mirrors Keeper records to project `.kentaur-flow/keeper/*.md` plus the JSON store; rulebook approval requires DSH Leader-session routing where available. Session start order: auto-detect/review the current workspace (never ask for a directory when workspace is known), confirm workspace, ask auto vs manual role-session provisioning, select allowlisted eastern/open-weight models automatically with tier/budget/price checks and cited evidence (no human model-choice card; non-allowlisted/western hard-task exceptions are Leader-only x3 fresh UI approval), verify preset/cwd/permission/model/title (this adapter has no archive/quarantine/model tools; report limits honestly), then ask the goal and brainstorm with human approval before dispatch.

# Briefs the Coordinator sends to the assigned Editor(s)

Every brief is self-contained: Deep Scan (`deep-scan-editor`) and Wide Scan
(`wide-scan-editor`) Editors may be different sessions with their own context and
nothing but these words. Keep briefs short, imperative, and auditable. State the
assigned editor preset, mode, file scope, sequencing and whether it owns the final
merge (default Deep Scan when both run; sole editor owns its scope's merge).

## 1. Intake brief (first message of a run)

```text
TASK <run-id> — <one line: what must exist when you are done>

SCOPE (locked, do not widen)
  path:      <absolute path>
  host:      <host>            account: <user>
  services:  <units|containers|ports|jobs|none>
  ui:        active | N/A      designer: <designer|N/A>
  branch:    <branch>          budget: <=950 tracked files (warn >900)
  forbidden: <protected account/bot, prod, push, migration, other repos>

BEFORE YOU EDIT
  1. Confirm `dsh-deep-scan-editor` (Standard Mode) or `dsh-wide-scan-editor` (PTC Mode)
     was loaded; state your assigned file scope and merge ownership.
  2. Post a spec note: intent, blast radius, rollback.
  3. Disposition each lens ACCEPT|MODIFY|REJECT with one line:
     YAGNI, Cost, UX, Migration, Observability, Tech Debt.
  4. Create a pre-flight backup and post its path + sha256sum.

RULES
  - One active writer per file scope, only inside SCOPE. Use same-role subagents when a
    task has two or more independent parts; no two subagents edit the same file; a
    child never has more tools or permissions than you. Only the named merge owner
    edits shared files (package files, lockfiles, configs, index files) and merges
    (default Deep Scan Editor when both editors run; sole editor owns its scope).
  - When both editors run: Wide Scan first for broad mapping/bulk non-overlapping
    scope, then Deep Scan for detailed work. Do not write outside your file scope.
  - Never weaken, skip, or delete a test assertion; never bypass a safety gate,
    execution interlock, or protected account/bot.
  - Never `git push` or `git push --force`. Local commits inside the approved
    work only.
  - If a model/route/tool is blocked (e.g. regional HTTP 403), stop and report
    it — do not improvise a substitute.

EVIDENCE (per gate, verbatim, secrets as [REDACTED])
  G1 inventory + backup      G2 cleanup + secret hygiene
  G3 runtime/user isolation  G4 model routing + bounds
  G5 health + tests + safety invariants
  G_BUDGET tracked files     GN clean state + scope integrity
  Format: $ command  · cwd: <abs> · at: <UTC> · <output> · exit: <code>

REPORT when the work is done: gate table (status + one line), evidence blocks,
files changed, and anything you could not verify.
```

## 2. Targeted fix prompt (one per failed gate)

```text
FIX ROUND <n> — <run-id>
gate:     G<x> <name>          status: FAIL | BLOCKED
why:      "<the exact failing sentence from your last report>"
produce:  <the exact block: e.g. "`sha256sum <backup>` with cwd + exit code">
limits:   stay inside SCOPE; do not touch anything else this round.
Do not reply with a summary — reply with the evidence block.
```

Restate the whole gate table in each round, so a previously green gate cannot
regress unnoticed.

## 3. Revert prompt (scope violation)

```text
STOP — out-of-scope change detected
path:     <what changed outside SCOPE>
observed: <the proof: status line, find output, diff stat>
required: revert exactly that change inside the scope, then re-post `git status
          --porcelain` and confirm the tree matches the approved change set.
Do not continue work until this is resolved.
```

## 4. Safety refusal (never negotiate it)

```text
REFUSED — safety invariant
invariant: <e.g. live-trading interlock / protected owner bot / read-only mount>
attempted: <what the evidence shows was attempted>
required:  restore the invariant, then post the proof that it is intact.
This gate cannot be waived by me; if you believe it must change, stop and say so
so Leader can decide or escalate a human-only decision in the Leader session.
```

## 5. Blocked-route report (honest substitution request)

```text
BLOCKED — model/route unavailable
route:    <provider/model>   error: "<verbatim refusal, e.g. HTTP 403>"
impact:   <which gate or check could not run>
options:  1) substitute allowlisted tiered task-fit <route> under Leader model policy with budget/price check (Coordinator/Orchestrator applies; non-allowlisted/western hard-task requires Leader-only triple approval + taskId + >= $60 budget)
          2) defer that gate — recorded as residual
          3) escalate to Leader only if human-only scope/waiver decision needed
Do not fabricate output for the blocked route.
```

## 6. Wrap-up request (before you report up)

```text
FINAL CHECKS — <run-id>
1. Post `git status --porcelain`, `git rev-parse HEAD`, `git ls-files | wc -l`.
2. Confirm no push happened and no out-of-scope path changed.
3. Post the final evidence block per gate, including the ones already green
   (fresh, with timestamps after your last edit).
4. List every residual: unverifiable item, waiver, blocked route, skipped probe.
```

Wording rules: one request per message, no adjectives, no praise, no apology, and
never a "thanks, looks great" that signals approval you are not authorized to give.
