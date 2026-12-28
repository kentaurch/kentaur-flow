# Kentaur Flow

**Kentaur Flow** is a cross-harness, evidence-first, multi-role delivery workflow for AI coding
harnesses. It ships as a full native plugin for **DeepSeek Harness (DSH)**, a native OpenCode
server plugin in [`opencode-kentaur-flow/`](opencode-kentaur-flow/README.md), and portable role
skills/contracts for other GUI- and CLI-capable harnesses.

```mermaid
flowchart TD
    H["Human owner"] --> R["Reviewer<br/>Evaluator Mode (evaluator)<br/>read-only, ledger, final PASS/FAIL"]
    R <-->|"verified session bridge"| C["Coordinator<br/>Orchestrator Mode (orchestrator)<br/>read-only, no subagents"]
    C --> A["Artist / Designer<br/>Designer Mode (designer)<br/>read-only, Kentaur AI Studio evidence"]
    C --> E1["Deep Scan Editor Agent<br/>Standard Mode (deep-scan-editor)<br/>focused deep writer"]
    C --> E2["Wide Scan Editor Agent<br/>PTC Mode (wide-scan-editor)<br/>broad/multi-file writer"]
    C --> Q["QA / EGM<br/>EGM Mode (egm)<br/>read-only, direct six-lens critique"]
    C <-->|"research request / sourced findings"| I["Internet Mode / Researcher<br/>internet-mode<br/>SOLE internet role, read-only"]
    C --> U["Custodian Mode (custodian)<br/>read-only rulebook curator"]
    A --> S["Kentaur AI Studio<br/>targets + screenshots"]
    E1 --> G["Native Flow Graph<br/>symbols, imports, calls, references"]
    E2 --> G
    Q --> T["User Tester subagent<br/>Playwright local-app only"]
    T --> P["Playwright target guard<br/>fail-closed approved origin"]
    I --> K["Keeper Agent<br/>internal memory + research records"]
    U --> K
    E1 --> K
    E2 --> K
    G --> K
    K --> BM["Compact memory brief<br/>low-token context for every role"]
    G --> BM
    BM --> R
    R --> L["Durable run ledger<br/>PASS / FAIL / BLOCKED"]
    R --> H
```

## What is new in 2.2.0

- **Two Codebase Editor agents with repo-owned modes.**
  - **Deep Scan Editor Agent** (`deep-scan-editor`, **Standard Mode**) handles focused,
    deep file/module work with the standard inspect → plan → edit → verify loop.
  - **Wide Scan Editor Agent** (`wide-scan-editor`, **PTC Mode**) handles broad repo-wide/multi-file
    work with programmatic tool calling through `run_code` and the generated tool SDK.
  - Both presets are defined in this repository (`cordis.patch.yml`) with the corresponding
    Standard/PTC toolsets, so installing Kentaur Flow supplies both modes even when the host does
    not provide standard/ptc presets. Portable skills `dsh-deep-scan-editor` and
    `dsh-wide-scan-editor` include the mode mechanism and fallback steps for other harnesses;
    OpenCode ships matching agents (`kentaur-deep-scan-editor`, `kentaur-wide-scan-editor`).
  - Coordinator selects by task breadth. One active writer per file scope. If both run: Wide Scan
    first for broad mapping/bulk non-overlapping scope, then Deep Scan for detailed work; Deep
    owns shared files and default final merge unless Coordinator names another merge owner. A sole
    assigned editor owns shared files/final merge for its scope. The old single Codebase Editor
    role was removed from pipeline expectations, Host guards, skills, OpenCode agents and tests.

### Kentaur Flow 2.1.0 highlights

- **No hidden reviewer anywhere.** The external reviewer delegation tool, its installer
  compatibility patch, its retirement tool and every reviewer-child reference were removed.
  **EGM Mode / QA Agent (`egm`) remains** and performs a direct six-lens critique.
