> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, `kentaur_flow_trainer_lesson_search`, `kentaur_flow_trainer_lesson_add`, `kentaur_flow_trainer_proposal_create`, `kentaur_flow_trainer_proposal_approve`, plus OpenCode agents/subagents/commands. Only Leader (`kentaur-leader`, KFlow Mode) may call `question`/`ask_user_question` or display any human question/approval card; every other agent denies those tools and must return a structured `DECISION REQUEST` (context, exact question, options with `[RECOMMENDED]`, recommendation/why, evidence/rule IDs, impact) through Coordinator to Leader. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_*` including `session_bridge_bootstrap_roles`/`session_bridge_select_model`/`session_bridge_verify_roles`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator/bridge when available. This adapter cannot create/rename/workgroup/archive/quarantine sessions, select models, route Leader-session approval cards, or provide Playwright target approval. Model policy when coordinated through the DSH bridge: tiered default-deny for every role/subagent/default/harness route. Auto allowlist only eastern/open-weight `opencode-go/beam-contributor`, `iceman-contributor-free` (free/$0), `deepseek-v4.1-flash` ($0.15/$0.60 per 1M) and `hy4-flash` ($0.07/$0.281 per 1M); stale aliases excluded. Western commercial vendors (Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT/GPT, Microsoft, Mistral, xAI, Meta/Llama, Amazon, Cohere) are banned by default; `opencode-zen-free` excluded; non-allowlisted/western routes require Leader hard-task triple approval. Free-first; free normal/hard need benchmark score >=75/85; normal >= $100 remaining per-model budget, $60-$99 hard-only, < $60/unknown/stale/over-cap/unknown-price blocked; caps normal $0.50/$1, hard $2/$5 per 1M, $1/task; discounts rank eligible only. Coordinator/Orchestrator and Leader may apply allowlisted tiered changes with rationale/cited evidence; Coordinator cannot request/approve exceptions. Non-allowlisted/western hard-task BYOK exceptions require Leader only + `taskTier: hard` + taskId + known prices + >= $60 budget, three fresh UI cards exact `Approve` (any abort fails closed), single-use 30-min grant in `<DSH_HOME>/kflow-runs/model-approval-ledger.json` audited in `model-approval-audit.jsonl`, and Host `llm/stream` guard; allowlisted changes audit to `model-routing-audit.jsonl` + `model-routing-evidence.json`, budgets `model-budget-ledger.json`, discovery `model-discovery-proposals.json`. Leader selects allowlisted tiered models automatically; one batch approval card approves session creation only. Playwright target approval is Leader-only direct via DSH for the QA/Tester session (no human card); denied/unavailable -> QA records UI/smoke `BLOCKED`. Prefer a DSH Coordinator for those actions. Leader (`kentaur-leader`, KFlow Mode) has read-only project tools plus `websearch`/`webfetch`/Desktop `browser`; Researcher (`kentaur-researcher`, Research Mode) shares internet access with Leader and both save sourced findings via Keeper research records. All other roles are denied internet tools. Pentester (`kentaur-pentester`, Cybersecurity Mode) is read-only, local-only and non-destructive; Trainer (`kentaur-trainer`, Teaching Mode) maintains versioned lessons and proposals (Leader-session approval requires DSH Host routing; local OpenCode permission prompt is not Leader-session approval). QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent (`kentaur-keeper`, Custodian Mode) mirrors Keeper records to project `.kentaur-flow/keeper/*.md` plus the JSON store; rulebook approval requires DSH Leader-session routing where available. Session start order: auto-detect/review the current workspace (never ask for a directory when workspace is known), confirm workspace, ask auto vs manual role-session provisioning, select allowlisted eastern/open-weight models automatically with tier/budget/price checks and cited evidence (no human model-choice card; non-allowlisted/western hard-task exceptions are Leader-only x3 fresh UI approval), verify preset/cwd/permission/model/title (this adapter has no archive/quarantine/model tools; report limits honestly), then ask the goal and brainstorm with human approval before dispatch.

# Tiered model routing, budget, discovery and decision protocol

## Hard model policy

- **Default deny:** only explicitly owner-approved eastern/open-weight allowlisted models run
  automatically for any role, subagent, default or harness route.
- **Owner-approved allowlist** (`capabilities/model-routing.json` v3):
  - `opencode-go/beam-contributor` and `opencode-go/iceman-contributor-free` — free/$0, billing
    class `free`.
  - `opencode-go/deepseek-v4.1-flash` — $0.15/$0.60 per 1M, billing class `plan`.
  - `opencode-go/hy4-flash` — $0.07/$0.281 per 1M, billing class `plan`.
  - Stale aliases `beam-free`/`longcat-2.5-free` are not allowlisted.
- **Western commercial vendors are banned by default:** Anthropic/Claude, Google/Gemini,
  OpenAI/ChatGPT/GPT, Microsoft/Copilot/Phi, Mistral, xAI/Grok, Meta/Llama, Amazon/Nova,
  Cohere, AI21, Perplexity. They are allowed only as named **hard-task BYOK exceptions** after
  Leader-only triple UI approval; they never auto-enable.
- **Excluded provider:** `opencode-zen-free` (`dsh-opencode-free`) is hard-refused.
- **Free-first:** free routes rank first. Free models may serve normal/hard tasks only when the
  cited benchmark score meets the tier threshold (default 75 normal, 85 hard; easy 0). Pass
  `qualityScore` or evidence `scores`; unknown score cannot auto-use free for normal/hard.
- **Budget thresholds (per-model remaining budget):**
  - normal/easy tasks require fresh remaining budget **>= $100**;
  - **$60-$99** is hard-task-only;
  - below **$60**, unknown or stale budget, unknown pricing, over-cap price or over-$1 estimated
    task cost is blocked.
- **Price caps (owner-editable defaults):**
  - normal: **$0.50 input / $1.00 output per 1M tokens**; hard: **$2.00 / $5.00 per 1M**;
  - per-task estimated/actual ceiling **$1.00**;
  - unknown pricing is blocked; `estimatedTaskCostUsd` defaults from policy sample tokens.
- **Discounts** rank already-eligible models only (`discountPercent` capped by policy); they
  never promote a model that fails allowlist, tier, budget, benchmark or price-cap rules.
- Subscription bypasses, missing-pricing allowances, price-cap heuristics and automatic expensive
  fallbacks are removed.

## Authority

- **Coordinator/Orchestrator** classifies task tier (`easy`/`normal`/`hard`) during dispatch and
  may select/switch allowlisted models on any root session via `session_bridge_select_model`
  within tier, benchmark, remaining-budget, price-cap and discount rules.
- **Leader** may apply allowlisted changes too, and is the **only** role allowed to request a
  non-allowlisted/western hard-task BYOK exception.
- Coordinator may create sessions only with allowlisted models and cannot request/approve
  exceptions. Other roles cannot change models and return a structured `DECISION REQUEST`.
- Changes are session-local (global defaults unchanged), validated against the live catalog,
  read-back verified, and audited.

## Allowlisted routing and evidence

Policy lives in `capabilities/model-routing.json`; `session_bridge_models({harness})` returns
selectable allowlisted models with reasoning efforts, pricing, billing class, current remaining
budget/status, banned/eastern vendor lists, task tiers, budget/price caps, discount rule,
discovery proposal counts and cached citations.

`session_bridge_select_model` arguments:
`{ harness?, sessionId?, provider, model, taskTier?, reasoningEffort?, taskProfile?, rationale,
benchmarkEvidence?, qualityScore?, estimatedTaskCostUsd?, discountPercent?, taskId?,
inputPricePerMillion?, outputPricePerMillion?, sourceUrl? }`.

- `rationale` and cited trusted evidence (`artificialanalysis.ai`, `arena.ai`, `openrouter.ai`,
  `benchlm.ai`, configured provider docs) or cached evidence for that provider/model are required.
- Re-evaluate/switch before each task/phase, on task-tier/category changes, model/quota/303/403/
  context/tool failures, budget or benchmark changes, and periodically. Use `taskTier` matching
  the dispatch work; free-first; rank by eligibility, free/low-cost tier, discount-adjusted cost
  and quality/benchmark score.
- Audit routing decisions to `<DSH_HOME>/kflow-runs/model-routing-audit.jsonl` and
  `model-routing-evidence.json`; record rationale/tier/budget/evidence in the run ledger and G0.
- On failure, try the next eligible allowlisted task-fit model in the same tier; never bypass
  policy. A non-allowlisted/western fallback requires hard-task Leader triple approval. If no
  eligible allowlisted model remains, report `BLOCKED` with exact errors.
- Provider privacy/region restrictions can refuse a free endpoint at runtime (for example
  OpenCode Go free endpoints require training-data opt-in); record exact error and switch.

## Budget ledger and automatic discovery

- Budget source: **provider API/CLI first** when configured/verified, then authenticated
  browser dashboard or owner-configured/manual values. Never invent an endpoint or price and
  never store credentials in git.
- Budget file: `<DSH_HOME>/kflow-runs/model-budget-ledger.json`; audit:
  `model-budget-audit.jsonl`. Entries record provider/model, remaining/total USD, source,
  updatedAt, optional resetAt/staleAfterMinutes. Stale thresholds default: provider-api 60m,
  provider-cli 120m, browser-dashboard 360m, owner-configured/manual 30d; fail closed when
  stale/unknown/corrupt.
- Refresh with `scripts/model-policy-refresh.mjs` (`--set-budget provider/model=usd`,
  `--network` for OpenRouter free-model discovery). The Host bridge also schedules periodic
  discovery refresh from the live catalog and writes evidence; it never auto-changes policy.
- Discovery files: `model-discovery-snapshot.json`, `model-discovery-proposals.json`,
  `model-discovery-audit.jsonl`. `scripts/model-policy-refresh.mjs --network` checks the pinned
  public-apis catalog for OpenRouter first, fetches the public model list, filters to free
  eastern/open-weight models (excluding western/paid), and records owner-approval proposals.
  Policy/allowlist changes require owner/Leader approval; discovery never auto-applies them.

## Non-allowlisted exception: Leader-only triple human approval

A western commercial or other non-allowlisted route is blocked by default. To use one:

1. **Leader only** (`kflow`) calls `session_bridge_select_model` with named `provider`, `model`,
   `taskTier: "hard"`, named `taskId`, `rationale`, known `inputPricePerMillion` and
   `outputPricePerMillion`, non-allowlisted `benchmarkEvidence`, and a fresh remaining per-model
   budget of at least **$60**. Normal/easy tiers cannot request non-allowlisted exceptions.
2. The tool validates pricing against the hard caps and per-task ceiling, budget freshness and
   minimum; unknown/over-cap/below-$60 fails before any UI card.
3. Three consecutive fresh UI confirmation cards appear only in the Leader session. Each shows
   model, task tier, vendor scope, role, session, task/run, reason, cost/usage impact and
   budget/price check. Every card must return exact **`Approve`**. Any `No`, cancel, timeout,
   custom text, skipped card or unavailable UI aborts with no model change and no grant.
4. Confirmation issues one single-use expiring grant (30-minute TTL; hard floors: approver
   `kflow`, >=3 confirmations) in `<DSH_HOME>/kflow-runs/model-approval-ledger.json`, audited in
   `model-approval-audit.jsonl`. Selection is applied, read back, verified and the grant
   activated; on failure the grant is revoked and previous selection restored where possible.
5. The Host `llm/stream` guard is the primary synchronous gate: excluded/invalid routes always
   refused; allowlisted free pass; allowlisted paid must have fresh budget >= $60 and hard price/
   task caps; other routes require an active/consumed unexpired grant matching exact
   session+role+provider/model. First matching stream consumes activation (`active`→`consumed`);
   only exact follow-up streams pass until expiry; reuse elsewhere refused. Missing live role,
   ungated route, ledger/corruption or availability errors fail closed and are audited.
6. An exception is not an allowlist/default change and never recurs for another model, role,
   session or task/run.

## Human interface and decision routing

- **Only Leader (`kflow`) may call `question` or display any human question/approval
  card**; Host guards hide/refuse it in non-Leader presets.
- Non-Leader roles never ask the human. They return structured **`DECISION REQUEST`** to
  Coordinator (context, exact question, options with `[RECOMMENDED]`, recommendation/why,
  evidence/rule IDs, impact). Leader decides from locked scope, rulebook/policy/evidence and
  sends binding decisions through Coordinator; record decisions in the ledger.
- Escalate human-only decisions only in the Leader session: scope change, gate waiver, sensitive
  security exception, model exception triple approval, rulebook/Trainer approval, other
  human-only approvals.
- Keeper rulebook saves, Trainer proposals, WAIVED gate approvals, cross-session rename prompts
  and send-guard cards route to the unique live Leader in the same workspace; no unique Leader
  fails closed.
- **Playwright target approval is Leader-only direct approval (no human card).** QA/EGM sends a
  DECISION REQUEST via Coordinator to Leader with exact target origin/purpose. Leader validates
  scope/policy and calls `playwright_target_approve({ target, sessionId: <QA root session id> })`.
  Approval is stored for that QA session, inherited by Tester, expires per TTL, and still enforces
  blocked internal/DSH ports/hosts and non-public address rules. Denied/invalid/unavailable
  target -> QA records UI/smoke checks `BLOCKED` and continues.
- Bridge send-guard mismatches route `Fix first` / `Proceed once` / `Stop` only to Leader; only
  exact `Proceed once` sends once. If a card appears outside Leader, stop it and route to Leader.

## Policy config and auditing

Owner-editable policy: `capabilities/model-routing.json` (v3). Host floors are hard-coded:
approver `kflow`, confirmations >= 3, TTL 1-240 with fallback 30, single-use
activation, western exception hard-task-only, discounts ranking-only, discovery never auto-
applies policy. Never invent plans, prices, balances or free endpoints.
