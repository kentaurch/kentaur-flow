# opencode-kentaur-flow

Native **OpenCode V2 / OpenCode Desktop** server plugin for **Kentaur Flow**, maintained inside the
[`kentaur-flow`](https://github.com/kentaurch/kentaur-flow) repository (there is no separate
`opencode-kentaur-flow` repository). It ports the canonical Flow Graph/Keeper engine, rulebook, QA
evidence, role agents, skills, commands and bounded session coordination to OpenCode with zero
runtime npm dependencies.

```mermaid
flowchart TD
    H["Human owner"] --> L["Kentaur Leader<br/>KFlow Mode · read-only · internet"]
    L <-->|"session_send / context"| C["Kentaur Coordinator<br/>read-only · assignments"]
    C --> D["Designer<br/>read-only · UI/AI Studio"]
    C --> DE["Deep Scan Editor<br/>Standard Mode · writer"]
    C --> WE["Wide Scan Editor<br/>PTC Mode · writer"]
    C --> P["Pentester<br/>Cybersecurity Mode · read-only conditional"]
    C --> Q["QA / EGM Elephant<br/>read-only · Playwright + Tester subagent"]
    Q --> T["Tester Goldfish<br/>tester subagent · Playwright evidence only"]
    C --> R["Researcher<br/>Research Mode · internet with Leader"]
    C --> K["Keeper Agent<br/>Custodian Mode · rulebook + .kentaur-flow/keeper/"]
    C --> TR["Trainer<br/>Teaching Mode · versioned lessons/proposals"]
    DE --> G["Native Flow Graph + Keeper"]
    WE --> G
    R --> G
    K --> G
```

## Install

