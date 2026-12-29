---
name: dsh-taste
description: Universal UI/UX/website/app design and layout Taste rulebook. Read and apply before any UI, UX, design, layout, website or app presentation planning, review or implementation in any role/preset.
---

# Universal Taste — UI/UX/Website/App Design & Layout

Load `dsh-delivery-contract` first when working in the multi-role pipeline. This skill is the human's curated record of **what they do not want** and what they prefer for visual/interaction craft. It applies in **every session and every agent preset**; the compact rulebook is also injected into the system prompt automatically.

## Mandatory procedure

1. **Read the full current rules:** call `rulebook_read({ file: "taste" })` (or search with `rulebook_search`) before brainstorming, proposing, designing, reviewing or implementing any website/app UI, UX, layout, styling, responsive behavior, visual hierarchy or interaction. Do not rely only on the summary injected in the prompt when the task depends on specific rules.
2. **Apply hard rules first:** entries marked **hard** are prohibitions. Never violate them. Entries marked **preference** are defaults; if a task genuinely requires an exception, return a structured `DECISION REQUEST` through Coordinator to Leader first (human-only exceptions are escalated only in the Leader session) and record the approved exception in the report/ledger.
3. **Cite what you used:** in Designer/Leader/Coordinator/QA outputs cite the relevant rule IDs (for example `[T-0001]`) and explain how the result complies. A UI gate without this check is incomplete.
4. **Scope discipline:** if a rule's scope does not cover the current project, say so rather than applying it blindly. Follow any more specific per-project rule recorded with a matching scope.
5. **Never invent or silently edit taste:** you may propose a new rule or update in chat, but only the **Keeper Agent** (Custodian Mode preset) may write the rulebook (`rulebook_add` / `rulebook_update`), and each write requires the human's exact `Approve` selection on the approval card routed only to the Leader session (never a Keeper-session card) showing the exact rule line. For a new preference or dislike, report it through Coordinator to Leader, who hands off to the Keeper Agent (Custodian Mode session); do not claim it was recorded unless the tool succeeded.
6. **Designer (Designer Mode) hard path:** UI work also requires `designer_preflight`, `kentaur_ai_studio_targets`, `kentaur_ai_studio_screenshot` and `read_image`; no alternative browser/curl fallback is allowed. If AI Studio or a preview target is unavailable, report `BLOCKED`, not a fabricated visual check. Clicked states (menus, popups, errors) are captured by QA through the Coordinator, never by Designer using a browser.
7. **Blocked rule:** if a hard rule conflicts with an explicit new human instruction, surface the rule ID as a structured `DECISION REQUEST` through Coordinator to Leader, who decides or asks the human in the Leader session whether to (a) follow the rule, (b) grant a one-time exception, or (c) update the rulebook through the Keeper Agent (Custodian Mode session).

## Rulebook location

- File: `<DSH_HOME>/rulebook/taste.md`.
- Sections cover Never Do, Avoid, Prefer, Website/App Layout, UI Components/Interaction, Copy/Visual/Accessibility, Approved Exceptions, Change Log.
- `rulebook_read` / `rulebook_search` are read-only and available to every session. `rulebook_add` / `rulebook_update` are Keeper Agent (Custodian Mode preset) only, require a live human `Approve` selection on the card routed only to the Leader session for the exact proposed rule, and fail loudly if injected rule text would exceed the cap.
