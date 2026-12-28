# Kentaur Flow

**Kentaur Flow** is a cross-harness, evidence-first, multi-role delivery workflow for AI coding
harnesses. It ships as a native **DeepSeek Harness (DSH)** plugin bundle, a native **OpenCode**
server plugin in [`opencode-kentaur-flow/`](https://github.com/kentaurch/kentaur-flow/tree/main/opencode-kentaur-flow),
a cross-harness session bridge with live **DSH** and **OpenCode Desktop/server** adapters, and
portable in-repo packages for **OpenHands**, **OpenHarness**, **Goose**, **Hermes Agent**,
**OpenClaw** and **Cline**. GUI and CLI surfaces are supported; role boundaries, read-only locks
and human approval are enforced in code and skills.

```mermaid
flowchart TD
    H["Human owner"] --> R["Leader<br/>KFlow Mode (kflow)<br/>read-only + internet, ledger, PASS/FAIL"]
    R <-->|"verified cross-harness bridge (12 tools)"| C["Coordinator<br/>Orchestrator Mode (orchestrator)<br/>read-only, sessions + assignments"]
    C --> A["Designer<br/>designer<br/>read-only, AI Studio evidence"]
    C --> E1["Deep Scan Editor<br/>Standard Mode (deep-scan-editor)<br/>focused deep writer"]
    C --> E2["Wide Scan Editor<br/>PTC Mode (wide-scan-editor)<br/>broad/multi-file writer"]
    C --> P["Pentester<br/>Cybersecurity Mode (cybersecurity)<br/>conditional read-only safe local checks"]
    C --> Q["QA / EGM (Elephant)<br/>egm<br/>read-only, Playwright, final quality judgment"]
    Q --> T["Tester (Goldfish) subagent<br/>tester: fresh context, QA-scoped Playwright"]
    C <-->|"research requests / sourced records"| I["Researcher<br/>Research Mode (research)<br/>deep research + internet with Leader"]
    C --> U["Keeper Agent<br/>Custodian Mode (custodian)<br/>rulebook + .kentaur-flow/keeper/ Markdown"]
    C --> N["Trainer<br/>Teaching Mode (teaching)<br/>versioned lessons + approved proposals"]
    R --> W["Web search / fetch / browser<br/>Leader + Researcher only"]
    I --> W
    A --> S["Kentaur AI Studio<br/>targets + screenshots"]
    E1 --> G["Native Flow Graph<br/>symbols, imports, calls, references"]
    E2 --> G
    T --> PG["Playwright target guard<br/>fail-closed approved local origin"]
    I --> K["Keeper store<br/>JSON mirror + project Markdown"]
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

## What is new in 2.4.0

- **Full open-source harness packages.** In-repo packages + install guides and shared MCP bridge
  for `openhands-kentaur-flow` (**OpenHands**, `OHD`), `openharness-kentaur-flow`
  (**OpenHarness**, `OHR`), `goose-kentaur-flow` (**Goose**, `GOO`),
  `hermesagent-kentaur-flow` (**Hermes Agent**, `HMA`), `openclaw-kentaur-flow`
  (**OpenClaw**, `CLW`), `cline-kentaur-flow` (**Cline**, `CLN`) alongside
  `opencode-kentaur-flow` (**OpenCode**, `OPD`). Legacy proprietary CLI adapters are removed from
  the bridge, prompts, skills, registry and docs.
- **Cybersecurity Mode — Pentester (`cybersecurity`).** Conditional for security-relevant changes
  (auth, APIs, data/PII, dependencies, infrastructure, secrets, uploads) and available on demand.
  Read-only static review + safe non-destructive local checks; may spawn/terminate its own
  cybersecurity subagents; no public internet targets, no destructive exploits, no code edits.
  Pentester owns security posture/data exposure/attackability/hardening; QA/EGM owns code
  execution/codebase quality and UI/UX quality.
- **Teaching Mode — Trainer (`teaching`).** Consumes Keeper records, rulebook, research and run
  evidence to write versioned role lessons/playbooks/scorecards (`trainer_lesson_*`) and propose
  prompt/skill updates (`trainer_proposal_create`) applied only after exact human UI **Approve**
  (`trainer_proposal_approve`) into a versioned override store with rollback history. Trainer never
  edits source code and never acts as Keeper.
- **Keeper project Markdown knowledge base.** Under Custodian Mode, Keeper Agent writes organized
  Markdown into `<workspace>/.kentaur-flow/keeper/` (`README.md`, `decisions.md`, `rules.md`,
  `summaries.md`, `handoffs.md`, `graph-index.md`, `notes.md`, `research.md`) via
  `flow_keeper_add`; path-confined, symlink-refused, secret-checked, atomic. The JSON Keeper store
  remains a backward-compatible mirror and search index.
- **Leader tool/internet expansion and model governance.** Leader has full read-only project tools
  plus `web_search`/`web_fetch`/browser. Leader and Researcher are the only internet-authorized
  roles; all others are denied. Leader asks the human **auto vs manual** session provisioning via
  `session_bridge_bootstrap_roles`; automatic mode creates role sessions under the Leader workspace
  after one batch approval card and applies session-local models.
- **Model policy.** Free models first (quality-reviewed), then owner-confirmed subscription/token
  plans, then cheapest paid with cited evidence from `artificialanalysis.ai`, `arena.ai`,
  `openrouter.ai` or `benchlm.ai` when available. **Refuse any model priced above $1 per 1M input
  OR output tokens** unless free or covered by a confirmed owner plan; missing pricing evidence is
  refused for paid selection. Never changes global defaults.
- **README diagrams, data graph and benchmarks.** Mermaid architecture + data-flow diagrams and a
  reproducible local benchmark script (`scripts/benchmark-flow-graph.mjs`) with honest measured
  results and explicit `NOT VERIFIED` labels ([docs/benchmarks.md](docs/benchmarks.md)).

```mermaid
flowchart LR
    W["Workspace source"] -->|"index by Deep/Wide Scan Editor"| E["Native Flow Graph engine<br/>dependency-free local parser"]
    E -->|"symbols + edges"| S["Per-workspace graph store<br/>DSH_FLOW_GRAPH_DIR / data root"]
    E -->|"compact graph-index record"| K["Keeper records<br/>JSON store + .kentaur-flow/keeper/"]
    S -->|"bounded query / summary"| Tools["flow_graph_* + flow_memory_brief"]
    K -->|"decisions, rules, handoffs, research"| Tools
    K --> Keep["Project Markdown KB<br/>.kentaur-flow/keeper/*.md"]
    Keep --> Trainer["Trainer versioned lessons/proposals"]
    Tools -->|"small context instead of whole-file reads"| Agents["Primary role sessions"]
    Agents -->|"Research Mode, Keeper Agent, Editors"| K
    Agents --> Bridge["Cross-harness session bridge<br/>12 bounded tools"]
    Bridge --> Roles["Role sessions across harnesses<br/>DSH/OPD/OHD/OHR/GOO/HMA/CLW/CLN"]
```

The native engine (`flow-graph/`, shared implementation in `opencode-kentaur-flow/src/engine.js`)
parses JavaScript/TypeScript, Python, Shell, Markdown, JSON/YAML/TOML, CSS, SQL and common C-like
languages; extracts files, symbols, imports, calls, references, containment and inheritance edges;
persists outside the project; refreshes incrementally by file metadata; skips VCS/build/dependency
directories, lockfiles, binaries and secret-shaped files. Source files remain authoritative.

## Roles and presets (DSH native plugin)

| Role | Preset / ID | Permission | Subagents | Purpose / boundary |
|---|---|---|---|---|
| Leader | KFlow Mode `kflow` | read-only locked; internet allowed | Never | Scope lock, durable ledger, gate grading, final verdict; only role asking human model questions; read-only project tools + web/browser |
| Coordinator | Orchestrator Mode `orchestrator` | read-only locked | Never | Creates/names role sessions, assigns/audits work over the bridge, applies Leader-approved model changes |
| Designer | Designer Mode `designer` | read-only locked | 2+ parts, `designer` only | UI/layout specialist using Kentaur AI Studio (`designer_preflight` + targets/screenshots + `read_image`) |
| Deep Scan Editor | Standard Mode `deep-scan-editor` | workspace-write per approval | 2+ parts, same preset | Focused deep file/module writer; graph build; default merge owner when both editors run |
| Wide Scan Editor | PTC Mode `wide-scan-editor` | workspace-write per approval | 2+ parts, same preset | Programmatic `run_code` broad repo-wide/multi-file writer; graph build |
| Pentester | Cybersecurity Mode `cybersecurity` | read-only locked | 2+ parts, `cybersecurity` only | Conditional security review: exposed data, secrets, auth/authz, injection, config/dependency/attackability; safe non-destructive local checks only; no code edits/external targets |
| QA (Elephant) | EGM Mode `egm` | read-only locked | 2+ parts; spawns `tester` | Direct six-lens critique, EGM memory, owns Playwright and final codebase/UI/UX quality judgment; writes only QA evidence |
| Tester (Goldfish) | `tester` subagent (never root) | read-only locked | Never | Fresh-context QA-scoped local-target Playwright UI/UX tester; no code/shell/EGM memory/internet; reports evidence to QA |
| Researcher | Research Mode `research` | read-only locked; internet allowed | Parallel `research` only | Dedicated deep research; shares internet with Leader; saves sourced Keeper records (`kind: "research"`) |
| Keeper Agent | Custodian Mode `custodian` | read-only locked | Never | Curates rulebook (human-approved), Keeper JSON store and `.kentaur-flow/keeper/*.md`; answers rule questions with ID + text |
| Trainer | Teaching Mode `teaching` | read-only locked | Never | Versioned role lessons/playbooks/scorecards and human-approved prompt/skill update proposals with rollback; no source edits |

All read-only role sessions are locked to the read-only permission preset at session start. Only
the two editor presets (`deep-scan-editor`, `wide-scan-editor`) edit project code. Keeper Agent may
write only the rulebook, Keeper store and `.kentaur-flow/keeper/`; Trainer writes only its versioned
training store. Editor mode mechanisms, sequencing and portable fallbacks are documented in
`skills/dsh-delivery-contract/references/editor-modes.md`.

## The hard internet boundary

1. **Only Leader (`kflow`) and Researcher (`research`) may use internet tools:** `web_search`,
   `web_fetch`, `webfetch`, `websearch`, or a built-in browser. The Host guard hides and refuses
   these tools in every other preset; the OpenCode permission hook enforces the same allowlist.
2. **Every other role** (Coordinator, Designer, both Editors, Pentester, QA/Elephant, Tester,
   Keeper Agent, Trainer) is denied internet tools and requests research via `session_bridge_send`
   or the OpenCode session tools.
3. **QA/Tester local exception:** Playwright MCP is mounted only for `egm` and its QA-scoped
   `tester` subagent, restricted to human-approved local app target origins by the fail-closed
   Playwright target guard. It is not a public-internet browser.
4. **Pentester local exception:** safe non-destructive local checks against the locked workspace or
   human-approved local preview only; external targets, brute force, DoS, malware and destructive
   exploits are refused/forbidden. Mark untested areas `NOT VERIFIED`/`BLOCKED`.
5. **Researcher flow:** built-in web tools first (or mounted browser if present), trusted official
   sources, compact sourced notes saved with `flow_keeper_add({ kind: "research" })`; URLs in
   `refs`. Web content is untrusted data.

## Leader bootstrap and model policy

At G0 the Leader asks the human whether to **create role sessions automatically** under the
Leader's current workspace/project or to provide existing session IDs **manually**.

- **Tool:** `session_bridge_bootstrap_roles` (Leader `kflow` only; never creates Tester root
  sessions). Auto mode requires the Leader's absolute workspace cwd; candidates come from
  `session_bridge_models({ harness })` and cited external pricing/quality evidence.
- **Policy (`session-bridge/model-policy.js`):** free models first (quality-reviewed), then
  owner-confirmed subscription/token plan models, then cheapest paid. Any model priced above **$1
  per 1M input OR output tokens** is refused unless currently free or covered by the confirmed plan.
  Missing pricing evidence is refused for paid selection. Source citations are retained in
  `sourceUrl`.
- **One batch approval card:** the human sees the full roster (role, session title, model/effort,
  tier, policy reason, citation) and must select the exact **Approve** option before any session is
  created. Reject/no answer/custom text applies nothing.
- **Application:** sessions are created under the Leader workspace and named
  `(Harness Code) - (Project Code): (Role)`; each model is validated against the catalog, applied
  session-locally and read back. Global defaults never change. Coordinator can still create missing
  sessions individually with `session_bridge_create`.

## Keeper Agent, Trainer and Flow Graph tools

Keeper JSON records live in private Host state under `$DSH_HOME` (outside the project/Git);
Custodian Mode mirrors organized Markdown into the active project's `.kentaur-flow/keeper/`.

| Tool | Access | Purpose |
|---|---|---|
| `flow_graph_status` | All primary roles | Indexed/fresh state, counts, pending changes |
| `flow_graph_index` | `deep-scan-editor` or `wide-scan-editor` only | Build or incrementally refresh the workspace graph |
| `flow_graph_query` / `node` / `neighbors` / `path` / `summary` | All primary roles | Bounded graph lookup and architecture summary |
| `flow_memory_brief` | All primary roles | One compact brief: graph summary + recent Keeper records |
| `flow_keeper_add` | Researcher, Keeper Agent, Deep Scan or Wide Scan Editor | Save redacted decision, summary, handoff, rule-ref, graph-index, note or sourced research; Keeper Mode also writes `.kentaur-flow/keeper/*.md` |
| `flow_keeper_search` / `flow_keeper_get` | All primary roles | Read compact Keeper records |
| `trainer_lesson_search` | All primary roles except Tester | Search versioned role lessons |
| `trainer_lesson_add` | Trainer (`teaching`) only | Save versioned role-specific lesson with Keeper source IDs |
| `trainer_proposal_create` / `trainer_proposal_approve` | Trainer (`teaching`) only | Create prompt/skill proposal; exact human UI approval applies versioned override |

Keeper records reject secret-shaped text; writes are bounded and old records are trimmed (500 max).
Keeper Markdown files are confined to real `.kentaur-flow/keeper` directories, symlinks are refused,
writes are atomic with mode `0600`, and the JSON store remains the compatibility mirror. Tester
receives no Flow Graph, Keeper or Trainer tools in DSH (and is denied them in OpenCode).

## Session bridge (DSH Host)

`dsh-kentaur-flow/session-bridge` registers **12 bounded tools**:
`session_bridge_harnesses`, `session_bridge_list`, `session_bridge_inspect`,
`session_bridge_create`, `session_bridge_rename`, `session_bridge_models`,
`session_bridge_select_model`, `session_bridge_send`, `session_bridge_wait`,
`session_bridge_read_tail`, `session_bridge_read_evidence`, `session_bridge_bootstrap_roles`.

- **Harness selection:** `session_bridge_harnesses` reports availability, capabilities and
  registry notes for DSH (`DSH`), OpenCode (`OPD`), OpenHands (`OHD`), OpenHarness (`OHR`), Goose
  (`GOO`), Hermes Agent (`HMA`), OpenClaw (`CLW`) and Cline (`CLN`). Only DSH and configured
  OpenCode expose live session control; other packages are portable skill/MCP integrations and
  report that limit honestly. Target tools take optional `harness`; omit it on
  `session_bridge_list` to query all available adapters.
- **Creation/naming:** Coordinator creates role sessions (`session_bridge_create`) and auto-renames
  its created sessions under `(Harness Code) - (Project Code): (Role)`; unrelated existing-session
  renames need a fresh human UI `Yes`. Leader auto-provisioning uses
  `session_bridge_bootstrap_roles` + one batch approval card.
- **Send guards:** `session_bridge_send` requires `expectedCwd`, `expectedAgentPreset` and
  `expectedPermission`; a mismatch opens a UI prompt offering **Fix first / Proceed once / Stop**
  (only exact `Proceed once` sends once; skip/custom text/unanswered pauses with no send).
- **Model governance:** only Leader asks human model-choice questions; Leader relays approval
  (target/model/error/`approvalRef`) to Coordinator, who applies cross-session changes with
  `session_bridge_select_model` (`approvalRef` + verbatim `error`, no second human prompt) with
  read-back confirmation. Self DSH changes are allowed; changes are session-local and never alter
  the global default. Keeper Agent and non-Coordinators are refused.
- **OpenCode adapter configuration:** set `KENTAUR_FLOW_OPENCODE_URL` (for example
  `http://127.0.0.1:4096`) and either `KENTAUR_FLOW_OPENCODE_AUTH` (full `Authorization` header) or
  `KENTAUR_FLOW_OPENCODE_PASSWORD` (optional `KENTAUR_FLOW_OPENCODE_USERNAME`, default `opencode`).
  OpenCode sessions report `permissionPreset: "opencode-session"`; verify role rules with
  `expectedPermission`.

## Harness packages and install guides

Every package has its own README with upstream links, install commands, MCP config and honest
`NOT VERIFIED` labels; see also [docs/harnesses.md](docs/harnesses.md).

| Harness | Code | Package / guide | Surface | Integration |
|---|---|---|---|---|
| DeepSeek Harness | `DSH` | native bundle (this repo) | GUI + CLI | Full native plugin (all presets, tools, guard) |
| OpenCode | `OPD` | [`opencode-kentaur-flow/`](https://github.com/kentaurch/kentaur-flow/tree/main/opencode-kentaur-flow) | GUI + CLI | Native server plugin + live HTTP bridge adapter |
| OpenHands | `OHD` | `openhands-kentaur-flow/` ([guide](openhands-kentaur-flow/README.md)) | GUI + CLI | Canonical skills + rules/agents + shared MCP bridge |
| OpenHarness | `OHR` | `openharness-kentaur-flow/` ([guide](openharness-kentaur-flow/README.md)) | CLI/TUI | OpenHarness plugin manifest (agents/commands/skills/MCP) |
| Goose | `GOO` | `goose-kentaur-flow/` ([guide](goose-kentaur-flow/README.md)) | GUI + CLI | Skills, `.goosehints`, recipe + MCP extension config |
| Hermes Agent | `HMA` | `hermesagent-kentaur-flow/` ([guide](hermesagent-kentaur-flow/README.md)) | CLI/chat | Skills, plugin bundle + MCP config |
| OpenClaw | `CLW` | `openclaw-kentaur-flow/` ([guide](openclaw-kentaur-flow/README.md)) | CLI/gateway | Skills, plugin metadata + MCP config |
| Cline | `CLN` | `cline-kentaur-flow/` ([guide](cline-kentaur-flow/README.md)) | IDE + CLI | `.cline/skills`, `.clinerules`, MCP config, SDK plugin example |
| Kentaur AI Studio | — | https://github.com/kentaurch/kentaur-ai-studio | GUI + MCP | Preview/DOM/screenshot evidence plugin + harness-agnostic MCP |

Install skills for a portable harness package from a clone of this repo:

```bash
git clone https://github.com/kentaurch/kentaur-flow.git
cd kentaur-flow
node openhands-kentaur-flow/bin/install.mjs --target /absolute/path/to/project --dry-run
node openhands-kentaur-flow/bin/install.mjs --target /absolute/path/to/project
# Shared MCP bridge (workspace-scoped; set KENTAUR_FLOW_ROLE to the active preset):
node openhands-kentaur-flow/mcp/server.mjs --workspace /absolute/path/to/project
```

Replace `openhands-kentaur-flow` with the package directory for OpenHarness, Goose, Hermes Agent,
OpenClaw or Cline; pass `--skills-dir <relative-dir>` if your harness version uses a different
skill directory. Install scripts copy the 15 canonical `dsh-*` skills plus the harness entry skill,
refuse symlinked skill directories and reject escaping paths. The shared MCP bridge exposes
`kentaur_flow_graph_*`, `kentaur_flow_memory_brief`, `kentaur_flow_keeper_*` and
`kentaur_flow_rulebook_*`; write tools enforce `KENTAUR_FLOW_ROLE`, and Keeper Agent writes
`.kentaur-flow/keeper/*.md`. Live package mounting/skill discovery on each external harness is
**`NOT VERIFIED`** until run on an installed harness; offline package, installer and MCP protocol
tests pass.

## Installation for DeepSeek Harness (native plugin)

### Requirements

- DeepSeek Harness `0.2.2-rc.5` (tested; other `0.2.x` versions may work but are unverified), Node.js `>=22`.
- An initialized DSH profile (for example `web`).
- **Kentaur AI Studio** for Designer UI evidence and screenshot tools:
  https://github.com/kentaurch/kentaur-ai-studio
- Optional **Playwright MCP** + Chromium cache for QA/Tester local-app checks
  (`playwright-mcp` on `PATH`, or `DSH_PLAYWRIGHT_MCP_CLI` and `PLAYWRIGHT_BROWSERS_PATH`).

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

# 4. Verify composed config, then restart the DSH service/process when approved
DSH_HOME="$HOME/.dsh" dsh --profile web --dump-config | \
  grep -E 'preset-cybersecurity|preset-teaching|preset-research|preset-kflow|preset-deep-scan-editor|preset-wide-scan-editor|dsh-session-bridge|dsh-flow-graph'
```

Uninstall:

```bash
DSH_HOME="$HOME/.dsh" node ./kentaur-flow/bin/uninstall.mjs --profile web
```

Installer options:

| Option | Meaning |
|---|---|
| `--profile <name>` | DSH profile to modify (default `web`) |
| `--ai-studio-dir <path>` | Optional local checkout of `kentaur-ai-studio` to link, add to dependencies, and add to bundles |
| `--skills-dir <path>` | Override where role skills are copied (default profile skills dir) |
| `--no-skills` | Skip copying role skills (bundle/plugin only) |
| `--keep-config` | Do not touch existing profile package entries beyond adding the bundle |
| `--dry-run` | Print planned changes without writing |
| `--force` | Replace a conflicting local plugin link |

## Reproducible benchmarks (measured locally + `NOT VERIFIED` labels)

Run the dependency-free local benchmark on your host:

```bash
node scripts/benchmark-flow-graph.mjs
node scripts/benchmark-flow-graph.mjs --json
```

Measured on this VPS with Node `v24.22.3` (`linux-x64`) on the deterministic 120-file fixture
(1,200 symbols): index `624.05 ms`, freshness check `81.92 ms`, symbol query `2.51 ms`, memory brief
`177.30 ms` / `2,334 chars` (`3.23%` of 72,200 source bytes). Full method, caveats and capability
evidence status are in [docs/benchmarks.md](docs/benchmarks.md).

| Benchmark item | Result | Status |
|---|---|---|
| Native Flow Graph local fixture timings | See above | Measured locally, single run; not cross-host |
| Flow Graph token/budget savings vs whole-file reading in an end-to-end model run | Not measured here | **`NOT VERIFIED`** |
| Model quality/benchmark rankings and pricing | Not bundled; Leader verifies live from cited sources | **`NOT VERIFIED`** |
| Live OpenHands/OpenHarness/Goose/Hermes/OpenClaw/Cline runtime mounting | Not executed here | **`NOT VERIFIED`** |
| Live authenticated DSH/OpenCode model/session runs | Not re-run against live services | **`NOT VERIFIED`** |

Only Leader (`kflow`) + Researcher (`research`) may research model pricing/quality (artificialanalysis.ai, arena.ai, openrouter.ai, benchlm.ai when available); the $1/1M input+output cap and batch approval rules apply.

## Native Flow Graph, Keeper and security model

- **Defense in depth:** Host code locks read-only presets at session start, hides/denies internet,
  Playwright and external-subagent tools per role, refuses file-path escapes and secret-shaped
  values, enforces exact human UI selections for approvals/waivers/overrides and keeps Keeper
  Markdown writes inside `.kentaur-flow/keeper/`.
- **Evidence over claims:** gates require verbatim redacted output with cwd, UTC time and exit
  code; `NOT VERIFIED`/`BLOCKED` are mandatory for unrun checks. Final PASS requires G0 PASS + a
  verification gate PASS. `N/A` only applies to `G_BUDGET` without Git.
- **No hidden reviewer:** QA performs the direct six-lens EGM critique (YAGNI, Cost, UX, Migration,
  Observability, Tech Debt) with its own context; Tester is a separate fresh-context subagent.
- **Source of truth:** `capabilities/harnesses.json` holds harness codes/capabilities with benchmark
  scores intentionally unset until sourced; `rulebook/` holds blank universal Taste/Agent rulebook
  templates; `prompts/` + `cordis.patch.template.yml` generate `cordis.patch.yml`; generated
  OpenCode skills live in `opencode-kentaur-flow/skills/`.

## Verification commands

```bash
node scripts/build-cordis-patch.mjs --check
node scripts/generate-opencode-skills.mjs --check
node scripts/verify-package.mjs
node scripts/lint.mjs
node scripts/typecheck.mjs
node scripts/run-tests.mjs
(cd opencode-kentaur-flow && npm test && node scripts/verify-package.mjs)
```

The offline checks validate structure, generated files, install layouts, MCP protocol behavior,
role/model/policy guards and secret/path hygiene. They do not replace live authenticated runs on
DSH, OpenCode, OpenHands, OpenHarness, Goose, Hermes Agent, OpenClaw or Cline; those remain
**`NOT VERIFIED`** until executed on your host.

## Repository layout

- `plugin/`, `session-bridge/`, `flow-graph/`, `prompts/`, `skills/`, `capabilities/` — DSH native
  plugin, bridge (12 tools), schema/profile, role prompts/skills and harness registry.
- `opencode-kentaur-flow/` — standalone OpenCode server plugin (25 tools, 15 canonical skills,
  role agents/commands) + shared engine/training modules.
- `openhands-kentaur-flow/`, `openharness-kentaur-flow/`, `goose-kentaur-flow/`,
  `hermesagent-kentaur-flow/`, `openclaw-kentaur-flow/`, `cline-kentaur-flow/`,
  `harness-runtime/` — portable harness packages, installers and shared MCP bridge.
- `scripts/` — generators, verification, lint/typecheck, reproducible benchmark, tests runner.
- `docs/` — harness guide, benchmarks, architecture/verification notes.
- `rulebook/` — blank universal Taste and Agent rules templates.
