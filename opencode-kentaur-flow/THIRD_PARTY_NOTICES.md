# Third-party notices

`opencode-kentaur-flow` is MIT-licensed (see `LICENSE`).

- **OpenCode** — host runtime/plugin loader (separately installed; this package has no runtime npm dependencies and imports no OpenCode source into its bundle).
- **Kentaur Flow** — the native Flow Graph engine in `src/engine.js` is shared MIT-licensed Kentaur Flow code; DSH-specific Host plugins are not included.
- **Kentaur AI Studio** — optional companion local preview/screenshot plugin (MIT, Kentaur Soft Inc., https://github.com/kentaurch/kentaur-ai-studio); this adapter does not vendor it.
- **Playwright MCP** (`@playwright/mcp`, Apache-2.0, Microsoft) — optional external MCP server that can be configured for QA local-app previews via this plugin's `playwrightMcp` option; only invoked when explicitly enabled by the user.

No third-party source code is vendored in this package.
