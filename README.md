<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/branding/kentaur-flow-mark-light.svg">
    <img src="docs/assets/branding/kentaur-flow-mark-dark.svg" width="84" height="84" alt="Kentaur Flow ocean wave mark">
  </picture>
</p>

# Kentaur Flow

<p align="center"><strong>Harness-agnostic, evidence-first multi-role delivery workflow for AI coding harnesses</strong></p>

<p align="center">
  <a href="https://github.com/kentaurch/kentaur-flow/actions/workflows/ci.yml">CI workflow</a> ·
  <a href="LICENSE">MIT license</a> ·
  <a href="package.json">Node.js &gt;= 22</a> ·
  <a href="docs/benchmarks.md">Local verification: VERIFIED</a> ·
  <a href="docs/interactive.html">Interactive dashboard</a>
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

## Contents

1. [Start here](#1-start-here)
2. [AI models and routing](#2-ai-models-and-routing)
3. [AI agent roles and preset modes](#3-ai-agent-roles-and-preset-modes)
4. [Recommended AI providers](#4-recommended-ai-providers)
5. [Workflow, architecture and lifecycle](#5-workflow-architecture-and-lifecycle)
6. [Supported harnesses and install guides](#6-supported-harnesses-and-install-guides)
7. [Verification and benchmarks](#7-verification-and-benchmarks)
8. [Native tools, public APIs and session bridge](#8-native-tools-public-apis-and-session-bridge)
9. [Security and governance reference](#9-security-and-governance-reference)
10. [Repository layout and development](#10-repository-layout-and-development)
11. [Third-party marks and notices](#11-third-party-marks-and-notices)

## 1. Start here

Kentaur Flow keeps every run repository-, host-, user-, account- and service-agnostic. Each run
detects the active workspace, locks its own scope and carries nothing over from a previous run.

| I want to... | Go to |
|---|---|
| Explore models, roles and providers interactively | [Interactive dashboard](docs/interactive.html) |
| Check which models may run automatically | [AI models and routing](#2-ai-models-and-routing) |
| Understand every agent and preset | [AI agent roles and preset modes](#3-ai-agent-roles-and-preset-modes) |
| See recommended AI providers | [Recommended AI providers](#4-recommended-ai-providers) |
| Understand the workflow and run lifecycle | [Workflow, architecture and lifecycle](#5-workflow-architecture-and-lifecycle) |
| Install a harness integration | [Supported harnesses and install guides](#6-supported-harnesses-and-install-guides) |
| Verify local results and benchmarks | [Verification and benchmarks](#7-verification-and-benchmarks) |
| Review security boundaries and model policy | [Security and governance reference](#9-security-and-governance-reference) |

**How to use this README:** GitHub renders the native collapsible sections and transparent
light/dark SVG diagrams below. GitHub does not execute JavaScript inside `README.md`, so the README
uses clickable section links, expandable `<details>` data panels and hover-responsive transparent
SVGs. The linked self-contained [interactive dashboard](docs/interactive.html) adds true search,
filtering, detail panels, theme switching and zoom/pan on the same generated data; open it locally
or serve `docs/` with GitHub Pages.

**Visual system:** all generated diagrams, character marks and logo copies use transparent
backgrounds and strict monochrome ink (black/white/gray only). Light and dark variants are selected
with GitHub theme-aware images.

<!-- AI-MODEL-FLOW:START -->
<a id="ai-models"></a>
## 2. AI models and routing

Transparent, theme-aware flowchart and expandable data lanes generated from the versioned model policy, discovery snapshot, logo registry and recommended-provider directory. Full search/filter/zoom is available in the [interactive dashboard](docs/interactive.html#models).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/diagrams/ai-model-routing-flow-dark.svg">
    <img src="docs/assets/diagrams/ai-model-routing-flow-light.svg" alt="Transparent monochrome AI model routing flowchart with approved allowlist, pending free proposals, blocked western vendors and recommended providers" width="100%">
  </picture>
</p>

**At a glance:** 4 owner-approved allowlist routes · 2 discovered free candidates pending owner approval · 11 blocked western vendor groups · 11 recommended providers.

<details open>
<summary><strong>Approved automatic allowlist (4)</strong></summary>

| Logo | Model | Route | Billing / pricing |
|---|---|---|---|
| <img src="docs/assets/logos/mono/models/opencode.svg" alt="Beam Contributor logo" height="28"> | **Beam Contributor** | `opencode-go/beam-contributor` | free ($0 input/$0 output); OpenCode Go provider mark |
| <img src="docs/assets/logos/mono/models/opencode.svg" alt="Iceman Contributor Free logo" height="28"> | **Iceman Contributor Free** | `opencode-go/iceman-contributor-free` | free ($0 input/$0 output); OpenCode Go provider mark |
| <img src="docs/assets/logos/mono/models/deepseek.svg" alt="DeepSeek V4.1 Flash logo" height="28"> | **DeepSeek V4.1 Flash** | `opencode-go/deepseek-v4.1-flash` | $0.15 input / $0.60 output per 1M · opencode-go plan |
| <img src="docs/assets/logos/mono/models/tencent-hunyuan.svg" alt="Hy4 flash logo" height="28"> | **Hy4 flash** | `opencode-go/hy4-flash` | $0.07 input / $0.281 output per 1M · opencode-go plan |

</details>

<details open>
<summary><strong>Discovered free models - pending owner approval (2)</strong></summary>

| Logo | Model | Provider / source | Status |
|---|---|---|---|
| <img src="docs/assets/logos/mono/models/zhipu-glm.svg" alt="Z.ai: GLM Latest (free) logo" height="26"> | **Z.ai: GLM Latest (free)** <br>`~z-ai/glm-latest:free` | `openrouter` / [OpenRouter models](https://openrouter.ai/api/v1/models) | Pending owner approval; not allowlisted, not auto-applied |
| <img src="docs/assets/logos/mono/models/zhipu-glm.svg" alt="Z.ai: GLM 5.3 (free) logo" height="26"> | **Z.ai: GLM 5.3 (free)** <br>`z-ai/glm-5.3:free` | `openrouter` / [OpenRouter models](https://openrouter.ai/api/v1/models) | Pending owner approval; not allowlisted, not auto-applied |

</details>

<details>
<summary><strong>Blocked western commercial vendors (11)</strong></summary>

Default-deny for automatic routing. A named western/non-eastern model may be used only for a hard-task BYOK exception after Leader-only triple UI approval (`taskTier: hard`, named `taskId`, known prices, >= $60 verified remaining budget, three fresh exact `Approve` cards, single-use 30-minute grant enforced by the Host `llm/stream` guard).

| Logo | Vendor group | Default status |
|---|---|---|
| <img src="docs/assets/logos/mono/models/claude.svg" alt="Anthropic / Claude logo" height="26"> | **Anthropic / Claude** | Blocked by default; Leader hard-task BYOK exception only |
| <img src="docs/assets/logos/mono/models/google.svg" alt="Google / Gemini logo" height="26"> | **Google / Gemini** | Blocked by default; Leader hard-task BYOK exception only |
| <img src="docs/assets/logos/mono/models/openai.svg" alt="OpenAI / ChatGPT / GPT logo" height="26"> | **OpenAI / ChatGPT / GPT** | Blocked by default; Leader hard-task BYOK exception only |
| <img src="docs/assets/logos/mono/models/microsoft.svg" alt="Microsoft / Copilot / Phi logo" height="26"> | **Microsoft / Copilot / Phi** | Blocked by default; Leader hard-task BYOK exception only |
| <img src="docs/assets/logos/mono/models/mistral.svg" alt="Mistral logo" height="26"> | **Mistral** | Blocked by default; Leader hard-task BYOK exception only |
| <img src="docs/assets/logos/mono/models/xai.svg" alt="xAI / Grok logo" height="26"> | **xAI / Grok** | Blocked by default; Leader hard-task BYOK exception only |
| <img src="docs/assets/logos/mono/models/meta.svg" alt="Meta / Llama logo" height="26"> | **Meta / Llama** | Blocked by default; Leader hard-task BYOK exception only |
| <img src="docs/assets/logos/mono/models/amazon.svg" alt="Amazon / Nova logo" height="26"> | **Amazon / Nova** | Blocked by default; Leader hard-task BYOK exception only |
| <img src="docs/assets/logos/mono/models/cohere.svg" alt="Cohere logo" height="26"> | **Cohere** | Blocked by default; Leader hard-task BYOK exception only |
| <img src="docs/assets/logos/mono/models/ai21.svg" alt="AI21 logo" height="26"> | **AI21** | Blocked by default; Leader hard-task BYOK exception only |
| <img src="docs/assets/logos/mono/models/perplexity.svg" alt="Perplexity logo" height="26"> | **Perplexity** | Blocked by default; Leader hard-task BYOK exception only |

</details>

<details>
<summary><strong>Budget, price caps, authorities and audit rules</strong></summary>

**Budget and freshness:** normal/easy paid routes need fresh remaining per-model budget >= $100; $60-$99 is hard-task-only; below $60, unknown, stale or corrupt budget, unknown pricing, over-cap pricing or estimated task cost over $1 is blocked. Normal price caps are $0.50 input / $1.00 output per 1M; hard caps are $2.00 input / $5.00 output per 1M; discounts rank eligible models only.

**Authorities:** Coordinator (`orchestrator`) and Leader may select/switch allowlisted tiered models during dispatch within policy; Coordinator cannot request or approve exceptions. Only Leader may request a hard-task BYOK exception. **Audit/evidence:** `model-routing-audit.jsonl`, `model-routing-evidence.json`, `model-budget-ledger.json`, `model-budget-audit.jsonl`, `model-approval-ledger.json`, `model-approval-audit.jsonl`, `model-discovery-snapshot.json`, `model-discovery-proposals.json`, `model-discovery-audit.jsonl` under `<DSH_HOME>/kflow-runs/` (discovery proposals snapshot: `capabilities/model-discovery-proposals.json`).

</details>

_Generated by `node scripts/generate-ai-model-flow.mjs` from `capabilities/model-routing.json`, `capabilities/model-discovery-proposals.json`, `docs/assets/logos/models/registry.json` and `capabilities/recommended-providers.json`. Model marks are used for identification only; see `THIRD_PARTY_NOTICES.md`._
<!-- AI-MODEL-FLOW:END -->

<!-- AI-ROLE-FLOW:START -->
<a id="ai-agent-roles"></a>
## 3. AI agent roles and preset modes

Each role has an original transparent monochrome character SVG and a fixed preset/mode boundary. The **Elephant** remains the QA/EGM identity and the fresh-context **Goldfish** remains the Tester subagent. Open the [interactive role explorer](docs/interactive.html#roles) for search, filtering and role cards with full details.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/diagrams/ai-agent-roles-flow-dark.svg">
    <img src="docs/assets/diagrams/ai-agent-roles-flow-light.svg" alt="Transparent monochrome AI agent roles flowchart with original character marks for Leader, Coordinator, Designer, Deep Scan Editor, Wide Scan Editor, Pentester, QA/EGM Elephant, Tester Goldfish, Researcher, Keeper Agent and Trainer" width="100%">
  </picture>
</p>

| Character | Role | Preset / mode | Character name | Boundary summary |
|---|---|---|---|---|
| <img src="docs/assets/roles/leader-light.svg#gh-light-mode-only" alt="Leader character mark (Owl Captain)" width="64" height="64">
<img src="docs/assets/roles/leader-dark.svg#gh-dark-mode-only" alt="Leader character mark (Owl Captain)" width="64" height="64"> | **Leader** | `kflow` · KFlow Mode | Owl Captain | Read-only + internet; ledger; sole human interface; final PASS/FAIL/BLOCKED verdict. |
| <img src="docs/assets/roles/coordinator-light.svg#gh-light-mode-only" alt="Coordinator character mark (Octopus Relay)" width="64" height="64">
<img src="docs/assets/roles/coordinator-dark.svg#gh-dark-mode-only" alt="Coordinator character mark (Octopus Relay)" width="64" height="64"> | **Coordinator** | `orchestrator` · Orchestrator Mode | Octopus Relay | Read-only dispatch, session naming, evidence checks and allowlisted model selection. |
| <img src="docs/assets/roles/designer-light.svg#gh-light-mode-only" alt="Designer character mark (Fox Atelier)" width="64" height="64">
<img src="docs/assets/roles/designer-dark.svg#gh-dark-mode-only" alt="Designer character mark (Fox Atelier)" width="64" height="64"> | **Designer** | `designer` · Designer Mode | Fox Atelier | Conditional read-only UI/layout specialist; mandatory Kentaur AI Studio evidence. |
| <img src="docs/assets/roles/deep-scan-editor-light.svg#gh-light-mode-only" alt="Deep Scan Editor character mark (Mole Scanner)" width="64" height="64">
<img src="docs/assets/roles/deep-scan-editor-dark.svg#gh-dark-mode-only" alt="Deep Scan Editor character mark (Mole Scanner)" width="64" height="64"> | **Deep Scan Editor** | `deep-scan-editor` · Standard Mode | Mole Scanner | Focused deep writer; default merge owner when both Editors run. |
| <img src="docs/assets/roles/wide-scan-editor-light.svg#gh-light-mode-only" alt="Wide Scan Editor character mark (Radar Bat)" width="64" height="64">
<img src="docs/assets/roles/wide-scan-editor-dark.svg#gh-dark-mode-only" alt="Wide Scan Editor character mark (Radar Bat)" width="64" height="64"> | **Wide Scan Editor** | `wide-scan-editor` · PTC Mode | Radar Bat | Broad repo/multi-file writer using PTC or documented fallback. |
| <img src="docs/assets/roles/pentester-light.svg#gh-light-mode-only" alt="Pentester character mark (Fox Guardian)" width="64" height="64">
<img src="docs/assets/roles/pentester-dark.svg#gh-dark-mode-only" alt="Pentester character mark (Fox Guardian)" width="64" height="64"> | **Pentester** | `cybersecurity` · Cybersecurity Mode | Fox Guardian | Conditional read-only local security review; no public internet or exploitation. |
| <img src="docs/assets/roles/qa-egm-light.svg#gh-light-mode-only" alt="QA / EGM character mark (Elephant)" width="64" height="64">
<img src="docs/assets/roles/qa-egm-dark.svg#gh-dark-mode-only" alt="QA / EGM character mark (Elephant)" width="64" height="64"> | **QA / EGM** | `egm` · EGM Mode | Elephant | Always-active read-only QA; six-lens critique, local Playwright and evidence only. |
| <img src="docs/assets/roles/tester-light.svg#gh-light-mode-only" alt="Tester character mark (Goldfish)" width="64" height="64">
<img src="docs/assets/roles/tester-dark.svg#gh-dark-mode-only" alt="Tester character mark (Goldfish)" width="64" height="64"> | **Tester** | `tester` · Goldfish | Goldfish | Fresh-context QA subagent; local-target Playwright and QA evidence only. |
| <img src="docs/assets/roles/research-light.svg#gh-light-mode-only" alt="Researcher character mark (Raccoon Explorer)" width="64" height="64">
<img src="docs/assets/roles/research-dark.svg#gh-dark-mode-only" alt="Researcher character mark (Raccoon Explorer)" width="64" height="64"> | **Researcher** | `research` · Research Mode | Raccoon Explorer | Dedicated deep research; internet shared with Leader; sourced Keeper records. |
| <img src="docs/assets/roles/keeper-light.svg#gh-light-mode-only" alt="Keeper Agent character mark (Tortoise Archivist)" width="64" height="64">
<img src="docs/assets/roles/keeper-dark.svg#gh-dark-mode-only" alt="Keeper Agent character mark (Tortoise Archivist)" width="64" height="64"> | **Keeper Agent** | `custodian` · Custodian Mode | Tortoise Archivist | Rulebook, JSON store and .kentaur-flow/keeper Markdown; project memory guardian. |
| <img src="docs/assets/roles/teaching-light.svg#gh-light-mode-only" alt="Trainer character mark (Bear Mentor)" width="64" height="64">
<img src="docs/assets/roles/teaching-dark.svg#gh-dark-mode-only" alt="Trainer character mark (Bear Mentor)" width="64" height="64"> | **Trainer** | `teaching` · Teaching Mode | Bear Mentor | Versioned lessons and Leader-approved prompt/skill proposals; never edits source. |

<details>
<summary><strong>Role responsibilities, permissions and restrictions (11 roles)</strong></summary>

<details>
<summary><strong>Leader</strong> · KFlow Mode (`kflow`) · Owl Captain</summary>

- **Character:** Owl Captain · **Focus:** Preflight, workspace context, locked scope, brainstorming gate, role verification, evidence audit and final PASS / FAIL / BLOCKED verdict.
- **Boundary:** Read-only project tools + internet; durable ledger; sole human interface; only role allowed to request Leader-only triple-approved hard-task exceptions.
- **Subagents:** Never · **Internet:** Allowed (shared only with Researcher)
- **Responsibilities:** Call kflow_preflight and kflow_workspace_context, confirm scope, and canonicalize the Leader title with read-back verification; Run auto or manual role-session provisioning, verify role boundaries and quarantine mismatches; Ask the human for workspace/goal approval and act as the sole human interface; Brainstorm after role verification, dispatch through Coordinator, audit evidence and finalize PASS / FAIL / BLOCKED; Request hard-task BYOK model exceptions only as the unique Leader with three fresh exact Approve cards.
- **Permissions:** Read-only project tools; Internet, web search/fetch and browser; Durable run ledger; Sole human question and approval cards; Leader-only model exception requests; Playwright target approval for QA/Tester sessions.
- **Denied:** Project code writes; Direct implementation edits; Self-approval of model exceptions.
- **Relationships:** Talks to the human owner; exchanges evidence and decisions with Coordinator over the 13-tool session bridge; verifies role sessions before G0.

</details>

<details>
<summary><strong>Coordinator</strong> · Orchestrator Mode (`orchestrator`) · Octopus Relay</summary>

- **Character:** Octopus Relay · **Focus:** Route work to the right role in the right order, enforce one writer per scope, collect evidence and report a verified summary to Leader.
- **Boundary:** Read-only coordination: session creation/naming, assignments, evidence checks and allowlisted model application only; cannot request/approve exceptions or show human cards.
- **Subagents:** Never · **Internet:** Denied
- **Responsibilities:** Confirm active sessions, presets, boundaries and assignments; Assign Designer (conditional UI), Editor(s), Pentester (conditional), QA/EGM, Researcher, Keeper and Trainer in the required order; Enforce role contracts, one writer per file scope and subagent rules; Route non-Leader decisions as structured DECISION REQUEST items to Leader; Select or switch allowlisted models during dispatch for root sessions and self.
- **Permissions:** Read-only coordination; Create and name role sessions; Select allowlisted models for root sessions; Inspect role evidence and reports.
- **Denied:** Project code writes; Internet; Requesting or approving model exceptions; Human question or approval cards.
- **Relationships:** Reports to Leader; dispatches Designer, Editors, Pentester, QA/EGM, Researcher, Keeper and Trainer over the session bridge.

</details>

<details>
<summary><strong>Designer</strong> · Designer Mode (`designer`) · Fox Atelier</summary>

- **Character:** Fox Atelier · **Focus:** Website and app UI/layout design, visual hierarchy, responsive structure and AI Studio-backed design evidence.
- **Boundary:** Conditional read-only UI/layout specialist; Kentaur AI Studio evidence is mandatory and there is no fallback.
- **Subagents:** 2+ parts · **Internet:** Denied
- **Responsibilities:** Activate only for website/app UI or layout scope; mark internal automation, MCP, backend or non-UI work N/A; Run designer_preflight and collect Kentaur AI Studio targets and screenshots; Inspect designs with read_image and document layout decisions; Request clicked-state checks through Coordinator for QA to capture.
- **Permissions:** Read-only project inspection; Kentaur AI Studio targets, screenshot and read_image; Same-preset subagents for 2+ independent parts.
- **Denied:** Project code writes; Internet; Browser/curl fallback when AI Studio is unavailable.
- **Relationships:** Reports to Coordinator; supplies UI/layout evidence for QA and Leader gates.

</details>

<details>
<summary><strong>Deep Scan Editor</strong> · Standard Mode (`deep-scan-editor`) · Mole Scanner</summary>

- **Character:** Mole Scanner · **Focus:** Deep module/file implementation, code reading, precise edits and merge ownership.
- **Boundary:** Focused deep writer inside locked scope; default final merge owner when both editors run.
- **Subagents:** 2+ parts · **Internet:** Denied
- **Responsibilities:** Load dsh-deep-scan-editor and confirm scope before editing; Make focused deep changes inside locked scope with a pre-flight backup; Use subagents for tasks with 2+ independent parts and keep children inside scope; Own shared files and the final merge when assigned.
- **Permissions:** Read/write project code inside locked scope; Shell and file tools; Same-role subagents; Flow Graph query and Keeper add.
- **Denied:** Internet/web tools; Editing outside locked scope; Conflicting concurrent writes.
- **Relationships:** Reports to Coordinator; pairs with Wide Scan Editor (Wide first, Deep second when both run).

</details>

<details>
<summary><strong>Wide Scan Editor</strong> · PTC Mode (`wide-scan-editor`) · Radar Bat</summary>

- **Character:** Radar Bat · **Focus:** Broad discovery, multi-file scanning, bulk non-overlapping implementation and repo-wide mapping.
- **Boundary:** Broad repo-wide/multi-file writer using programmatic tool calling or documented fallback.
- **Subagents:** 2+ parts · **Internet:** Denied
- **Responsibilities:** Load dsh-wide-scan-editor and confirm scope before editing; Map broad repo scope and handle multi-file changes in non-overlapping batches; Use PTC tools or a documented fallback path honestly; Coordinate with Deep Scan Editor on sequencing and merge ownership.
- **Permissions:** Read/write project code inside locked scope; Shell/file/PTC executor tools; Same-role subagents; Flow Graph query and Keeper add.
- **Denied:** Internet/web tools; Editing outside locked scope; Unreported PTC fallback behavior.
- **Relationships:** Reports to Coordinator; runs before Deep Scan Editor when both editors are assigned.

</details>

<details>
<summary><strong>Pentester</strong> · Cybersecurity Mode (`cybersecurity`) · Fox Guardian</summary>

- **Character:** Fox Guardian · **Focus:** Security posture, exposed data, secrets, auth/authz, injection, configuration, dependency and attackability review.
- **Boundary:** Conditional read-only security review with safe local non-destructive checks only; findings are separate from QA quality.
- **Subagents:** 2+ parts, own preset · **Internet:** Denied
- **Responsibilities:** Load the Pentester runbook when activated for security-relevant changes or on demand; Run safe, local, non-destructive checks and document evidence-backed severity findings; Use only same-preset cybersecurity subagents when a task has 2+ independent parts; Mark unverified or blocked areas honestly.
- **Permissions:** Read-only project review; Safe local non-destructive security checks; Own-preset subagents.
- **Denied:** Project code writes; Public internet; Destructive exploits; Unapproved external targets.
- **Relationships:** Reports findings to Coordinator; QA owns code/UI quality and Leader owns final verdict.

</details>

<details>
<summary><strong>QA / EGM</strong> · EGM Mode (`egm`) · Elephant</summary>

- **Character:** Elephant · **Focus:** Direct six-lens critique (YAGNI, Cost, UX, Migration, Observability, Tech Debt), codebase quality and website/app UI/UX evaluation.
- **Boundary:** Always-active read-only QA: direct six-lens critique, final codebase/UI/UX quality, local-app Playwright and QA evidence only.
- **Subagents:** 2+ parts; spawns Tester · **Internet:** Denied
- **Responsibilities:** Load dsh-qa-egm and perform a direct six-lens critique; no hidden reviewer subagent; Use QA-owned local-app Playwright tools only after Leader authorization; Spawn the fresh-context Tester (Goldfish) subagent for UI/UX walkthroughs; Write QA reports only through qa_evidence_write and never fix code.
- **Permissions:** Read-only project review; Local-app Playwright browser tools; qa_evidence_write; Spawn Tester subagent; Same-role subagents for non-UI parts.
- **Denied:** Project code writes; Internet; Shell/PTC/project writes; Final sign-off grading; Unsafe browser tools.
- **Relationships:** Reports to Coordinator; owns Tester (Goldfish) subagent and Playwright scope; Leader authorizes target origins.

</details>

<details>
<summary><strong>Tester</strong> · Goldfish (`tester`) · Goldfish</summary>

- **Character:** Goldfish · **Focus:** Independent UI/UX walkthroughs from plain user goals with clicks, typing, console/network observations and screenshots.
- **Boundary:** Fresh-context QA subagent: local-target Playwright and QA evidence only; no code/shell/EGM memory/internet.
- **Subagents:** Never · **Internet:** Denied
- **Responsibilities:** Start fresh with no EGM memory and accept only a plain user goal from QA; Test only the running product through restricted QA-scoped local-target Playwright tools; Report clicks, typing, console/network results and screenshot/evidence paths back to QA; Stop on bot protection and mark emulation-only claims NOT VERIFIED.
- **Permissions:** QA-scoped local-target Playwright browser tools; Evidence reporting path into QA folder.
- **Denied:** Root session; Code/file reading; Shell/PTC/project writes; Internet; Subagents; EGM memory.
- **Relationships:** Fresh-context subagent spawned only by QA / EGM (Elephant); reports all evidence back to QA.

</details>

<details>
<summary><strong>Researcher</strong> · Research Mode (`research`) · Raccoon Explorer</summary>

- **Character:** Raccoon Explorer · **Focus:** Deep external research, source verification, evidence summaries and Keeper research notes.
- **Boundary:** Dedicated deep research; internet shared only with Leader; sourced Keeper research records.
- **Subagents:** Same-preset only · **Internet:** Allowed (shared with Leader)
- **Responsibilities:** Run the mandatory public-apis catalog check before external network/API data calls; Perform deep research with cited, redacted evidence; Save sourced findings as Keeper research records when requested; Use only same-preset research subagents.
- **Permissions:** Read-only project inspection; Internet/web search/fetch/browser; flow_keeper_add research records; Same-preset subagents.
- **Denied:** Project code writes; Role/session/model administration; Other-preset subagents.
- **Relationships:** Reports to Coordinator; shares internet authority only with Leader.

</details>

<details>
<summary><strong>Keeper Agent</strong> · Custodian Mode (`custodian`) · Tortoise Archivist</summary>

- **Character:** Tortoise Archivist · **Focus:** Project memory, rulebook maintenance, decisions, summaries, handoffs, graph-index snapshots and research records.
- **Boundary:** Rulebook, Keeper JSON store and project Markdown .kentaur-flow/keeper/; path-confined, symlink-refused, secret-checked and atomic.
- **Subagents:** Never · **Internet:** Denied
- **Responsibilities:** Maintain the universal rulebook and Keeper knowledge records; Write organized project Markdown under &lt;workspace&gt;/.kentaur-flow/keeper/ plus the JSON mirror; Refuse path escapes, symlinks and secret-shaped content; Answer rule and memory queries for other roles.
- **Permissions:** Read project and memory records; flow_keeper_add/search/get; Rulebook add/update with exact human UI approval routed to Leader; Keeper Markdown writer.
- **Denied:** Project code writes; Internet; Cross-session rename rights; Model administration.
- **Relationships:** Reports to Coordinator; maintains shared memory consumed by Leader, Editors, Researcher and Trainer.

</details>

<details>
<summary><strong>Trainer</strong> · Teaching Mode (`teaching`) · Bear Mentor</summary>

- **Character:** Bear Mentor · **Focus:** Turning Keeper records and evidence into versioned lessons, scorecards and approved improvements.
- **Boundary:** Versioned role lessons, playbooks, scorecards and Leader-session-approved prompt/skill proposals with rollback history; never edits source files.
- **Subagents:** Never · **Internet:** Denied
- **Responsibilities:** Search and add versioned lessons and scorecards for roles; Create prompt/skill proposals with history and rollback metadata; Route approval cards only to the unique live Leader session; Apply approved overrides only after exact leader-routed human approval.
- **Permissions:** Read project/evidence records; trainer_lesson_search/add; trainer_proposal_create; Approval routing to Leader only.
- **Denied:** Direct source file edits; Internet; Approval without exact human UI confirmation.
- **Relationships:** Reports to Coordinator; consumes Keeper records and evidence; approval cards route only to Leader.

</details>

</details>

Character artwork under `docs/assets/roles/` is original MIT-licensed Kentaur Flow artwork; see `THIRD_PARTY_NOTICES.md`.
<!-- AI-ROLE-FLOW:END -->

<!-- AI-PROVIDER-DIRECTORY:START -->
<a id="ai-providers"></a>
## 4. Recommended AI providers

A provider recommendation is not a model allowlist. Every model route is governed by capabilities/model-routing.json: only the four owner-approved allowlist routes run automatically; discovered free candidates await owner approval; western commercial vendors remain blocked except for Leader-only triple-approved hard-task BYOK exceptions.

`opencode.ai`, `commandcode.ai`, `qwencloud.com`, `tencentcloud.com` and `mimo.mi.com` are the owner-named recommendations. Additional vetted eastern/open-weight providers are listed with their official domains. Open the [interactive provider explorer](docs/interactive.html#providers) to search and filter the directory.

| Logo | Provider | Official domain | Directory group | Policy status | Focus |
|---|---|---|---|---|---|
| <img src="docs/assets/logos/providers/mono/opencode.svg" alt="OpenCode logo" height="28"> | **[OpenCode](https://opencode.ai)** | `opencode.ai` | Owner-named | Allowlisted route provider | OpenCode platform and OpenCode Go route hosting the four owner-approved allowlist models: Beam Contributor, Iceman Contributor Free, DeepSeek V4.1 Flash and Hy4 flash. |
| <img src="docs/assets/logos/providers/mono/commandcode.svg" alt="Command Code logo" height="28"> | **[Command Code](https://commandcode.ai)** | `commandcode.ai` | Owner-named | Owner-recommended provider | Coding agent for open models; included as an owner-recommended platform for open-model development workflows. |
| <img src="docs/assets/logos/providers/mono/qwencloud.svg" alt="QwenCloud logo" height="28"> | **[QwenCloud](https://qwencloud.com)** | `qwencloud.com` | Owner-named | Owner-recommended provider | QwenCloud AI-native model, tools and apps platform. |
| <img src="docs/assets/logos/providers/mono/tencentcloud.svg" alt="Tencent Cloud logo" height="28"> | **[Tencent Cloud](https://www.tencentcloud.com)** | `tencentcloud.com` | Owner-named | Owner-recommended provider | Tencent Cloud platform; Tencent Hunyuan Hy4 is an approved model route through OpenCode Go. |
| <img src="docs/assets/logos/providers/mono/mimo.svg" alt="Xiaomi MiMo logo" height="28"> | **[Xiaomi MiMo](https://mimo.mi.com)** | `mimo.mi.com` | Owner-named | Owner-recommended provider | Xiaomi MiMo open-model platform. |
| <img src="docs/assets/logos/providers/mono/deepseek.svg" alt="DeepSeek logo" height="28"> | **[DeepSeek](https://www.deepseek.com)** | `deepseek.com` | Vetted eastern | Approved model vendor | DeepSeek V4.1 Flash is on the owner-approved allowlist via OpenCode Go; DeepSeek provides the model family. |
| <img src="docs/assets/logos/providers/mono/zhipu.svg" alt="Z.ai / Zhipu AI logo" height="28"> | **[Z.ai / Zhipu AI](https://z.ai)** | `z.ai` | Vetted eastern | Pending discovery vendor | Z.ai / Zhipu GLM provides the two free eastern/open-weight discovery candidates currently pending owner approval. |
| <img src="docs/assets/logos/providers/mono/openrouter.svg" alt="OpenRouter logo" height="28"> | **[OpenRouter](https://openrouter.ai)** | `openrouter.ai` | Vetted eastern | Discovery source | OpenRouter's public model catalog is checked by automatic discovery; discovered free routes become proposals only. |
| <img src="docs/assets/logos/providers/mono/moonshot.svg" alt="Moonshot AI (Kimi) logo" height="28"> | **[Moonshot AI (Kimi)](https://www.moonshot.cn)** | `moonshot.cn` | Vetted eastern | Vetted eastern provider | Moonshot AI / Kimi model platform; vetted eastern provider recommendation. |
| <img src="docs/assets/logos/providers/mono/minimax.svg" alt="MiniMax logo" height="28"> | **[MiniMax](https://www.minimax.io)** | `minimax.io` | Vetted eastern | Vetted eastern provider | MiniMax model and agent platform. |
| <img src="docs/assets/logos/providers/mono/siliconflow.svg" alt="SiliconFlow logo" height="28"> | **[SiliconFlow](https://www.siliconflow.cn)** | `siliconflow.cn` | Vetted eastern | Vetted eastern provider | SiliconFlow model API and AI cloud platform. |

<details>
<summary><strong>Provider notes and policy separation</strong></summary>

- **OpenCode** (`opencode.ai`): OpenCode platform and OpenCode Go route hosting the four owner-approved allowlist models: Beam Contributor, Iceman Contributor Free, DeepSeek V4.1 Flash and Hy4 flash. Only the owner-approved allowlist routes run automatically; other models on the platform remain policy-gated.
- **Command Code** (`commandcode.ai`): Coding agent for open models; included as an owner-recommended platform for open-model development workflows. Informational recommendation; model routes still require policy allowlist or Leader-only hard-task approval.
- **QwenCloud** (`qwencloud.com`): QwenCloud AI-native model, tools and apps platform. Informational recommendation; no QwenCloud route is automatically allowlisted by this docs update.
- **Tencent Cloud** (`tencentcloud.com`): Tencent Cloud platform; Tencent Hunyuan Hy4 is an approved model route through OpenCode Go. Provider directory entry only; policy allows only the owner-approved Hy4 flash route via OpenCode Go.
- **Xiaomi MiMo** (`mimo.mi.com`): Xiaomi MiMo open-model platform. Informational recommendation; no MiMo route is automatically allowlisted.
- **DeepSeek** (`deepseek.com`): DeepSeek V4.1 Flash is on the owner-approved allowlist via OpenCode Go; DeepSeek provides the model family. Approved route is opencode-go/deepseek-v4.1-flash only.
- **Z.ai / Zhipu AI** (`z.ai`): Z.ai / Zhipu GLM provides the two free eastern/open-weight discovery candidates currently pending owner approval. Discovery proposals remain non-allowlisted until the owner explicitly approves them.
- **OpenRouter** (`openrouter.ai`): OpenRouter's public model catalog is checked by automatic discovery; discovered free routes become proposals only. OpenRouter is a discovery source and marketplace, not an automatic allowlist.
- **Moonshot AI (Kimi)** (`moonshot.cn`): Moonshot AI / Kimi model platform; vetted eastern provider recommendation. Informational recommendation; no Moonshot/Kimi route is automatically allowlisted.
- **MiniMax** (`minimax.io`): MiniMax model and agent platform. Informational recommendation; no MiniMax route is automatically allowlisted.
- **SiliconFlow** (`siliconflow.cn`): SiliconFlow model API and AI cloud platform. Informational recommendation; no SiliconFlow route is automatically allowlisted.

</details>

_Generated by `node scripts/generate-ai-model-flow.mjs` from `capabilities/recommended-providers.json`; official logo sources and monochrome conversion notes are recorded in `THIRD_PARTY_NOTICES.md`._
<!-- AI-PROVIDER-DIRECTORY:END -->

## 5. Workflow, architecture and lifecycle

The generated role map above is the visual architecture. This section preserves the written data
flow and run lifecycle for quick reference.

### 5.1 Architecture at a glance

- **Human owner** confirms workspace scope, the brainstorm plan and final acceptance.
- **Leader** (`kflow`, KFlow Mode) is read-only with internet access, owns the durable ledger, is the
  sole human interface and grades the final `PASS` / `FAIL` / `BLOCKED` verdict.
- **Coordinator** (`orchestrator`, Orchestrator Mode) is read-only and exchanges evidence with
  Leader over the **13-tool session bridge**. It assigns Designer, Deep Scan / Wide Scan Editors,
  conditional Pentester, QA/EGM, Researcher, Keeper Agent and Trainer.
- **Designer** (`designer`) is conditional for UI/layout work and requires Kentaur AI Studio targets,
  screenshots and `read_image` evidence.
- **Deep Scan Editor** (`deep-scan-editor`, Standard Mode) and **Wide Scan Editor**
  (`wide-scan-editor`, PTC Mode) are the only project-code writers; one writer owns each file scope.
- **QA/EGM** (`egm`, Elephant) owns read-only six-lens quality review, local-app Playwright tools and
  the fresh-context **Tester** (`tester`, Goldfish) subagent. **Pentester** (`cybersecurity`) owns
  separate conditional security review.
- **Researcher** (`research`, Research Mode) owns deep research and shares internet access only with
  Leader. **Keeper Agent** (`custodian`, Custodian Mode) owns rulebook and project knowledge records.
  **Trainer** (`teaching`, Teaching Mode) owns versioned lessons and approved improvements.

### 5.2 Data-flow graph

- Workspace source is indexed by the two Editors into the native **Flow Graph** engine
  (dependency-free parser); the per-workspace graph store lives outside the project.
- The Editors write Keeper `graph-index` snapshots. Keeper records persist in JSON (compatibility
  mirror and search) and project Markdown at `.kentaur-flow/keeper/*.md`.
- `flow_graph_*` tools and `flow_memory_brief` feed bounded compact context to role sessions.
- Keeper snapshots feed **Trainer** lessons and scorecards; Trainer writes a versioned approved
  prompt/skill override store with rollback history.
- Role sessions exchange verbatim redacted evidence and gate records through the **13-tool session
  bridge** (live DSH/OpenCode adapters; portable packages share the MCP bridge). Leader records the
  final `PASS` / `FAIL` / `BLOCKED` signoff in the durable ledger.

### 5.3 Run lifecycle

1. Human owner supplies scope, harness, UI mode and approves the brainstorm plan.
2. Leader runs preflight, locks scope (`LOCKED SCOPE`) and initializes the run ledger.
3. Leader sends self-contained intake to Coordinator over the bridge.
4. Coordinator assigns Designer, Editor(s), conditional Pentester, QA/EGM, and Keeper/Trainer as
   needed (Researcher for sourced research).
5. Roles query the graph, read/write Keeper records and search Trainer lessons; work is bounded by
   locked scope and role permissions.
6. Roles return evidence, findings and versioned reports to Coordinator.
7. Coordinator returns a verified completeness summary to Leader.
8. Leader audits evidence, grades all gates and finalizes `PASS` / `FAIL` / `BLOCKED` with caveats
   and residual risks for the human owner.

## 6. Supported harnesses and install guides

Every integration has a dedicated guide. Follow the `(guide)` hyperlink for that harness; this main
README remains general and links out to detailed steps.

| Harness | Code | Package and guide | Surface | Integration | Local verification |
|---|---|---|---|---|---|
| <img src="docs/assets/logos/mono/harnesses/deepseek-harness.svg" alt="DeepSeek Harness monochrome logo" width="30" height="30"> **DeepSeek Harness** | `DSH` | `dsh-kentaur-flow` ([guide](docs/guides/dsh.md)) | GUI + CLI | Native plugin: presets, tools, guards, bridge, ledger | `VERIFIED` |
| <img src="docs/assets/logos/mono/harnesses/opencode.svg" alt="OpenCode monochrome logo" width="30" height="30"> **OpenCode** | `OPD` | `opencode-kentaur-flow` ([guide](opencode-kentaur-flow/README.md)) | GUI + CLI | Native server plugin + HTTP session bridge adapter | `VERIFIED` |
| <img src="docs/assets/logos/mono/harnesses/openhands.svg" alt="OpenHands monochrome logo" width="30" height="30"> **OpenHands** | `OHD` | `openhands-kentaur-flow` ([guide](openhands-kentaur-flow/README.md)) | GUI + CLI | Skills, rules/agents + shared MCP bridge | `VERIFIED` (local package) |
| <img src="docs/assets/logos/mono/harnesses/openharness.svg" alt="OpenHarness monochrome logo" width="30" height="30"> **OpenHarness** | `OHR` | `openharness-kentaur-flow` ([guide](openharness-kentaur-flow/README.md)) | CLI / TUI | Plugin manifest (agents/commands/skills) + MCP bridge | `VERIFIED` (local package) |
| <img src="docs/assets/logos/mono/harnesses/goose.svg" alt="Goose monochrome logo" width="30" height="30"> **Goose** | `GOO` | `goose-kentaur-flow` ([guide](goose-kentaur-flow/README.md)) | GUI + CLI | Skills, `.goosehints`, recipe + MCP extension config | `VERIFIED` (local package) |
| <img src="docs/assets/logos/mono/harnesses/hermes-agent.svg" alt="Hermes Agent monochrome logo" width="30" height="30"> **Hermes Agent** | `HMA` | `hermesagent-kentaur-flow` ([guide](hermesagent-kentaur-flow/README.md)) | CLI / chat | Skills, plugin bundle + MCP config | `VERIFIED` (local package) |
| <img src="docs/assets/logos/mono/harnesses/openclaw.svg" alt="OpenClaw monochrome logo" width="30" height="30"> **OpenClaw** | `CLW` | `openclaw-kentaur-flow` ([guide](openclaw-kentaur-flow/README.md)) | CLI / gateway | Skills, plugin metadata + MCP config | `VERIFIED` (local package) |
| <img src="docs/assets/logos/mono/harnesses/cline.svg" alt="Cline monochrome logo" width="30" height="30"> **Cline** | `CLN` | `cline-kentaur-flow` ([guide](cline-kentaur-flow/README.md)) | IDE + CLI | `.cline/skills`, `.clinerules`, MCP config, SDK example | `VERIFIED` (local package) |
| <img src="docs/assets/logos/mono/harnesses/kentaur-ai-studio.svg" alt="Kentaur AI Studio monochrome logo" width="30" height="30"> **Kentaur AI Studio** | companion | [kentaur-ai-studio](https://github.com/kentaurch/kentaur-ai-studio) | GUI + MCP | Workspace preview, DOM/screenshot evidence and AI Studio MCP | Companion repo |

All harness guides and the shared MCP bridge overview are indexed in
[docs/harnesses.md](docs/harnesses.md).

## 7. Verification and benchmarks

The chart below is generated from real local checks executed in this checkout by
`node scripts/verify-harness-matrix.mjs`. It runs the Flow and OpenCode test suites and package
verification, each portable package's test + installer dry-run + shared MCP server handshake,
read-only host CLI detection (`command -v` + `--version`), and the reproducible Flow Graph benchmark.
The raw machine-readable data is in
[docs/data/harness-comparison.json](docs/data/harness-comparison.json).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/charts/harness-comparison-dark.svg">
    <img src="docs/assets/charts/harness-comparison-light.svg" alt="Transparent monochrome Kentaur Flow harness verification and capability comparison chart" width="1120">
  </picture>
</p>

<details>
<summary><strong>Verified local results (expand table)</strong></summary>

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

</details>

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

## 8. Native tools, public APIs and session bridge

### 8.1 Native Flow Graph, Keeper and Trainer tools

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

### 8.2 Public APIs catalog and mandatory network check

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

### 8.3 Cross-harness session bridge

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

## 9. Security and governance reference

### 9.1 Role and internet boundaries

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

### 9.2 Leader model and session governance

<details>
<summary><strong>Expand full startup, model policy, approval, and human-interface rules</strong></summary>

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

</details>

## 10. Repository layout and development

### 10.1 Repository layout

- `plugin/`, `session-bridge/`, `flow-graph/`, `prompts/`, `skills/`, `capabilities/` — DSH native
  plugin, bridge, Flow Graph, role prompts/skills and registries.
- `opencode-kentaur-flow/` — standalone OpenCode server plugin, role agents, skills and commands.
- `openhands-kentaur-flow/`, `openharness-kentaur-flow/`, `goose-kentaur-flow/`,
  `hermesagent-kentaur-flow/`, `openclaw-kentaur-flow/`, `cline-kentaur-flow/`,
  `harness-runtime/` — portable harness packages, installers and shared MCP bridge.
- `docs/guides/` — dedicated harness guides; `docs/harnesses.md` — guide index.
- `docs/interactive.html` — self-contained interactive model, role and provider dashboard.
- `docs/assets/roles/` — original light/dark monochrome role character SVGs.
- `docs/assets/logos/` — official harness marks, model/vendor source marks, provider source marks
  and generated monochrome logo copies.
- `docs/assets/diagrams/` — generated transparent monochrome model-routing and role flowcharts.
- `docs/assets/charts/` — generated transparent monochrome verification charts.
- `docs/data/harness-comparison.json`, `docs/benchmarks.md` — verification data and methodology.
- `scripts/generate-ai-model-flow.mjs` — deterministic generator for README sections, diagrams,
  role characters, monochrome logos and dashboard.
- `scripts/` — other generators, verification, lint/typecheck, reproducible benchmark and matrix runner.

### 10.2 Development and verification

```bash
node scripts/build-cordis-patch.mjs --check
node scripts/generate-opencode-skills.mjs --check
node scripts/generate-ai-model-flow.mjs --check
node scripts/verify-package.mjs
node scripts/verify-harness-matrix.mjs
node scripts/benchmark-flow-graph.mjs
node scripts/lint.mjs
node scripts/typecheck.mjs
node scripts/run-tests.mjs
(cd opencode-kentaur-flow && npm test && node scripts/verify-package.mjs)
```

Regenerate README visuals and the interactive dashboard after changing policy, discovery proposals,
roles or providers:

```bash
node scripts/generate-ai-model-flow.mjs
```

Offline checks validate structure, generated files, role/model/security guards, guide links, logos,
transparent monochrome visuals, dashboard freshness, no-emoji policy and install layouts. Live
runtime checks on external harnesses remain `NOT VERIFIED` until executed on your host.

## 11. Third-party marks and notices

Official harness, model/vendor and provider marks remain the property of their respective owners and
are listed with sources, licenses and monochrome conversion notes in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Kentaur Flow's ocean-wave marks and original role
character illustrations are original artwork under this repository's MIT license.
