# DeepSeek Harness (DSH) installation guide

<img src="../assets/logos/deepseek-harness.svg" alt="DeepSeek Harness logo" width="64" height="64">

[Back to Kentaur Flow overview](../../README.md) · [All harness guides](../harnesses.md)

Kentaur Flow runs as a native bundle for **DeepSeek Harness (DSH)** (`DSH`). It adds the complete
multi-role workflow: 11 read-only/editor presets, Flow Graph/Keeper tools, the 13-tool session
bridge, universal rulebook, run ledger, role guards and Skill bundle.

## Requirements

- DeepSeek Harness `0.2.2-rc.5` (tested; other `0.2.x` versions may work but are unverified) and
  Node.js `>=22`.
- An initialized DSH profile (for example `web`).
- **Kentaur AI Studio** for Designer UI evidence and screenshot tools:
  <https://github.com/kentaurch/kentaur-ai-studio>.
- Optional **Playwright MCP** + Chromium cache for QA/EGM and Tester local-app checks
  (`playwright-mcp` on `PATH`, or set `DSH_PLAYWRIGHT_MCP_CLI` and `PLAYWRIGHT_BROWSERS_PATH`).

## Installation

```bash
# 1. Obtain Kentaur Flow and the optional Kentaur AI Studio companion
git clone https://github.com/kentaurch/kentaur-flow.git
git clone https://github.com/kentaurch/kentaur-ai-studio.git

# 2. Verify or initialize the target DSH profile
DSH_HOME="$HOME/.dsh" dsh plugin --profile web list

# 3. Install Kentaur Flow and link Kentaur AI Studio into the same profile
DSH_HOME="$HOME/.dsh" node ./kentaur-flow/bin/install.mjs \
  --profile web \
  --ai-studio-dir "$(pwd)/kentaur-ai-studio"

# 4. Verify the composed config before restarting DSH
DSH_HOME="$HOME/.dsh" dsh --profile web --dump-config | \
  grep -E 'preset-cybersecurity|preset-teaching|preset-research|preset-kflow|preset-deep-scan-editor|preset-wide-scan-editor|dsh-session-bridge|dsh-flow-graph'

# 5. Restart the DSH service/process only when no sessions are running and you approve it
```

The installer records its changes in `$DSH_HOME/.kentaur-flow-install.json`.

### Installer options

| Option | Meaning |
|---|---|
| `--profile <name>` | DSH profile to modify (default `web`) |
| `--ai-studio-dir <path>` | Optional local checkout of `kentaur-ai-studio` to link, add to dependencies and add to bundles |
| `--skills-dir <path>` | Override where role skills are copied (default profile skills directory) |
| `--no-skills` | Skip copying role skills (bundle/plugin only) |
| `--keep-config` | Do not touch existing profile package entries beyond adding the bundle |
| `--dry-run` | Print planned changes without writing |
| `--force` | Replace a conflicting local plugin link |

## Uninstall

```bash
DSH_HOME="$HOME/.dsh" node ./kentaur-flow/bin/uninstall.mjs --profile web
```

## Startup workflow

New KFlow conversations call `kflow_preflight` and `kflow_workspace_context` automatically, review
and confirm the detected workspace, canonicalize the Leader session title to
`(Harness Code) - (Project Code): Leader` (for example `DSH - KE01: Leader`), and choose automatic
role-session provisioning or manual session IDs. One batch approval card in automatic mode approves
**creating role sessions only**; Leader selects only owner-approved eastern/open-weight allowlisted
task-fit models automatically with cited benchmark/provider-doc evidence (`opencode-go`
`beam-contributor`, `iceman-contributor-free`, `deepseek-v4.1-flash`, `hy4-flash`; western
commercial vendors including Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT/GPT, Microsoft, Mistral
and xAI banned by default for automatic use; `opencode-zen-free` excluded; every other route
default-denied). Free models are preferred; task tiers enforce benchmark thresholds (75/85 for free
normal/hard), remaining per-model budget ($100 normal, $60-$99 hard-only, below $60 blocked),
price caps ($0.50/$1 normal, $2/$5 hard per 1M; $1 per task) and ranking-only discounts; unknown or
stale budget/pricing is blocked. Coordinator (`orchestrator`) and Leader may select/switch
allowlisted models during dispatch within that tier/budget/price policy; Coordinator cannot request
or approve exceptions. A non-allowlisted/western hard-task BYOK exception requires Leader-only
triple human confirmation (three fresh cards with task tier, reason, cost/usage impact, budget/price
check, named model + role + session + `taskId`, known pricing and >= $60 verified budget), a
single-use 30-minute grant in `model-approval-ledger.json`, audited in
`model-approval-audit.jsonl`, and Host `llm/stream` guard enforcement. DSH role sessions are created
via `workspaceId` inside the resolved workspace (auto-created when missing), and verification
repairs valid ungrouped current-roster sessions by attaching them to the matching workspace; nothing
falls back to Ungrouped. Each verification writes a durable audit record under
`kflow-runs/role-verification-audit.jsonl`; allowlisted model decisions are audited under
`kflow-runs/model-routing-audit.jsonl` + `model-routing-evidence.json`; budget ledger/audit under
`model-budget-ledger.json` + `model-budget-audit.jsonl`; discovery proposals under
`model-discovery-snapshot.json` / `model-discovery-proposals.json` (never auto-applied). Then KFlow
asks the goal and runs the approved scan-informed brainstorm before G0 and Coordinator dispatch.

