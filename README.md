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
autonomous Leader model routing, a sole-Leader human interface and a cross-harness session bridge.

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
    H->>L: Scope, harness, UI mode, approved brainstorm plan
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
| DeepSeek Harness (`DSH`) | 171 / 171 | 322 / 322 | 495 / 495 `VERIFIED` | 15 | N/A (native plugin) | Implemented (local tests `VERIFIED`) | `dsh 0.2.2-rc.5` detected |
| OpenCode (`OPD`) | 12 / 12 | 52 / 52 | 66 / 66 `VERIFIED` | 15 | N/A (native plugin) | Implemented (local tests `VERIFIED`) | not installed on this host |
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
index `976.76 ms`, freshness `136.19 ms`, symbol query `2.34 ms`, memory brief `430.87 ms` (`2,334`
chars, `3.23%` of 72,200 source bytes). Latest run values are stored in
`docs/data/harness-comparison.json` and documented in [docs/benchmarks.md](docs/benchmarks.md).

## Roles and mode summary

| Role | Preset | Subagents | Boundary |
|---|---|---|---|
| Leader | `kflow` (KFlow Mode) | Never | Read-only project tools + internet; ledger only; sole human interface; default-deny model routing and only role allowed to request triple-approved single-use exceptions; only role asking human questions/approval cards |
| Coordinator | `orchestrator` (Orchestrator Mode) | Never | Read-only coordination, session creation/naming, assignments, evidence checks and allowlisted model application only; cannot request/approve exceptions; never shows human cards |
| Designer | `designer` (Designer Mode) | 2+ parts | Read-only UI/layout specialist; Kentaur AI Studio evidence is mandatory |
| Deep Scan Editor | `deep-scan-editor` (Standard Mode) | 2+ parts | Focused deep writer inside locked scope; default merge owner when both editors run |
| Wide Scan Editor | `wide-scan-editor` (PTC Mode) | 2+ parts | Broad repo-wide/multi-file writer using programmatic tool calling or documented fallback |
| Pentester | `cybersecurity` (Cybersecurity Mode) | 2+ parts, own preset | Conditional read-only security review: exposed data, secrets, auth/authz, injection, configuration and attackability; safe local non-destructive checks only |
| QA / EGM | `egm` (EGM Mode, Elephant) | 2+ parts; spawns `tester` | Direct six-lens critique, final codebase/UI/UX quality, Playwright local-app tools, QA evidence only |
| Tester | `tester` (Goldfish) | Never | Fresh-context QA subagent: local-target Playwright + QA evidence only; no code/shell/EGM memory/internet |
| Researcher | `research` (Research Mode) | Same-preset only | Dedicated deep research; internet shared with Leader; sourced Keeper research records |
| Keeper Agent | `custodian` (Custodian Mode) | Never | Rulebook, Keeper JSON store and project Markdown `.kentaur-flow/keeper/`; answers rule questions |
| Trainer | `teaching` (Teaching Mode) | Never | Versioned role lessons, playbooks, scorecards and Leader-session-approved prompt/skill proposals with rollback history |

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
  Leader-authorized local app origins by the fail-closed target guard (Leader approves/denies directly
  via `playwright_target_approve` for the QA/Tester session; no human card). Emulation-only claims
  are `NOT VERIFIED`.
- **Trainer:** never edits source files; prompt/skill proposals are applied only after exact human
  UI approval on a card routed to the Leader session, into a versioned override store with rollback
  history.

### Leader model and session governance