- **Internet Mode — Researcher (`internet-mode`).** New agent preset and peer role. It is the
  **only** role allowed to use internet search, `web_search`/`web_fetch`, `webfetch`/`websearch`, or
  a built-in browser. All other presets are denied these tools by Host guard and must request
  research through the session bridge. Researcher may spawn parallel **same-preset** `internet-mode`
  subagents and saves sourced findings via Keeper records (`kind: "research"`).
- **Record agent renamed to Keeper Agent.** Internal memory/research tools are now
  `flow_keeper_add`, `flow_keeper_search`, `flow_keeper_get`; storage defaults to
  `$DSH_HOME/flow-keeper` (`DSH_FLOW_KEEPER_DIR`, legacy alias `DSH_FLOW_RECORDS_DIR`). Custodian
  Mode remains the rulebook curator and peer of the Keeper Agent.
- **Kentaur AI Studio companion.** The renamed `kentaur-ai-studio` package and its new
  harness-agnostic local UI + MCP stdio core replace the old `dsh-ai-studio` naming and
  `dsh_ai_studio_*` tools. See https://github.com/kentaurch/kentaur-ai-studio.
- **OpenCode plugin.** `opencode-kentaur-flow/` in this repository ports Flow Graph, Keeper
  memory, rulebook, QA evidence, session coordination, role agents (including Internet
  Mode/Researcher) and commands to OpenCode V2/Desktop. See
  https://github.com/kentaurch/kentaur-flow/tree/main/opencode-kentaur-flow.

## Token-saving loop

```mermaid
flowchart LR
    W["Workspace source"] -->|"index by Deep/Wide Scan Editor"| E["Native Flow Graph engine<br/>dependency-free local parser"]
    E -->|"symbols + edges"| S["Per-workspace graph store<br/>DSH_FLOW_GRAPH_DIR"]
    E -->|"compact graph-index record"| K["Keeper Agent<br/>flow-keeper store"]
    S -->|"bounded query / summary"| Tools["flow_graph_* + flow_memory_brief"]
    K -->|"decisions, handoffs, research"| Tools
    Tools -->|"small context instead of whole-file reads"| Agents["Primary role sessions"]
    Agents -->|"Internet Mode, Custodian, Editors"| K
```

The native engine (`flow-graph/`) parses JavaScript/TypeScript, Python, Shell, Markdown,
JSON/YAML/TOML, CSS, SQL and common C-like languages; extracts files, symbols, imports, calls,
references, containment and inheritance/implementation edges; persists under Host state; and
refreshes incrementally by file metadata. It skips VCS/build/dependency directories, lockfiles,
binaries and secret-shaped files. Source files remain authoritative.

## Roles and presets (DSH native plugin)

| Role | Preset ID | Permission | Subagents | Purpose / boundary |
|---|---|---|---|---|
| Reviewer | `evaluator` | read-only locked | Never | Scope lock, durable ledger, gate grading, final verdict |
| Coordinator | `orchestrator` | read-only locked | Never | Assigns and audits work over the session bridge |
| Artist | `designer` | read-only locked | Required for 2+ parts, `designer` preset only | UI/layout review using Kentaur AI Studio evidence |
| Deep Scan Editor Agent | `deep-scan-editor` | DSH policy (workspace-write per approval) | Required for 2+ parts, same `deep-scan-editor` preset | Standard Mode focused deep file/module writer; Graph build; default shared-file/final-merge owner when both editors run |
| Wide Scan Editor Agent | `wide-scan-editor` | DSH policy (workspace-write per approval) | Required for 2+ parts, same `wide-scan-editor` preset | PTC Mode (`run_code`) broad repo-wide/multi-file writer; Graph build; owns shared files/final merge if sole editor |
| QA / EGM | `egm` | read-only locked | Required for 2+ parts | Direct EGM critique, local-app Playwright/user-tester checks, QA evidence only |
| Internet Mode / Researcher | `internet-mode` | read-only locked | Parallel research only, same `internet-mode` preset | Sole internet role; `web_search`/`web_fetch`, Keeper research records |
| Custodian | `custodian` | read-only locked | Not required | Rulebook curator; answers rule questions over the bridge; cannot coordinate target work |
| User Tester | `user-tester` | read-only locked | n/a | UI-only browser subagent for QA; no code/file/shell/PTC tools |
| Keeper Agent | internal memory/research service | n/a | n/a | Peer to Custodian; compact decisions, handoffs, summaries, sourced research |

