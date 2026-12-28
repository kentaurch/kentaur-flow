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
2. Canonicalize the Leader session title to `(Harness Code) - (Project Code): Leader` where session rename APIs exist, then ask auto vs manual role-session provisioning. For automatic mode ask model/provider choices (free first after quality review, then owner-confirmed subscription/token plans, then cheapest paid within the $1/1M input-or-output cap with cited evidence) and require explicit human approval before creating/renaming sessions. Role sessions must be created inside the resolved workspace (auto-created if missing, never Ungrouped) where host APIs exist.
3. Verify each role session's preset/cwd/permission/model/title and workspace membership before use. If this harness package lacks live workspace grouping, session archive/quarantine, title or audit-ledger tools, report the limitation honestly and do not use invalid or ungrouped sessions.
4. Only after setup is verified, ask the human for the goal/task and brainstorm scan-informed options with recommendations and trade-offs before G0/coordinator dispatch.

## Non-negotiables

* Leader (`kflow`) and Researcher (`research`) are the only roles allowed public internet tools;
  all other roles must request research through the coordinator/session bridge.
* Only the two Codebase Editor roles edit project code. Keeper Agent (`custodian`) writes only the
  rulebook, Keeper store and `<workspace>/.kentaur-flow/keeper/*.md`; Trainer (`teaching`) writes
  only the versioned training store; Pentester (`cybersecurity`) is read-only and performs safe
  non-destructive local security checks only.
* Read-only roles must never edit code, git state or services. Leader never edits code; QA/Tester
  write only QA evidence. Secrets are redacted as `[REDACTED]`.
* Use the shared MCP tools `kentaur_flow_graph_*`, `kentaur_flow_memory_brief`,
  `kentaur_flow_keeper_*`, `kentaur_flow_rulebook_*` for compact context. Set
  `KENTAUR_FLOW_ROLE` to the active role preset so write tools enforce role boundaries.
* Live session control is not provided by this harness package unless its capability registry
  entry reports a live adapter; report limits honestly and mark unverified behavior `NOT VERIFIED`.