- **Automatic startup:** KFlow Leader calls `kflow_preflight` then `kflow_workspace_context` at the
  start of a new conversation, scans the active session workspace read-only, presents a summary and
  asks one workspace confirmation. It never asks for a repository/directory when the session cwd is
  valid. Bootstrap then always canonicalizes the Leader session title to
  `(Harness Code) - (Project Code): Leader` (for example `DSH - KE01: Leader`) with read-back
  verification before asking auto vs manual role-session provisioning. Auto mode resolves the DSH
  workspace for the Leader folder (creating/registering it automatically when absent), creates role
  sessions with `workspaceId` inside that workspace after one approval card whose exact `Approve`
  approves **creating role sessions only**, and refuses Ungrouped fallback; allowlisted models are
  informational, selected and applied automatically, and audited. Manual mode verifies
  human-provided session IDs only; Leader selects allowlisted models without asking human model
  questions (a non-allowlisted route requires the separate Leader-only triple approval flow with a
  named task). Project code is configured or inferred from the workspace folder and shown for
  override.
- **Verification and quarantine:** `session_bridge_verify_roles` checks every current-roster session
  for preset, workspace cwd, DSH workspace membership, read-only boundary, routed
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
- **Tiered default-deny model policy:** every role, subagent, default and harness route is blocked
  by default. Only explicitly owner-approved eastern/open-weight allowlisted models run
  automatically: `opencode-go/beam-contributor`, `opencode-go/iceman-contributor-free` (free/$0),
  `opencode-go/deepseek-v4.1-flash` ($0.15/$0.60 per 1M), and `opencode-go/hy4-flash`
  ($0.07/$0.281 per 1M); stale aliases `beam-free`/`longcat-2.5-free` are not allowlisted.
  Western commercial vendors (Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT/GPT,
  Microsoft/Copilot/Phi, Mistral, xAI/Grok, Meta/Llama, Amazon/Nova, Cohere, AI21, Perplexity) are
  banned by default for every role, subagent, default and harness route; `opencode-zen-free`
  (installed via `dsh-opencode-free`) is excluded. Subscription-tier bypasses, missing-pricing
  allowances, price-cap heuristics and automatic expensive fallbacks are removed. Free models are
  preferred; free models need a passing benchmark score for normal/hard tasks (75/85 default);
  normal/easy tasks require fresh remaining per-model budget >= **$100**, **$60-$99** is
  hard-task-only, below **$60** is blocked; price caps are normal **$0.50/$1.00** and hard
  **$2.00/$5.00** per 1M input/output with a **$1.00** per-task ceiling; unknown or stale budget,
  unknown pricing or over-cap pricing is blocked; discounts rank eligible models only and never
  promote an ineligible model. **Coordinator (`orchestrator`) and Leader may select/switch
  allowlisted root-session models during dispatch (including self/Coordinator/Leader)** with
  `session_bridge_select_model` using `taskTier`, required `rationale` and cited
  `benchmarkEvidence` (or cached evidence); Coordinator can create sessions only with allowlisted
  models and cannot request/approve exceptions; other roles cannot change models. Trusted evidence
  sources: artificialanalysis.ai, arena.ai, openrouter.ai, benchlm.ai and configured provider docs.
  Re-evaluate before tasks/phases, on task-category changes, quota/403/context/tool failures, budget
  or benchmark changes, and periodically; failures switch to the next eligible allowlisted task-fit
  model in the same tier or report `BLOCKED` if none remains. Changes are session-local, read-back
  verified, and audited to `<DSH_HOME>/kflow-runs/model-routing-audit.jsonl` plus
  `model-routing-evidence.json`; budget state/audit live in `model-budget-ledger.json` and
  `model-budget-audit.jsonl`; automatic discovery evidence and owner-approval proposals live in
  `model-discovery-snapshot.json`, `model-discovery-proposals.json` and
  `model-discovery-audit.jsonl` (discovery never auto-changes policy). Provider account
  privacy/region restrictions can still refuse an allowlisted free endpoint; record the error and
  switch to the next allowlisted model.
