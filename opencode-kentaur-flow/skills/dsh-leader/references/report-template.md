> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, `kentaur_flow_trainer_lesson_search`, `kentaur_flow_trainer_lesson_add`, `kentaur_flow_trainer_proposal_create`, `kentaur_flow_trainer_proposal_approve`, plus OpenCode agents/subagents/commands. Only Leader (`kentaur-leader`, KFlow Mode) may call `question`/`ask_user_question` or display any human question/approval card; every other agent denies those tools and must return a structured `DECISION REQUEST` (context, exact question, options with `[RECOMMENDED]`, recommendation/why, evidence/rule IDs, impact) through Coordinator to Leader. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_*` including `session_bridge_bootstrap_roles`/`session_bridge_select_model`/`session_bridge_verify_roles`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator/bridge when available. This adapter cannot create/rename/workgroup/archive/quarantine sessions, select models, route Leader-session approval cards, or provide Playwright target approval. Model policy when coordinated through the DSH bridge: tiered default-deny for every role/subagent/default/harness route. Auto allowlist only eastern/open-weight `opencode-go/beam-contributor`, `iceman-contributor-free` (free/$0), `deepseek-v4.1-flash` ($0.15/$0.60 per 1M) and `hy4-flash` ($0.07/$0.281 per 1M); stale aliases excluded. Western commercial vendors (Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT/GPT, Microsoft, Mistral, xAI, Meta/Llama, Amazon, Cohere) are banned by default; `opencode-zen-free` excluded; non-allowlisted/western routes require Leader hard-task triple approval. Free-first; free normal/hard need benchmark score >=75/85; normal >= $100 remaining per-model budget, $60-$99 hard-only, < $60/unknown/stale/over-cap/unknown-price blocked; caps normal $0.50/$1, hard $2/$5 per 1M, $1/task; discounts rank eligible only. Coordinator/Orchestrator and Leader may apply allowlisted tiered changes with rationale/cited evidence; Coordinator cannot request/approve exceptions. Non-allowlisted/western hard-task BYOK exceptions require Leader only + `taskTier: hard` + taskId + known prices + >= $60 budget, three fresh UI cards exact `Approve` (any abort fails closed), single-use 30-min grant in `<DSH_HOME>/kflow-runs/model-approval-ledger.json` audited in `model-approval-audit.jsonl`, and Host `llm/stream` guard; allowlisted changes audit to `model-routing-audit.jsonl` + `model-routing-evidence.json`, budgets `model-budget-ledger.json`, discovery `model-discovery-proposals.json`. Leader selects allowlisted tiered models automatically; one batch approval card approves session creation only. Playwright target approval is Leader-only direct via DSH for the QA/Tester session (no human card); denied/unavailable -> QA records UI/smoke `BLOCKED`. Prefer a DSH Coordinator for those actions. Leader (`kentaur-leader`, KFlow Mode) has read-only project tools plus `websearch`/`webfetch`/Desktop `browser`; Researcher (`kentaur-researcher`, Research Mode) shares internet access with Leader and both save sourced findings via Keeper research records. All other roles are denied internet tools. Pentester (`kentaur-pentester`, Cybersecurity Mode) is read-only, local-only and non-destructive; Trainer (`kentaur-trainer`, Teaching Mode) maintains versioned lessons and proposals (Leader-session approval requires DSH Host routing; local OpenCode permission prompt is not Leader-session approval). QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent (`kentaur-keeper`, Custodian Mode) mirrors Keeper records to project `.kentaur-flow/keeper/*.md` plus the JSON store; rulebook approval requires DSH Leader-session routing where available. Session start order: auto-detect/review the current workspace (never ask for a directory when workspace is known), confirm workspace, ask auto vs manual role-session provisioning, select allowlisted eastern/open-weight models automatically with tier/budget/price checks and cited evidence (no human model-choice card; non-allowlisted/western hard-task exceptions are Leader-only x3 fresh UI approval), verify preset/cwd/permission/model/title (this adapter has no archive/quarantine/model tools; report limits honestly), then ask the goal and brainstorm with human approval before dispatch.

# Leader report and sign-off templates

Verdict first. The reader must be able to stop after the first three lines and
know whether the work is approved, what was proven, and what remains open.

## Full report

```text
# Leader verdict — <run-id>

VERDICT: PASS | FAIL                <UTC ISO-8601>
scope:   <path> on <host>, account <user>, services <...>, branch <branch>
mode:    <backend/infra | multi-stage/full-stack>   project: <ProjectCode>   models: <roles -> harness/route + tier + evidence/audit refs>
presets:     leader=kflow / coordinator=orchestrator / designer=designer-or-N/A / editors=deep-scan-editor-and/or-wide-scan-editor / qa=egm (Elephant + Tester subagent) / keeper=custodian / researcher=research
coordinator:  <session> (visible root session)   editors: <session(s)>   merge-owner: <role>
ledger:  kflow-runs/<run-id>/ <scopeHash>  (report.md generated by kflow_run_finalize)

## Gate table
| gate | status | justification (one line) |
|---|---|---|
| G0 scope lock        | PASS    | tuple confirmed and quoted at <time> |
| G1 inventory+backup  | PASS    | backup <path>, sha256 recomputed by me |
| G2 cleanup+secrets   | PASS    | zero secret-shaped matches in diff (count 0) |
| Rulebook compliance  | PASS    | cited Taste/Agent rule IDs: <IDs or none> |
| Waivers (if any)     | WAIVED  | gate, exact Leader-session UI Yes selection + separate reason, time, remaining risk |
| G3 runtime/isolation | PASS    | all scoped paths owned by <user>, cross-user exec denied |
| G4 routing+bounds    | PASS    | <route> per role, caps <values> |
| G5 health+tests      | PASS    | suite exit 0, no removed assertions |
| G_BUDGET             | PASS    | 947 tracked files (<=950, warn >900) |
| GN clean state       | PASS    | tree clean, local <sha>, no push |

## Evidence (verbatim, redacted) — one block per gate
EVIDENCE G<n>
$ <command>                     # cwd: <abs>  at: <UTC>
<output>
exit: <code>

## Dispositions (6 EGM lenses)
YAGNI <A|M|R> — <reason> · Cost <-> · UX <-> · Migration <-> · Observability <-> · Tech Debt <->

## Fixes and rounds
round 1: G2 FAIL (secret-shaped literal in diff) -> redaction fix -> re-verified
round 2: ...

## Residual and open items
- <unverified item and why it stays unverified>
- <waiver quoted verbatim, with the human's words in the Leader session and the residual risk>
- <out-of-scope observation, explicitly not acted on>

## Independent verification I ran
<short list: the probes the Leader ran that the producer did not>
```

## Compact sign-off (chat answer)

```text
VERDICT: PASS | FAIL
proven:   G0-G5, G_BUDGET=<n>, GN — see evidence blocks above/below
unproven: <gate or item> because <obstacle>            <- omit only if empty
residual: <waiver / substitution / out-of-scope note>  <- omit only if empty
next:     <none | fix round <n> on G<x> | decision needed: <one question>>
```

Rules for both templates:

- The verdict word is `PASS` or `FAIL`, alone on its line, in the first 80 characters. No "PASS with caveats", no "looks good", no emoji.
- The verdict comes only after `kflow_run_finalize` succeeds; every gate and evidence block in the report must exist in the Host run ledger (use `kflow_run_show` to inspect).
- When `ui: active`, include Designer AI Studio target/screenshot/read_image and console/network check results plus QA clicked-state captures in `G5` (or record missing tooling in `RESIDUAL`/`unproven`); when `ui: N/A`, state `N/A (non-UI scope)` clearly.
- Every gate row has a one-line justification that names the observable thing, not the feeling.
- Evidence blocks are pasted, not summarized; a gate without one is `FAIL`.
- Residual is never empty when a waiver, substitution, stall, or out-of-scope
  observation exists. An empty residual on a complicated run is itself a smell.
- The report never quotes a secret, and if one leaked, says so and routes the
  rotation decision through Leader (Leader asks the human in the Leader session).

## What "PASS" authorizes

`PASS` means: every gate was verified from observable state at the recorded time,
inside the recorded scope, and nothing outside the scope changed. It does not
authorize a push, a deploy, a migration, a credential rotation, or a follow-up
change. Say so explicitly, because a reader will otherwise treat `PASS` as
"ship it".
