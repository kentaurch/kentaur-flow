# Third-party dependencies

`dsh-kentaur-flow` does not vendor third-party source code. It integrates with
the following separately installed components; their licenses and terms remain
their own:

- **DeepSeek Harness (DSH)** — host runtime and preset/tool plugin packages
  (`@deepseek-ai/dsh-*`). Install a compatible DSH release separately.
- **dsh-egm** (Apache-2.0, author dryw, https://github.com/dryw/dsh-egm) —
  optional external dependency providing `egm_reviewer`. `compat/apply-dsh-egm-compat.mjs`
  applies a minimal idempotent compatibility patch to a separately installed
  copy so fresh read-only reviewers run without any dedicated child preset;
  it does not redistribute dsh-egm.
- **Playwright MCP** (`@playwright/mcp`, Apache-2.0, Microsoft) — optional
  external browser MCP server used by QA/EGM and User Tester presets.
- **dsh-ai-studio** (MIT, Kentaur Soft Inc.,
  https://github.com/kentaurch/dsh-ai-studio) — companion external DSH plugin
  for workspace-scoped live preview and screenshot evidence. Designer Mode
  requires its `dsh_ai_studio_targets` and `dsh_ai_studio_screenshot` tools.
- **Legacy Graphify / dsh-graphify** — not required by Kentaur Flow. The native
  built-in Flow Graph engine (`flow-graph/`) is original MIT-licensed code with
  no external runtime. A previously installed Graphify plugin/runtime is left
  untouched if present, and the optional `bin/graphify-code-only` compatibility
  wrapper still expects a separately installed `graphify` executable if used.

Refer to each component's own license for redistribution and modification
terms.
