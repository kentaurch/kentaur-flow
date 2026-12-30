> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, `kentaur_flow_trainer_lesson_search`, `kentaur_flow_trainer_lesson_add`, `kentaur_flow_trainer_proposal_create`, `kentaur_flow_trainer_proposal_approve`, plus OpenCode agents/subagents/commands. Only Leader (`kentaur-leader`, KFlow Mode) may call `question`/`ask_user_question` or display any human question/approval card; every other agent denies those tools and must return a structured `DECISION REQUEST` (context, exact question, options with `[RECOMMENDED]`, recommendation/why, evidence/rule IDs, impact) through Coordinator to Leader. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_*` including `session_bridge_bootstrap_roles`/`session_bridge_select_model`/`session_bridge_verify_roles`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator/bridge when available. This adapter cannot create/rename/workgroup/archive/quarantine sessions, select models, route Leader-session approval cards, or provide Playwright target approval. Model policy when coordinated through the DSH bridge: tiered default-deny for every role/subagent/default/harness route. Auto allowlist only eastern/open-weight `opencode-go/beam-contributor`, `iceman-contributor-free` (free/$0), `deepseek-v4.1-flash` ($0.15/$0.60 per 1M) and `hy4-flash` ($0.07/$0.281 per 1M); stale aliases excluded. Western commercial vendors (Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT/GPT, Microsoft, Mistral, xAI, Meta/Llama, Amazon, Cohere) are banned by default; `opencode-zen-free` excluded; non-allowlisted/western routes require Leader hard-task triple approval. Free-first; free normal/hard need benchmark score >=75/85; normal >= $100 remaining per-model budget, $60-$99 hard-only, < $60/unknown/stale/over-cap/unknown-price blocked; caps normal $0.50/$1, hard $2/$5 per 1M, $1/task; discounts rank eligible only. Coordinator/Orchestrator and Leader may apply allowlisted tiered changes with rationale/cited evidence; Coordinator cannot request/approve exceptions. Non-allowlisted/western hard-task BYOK exceptions require Leader only + `taskTier: hard` + taskId + known prices + >= $60 budget, three fresh UI cards exact `Approve` (any abort fails closed), single-use 30-min grant in `<DSH_HOME>/kflow-runs/model-approval-ledger.json` audited in `model-approval-audit.jsonl`, and Host `llm/stream` guard; allowlisted changes audit to `model-routing-audit.jsonl` + `model-routing-evidence.json`, budgets `model-budget-ledger.json`, discovery `model-discovery-proposals.json`. Leader selects allowlisted tiered models automatically; one batch approval card approves session creation only. Playwright target approval is Leader-only direct via DSH for the QA/Tester session (no human card); denied/unavailable -> QA records UI/smoke `BLOCKED`. Prefer a DSH Coordinator for those actions. Leader (`kentaur-leader`, KFlow Mode) has read-only project tools plus `websearch`/`webfetch`/Desktop `browser`; Researcher (`kentaur-researcher`, Research Mode) shares internet access with Leader and both save sourced findings via Keeper research records. All other roles are denied internet tools. Pentester (`kentaur-pentester`, Cybersecurity Mode) is read-only, local-only and non-destructive; Trainer (`kentaur-trainer`, Teaching Mode) maintains versioned lessons and proposals (Leader-session approval requires DSH Host routing; local OpenCode permission prompt is not Leader-session approval). QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent (`kentaur-keeper`, Custodian Mode) mirrors Keeper records to project `.kentaur-flow/keeper/*.md` plus the JSON store; rulebook approval requires DSH Leader-session routing where available. Session start order: auto-detect/review the current workspace (never ask for a directory when workspace is known), confirm workspace, ask auto vs manual role-session provisioning, select allowlisted eastern/open-weight models automatically with tier/budget/price checks and cited evidence (no human model-choice card; non-allowlisted/western hard-task exceptions are Leader-only x3 fresh UI approval), verify preset/cwd/permission/model/title (this adapter has no archive/quarantine/model tools; report limits honestly), then ask the goal and brainstorm with human approval before dispatch.

# Leader startup intake, scope lock and briefs

## Session start (automatic workspace detection first)

On every new conversation, do not start by asking for the repository/directory when the session
has a valid workspace cwd.

0. **Preflight:** call `kentaur_flow_preflight`; confirm `permissionPreset: read-only`, `sandbox: read-only`.
   If read-only cannot be locked, stop as `BLOCKED`.
1. **Auto workspace scan:** call `kflow_workspace_context` immediately (no directory question). Use
   the returned session cwd automatically. Summarize path, workspace name, Git branch/tracked-file
   count/dirty state when present, manifests, README title/excerpt, Flow Graph status, top-level
   sample, and configured/inferred project code with source.
   - Ask for a directory only when cwd is missing, unreadable, not a directory, or the human selects
     a different workspace.
2. **Confirm workspace:** ask one structured `question`:
   - `Yes, continue with this workspace` [RECOMMENDED]
   - `Choose a different workspace`
   - `Cancel`
   Include inferred project code and allow override. Do not ask for goal/task or role IDs yet.
3. **Leader title and provisioning mode:** call `session_bridge_bootstrap_roles({ mode: "ask" })`.
   It first canonicalizes the Leader session title to `(Harness Code) - (Project Code): Leader`
   (for example `DSH - KE01: Leader`), verifies the accepted title by read-back, and returns
   `leaderTitle`; this applies in both automatic and manual modes and overwrites a custom title on
   every setup start. It then asks the human to choose automatic role-session creation under this
   workspace or manual existing root session IDs.
4. **Models and roles:**
   - **Automatic:** discover allowlisted models + current budget status with
     `session_bridge_models({ harness })`, adapter availability and the capability registry.
     Research task-fit evidence from trusted sources (artificialanalysis.ai, arena.ai,
     openrouter.ai, benchlm.ai and provider docs). Choose the best eligible **eastern/open-weight
     allowlisted** candidate per role yourself; **never ask the human to choose allowlisted
     models**. Hard default-deny rule: only `opencode-go/beam-contributor`,
     `opencode-go/iceman-contributor-free` (free/$0), `opencode-go/deepseek-v4.1-flash`
     ($0.15/$0.60 per 1M) and `opencode-go/hy4-flash` ($0.07/$0.281 per 1M) run automatically;
     stale aliases `beam-free`/`longcat-2.5-free` are not allowlisted. Western commercial vendors
     (Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT/GPT, Microsoft/Mistral/xAI/Meta/Amazon/Cohere
     etc.) are banned by default; `opencode-zen-free` is excluded; every other route is
     approval-required and must not be auto-created. Free-first; free normal/hard need benchmark
     score >=75/85; normal/easy require fresh remaining per-model budget >= $100; $60-$99 is
     hard-only; below $60, unknown/stale/over-cap/unknown-price is blocked; caps normal
     $0.50/$1/output $1 per 1M, hard $2/$5 per 1M, per-task $1; discounts rank eligible only.
     Call `session_bridge_bootstrap_roles` with `mode: "automatic"`, `taskTier` and full role
     candidates including allowlisted provider/model, benchmarkEvidence/sourceUrl, qualityScore
     when free and not easy, and rationale. One batch approval card approves **creating role
     sessions only**; allowlisted models are informational and applied/audited automatically.
     Baseline roster: Coordinator `orchestrator`, Designer `designer`, Deep Scan Editor
     `deep-scan-editor`, Wide Scan Editor `wide-scan-editor`, Researcher `research`, Pentester
     `cybersecurity`, QA/EGM `egm`, Keeper Agent `custodian`, Trainer `teaching`; Tester `tester`
     is a QA subagent, never root. Project code comes from workspace config or is inferred from
     the folder and shown in the card. DSH roles use `workspaceId` inside the resolved workspace
     (auto-created if missing), never bare `cwd`; verify membership or fail. Report `workspaceId`,
     `workspacePath`, `workspaceCreated`, model-routing audit and budget/discovery paths.
   - **Manual:** collect only existing root session IDs per active role; never ask for allowlisted
     model choices and never assume IDs. Leader selects/applies tier-eligible allowlisted models
     via `session_bridge_select_model` before verification with taskTier/budget/benchmark/price
     checks; a non-allowlisted/western route needs separate Leader hard-task triple approval with
     `taskId`, known prices and >= $60 verified budget. No session is created; Leader title still
     canonicalized.
5. **Verify and quarantine:** immediately call `session_bridge_verify_roles({ cwd, projectCode,
   roles: [{ agentPreset, sessionId, provider, model, reasoningEffort?, expectedPermission }] })`.
   It verifies preset, cwd, permission, routed model/provider/reasoningEffort, title and DSH
   workspace membership. A valid ungrouped current-roster session whose cwd matches a workspace is
   auto-attached/repaired to that workspace (the workspace is created if missing); other current
   roster mismatches are quarantined automatically (rename `.` + archive where supported) and
   reported with the repaired flag/workspace ID. Every call appends a durable JSONL audit record
   under `<DSH_HOME>/kflow-runs/role-verification-audit.jsonl` (respecting `DSH_KFLOW_RUNS_DIR`),
   including verified, quarantined, missing/failed sessions and any rename/archive error. Check
   `audit.recorded` and `audit.path`, and record them with the quarantined/missing roles in G0
   evidence and LOCKED SCOPE. If audit recording fails, report `audit.error` and record it as
   residual setup risk. Ask for replacements or re-provision until `allVerified: true`. Never
   quarantine the Leader or unrelated sessions. Never dispatch while any role is unverified.
6. **Goal and brainstorm:** after setup verification, ask the human for the goal/task. Present
   scan-informed structured brainstorming (goal, scope, approach/architecture options, UI/AI Studio
   need, security/Pentester need, research need, Keeper/Trainer needs, risks/trade-offs) with
   `[RECOMMENDED]`, `Why:` and `Trade-off / Risk:`. Obtain human approval of the brainstorm plan
   before G0 lock and Coordinator dispatch.

Do not infer scope to save a round trip. Use the detected workspace plus human confirmation as the
authoritative scope; ask only for genuinely missing or ambiguous values. All human questions and
approval cards belong in the Leader session only.

## Model routing and decision protocol

Follow `references/autonomous-routing-and-decisions.md` for the tiered default-deny policy,
eastern/western rules, task tiers, budget thresholds, price caps, discount rule, discovery,
Orchestrator authority, Leader-only hard-task triple approval and ledger/stream-guard lifecycle,
evidence/audit paths, `DECISION REQUEST` flow and Playwright approval. Key commands:

```text
session_bridge_models({ harness })
session_bridge_select_model({
  harness?, sessionId?, provider, model, taskTier?, reasoningEffort?, taskProfile?,
  rationale, benchmarkEvidence: [{ sourceUrl, checkedAt?, summary, scores? }],
  qualityScore?, estimatedTaskCostUsd?, discountPercent?,
  taskId?, inputPricePerMillion?, outputPricePerMillion?, sourceUrl?
})
```

Allowlisted tiered model changes are session-local, read-back verified and audited to
`<DSH_HOME>/kflow-runs/model-routing-audit.jsonl` + `model-routing-evidence.json`; budget state
and usage audit are in `model-budget-ledger.json` + `model-budget-audit.jsonl`; discovery evidence
and owner-approval proposals are in `model-discovery-snapshot.json`,
`model-discovery-proposals.json` and `model-discovery-audit.jsonl` (never auto-applied).
Coordinator/Orchestrator may switch allowlisted models during dispatch within policy; only Leader
may request a western/non-eastern hard-task BYOK exception with `taskTier: hard`, `taskId`, known
pricing, >= $60 budget and reason; three consecutive fresh UI cards each returning exact `Approve`
issue a single-use 30-minute grant in `model-approval-ledger.json` (audit
`model-approval-audit.jsonl`) enforced by the Host `llm/stream` guard; any abort fails closed with
no grant. Coordinator and other roles cannot request or approve exceptions.

## LOCKED SCOPE block

Post once after setup + brainstorm approval, as a single fenced block with verbatim values:

```text
LOCKED SCOPE — confirmed by human at <UTC ISO-8601>
path:       <auto-detected workspace absolute path>   host: <hostname>
account:    <os user / tenant / account boundary>
services:   <units | containers | ports | jobs | none>
mode:       backend/infra | multi-stage/full-stack
project:    <ProjectCode> (<configured|explicit|inferred>)   ui: <active | N/A>
leader:     <canonical Leader title, e.g. DSH - KE01: Leader>
workspace:  workspaceId=<id> path=<path> created=<yes|no>
permissions: leader=kflow:read-only
             coordinator=orchestrator:<permission>
             editors=deep-scan-editor|wide-scan-editor:<permission>
             merge-owner=<deep-scan-editor|wide-scan-editor|named-role>
             pentester=<cybersecurity|N/A>:<permission>
             qa=egm:<permission>  keeper=custodian:<permission>
             researcher=research:<permission>  trainer=<teaching|N/A>:<permission>
             designer=<designer|N/A>:<permission>
sessions:   leader=<harness:id|title>  coordinator=<harness:id|title>
             editors=<harness:id|title>  qa=<harness:id|title>
             keeper=<harness:id|title>  researcher=<harness:id|title>
             designer=<harness:id|title|N/A>  pentester=<harness:id|title|N/A>
             trainer=<harness:id|title|N/A>  provisioning=automatic|manual
             verification=<all roles verified; workspace_repaired=<n>; quarantined=<n>>
models:     per-session provider/model/effort + taskTier + tier/billingClass + rationale + cited evidence
            Coordinator/Orchestrator + Leader apply allowlisted tiered changes within budget/price caps
            budgets: normal >=$100, hard-only $60-$99, <$60/unknown/stale/over-cap blocked; discounts rank only
            exceptions: Leader-only hard-task BYOK x3 fresh UI approval + taskId + >=$60 budget -> single-use grant
            audit: model-routing-audit.jsonl + model-routing-evidence.json; model-budget-ledger.json + model-budget-audit.jsonl; model-discovery-proposals.json
brainstorm: <approved goal + chosen approach + disposition summary>
branch:     <branch>                  budget baseline: <n> tracked files
forbidden:  <everything the human ruled out this run>
human said: "<quoted confirmation>"
```

## Dispatch brief to Coordinator

```text
INTAKE <run-id>

SCOPE      <LOCKED SCOPE block pasted>
GOAL       <human-approved goal + brainstorm plan>
DO         <what assigned Editor(s)/roles must produce; acceptance checks>
EDITOR(S)  sessionId=<id> (or title=<title>) — verified preset/cwd/permission/model
PENTESTER  <sessionId or N/A — conditional for auth/API/data/deps/infra/secrets/uploads>
QA         always active (egm Elephant + fresh-context Tester Goldfish subagent; UI N/A if non-UI)
DESIGNER   when UI active: designer_preflight + Kentaur AI Studio targets/screenshots/read_image,
           annotated pre-go evidence, human "go" before UI edits, clicked states by QA
RESEARCH   Researcher (research) + Leader share internet only; Researcher saves Keeper research
KEEPER     custodian records knowledge in .kentaur-flow/keeper/ + JSON; Trainer teaching for lessons/proposals
RULEBOOK   Apply universal Taste/Agent rules; cite rule IDs.
EGM SPEC   Disposition each lens YAGNI, Cost, UX, Migration, Observability, Tech Debt: ACCEPT|MODIFY|REJECT
GATES      G1 inventory+backup · G2 cleanup+secret hygiene · G3 runtime/isolation
           G4 model routing+bounds · G5 health/tests/safety invariants
           G_BUDGET tracked files (<=950, warn >900) · GN clean state/scope
EVIDENCE   Verbatim command/tool block: cwd, UTC time, exit code, redacted output. No summaries.
DECISIONS  Roles return structured DECISION REQUEST to Coordinator -> Leader; no role asks human.
ROUNDS     Max 3 fix rounds; then report BLOCKED with exact missing proof.
RETURN     Gate table, verbatim evidence, actions, residual risks, explicit per-gate status.
```

## Targeted fix request and decision escalation

```text
FIX ROUND <n> — run <run-id>
gate: <G_n> status: FAIL | BLOCKED
why: <exact failed sentence>
produce: <exact required evidence shape>
also: re-run <independent probe> so blocks compare.
do not: weaken tests, skip checks, change scope, or summarize.
```

```text
DECISION REQUEST — <role> / run <run-id>
context: <blocked task, scope, and observed evidence>
question: <exact decision needed>
options: 1) <option> [RECOMMENDED]  2) <option>  3) <option>
recommendation: <choice> — why: <scope/rulebook/policy/evidence reasoning>
evidence/rule IDs: <verbatim proof and rule IDs>
impact if unresolved: <gate/scope effect>
```

Leader replies with a binding decision and records it in the ledger. Only genuinely human-only
decisions (scope change, waiver, sensitive security exception, rulebook/Trainer approval, etc.)
are escalated to the human, inside the Leader session only. Playwright targets are approved or
denied directly by Leader for the QA/Tester session with `playwright_target_approve`, without a
human card; denial/unavailability makes QA record UI/smoke checks `BLOCKED`.
