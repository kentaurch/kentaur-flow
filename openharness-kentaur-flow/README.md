# openharness-kentaur-flow

Kentaur Flow portable package for **OpenHarness** (`OHR`) inside the
[Kentaur Flow repository](https://github.com/kentaurch/kentaur-flow). It provides the canonical
role skills/contract, OpenHarness-specific rules/commands/agents and a dependency-free MCP
stdio bridge to the shared Flow Graph, Keeper and rulebook engine.

Upstream project: https://github.com/HKUDS/OpenHarness (`HKUDS/OpenHarness`).

## What is included

- `skills/kentaur-flow/SKILL.md` — entry skill installed with the canonical `dsh-*` skills from
  this repository's `skills/` directory.
- `bin/install.mjs` — copies the skills into the target project's skill directory and prints the
  MCP command. Use `--dry-run` or `--skills-dir <relative-dir>` to preview/override the path.
- `mcp/server.mjs` — MCP stdio server exposing `kentaur_flow_graph_*`, `kentaur_flow_memory_brief`,
  `kentaur_flow_keeper_add`/`search`/`get` and `kentaur_flow_rulebook_*` tools.
- `.openharness-plugin/plugin.json` — role boundaries and rule summary.
- `.openharness-plugin/plugin.json` — config/manifest template. OpenHarness loads plugin manifests (agents/commands/hooks/skills/MCP) from `.openharness-plugin/plugin.json`. Copy this package directory or point OpenHarness at it as a plugin.

## Install

```bash
# OpenHarness (official upstream install entry points)
git clone https://github.com/HKUDS/OpenHarness.git
cd OpenHarness
# follow the repository README for the current Python/uv install command
# (this guide does not invent a CLI flag that may differ by release)

# From a clone of kentaur-flow, install skills into your project:
git clone https://github.com/kentaurch/kentaur-flow.git
cd kentaur-flow
node openharness-kentaur-flow/bin/install.mjs --target /absolute/path/to/your/project --dry-run
node openharness-kentaur-flow/bin/install.mjs --target /absolute/path/to/your/project
```

Default skill directory: `.openharness/skills` (inside `--target`); override with
`--skills-dir <relative-dir>` if your installed OpenHarness version uses another skill path.

## MCP configuration

Use absolute paths (MCP JSON does not expand shell variables). Example:

```json
{
  "mcpServers": {
    "kentaur-flow": {
      "command": "node",
      "args": [
        "/absolute/path/to/kentaur-flow/openharness-kentaur-flow/mcp/server.mjs",
        "--workspace", "/absolute/path/to/your/project"
      ],
      "env": { "KENTAUR_FLOW_ROLE": "custodian" }
    }
  }
}
```

Configure the equivalent fields for OpenHarness using `.openharness-plugin/plugin.json`. Optional env:
`KENTAUR_FLOW_DATA_DIR` (Flow data root), `KENTAUR_FLOW_ROLE` (active role preset; Keeper Agent
defaults to `custodian`), `KENTAUR_FLOW_WORKSPACE` (workspace override).

## Role and capability limits

- Session startup order: Leader auto-detects and reviews the active workspace (never asks for a
  directory when the workspace is known), asks one confirmation, canonicalizes its own title to
  `(Harness Code) - (Project Code): Leader` where rename tools exist, asks auto vs manual
  role-session provisioning, then selects only owner-approved eastern/open-weight allowlisted task-fit models
  automatically with cited benchmark/provider-doc evidence and tier/budget/price checks
  (`opencode-go` `beam-contributor`, `iceman-contributor-free`, `deepseek-v4.1-flash`, `hy4-flash`;
  stale aliases excluded; western commercial vendors banned by default; `opencode-zen-free`
  excluded; non-allowlisted/western routes require Leader hard-task triple approval; no human
  allowlisted-model-choice question). Free-first; free normal/hard need benchmark score >=75/85;
  normal >= $100 remaining per-model budget, hard-only $60-$99, < $60/unknown/stale/over-cap
  blocked; caps normal $0.50/$1, hard $2/$5 per 1M, $1/task; discounts rank eligible only. One
  batch approval card approves creating role sessions only; allowlisted models automatic/audited
  where Host tooling exists. A western/non-allowlisted hard-task BYOK route requires Leader only +
  `taskTier: hard` + named `taskId` + known prices + >= $60 budget, three consecutive fresh UI
  cards each returning exact `Approve` (any abort fails closed), and a single-use 30-minute grant
  in `model-approval-ledger.json` audited in `model-approval-audit.jsonl`; budgets in
  `model-budget-ledger.json`; discovery proposals in `model-discovery-proposals.json`; Host
  `llm/stream` guard enforced; Coordinator cannot request or approve exceptions.
  Each role session must be created/attached inside the resolved workspace (auto-created if
  missing, never Ungrouped), then verified for preset/cwd/permission/model/title/workspace
  membership before Leader asks the goal and approves a scan-informed brainstorm before
  G0/dispatch. This MCP bridge has no live session create/rename/workspace-grouping/archive/
  quarantine/model-selection API or role-verification/model-routing audit ledger: report those
  limitations honestly and never use an unverified or ungrouped session.
- Only Leader (`kflow`) is the human interface: only Leader may call `ask_user_question` or display
  any human question/approval card. Non-Leader roles return structured `DECISION REQUEST`s
  (context, exact question, options with `[RECOMMENDED]`, recommendation/why, evidence/rule IDs,
  impact) through Coordinator to Leader; Leader decides from scope/rulebook/policy/evidence and
  escalates only genuinely human-only decisions in the Leader session. Playwright target approval
  is Leader-only direct approval via DSH `playwright_target_approve` when available (no human card);
  otherwise QA records UI/smoke checks `BLOCKED`.
- Internet access: only Leader (`kflow`) and Researcher (`research`). An MCP bridge cannot grant
  internet tools; configure your harness accordingly.
- Only `deep-scan-editor`/`wide-scan-editor` may edit project code. `kentaur_flow_graph_index` in
  the MCP server is refused unless `KENTAUR_FLOW_ROLE` is an Editor preset.
- Keeper Agent (`custodian`) writes organized Markdown under `<workspace>/.kentaur-flow/keeper/`
  plus the shared JSON Keeper store; other roles cannot write unless their preset allows Keeper
  records. Pentester (`cybersecurity`) and Trainer (`teaching`) obey their read-only boundaries.
- This package is a registry/portable integration; live OpenHarness session control, skill
  discovery, plugin mounting and MCP configuration have **not** been executed against a live
  installed harness in this repository. Those runtime behaviors are **`NOT VERIFIED`**. Verify
  with `npm test` in this package and report any harness-version differences honestly.

## Verification

```bash
node --test openharness-kentaur-flow/test/package.test.mjs
node openharness-kentaur-flow/bin/install.mjs --target /tmp/kentaur-flow-install-check --dry-run
```
