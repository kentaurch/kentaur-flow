# openhands-kentaur-flow

Kentaur Flow portable package for **OpenHands** (`OHD`) inside the
[Kentaur Flow repository](https://github.com/kentaurch/kentaur-flow). It provides the canonical
role skills/contract, OpenHands-specific rules/commands/agents and a dependency-free MCP
stdio bridge to the shared Flow Graph, Keeper and rulebook engine.

Upstream project: https://github.com/OpenHands/OpenHands (`OpenHands/OpenHands`).

## What is included

- `skills/kentaur-flow/SKILL.md` — entry skill installed with the canonical `dsh-*` skills from
  this repository's `skills/` directory.
- `bin/install.mjs` — copies the skills into the target project's skill directory and prints the
  MCP command. Use `--dry-run` or `--skills-dir <relative-dir>` to preview/override the path.
- `mcp/server.mjs` — MCP stdio server exposing `kentaur_flow_graph_*`, `kentaur_flow_memory_brief`,
  `kentaur_flow_keeper_add`/`search`/`get` and `kentaur_flow_rulebook_*` tools.
- `rules/AGENTS.md` — role boundaries and rule summary.
- `mcp/config.json` — config/manifest template. OpenHands supports MCP servers and `.agents/skills`. Add the server in Agent Canvas MCP settings or merge the snippet into your profile config.

## Install

```bash
# OpenHands (official upstream install entry points)
npm install -g @openhands/agent-canvas
# or run the official OpenHands Docker image / desktop app
# https://docs.all-hands.dev/

# From a clone of kentaur-flow, install skills into your project:
git clone https://github.com/kentaurch/kentaur-flow.git
cd kentaur-flow
node openhands-kentaur-flow/bin/install.mjs --target /absolute/path/to/your/project --dry-run
node openhands-kentaur-flow/bin/install.mjs --target /absolute/path/to/your/project
```

Default skill directory: `.agents/skills` (inside `--target`); override with
`--skills-dir <relative-dir>` if your installed OpenHands version uses another skill path.

## MCP configuration

Use absolute paths (MCP JSON does not expand shell variables). Example:

```json
{
  "mcpServers": {
    "kentaur-flow": {
      "command": "node",
      "args": [
        "/absolute/path/to/kentaur-flow/openhands-kentaur-flow/mcp/server.mjs",
        "--workspace", "/absolute/path/to/your/project"
      ],
      "env": { "KENTAUR_FLOW_ROLE": "custodian" }
    }
  }
}
```

Configure the equivalent fields for OpenHands using `mcp/config.json`. Optional env:
`KENTAUR_FLOW_DATA_DIR` (Flow data root), `KENTAUR_FLOW_ROLE` (active role preset; Keeper Agent
defaults to `custodian`), `KENTAUR_FLOW_WORKSPACE` (workspace override).

## Role and capability limits

- Session startup order: Leader auto-detects and reviews the active workspace (never asks for a
  directory when the workspace is known), asks one confirmation, canonicalizes its own title to
  `(Harness Code) - (Project Code): Leader` where rename tools exist, asks auto vs manual
  role-session provisioning, recommends free-first models within the $1/1M input-or-output cap with
  cited evidence and requires human approval before creating sessions, requires each role session
  to be created/attached inside the resolved workspace (auto-created if missing, never Ungrouped),
  verifies preset/cwd/permission/model/title and workspace membership, then asks the goal and
  approved scan-informed brainstorm before G0/dispatch. This MCP bridge has no live session
  create/rename/workspace-grouping/archive/quarantine API or role-verification audit ledger: report
  that limitation honestly and never use an unverified or ungrouped session.
- Internet access: only Leader (`kflow`) and Researcher (`research`). An MCP bridge cannot grant
  internet tools; configure your harness accordingly.
- Only `deep-scan-editor`/`wide-scan-editor` may edit project code. `kentaur_flow_graph_index` in
  the MCP server is refused unless `KENTAUR_FLOW_ROLE` is an Editor preset.
- Keeper Agent (`custodian`) writes organized Markdown under `<workspace>/.kentaur-flow/keeper/`
  plus the shared JSON Keeper store; other roles cannot write unless their preset allows Keeper
  records. Pentester (`cybersecurity`) and Trainer (`teaching`) obey their read-only boundaries.
- This package is a registry/portable integration; live OpenHands session control, skill
  discovery, plugin mounting and MCP configuration have **not** been executed against a live
  installed harness in this repository. Those runtime behaviors are **`NOT VERIFIED`**. Verify
  with `npm test` in this package and report any harness-version differences honestly.

## Verification

```bash
node --test openhands-kentaur-flow/test/package.test.mjs
node openhands-kentaur-flow/bin/install.mjs --target /tmp/kentaur-flow-install-check --dry-run
```
