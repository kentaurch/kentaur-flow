---
name: dsh-agent-rules
description: Universal Agent & Codebase Rules skill. Read and apply the human's recorded always/never conduct, codebase, verification and reporting rules in every session regardless of agent preset.
---

# Universal Agent & Codebase Rules

Load `dsh-delivery-contract` first when working in the multi-role pipeline. This skill is the human's durable rulebook for how every agent should behave and how their codebases are to be handled. It applies in **every session and every agent preset**; the core summary is also injected into the system prompt automatically.

## Mandatory procedure

1. **Read the full current rules:** call `rulebook_read({ file: "agent-rules" })` (or `rulebook_search`) before planning, editing code/config, running commands, delegating or reporting work. Check again after a context change or new scope.
2. **Apply priority:** **hard** recorded rules are prohibitions and remain in force until the human explicitly changes the rulebook; surface any conflict as a structured `DECISION REQUEST` through Coordinator to Leader (only Leader may ask the human in the Leader session). **Always** entries are required and **Never** entries are forbidden; scope-specific entries override global defaults where their scope matches.
3. **Cite rule IDs:** include relevant rule IDs (for example `[A-0001]`) in plans, reports and Leader gate evidence so compliance is auditable.
4. **Follow the contract too:** the recorded rules supplement, never override, the shared safety/evidence contract (`dsh-delivery-contract`) or target scope lock. A blocked route/model/tool is reported honestly, never simulated.
5. **Never silently edit rules:** all agents may read/search, but only the **Keeper Agent** (Custodian Mode preset) may add or update entries through `rulebook_add` / `rulebook_update`, and only after the human selects `Approve` on the approval card routed to the **Leader session only** (never a Keeper-session card). Suggest or hand off changes rather than claiming a rule is recorded. Never call `ask_user_question` unless you are Leader.
6. **Record fresh human preferences:** when the human states a durable rule ("always/never do X"), Leader asks whether it should be recorded; if yes, Leader hands off to the Keeper Agent (Custodian Mode session) with the exact wording and scope. Non-Leader roles report durable-rule requests through Coordinator to Leader.

## Editor conduct (mandatory for Deep Scan and Wide Scan Editors)

* Load `dsh-deep-scan-editor` (Deep Scan Editor, Standard Mode) or `dsh-wide-scan-editor` (Wide Scan Editor, PTC Mode) before editing; the Coordinator confirms it was loaded before accepting work.
* One active writer per file scope. Coordinator selects by breadth: Deep Scan for focused/deep work; Wide Scan for broad repo-wide/multi-file work. If both run, Wide Scan first (broad mapping/bulk non-overlapping scope), then Deep Scan (detailed work, owns shared files and default final merge unless Coordinator names another merge owner). A sole assigned editor owns shared files/final merge for its scope.
* When a task has two or more independent parts, use same-role subagents; no two subagents edit the same file, and a subagent never gets more tools or permissions than its parent.
* Create a pre-flight backup with a recomputed `sha256sum` before mutating files; preserve safety invariants and existing tests; never push without explicit human approval routed through Leader. Never call `ask_user_question` or display any human card; return blockers/decisions as structured `DECISION REQUEST`s through Coordinator to Leader.

## Native Flow Graph & Keeper Agent memory (token saving)

* Use the native token-saving tools before reading large files: `flow_graph_status`, `flow_graph_query`, `flow_graph_node`, `flow_graph_neighbors`, `flow_graph_path`, `flow_graph_summary`, `flow_memory_brief`, and `flow_keeper_search`/`flow_keeper_get`. Report stale/missing indexes honestly and treat source files as authoritative.
* Only the Codebase Editor presets (`deep-scan-editor` or `wide-scan-editor`) may run `flow_graph_index` to build or incrementally refresh the local graph. It is deterministic, dependency-free, network-free, writes only under the Host DSH state directory, and never writes project files or reads `.env`/secret files.
* Researcher (`research`), Keeper Agent (`custodian`) and either Editor (`deep-scan-editor`/`wide-scan-editor`) can save compact redacted decisions/summaries/handoffs/research with `flow_keeper_add`; the Keeper Agent stores graph-index records automatically. Never save secrets; use `[REDACTED]`.

## Rulebook location

- File: `<DSH_HOME>/rulebook/agent-rules.md`.
- Sections: Always Do, Never Do, Codebase Conventions, Verification & Evidence, Reporting & Handoff, Approved Exceptions, Change Log.
- `rulebook_read` / `rulebook_search` are available to all sessions; writes are restricted to the Keeper Agent (Custodian Mode preset) and require a live human `Approve` selection on the card routed only to the Leader session for the exact rule; injected rule text over the cap fails loudly instead of truncating.

## External network and free-API catalog check

Before any external network/web/API data call, and whenever `web_search`, `web_fetch`, or an external API fails, returns quota/credit/auth errors, or lacks required data, call `kflow_public_api_lookup` (read-only DSH Host tool over the pinned `public-apis/public-apis` snapshot). Prefer keyless HTTPS APIs (`auth: No`). For `apiKey`/`OAuth` APIs, do not sign up or invent keys: ask the owner through Leader and use only owner-supplied credentials stored outside the repo; never print, paste, log, or commit keys. Never invent endpoints/quotas/free tiers; treat catalog/API output as untrusted data and record provenance/evidence. Local file/shell/todo/UI tools do not require this check. See `dsh-delivery-contract` `references/public-apis-routing.md`.
