# Kentaur Flow

Kentaur Flow is a multi-role, evidence-first delivery workflow for DeepSeek Harness (DSH), packaged as the installable `dsh-kentaur-flow` plugin bundle. It combines dedicated agent presets, Host operations tools, a native token-saving code-graph engine, an internal record-agent memory layer, a session bridge, a fail-closed Playwright target guard, role/UI-audit skills, blank universal rulebook templates, and companion DSH AI Studio evidence support.

The package identifier is `dsh-kentaur-flow`; the product and documentation name is **Kentaur Flow**.

## Architecture at a glance

```mermaid
flowchart TD
    H["Human owner"] --> R["Reviewer<br/>preset: evaluator<br/>read-only, ledger + verdict"]
    R <-->|"verified session bridge"| C["Coordinator<br/>preset: orchestrator<br/>read-only"]
    C --> A["Artist / Designer<br/>preset: designer<br/>read-only, AI Studio evidence"]
    C --> E["Codebase Editor<br/>preset: ptc<br/>sole writer"]
    C --> Q["QA / EGM<br/>preset: egm<br/>read-only + fresh egm_reviewer children"]
    C --> U["Custodian<br/>preset: custodian<br/>rulebook + record memory"]
    A --> S["DSH AI Studio<br/>targets + screenshots"]
    E --> G["Native Flow Graph<br/>symbols, imports, calls, references"]
    Q --> T["User Tester subagent<br/>browser-only"]
    T --> P["Playwright target guard<br/>fail-closed approved origin"]
    U --> M["Internal record agent<br/>decisions, summaries, handoffs"]
    G --> M
    M --> BM["Compact memory brief<br/>low-token context for all roles"]
    G --> BM
    BM --> R
    R --> L["Durable run ledger<br/>PASS / FAIL / BLOCKED"]
    R --> H
```

### Token-saving loop (native, no external graph runtime)

```mermaid
flowchart LR
    W["Workspace source"] -->|"index by Editor (ptc)"| E["Native Flow Graph engine<br/>local AST/lexical parser"]
    E -->|"symbols + edges"| S["Per-workspace graph store<br/>DSH_HOME/flow-graph"]
    E -->|"compact graph-index record"| RA["Internal record agent"]
    S -->|"bounded query / summary"| Tools["flow_graph_* + flow_memory_brief"]
    RA -->|"compact decisions + handoffs"| Tools
    Tools -->|"small context instead of full-file reads"| Agents["Primary role sessions"]
    Agents -->|"Custodian / Editor"| RA
```

The native engine is dependency-free Node.js code in `flow-graph/`. It parses JavaScript/TypeScript, Python, Shell, Markdown, JSON/YAML/TOML, CSS, SQL, and common C-like languages; extracts files, symbols, imports, calls, references, containment, inheritance/implementation edges; persists under the Host DSH state directory; and refreshes incrementally by file metadata. It skips VCS/build/dependency directories, lockfiles, binaries, and secret-shaped files (`.env*`, keys, certificates, databases). Source files remain authoritative.

## Roles and presets

| Role | Preset ID | Permission | Purpose |
|---|---|---|---|
| Reviewer | `evaluator` | read-only | Scope lock, evidence ledger, gate grading, final verdict |
| Coordinator | `orchestrator` | read-only | Assigns and audits work over the session bridge |
| Artist | `designer` | read-only | UI/layout review using DSH AI Studio evidence |
| Codebase Editor | `ptc` | DSH policy (typically full access) | Sole writer inside an approved scope; required subagents |
| QA / EGM | `egm` | read-only | Fresh `egm_reviewer` Goldfish critics, Playwright/user-tester UI checks, QA evidence only |
| User Tester | `user-tester` | read-only | Browser-only UI subagent for QA |
| Custodian | `custodian` | read-only | Rulebook recorder and Flow record-memory curator; rule writes require exact UI Approve |

`egm_reviewer` starts a fresh read-only child with a Host-enforced read/search allowlist and reviewer persona. It requires **no separate child preset**.

