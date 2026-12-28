# Harness guide index

Kentaur Flow is harness-agnostic at its core and ships one dedicated guide per supported harness.
Each package guide covers installation, configuration, role boundaries, MCP bridge usage and its
verification status. The main overview is [README.md](../README.md).

| Harness | Code | Guide |
|---|---|---|
| DeepSeek Harness | `DSH` | `dsh-kentaur-flow` ([guide](guides/dsh.md)) |
| OpenCode | `OPD` | `opencode-kentaur-flow` ([guide](../opencode-kentaur-flow/README.md)) |
| OpenHands | `OHD` | `openhands-kentaur-flow` ([guide](../openhands-kentaur-flow/README.md)) |
| OpenHarness | `OHR` | `openharness-kentaur-flow` ([guide](../openharness-kentaur-flow/README.md)) |
| Goose | `GOO` | `goose-kentaur-flow` ([guide](../goose-kentaur-flow/README.md)) |
| Hermes Agent | `HMA` | `hermesagent-kentaur-flow` ([guide](../hermesagent-kentaur-flow/README.md)) |
| OpenClaw | `CLW` | `openclaw-kentaur-flow` ([guide](../openclaw-kentaur-flow/README.md)) |
| Cline | `CLN` | `cline-kentaur-flow` ([guide](../cline-kentaur-flow/README.md)) |

## Shared portable MCP bridge

The six portable packages share `harness-runtime/mcp-server.mjs`. Start a package wrapper with:

```bash
node /absolute/path/to/kentaur-flow/<package>/mcp/server.mjs \
  --workspace /absolute/path/to/project \
  --data-dir /absolute/path/to/kentaur-flow-data
```

Set `KENTAUR_FLOW_ROLE` to the active role preset (`custodian`, `research`, `deep-scan-editor`,
`wide-scan-editor`). The bridge exposes 13 tools for Flow Graph, memory brief, Keeper and rulebook;
it does not expose internet, shell or code-editing tools. Only Editor presets may index the graph;
only Researcher, Keeper Agent and Editors may add Keeper records. Keeper Agent records are mirrored
to `<workspace>/.kentaur-flow/keeper/*.md` plus the JSON Keeper store.

The canonical role contract lives in [skills/dsh-delivery-contract/SKILL.md](../skills/dsh-delivery-contract/SKILL.md);
see the main [README.md](../README.md) for the role, security, model-policy and workflow overview.
