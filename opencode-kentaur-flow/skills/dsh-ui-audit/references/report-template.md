> **OpenCode adapter:** This copy targets the OpenCode server plugin in this repository. Native tools: `kentaur_flow_preflight`, `kentaur_flow_session_list`, `kentaur_flow_session_inspect`, `kentaur_flow_session_send` (optional `expectedTitle`/`expectedAgent`/`expectedDirectory` guards refuse on mismatch; no interactive UI prompt), `kentaur_flow_session_context`, `kentaur_flow_graph_*`, `kentaur_flow_keeper_*`, `kentaur_flow_memory_brief`, `kentaur_flow_rulebook_*`, `kentaur_flow_qa_evidence_write`, `kentaur_flow_trainer_lesson_search`, `kentaur_flow_trainer_lesson_add`, `kentaur_flow_trainer_proposal_create`, `kentaur_flow_trainer_proposal_approve`, plus OpenCode agents/subagents/commands. Only Leader (`kentaur-leader`, KFlow Mode) may call `question`/`ask_user_question` or display any human question/approval card; every other agent denies those tools and must return a structured `DECISION REQUEST` (context, exact question, options with `[RECOMMENDED]`, recommendation/why, evidence/rule IDs, impact) through Coordinator to Leader. DSH-only tools (`kflow_run_*`, `kflow_gate_set`, `kflow_fix_round`, `designer_preflight`, `kentaur_ai_studio_*`, `session_bridge_*` including `session_bridge_bootstrap_roles`/`session_bridge_select_model`/`session_bridge_verify_roles`, `playwright_target_approve`) are not provided by this adapter: report them unavailable/BLOCKED honestly or coordinate via a DSH Coordinator/bridge when available. This adapter cannot create/rename/workgroup/archive/quarantine sessions, select models, route Leader-session approval cards, or provide Playwright target approval. Model policy when coordinated through the DSH bridge: tiered default-deny for every role/subagent/default/harness route. Auto allowlist only eastern/open-weight `opencode-go/beam-contributor`, `iceman-contributor-free` (free/$0), `deepseek-v4.1-flash` ($0.15/$0.60 per 1M) and `hy4-flash` ($0.07/$0.281 per 1M); stale aliases excluded. Western commercial vendors (Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT/GPT, Microsoft, Mistral, xAI, Meta/Llama, Amazon, Cohere) are banned by default; `opencode-zen-free` excluded; non-allowlisted/western routes require Leader hard-task triple approval. Free-first; free normal/hard need benchmark score >=75/85; normal >= $100 remaining per-model budget, $60-$99 hard-only, < $60/unknown/stale/over-cap/unknown-price blocked; caps normal $0.50/$1, hard $2/$5 per 1M, $1/task; discounts rank eligible only. Coordinator/Orchestrator and Leader may apply allowlisted tiered changes with rationale/cited evidence; Coordinator cannot request/approve exceptions. Non-allowlisted/western hard-task BYOK exceptions require Leader only + `taskTier: hard` + taskId + known prices + >= $60 budget, three fresh UI cards exact `Approve` (any abort fails closed), single-use 30-min grant in `<DSH_HOME>/kflow-runs/model-approval-ledger.json` audited in `model-approval-audit.jsonl`, and Host `llm/stream` guard; allowlisted changes audit to `model-routing-audit.jsonl` + `model-routing-evidence.json`, budgets `model-budget-ledger.json`, discovery `model-discovery-proposals.json`. Leader selects allowlisted tiered models automatically; one batch approval card approves session creation only. Playwright target approval is Leader-only direct via DSH for the QA/Tester session (no human card); denied/unavailable -> QA records UI/smoke `BLOCKED`. Prefer a DSH Coordinator for those actions. Leader (`kentaur-leader`, KFlow Mode) has read-only project tools plus `websearch`/`webfetch`/Desktop `browser`; Researcher (`kentaur-researcher`, Research Mode) shares internet access with Leader and both save sourced findings via Keeper research records. All other roles are denied internet tools. Pentester (`kentaur-pentester`, Cybersecurity Mode) is read-only, local-only and non-destructive; Trainer (`kentaur-trainer`, Teaching Mode) maintains versioned lessons and proposals (Leader-session approval requires DSH Host routing; local OpenCode permission prompt is not Leader-session approval). QA (`kentaur-egm`, EGM Mode, Elephant) retains EGM memory, owns Playwright and final judgment, and spawns the fresh-context Tester (`kentaur-tester`, Goldfish; QA-scoped local-target Playwright + QA evidence only, no code/shell/EGM memory/project writes). Optional Playwright MCP (`mcp__playwright__*`) is local-app-only for `kentaur-egm`/`kentaur-tester`. Keeper Agent (`kentaur-keeper`, Custodian Mode) mirrors Keeper records to project `.kentaur-flow/keeper/*.md` plus the JSON store; rulebook approval requires DSH Leader-session routing where available. Session start order: auto-detect/review the current workspace (never ask for a directory when workspace is known), confirm workspace, ask auto vs manual role-session provisioning, select allowlisted eastern/open-weight models automatically with tier/budget/price checks and cited evidence (no human model-choice card; non-allowlisted/western hard-task exceptions are Leader-only x3 fresh UI approval), verify preset/cwd/permission/model/title (this adapter has no archive/quarantine/model tools; report limits honestly), then ask the goal and brainstorm with human approval before dispatch.

