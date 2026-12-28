<p align="center">
  <img src="docs/assets/branding/kentaur-flow-mark-dark.svg" width="96" height="96" alt="Kentaur Flow ocean wave mark">
</p>

# Kentaur Flow

<p align="center"><strong>Harness-agnostic, evidence-first multi-role delivery workflow for AI coding harnesses</strong></p>

<p align="center">
  <a href="https://github.com/kentaurch/kentaur-flow/actions/workflows/ci.yml"><img src="https://github.com/kentaurch/kentaur-flow/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-0B0D12?style=flat-square" alt="MIT license"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/node-%3E%3D22-3C873A?style=flat-square" alt="Node.js >=22"></a>
  <a href="docs/benchmarks.md"><img src="https://img.shields.io/badge/local%20verification-VERIFIED-16A34A?style=flat-square" alt="Local verification status"></a>
</p>

Kentaur Flow coordinates a team of specialized AI roles across supported coding harnesses:
**Leader**, **Coordinator**, **Designer**, **Deep Scan Editor** (Standard Mode), **Wide Scan Editor**
(PTC Mode), **Pentester** (Cybersecurity Mode), **QA/EGM** with a fresh-context **Tester**
(Goldfish) subagent, **Researcher**, **Keeper Agent** (Custodian Mode) and **Trainer** (Teaching
Mode). It combines locked scope, a durable evidence ledger, role-specific write boundaries, a native
dependency-free code graph, project-local Keeper Markdown knowledge, versioned Trainer lessons,
human-approved model governance and a cross-harness session bridge.

The project is **general at its core** and integrates with each harness through a dedicated guide:
DeepSeek Harness is one native integration; other harnesses use native plugins or portable
skills/rules/configs plus the shared MCP bridge.

## Architecture at a glance

```mermaid
flowchart TD
    H["Human owner"] --> R["Leader<br/>KFlow Mode (kflow)<br/>read-only + internet"]
    R <-->|"13-tool session bridge"| C["Coordinator<br/>Orchestrator Mode (orchestrator)<br/>read-only"]
    C --> D["Designer (designer)<br/>read-only, AI Studio evidence"]
    C --> DS["Deep Scan Editor<br/>Standard Mode (deep-scan-editor)"]
    C --> WS["Wide Scan Editor<br/>PTC Mode (wide-scan-editor)"]
    C --> P["Pentester<br/>Cybersecurity Mode (cybersecurity)<br/>conditional read-only review"]
    C --> Q["QA / EGM Elephant (egm)<br/>read-only, Playwright, final quality"]
    Q --> T["Tester Goldfish (tester)<br/>fresh-context QA subagent"]
    C <-->|"research / sourced records"| I["Researcher<br/>Research Mode (research)<br/>internet shared with Leader"]
    C --> K["Keeper Agent<br/>Custodian Mode (custodian)<br/>rulebook + project Markdown KB"]
    C --> N["Trainer<br/>Teaching Mode (teaching)<br/>versioned lessons + proposals"]
    R --> W["Internet tools<br/>Leader and Researcher only"]
    I --> W
    D --> A["Kentaur AI Studio<br/>preview, targets, screenshots"]
    DS --> G["Native Flow Graph<br/>symbols, imports, calls, references"]
    WS --> G
    I --> KB["Keeper records<br/>JSON mirror + .kentaur-flow/keeper/"]
    K --> KB
    DS --> KB
    WS --> KB
    G --> KB
    KB --> BM["Compact memory brief"]
    G --> BM
    BM --> R
    R --> L["Durable run ledger<br/>PASS / FAIL / BLOCKED"]
    L --> H

    classDef leader fill:#1D4ED8,stroke:#93C5FD,color:#FFFFFF,stroke-width:2px
    classDef coord fill:#7C3AED,stroke:#C4B5FD,color:#FFFFFF,stroke-width:2px
    classDef writer fill:#047857,stroke:#6EE7B7,color:#FFFFFF
    classDef reviewer fill:#B45309,stroke:#FCD34D,color:#FFFFFF
    classDef knowledge fill:#0E7490,stroke:#67E8F9,color:#FFFFFF
    classDef external fill:#334155,stroke:#CBD5E1,color:#FFFFFF
    classDef human fill:#0B0D12,stroke:#F8FAFC,color:#FFFFFF
    class R leader
    class C coord
    class D,DS,WS writer
    class P,Q,T reviewer
    class K,N,I,KB,BM,G knowledge
    class A,W,L,H external
```