`opencode.jsonc` (project or user config):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    "/absolute/path/to/kentaur-flow/opencode-kentaur-flow"
  ]
}
```

The package exports `./src/index.js` as its main entry and uses optional peer dependency
`@opencode/plugin`. Restart/reload OpenCode after changing config. The plugin registers all
`kentaur_flow_*` native tools under the `kentaur_flow` namespace, 15 canonical skills, 11 role
agents (including `kentaur-pentester` and `kentaur-trainer`, with `kentaur-tester` as a subagent),
slash commands and optional Playwright MCP for QA.

## Roles and boundaries

| Agent | Mode | Boundary |
|---|---|---|
| `kentaur-leader` | primary | Read-only final verifier/leader; full read-only project tools + internet (`websearch`, `webfetch`, browser); sole human interface (only Leader may call `question`/`ask_user_question` or display human cards); on startup auto-detects/reviews the active workspace and asks one confirmation, canonicalizes its own Leader title to `(Harness Code) - (Project Code): Leader` where supported, asks auto/manual provisioning and selects allowlisted models automatically with cited evidence (one card approves session creation only; non-allowlisted exceptions are Leader-only triple UI approval), requires workspace-grouped role sessions and reports missing create/attach/archive/quarantine/model-select tooling, then asks the goal and scan-informed brainstorm before dispatch; never edits code; never spawns subagents |
| `kentaur-coordinator` | primary | Read-only coordination and evidence audit; may apply allowlisted model routing where the DSH bridge is available (cannot request/approve exceptions); never asks the human or shows cards; no writes, no subagents |
| `kentaur-designer` | primary | Read-only UI/layout specialist; no shell/web/browser; AI Studio screenshot tooling is not ported (configure AI Studio MCP or report `BLOCKED`) |
| `kentaur-deep-scan-editor` | primary | **Deep Scan Editor — Standard Mode**: focused deep file/module writer; graph indexing + Keeper writes; same-agent subagents only |
| `kentaur-wide-scan-editor` | primary | **Wide Scan Editor — PTC Mode**: broad repo-wide/multi-file work with documented fallback; graph indexing + Keeper writes; same-agent subagents only |
| `kentaur-pentester` | primary | **Pentester — Cybersecurity Mode**: conditional read-only security review (exposed data, secrets, auth/authz, injection, config/dependencies/attackability); safe local non-destructive checks; spawns/terminates only `kentaur-pentester` subagents; no public internet/code edits |
| `kentaur-egm` | primary | **QA/EGM Elephant**: read-only direct six-lens critique, EGM memory, Playwright local-app tools, final codebase/UI/UX judgment; internet denied; spawns `kentaur-tester` |
| `kentaur-tester` | subagent | **Tester Goldfish**: fresh context, QA-scoped local Playwright + `kentaur_flow_qa_evidence_write` only; no code/file/shell/EGM memory/project writes/internet |
| `kentaur-researcher` | all | **Researcher — Research Mode**: dedicated deep research; shares internet access with Leader only; saves sourced Keeper records; same-agent subagents only |
| `kentaur-keeper` | primary | **Keeper Agent — Custodian Mode**: rulebook writes (OpenCode permission `ask` in this adapter; DSH Host routes the approval card only to the Leader session), Keeper JSON records and project Markdown `.kentaur-flow/keeper/*.md`; never asks the human directly; no cross-session rename/model rights |
| `kentaur-trainer` | primary | **Trainer — Teaching Mode**: versioned role lessons/playbooks and prompt/skill proposals (DSH Host routes approval cards only to the Leader session; this adapter cannot route them cross-session); no source edits; never acts as Keeper; never asks the human directly |

Only **Leader** and **Researcher** may use `websearch`, `webfetch` and the OpenCode Desktop
built-in `browser` Code Mode namespace; all other agents are denied by both role rules and the
plugin's permission hook. QA/Tester Playwright MCP is local-app-target only, with a fail-closed
target guard.

## Native tools (25)

| Tool | Access | Purpose |
|---|---|---|
| `kentaur_flow_preflight` | Primary roles except Tester | Report session/agent/location boundary and native graph state |
| `kentaur_flow_graph_status/index/query/node/neighbors/path/summary` | Read tools all primary roles; `index` Editors only | Native token-saving Flow Graph |
| `kentaur_flow_memory_brief` | All primary roles except Tester | Compact graph summary + recent Keeper records |
| `kentaur_flow_keeper_add` | Researcher, Keeper Agent, Deep/Wide Editors | Save redacted record; Keeper Agent mirrors to `.kentaur-flow/keeper/` Markdown |
| `kentaur_flow_keeper_search` / `kentaur_flow_keeper_get` | All primary roles except Tester | Read Keeper records |
| `kentaur_flow_rulebook_read/search` | All primary roles except Tester | Read universal Taste/Agent rules |
| `kentaur_flow_rulebook_add/update` | Keeper Agent only (permission `ask`) | Add/update rulebook entries with human approval |
| `kentaur_flow_qa_evidence_write` | QA/EGM + Tester only | Write QA reports inside QA evidence folder |
| `kentaur_flow_session_list/inspect/context/send` | Coordinated roles; Tester denied | Bounded session inspection/coordination over OpenCode sessions |
| `kentaur_flow_trainer_lesson_search` | All primary roles except Tester | Search versioned Trainer lessons |
| `kentaur_flow_trainer_lesson_add` / `proposal_create` / `proposal_approve` | Trainer only (`approve` permission `ask`) | Versioned role lessons and human-approved prompt/skill proposals |

Keeper Agent writes organized project Markdown under `<workspace>/.kentaur-flow/keeper/`; the JSON
Keeper store remains the backward-compatible mirror. Trainer overrides live in the training store
and never modify source files directly.

## Skills and commands

15 skills are generated from the repository root `skills/` tree into `skills/`:

`dsh-agent-rules`, `dsh-coordinator`, `dsh-deep-scan-editor`, `dsh-delivery-contract`,
`dsh-designer`, `dsh-keeper`, `dsh-leader`, `dsh-pentester`, `dsh-qa-egm`, `dsh-researcher`,
`dsh-taste`, `dsh-tester`, `dsh-trainer`, `dsh-ui-audit`, `dsh-wide-scan-editor`.

Commands: `/kentaur-flow-status`, `/kentaur-flow-brief`, `/kentaur-flow-index`,
`/kentaur-flow-roles`.

## Configuration and scope limits

| Env | Default | Purpose |
|---|---|---|
| `KENTAUR_FLOW_DATA_DIR` | XDG/OpenCode data root | Plugin data root |
| `KENTAUR_FLOW_GRAPH_DIR` | `<data>/flow-graph` | Native graph store |
| `KENTAUR_FLOW_KEEPER_DIR` | `<data>/flow-keeper` | Keeper JSON records |
| `KENTAUR_FLOW_RULEBOOK_DIR` | `<data>/rulebook` | Rulebook files |
| `KENTAUR_FLOW_QA_EVIDENCE_DIR` | `<data>/qa-evidence` | QA evidence folder |
| `KENTAUR_FLOW_TRAINER_DIR` | `<data>/trainer` | Trainer versioned store |
| `KENTAUR_FLOW_LOG_FILE` | unset | Optional debug log |
| `KENTAUR_FLOW_PLAYWRIGHT_MCP_*` | unset | Optional Playwright MCP config |

Not ported in this adapter (report `BLOCKED`/unavailable honestly or coordinate through a DSH
Coordinator): workspace registry grouping/auto-creation, session create/rename, autonomous
model-selection/read-back and the model-routing audit ledger, session archive/quarantine and the
role-verification audit ledger, wait/raw evidence tools, DSH ledger (`kflow_run_*`),
`designer_preflight`, native Kentaur AI Studio tools, `playwright_target_approve`, cross-session
Leader-card routing for rulebook/Trainer approvals, and the DSH session bridge bootstrap. OpenCode
agent rules and the permission hook enforce read-only/role boundaries, internet limits, and
question-tool restrictions at the permission layer; verify each session's actual
agent/permissions/model/title with `kentaur_flow_session_inspect`, report that workspace grouping,
model changes and archive/quarantine are unavailable, and never use an invalid or ungrouped
session. Only after role setup is verified should Leader ask for the goal and propose scan-informed
brainstorm options before G0/dispatch.

## Model routing and sole-Leader human interface

- **Leader is the sole human interface:** only `kentaur-leader` may call `question` or
  `ask_user_question` or display any human question/approval card. Every other OpenCode agent
  gets deny rules for `question`/`ask_user_question`, and the permission hook refuses those
  actions outside `kentaur-leader`; non-Leader roles must return a structured `DECISION REQUEST`
  (context, exact question, options with `[RECOMMENDED]`, recommendation/why, evidence/rule IDs,
  impact) through Coordinator to Leader. Never tell another role to ask the human.
- **Tiered default-deny model policy:** hard rule for every role, subagent, default and harness
  route. Auto allowlist only eastern/open-weight `opencode-go/beam-contributor`,
  `iceman-contributor-free` (free/$0), `deepseek-v4.1-flash` ($0.15/$0.60 per 1M) and
  `hy4-flash` ($0.07/$0.281 per 1M); stale aliases `beam-free`/`longcat-2.5-free` excluded.
  Western commercial vendors (Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT/GPT, Microsoft,
  Mistral, xAI, Meta/Llama, Amazon, Cohere) are banned by default; `opencode-zen-free` excluded;
  other routes require Leader hard-task triple approval. Free-first; free normal/hard need
  benchmark score >=75/85; normal/easy paid routes need fresh remaining per-model budget >= $100;
  $60-$99 is hard-only; < $60/unknown/stale/corrupt budget, unknown pricing, over-cap or over-$1
  task cost is blocked; caps normal $0.50/$1, hard $2/$5 per 1M, per-task $1; discounts rank
  eligible only. Coordinator/Orchestrator and Leader may apply allowlisted tiered changes via DSH
  `session_bridge_select_model` with `taskTier`, rationale and cited benchmark evidence;
  Coordinator can create only allowlisted sessions and cannot request/approve exceptions.
  Non-allowlisted/western hard-task BYOK exceptions require Leader only + `taskTier: hard` +
  `taskId` + known prices + >= $60 verified budget, three fresh UI cards (model/tier/vendor/role/
  session/task/reason/cost/budget) each returning exact `Approve` (any abort fails closed),
  single-use 30-minute grant in `<DSH_HOME>/kflow-runs/model-approval-ledger.json` audited in
  `model-approval-audit.jsonl`, enforced by Host `llm/stream` guard. Allowlisted changes are
  session-local, read-back verified, audited to `model-routing-audit.jsonl` +
  `model-routing-evidence.json`; budget ledger/audit `model-budget-ledger.json` +
  `model-budget-audit.jsonl`; discovery proposals `model-discovery-proposals.json`. This OpenCode
  adapter exposes no model-selection tool; use DSH cross-harness bridge or report limit. One batch
  approval card in DSH bootstrap approves session creation only; allowlisted models are
  informational/automatic.
- **Playwright targets:** Leader-only direct approval in DSH via
  `playwright_target_approve({ target, sessionId: <QA root session id> })` with no human card;
  approval is inherited by Tester and expires per TTL. This adapter does not provide that tool or
  a target approval service; request authorization through a DSH Leader/Coordinator when
  available, otherwise record live UI/smoke checks `BLOCKED` and continue other checks.
- **Approval-card limitation:** OpenCode's host permission `ask` prompt for Keeper rulebook writes
  and Trainer proposals is local to the requesting session and cannot be routed to another
  session by this plugin. Use the DSH native Host bridge for Leader-session-only approval cards;
  never claim a local OpenCode permission prompt is Leader-session approval.

## Test and verify

```bash
npm test
npm run check
node scripts/verify-package.mjs
node scripts/verify-opencode-load.mjs
```

Tests are offline and do not claim live authenticated OpenCode runtime verification; live runtime
and external harness package mounting remain `NOT VERIFIED` until run on your host.
