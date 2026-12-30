> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, `kentaur_flow_trainer_lesson_search`, `kentaur_flow_trainer_lesson_add`, `kentaur_flow_trainer_proposal_create`, `kentaur_flow_trainer_proposal_approve`, plus OpenCode agents/subagents/commands. Only Leader (`kentaur-leader`, KFlow Mode) may call `question`/`ask_user_question` or display any human question/approval card; every other agent denies those tools and must return a structured `DECISION REQUEST` (context, exact question, options with `[RECOMMENDED]`, recommendation/why, evidence/rule IDs, impact) through Coordinator to Leader. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_*` including `session_bridge_bootstrap_roles`/`session_bridge_select_model`/`session_bridge_verify_roles`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator/bridge when available. This adapter cannot create/rename/workgroup/archive/quarantine sessions, select models, route Leader-session approval cards, or provide Playwright target approval. Model policy when coordinated through the DSH bridge: tiered default-deny for every role/subagent/default/harness route. Auto allowlist only eastern/open-weight `opencode-go/beam-contributor`, `iceman-contributor-free` (free/$0), `deepseek-v4.1-flash` ($0.15/$0.60 per 1M) and `hy4-flash` ($0.07/$0.281 per 1M); stale aliases excluded. Western commercial vendors (Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT/GPT, Microsoft, Mistral, xAI, Meta/Llama, Amazon, Cohere) are banned by default; `opencode-zen-free` excluded; non-allowlisted/western routes require Leader hard-task triple approval. Free-first; free normal/hard need benchmark score >=75/85; normal >= $100 remaining per-model budget, $60-$99 hard-only, < $60/unknown/stale/over-cap/unknown-price blocked; caps normal $0.50/$1, hard $2/$5 per 1M, $1/task; discounts rank eligible only. Coordinator/Orchestrator and Leader may apply allowlisted tiered changes with rationale/cited evidence; Coordinator cannot request/approve exceptions. Non-allowlisted/western hard-task BYOK exceptions require Leader only + `taskTier: hard` + taskId + known prices + >= $60 budget, three fresh UI cards exact `Approve` (any abort fails closed), single-use 30-min grant in `<DSH_HOME>/kflow-runs/model-approval-ledger.json` audited in `model-approval-audit.jsonl`, and Host `llm/stream` guard; allowlisted changes audit to `model-routing-audit.jsonl` + `model-routing-evidence.json`, budgets `model-budget-ledger.json`, discovery `model-discovery-proposals.json`. Leader selects allowlisted tiered models automatically; one batch approval card approves session creation only. Playwright target approval is Leader-only direct via DSH for the QA/Tester session (no human card); denied/unavailable -> QA records UI/smoke `BLOCKED`. Prefer a DSH Coordinator for those actions. Leader (`kentaur-leader`, KFlow Mode) has read-only project tools plus `websearch`/`webfetch`/Desktop `browser`; Researcher (`kentaur-researcher`, Research Mode) shares internet access with Leader and both save sourced findings via Keeper research records. All other roles are denied internet tools. Pentester (`kentaur-pentester`, Cybersecurity Mode) is read-only, local-only and non-destructive; Trainer (`kentaur-trainer`, Teaching Mode) maintains versioned lessons and proposals (Leader-session approval requires DSH Host routing; local OpenCode permission prompt is not Leader-session approval). QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent (`kentaur-keeper`, Custodian Mode) mirrors Keeper records to project `.kentaur-flow/keeper/*.md` plus the JSON store; rulebook approval requires DSH Leader-session routing where available. Session start order: auto-detect/review the current workspace (never ask for a directory when workspace is known), confirm workspace, ask auto vs manual role-session provisioning, select allowlisted eastern/open-weight models automatically with tier/budget/price checks and cited evidence (no human model-choice card; non-allowlisted/western hard-task exceptions are Leader-only x3 fresh UI approval), verify preset/cwd/permission/model/title (this adapter has no archive/quarantine/model tools; report limits honestly), then ask the goal and brainstorm with human approval before dispatch.

# Dispositions, lenses, and trustworthy evidence

## The six EGM lenses

Every non-trivial change gets a short spec note (design intent, blast radius,
rollback) evaluated through all six lenses. Each lens ends in a disposition and a
one-line reason. "Not applicable" is allowed only with the reason.

| Lens | Question the note must answer | Typical trigger |
|---|---|---|
| **YAGNI** | Which of this is required by the stated goal today, and what is speculative? | New abstraction, flag, config knob, or endpoint with no current caller. |
| **Cost** | What does this add per run: tokens, paid routes, CPU/RAM, storage, operator time? | Extra model calls, retries that multiply spend, always-on workers. |
| **UX** | What does the human see and do differently — messages, latency, failure states, undo? | Silent retries, blocking waits, new approval prompts, changed defaults. |
| **Migration** | What existing data, schema, config, or applied migration does this touch, and how is the old state carried forward? | Renames, schema edits, in-flight jobs, versioned configs. |
| **Observability** | How will you prove it worked — logs, metrics, health endpoints, exit codes, gate evidence? | A change whose success cannot be observed is unverifiable. |
| **Tech Debt** | What does this leave behind: duplication, dead code, an unowned path, a temporary shim? | Copy-paste, commented-out code, TODO without an owner. |

Disposition per lens: **ACCEPT** (the note answers the question and the trade-off
is fine), **MODIFY** (the change is right but a detail must change before
proceeding; say exactly which and why), **REJECT** (the change is wrong for this
scope; say what to do instead). A `REJECT` on any lens stops implementation until
it is resolved or the human overrides it.

### Vocabulary bridge to the EGM skills

The `dsh-egm` skills (for example `/egm-review`, `/egm-resolve`) speak of
**findings** and **PROPOSE FIX** items, not of dispositions. Keep one vocabulary
in the report and translate when you consume their output:

| EGM output | This contract |
|---|---|
| a finding that stands without a change (defended as-is) | `ACCEPT` |
| `PROPOSE FIX` item that must change before proceeding | `MODIFY` |
| a design choice rejected outright (fix is to do something else) | `REJECT` |

Never report both vocabularies in one gate table; the reader cannot tell whether
`PROPOSE FIX` is accepted, pending, or refused.

## What makes evidence trustworthy

Evidence is a claim you could not have written without observing the system. Check
every proof against these failure shapes before grading PASS:

- **Reconstructed proof.** The command's output does not match the command's
  shape (wrong prompt, wrong indentation, missing exit code, a path that is not
  in scope, a timestamp that predates the change).
- **Stale proof.** The evidence predates the mutation, or the file/commit it
  describes no longer exists. Re-run it.
- **Borrowed proof.** Output from a different host, branch, user, container, or
  run. The cwd, host, and account must match the locked scope tuple.
- **Summary-instead-of-output.** "All tests pass", "backup created", "count is
  fine" with no command. This is a claim: `FAIL`, and ask for the verbatim block.
- **Manipulated green.** A test that was skipped, softened, or deleted; a check
  whose threshold moved; an assertion wrapped in a try/except; a fixture that
  now returns the expected value by construction.
- **Substituted result.** A blocked route or model replaced by improvization, or
  a simulated outcome presented as observed. Grade `BLOCKED` until the human
  approves the substitution.
- **Self-grading.** The producer's own verdict used as the audit's verdict. The
  Leader re-picks the command and re-runs it; if a re-run is impossible, the
  gate is `BLOCKED` with the reason, not `PASS`.

## Independent verification recipe (Leader)

For each gate, run at least one probe the producer did not run, and one that
would fail loudly if the claim were false:

1. Choose the probe from the gate's reference, adapted to the scope tuple.
2. Run it read-only, capture the block, redact before pasting.
3. Compare against the producer's block: same cwd, same host, same account, same
   branch, timestamp after the mutation.
4. Record the grade and the one line that justifies it.

## Redaction

Redact at the source and prefer probes that never read the value:

- Print names and flags: `test -n "${TOKEN:-}" && echo 'TOKEN: set'`.
- Count matches instead of printing them: `grep -c ...`.
- Mask when you must show shape: `sed -E 's/(sk-|ghp_|AKIA|xox[bp]-)[A-Za-z0-9_-]+/\1[REDACTED]/g'`.
- Never run `env`, `set`, `cat .env`, `docker inspect` without redaction, a
  `printenv` on a secret, or `git log -p` over a file that once held a secret.
- If a secret reaches the transcript, say so plainly in the report, name the
  variable (not the value), and return a structured `DECISION REQUEST` through
  Coordinator to Leader, who escalates rotation in the Leader session.

## Report skeleton (both Coordinator and Leader)

```text
SCOPE     <the locked tuple, one line>   MODE <pipeline mode>   BRANCH <branch>
DISPOSITIONS  YAGNI <A/M/R> · Cost <-> · UX <-> · Migration <-> · Observability <-> · Tech Debt <->
GATES     G0 <status>  G1 <status>  G2 <status>  G3 <status>  G4 <status>
          G5 <status>  G_BUDGET <n> <status>  GN <status>
EVIDENCE  one block per gate, verbatim and redacted
FIXES     round N: gate -> what is missing -> what the Editor must produce
RESIDUAL  every unverified item, waiver, substitution, and stall
VERDICT   PASS | FAIL  (explicit; never implied)
```