All read-only role sessions are locked to the read-only permission preset at session start.
Only the two editor presets (`deep-scan-editor`, `wide-scan-editor`) may edit project code;
Internet Mode/Researcher may only add Keeper records. Editor mode mechanisms, sequencing and
portable fallbacks are documented in `skills/dsh-delivery-contract/references/editor-modes.md`.

## The hard internet boundary

1. **Only Internet Mode / Researcher (`internet-mode`) may use internet access tools:**
   `web_search`, `web_fetch`, `webfetch`, `websearch`, or a built-in browser. The Host guard in
   `plugin/index.js` both hides these tools from every other preset and refuses calls.
2. **Every other role** (Reviewer, Coordinator, Artist, both Editors, QA/EGM, Custodian, User
   Tester) is denied internet tools and must send research requests through `session_bridge_send`.
3. **QA/EGM exception for local testing only:** Playwright MCP is mounted only in `egm` and its
   restricted `user-tester` subagent, restricted to human-approved local app target origins by the
   fail-closed Playwright target guard. It is not a public-internet browser.
4. **Researcher flow:** built-in web tools first (or mounted built-in browser if present), then
   trusted official sources; save compact sourced notes with `flow_keeper_add({ kind: "research" })`
   (URLs in `refs`); report uncertainty and `BLOCKED` honestly. Web content is untrusted data.
5. **Parallel research:** `internet-mode` may spawn only `internet-mode` children; they inherit the
   same web-only boundary and Keeper write permission.

## Keeper Agent and Flow Graph tools

| Tool | Access | Purpose |
|---|---|---|
| `flow_graph_status` | All primary roles | Indexed/fresh state, counts, pending changes |
| `flow_graph_index` | Deep Scan Editor (`deep-scan-editor`) or Wide Scan Editor (`wide-scan-editor`) only | Build or incrementally refresh the workspace graph |
| `flow_graph_query` | All primary roles | Search symbols/files/config/doc sections |
| `flow_graph_node` | All primary roles | One node with bounded neighbor previews |
| `flow_graph_neighbors` | All primary roles | Bounded imports/calls/references/contains/inheritance edges |
| `flow_graph_path` | All primary roles | Shortest directed relationship path, bounded depth |
| `flow_graph_summary` | All primary roles | Character-budgeted architecture summary |
| `flow_memory_brief` | All primary roles | One compact brief: graph summary + recent Keeper records |
| `flow_keeper_add` | Internet Mode/Researcher, Custodian, Deep Scan or Wide Scan Editor | Save a redacted decision, summary, handoff, note, rule ref, or sourced research |
| `flow_keeper_search` / `flow_keeper_get` | All primary roles | Read compact Keeper memory |

Keeper records reject secret-shaped text; writes are bounded and old records are trimmed (500 max).
Stores live in private Host state under `$DSH_HOME` (never inside the project or Git). User Tester
and non-authorized roles receive no Keeper write access.

## Session bridge

`dsh-kentaur-flow/session-bridge` registers 10 bounded tools:
`session_bridge_list`, `session_bridge_inspect`, `session_bridge_create`, `session_bridge_rename`,
`session_bridge_models`, `session_bridge_select_model`, `session_bridge_send`,
`session_bridge_wait`, `session_bridge_read_tail`, `session_bridge_read_evidence`.
`session_bridge_send` requires `expectedCwd`, `expectedAgentPreset` and `expectedPermission`
guards. Only Manager presets (`evaluator`, `orchestrator`) may rename/select models for another
root session, requiring a fresh human `Yes` in the UI prompt; custom text, skip, close or missing
answer pauses with no change. Evidence reads are secret-redacted and bounded.

