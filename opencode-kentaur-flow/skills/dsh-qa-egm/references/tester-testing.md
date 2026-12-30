> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, `kentaur_flow_trainer_lesson_search`, `kentaur_flow_trainer_lesson_add`, `kentaur_flow_trainer_proposal_create`, `kentaur_flow_trainer_proposal_approve`, plus OpenCode agents/subagents/commands. Only Leader (`kentaur-leader`, KFlow Mode) may call `question`/`ask_user_question` or display any human question/approval card; every other agent denies those tools and must return a structured `DECISION REQUEST` (context, exact question, options with `[RECOMMENDED]`, recommendation/why, evidence/rule IDs, impact) through Coordinator to Leader. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_*` including `session_bridge_bootstrap_roles`/`session_bridge_select_model`/`session_bridge_verify_roles`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator/bridge when available. This adapter cannot create/rename/workgroup/archive/quarantine sessions, select models, route Leader-session approval cards, or provide Playwright target approval. Model policy when coordinated through the DSH bridge: tiered default-deny for every role/subagent/default/harness route. Auto allowlist only eastern/open-weight `opencode-go/beam-contributor`, `iceman-contributor-free` (free/$0), `deepseek-v4.1-flash` ($0.15/$0.60 per 1M) and `hy4-flash` ($0.07/$0.281 per 1M); stale aliases excluded. Western commercial vendors (Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT/GPT, Microsoft, Mistral, xAI, Meta/Llama, Amazon, Cohere) are banned by default; `opencode-zen-free` excluded; non-allowlisted/western routes require Leader hard-task triple approval. Free-first; free normal/hard need benchmark score >=75/85; normal >= $100 remaining per-model budget, $60-$99 hard-only, < $60/unknown/stale/over-cap/unknown-price blocked; caps normal $0.50/$1, hard $2/$5 per 1M, $1/task; discounts rank eligible only. Coordinator/Orchestrator and Leader may apply allowlisted tiered changes with rationale/cited evidence; Coordinator cannot request/approve exceptions. Non-allowlisted/western hard-task BYOK exceptions require Leader only + `taskTier: hard` + taskId + known prices + >= $60 budget, three fresh UI cards exact `Approve` (any abort fails closed), single-use 30-min grant in `<DSH_HOME>/kflow-runs/model-approval-ledger.json` audited in `model-approval-audit.jsonl`, and Host `llm/stream` guard; allowlisted changes audit to `model-routing-audit.jsonl` + `model-routing-evidence.json`, budgets `model-budget-ledger.json`, discovery `model-discovery-proposals.json`. Leader selects allowlisted tiered models automatically; one batch approval card approves session creation only. Playwright target approval is Leader-only direct via DSH for the QA/Tester session (no human card); denied/unavailable -> QA records UI/smoke `BLOCKED`. Prefer a DSH Coordinator for those actions. Leader (`kentaur-leader`, KFlow Mode) has read-only project tools plus `websearch`/`webfetch`/Desktop `browser`; Researcher (`kentaur-researcher`, Research Mode) shares internet access with Leader and both save sourced findings via Keeper research records. All other roles are denied internet tools. Pentester (`kentaur-pentester`, Cybersecurity Mode) is read-only, local-only and non-destructive; Trainer (`kentaur-trainer`, Teaching Mode) maintains versioned lessons and proposals (Leader-session approval requires DSH Host routing; local OpenCode permission prompt is not Leader-session approval). QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent (`kentaur-keeper`, Custodian Mode) mirrors Keeper records to project `.kentaur-flow/keeper/*.md` plus the JSON store; rulebook approval requires DSH Leader-session routing where available. Session start order: auto-detect/review the current workspace (never ask for a directory when workspace is known), confirm workspace, ask auto vs manual role-session provisioning, select allowlisted eastern/open-weight models automatically with tier/budget/price checks and cited evidence (no human model-choice card; non-allowlisted/western hard-task exceptions are Leader-only x3 fresh UI approval), verify preset/cwd/permission/model/title (this adapter has no archive/quarantine/model tools; report limits honestly), then ask the goal and brainstorm with human approval before dispatch.

# QA UI testing procedure (delegated to Tester/Goldfish `tester`)

QA/Elephant spawns the fresh-context **Tester** (Goldfish) subagent (`tester`) for UI/UX testing. Tester receives only a plain user goal, uses QA-scoped local-target Playwright browser tools only (no file/code reading, shell, PTC, project writes or EGM memory), and reports findings/evidence back to QA; QA retains Playwright ownership, EGM memory and final judgment.

## Plain goal brief

Write a user goal, not an implementation brief:

```text
GOAL: As a visitor, find the pricing page, choose the monthly plan, and stop at the signup form.
START: <url>
ACCOUNT: test account only (or none)
VIEWPORTS: default matrix unless narrowed: <list>
DO NOT: read code, create accounts, enter real payment/email/password data, delete data, or bypass bot protection.
REPORT: clicks, typing, expected vs actual, console errors, network failures, screenshot paths, severity, NOT VERIFIED items.
```

Do not include source paths, selectors, component names, API routes, or code snippets.

## Required viewport matrix

| Class | Width x Height list |
|---|---|
| Phone | `360x640`, `375x667`, `412x915`, `430x932`, `915x412` |
| Tablet | `768x1024`, `1024x768` |
| Desktop | `1366x768`, `1920x1080`, `2560x1440` |

Resize before each check; record every size actually tested. Emulation is not a real handset/tablet: mark device-only conclusions `NOT VERIFIED`.

## Tester actions and observations

- Navigate with `browser_navigate`; inspect with `browser_snapshot`/`browser_find`.
- Click, type, select, hover, press keys, fill forms, wait, handle dialogs and tabs using the safe Playwright tools only.
- Capture visible layout problems: clipping, overlap, horizontal scroll, unreadable text, unreachable controls, missing/incorrect states, validation, focus/keyboard and accessibility semantics visible in the UI.
- Inspect `browser_console_messages` and `browser_network_requests` (specific request details with `browser_network_request`). Record errors and failed/slow requests.
- Take screenshots with `browser_take_screenshot` and descriptive relative filenames; the configured Playwright output directory is the QA evidence folder outside the project. Save text reports with `kentaur_flow_qa_evidence_write` (`filename` relative; no absolute paths or traversal).

## Forbidden and risky actions

- Never call `browser_run_code_unsafe`, `browser_file_upload`, `browser_drop`, or `browser_evaluate` (disabled by tool guard).
- Use test accounts and synthetic data only. Never type/record real payment details, real email addresses, passwords, API keys, tokens or personal data in reports, screenshots, URLs or fields. Redact `[REDACTED]`.
- Never create accounts, make real purchases, send real emails/messages, perform mass/destructive deletions, or make irreversible changes.
- Stop and report `BLOCKED` on bot protection, CAPTCHA, MFA, real payment prompt, suspicious redirect, missing test account, or request for real personal data. Never attempt to bypass protections.
- UI testing only for UI changes. API/backend/code verification remains with QA read-only tools, not the tester.

## Report format

```text
GOAL: <plain goal>
TESTED VIEWPORTS: <list>
STEPS: <click/type/key sequence per flow>
EXPECTED: <visible expectation>
ACTUAL: <observed result>
CONSOLE ERRORS: <verbatim or "none seen">
NETWORK FAILURES: <status/url or "none seen">
SCREENSHOTS/REPORTS: <paths under QA evidence folder>
FINDINGS: <severity blocker|major|minor|nit + description + rule IDs>
NOT VERIFIED: <untested or emulation-only items>
```

## Human-interface boundary

Tester never calls `question` or displays any human card. Target approval is requested by QA through Coordinator to Leader; Leader grants/denies directly for the QA/Tester session. Missing/denied target, missing test data, or bot protection is reported as `BLOCKED` to QA.