Only Leader (`kflow`) is the human interface: only Leader may call `ask_user_question` or display
human question/approval cards (non-Leader presets deny/hide the tool). Other roles return structured
`DECISION REQUEST` messages through Coordinator; Leader decides from scope/rulebook/policy/evidence
and escalates only genuinely human-only decisions in the Leader session. Keeper rulebook saves,
Trainer proposals, waivers, rename prompts and bridge guard cards route only to the unique live
Leader session; Playwright target approval is Leader-only direct approval with no human card.

## DSH-specific capabilities

- **Native presets:** Leader `kflow`, Coordinator `orchestrator`, Designer `designer`, Deep Scan
  Editor `deep-scan-editor`, Wide Scan Editor `wide-scan-editor`, Researcher `research`, Pentester
  `cybersecurity`, QA/EGM `egm`, Tester `tester` subagent, Keeper Agent `custodian`, Trainer
  `teaching`.
- **Host tools:** 19 KFlow operations tools (including `kflow_workspace_context` for automatic
  workspace detection/review and `kflow_public_api_lookup` for the pinned `public-apis` catalog),
  11 native Flow Graph/Keeper tools and 13 bounded session-bridge tools
  (`session_bridge_harnesses`, `session_bridge_list`, `session_bridge_inspect`,
  `session_bridge_create`, `session_bridge_rename`, `session_bridge_models`,
  `session_bridge_select_model`, `session_bridge_send`, `session_bridge_wait`,
  `session_bridge_read_tail`, `session_bridge_read_evidence`, `session_bridge_bootstrap_roles`,
  `session_bridge_verify_roles`).
- **Role boundary enforcement:** read-only lock at session start, internet allowlist for Leader
  and Researcher only, `ask_user_question` allowed/hidden state only for Leader, Playwright
  local-target guard for QA/Tester with Leader-only direct target approval (`playwright_target_approve`)
  and fail-closed validation in `plugin/guards.js`/`plugin/tools-playwright.js`.
- **Public APIs catalog check:** `capabilities/public-apis-catalog.json` is a pinned MIT snapshot
  of `public-apis/public-apis` with recorded commit/date/README SHA-256 provenance; refresh it with
  `node scripts/sync-public-apis.mjs`. Before external network/API data calls and on
  `web_search`/`web_fetch`/API failure or quota errors, Leader and Researcher call
  `kflow_public_api_lookup` and prefer keyless HTTPS APIs (`auth: "No"`). Key/OAuth APIs require
  owner-supplied credentials stored outside the repo; agents never sign up, invent endpoints/keys
  or paste secrets. If the catalog is unavailable or has no match, record the exact error and
  report the external data need `BLOCKED`. Local file/edit/local-shell/todo/image/Playwright tools
  do not require this check.
- **Tiered default-deny model routing:** `capabilities/model-routing.json` v3, `session_bridge_models`,
  `session_bridge_select_model` (Coordinator/Leader apply allowlisted eastern/open-weight routes
  with tier/budget/benchmark/price checks, cited evidence, read-back and audit), Leader-only triple
  UI approval for hard-task BYOK exceptions, shared `model-approval-ledger.json` +
  `model-approval-audit.jsonl`, Host `llm/stream` stream guard with budget/price checks, and
  `model-routing-audit.jsonl`/`model-routing-evidence.json`. Budget state/audit lives in
  `model-budget-ledger.json` + `model-budget-audit.jsonl`; automatic discovery evidence/proposals
  live in `model-discovery-snapshot.json`, `model-discovery-proposals.json` and
  `model-discovery-audit.jsonl` (`scripts/model-policy-refresh.mjs`, never auto-applied). Western
  commercial vendors are banned by default; `opencode-zen-free` is excluded; Coordinator cannot
  request or approve exceptions.
- **Keyless web search fallback:** when built-in DeepSeek/Command Code search providers fail
  with balance or credit errors, the bundle mounts `dsh-kflow-web-search` (`kflow-public-search`)
  and the profile can pin `web.searchProvider: kflow-public-search` while keeping
  `web.fetchProvider: http`. It queries Seznam's public HTTPS results page without API keys or
  billing, paces requests, bounds output/query length, fails closed on HTTP/layout errors and treats
  results as untrusted third-party data. No automatic paid-provider fallback is attempted.
- **Validation:** `npm test`, `npm run verify`, `npm run check`.

If `web_search` returns provider quota/credit errors, check the profile `web.searchProvider`
setting and select an available provider (`kflow-public-search` for this bundle's keyless fallback,
or another configured provider); keep `web.fetchProvider: http` unless a different fetch provider
is needed, and verify with a live `web_search`/`web_fetch` session after restarting only when no
sessions are running. Recheck the public-apis catalog lookup path whenever search/fetch fails.

Live authenticated DSH session runs are environment-specific and must be verified on your own
host after installation.