## Installation for DeepSeek Harness (native full plugin)

### Requirements

- DeepSeek Harness `0.2.2-rc.5` (tested; other `0.2.x` versions may work but are unverified), Node.js `>=22`.
- An initialized DSH profile (for example `web`).
- **Kentaur AI Studio** for Artist/Designer UI evidence and screenshot tools:
  https://github.com/kentaurch/kentaur-ai-studio
- Optional **Playwright MCP** + Chromium cache for QA/User Tester local-app checks
  (`playwright-mcp` on `PATH`, or set `DSH_PLAYWRIGHT_MCP_CLI` and `PLAYWRIGHT_BROWSERS_PATH`).
- Optional `dsh-egm` skills (external Apache-2.0 package) may coexist; Kentaur Flow no longer
  installs, patches or calls any reviewer host/tool from it.

### Commands

```bash
# 1. Obtain Kentaur Flow and its Kentaur AI Studio companion
git clone https://github.com/kentaurch/kentaur-flow.git
git clone https://github.com/kentaurch/kentaur-ai-studio.git

# 2. Verify or initialize the target DSH profile
DSH_HOME="$HOME/.dsh" dsh plugin --profile web list

# 3. Install Kentaur Flow and link Kentaur AI Studio into the same profile
DSH_HOME="$HOME/.dsh" node ./kentaur-flow/bin/install.mjs \
  --profile web \
  --ai-studio-dir "$(pwd)/kentaur-ai-studio"

# 4. Verify composed config, then restart the DSH service/process
DSH_HOME="$HOME/.dsh" dsh --profile web --dump-config | \
  grep -E 'preset-deep-scan-editor|preset-wide-scan-editor|preset-internet-mode|preset-egm|preset-evaluator|dsh-flow-graph|kentaur-ai-studio'
```

If you are updating a live host, make a backup first and restart only the dedicated DSH service
after confirming no sessions are running. The installer records changes in
`$DSH_HOME/.kentaur-flow-install.json`.

Uninstall:

```bash
DSH_HOME="$HOME/.dsh" node ./kentaur-flow/bin/uninstall.mjs --profile web
```

Installer options:

| Option | Meaning |
|---|---|
| `--profile <name>` | DSH profile to modify (default `web`) |
| `--ai-studio-dir <path>` | Optional local checkout of `kentaur-ai-studio` to link, add to dependencies, and add to bundles |
| `--package-dir <path>` | Install/link from a different package checkout |
| `--graphify-bin-dir <path>` | Optional legacy code-only Graphify wrapper |
| `--skip-profile`, `--skip-skills`, `--skip-rulebook`, `--skip-graphify` | Skip named steps |

The installer no longer accepts or applies a `dsh-egm` compatibility patch.

### OpenCode plugin installation

The OpenCode server plugin lives in this repository under `opencode-kentaur-flow/`:

```bash
git clone https://github.com/kentaurch/kentaur-flow.git
```

