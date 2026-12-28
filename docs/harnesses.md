# Kentaur Flow harness compatibility and install guides

Kentaur Flow supports two integration depths:

1. **Live session bridge** — DeepSeek Harness (`DSH`) and OpenCode (`OPD`) with cross-session
   list/inspect/create/rename/prompt/model control (DSH full Host controller; OpenCode server HTTP
   API configured via `KENTAUR_FLOW_OPENCODE_URL` plus auth env).
2. **Portable harness packages** — in-repo packages for OpenHands (`OHD`), OpenHarness (`OHR`),
   Goose (`GOO`), Hermes Agent (`HMA`), OpenClaw (`CLW`) and Cline (`CLN`). Each ships canonical
   role skills, harness-specific rules/agents/commands/config templates, an installer and a shared
   dependency-free MCP stdio bridge (`kentaur_flow_graph_*`, `kentaur_flow_memory_brief`,
   `kentaur_flow_keeper_*`, `kentaur_flow_rulebook_*`).

All packages live in this repository; no external harness binary is vendored. Live authenticated
runs against OpenHands, OpenHarness, Goose, Hermes Agent, OpenClaw and Cline were **not** executed
here and are marked **`NOT VERIFIED`**. Package manifests, installers, MCP protocol behavior and
shared engine integration are covered by offline tests.

## Quick install matrix

| Harness | Code | Package directory | Default skill dir | Live session bridge | Guide |
|---|---|---|---|---|---|
| DeepSeek Harness | `DSH` | native plugin (`bin/install.mjs`) | DSH profile skills | Yes | [README — DSH install](../README.md#installation-for-deepseek-harness-native-plugin) |
| OpenCode | `OPD` | `opencode-kentaur-flow/` | OpenCode skills via plugin | Yes (HTTP API) | [opencode-kentaur-flow/README.md](../opencode-kentaur-flow/README.md) |
| OpenHands | `OHD` | `openhands-kentaur-flow/` | `.agents/skills` | No (registry/MCP) | [openhands-kentaur-flow/README.md](../openhands-kentaur-flow/README.md) |
| OpenHarness | `OHR` | `openharness-kentaur-flow/` | `.openharness/skills` + `.openharness-plugin/plugin.json` | No (registry/MCP) | [openharness-kentaur-flow/README.md](../openharness-kentaur-flow/README.md) |
| Goose | `GOO` | `goose-kentaur-flow/` | `.goose/skills` (+ `.goosehints`, recipe) | No (registry/MCP) | [goose-kentaur-flow/README.md](../goose-kentaur-flow/README.md) |
| Hermes Agent | `HMA` | `hermesagent-kentaur-flow/` | `.hermes/skills` (+ plugin bundle) | No (registry/MCP) | [hermesagent-kentaur-flow/README.md](../hermesagent-kentaur-flow/README.md) |
| OpenClaw | `CLW` | `openclaw-kentaur-flow/` | `.openclaw/skills` (+ plugin metadata) | No (registry/MCP) | [openclaw-kentaur-flow/README.md](../openclaw-kentaur-flow/README.md) |
| Cline | `CLN` | `cline-kentaur-flow/` | `.cline/skills` (+ `.clinerules`, MCP, SDK example) | No (registry/MCP) | [cline-kentaur-flow/README.md](../cline-kentaur-flow/README.md) |

## Shared MCP bridge

Every package wrapper under `<package>/mcp/server.mjs` calls
`harness-runtime/mcp-server.mjs`. Start it with:

```bash
node /absolute/path/to/kentaur-flow/<package>/mcp/server.mjs \
  --workspace /absolute/path/to/project \
  --data-dir /absolute/path/to/kentaur-flow-data
```

Set `KENTAUR_FLOW_ROLE` to the active role preset (for example `custodian`, `research`,
`deep-scan-editor`, `wide-scan-editor`). Without it, the server defaults to `custodian`. Only
Editor presets may call `kentaur_flow_graph_index`; only Researcher, Keeper Agent and Editors may
add Keeper records. Keeper Agent records are mirrored to
`<workspace>/.kentaur-flow/keeper/*.md` plus the JSON Keeper store. The MCP server never exposes
internet/web tools or code-editing tools.

## Role contract for every harness

All harnesses use the canonical skills under `skills/` (installed by each package installer) and
`dsh-delivery-contract`:

- Leader (`kflow`) + Researcher (`research`) are the only internet-enabled roles; Leader never edits
  code and owns G0, ledger and PASS/FAIL. Coordinator (`orchestrator`) coordinates only.
- Only Deep Scan (`deep-scan-editor`, Standard Mode) and Wide Scan (`wide-scan-editor`, PTC Mode)
  editors edit code inside locked scope.
- Pentester (`cybersecurity`) is conditional for security-relevant changes / on demand: read-only,
  safe non-destructive local checks only, own cybersecurity subagents only, separate from QA quality.
- QA/EGM (`egm`, Elephant) owns code execution/codebase and UI/UX quality with a fresh-context
  Tester (`tester`, Goldfish) subagent; Playwright is local-app only.
- Keeper Agent (`custodian`) writes the rulebook, Keeper JSON store and project Markdown knowledge
  base `.kentaur-flow/keeper/`. Trainer (`teaching`) consumes Keeper records/evidence to maintain
  versioned lessons and human-approved prompt/skill update proposals with rollback history.

## Kentaur AI Studio

Use Kentaur AI Studio (`https://github.com/kentaurch/kentaur-ai-studio`) for Designer visual evidence
and local-app preview/screenshot tools. Its harness-agnostic MCP server (workspace-scoped
`kentaur_ai_studio_targets` / `kentaur_ai_studio_screenshot`) can be listed as an additional MCP
server alongside the Kentaur Flow bridge in any MCP-capable harness; live per-harness AI Studio
configuration is **`NOT VERIFIED`** here except for the DSH native plugin.