# DSH-compatible UI audit report template

Use only the QA evidence folder for saved screenshots/reports (`kentaur_flow_qa_evidence_write`
for text files; Playwright output directory for screenshots). Highest severity
first. No passwords/secrets anywhere. This template covers the supplied summary,
re-test and global-component sections plus DSH QA reporting requirements; it
does not invent legacy template sections that were not provided.

```text
UI AUDIT REPORT
Target URL: <url>
Run Mode: INITIAL AUDIT | RE-TEST
Operator: QA/EGM (egm, Elephant) with Tester (Goldfish) subagent(s)
Tested viewports: <list every size actually tested>
Login: needed yes/no; succeeded yes/no; authenticated routes tested or NOT TESTED
Routes tested: <count> (list route map or attach in evidence folder)
Features tested: <count / list>
Tool limitations / BLOCKED / NOT TESTED: <items or none>
Evidence folder: <configured QA evidence folder; relative file paths below>
Rule IDs applied: <T-#### / A-#### or none recorded>

1. SUMMARY
- Verdict/status: DSH gate word only (PASS | FAIL | BLOCKED | N/A | WAIVED)
  (Leader owns final sign-off; QA reports findings/recommendation)
- Issue counts: Critical <n> | High <n> | Medium <n> | Low <n>
- Global/shared component findings: <n> | Page-specific findings: <n>
- Mobile-specific defects: <n> | Desktop-specific defects: <n>
- Console/runtime errors observed: <n> | Functional failures: <n>
- Coverage gaps / NOT VERIFIED: <items>

2. RE-TEST VERIFICATION TABLE (include when a prior report exists)
Prior Issue ID | Route + Viewport | FIXED / PARTIALLY FIXED / STILL BROKEN | Verification notes

3. GLOBAL COMPONENT ISSUES (shared layout, navigation, design tokens, global emojis)
[Issue template repeated per finding]
- ID: <UI-G-###>
- Severity: Critical | High | Medium | Low
- Category: Zero-Emoji | AI-Slop | Token-Drift | Layout | Mobile-UX | Desktop-UX | Functional | Console | Accessibility | Performance | Copy
- Affected routes/viewports: <list>
- Evidence: route, viewport, selector/landmark, visible text, measured/computed value, console message or network status, screenshot/report relative path
- Expected vs actual: <text>
- Suggested custom SVG / fix direction (for UI findings; never implement in-run): <text>
- Rule IDs: <T-#### / A-####>

4. PAGE-SPECIFIC ISSUES
[Same Issue template repeated per finding, ID UI-P-###]

5. CONSOLE / NETWORK / FUNCTIONAL EVIDENCE
- Console errors: <route, viewport, exact message, triggering action, evidence path>
- Failed requests (4xx/5xx): <route, method/url pattern, status, evidence path>
- Feature verification: <feature, route, viewport, expected vs actual, result>

6. INTERACTIVE STATES, ACCESSIBILITY & PERFORMANCE
- Drawers/modals/dropdowns/tabs/accordions/popovers: <results>
- Keyboard/focus/ARIA/contrast/reduced-motion: <measured evidence or NOT VERIFIED>
- Loading/empty/error states: <results>
- LCP/layout-shift measurements: <measured values only or NOT VERIFIED>

7. EVIDENCE PATHS
- Screenshots: <relative paths inside QA evidence folder>
- Reports/manifest: <relative paths inside QA evidence folder>
- Retest/prior report compared: <relative path or none>

8. UNVERIFIED / NOT TESTED / RESIDUALS
- <item + reason (login unavailable, bot protection, tool limit, real-device claim, etc.)>
```