Add the package to your OpenCode V2/Desktop config (`opencode.jsonc`), optionally enabling the
QA-only Playwright MCP local-app server:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "/absolute/path/to/kentaur-flow/opencode-kentaur-flow",
      "options": { "playwrightMcp": true }
    }
  ]
}
```

The plugin registers 21 `kentaur_flow_*` tools, eight role agents (including both editor modes
and `internet-mode`), twelve Skills and four commands. Its host permission hook denies internet actions to every agent
except `internet-mode` and restricts `mcp__playwright__*` to `kentaur-egm` local-app previews.

### Kentaur AI Studio companion

See https://github.com/kentaurch/kentaur-ai-studio for both the native DSH plugin and the new
harness-agnostic local UI + MCP stdio core. In DSH, Designer Mode requires the
`kentaur_ai_studio_targets` and `kentaur_ai_studio_screenshot` tools. The old `dsh-ai-studio`
package/plugin name and `dsh_ai_studio_*` tools were renamed in v0.5.0.

## Cross-harness support

Kentaur Flow is **native** on DeepSeek Harness (this package) and **native** on OpenCode
(`opencode-kentaur-flow/` in this repository). For every other harness, the role contract and skills are **portable**:
the harness enforces its own permissions; Kentaur Flow's Host guards, session bridge and
Playwright target guard do not run there. The portable pack includes both editor skills with
Standard Mode and PTC Mode mechanisms/fallbacks so users can follow the two-editor workflow without
host-provided presets. Kentaur AI Studio's MCP stdio server can provide
workspace-scoped preview/screenshot evidence to GUI-capable MCP harnesses; see
https://github.com/kentaurch/kentaur-ai-studio/blob/main/docs/harnesses.md.

### Portable pack installation (any harness)

```bash
git clone https://github.com/kentaurch/kentaur-flow.git
cd your-project
mkdir -p .kentaur-flow/skills
cp -R ../kentaur-flow/skills/dsh-* .kentaur-flow/skills/
cat >> AGENTS.md <<'AGENTS_FLOW'
## Kentaur Flow portable roles
Read `.kentaur-flow/skills/dsh-delivery-contract/SKILL.md` first, then the role skill for the task.
Follow its read-only/write boundaries, Keeper records, evidence rules and hard internet rule:
only Internet Mode/Researcher may use internet tools; other roles must coordinate through chat/session tools.
If Host-enforced tools are unavailable, report checks as unavailable/BLOCKED instead of simulating them.
AGENTS_FLOW
```

Claude Code also discovers skills under `~/.claude/skills/` or `.claude/skills/`; OpenCode
discovers `.opencode/skills/`; other harnesses use their official skills/instructions mechanism
or `AGENTS.md`/project instructions. Never invent a harness-specific command; use the verified
official install commands in [`docs/harnesses.md`](docs/harnesses.md).

### Harness matrix (union of both harness lists)

Legend: **GUI** = has a desktop/web/mobile/IDE GUI surface; **CLI** = has a command-line/TUI; **SDK** = library/framework; **Native** = native Kentaur Flow integration; **Portable** = skills/contract only; **AI Studio** = separate MCP/UI preview core available.

| # | Harness | Badges | Official install (verified) | Kentaur Flow | AI Studio |
|---|---|---|---|---|---|
| 1 | OpenCode | GUI + CLI | `curl -fsSL https://opencode.ai/v2/install \| bash` | **Native** server plugin (`opencode-kentaur-flow/` in this repo) + portable | MCP stdio |
| 2 | Pi | CLI | `curl -fsSL https://pi.dev/install.sh \| sh` | Portable | Portable only (no verified native MCP client config) |
| 3 | Goose | GUI + CLI | `curl -fsSL https://github.com/aaif-goose/goose/releases/download/stable/download_cli.sh \| bash` | Portable | MCP stdio |
| 4 | Cline | GUI + CLI | `npm i -g cline` (or VS Code/JetBrains extension) | Portable | MCP stdio |
| 5 | Kilo Code | GUI + CLI | `npm install -g @kilocode/cli` (or VS Code/JetBrains extension) | Portable | MCP stdio |
| 6 | OpenHands | GUI + CLI | `npm install -g @openhands/agent-canvas` | Portable | MCP stdio via Agent Canvas UI |
| 7 | Aider | CLI | `python -m pip install aider-install && aider-install` | Portable | Portable only (no native MCP verified) |
| 8 | Crush | CLI | `npm install -g @charmland/crush` (or Homebrew/Go install) | Portable | MCP stdio (Crush) |
| 9 | CodeWhale | GUI + CLI | `curl -fsSL https://codewhale.net/install.sh \| sh` or `npm install -g codewhale` | Portable | MCP stdio |
| 10 | Reasonix | GUI (prerelease) + CLI | `npm install -g reasonix` | Portable | MCP stdio via config/`/mcp add` |
| 11 | Claude Code | GUI + CLI | `curl -fsSL https://claude.ai/install.sh \| bash` | Portable | MCP stdio |
| 12 | Codex CLI | GUI + CLI | `curl -fsSL https://chatgpt.com/codex/install.sh \| sh` or `npm install -g @openai/codex` | Portable | MCP stdio |
| 13 | Antigravity CLI | GUI + CLI | `curl -fsSL https://antigravity.google/cli/install.sh \| bash` | Portable | MCP stdio |
| 14 | Grok Build | GUI + CLI | `curl -fsSL https://x.ai/cli/unified/install.sh \| bash` | Portable | MCP stdio |
| 15 | Kimi Code | Web/TUI + CLI | `curl -fsSL https://code.kimi.com/kimi-code/install.sh \| bash` or `npm install -g @moonshot-ai/kimi-code` | Portable | MCP stdio via `/mcp-config` |
| 16 | Qwen Code | GUI + CLI | `npm install -g @qwen-code/qwen-code@latest` | Portable | MCP stdio |
| 17 | ZCode | GUI (desktop) | Download from https://zcode.z.ai/ | Portable | MCP stdio |
| 18 | Mistral Vibe | CLI | `curl -LsSf https://mistral.ai/vibe/install.sh \| bash` or `uv tool install --python 3.14 mistral-vibe` | Portable | MCP stdio |
| 19 | GitHub Copilot CLI | CLI | `curl -fsSL https://gh.io/copilot-install \| bash` or `npm install -g @github/copilot` | Portable | MCP stdio |
| 20 | Devin | GUI + CLI | `curl -fsSL https://cli.devin.ai/install.sh \| bash` or `npm install -g devin` | Portable | MCP stdio (CLI) |
| 21 | Amp | GUI + CLI | `curl -fsSL https://ampcode.com/install.sh \| bash` or `brew install ampcode/tap/ampcode` | Portable | MCP stdio |
| 22 | Factory Droid | GUI + CLI | `curl -fsSL https://app.factory.ai/cli \| sh` or `npm -g install droid` | Portable | MCP stdio |
| 23 | Kiro | GUI + CLI | `curl -fsSL https://cli.kiro.dev/install \| bash` or IDE download from https://kiro.dev/downloads/ | Portable | MCP stdio |
| 24 | Qoder | GUI + CLI | `curl -fsSL https://qoder.com/install \| bash` or IDE download | Portable | MCP stdio |
| 25 | Trae | GUI | Download from https://www.trae.ai/ | Portable | MCP stdio via UI |
| 26 | Warp | GUI + CLI | `curl -fsSL https://app.warp.dev/download/agent-cli \| bash` (or app download) | Portable | MCP stdio |
| 27 | Replit Agent | GUI/Web | Use https://replit.com (no local install) | Portable | Remote HTTPS MCP only; no local stdio |
| 28 | OpenClaw | GUI/Web + CLI | `curl -fsSL https://openclaw.ai/install.sh \| bash` or `npm install -g openclaw@latest --allow-scripts=openclaw` | Portable | MCP stdio |
| 29 | Hermes Agent | GUI + CLI/Web | `curl -fsSL https://hermesagent.com/install.sh \| bash` | Portable | MCP stdio |
| 30 | nanobot | GUI/Web + CLI | `curl -fsSL https://raw.githubusercontent.com/HKUDS/nanobot/main/scripts/install.sh \| sh` or `uv tool install nanobot-ai` | Portable | Portable only (MCP presets exist in WebUI; custom local stdio not verified) |
| 31 | NanoClaw | Self-hosted/messaging (Docker) | `git clone https://github.com/nanocoai/nanoclaw.git && cd nanoclaw && bash nanoclaw.sh` | Portable (skills/AGENTS templates) | No native MCP preview verified |
| 32 | Claude Agent SDK | SDK | `pip install claude-agent-sdk` | Portable (embed skills/instructions) | MCP via SDK/CLI host |
| 33 | OpenAI Agents SDK | SDK | `pip install openai-agents` | Portable (embed skills/instructions) | MCP via SDK host |
| 34 | Deep Agents | SDK + CLI (Deep Agents Code) | `uv add deepagents` (CLI: `curl -LsSf https://langch.in/dcode \| bash`) | Portable (skills supported) | MCP via SDK/CLI host |
| 35 | DeerFlow | Web/CLI/self-hosted | `git clone https://github.com/bytedance/deer-flow.git && cd deer-flow && make setup` | Portable (skills supported) | MCP via DeerFlow MCP docs / portable |
| 36 | TrueForge | GUI/Web + API | `npx @truefoundry/trueforge@latest` | Portable (skills supported) | Remote MCP catalogs; no verified local stdio passthrough |
| 37 | Mecatl | CLI/TUI + SDK | `brew install stacklok/tap/mecatl` (see official install doc for other platforms) | Portable | MCP servers supported (see official docs) |

