> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, `kentaur_flow_trainer_lesson_search`, `kentaur_flow_trainer_lesson_add`, `kentaur_flow_trainer_proposal_create`, `kentaur_flow_trainer_proposal_approve`, plus OpenCode agents/subagents/commands. Only Leader (`kentaur-leader`, KFlow Mode) may call `question`/`ask_user_question` or display any human question/approval card; every other agent denies those tools and must return a structured `DECISION REQUEST` (context, exact question, options with `[RECOMMENDED]`, recommendation/why, evidence/rule IDs, impact) through Coordinator to Leader. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_*` including `session_bridge_bootstrap_roles`/`session_bridge_select_model`/`session_bridge_verify_roles`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator/bridge when available. This adapter cannot create/rename/workgroup/archive/quarantine sessions, select models, route Leader-session approval cards, or provide Playwright target approval. Model policy when coordinated through the DSH bridge: tiered default-deny for every role/subagent/default/harness route. Auto allowlist only eastern/open-weight `opencode-go/beam-contributor`, `iceman-contributor-free` (free/$0), `deepseek-v4.1-flash` ($0.15/$0.60 per 1M) and `hy4-flash` ($0.07/$0.281 per 1M); stale aliases excluded. Western commercial vendors (Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT/GPT, Microsoft, Mistral, xAI, Meta/Llama, Amazon, Cohere) are banned by default; `opencode-zen-free` excluded; non-allowlisted/western routes require Leader hard-task triple approval. Free-first; free normal/hard need benchmark score >=75/85; normal >= $100 remaining per-model budget, $60-$99 hard-only, < $60/unknown/stale/over-cap/unknown-price blocked; caps normal $0.50/$1, hard $2/$5 per 1M, $1/task; discounts rank eligible only. Coordinator/Orchestrator and Leader may apply allowlisted tiered changes with rationale/cited evidence; Coordinator cannot request/approve exceptions. Non-allowlisted/western hard-task BYOK exceptions require Leader only + `taskTier: hard` + taskId + known prices + >= $60 budget, three fresh UI cards exact `Approve` (any abort fails closed), single-use 30-min grant in `<DSH_HOME>/kflow-runs/model-approval-ledger.json` audited in `model-approval-audit.jsonl`, and Host `llm/stream` guard; allowlisted changes audit to `model-routing-audit.jsonl` + `model-routing-evidence.json`, budgets `model-budget-ledger.json`, discovery `model-discovery-proposals.json`. Leader selects allowlisted tiered models automatically; one batch approval card approves session creation only. Playwright target approval is Leader-only direct via DSH for the QA/Tester session (no human card); denied/unavailable -> QA records UI/smoke `BLOCKED`. Prefer a DSH Coordinator for those actions. Leader (`kentaur-leader`, KFlow Mode) has read-only project tools plus `websearch`/`webfetch`/Desktop `browser`; Researcher (`kentaur-researcher`, Research Mode) shares internet access with Leader and both save sourced findings via Keeper research records. All other roles are denied internet tools. Pentester (`kentaur-pentester`, Cybersecurity Mode) is read-only, local-only and non-destructive; Trainer (`kentaur-trainer`, Teaching Mode) maintains versioned lessons and proposals (Leader-session approval requires DSH Host routing; local OpenCode permission prompt is not Leader-session approval). QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent (`kentaur-keeper`, Custodian Mode) mirrors Keeper records to project `.kentaur-flow/keeper/*.md` plus the JSON store; rulebook approval requires DSH Leader-session routing where available. Session start order: auto-detect/review the current workspace (never ask for a directory when workspace is known), confirm workspace, ask auto vs manual role-session provisioning, select allowlisted eastern/open-weight models automatically with tier/budget/price checks and cited evidence (no human model-choice card; non-allowlisted/western hard-task exceptions are Leader-only x3 fresh UI approval), verify preset/cwd/permission/model/title (this adapter has no archive/quarantine/model tools; report limits honestly), then ask the goal and brainstorm with human approval before dispatch.

# Detailed UI audit procedure

Adapted from the legacy UI audit material for DSH tools (`egm`, safe Playwright
MCP browser tools, restricted `tester` subagents, `kentaur_flow_qa_evidence_write`, one
QA evidence folder). Loaded only when UI testing is in scope.

## Step 0 — Plan and evidence set-up

1. State the target URL, the QA evidence folder usage, report/manifest relative
   paths (written only with `kentaur_flow_qa_evidence_write`), and login status.
2. Check existing reports in the QA evidence folder for the same target URL. If
   found, enter **Re-Test + Regression mode** (see below).
3. Test-account handling: never ask the human directly; if login/test accounts are
   required, return a structured `DECISION REQUEST` through Coordinator to Leader, who
   decides or asks the human in the Leader session. Use only test accounts/synthetic data; never guess or create accounts. Never place
   passwords or secrets in reports, screenshots, prompts or logs; ensure login
   screenshots show no visible password. If credentials are supplied through
   project `.env`, use only the specific named variable required for this task
   and never read unrelated variables or print values. If login access is
   unavailable, mark login-blocked routes `NOT TESTED`/`BLOCKED` after testing
   public pages.
4. Discover all unique routes from visible navigation, links, buttons,
   breadcrumbs, sidebars, footers and internal CTAs. No fixed page cap; stop
   archive pagination after 3 pages. Publish the route map.
5. Plan independent slices/waves for existing DSH capacity (no fixed subagent
   minimum). Use `tester` plain-goal briefs for independent UI walkthroughs
   and QA read-only checks for supporting evidence; run independent slices in
   parallel where capacity allows, otherwise in small sequential waves. No two
   subagents edit files (QA/testers never edit project files).

Suggested wave coverage:

| Wave | Slice | Viewports / focus |
|---|---|---|
| 1 | Mobile small & portrait | 360x640, 375x667: touch/thumb-zone reach, 44x44px tap targets, single-column stacking, text/number overflow |
| 1 | Mobile large & landscape | 412x915, 430x932, 915x412: drawers/tab bars, sticky header/footer height, modal/form fit |
| 1 | Tablet portrait & landscape | 768x1024, 1024x768: breakpoint handoffs, grid wrapping, nav transitions |
| 1 | Desktop base & HD | 1366x768, 1920x1080: persistent header/sidebar, hierarchy, multi-column balance, keyboard/hover, density |
| 2 | Ultrawide & themes | 2560x1440: container framing, whitespace; light/dark/color scheme across mobile and desktop where supported; `currentColor` SVG adaptation |
| 2 | Interactive states | Drawers, modals, slide-over sheets, dropdowns, popovers, tabs, accordions, toasts, hover/focus/disabled/loading/empty/error |
| 2 | Navigation/routing | Every link, menu, breadcrumb, CTA: destination URL, deep link, hard refresh, back/forward history, SPA state |
| 2 | End-to-end features | Every search, filter, sort, pagination, toggle, calculator/widget, chart, copy/export/share, form validation |
| 3 | Zero-emoji / AI-slop / tokens | DOM emoji scan + custom SVG replacement specs; generic-pattern and token-drift audit across all routes/states |
| 3 | Console/runtime sweep | Every route + key interactions on mobile 375x667 and desktop 1920x1080; console errors, exceptions, rejections, hydration/runtime errors, failed 4xx/5xx requests |
| 3 | Accessibility/performance/states | Keyboard tab order/focus, ARIA/names/semantics, contrast ratios, reduced motion, measured LCP/layout-shift values, loading/empty/error states |

## Audit dimensions

### 1. Zero emojis in rendered UI

Scan every rendered DOM node and open interactive state on every route for
emojis — headings, buttons, badges, cards, nav, tabs, dropdowns, modals,
alerts, toasts, loading/empty states, footers. Flag each with route, exact
emoji, visible context, selector/landmark, and propose a **custom SVG spec**:
semantic concept, dimensions (e.g. 20x20px), stroke weight matching adjacent
icons, and color inheritance (`currentColor` or CSS token).

### 2. No AI-slop generic design

First understand the intended brand/identity from the product, content and
audience; a deliberate consistent brand choice is not slop. Look for and report
with exact evidence (element/section, visible text, computed CSS values,
pattern matched):

- purposeless purple/blue gradients, glow, glass/blur effects
- default/overused fonts with weak typographic hierarchy
- unchanged component-library defaults
- cookie-cutter centered hero, three identical feature cards, generic CTA band
- identical icon+title+text grids / stock icons or any emojis
- generic marketing copy that says nothing specific
- stock/placeholder imagery or placeholder content (lorem ipsum, fake names,
  stats, logos)
- no distinct identity (palette/type/imagery could belong to any product)
- uniform spacing with no rhythm, everything centered, low-contrast gray text
- design-system token drift: conflicting font sizes/weights, mismatched button
  heights/radii, inconsistent spacing steps, uncoordinated grays/accents

### 3. Distinct mobile vs desktop perspectives

- **Mobile touch lens:** intentional mobile navigation (bottom tabs, clean
  slide-out drawer, thumb-reachable primary actions) rather than shrunk desktop
  top bars/tiny hover menus; single-column stacking; tap targets >= 44x44px;
  sticky header/footer clearance in portrait and landscape; scroll rhythm. A
  desktop layout merely squeezed onto a phone is a mobile-specific defect.
- **Desktop pointer/wide lens:** persistent top header or structured sidebar,
  clear hierarchy, keyboard/hover affordances, purposeful multi-column grid,
  whitespace/density balance, intentional framing at 1366x768, 1920x1080 and
  2560x1440. A blown-up mobile layout with wasted horizontal space is a
  desktop-specific defect.

### 4. Feature verification and zero console errors

- Operate every functional feature on every page: search bars, filters,
  sorting, pagination, tabs, toggles, calculators/widgets, charts, drawers,
  modals, copy/export/share, theme switchers, form validation. Confirm expected
  real-world behavior. Broken, unresponsive, stuck or misleading behavior is a
  Critical/High functional finding.
- Monitor browser console on every route and after interactions on mobile and
  desktop. Capture every `console.error`, uncaught exception, unhandled promise
  rejection, hydration/runtime error, and failed API/asset request (4xx/5xx),
  with exact message/clue, route/action and viewport.

### 5. Live rendered evidence and interaction states

Inspect rendered DOM and computed CSS for exact values (overflow, tap-target
boxes, contrast, font sizes, spacing, z-index, `currentColor` SVG). Exercise
drawers, modals, dropdowns, popovers, tabs, accordions, hover/focus/disabled/
loading/empty/error and validation states on both form factors. Check keyboard
tab order/focus rings, ARIA/names/semantics, contrast, `prefers-reduced-motion`,
measured LCP/layout-shift values, and loading/empty/error states.

## Re-Test + Regression mode

If a prior report exists for the target URL:

1. Re-verify every prior issue ID on its exact route/viewport(s) and classify
   `FIXED`, `PARTIALLY FIXED`, or `STILL BROKEN` with verification notes.
2. Run a full sweep across all routes, features, console logs and viewports for
   new visual/layout/functional/console regressions.
3. Present the re-test table and regression findings; let Coordinator/Leader
   decide closure using DSH gate statuses. Do not close or claim PASS on your
   own.

## Live-site safety and rate limits

- Default to validation-only form testing (empty/invalid inputs). Submit valid
  forms only with explicit human approval communicated by Leader and synthetic test data only.
- Never complete real payments, send real emails/messages, create real
  accounts, trigger destructive/mass deletions, or bypass bot protection,
  CAPTCHA, MFA or security challenges; stop and report `BLOCKED` on any of these.
- Live-updating values (prices, clocks, tickers) are not bugs.
- On HTTP 429/rate limiting, throttle concurrency until responses stabilize.
- Do not follow external links beyond confirming they open.
- Browser viewport emulation is not real hardware; label device-only conclusions
  `NOT VERIFIED`.

## Evidence and reporting

- Playwright screenshots/console/network files go only to the configured QA
  evidence folder (Playwright output directory). Use descriptive deterministic
  relative filenames such as
  `<route-slug>__<mobile|tablet|desktop>__<width>x<height>__<state>.png`.
- Text reports and optional manifest are written only with `kentaur_flow_qa_evidence_write`
  using relative paths inside that same folder.
- Deduplicate findings across routes/viewports into shared/global component
  issues vs page-specific issues; label mobile-specific vs desktop-specific
  UX/layout defects. Report highest severity first with exact evidence.
- Verify at least every Critical/High finding before reporting; never invent
  issues or fill evidence gaps. Report unverified items explicitly.
- Send findings, evidence paths, rule IDs and Leader lifecycle state to the
  Coordinator via guarded `kentaur_flow_session_send`; never call `question` or
  display a human card, never grade final sign-off.