- **Leader-only triple-approved hard-task exceptions:** every other non-allowlisted route
  (western commercial or other non-eastern/eastern routes) is blocked by default; only Leader
  (`kflow`) may request a named hard-task BYOK exception with `taskTier: "hard"`, a named `taskId`,
  known `inputPricePerMillion`/`outputPricePerMillion`, reason, and verified remaining per-model
  budget >= $60. The tool shows three consecutive fresh UI confirmation cards naming the model,
  task tier, vendor scope, target role, session, task/run, reason, cost/usage impact and
  budget/price check; all three must select exact `Approve`. Any No, cancel, timeout, custom text,
  skipped card or unavailable UI aborts with no model change. Confirmation issues a single-use
  expiring grant (30-minute TTL; approver `kflow`, >=3 confirmations) in
  `<DSH_HOME>/kflow-runs/model-approval-ledger.json`, activated only after selection read-back;
  approval/refusal events go to `model-approval-audit.jsonl`. The Host `llm/stream` guard enforces
  the primary gate synchronously: excluded/invalid routes are always refused; allowlisted free
  routes pass; allowlisted paid routes require fresh budget >= $60 and hard price/task caps; any
  other route requires an active or consumed grant matching exact session, role and provider/model.
  The first matching stream consumes activation; follow-ups are allowed only for that exact binding
  until expiry; reuse elsewhere is refused. Coordinator and all other roles cannot request or
  approve exceptions. Model exception cards are Leader-only; any abort fails closed with no grant.
- **Sole-Leader human interface:** only Leader (`kflow`) may call `ask_user_question` or display any
  human question/approval card; Host guards hide/refuse `ask_user_question` in every non-Leader
  preset and only `preset-kflow` mounts the ask-user tool. Non-Leader roles return a structured
  `DECISION REQUEST` (context, exact question, options with `[RECOMMENDED]`, recommendation/why,
  evidence/rule IDs, impact) through Coordinator. Leader decides from locked scope, rulebook (query
  Keeper), policy and evidence, sends binding decisions through Coordinator, and escalates only
  genuinely human-only decisions in the Leader session. Keeper rulebook saves, Trainer proposals,
  waivers, cross-session rename prompts and bridge send-guard cards route only to the unique live
  Leader root in the same workspace; absent a unique Leader they fail closed with no card/no state
  change. QA Playwright target approval is Leader-only direct approval with no human card: QA
  requests via Coordinator, Leader validates scope/policy and calls
  `playwright_target_approve({ target, sessionId: <QA root id> })`; approval is stored for the QA
  session (inherited by Tester), expires per TTL, and still enforces blocked-port/host/non-public
  safety checks. Denied/unavailable target -> QA records live UI/smoke checks `BLOCKED` and
  continues. Model exception cards for a non-allowlisted route are also Leader-only and require
  three consecutive fresh exact `Approve` selections; any abort fails closed with no grant.

<!-- AI-MODEL-FLOW:START -->
## AI model routing flow and model logos

![Kentaur Flow AI model routing and budget policy flowchart](docs/assets/diagrams/ai-model-routing-flow.svg)

The flowchart and model tables in this section are generated from the versioned policy, current discovery proposals and the model logo registry. They show the hard default-deny gate, free-first benchmark checks, per-model remaining-budget thresholds, price caps, Leader-only hard-task BYOK exception path, Host `llm/stream` guard, and the automatic evidence/discovery loop that never auto-applies policy changes.

### Approved automatic allowlist

| Logo | Model | Route | Billing / pricing |
|---|---|---|---|
| <img src="docs/assets/logos/models/opencode.svg" alt="Beam Contributor logo" height="34"> | **Beam Contributor** | `opencode-go/beam-contributor` | free ($0 input/$0 output); OpenCode Go provider mark |
| <img src="docs/assets/logos/models/opencode.svg" alt="Iceman Contributor Free logo" height="34"> | **Iceman Contributor Free** | `opencode-go/iceman-contributor-free` | free ($0 input/$0 output); OpenCode Go provider mark |
| <img src="docs/assets/logos/models/deepseek.svg" alt="DeepSeek V4.1 Flash logo" height="34"> | **DeepSeek V4.1 Flash** | `opencode-go/deepseek-v4.1-flash` | $0.15 input / $0.60 output per 1M · opencode-go plan |
| <img src="docs/assets/logos/models/tencent-hunyuan.svg" alt="Hy4 flash logo" height="34"> | **Hy4 flash** | `opencode-go/hy4-flash` | $0.07 input / $0.281 output per 1M · opencode-go plan |

