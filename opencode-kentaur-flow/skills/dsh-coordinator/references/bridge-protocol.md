> **OpenCode adapter:** This file documents the OpenCode server plugin's session coordination surface only. DSH-only tools (`session_bridge_harnesses`, `session_bridge_list`, `session_bridge_create`, `session_bridge_rename`, `session_bridge_models`, `session_bridge_select_model`, `session_bridge_send`, `session_bridge_wait`, `session_bridge_read_tail`, `session_bridge_read_evidence`, `session_bridge_bootstrap_roles`, `session_bridge_verify_roles`, `designer_preflight`, `kflow_run_*`, `kentaur_ai_studio_*`, `playwright_target_approve`) are not provided by this adapter; report them unavailable/BLOCKED honestly or coordinate through a DSH Coordinator when available.

# OpenCode session coordination protocol

The OpenCode adapter exposes bounded session tools plus role/skill/agent definitions. It does not
expose session create, rename, model selection, wait, or raw tool-evidence reads. For multi-harness
roles, use the portable packages (`openhands-kentaur-flow`, `openharness-kentaur-flow`,
`goose-kentaur-flow`, `hermesagent-kentaur-flow`, `openclaw-kentaur-flow`, `cline-kentaur-flow`) or
OpenCode itself; all non-DSH harnesses report limits honestly.

## Tools

```text
kentaur_flow_session_list({ query?, limit? })
→ root sessions only: sessionId, title, agent, model, directory (compact text)

kentaur_flow_session_inspect({ sessionId })
→ sessionId, title, agent, model, directory, projectId, parentId, time, permissions

kentaur_flow_session_send({
  sessionId, text, expectedTitle?, expectedAgent?, expectedDirectory?
})
→ queues one prompt into another root OpenCode session

kentaur_flow_session_context({ sessionId, maxMessages? })
→ bounded, secret-redacted recent message text (no tool-call/result evidence view)
```

* Available callers for `kentaur_flow_session_send`: all Kentaur primary roles except Tester
  (Leader, Coordinator, Designer, Deep Scan Editor, Wide Scan Editor, Researcher, Pentester,
  QA/EGM, Keeper Agent, Trainer). Tester is a QA-only subagent that reports back to QA.
* `kentaur_flow_session_send` refuses a self-loop, subagent children, and any mismatch on optional
  `expectedTitle`, `expectedAgent`, or `expectedDirectory` guards. There is **no interactive
  Fix-first / Proceed-once / Stop UI prompt** in this adapter: a mismatch refuses with an error and
  sends nothing.
* `kentaur_flow_session_context` is bounded/redacted message text only; never claim the bridge
  verified tool evidence. Use Coordinator/QA read-only tools and report unavailable verification.
* No wait/cursor tool exists. After send, re-read with `kentaur_flow_session_context` or
  `kentaur_flow_session_inspect` bounded and report when completion is not observable.

## Role-session naming, model governance and human interface

* Coordinator names role sessions `(Harness Code) - (Project Code): (Role)` (e.g. `OPD - KT: QA`)
  where the host supports it; project code comes from G0 or workspace `.kentaur-flow.json`. This
  adapter cannot create/rename sessions, attach workspaces, archive/quarantine, or select models;
  report those limits honestly and use a DSH Coordinator/bridge when available.
* **Startup order (shared contract):** auto-detect/review the session workspace (never ask for a
  directory when cwd is valid), confirm it, canonicalize the Leader session title to
  `(Harness Code) - (Project Code): Leader` where rename tools exist, ask auto vs manual
  role-session provisioning, select only owner-approved eastern/open-weight allowlisted task-fit models automatically within tier/budget/price policy
  with cited benchmark/provider-doc evidence (no human allowlisted-model-choice card; one batch
  approval card approves creating sessions only), create role sessions inside the resolved workspace
  (auto-created if missing, never Ungrouped) where supported, verify role sessions against expected
  preset/cwd/permission/model/title/workspace membership and quarantine current-roster mismatches
  (rename `.` + archive where supported; this adapter cannot attach workspaces or archive), then
  ask the goal and obtain scan-informed brainstorm approval before G0/Coordination. Report
  unavailable DSH-only workspace-context/create/attach/quarantine/model-routing/audit tools
  honestly.
* **Only Leader (`kentaur-leader`, KFlow Mode) may ask the human or display any human
  question/approval card.** All non-Leader agents deny `question` and `ask_user_question` and must
  return a structured `DECISION REQUEST` (context, exact question, options with `[RECOMMENDED]`,
  recommendation/why, evidence/rule IDs, impact) through Coordinator to Leader. Never claim a
  local OpenCode permission prompt is Leader-session approval; cross-session Leader-card routing
  for Keeper rulebook saves/Trainer proposals is a DSH Host feature not available here — use a DSH
  bridge or report `BLOCKED`.