## Data-flow graph

```mermaid
flowchart LR
    WS["Workspace source"] -->|"index by Editors"| FG["Native Flow Graph engine<br/>dependency-free parser"]
    FG --> GS["Per-workspace graph store<br/>outside project"]
    FG --> KR["Keeper record<br/>graph-index snapshot"]
    KR --> KM["Project Markdown KB<br/>.kentaur-flow/keeper/*.md"]
    KR --> KJ["JSON Keeper store<br/>compatibility mirror + search"]
    GS --> Tools["flow_graph_* + flow_memory_brief"]
    KJ --> Tools
    KM --> Trainer["Trainer lessons / scorecards"]
    KJ --> Trainer
    Trainer --> Override["Versioned approved prompt/skill override store"]
    Tools --> Roles["Role sessions<br/>bounded compact context"]
    Roles --> Bridge["13-tool session bridge<br/>DSH / OpenCode live; registry for others"]
    Bridge --> Output["Verbatim redacted evidence + gate ledger"]
    Output --> Signoff["Leader PASS / FAIL / BLOCKED"]

    classDef storage fill:#0E7490,stroke:#67E8F9,color:#FFFFFF
    classDef process fill:#1D4ED8,stroke:#93C5FD,color:#FFFFFF
    classDef output fill:#166534,stroke:#86EFAC,color:#FFFFFF
    classDef know fill:#7C3AED,stroke:#C4B5FD,color:#FFFFFF
    class FG,Tools,Trainer process
    class GS,KJ,KM,Override storage
    class Roles,Bridge know
    class Output,Signoff output
```

## Run lifecycle

```mermaid
sequenceDiagram
    autonumber
    participant H as Human owner
    participant L as Leader (kflow)
    participant C as Coordinator (orchestrator)
    participant R as Role sessions
    participant T as Flow Graph / Keeper / Trainer
    H->>L: Scope, harness, UI mode, model approval
    L->>L: Preflight + LOCKED SCOPE + kflow_run_init
    L->>C: Self-contained intake over bridge
    C->>R: Assign Designer, Editor(s), Pentester, QA, Keeper/Trainer
    R->>T: Query graph, read/write Keeper records, search lessons
    R-->>C: Evidence, findings, versioned reports
    C-->>L: Verified completeness summary
    L->>L: Audit evidence, grade gates, finalize PASS/FAIL
    L-->>H: Verdict with caveats and residual risks
```

## Supported harnesses and install guides

Every integration has a dedicated guide. Follow the `(guide)` hyperlink for that harness; the main
README stays general and links out to the detailed steps.

