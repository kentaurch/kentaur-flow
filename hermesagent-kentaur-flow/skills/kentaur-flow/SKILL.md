---
name: kentaur-flow
description: Kentaur Flow entry skill for Hermes Agent (HMA) — load the canonical role skills, respect read-only/role boundaries, and use the shared MCP bridge for Flow Graph, Keeper and rulebook tools.
---

# Kentaur Flow on Hermes Agent (`HMA`)

This package installs the canonical Kentaur Flow skills (`dsh-delivery-contract`, `dsh-leader`,
`dsh-coordinator`, `dsh-designer`, `dsh-deep-scan-editor`, `dsh-wide-scan-editor`,
`dsh-qa-egm`, `dsh-researcher`, `dsh-keeper`, `dsh-pentester`, `dsh-trainer`, `dsh-tester`,
`dsh-agent-rules`, `dsh-taste`, `dsh-ui-audit`) into the harness skill directory.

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
