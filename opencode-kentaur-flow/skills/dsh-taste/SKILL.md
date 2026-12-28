---
name: dsh-taste
description: Universal UI/UX/website/app design and layout Taste rulebook. Read and apply before any UI, UX, design, layout, website or app presentation planning, review or implementation in any role/preset.
---

> **OpenCode adapter:** Native ported tools use the `kentaur_flow_*` prefix. DSH-only tools such as `evaluator_run_*`, `designer_preflight`, `session_bridge_wait`, `session_bridge_read_evidence` and `playwright_target_approve` are not provided by this server adapter; use OpenCode permissions, agents and `subagent`, and report unavailable checks honestly. EGM/QA critiques directly with `kentaur-egm` (no hidden reviewer subagent). Only Internet Mode (`internet-mode`, role Researcher) may use `websearch`, `webfetch` and the OpenCode Desktop built-in `browser`; other agents coordinate with Internet Mode via `kentaur_flow_session_send`. Optional Playwright MCP (`mcp__playwright__*`, local app targets only) is available to `kentaur-egm` when configured.

# Universal Taste — UI/UX/Website/App Design & Layout

Load `dsh-delivery-contract` first when working in the multi-role pipeline. This skill is the human's curated record of **what they do not want** and what they prefer for visual/interaction craft. It applies in **every session and every agent preset**; the compact rulebook is also injected into the system prompt automatically.

## Mandatory procedure

1. **Read the full current rules:** call `kentaur_flow_rulebook_read({ file: "taste" })` (or search with `kentaur_flow_rulebook_search`) before brainstorming, proposing, designing, reviewing or implementing any website/app UI, UX, layout, styling, responsive behavior, visual hierarchy or interaction. Do not rely only on the summary injected in the prompt when the task depends on specific rules.
2. **Apply hard rules first:** entries marked **hard** are prohibitions. Never violate them. Entries marked **preference** are defaults; if a task genuinely requires an exception, ask the human first and record the approved exception in the report/ledger.
3. **Cite what you used:** in Artist/Reviewer/Coordinator/QA outputs cite the relevant rule IDs (for example `[T-0001]`) and explain how the result complies. A UI gate without this check is incomplete.
4. **Scope discipline:** if a rule's scope does not cover the current project, say so rather than applying it blindly. Follow any more specific per-project rule recorded with a matching scope.
5. **Never invent or silently edit taste:** you may propose a new rule or update in chat, but only **Custodian Mode** may write the rulebook (`kentaur_flow_rulebook_add` / `kentaur_flow_rulebook_update`), and each write requires the human's exact `Approve` selection in the tool's UI prompt showing the exact rule line. For a new preference or dislike, tell the human or hand off to Custodian Mode; do not claim it was recorded unless the tool succeeded.
6. **Artist (Designer Mode) hard path:** UI work also requires `designer_preflight`, `kentaur_ai_studio_targets`, `kentaur_ai_studio_screenshot` and `read_image`; no alternative browser/curl fallback is allowed. If AI Studio or a preview target is unavailable, report `BLOCKED`, not a fabricated visual check. Clicked states (menus, popups, errors) are captured by QA through the Coordinator, never by Artist using a browser.
7. **Blocked rule:** if a hard rule conflicts with an explicit new human instruction, surface the rule ID and ask the human whether to (a) follow the rule, (b) grant a one-time exception, or (c) update the rulebook through Custodian Mode.

## Rulebook location

- File: `<DSH_HOME>/rulebook/taste.md`.
- Sections cover Never Do, Avoid, Prefer, Website/App Layout, UI Components/Interaction, Copy/Visual/Accessibility, Approved Exceptions, Change Log.
- `kentaur_flow_rulebook_read` / `kentaur_flow_rulebook_search` are read-only and available to every session. `kentaur_flow_rulebook_add` / `kentaur_flow_rulebook_update` are Custodian Mode only, require a live human `Approve` selection for the exact proposed rule, and fail loudly if injected rule text would exceed the cap.
