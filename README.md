# Kentaur Flow

**Kentaur Flow** is a cross-harness, evidence-first, multi-role delivery workflow for AI coding
harnesses. It ships as a full native plugin for **DeepSeek Harness (DSH)**, a native OpenCode
server plugin in [`opencode-kentaur-flow/`](https://github.com/kentaurch/kentaur-flow/tree/main/opencode-kentaur-flow),
a cross-harness session bridge with live **OpenCode Desktop** and **Claude Code / Codex** CLI
adapters, and portable role skills/contracts for every other GUI- and CLI-capable harness.

```mermaid
flowchart TD
    H["Human owner"] --> R["Leader<br/>KFlow Mode (kflow)<br/>read-only, ledger, final PASS/FAIL"]
    R <-->|"verified cross-harness bridge"| C["Coordinator<br/>Orchestrator Mode (orchestrator)<br/>read-only, creates/renames role sessions"]
    C --> A["Designer<br/>Designer Mode (designer)<br/>read-only, Kentaur AI Studio evidence"]
    C --> E1["Deep Scan Editor<br/>Standard Mode (deep-scan-editor)<br/>focused deep writer"]
    C --> E2["Wide Scan Editor<br/>PTC Mode (wide-scan-editor)<br/>broad/multi-file writer"]
    C --> Q["QA (Elephant)<br/>EGM Mode (egm)<br/>read-only, EGM memory, Playwright, final judgment"]
    Q --> T["Tester (Goldfish) subagent<br/>tester: fresh context, QA-scoped Playwright"]
    C <-->|"research request / sourced findings"| I["Researcher<br/>Research Mode (research)<br/>SOLE internet role, read-only"]
    C --> U["Keeper Agent<br/>Custodian Mode (custodian)<br/>read-only rulebook + Keeper records"]
    A --> S["Kentaur AI Studio<br/>targets + screenshots"]
    E1 --> G["Native Flow Graph<br/>symbols, imports, calls, references"]
    E2 --> G
    T --> P["Playwright target guard<br/>fail-closed approved local origin"]
    I --> K["Keeper records<br/>flow_keeper_* memory/research store"]
    U --> K
    E1 --> K
    E2 --> K
    G --> K
    K --> BM["Compact memory brief<br/>low-token context for every role"]
    G --> BM
    BM --> R
    R --> L["Durable kflow run ledger<br/>PASS / FAIL / BLOCKED"]
    R --> H
```

## What is new in 2.3.0

- **Cross-harness chat-session bridge.** The DSH Host bridge now registers **11 bounded tools**
  (`session_bridge_harnesses`, `session_bridge_list`, `session_bridge_inspect`,
  `session_bridge_create`, `session_bridge_rename`, `session_bridge_models`,
  `session_bridge_select_model`, `session_bridge_send`, `session_bridge_wait`,
  `session_bridge_read_tail`, `session_bridge_read_evidence`). Every target tool accepts optional
  `harness` (`dsh`, `opencode`/`opd`, `claude-code`/`clc`, `codex`/`cdx`; default `dsh`).
  - **DSH** uses the full live Host session controller (visible UI prompts, cold-session resume).
  - **OpenCode Desktop** uses the live OpenCode server HTTP API (`KENTAUR_FLOW_OPENCODE_URL` plus
    auth env): list, inspect, create, rename, prompt, wait, model catalog and session-local model
    selection with read-back.
  - **Claude Code / Codex** are CLI adapters with honest limits: they prompt/resume sessions
    created through this Host process (session metadata is persisted under
    `KENTAUR_FLOW_CLI_SESSIONS_DIR`/`$DSH_HOME/kflow-cli-sessions` with secrets redacted, so
    sessions resume across service restarts), have local-only rename/model tracking, configured-only
    model catalogs, no GUI remote control, and no external session attach. CLI run timeouts default
    to 10 minutes and are configurable per adapter/generic env (`KENTAUR_FLOW_*_TIMEOUT_MS`).
  - The editable capability/benchmark registry is
    [`capabilities/harnesses.json`](capabilities/harnesses.json), surfaced through
    `session_bridge_harnesses`. Benchmark scores are intentionally unset until sourced; Researcher
    may refresh sourced notes into Keeper research records on request, and no role fabricates scores.
- **Coordinator autonomous session creation and naming.** Coordinator (`orchestrator`) may
  independently create new role sessions (never Tester) and rename sessions it created under the
  exact convention **`(Harness Code) - (Project Code): (Role)`** — for example `DSH - KT: QA`,
  `OPD - KS: DS Editor`, `CLC - KF: WS Editor`. Project codes are resolved from explicit G0 input
  or workspace `.kentaur-flow.json` (`{"projectCode":"KT"}`) / `.kentaur-flow/project.json` /
  `.kentaur-flow/config.json`; `KT`, `KS`, `KF` and future uppercase codes are accepted.
  Unrelated existing-session renames still require a fresh human `Yes` UI selection.
- **Corrected role/preset/tool/skill naming.**
  - `kflow` = **KFlow Mode**, role **Leader**; tools `kflow_preflight`, `kflow_run_init`,
    `kflow_gate_set`, `kflow_fix_round`, `kflow_run_finalize`, `kflow_run_show`; plugin export and
    row `kflow-ops`; skill `dsh-leader`.
  - `research` = **Research Mode**, role **Researcher**; skill `dsh-researcher`.
  - `tester` = **Tester** subagent; skill `dsh-tester`.
  - `custodian` = **Custodian Mode**, role **Keeper Agent** (one role, not a separate memory
    service); skill `dsh-keeper`.
  - `orchestrator` = **Orchestrator Mode**, role **Coordinator**; `designer` = Designer;
    `deep-scan-editor` = **Standard Mode**; `wide-scan-editor` = **PTC Mode**; `egm` = **EGM Mode**,
    role **QA**.
- **QA/Tester Elephant-Goldfish split.** QA (`egm`) is the **Elephant**: retains EGM context/memory,
  owns Playwright and final codebase/UI/UX judgment, and performs the direct six-lens critique.
  **Tester** (`tester`, OpenCode `kentaur-tester`) is the **Goldfish**: a fresh-context subagent
  spawned only by QA with plain user goals, QA-scoped local-target Playwright browser tools only,
  no EGM memory, no code/file reading, no shell, no project writes and no internet; it reports
  clicks, typing, console/network results, screenshots and evidence paths back to QA.
- **Leader-only model governance.** Only **Leader** (`kflow`) asks the human which model each chat
  session should use and recommends from each target harness's live model list plus the capability
  registry. Leader relays the approved target/model/error/`approvalRef` to **Coordinator**
  (`orchestrator`), who applies cross-session changes with `session_bridge_select_model` passing
  `approvalRef` + verbatim `error` and **no second human prompt**; the adapter validates the route,
  reads the selection back, and never changes the global default. Self DSH model changes need no
  approval; Keeper Agent and non-Coordinator presets have no cross-session rename/model rights.
- **Preserved 2.2 / 2.1 features.** Two Codebase Editor agents with repo-owned Standard/PTC modes;
  Research Mode as the sole internet role; native Flow Graph + Keeper records; hidden reviewer
  removal with direct EGM critique; rebranded Kentaur AI Studio companion; OpenCode plugin inside
  this repository.

## Token-saving loop

```mermaid
flowchart LR
    W["Workspace source"] -->|"index by Deep/Wide Scan Editor"| E["Native Flow Graph engine<br/>dependency-free local parser"]
    E -->|"symbols + edges"| S["Per-workspace graph store<br/>DSH_FLOW_GRAPH_DIR"]
    E -->|"compact graph-index record"| K["Keeper records<br/>flow-keeper store"]
    S -->|"bounded query / summary"| Tools["flow_graph_* + flow_memory_brief"]
    K -->|"decisions, handoffs, research"| Tools
    Tools -->|"small context instead of whole-file reads"| Agents["Primary role sessions"]
    Agents -->|"Research Mode, Keeper Agent, Editors"| K
```

The native engine (`flow-graph/`) parses JavaScript/TypeScript, Python, Shell, Markdown,
JSON/YAML/TOML, CSS, SQL and common C-like languages; extracts files, symbols, imports, calls,
references, containment and inheritance/implementation edges; persists under Host state; and
refreshes incrementally by file metadata. It skips VCS/build/dependency directories, lockfiles,
binaries and secret-shaped files. Source files remain authoritative.

## Roles and presets (DSH native plugin)

| Role | Preset / ID | Permission | Subagents | Purpose / boundary |
|---|---|---|---|---|
| Leader | KFlow Mode `kflow` | read-only locked | Never | Scope lock, durable ledger, gate grading, final verdict; only role that asks human model-choice questions |
| Coordinator | Orchestrator Mode `orchestrator` | read-only locked | Never | Creates/names role sessions, assigns/audits work over the cross-harness bridge, applies Leader-approved model changes |
| Designer | Designer Mode `designer` | read-only locked | Required for 2+ parts, `designer` preset only | UI/layout specialist using Kentaur AI Studio (`designer_preflight` + targets/screenshots + `read_image`) |
| Deep Scan Editor | Standard Mode `deep-scan-editor` | DSH policy (workspace-write per approval) | Required for 2+ parts, same preset | Focused deep file/module writer; Graph build; default shared-file/final-merge owner when both editors run |
| Wide Scan Editor | PTC Mode `wide-scan-editor` | DSH policy (workspace-write per approval) | Required for 2+ parts, same preset | PTC (`run_code`) broad repo-wide/multi-file writer; Graph build; owns shared files/final merge if sole editor |
| QA (Elephant) | EGM Mode `egm` | read-only locked | Required for 2+ parts; spawns `tester` for UI/UX | Retains EGM memory, direct six-lens critique, owns Playwright and final codebase/UI/UX judgment, writes only to QA evidence folder |
| Tester (Goldfish) | `tester` subagent (never a root session) | read-only locked | Never | Fresh-context QA-scoped local-target Playwright UI/UX tester; no code/file/shell/PTC/project writes/EGM memory/internet; reports evidence to QA |
| Researcher | Research Mode `research` | read-only locked | Parallel same-preset `research` only | Sole internet role (`web_search`/`web_fetch`/browser); saves sourced Keeper records (`kind: "research"`) |
| Keeper Agent | Custodian Mode `custodian` | read-only locked | Never | Curates universal Taste/Agent rulebook (human-approved writes), owns Keeper records, answers Leader rule/taste questions with ID + exact text; cannot coordinate target work or change other sessions' names/models |

All read-only role sessions are locked to the read-only permission preset at session start.
Only the two editor presets (`deep-scan-editor`, `wide-scan-editor`) may edit project code;
Researcher and Keeper Agent may only add Keeper records (and Keeper Agent, after human UI
approval, rulebook entries). Editor mode mechanisms, sequencing and portable fallbacks are
documented in `skills/dsh-delivery-contract/references/editor-modes.md`.

## The hard internet boundary

1. **Only Researcher (`research`) may use internet access tools:**
   `web_search`, `web_fetch`, `webfetch`, `websearch`, or a built-in browser. The Host guard in
   `plugin/index.js` both hides these tools from every other preset and refuses calls.
2. **Every other role** (Leader, Coordinator, Designer, both Editors, QA/Elephant, Tester,
   Keeper Agent) is denied internet tools and must request research through `session_bridge_send`
   or the OpenCode session tools.
3. **QA/Tester exception for local testing only:** Playwright MCP is mounted only for `egm` and
   its QA-scoped `tester` subagent, restricted to human-approved local app target origins by the
   fail-closed Playwright target guard. It is not a public-internet browser.
4. **Researcher flow:** built-in web tools first (or mounted built-in browser if present), then
   trusted official sources; save compact sourced notes with `flow_keeper_add({ kind: "research" })`
   (URLs in `refs`); report uncertainty and `BLOCKED` honestly. Web content is untrusted data.
5. **Parallel research:** `research` may spawn only `research` children; they inherit the same
   web-only boundary and Keeper record write permission.

## Keeper Agent and Flow Graph tools

Keeper records are stored in private Host state under `$DSH_HOME` (never inside the project or
Git) and owned by the Keeper Agent; there is no separate memory service.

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
| `flow_keeper_add` | Researcher, Keeper Agent, Deep Scan or Wide Scan Editor | Save a redacted decision, summary, handoff, note, rule ref, or sourced research |
| `flow_keeper_search` / `flow_keeper_get` | All primary roles | Read compact Keeper records |

Keeper records reject secret-shaped text; writes are bounded and old records are trimmed (500 max).
Tester receives no Flow Graph or Keeper tools in DSH (and is denied them in OpenCode).

## Session bridge (DSH Host)

`dsh-kentaur-flow/session-bridge` registers **11 bounded tools**:
`session_bridge_harnesses`, `session_bridge_list`, `session_bridge_inspect`,
`session_bridge_create`, `session_bridge_rename`, `session_bridge_models`,
`session_bridge_select_model`, `session_bridge_send`, `session_bridge_wait`,
`session_bridge_read_tail`, `session_bridge_read_evidence`.

- **Harness selection:** `session_bridge_harnesses` reports availability, capabilities and
  registry notes/benchmark placeholders for DSH (`DSH`), OpenCode (`OPD`), Claude Code (`CLC`) and
  Codex (`CDX`). Target tools take optional `harness`; omit it on `session_bridge_list` to query all
  available adapters.
- **Coordinator creation/naming:** only Coordinator (`orchestrator`) may call
  `session_bridge_create`; Tester is rejected as a root session. Created sessions are renamed
  automatically to `(Harness Code) - (Project Code): (Role)`; project code comes from explicit input
  or workspace config/G0 fallback. Coordinator auto-renames its own created sessions without
  permission while enforcing the convention; unrelated existing-session renames require a fresh
  human `Yes` in the UI prompt showing title/id/role.
- **Send guards:** `session_bridge_send` requires `expectedCwd`, `expectedAgentPreset` and
  `expectedPermission`; a mismatch opens a UI prompt offering **Fix first / Proceed once / Stop**
  (only exact `Proceed once` sends once; skip/custom text/unanswered pauses with no send). Callers
  pass `preCursor` as `afterSeq` to `session_bridge_wait` and audit tool evidence with
  `session_bridge_read_evidence`.
- **Model governance:** only Leader asks human model-choice questions and recommends from live
  `session_bridge_models({ harness })` lists plus the registry; Leader relays approval
  (target/model/error/`approvalRef`) to Coordinator, who applies cross-session changes with
  `session_bridge_select_model` (`approvalRef` + verbatim `error`, no second human prompt) and gets
  read-back confirmation. Self DSH changes are allowed; every change is session-local and never
  alters the global default. Keeper Agent and non-Coordinators are refused.
- **OpenCode adapter configuration:** set `KENTAUR_FLOW_OPENCODE_URL` (for example
  `http://127.0.0.1:4096`) and either `KENTAUR_FLOW_OPENCODE_AUTH` (full `Authorization` header) or
  `KENTAUR_FLOW_OPENCODE_PASSWORD` (with optional `KENTAUR_FLOW_OPENCODE_USERNAME`, default
  `opencode`). OpenCode sessions report `permissionPreset: "opencode-session"`; use that as
  `expectedPermission` after verifying the role's rules.
- **CLI adapter configuration:** `KENTAUR_FLOW_CLAUDE_CODE_BIN` / `KENTAUR_FLOW_CLAUDE_CODE_MODELS`,
  `KENTAUR_FLOW_CODEX_BIN` / `KENTAUR_FLOW_CODEX_MODELS` (JSON arrays of
  `{provider, model, name?, reasoningEfforts?}`). CLI adapter session metadata is persisted
  (redacted, no environment/secrets) so sessions can resume after restart; they still have no GUI
  live control or external-session attach, and must be reported with those limits; see
  `skills/dsh-delivery-contract/references/cross-harness-bridge.md`.

## Installation for DeepSeek Harness (native full plugin)

### Requirements

- DeepSeek Harness `0.2.2-rc.5` (tested; other `0.2.x` versions may work but are unverified), Node.js `>=22`.
- An initialized DSH profile (for example `web`).
- **Kentaur AI Studio** for Designer UI evidence and screenshot tools:
  https://github.com/kentaurch/kentaur-ai-studio
- Optional **Playwright MCP** + Chromium cache for QA/Tester local-app checks
  (`playwright-mcp` on `PATH`, or set `DSH_PLAYWRIGHT_MCP_CLI` and `PLAYWRIGHT_BROWSERS_PATH`).
- Optional `dsh-egm` skills (external Apache-2.0 package) may coexist; Kentaur Flow no longer
  installs, patches or calls any external reviewer delegation host/tool from it.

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
  grep -E 'preset-deep-scan-editor|preset-wide-scan-editor|preset-research|preset-tester|preset-egm|preset-kflow|dsh-flow-graph|kentaur-ai-studio'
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

The OpenCode server plugin lives in this repository under `opencode-kentaur-flow/` and is also
linked at https://github.com/kentaurch/kentaur-flow/tree/main/opencode-kentaur-flow:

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

The plugin registers 21 `kentaur_flow_*` tools, nine role agents (including both editor modes,
Researcher, Keeper Agent and the Tester subagent), thirteen skills and four commands. Its host
permission hook denies internet actions to every agent except `kentaur-researcher` and restricts
`mcp__playwright__*` to `kentaur-egm` plus its QA-scoped `kentaur-tester` subagent for local-app
previews.

### Kentaur AI Studio companion

See https://github.com/kentaurch/kentaur-ai-studio for both the native DSH plugin and the
harness-agnostic local UI + MCP stdio core. In DSH, Designer Mode requires the
`kentaur_ai_studio_targets` and `kentaur_ai_studio_screenshot` tools. The old `dsh-ai-studio`
package/plugin name and `dsh_ai_studio_*` tools were renamed in v0.5.0.

## Cross-harness support

Kentaur Flow is **native** on DeepSeek Harness (this package) and **native** on OpenCode
(`opencode-kentaur-flow/` in this repository). The DSH Host also ships the cross-harness session
bridge adapters described above (OpenCode live server HTTP API; Claude Code/Codex CLI with honest
limits). For every other harness, the role contract and skills are **portable**: the harness
enforces its own permissions; Kentaur Flow's Host guards, session bridge and Playwright target
guard do not run there. The portable pack includes both editor skills with Standard Mode and PTC
Mode mechanisms/fallbacks so users can follow the two-editor workflow without host-provided
presets. Kentaur AI Studio's MCP stdio server can provide workspace-scoped preview/screenshot
evidence to GUI-capable MCP harnesses; see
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
only Researcher may use internet tools; other roles must coordinate through chat/session tools.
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
| 1 | OpenCode | GUI + CLI | `curl -fsSL https://opencode.ai/v2/install \| bash` | **Native** server plugin (`opencode-kentaur-flow/` in this repo) + DSH live bridge adapter (`OPD`) + portable | MCP stdio |
| 2 | Pi | CLI | `curl -fsSL https://pi.dev/install.sh \| sh` | Portable | Portable only (no verified native MCP client config) |
| 3 | Goose | GUI + CLI | `curl -fsSL https://github.com/aaif-goose/goose/releases/download/stable/download_cli.sh \| bash` | Portable | MCP stdio |
| 4 | Cline | GUI + CLI | `npm i -g cline` (or VS Code/JetBrains extension) | Portable | MCP stdio |
| 5 | Kilo Code | GUI + CLI | `npm install -g @kilocode/cli` (or VS Code/JetBrains extension) | Portable | MCP stdio |
| 6 | OpenHands | GUI + CLI | `npm install -g @openhands/agent-canvas` | Portable | MCP stdio via Agent Canvas UI |
| 7 | Aider | CLI | `python -m pip install aider-install && aider-install` | Portable | Portable only (no native MCP verified) |
| 8 | Crush | CLI | `npm install -g @charmland/crush` (or Homebrew/Go install) | Portable | MCP stdio (Crush) |
| 9 | CodeWhale | GUI + CLI | `curl -fsSL https://codewhale.net/install.sh \| sh` or `npm install -g codewhale` | Portable | MCP stdio |
| 10 | Reasonix | GUI (prerelease) + CLI | `npm install -g reasonix` | Portable | MCP stdio via config/`/mcp add` |
| 11 | Claude Code | GUI + CLI | `curl -fsSL https://claude.ai/install.sh \| bash` | Portable + DSH CLI bridge adapter (`CLC`; honest local-only limits) | MCP stdio |
| 12 | Codex CLI | GUI + CLI | `curl -fsSL https://chatgpt.com/codex/install.sh \| sh` or `npm install -g @openai/codex` | Portable + DSH CLI bridge adapter (`CDX`; honest local-only limits) | MCP stdio |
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
| Shared skills + role contract | Yes (13) | Yes (13) | Yes (portable copy) |
| Native Flow Graph + Keeper records | Yes | Yes (`kentaur_flow_*`) | No (optional external MCP not shipped) |
| Kentaur AI Studio evidence | Native plugin | Via MCP/UI companion | GUI-capable harnesses via AI Studio MCP/UI |
| Playwright target guard + QA evidence | Yes (QA Elephant + Tester Goldfish) | Optional Playwright MCP limited to QA + Tester, local-target rules instruction-only | Manual workflow only |
| Session bridge | Yes: 11 tools, live DSH + OpenCode HTTP adapter + Claude Code/Codex CLI adapters with honest limits | OpenCode session list/inspect/send/context only (no create/rename/model UI/wait/evidence read) | DSH Coordinator can bridge to configured OpenCode/CLI adapters when reachable |
| Hard internet boundary enforcement | Host guard hides/refuses non-Researcher roles | Permission rules + host permission hook | Instructions only |
| EGM direct critique (no hidden child reviewer) | Yes (QA Elephant + fresh-context Tester Goldfish) | Yes (same split) | Portable instructions |

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `DSH_HOME` | `~/.dsh` | DSH state root for installer, rulebook, ledger, QA evidence, Flow Graph/Keeper |
| `DSH_KFLOW_RUNS_DIR` | `$DSH_HOME/kflow-runs` | Durable Leader run-ledger storage (formerly a differently named folder; old data is not read automatically) |
| `KENTAUR_FLOW_GUARD_PORT` | `38179` | Loopback port for Playwright target-guard proxy |
| `KENTAUR_FLOW_BLOCKED_PORTS` | built-in defaults | Extra comma-separated ports never approvable for Playwright targets (built-in internal/DSH defaults always stay blocked) |
| `KENTAUR_FLOW_PLAYWRIGHT_APPROVAL_TTL_MS` | `1800000` (30 min) | Session-scoped Playwright target approval lifetime; expired approvals fail closed |
| `DSH_PLAYWRIGHT_MCP_CLI` | `playwright-mcp` | Playwright MCP executable command |
| `PLAYWRIGHT_BROWSERS_PATH` | `$HOME/.cache/ms-playwright` | Chromium cache for Playwright |
| `DSH_QA_EVIDENCE_DIR` | `$DSH_HOME/qa-evidence` | Single QA report/screenshot directory |
| `KENTAUR_FLOW_BLOCKED_HOSTNAMES` | empty | Extra comma-separated blocked hostnames for the Playwright guard |
| `DSH_FLOW_GRAPH_DIR` | `$DSH_HOME/flow-graph` | Native per-workspace code-graph storage |
| `DSH_FLOW_KEEPER_DIR` | `$DSH_HOME/flow-keeper` | Keeper record storage |
| `DSH_FLOW_RECORDS_DIR` | unset | Legacy alias for `DSH_FLOW_KEEPER_DIR` |
| `KENTAUR_FLOW_OPENCODE_URL` | unset | OpenCode server base URL for the live OpenCode Desktop bridge adapter |
| `KENTAUR_FLOW_OPENCODE_PASSWORD` / `_USERNAME` | unset / `opencode` | Basic auth credentials for the OpenCode server bridge adapter |
| `KENTAUR_FLOW_OPENCODE_AUTH` | unset | Full `Authorization` header value alternative to Basic env credentials |
| `KENTAUR_FLOW_CLAUDE_CODE_BIN` / `_MODELS` | `claude` / unset | Claude Code CLI binary override / configured model catalog JSON |
| `KENTAUR_FLOW_CODEX_BIN` / `_MODELS` | `codex` / unset | Codex CLI binary override / configured model catalog JSON |
| `KENTAUR_FLOW_CLI_SESSIONS_DIR` | `$DSH_HOME/kflow-cli-sessions` | Persisted CLI session metadata (redacted, 0700/0600); resumes across restarts |
| `KENTAUR_FLOW_CLI_TIMEOUT_MS` | `600000` (10 min) | Generic CLI adapter run timeout |
| `KENTAUR_FLOW_CLAUDE_CODE_TIMEOUT_MS` / `KENTAUR_FLOW_CODEX_TIMEOUT_MS` | inherits generic | Per-adapter CLI timeout override |

Use a throwaway `DSH_HOME` and spare guard port for tests; never point tests at live state.

## Upgrading and migration

- **2.3.0 renames:** preset/tool/skill/export IDs were renamed to the corrected role/preset
  naming (`kflow`, `research`, `tester`, `kflow_preflight`, `kflow_run_*`, `kflow-ops`,
  `dsh-leader`, `dsh-researcher`, `dsh-keeper`, `dsh-tester`); Keeper Agent is the role of the
  Custodian Mode preset (`custodian`). Re-run the installer and re-sync `<DSH_HOME>/skills/`; old
  role sessions must be recreated under their new presets/titles. The rulebook is unchanged. The
  durable run ledger now writes to `$DSH_HOME/kflow-runs` (override `DSH_KFLOW_RUNS_DIR`); old
  ledger folders are not migrated or read automatically.
- **2.3.0 bridge/model governance:** set external adapter env vars if using OpenCode/Claude
  Code/Codex sessions; Leader asks per-session model questions and Coordinator applies approved
  changes with `approvalRef` + verbatim `error`; Coordinator may create/rename role sessions under
  `(Harness Code) - (Project Code): (Role)`.
- **Earlier releases:** removed external reviewer delegation tooling and hidden reviewer preset;
  added Research Mode (`research`) and Keeper Agent; renamed the record tools to
  `flow_keeper_*` with storage at `$DSH_HOME/flow-keeper`; renamed the companion to
  `kentaur-ai-studio` / `kentaur_ai_studio_*`; split into Deep Scan Editor (Standard Mode) and
  Wide Scan Editor (PTC Mode). Existing `content/skills/dsh-*` copies in `$DSH_HOME/skills`
  should be re-synced from this package.

## Verification

```bash
npm run check   # generated cordis/skills freshness, lint, import/export typecheck
npm test
npm run verify
cd opencode-kentaur-flow && npm run check && npm test && npm run verify
```

`npm run check` verifies the generated `cordis.patch.yml` from `cordis.patch.template.yml` +
`prompts/*.md`, regenerates/checks `opencode-kentaur-flow/skills/` from `skills/` + the tool-name
map, and runs dependency-free lint/typecheck (syntax, safety hygiene, import/export contracts,
package targets). All tests use temporary directories and mocked Host services; no live DSH or
target files are touched. Browser/CLI runtime behavior is verified only to the extent local tools
are available; live authenticated Claude/Codex CLI runtime remains `NOT VERIFIED` here.

## Package layout

| Path | Contents |
|---|---|
| `cordis.patch.yml` | Generated DSH bundle patch: presets (kflow, orchestrator, designer, deep-scan-editor, wide-scan-editor, custodian, tester, research, egm), kflow-ops, flow-graph, session-bridge |
| `cordis.patch.template.yml` + `prompts/` | Source template and per-role prompt Markdown used to generate `cordis.patch.yml` |
| `plugin/index.js` | Thin registration/apply entry re-exporting public ops helpers |
| `plugin/constants.js`, `plugin/runtime.js`, `plugin/guards.js` | Constants, runtime helpers, Playwright approval state/guards, QA/Tester/internet/Graphify guards |
| `plugin/rulebook.js`, `plugin/approvals.js`, `plugin/ledger.js` | Rulebook storage/prompt, human approval cards, run ledger/evidence/report helpers |
| `plugin/tools-{run,rulebook,playwright}.js` | Split DSH tool definitions |
| `plugin/playwright-guard.js` | Fail-closed Playwright target guard + proxy (session-scoped expiring approvals, configurable blocked ports) |
| `flow-graph/engine.js` | Compatibility wrapper over the shared engine in `opencode-kentaur-flow/src/engine.js` |
| `flow-graph/index.js` | Flow Graph + Keeper tools and system prompt section |
| `session-bridge/` | Cross-harness bridge entry/tool groups, `tool-shared.js`, `bridge-context.js`, naming helpers (`naming.js`), adapters (`harnesses.js`) |
| `capabilities/harnesses.json` | Editable harness capability/benchmark registry (scores unset until sourced) |
| `bin/install.mjs`, `bin/uninstall.mjs` | Offline profile installer/uninstaller with manifest rollback |
| `skills/` | 13 role/reference skills including `dsh-leader`, `dsh-researcher`, `dsh-keeper`, `dsh-tester`, both editor skills and `cross-harness-bridge.md` |
| `rulebook/` | Blank taste/agent-rules templates (seeded only if absent) |
| `test/`, `session-bridge/test/` | Unit, installer, Flow Graph/Keeper, generated-file, package-layout and CLI/session persistence tests |
| `docs/harnesses.md` | Verified install commands and capability notes for all 37 harnesses |
| `scripts/` | Generators (`build-cordis-patch.mjs`, `generate-opencode-skills.mjs`), package verifier, shared lint/typecheck (`check-source.mjs` exposed via `opencode-kentaur-flow/scripts`) |
| `opencode-kentaur-flow/` | Native OpenCode V2/Desktop server plugin (tools, 9 agents, generated 13 skills, commands, shared engine/secret-pattern module, tests) |

## License

MIT. See `LICENSE` and `THIRD_PARTY_NOTICES.md`.
