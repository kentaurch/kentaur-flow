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

## Role-session naming and model governance

* Coordinator names role sessions `(Harness Code) - (Project Code): (Role)` (e.g. `OPD - KT: QA`)
  where the host supports it; project code comes from G0 or workspace `.kentaur-flow.json`. This
  adapter cannot create/rename sessions or select models; report that limitation and relay approved
  choices to a DSH Coordinator/bridge when available.
* **Startup order (shared contract):** auto-detect/review the session workspace (never ask for directory when cwd is valid), confirm it, canonicalize the Leader session title to `(Harness Code) - (Project Code): Leader` where rename tools exist, ask auto vs manual role-session provisioning, approve models (free first/subscribed/paid cap) before creating sessions, create role sessions inside the resolved workspace (auto-created if missing, never Ungrouped) where supported, verify role sessions against expected preset/cwd/permission/model/title/workspace membership and quarantine current-roster mismatches (rename `.` + archive where supported; this adapter exposes session rename/inspect only and cannot archive or attach workspaces), then ask goal and approve scan-informed brainstorming before G0/Coordination. Report unavailable DSH-only workspace-context/create/attach/quarantine tools honestly.
* Only **Leader** (`kentaur-leader`, KFlow Mode) asks the human which model each chat session
  should use. Policy: free models first (quality-reviewed), then owner-confirmed subscription/token
  plans, then cheapest paid with cited evidence (artificialanalysis.ai / arena.ai / openrouter.ai /
  benchlm.ai when available); refuse any model above **$1 per 1M input OR output tokens** unless
  free or covered by a confirmed plan. Never ask model questions from Coordinator, Keeper Agent or
  other roles; never claim a model change occurred without read-back.

## Boundaries for other roles

* **Leader (`kentaur-leader`, KFlow Mode):** read-only; full read-only inspection plus
  `websearch`/`webfetch`/Desktop built-in `browser`; never spawns subagents. Asks auto vs manual
  session provisioning and owns model policy/approval.
* **Designer (`kentaur-designer`, Designer Mode):** read-only visual/UI planning; no shell, web,
  browser, or target edits. This adapter does not port DSH `designer_preflight` or AI Studio
  screenshot tools; configure AI Studio MCP/UI or report `BLOCKED` honestly.
* **Pentester (`kentaur-pentester`, Cybersecurity Mode):** conditional read-only security review
  for exposed data, secrets, auth/authz, injection, config/dependency/attackability issues; safe
  non-destructive local checks only; may spawn/terminate own `kentaur-pentester` subagents; no
  public internet, code edits, or destructive tests. Findings separate from QA quality.
* **QA/EGM (`kentaur-egm`, Elephant):** EGM memory, direct six-lens critique, final codebase/UI/UX
  judgment; optional Playwright (`mcp__playwright__*`) local-app targets only; spawns fresh-context
  **Tester** (`kentaur-tester`, Goldfish; Playwright + `kentaur_flow_qa_evidence_write` only, no
  code/file/shell/memory/project writes/internet). No public web tools.
* **Researcher (`kentaur-researcher`, Research Mode) and Leader** are the only roles allowed
  `websearch`, `webfetch` and Desktop built-in `browser`. Researcher may spawn same-agent
  `kentaur-researcher` subagents and saves sourced findings via `kentaur_flow_keeper_add`
  `kind: "research"`.
* **Keeper Agent (`kentaur-keeper`, Custodian Mode):** rulebook writes (`ask`) and Keeper records;
  in Custodian Mode mirrors records into project `.kentaur-flow/keeper/*.md`; no cross-session
  rename/model rights.
* **Trainer (`kentaur-trainer`, Teaching Mode):** consumes Keeper records/rules/research/evidence;
  versioned lessons via `kentaur_flow_trainer_lesson_add`/`search`; prompt/skill proposals via
  `kentaur_flow_trainer_proposal_create` + human/OpenCode permission approval
  (`kentaur_flow_trainer_proposal_approve`); never edits source code or acts as Keeper.
