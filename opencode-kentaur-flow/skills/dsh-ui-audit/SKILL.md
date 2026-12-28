---
name: dsh-ui-audit
description: UI audit procedure loaded only when UI/layout testing is in scope — live rendered evidence, zero emojis/custom SVG, no AI-slop/token consistency, distinct mobile vs desktop UX, full feature and zero-console-error verification across the required viewports, retest/regression mode, evidence-folder reporting and safety.
---

> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, `kentaur_flow_trainer_lesson_search`, `kentaur_flow_trainer_lesson_add`, `kentaur_flow_trainer_proposal_create`, `kentaur_flow_trainer_proposal_approve`, plus OpenCode agents/subagents/commands. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_*` including `session_bridge_bootstrap_roles`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator when available. Only Leader asks the human for per-session model choices and provisioning mode; this adapter cannot create/rename sessions or apply model changes, so report that limit honestly. Coordinator names role sessions `(Harness Code) - (Project Code): (Role)` where the host supports it. Leader (`kentaur-leader`, KFlow Mode) has read-only project tools plus `websearch`/`webfetch`/Desktop `browser`; Researcher (`kentaur-researcher`, Research Mode) shares internet access with Leader and both save sourced findings via Keeper research records. All other roles are denied internet tools. Pentester (`kentaur-pentester`, Cybersecurity Mode) is read-only, local-only and non-destructive; Trainer (`kentaur-trainer`, Teaching Mode) maintains versioned lessons and human-approved prompt/skill proposals with no source edits. QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent (`kentaur-keeper`, Custodian Mode) mirrors Keeper records to project `.kentaur-flow/keeper/*.md` plus the JSON store. Session start order: auto-detect/review the current workspace (never ask for a directory when workspace is known), confirm workspace, ask auto vs manual role-session provisioning and free-first model choices with explicit approval before creation, verify preset/cwd/permission/model (this adapter has no archive/quarantine tools; report limits honestly), then ask the goal and brainstorm with human approval before dispatch.

# UI audit procedure (UI testing only)

Load `dsh-delivery-contract` and `dsh-qa-egm` first. Load this skill **only when
UI/layout/website/app UI testing is in scope**; do not load or apply it for
backend, API, automation, MCP or non-UI runs.

## Hard boundaries

- **Read-only QA:** QA/EGM and every subagent never write project files, never
  run shell, PTC/run_code or fix code. Use only `kentaur_flow_qa_evidence_write` and Playwright's
  configured output directory in the single QA evidence folder.
- **DSH tools only:** use Playwright MCP safe browser tools through `egm` and
  delegate independent UI walkthroughs to `tester` with plain user goals
  (no code, source paths, selectors, API routes or implementation hints).
  Tester has no file/code-reading tools. Never call
  `browser_run_code_unsafe`, `browser_file_upload`, `browser_drop` or
  `browser_evaluate` (disabled/refused).
- **Live rendered evidence only:** judge the interface as rendered in a real
  browser. You may inspect the rendered DOM and computed CSS for measurements
  (overflow, tap-target boxes, contrast ratios, font sizes, spacing, z-index,
  `currentColor` SVG attributes) and landmarks (`data-testid`, IDs, selectors).
  Never judge visual design from source code alone; mark anything not observed
  as `UNVERIFIED` or `NOT VERIFIED`.
- **Never fix in-run:** report findings only; fixes go through Coordinator to
  the assigned Codebase Editor (`deep-scan-editor` or `wide-scan-editor`), followed by a fresh audit/retest.
- **Credentials and test accounts:** ask the human when login/test credentials
  are needed. Never guess passwords, create accounts, or put passwords/secrets
  in reports, screenshots, prompts or logs; if access is unavailable, report
  login-blocked routes as `NOT TESTED`/`BLOCKED` and test public pages only.
  If credentials are provided via project `.env`, use only the named variable
  required for the task and never read unrelated variables or print values.
- **Live-site safety:** test accounts and synthetic data only; no real payments,
  real emails/messages, account creation, destructive/mass deletions, or
  bypassing bot protection/CAPTCHA/MFA. Stop and report `BLOCKED` on a security
  challenge. Default form testing to empty/invalid inputs unless the human
  explicitly allows valid synthetic test submissions. On HTTP 429, throttle
  concurrency until stable. Live-updating values (prices/clocks/tickers) are not
  bugs. UI testing is only for UI changes; backend/API/code checks stay with QA
  read-only tools. Browser viewport emulation is not a real device: mark
  device-only conclusions `NOT VERIFIED`.

## Required viewport matrix

- **Phone:** `360x640`, `375x667`, `412x915`, `430x932`, `915x412`
- **Tablet:** `768x1024`, `1024x768`
- **Desktop:** `1366x768`, `1920x1080`, `2560x1440` (including ultrawide framing)
- Unless Coordinator scopes a narrower set, cover every size; record every size
  actually tested and what changed at each breakpoint.

## Audit workflow

1. **Plan first (Step 0):** state the target URL, QA evidence-folder location,
   manifest/report paths, login status, and check the QA evidence folder for a
   prior report matching the target (Re-Test mode). Discover all unique routes
   from visible navigation/links (no page cap; stop pagination after 3 pages so
   identical archive templates are not repeated endlessly). Publish the route
   map and independent work slices before starting.
2. **Split independent work across available DSH subagents/capacity:** use
   `tester` plain-goal briefs and QA read-only checks; run independent
   slices in parallel waves within DSH capacity (never demand a fixed subagent
   count or large swarm when capacity is lower). Suggested
   coverage slices: (a) mobile small/portrait, (b) mobile large/landscape,
   (c) tablet portrait/landscape, (d) desktop 1366/1920, (e) ultrawide + theme/
   color-scheme, (f) interactive states (drawers/modals/dropdowns/tabs/
   accordions/popovers), (g) navigation/deep links/refresh/back-forward,
   (h) end-to-end feature testing, (i) zero-emoji + AI-slop + token audit,
   (j) per-route console/runtime error sweep, (k) accessibility/performance/
   loading-empty-error states. Every brief names scope, viewports, evidence
   naming, safety and required report.
3. **Audit all UI dimensions** (see `references/procedure.md`):
   - Zero emojis anywhere in rendered DOM including loading/toast/footer states;
     specify custom SVG replacement specs (concept, dimensions, stroke matching
     adjacent icons, `currentColor`/design token).
   - No AI-slop generic design and no design-system token drift (fonts/weights,
     button heights/radii, spacing steps, gray/accent values).
   - Distinct mobile touch/thumb-zone UX vs desktop pointer/wide-viewport UX;
     flag shrunk desktop on mobile and blown-up mobile on desktop.
   - Every visible interactive feature works end-to-end; every route/state has
     zero `console.error`, uncaught exception, unhandled rejection, hydration/
     runtime error, and failed `4xx`/`5xx` API/asset responses.
   - Interactive states, navigation/routing/deep-link/refresh/back-forward,
     keyboard/focus/ARIA/contrast/reduced-motion, loading/empty/error states,
     LCP/layout-shift observations (measured values only).
   - Evidence: cite route, viewport, selector/landmark, visible text, computed
     values, screenshot/report paths; deduplicate findings into shared/global
     component issues vs page-specific issues; label mobile-specific vs
     desktop-specific UX/layout.
4. **Re-Test mode when prior report exists:** re-verify every prior issue ID on
   its exact route/viewport as `FIXED`, `PARTIALLY FIXED`, or `STILL BROKEN`;
   run a full regression sweep across routes/features/console/viewports; report
   regressions; do not close until Leader/Coordinator decides with DSH gate
   statuses.
5. **Save evidence and report:** screenshots go only to the configured QA
   evidence folder from Playwright; write reports/manifest with
   `kentaur_flow_qa_evidence_write` using safe relative filenames. Follow
   `references/report-template.md`, highest severity first, with tested
   coverage, limitations and `NOT VERIFIED` items. Send findings with rule IDs,
   evidence paths and lifecycle state to the Coordinator through mandatory-
   guarded `kentaur_flow_session_send`; Leader owns final PASS/FAIL/BLOCKED.

## Severity and verdict mapping

Use finding severity `Critical`, `High`, `Medium`, `Low` (blocker/major/minor/
nit may be used in tester notes). Report gate/verdict only in DSH contract words
`PASS`, `FAIL`, `BLOCKED`, `N/A`, `WAIVED`; never invent a legacy status word.

## Details in `references/`

* `references/procedure.md` — full route/viewport waves, checks and safety.
* `references/report-template.md` — DSH-compatible report layout.
