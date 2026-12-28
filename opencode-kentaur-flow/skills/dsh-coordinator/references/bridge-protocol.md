> **OpenCode adapter:** This file documents the OpenCode server plugin's session coordination surface only. DSH-only tools (`session_bridge_harnesses`, `session_bridge_create`, `session_bridge_rename`, `session_bridge_models`, `session_bridge_select_model`, `session_bridge_wait`, `session_bridge_read_tail`, `session_bridge_read_evidence`, `designer_preflight`, `kflow_run_*`, `kentaur_ai_studio_*`, `playwright_target_approve`) are not provided by this adapter; report them unavailable/BLOCKED honestly or coordinate through a DSH Coordinator when available.

# OpenCode session coordination protocol

The OpenCode adapter exposes four bounded session tools plus role/skill/agent definitions. It does not expose session create, rename, model selection, wait, or raw tool-evidence reads.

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

* Available callers for `kentaur_flow_session_send`: all Kentaur primary roles except Tester (Leader, Coordinator, Designer, Deep Scan Editor, Wide Scan Editor, Researcher, QA/EGM, Keeper Agent). Tester is a QA-only subagent that reports back to QA.
* `kentaur_flow_session_send` refuses a self-loop, subagent children, and any mismatch on the optional `expectedTitle`, `expectedAgent`, or `expectedDirectory` guards. There is **no interactive Fix-first / Proceed-once / Stop UI prompt** in this adapter: a mismatch refuses with an error and sends nothing. Callers record the inspected target fields and treat an error as no send.
* `kentaur_flow_session_context` is a bounded, redacted message summary; it does not expose tool-call/tool-result evidence, so never claim the bridge verified tool evidence. Use Coordinator/QA read-only tools and report unavailable verification honestly.
* No wait/cursor tool exists in this adapter. After `kentaur_flow_session_send`, re-read with `kentaur_flow_session_context`/`kentaur_flow_session_inspect` bounded and tell Leader when completion is not yet observable; never fabricate a reply.

## Role-session naming and model governance

* Coordinator names role sessions `(Harness Code) - (Project Code): (Role)` (for example `OPD - KT: QA`) where the host supports it; project code comes from explicit G0 input or workspace `.kentaur-flow.json`. This OpenCode adapter cannot create or rename sessions, so report that limitation instead of claiming a session was created/renamed.
* Only **Leader** (`kentaur-leader`, KFlow Mode) asks the human which model each chat session should use and recommends from the live/provider model list plus capability registry. This adapter cannot list provider models or apply session model changes; report that limit and relay the approved choice to a DSH Coordinator/bridge when available. Never ask the human model questions from Coordinator, Keeper Agent, or other roles; never claim a model change occurred without read-back.

## Boundaries for other roles

* **Designer (Designer Mode, `kentaur-designer`):** read-only visual/UI planning; no shell, web, browser, or target edits. This adapter does not port DSH `designer_preflight` or Kentaur AI Studio screenshot tools; if visual evidence is required without a configured AI Studio MCP/UI, report `BLOCKED` honestly rather than inventing evidence.
* **QA/EGM (EGM Mode, `kentaur-egm`, Elephant):** keeps EGM memory, judges codebase/UI/UX, critiques directly with six EGM lenses, and owns Playwright (optional `mcp__playwright__*`, local app targets only). It may spawn the fresh-context **Tester** (`kentaur-tester`, Goldfish) with a plain user goal only; Tester has Playwright + `kentaur_flow_qa_evidence_write` only, no code/file reading, shell, memory/graph/rulebook access, project writes, or public internet.
* **Researcher (`kentaur-researcher`, Research Mode):** sole internet role allowed `websearch`, `webfetch`, and Desktop built-in `browser`; may spawn same-agent `kentaur-researcher` subagents. Saves sourced findings via `kentaur_flow_keeper_add` `kind: "research"`.
* **Keeper Agent (Custodian Mode preset, `kentaur-keeper`):** owns rulebook writes (OpenCode permission `ask`) and Keeper records; has no cross-session rename/model rights.
* **Editors:** Deep Scan Editor (`kentaur-deep-scan-editor`, Standard Mode) and Wide Scan Editor (`kentaur-wide-scan-editor`, PTC Mode) are the only roles with project edit permission and graph indexing/Keeper write permission; both load their role skill and report verbatim evidence.
* **Internet rule:** every role except Researcher is denied websearch/webfetch/browser by the plugin permission hook. Request research through the session tools/Coordinator.