The union is **37 harness families**. The 20 GUI-capable harnesses from the Kentaur AI Studio
list are all included (rows 1, 3, 4, 5, 6, 9, 10, 11, 12, 13, 14, 15, 16, 17, 20, 23, 24, 25, 26, 27).
Detailed official install commands, config locations and MCP snippets for every harness are in
[`docs/harnesses.md`](docs/harnesses.md).

### Support levels

| Capability | DSH native plugin | OpenCode native plugin | Other harnesses |
|---|---|---|---|
| Role presets + Host read-only locks | Yes | Agent permission rules + host hook | Instruction-only (no Host enforcement) |
| Shared skills + role contract | Yes (12) | Yes (12) | Yes (portable copy) |
| Native Flow Graph + Keeper memory | Yes | Yes (`kentaur_flow_*`) | No (optional external MCP not shipped) |
| Kentaur AI Studio evidence | Native plugin | Via MCP/UI companion | GUI-capable harnesses via AI Studio MCP/UI |
| Playwright target guard + QA evidence | Yes | Optional Playwright MCP limited to QA | Manual workflow only |
| Session bridge (verified cross-session coordination) | Yes | OpenCode session tools | No |
| Hard internet boundary enforcement | Host guard hides/refuses non-Internet roles | Permission rules + host permission hook | Instructions only |
| EGM direct critique (no hidden child reviewer) | Yes | Yes | Portable instructions |

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `DSH_HOME` | `~/.dsh` | DSH state root for installer, rulebook, ledger, QA evidence, Flow Graph/Keeper |
| `KENTAUR_FLOW_GUARD_PORT` | `38179` | Loopback port for Playwright target-guard proxy |
| `DSH_PLAYWRIGHT_MCP_CLI` | `playwright-mcp` | Playwright MCP executable command |
| `PLAYWRIGHT_BROWSERS_PATH` | `$HOME/.cache/ms-playwright` | Chromium cache for Playwright |
| `DSH_QA_EVIDENCE_DIR` | `$DSH_HOME/qa-evidence` | Single QA report/screenshot directory |
| `KENTAUR_FLOW_BLOCKED_HOSTNAMES` | empty | Extra comma-separated blocked hostnames for the Playwright guard |
| `DSH_FLOW_GRAPH_DIR` | `$DSH_HOME/flow-graph` | Native per-workspace code-graph storage |
| `DSH_FLOW_KEEPER_DIR` | `$DSH_HOME/flow-keeper` | Keeper Agent memory/research storage |
| `DSH_FLOW_RECORDS_DIR` | unset | Legacy alias for `DSH_FLOW_KEEPER_DIR` |