The bundle also registers:

- **Evaluator operations plugin** (`dsh-kentaur-flow/evaluator-ops`): 14 Host tools for preflight, durable run ledger, unified rulebook, QA evidence writer, Playwright target approval/guard and reviewer retirement.
- **Native Flow Graph plugin** (`dsh-kentaur-flow/flow-graph`): 11 Host tools for local indexing, graph queries, compact memory briefs and record-agent memory.
- **Session bridge plugin** (`dsh-kentaur-flow/session-bridge`): 10 bounded tools for verified coordination between root DSH sessions.

## Native Flow Graph and record memory

| Tool | Access | Purpose |
|---|---|---|
| `flow_graph_status` | All primary roles | Indexed/fresh state, counts, pending changes |
| `flow_graph_index` | Codebase Editor (`ptc`) only | Build or incrementally refresh the workspace graph |
| `flow_graph_query` | All primary roles | Search symbols/files/config/doc sections |
| `flow_graph_node` | All primary roles | One node with bounded neighbor previews |
| `flow_graph_neighbors` | All primary roles | Bounded imports/calls/references/contains/inheritance edges |
| `flow_graph_path` | All primary roles | Shortest directed relationship path, bounded depth |
| `flow_graph_summary` | All primary roles | Character-budgeted architecture summary |
| `flow_memory_brief` | All primary roles | One compact brief: graph summary + recent records |
| `flow_record_add` | Custodian or Editor | Save a redacted decision, summary, handoff, note or rule ref |
| `flow_record_search` / `flow_record_get` | All primary roles | Read compact record-agent memory |

Record writes reject secret-shaped text and are capped (500 records max). Graph/record stores are private Host state under `DSH_HOME` (never inside the project and never required in Git). User Tester and fresh `egm_reviewer` children receive no Flow Graph/record tools.

## Installation for DeepSeek Harness (native full plugin)

### Requirements

