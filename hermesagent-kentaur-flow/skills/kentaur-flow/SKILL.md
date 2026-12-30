---
name: kentaur-flow
description: Kentaur Flow entry skill for Hermes Agent (HMA) — load the canonical role skills, respect read-only/role boundaries, and use the shared MCP bridge for Flow Graph, Keeper and rulebook tools.
---

# Kentaur Flow on Hermes Agent (`HMA`)

This package installs the canonical Kentaur Flow skills (`dsh-delivery-contract`, `dsh-leader`,
`dsh-coordinator`, `dsh-designer`, `dsh-deep-scan-editor`, `dsh-wide-scan-editor`,
`dsh-qa-egm`, `dsh-researcher`, `dsh-keeper`, `dsh-pentester`, `dsh-trainer`, `dsh-tester`,
`dsh-agent-rules`, `dsh-taste`, `dsh-ui-audit`) into the harness skill directory.

## Session start order

1. Automatically use the configured/active workspace (never ask for a directory when the workspace is known); review it read-only and show a concise summary with one workspace confirmation.
2. Canonicalize the Leader session title to `(Harness Code) - (Project Code): Leader` where session rename APIs exist, then ask auto vs manual role-session provisioning. Leader selects only owner-approved eastern/open-weight allowlisted task-fit models automatically with cited benchmark/provider-doc evidence and tier/budget/price checks (`opencode-go` `beam-contributor`, `iceman-contributor-free`, `deepseek-v4.1-flash`, `hy4-flash`; stale aliases excluded; western commercial vendors banned by default; `opencode-zen-free` excluded; other routes require Leader hard-task triple approval; no human allowlisted-model-choice question). Free-first; free normal/hard score >=75/85; normal >= $100 remaining per-model budget, hard-only $60-$99, < $60/unknown/stale/over-cap blocked; caps normal $0.50/$1, hard $2/$5 per 1M, $1/task; discounts rank eligible only. One batch approval card approves creating/renaming role sessions only; allowlisted models automatic/audited where Host tooling exists. Western/non-allowlisted hard-task BYOK needs Leader only + `taskTier: hard` + `taskId` + known prices + >= $60 budget, three fresh UI cards exact `Approve` (any abort fails closed), single-use 30-min grant in `model-approval-ledger.json` audited in `model-approval-audit.jsonl`; budgets `model-budget-ledger.json`; discovery `model-discovery-proposals.json`; Host `llm/stream` guard; Coordinator cannot request/approve exceptions. Role sessions must be created inside the resolved workspace (auto-created if missing, never Ungrouped) where host APIs exist.
3. Verify each role session's preset/cwd/permission/model/title and workspace membership before use. If this harness package lacks live workspace grouping, session archive/quarantine, title or audit-ledger tools, report the limitation honestly and do not use invalid or ungrouped sessions.
4. Only after setup is verified, Leader asks the human for the goal/task and brainstorms scan-informed options with recommendations and trade-offs before G0/coordinator dispatch. Only Leader may call `ask_user_question` or display any human question/approval card; non-Leader roles return structured `DECISION REQUEST`s through Coordinator to Leader (never ask the human directly). Playwright target approval is Leader-only direct approval via DSH `playwright_target_approve` when available; otherwise QA records UI/smoke checks `BLOCKED`.

## Non-negotiables

* Leader (`kflow`) and Researcher (`research`) are the only roles allowed public internet tools;
  all other roles must request research through the coordinator/session bridge.
* Only the two Codebase Editor roles edit project code. Keeper Agent (`custodian`) writes only the
  rulebook, Keeper store and `<workspace>/.kentaur-flow/keeper/*.md`; Trainer (`teaching`) writes
  only the versioned training store; Pentester (`cybersecurity`) is read-only and performs safe
  non-destructive local security checks only.
* Read-only roles must never edit code, git state or services. Leader never edits code; QA/Tester
  write only QA evidence. Secrets are redacted as `[REDACTED]`.
* Only Leader (`kflow`) may ask the human or show any human question/approval card; every other
  role routes a structured `DECISION REQUEST` through Coordinator to Leader. Tiered default-deny: auto only eastern/open-weight `opencode-go/beam-contributor`, `iceman-contributor-free`, `deepseek-v4.1-flash` and `hy4-flash`; western commercial vendors banned by default; `opencode-zen-free` excluded; non-allowlisted/western needs Leader hard-task triple approval (`taskTier: hard` + `taskId` + known prices + >= $60 budget; Coordinator cannot request/approve). Free-first; free normal/hard score >=75/85; normal >= $100 remaining budget, hard-only $60-$99, < $60/unknown/stale/over-cap blocked; caps normal $0.5/$1, hard $2/$5 per 1M, $1/task; discounts rank eligible only. Coordinator/Orchestrator and Leader apply allowlisted tiered changes where Host tools exist with cited evidence; budgets in `model-budget-ledger.json`; discovery proposals in `model-discovery-proposals.json`. This portable package cannot select models; report that limit honestly.
* Use the shared MCP tools `kentaur_flow_graph_*`, `kentaur_flow_memory_brief`,
  `kentaur_flow_keeper_*`, `kentaur_flow_rulebook_*` for compact context. Set
  `KENTAUR_FLOW_ROLE` to the active role preset so write tools enforce role boundaries.
* Live session control is not provided by this harness package unless its capability registry
  entry reports a live adapter; report limits honestly and mark unverified behavior `NOT VERIFIED`.