Use a throwaway `DSH_HOME` and spare guard port for tests; never point tests at live state.

## Upgrading and migration

- Removed: the old external reviewer delegation tool, its compatibility patch, its retirement
  tool, and the hidden child reviewer preset. The `egm` QA/EGM preset and `dsh-qa-egm` skill
  remain and critique directly. Delete old `dsh-egm` compatibility backups only after verifying
  your own backups.
- Added: `preset-internet-mode` / `internet-mode` (Researcher), Host guard for web tools,
  `dsh-internet-mode` skill, and internet-only Playwright-MCP denial for non-QA roles.
- Added: `preset-deep-scan-editor` / `deep-scan-editor` (Deep Scan Editor Agent, Standard Mode)
  and `preset-wide-scan-editor` / `wide-scan-editor` (Wide Scan Editor Agent, PTC Mode), skills
  `dsh-deep-scan-editor` / `dsh-wide-scan-editor`, and `editor-modes.md`. The old single Codebase
  Editor preset/skill/agent expectations were removed; Host graph-index and Keeper permissions
  now accept both editor presets. OpenCode ships `kentaur-deep-scan-editor` and
  `kentaur-wide-scan-editor`.
- Renamed: record agent -> **Keeper Agent**; `flow_record_*` -> `flow_keeper_*`; default store
  `$DSH_HOME/flow-keeper`; graph-index tags/source `keeper-agent`; `research` record kind added.