* **Tiered default-deny model routing:** hard rule for every role/subagent/default/harness route.
  Auto allowlist only eastern/open-weight `opencode-go/beam-contributor`,
  `iceman-contributor-free` (free/$0), `deepseek-v4.1-flash` ($0.15/$0.60 per 1M) and
  `hy4-flash` ($0.07/$0.281 per 1M); stale aliases `beam-free`/`longcat-2.5-free` are not
  allowlisted. Western commercial vendors (Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT/GPT,
  Microsoft/Copilot/Phi, Mistral, xAI/Grok, Meta/Llama, Amazon/Nova, Cohere, AI21, Perplexity)
  are banned by default; `opencode-zen-free` is excluded; every other route is approval-required.
  Free-first; free normal/hard need benchmark score >=75/85; normal/easy paid routes require
  fresh remaining per-model budget >= $100, $60-$99 is hard-only, < $60/unknown/stale/corrupt/
  over-cap/unknown-price is blocked; caps normal $0.50/$1 per 1M, hard $2/$5 per 1M, $1/task;
  discounts rank eligible models only. Leader decides routing; Leader and you (Orchestrator) may
  apply allowlisted tiered changes on root role sessions through the DSH bridge
  `session_bridge_select_model` with `taskTier`, `rationale` and cited `benchmarkEvidence`;
  Coordinator creates allowlisted sessions only and cannot request/approve exceptions. A
  non-allowlisted/western route requires Leader only + `taskTier: hard` + named `taskId` + known
  pricing + >= $60 verified budget, three consecutive fresh UI cards (model/tier/vendor/role/
  session/task/reason/cost/budget) each returning exact `Approve` (any abort fails closed), then
  a single-use 30-minute grant in `<DSH_HOME>/kflow-runs/model-approval-ledger.json` (audit
  `model-approval-audit.jsonl`) enforced by the Host `llm/stream` guard. Budget ledger/audit:
  `model-budget-ledger.json` + `model-budget-audit.jsonl`; discovery proposals:
  `model-discovery-proposals.json` (never auto-applied). This OpenCode adapter exposes no
  model-selection tool; report the limit honestly and use the DSH bridge when connected.
* **Playwright targets:** Leader-only direct approval in DSH via
  `playwright_target_approve({ target, sessionId: <QA root session id> })` (no human card; inherited
  by Tester, TTL-expiring, blocked ports/hosts enforced). This adapter does not provide that tool
  or a QA target approval card; QA requests via Coordinator to Leader when DSH bridge is available,
  otherwise records live UI/smoke checks `BLOCKED` and continues.

## Boundaries for other roles

* **Leader (`kentaur-leader`, KFlow Mode):** read-only; full read-only inspection plus
  `websearch`/`webfetch`/Desktop built-in `browser`; never spawns subagents. Sole human interface;
  asks auto vs manual session provisioning, selects allowlisted eastern/open-weight models automatically with tier/budget/price checks and cited evidence (no human allowlisted-model-choice card; non-allowlisted/western hard-task exceptions are Leader-only x3 fresh UI approval in DSH), and directs decision escalation.
* **Designer (`kentaur-designer`, Designer Mode):** read-only visual/UI planning; no shell, web,
  browser, or target edits. This adapter does not port DSH `designer_preflight` or AI Studio
  screenshot tools; configure AI Studio MCP/UI or report `BLOCKED` honestly.
* **Pentester (`kentaur-pentester`, Cybersecurity Mode):** conditional read-only security review
  for exposed data, secrets, auth/authz, injection, config/dependency/attackability issues; safe
  non-destructive local checks only; may spawn/terminate own `kentaur-pentester` subagents; no
  public internet, code edits, or destructive tests. Findings separate from QA quality.
* **QA/EGM (`kentaur-egm`, Elephant):** EGM memory, direct six-lens critique, final codebase/UI/UX
  judgment; optional Playwright (`mcp__playwright__*`) local-app targets only (Leader-authorized via
  Coordinator; never a human card); spawns fresh-context
  **Tester** (`kentaur-tester`, Goldfish; Playwright + `kentaur_flow_qa_evidence_write` only, no
  code/file/shell/memory/project writes/internet). No public web tools.
* **Researcher (`kentaur-researcher`, Research Mode) and Leader** are the only roles allowed
  `websearch`, `webfetch` and Desktop built-in `browser`. Researcher may spawn same-agent
  `kentaur-researcher` subagents and saves sourced findings via `kentaur_flow_keeper_add`
  `kind: "research"`.
* **Keeper Agent (`kentaur-keeper`, Custodian Mode):** rulebook writes (`ask` local host
  permission limitation; DSH routes Leader-session approval) and Keeper records; in Custodian Mode
  mirrors records into project `.kentaur-flow/keeper/*.md`; never asks the human directly; no
  cross-session rename/model rights.
* **Trainer (`kentaur-trainer`, Teaching Mode):** consumes Keeper records/rules/research/evidence;
  versioned lessons via `kentaur_flow_trainer_lesson_add`/`search`; prompt/skill proposals via
  `kentaur_flow_trainer_proposal_create` + approval routed only to Leader in DSH Host (local
  OpenCode permission prompt is not Leader approval; use DSH bridge or report `BLOCKED`); never
  asks the human directly, edits source code, or acts as Keeper.