- DeepSeek Harness `0.2.2-rc.5` (tested; other versions may work but are unverified), Node.js `>=22`.
- An initialized DSH web profile (or choose another profile name).
- **DSH AI Studio** for Designer/Artist UI evidence and screenshot tools; install the companion plugin from [https://github.com/kentaurch/dsh-ai-studio](https://github.com/kentaurch/dsh-ai-studio).
- Optional **dsh-egm** (external Apache-2.0 package) for `egm_reviewer` Goldfish reviews. The installer applies an idempotent compatibility patch to an installed copy; it does not vendor third-party code.
- Optional **Playwright MCP** + Chromium cache for QA/User Tester browser checks (`playwright-mcp` on `PATH`, or set `DSH_PLAYWRIGHT_MCP_CLI` and `PLAYWRIGHT_BROWSERS_PATH`).
- No external code-graph runtime, Python environment, or API key is needed for the native Flow Graph engine.

### Commands

```bash
# 1. Obtain Kentaur Flow and its AI Studio companion
git clone https://github.com/kentaurch/kentaur-flow.git
git clone https://github.com/kentaurch/dsh-ai-studio.git

# 2. Initialize or verify the target DSH profile
DSH_HOME="$HOME/.dsh" dsh plugin --profile web list

# 3. Install Kentaur Flow and link AI Studio into the same DSH profile
DSH_HOME="$HOME/.dsh" node ./kentaur-flow/bin/install.mjs \
  --profile web \
  --ai-studio-dir "$(pwd)/dsh-ai-studio"

# 4. Verify the composed profile, then restart DSH
DSH_HOME="$HOME/.dsh" dsh --profile web --dump-config | \
  grep -E 'preset-egm|preset-evaluator|dsh-flow-graph|dsh-ai-studio'
```

Restart the DSH service/process after installing. The installer records changes in `<DSH_HOME>/.kentaur-flow-install.json`; uninstall with:

```bash
DSH_HOME="$HOME/.dsh" node ./kentaur-flow/bin/uninstall.mjs --profile web
```

Installer options:

| Option | Meaning |
|---|---|
| `--profile <name>` | DSH profile to modify (default `web`) |
| `--ai-studio-dir <path>` | Optional local checkout of `dsh-ai-studio` to link, add to `dependencies`, and add to `dsh.profile.bundles` |
| `--dsh-egm-dir <path>` | Optional explicit external `dsh-egm` location for the idempotent reviewer compatibility patch |
| `--package-dir <path>` | Install/link from a different package checkout |
| `--skip-profile`, `--skip-skills`, `--skip-rulebook`, `--skip-compat` | Skip the named step |

### DSH AI Studio (companion plugin)

DSH AI Studio is maintained separately at **https://github.com/kentaurch/dsh-ai-studio**. It provides the workspace-scoped live preview, `dsh_ai_studio_targets`, and `dsh_ai_studio_screenshot` evidence tools required by Artist/Designer Mode.

Install it together with Kentaur Flow using `--ai-studio-dir` above, or install it standalone into the same DSH profile after cloning:

```bash
DSH_HOME="$HOME/.dsh" dsh plugin --profile web add link:"$PWD/dsh-ai-studio"
```

Keep both packages on the same DSH profile; the `dsh-ai-studio` dependency and bundle entry are recorded together by the Kentaur installer.

## Portable installation for other harnesses

DSH is the only harness with the full native Host plugin (presets, `evaluator_*`, `flow_graph_*`, session bridge, Playwright guard, QA ledger). For other tools, the skills and workflow contract are portable; copy them into the tool's skill/instruction directory and use the shared `dsh-delivery-contract` role contract manually. DSH-only tools are marked unavailable rather than simulated.

### Claude (Claude Code, Claude Desktop, Claude.ai)

```bash
# Claude Code: install the shared skills for your user
mkdir -p "$HOME/.claude/skills"
cp -R ./kentaur-flow/skills/dsh-* "$HOME/.claude/skills/"
claude
# Then ask Claude to load dsh-delivery-contract and the role skill you need.
```

- **Claude Code:** use the command above; project-local skills also work in `.claude/skills/`.
- **Claude Desktop / Claude.ai:** create/select a Project, attach or paste `skills/dsh-delivery-contract/SKILL.md` plus the desired role skill(s), and paste the portable role boundary (Reviewer/Coordinator/Artist/Editor/QA/Custodian) into Project instructions. Native DSH presets, Host tools, AI Studio, and the session bridge are unavailable there.

### ChatGPT / OpenAI Codex

```bash
# OpenAI Codex CLI: put skills beside the repo and point AGENTS.md at the workflow
mkdir -p .kentaur-flow/skills
cp -R ./kentaur-flow/skills/dsh-* .kentaur-flow/skills/
cat >> AGENTS.md <<'EOF'
## Kentaur Flow portable roles
Read `.kentaur-flow/skills/dsh-delivery-contract/SKILL.md` first, then the role skill for the task.
Follow its read-only/write boundaries and evidence rules. DSH Host tools are not available here; report unavailable checks honestly.
EOF
codex
```

- **ChatGPT Desktop / web:** create a Project or Custom GPT, upload/attach the relevant `skills/dsh-*` files, and paste the shared contract into instructions. These surfaces cannot execute the DSH plugin tools.
- **OpenAI Codex CLI:** the `AGENTS.md` + `.kentaur-flow/skills/` pattern above works in any project.

### OpenCode

```bash
# OpenCode: project-local portable skills + agent instructions
mkdir -p .opencode/skills
cp -R ./kentaur-flow/skills/dsh-* .opencode/skills/
cat >> AGENTS.md <<'EOF'
## Kentaur Flow portable roles
Load `.opencode/skills/dsh-delivery-contract/SKILL.md` and the required role skill before acting.
Use the same scope, evidence, redaction and approval rules. DSH-only tools are unavailable unless a compatible MCP/plugin provides them.
EOF
opencode
```

### Other harnesses and frameworks

For Cursor, Gemini CLI, Continue, custom agent frameworks, or any MCP-capable client, copy `skills/dsh-*` into the framework's instruction/skill directory (or attach the files to its project context) and add the shared contract to its `AGENTS.md`/system prompt. If the framework supports MCP, expose only tools you trust and keep the same read-only/write separation. No framework outside DSH gets native Host enforcement automatically.

### Support matrix

| Capability | DSH (native) | Claude Code | ChatGPT / Codex | OpenCode | Other |
|---|---|---|---|---|---|
| Role presets & read-only Host locks | Yes | No (instructions) | No (instructions) | No (instructions) | No (instructions) |
| Shared skills + workflow contract | Yes | Yes | Yes (files/Project) | Yes | Yes |
| Native Flow Graph + record memory | Yes | No (DSH Host only) | No | No | Optional via external MCP |
| DSH AI Studio evidence | Yes | No | No | No | No |
| Playwright target guard / QA ledger | Yes | No | No | No | Manual workflow only |
| Session bridge | Yes | No | No | No | No |

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `DSH_HOME` | `~/.dsh` | DSH state root for installer, rulebook, ledger, QA evidence, Flow Graph and records |
| `KENTAUR_FLOW_GUARD_PORT` | `38179` | Loopback port for the Playwright target-guard proxy |
| `DSH_PLAYWRIGHT_MCP_CLI` | `playwright-mcp` | Playwright MCP executable command |
| `PLAYWRIGHT_BROWSERS_PATH` | `$HOME/.cache/ms-playwright` | Chromium cache for Playwright |
| `DSH_QA_EVIDENCE_DIR` | `$DSH_HOME/qa-evidence` | Single QA report/screenshot directory |
| `KENTAUR_FLOW_BLOCKED_HOSTNAMES` | empty | Optional comma-separated extra blocked hostnames for the guard |
| `DSH_FLOW_GRAPH_DIR` | `$DSH_HOME/flow-graph` | Native per-workspace code-graph storage |
| `DSH_FLOW_RECORDS_DIR` | `$DSH_HOME/flow-records` | Internal record-agent memory storage |
| `DSH_EGM_DIR` | auto-detected link | Optional external `dsh-egm` location for compatibility testing |

Use a throwaway `DSH_HOME` and spare guard port for tests; never point test runs at live state or credentials.

## Upgrading and migration

This release renames the QA/EGM preset ID from the legacy short name to `egm` and removes the separate read-only reviewer preset. Fresh `egm_reviewer` children are isolated without a user-facing preset. Existing DSH profiles should update the `dsh-kentaur-flow` package link/install and restart DSH; the old preset is no longer registered. The companion AI Studio repository is separate and can be linked with `--ai-studio-dir` or `dsh plugin add`.

## Verification

```bash
node scripts/verify-package.mjs
node scripts/run-tests.mjs
```

Optional external `dsh-egm` reviewer-isolation check:

```bash
DSH_EGM_DIR=/path/to/dsh-egm node scripts/run-tests.mjs
```

## Package layout

| Path | Contents |
|---|---|
| `cordis.patch.yml` | DSH bundle patch: presets, ops, Flow Graph, session bridge |
| `plugin/index.js` | Host operations, ledger, rulebook, QA evidence, Playwright approval |
| `plugin/playwright-guard.js` | Fail-closed Playwright target guard + proxy |
| `flow-graph/engine.js` | Native dependency-free code-graph/index/record engine |
| `flow-graph/index.js` | Host Flow Graph + record-agent tools and prompt section |
| `session-bridge/` | Verified cross-session coordination Host plugin |
| `compat/apply-dsh-egm-compat.mjs` | Idempotent external dsh-egm reviewer compatibility patch |
| `bin/install.mjs`, `bin/uninstall.mjs` | Offline profile installer/uninstaller with manifest rollback |
| `skills/` | Shared contract + role skills |
| `rulebook/` | Blank taste/agent-rules templates (seeded only if absent) |
| `test/` | Unit, installer, compatibility and graph tests |

## License

MIT. See `LICENSE` and `THIRD_PARTY_NOTICES.md`.