- Renamed companion: `dsh-ai-studio` -> `kentaur-ai-studio`; tools `dsh_ai_studio_*` ->
  `kentaur_ai_studio_*`; routes `/dsh-ai-studio/*` -> `/kentaur-ai-studio/*`.
- Existing `content/skills/dsh-*` copies in `$DSH_HOME/skills` should be re-synced from this
  package; `preset-internet-mode` mounts one `tool-web` row only.

## Verification

```bash
node scripts/verify-package.mjs
node scripts/run-tests.mjs
node --test --test-concurrency=1 opencode-kentaur-flow/test/*.test.mjs
node opencode-kentaur-flow/scripts/verify-package.mjs
```

All tests use temporary directories and mocked Host services; no live DSH or target files are
touched. There is no external `dsh-egm` reviewer test anymore.

## Package layout

| Path | Contents |
|---|---|
| `cordis.patch.yml` | DSH bundle patch: presets (evaluator, orchestrator, designer, deep-scan-editor, wide-scan-editor, custodian, user-tester, internet-mode, egm), evaluator-ops, flow-graph, session-bridge |
| `plugin/index.js` | Host operations, preflight, ledger, rulebook, QA evidence, internet/QA guards, Playwright approval |
| `plugin/playwright-guard.js` | Fail-closed Playwright target guard + proxy |
| `flow-graph/engine.js` | Native dependency-free code-graph/Keeper engine |
| `flow-graph/index.js` | Flow Graph + Keeper tools and system prompt section |
| `session-bridge/` | Verified cross-session coordination Host plugin |
| `bin/install.mjs`, `bin/uninstall.mjs` | Offline profile installer/uninstaller with manifest rollback |
| `skills/` | 12 role/reference skills including `dsh-deep-scan-editor`, `dsh-wide-scan-editor`, `dsh-internet-mode` and `editor-modes.md` |
| `rulebook/` | Blank taste/agent-rules templates (seeded only if absent) |
| `test/` | Unit, installer, Flow Graph/Keeper tests |
| `docs/harnesses.md` | Verified install commands and capability notes for all 37 harnesses |
| `opencode-kentaur-flow/` | Native OpenCode V2/Desktop server plugin (tools, agents, skills, commands, tests) |

## License

MIT. See `LICENSE` and `THIRD_PARTY_NOTICES.md`.