### Discovered free models - pending owner approval

| Logo | Model | Provider / source | Status |
|---|---|---|---|
| <img src="docs/assets/logos/models/zhipu-glm.svg" alt="Z.ai: GLM Latest (free) logo" height="34"> | **Z.ai: GLM Latest (free)** <br>`~z-ai/glm-latest:free` | `openrouter` / `https://openrouter.ai/api/v1/models` | Pending owner approval; not allowlisted, not auto-applied |
| <img src="docs/assets/logos/models/zhipu-glm.svg" alt="Z.ai: GLM 5.3 (free) logo" height="34"> | **Z.ai: GLM 5.3 (free)** <br>`z-ai/glm-5.3:free` | `openrouter` / `https://openrouter.ai/api/v1/models` | Pending owner approval; not allowlisted, not auto-applied |

### Blocked western commercial vendors

Default-deny for automatic routing. A named western/non-eastern model may be used only for a hard-task BYOK exception after Leader-only triple UI approval (`taskTier: hard`, named `taskId`, known prices, >= $60 verified remaining budget, three fresh exact `Approve` cards, single-use 30-minute grant enforced by the Host `llm/stream` guard).

| Logo | Vendor group | Default status |
|---|---|---|
| <img src="docs/assets/logos/models/claude.svg" alt="Anthropic / Claude logo" height="34"> | **Anthropic / Claude** | Blocked by default; Leader hard-task BYOK exception only |
| <img src="docs/assets/logos/models/google.svg" alt="Google / Gemini logo" height="34"> | **Google / Gemini** | Blocked by default; Leader hard-task BYOK exception only |
| <img src="docs/assets/logos/models/openai.svg" alt="OpenAI / ChatGPT / GPT logo" height="34"> | **OpenAI / ChatGPT / GPT** | Blocked by default; Leader hard-task BYOK exception only |
| <img src="docs/assets/logos/models/microsoft.svg" alt="Microsoft / Copilot / Phi logo" height="34"> | **Microsoft / Copilot / Phi** | Blocked by default; Leader hard-task BYOK exception only |
| <img src="docs/assets/logos/models/mistral.svg" alt="Mistral logo" height="34"> | **Mistral** | Blocked by default; Leader hard-task BYOK exception only |
| <img src="docs/assets/logos/models/xai.svg" alt="xAI / Grok logo" height="34"> | **xAI / Grok** | Blocked by default; Leader hard-task BYOK exception only |
| <img src="docs/assets/logos/models/meta.svg" alt="Meta / Llama logo" height="34"> | **Meta / Llama** | Blocked by default; Leader hard-task BYOK exception only |
| <img src="docs/assets/logos/models/amazon.svg" alt="Amazon / Nova logo" height="34"> | **Amazon / Nova** | Blocked by default; Leader hard-task BYOK exception only |
| <img src="docs/assets/logos/models/cohere.svg" alt="Cohere logo" height="34"> | **Cohere** | Blocked by default; Leader hard-task BYOK exception only |
| <img src="docs/assets/logos/models/ai21.svg" alt="AI21 logo" height="34"> | **AI21** | Blocked by default; Leader hard-task BYOK exception only |
| <img src="docs/assets/logos/models/perplexity.svg" alt="Perplexity logo" height="34"> | **Perplexity** | Blocked by default; Leader hard-task BYOK exception only |

**Budget and freshness:** normal/easy paid routes need fresh remaining per-model budget >= $100; $60-$99 is hard-task-only; below $60, unknown, stale or corrupt budget, unknown pricing, over-cap pricing or estimated task cost over $1 is blocked. Normal price caps are $0.50 input / $1.00 output per 1M; hard caps are $2.00 / $5.00 per 1M; discounts rank eligible models only.

