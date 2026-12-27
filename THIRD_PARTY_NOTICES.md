# Third-party dependencies

`dsh-kentaur-flow` does not vendor third-party source code. It integrates with
the following separately installed components; their licenses and terms remain
their own:

- **DeepSeek Harness (DSH)** — host runtime and preset/tool plugin packages
  (`@deepseek-ai/dsh-*`). Install a compatible DSH release separately.
- **dsh-egm** (Apache-2.0, author dryw, https://github.com/dryw/dsh-egm) —
  optional external dependency providing `egm_reviewer` and the read-only
  `egr-readonly` Goldfish workflow. `compat/apply-dsh-egm-compat.mjs` applies a
  minimal idempotent API-compatibility patch to a separately installed copy;
  it does not redistribute dsh-egm.
- **Playwright MCP** (`@playwright/mcp`, Apache-2.0, Microsoft) — optional
  external browser MCP server used by QA/EGM and User Tester presets.
- **dsh-ai-studio** — optional external DSH AI Studio plugin; Designer Mode
  requires its `dsh_ai_studio_targets` and `dsh_ai_studio_screenshot` tools.
- **Graphify / dsh-graphify** — optional external Graphify runtime and DSH
  plugin for code knowledge-graph queries. The bundled lightweight
  `bin/graphify-code-only` wrapper is our own MIT-licensed launcher and expects
  a separately installed `graphify` executable.

Refer to each component's own license for redistribution and modification
terms.
