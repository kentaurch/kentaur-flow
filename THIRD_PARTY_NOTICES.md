# Third-party dependencies

`dsh-kentaur-flow` does not vendor third-party source code. It integrates with
the following separately installed components; their licenses and terms remain
their own:

- **DeepSeek Harness (DSH)** — host runtime and preset/tool plugin packages
  (`@deepseek-ai/dsh-*`). Install a compatible DSH release separately.
- **Playwright MCP** (`@playwright/mcp`, Apache-2.0, Microsoft) — optional
  external browser MCP server used by QA/EGM and Tester presets for
  local-app UI checks.
- **Kentaur AI Studio** (MIT, Kentaur Soft Inc.,
  https://github.com/kentaurch/kentaur-ai-studio) — companion external plugin
  for workspace-scoped live preview and screenshot evidence. Designer Mode
  requires its `kentaur_ai_studio_targets` and `kentaur_ai_studio_screenshot` tools.
- **Legacy Graphify / dsh-graphify** — not required by Kentaur Flow. The native
  built-in Flow Graph engine (`flow-graph/`) is original MIT-licensed code with
  no external runtime. A previously installed Graphify plugin/runtime is left
  untouched if present, and the optional `bin/graphify-code-only` compatibility
  wrapper still expects a separately installed `graphify` executable if used.

Refer to each component's own license for redistribution and modification
terms.


## Brand marks and logos used in documentation

The SVG/PNG logo files under `docs/assets/logos/` are reproductions of official upstream brand
marks used for identification and documentation only. They are not part of Kentaur Flow code,
are not endorsed by the upstream projects unless stated, and remain subject to their owners'
licenses and trademark policies. Retrieved 2026-12-28 from the upstream repositories:

| Asset | Upstream source | Upstream license |
|---|---|---|
| `deepseek-harness.svg` | `deepseek-ai/deepseek-harness` (`apps/desktop/resources/icon.svg`) | MIT |
| `opencode.svg` | `sst/opencode` (`services/site/public/brand/files/opencode-logo-light-square.svg`) | MIT |
| `openhands.svg` | `OpenHands/OpenHands` (`public/favicon.svg`) | MIT |
| `openharness.svg` / `openharness.png` | `HKUDS/OpenHarness` (`assets/logo.png`; PNG resized and wrapped as SVG to preserve the raster artwork) | MIT |
| `goose.svg` | `aaif-goose/goose` (`documentation/static/img/logo.svg`) | Apache-2.0 |
| `hermes-agent.svg` | `NousResearch/hermes-agent` (`assets/icon-master-dark.svg`) | Other (GitHub API reports `NOASSERTION`; see upstream `LICENSE`) |
| `openclaw.svg` | `openclaw/openclaw` (`apps/macos/Icon.icon/Assets/molty.svg`) | MIT |
| `cline.svg` | `cline/cline` (`assets/branding/logos/cline-icon-dark.svg`) | Apache-2.0 |
| `kentaur-ai-studio.svg` | `kentaurch/kentaur-ai-studio` (`icon.svg`) | MIT |

The Kentaur Flow wordmark and ocean-wave marks under `docs/assets/branding/` are original
MIT-licensed artwork for this repository.