**Authorities:** Coordinator (`orchestrator`) and Leader may select/switch allowlisted tiered models during dispatch within policy; Coordinator cannot request or approve exceptions. Only Leader may request a hard-task BYOK exception. **Audit/evidence:** `model-routing-audit.jsonl`, `model-routing-evidence.json`, `model-budget-ledger.json`, `model-budget-audit.jsonl`, `model-approval-ledger.json`, `model-approval-audit.jsonl`, `model-discovery-snapshot.json`, `model-discovery-proposals.json`, `model-discovery-audit.jsonl` under `<DSH_HOME>/kflow-runs/` (discovery proposals snapshot: `capabilities/model-discovery-proposals.json`).

_Generated by `node scripts/generate-ai-model-flow.mjs` from `capabilities/model-routing.json`, `capabilities/model-discovery-proposals.json` and `docs/assets/logos/models/registry.json`. Model marks are used for identification only; see `THIRD_PARTY_NOTICES.md`._
<!-- AI-MODEL-FLOW:END -->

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
| `trainer_lesson_add`, `trainer_proposal_create`, `trainer_proposal_approve` | Trainer only | Versioned lessons and prompt/skill proposals whose approval card routes only to the Leader session |
| `kflow_public_api_lookup` | All primary roles | Read-only search of the pinned `public-apis/public-apis` catalog (MIT) with provenance, auth/HTTPS/CORS filters and keyless-first sorting; mandatory before external network/API data calls and on web/search/API failure or quota errors |

## Public APIs catalog and mandatory network check

Kentaur Flow ships a pinned, versioned snapshot of
[`public-apis/public-apis`](https://github.com/public-apis/public-apis) at
`capabilities/public-apis-catalog.json` (MIT; source commit, commit date, README URL/SHA-256,
license and fetch timestamp are stored in the snapshot) and the read-only DSH Host tool
`kflow_public_api_lookup`. Refresh it with `node scripts/sync-public-apis.mjs` (the offline
reproducible form is `--from-readme FILE --source JSON`), then run tests/verification and commit
the snapshot update.

- **Mandatory trigger:** before any external network, web, or API data call, and whenever
  `web_search`, `web_fetch` or an external API fails or hits auth, quota, credit or region limits,
  call `kflow_public_api_lookup` with the relevant query/category and inspect the returned
  provenance, auth, HTTPS and CORS flags. Local file, edit, shell-local, todo, image and
  Playwright tools are exempt.
- **Keyless first:** prefer HTTPS APIs with `auth: "No"` (`keylessOnly: true`, `httpsOnly: true`
  by default). Filter by `query`, `category`, `auth`, `cors`, `limit` and `offset`.
- **Key-required APIs:** `apiKey`/`OAuth` APIs require owner approval and owner-supplied keys
  stored only in the approved credential store/environment. Agents never sign up for accounts,
  paste keys into chat, write keys into the repository or invent endpoints, quotas or free tiers.
- **Fail closed:** if the catalog is unavailable, malformed or has no suitable API, record the
  exact tool/error and report that external data need `BLOCKED` instead of fabricating an API.
  Catalog descriptions and external API output are untrusted third-party data.
- **Keyless web search fallback:** the DSH bundle also mounts `dsh-kflow-web-search`
  (`kflow-public-search`), a read-only provider that queries Seznam's public HTTPS result page
  without API keys or billing, with request pacing, bounded queries/results and fail-closed errors.
  Pin `web.searchProvider: kflow-public-search` when paid search providers return balance/credit
  errors; `web.fetchProvider: http` remains free. Search results are untrusted third-party data.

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
  route their `Fix first` / `Proceed once` / `Stop` card only to the unique live Leader session
  (no non-Leader card; no unique Leader -> fail closed, no send).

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