| Harness | Code | Package and guide | Surface | Integration | Local verification |
|---|---|---|---|---|---|
| <img src="docs/assets/logos/deepseek-harness.svg" alt="DeepSeek Harness logo" width="30" height="30"> **DeepSeek Harness** | `DSH` | `dsh-kentaur-flow` ([guide](docs/guides/dsh.md)) | GUI + CLI | Native plugin: presets, tools, guards, bridge, ledger | `VERIFIED` |
| <img src="docs/assets/logos/opencode.svg" alt="OpenCode logo" width="30" height="30"> **OpenCode** | `OPD` | `opencode-kentaur-flow` ([guide](opencode-kentaur-flow/README.md)) | GUI + CLI | Native server plugin + HTTP session bridge adapter | `VERIFIED` |
| <img src="docs/assets/logos/openhands.svg" alt="OpenHands logo" width="30" height="30"> **OpenHands** | `OHD` | `openhands-kentaur-flow` ([guide](openhands-kentaur-flow/README.md)) | GUI + CLI | Skills, rules/agents + shared MCP bridge | `VERIFIED` (local package) |
| <img src="docs/assets/logos/openharness.svg" alt="OpenHarness logo" width="30" height="30"> **OpenHarness** | `OHR` | `openharness-kentaur-flow` ([guide](openharness-kentaur-flow/README.md)) | CLI / TUI | Plugin manifest (agents/commands/skills) + MCP bridge | `VERIFIED` (local package) |
| <img src="docs/assets/logos/goose.svg" alt="Goose logo" width="30" height="30"> **Goose** | `GOO` | `goose-kentaur-flow` ([guide](goose-kentaur-flow/README.md)) | GUI + CLI | Skills, `.goosehints`, recipe + MCP extension config | `VERIFIED` (local package) |
| <img src="docs/assets/logos/hermes-agent.svg" alt="Hermes Agent logo" width="30" height="30"> **Hermes Agent** | `HMA` | `hermesagent-kentaur-flow` ([guide](hermesagent-kentaur-flow/README.md)) | CLI / chat | Skills, plugin bundle + MCP config | `VERIFIED` (local package) |
| <img src="docs/assets/logos/openclaw.svg" alt="OpenClaw logo" width="30" height="30"> **OpenClaw** | `CLW` | `openclaw-kentaur-flow` ([guide](openclaw-kentaur-flow/README.md)) | CLI / gateway | Skills, plugin metadata + MCP config | `VERIFIED` (local package) |
| <img src="docs/assets/logos/cline.svg" alt="Cline logo" width="30" height="30"> **Cline** | `CLN` | `cline-kentaur-flow` ([guide](cline-kentaur-flow/README.md)) | IDE + CLI | `.cline/skills`, `.clinerules`, MCP config, SDK example | `VERIFIED` (local package) |
| <img src="docs/assets/logos/kentaur-ai-studio.svg" alt="Kentaur AI Studio logo" width="30" height="30"> **Kentaur AI Studio** | companion | [kentaur-ai-studio](https://github.com/kentaurch/kentaur-ai-studio) | GUI + MCP | Workspace preview, DOM/screenshot evidence and AI Studio MCP | Companion repo |

All harness guides and the shared MCP bridge overview are also indexed in
[docs/harnesses.md](docs/harnesses.md).

## Local verification dashboard and comparison data

The chart below is generated from real local checks executed in this checkout by
`node scripts/verify-harness-matrix.mjs`. It runs the Flow and OpenCode test suites and package
verification, each portable package's test + installer dry-run + shared MCP server handshake,
read-only host CLI detection (`command -v` + `--version`), and the reproducible Flow Graph benchmark.
The raw machine-readable data is in
[docs/data/harness-comparison.json](docs/data/harness-comparison.json).

<p align="center">
  <img src="docs/assets/charts/harness-comparison.svg" alt="Kentaur Flow harness verification and capability comparison chart" width="1120">
</p>

### Verified local results

| Harness | Local tests | Package checks | Local checks | Skills shipped | MCP bridge | Live session bridge | Host CLI probe |
|---|---|---|---|---|---|---|---|
| DeepSeek Harness (`DSH`) | 152 / 152 | 303 / 303 | 457 / 457 `VERIFIED` | 15 | N/A (native plugin) | Implemented (local tests `VERIFIED`) | `dsh 0.2.2-rc.5` detected |
| OpenCode (`OPD`) | 12 / 12 | 49 / 49 | 63 / 63 `VERIFIED` | 15 | N/A (native plugin) | Implemented (local tests `VERIFIED`) | not installed on this host |
| OpenHands (`OHD`) | 1 / 1 | package test `VERIFIED` | 5 / 5 `VERIFIED` | 15 + entry | 13 tools, smoke `VERIFIED` | package/MCP only | not installed on this host |
| OpenHarness (`OHR`) | 1 / 1 | package test `VERIFIED` | 5 / 5 `VERIFIED` | 15 + entry | 13 tools, smoke `VERIFIED` | package/MCP only | not installed on this host |
| Goose (`GOO`) | 1 / 1 | package test `VERIFIED` | 5 / 5 `VERIFIED` | 15 + entry | 13 tools, smoke `VERIFIED` | package/MCP only | not installed on this host |
| Hermes Agent (`HMA`) | 1 / 1 | package test `VERIFIED` | 5 / 5 `VERIFIED` | 15 + entry | 13 tools, smoke `VERIFIED` | package/MCP only | not installed on this host |
| OpenClaw (`CLW`) | 1 / 1 | package test `VERIFIED` | 5 / 5 `VERIFIED` | 15 + entry | 13 tools, smoke `VERIFIED` | package/MCP only | not installed on this host |
| Cline (`CLN`) | 1 / 1 | package test `VERIFIED` | 5 / 5 `VERIFIED` | 15 + entry | 13 tools, smoke `VERIFIED` | package/MCP only | not installed on this host |

**Verified scope:** the statuses above cover local tests, package verification, installer dry-runs,
MCP server protocol/role checks, host CLI detection and the local Flow Graph micro-benchmark.
**Not verified here:** live authenticated runtime execution inside uninstalled external harnesses
(OpenHands, OpenHarness, Goose, Hermes Agent, OpenClaw, Cline), live authenticated DSH/OpenCode
model sessions, cross-host performance, and model quality/pricing claims remain `NOT VERIFIED` until
run independently. Full methodology and caveats are in [docs/benchmarks.md](docs/benchmarks.md).

### Shared Flow Graph micro-benchmark

Reproduce locally with `node scripts/benchmark-flow-graph.mjs` (or `--json`). Measured on the
deterministic 120-file / 1,200-symbol fixture in this environment (Node `v24.22.3`, `linux-x64`):
index `1084.19 ms`, freshness `187.58 ms`, symbol query `5.08 ms`, memory brief `320.6 ms` (`2,334`
chars, `3.23%` of 72,200 source bytes). Latest run values are stored in
`docs/data/harness-comparison.json` and documented in [docs/benchmarks.md](docs/benchmarks.md).

## Roles and mode summary

| Role | Preset | Subagents | Boundary |
|---|---|---|---|
| Leader | `kflow` (KFlow Mode) | Never | Read-only project tools + internet; ledger only; only role asking human model/session questions |
| Coordinator | `orchestrator` (Orchestrator Mode) | Never | Read-only coordination, session creation/naming, assignments and evidence checks |
| Designer | `designer` (Designer Mode) | 2+ parts | Read-only UI/layout specialist; Kentaur AI Studio evidence is mandatory |
| Deep Scan Editor | `deep-scan-editor` (Standard Mode) | 2+ parts | Focused deep writer inside locked scope; default merge owner when both editors run |
| Wide Scan Editor | `wide-scan-editor` (PTC Mode) | 2+ parts | Broad repo-wide/multi-file writer using programmatic tool calling or documented fallback |
| Pentester | `cybersecurity` (Cybersecurity Mode) | 2+ parts, own preset | Conditional read-only security review: exposed data, secrets, auth/authz, injection, configuration and attackability; safe local non-destructive checks only |
| QA / EGM | `egm` (EGM Mode, Elephant) | 2+ parts; spawns `tester` | Direct six-lens critique, final codebase/UI/UX quality, Playwright local-app tools, QA evidence only |
| Tester | `tester` (Goldfish) | Never | Fresh-context QA subagent: local-target Playwright + QA evidence only; no code/shell/EGM memory/internet |
| Researcher | `research` (Research Mode) | Same-preset only | Dedicated deep research; internet shared with Leader; sourced Keeper research records |
| Keeper Agent | `custodian` (Custodian Mode) | Never | Rulebook, Keeper JSON store and project Markdown `.kentaur-flow/keeper/`; answers rule questions |
| Trainer | `teaching` (Teaching Mode) | Never | Versioned role lessons, playbooks, scorecards and human-approved prompt/skill proposals with rollback history |

### Security and role boundaries

- **Internet:** only Leader (`kflow`) and Researcher (`research`) may use web search, fetch or a
  browser. All other roles are denied.
- **Code writes:** only `deep-scan-editor` and `wide-scan-editor` edit project code inside locked
  scope. Read-only roles are locked at session start and guarded by Host permission rules.
- **Keeper knowledge base:** Custodian Mode writes organized Markdown to
  `<workspace>/.kentaur-flow/keeper/` (`README.md`, `decisions.md`, `rules.md`, `summaries.md`,
  `handoffs.md`, `graph-index.md`, `notes.md`, `research.md`) plus the JSON compatibility mirror;
  writes are path-confined, symlink-refused, secret-checked and atomic.
- **Pentester:** conditional for security-relevant changes and on demand; no public internet, no
  destructive exploits, no code edits; may spawn/terminate only its own cybersecurity subagents.
  Pentester findings are separate from QA code/UI quality.
- **QA/Tester:** Playwright is mounted only for QA and its Tester subagent and restricted to
  human-approved local app origins by the fail-closed target guard. Emulation-only claims are
  `NOT VERIFIED`.
- **Trainer:** never edits source files; prompt/skill proposals are applied only after exact human
  UI approval into a versioned override store with rollback history.

### Leader model and session governance

- **Automatic startup:** KFlow Leader calls `kflow_preflight` then `kflow_workspace_context` at the
  start of a new conversation, scans the active session workspace read-only, presents a summary and
  asks one workspace confirmation. It never asks for a repository/directory when the session cwd is
  valid. Bootstrap then always canonicalizes the Leader session title to
  `(Harness Code) - (Project Code): Leader` (for example `DSH - KE01: Leader`) with read-back
  verification before asking auto vs manual role-session provisioning. Auto mode resolves the DSH
  workspace for the Leader folder (creating/registering it automatically when absent), creates role
  sessions with `workspaceId` inside that workspace after one batch approval card, and refuses
  Ungrouped fallback; manual mode verifies human-provided session IDs. Project code is configured or
  inferred from the workspace folder and shown for override.
- **Verification and quarantine:** `session_bridge_verify_roles` checks every current-roster session
  for preset, workspace cwd, DSH workspace membership, read-only boundary, approved
  model/provider/reasoning effort and title. A valid ungrouped current-roster session whose cwd
  matches a workspace is automatically attached/repaired (creating the workspace if missing);
  other mismatches are quarantined by renaming to `.` and archiving where supported (DSH archive via
  `workspaceRegistry`; rename-only fallback elsewhere). The Leader itself and unrelated sessions are
  never touched and nothing is permanently deleted. Every verification call appends an audit record
  (including workspace repair and quarantine outcomes) to
  `<DSH_HOME>/kflow-runs/role-verification-audit.jsonl`, which Leader cites in G0 evidence. Role
  setup must verify before goal brainstorming and G0 dispatch.
- **Brainstorm gate:** only after role setup verifies does Leader ask for the goal/task and run
  scan-informed structured brainstorming with recommendations; human approval precedes G0 and
  Coordinator dispatch.
- Model policy: free models first (quality-reviewed), then owner-confirmed subscription/token plans,
  then cheapest paid with cited evidence from artificialanalysis.ai, arena.ai, openrouter.ai or
  benchlm.ai when available. Any model above **$1 per 1M input OR output tokens** is refused unless
  free or covered by a confirmed owner plan; missing pricing evidence is refused for paid selection.
- Only Leader asks the human model questions; Coordinator applies approved changes via
  `session_bridge_select_model` with `approvalRef` and verbatim error; changes are session-local and
  never alter global defaults.

## Native Flow Graph, Keeper and Trainer tools

| Tool | Access | Purpose |
|---|---|---|
| `kflow_workspace_context` | Leader (`kflow`) only | Read-only workspace review for current session cwd: Git state, manifests, README, Flow Graph status and configured/inferred project code |
| `flow_graph_status`, `flow_graph_query`, `flow_graph_node`, `flow_graph_neighbors`, `flow_graph_path`, `flow_graph_summary` | All primary roles | Bounded native code graph lookup, relationships and architecture summary |
| `flow_graph_index` | Deep Scan or Wide Scan Editor only | Build/refresh the workspace graph |
| `flow_memory_brief` | All primary roles | Compact graph summary plus recent Keeper records |
| `flow_keeper_add` | Researcher, Keeper Agent, both Editors | Save redacted decision, rule reference, summary, handoff, graph index, note or sourced research; Custodian Mode also writes `.kentaur-flow/keeper/*.md` |
| `flow_keeper_search` / `flow_keeper_get` | All primary roles | Search/read Keeper records |
| `trainer_lesson_search` | All primary roles except Tester | Search versioned role lessons |
| `trainer_lesson_add`, `trainer_proposal_create`, `trainer_proposal_approve` | Trainer only | Versioned lessons and human-approved prompt/skill proposals |

## Cross-harness session bridge

The DSH Host bridge registers 13 bounded tools: `session_bridge_harnesses`,
`session_bridge_list`, `session_bridge_inspect`, `session_bridge_create`,
`session_bridge_rename`, `session_bridge_models`, `session_bridge_select_model`,
`session_bridge_send`, `session_bridge_wait`, `session_bridge_read_tail`,
`session_bridge_read_evidence`, `session_bridge_bootstrap_roles` and
`session_bridge_verify_roles`.

- Live session adapters exist for **DSH** and **OpenCode** (HTTP API via
  `KENTAUR_FLOW_OPENCODE_URL` + auth environment).
- OpenHands, OpenHarness, Goose, Hermes Agent, OpenClaw and Cline are portable packages sharing the
  dependency-free MCP stdio bridge; they do not claim live session control.
- Role sessions use `(Harness Code) - (Project Code): (Role)` naming. Coordinator-created sessions
  and Leader-approved bootstrap rosters follow the same convention; the Leader canonicalizes its
  own session title too. In DSH, role sessions are created via `workspaceId` inside the resolved
  workspace (auto-created when missing) so they appear under that workspace instead of Ungrouped.
- Adapters without live workspace/session APIs report those limits honestly; portable packages do
  not claim to create or regroup chat sessions.
- Send guards require `expectedCwd`, `expectedAgentPreset` and `expectedPermission`; mismatches
  pause with `Fix first` / `Proceed once` / `Stop` semantics unless refused without UI.

## Repository layout

- `plugin/`, `session-bridge/`, `flow-graph/`, `prompts/`, `skills/`, `capabilities/` — DSH native
  plugin, bridge, Flow Graph, role prompts/skills and harness registry.
- `opencode-kentaur-flow/` — standalone OpenCode server plugin, role agents, skills and commands.
- `openhands-kentaur-flow/`, `openharness-kentaur-flow/`, `goose-kentaur-flow/`,
  `hermesagent-kentaur-flow/`, `openclaw-kentaur-flow/`, `cline-kentaur-flow/`,
  `harness-runtime/` — portable harness packages, installers and shared MCP bridge.
- `docs/guides/` — dedicated harness guides; `docs/harnesses.md` — guide index.
- `docs/assets/logos/`, `docs/assets/branding/`, `docs/assets/charts/` — official harness marks,
  original Kentaur Flow marks and generated verification chart.
- `docs/data/harness-comparison.json`, `docs/benchmarks.md` — verification data and methodology.
- `scripts/` — generators, verification, lint/typecheck, reproducible benchmark and matrix runner.

## Development and verification

```bash
node scripts/build-cordis-patch.mjs --check
node scripts/generate-opencode-skills.mjs --check
node scripts/verify-package.mjs
node scripts/verify-harness-matrix.mjs
node scripts/benchmark-flow-graph.mjs
node scripts/lint.mjs
node scripts/typecheck.mjs
node scripts/run-tests.mjs
(cd opencode-kentaur-flow && npm test && node scripts/verify-package.mjs)
```

Offline checks validate structure, generated files, role/model/security guards, guide links, logos,
charts, no-emoji policy and install layouts. Live runtime checks on external harnesses remain
`NOT VERIFIED` until executed on your host.

## Third-party brand marks

Official harness logos used in documentation remain the property of their respective projects and
are listed with sources and upstream licenses in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
Kentaur Flow's black-and-white ocean-wave marks are original artwork under this repository's MIT
license.
