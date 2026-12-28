# Cross-harness bridge, harness packages, naming and model governance

## Harness codes and packages

| Harness id | Code | Integration | Live session bridge |
|---|---|---|---|
| `dsh` | `DSH` | DeepSeek Harness native plugin in this repo | Full (`sessionController`) |
| `opencode` | `OPD` | `opencode-kentaur-flow/` server plugin + HTTP API adapter (`KENTAUR_FLOW_OPENCODE_URL` + auth env) | Full |
| `openhands` | `OHD` | `openhands-kentaur-flow/` portable agent/skills/MCP package | No live adapter (registry-only, honest limit) |
| `openharness` | `OHR` | `openharness-kentaur-flow/` plugin manifest (`.openharness-plugin/plugin.json`) with agents/commands/skills/MCP | No live adapter (registry-only) |
| `goose` | `GOO` | `goose-kentaur-flow/` MCP extension + recipes + `.goosehints` | No live adapter (registry-only) |
| `hermesagent` | `HMA` | `hermesagent-kentaur-flow/` skills, plugin bundle, MCP config | No live adapter (registry-only) |
| `openclaw` | `CLW` | `openclaw-kentaur-flow/` skills, plugin metadata, MCP config | No live adapter (registry-only) |
| `cline` | `CLN` | `cline-kentaur-flow/` `.cline/skills`, `.clinerules`, MCP config, SDK plugin example | No live adapter (registry-only) |

`session_bridge_harnesses` reports registry availability/capabilities honestly; only DSH and
configured OpenCode expose live session control. The other harness packages share the portable
role contract/skills and a local MCP bridge (`flow-keeper-mcp` style stdio server from the
package) so they can use Flow Graph/Keeper/rulebook/trainer tools without pretending to support
live session creation. The editable capability/benchmark registry lives at
`capabilities/harnesses.json` (scores intentionally unset until sourced; Researcher may refresh
sourced notes into Keeper records; never fabricate scores).

## Role-session naming convention

Coordinator-created role sessions MUST be titled exactly:

`(Harness Code) - (Project Code): (Agent Role)`

Examples: `DSH - KT: QA`, `OPD - KS: DS Editor`, `OHD - KF: WS Editor`, `GOO - KT: Designer`,
`DSH - KS: Keeper`, `OPD - KF: Researcher`, `OHD - KT: Pentester`, `GOO - KT: Trainer`.

Role labels: `Leader`, `Coordinator`, `Designer`, `DS Editor`, `WS Editor`, `Pentester`, `QA`,
`Tester`, `Researcher`, `Keeper`, `Trainer`. Tester is a QA-only subagent, never a root session.

Project codes: `KT` = Kentaur Trade, `KS` = Kentaur Soft, `KF` = Kentaur Flow; accept future
uppercase 2-8 character codes. Resolve from explicit input or workspace `.kentaur-flow.json`
(`{"projectCode":"KT"}`), `.kentaur-flow/project.json`, or `.kentaur-flow/config.json`. When absent,
Leader bootstrap infers a safe code from the workspace folder name (for example `kentaursoft-01` ->
`KE01`, `kentaur-flow` -> `KF`) and shows it as `inferred` in the workspace/roster approval card for
human override. Coordinator may create/rename sessions it created under this convention without
permission; unrelated existing-session renames need fresh human Yes.

## Session start, Leader bootstrap, verification and model governance

0. **Automatic workspace first:** On a new conversation Leader calls `kflow_preflight` then
   `kflow_workspace_context` before asking the human anything. It uses the session cwd automatically
   (read-only scan: path, Git branch/tracked files/dirty, manifests, README, Flow Graph status and
   configured/inferred project code), presents the review summary, and asks one workspace
   confirmation question. It never asks for a repo/directory when cwd is valid.
1. After workspace confirmation **Leader** (`kflow`) calls `session_bridge_bootstrap_roles`.
   It always first canonicalizes the Leader's own title to `(Harness Code) - (Project Code): Leader`
   (for example `DSH - KE01: Leader`) with read-back verification, even overwriting a custom title,
   then asks whether to create needed role sessions automatically under the Leader's current
   workspace/project or to provide existing chat session IDs manually. Only Leader may call it; it
   never creates Tester root sessions. Calling `mode: "ask"` without roles returns pending
   automatic-mode instructions after the human chooses automatic so Leader can collect model
   choices first.
2. Automatic mode creates sessions after one batch human approval card for the full role roster,
   sessions, models, tiers and pricing evidence. Project code is resolved from workspace config or
   inferred from the folder and displayed with its source in the card. In DSH, every role session is
   created with `workspaceId` inside the resolved workspace record; if no workspace exists for the
   exact Leader folder, `workspaceRegistry.create(cwd)` auto-creates it first. The adapter never
   falls back to `cwd`-only creation because DSH would show that session under Ungrouped; creation
   verifies membership and returns `workspaceId`, `workspacePath`, `workspaceTitle`,
   `workspaceCreated`.
3. **Model selection policy** (Leader only asks the human):
   - prefer currently free models, after reviewing quality/benchmarks;
   - otherwise models covered by an explicitly human-confirmed subscription/token plan;
   - otherwise the cheapest acceptable paid model with cited pricing evidence from
     artificialanalysis.ai, arena.ai, openrouter.ai or benchlm.ai when available;
   - **cap: any model priced above US$1 per million input OR output tokens is refused** unless it
     is currently free or the owner confirms a subscription/token plan covering it;
   - missing pricing evidence is refused for paid selection; never invent prices/scores/models.
4. Leader relays an approved change (target harness/session, current→proposed model/effort,
   verbatim error/reason, `approvalRef`) to Coordinator, who calls `session_bridge_select_model`
   without a second human prompt; the adapter validates against the model catalog and reads the
   selection back. Changes are session-local and never alter global defaults.
5. `session_bridge_models({ harness })` lists selectable models/effort values. Reasoning defaults
   to `"default"` unless a supported level is explicitly selected.
6. **Verify and quarantine current roster:** Immediately after automatic bootstrap or manual IDs,
   Leader calls `session_bridge_verify_roles({ cwd, projectCode, roles: [{ agentPreset, sessionId,
   provider, model, reasoningEffort?, expectedPermission }] })`. It checks agent preset, matching
   cwd, read-only boundary for read-only roles, approved provider/model/effort, exact naming title
   and DSH workspace membership. A valid current-roster session with matching cwd that is missing
   from its workspace membership is auto-attached/repaired (`workspaceMembership` ->
   `ensureSessionWorkspace`, creating the workspace if missing) and reported with `workspace.*`.
   Other current-roster mismatches are auto-quarantined by renaming the title to `.` and archiving
   where the adapter supports it (DSH uses `workspaceRegistry.archiveSession({ stopActivity: true })`;
   adapters without archive report the limitation and still rename `.`). The tool never deletes
   sessions permanently and never touches the Leader itself or unrelated sessions outside the supplied
   current roster. Missing/quarantined sessions must be replaced by the human or re-provisioned until
   `allVerified: true`. Every call appends one JSONL audit record (including workspace repair,
   failures and quarantine outcomes) to `<DSH_HOME>/kflow-runs/role-verification-audit.jsonl` (or
   under `DSH_KFLOW_RUNS_DIR`); the result includes `audit.recorded`, `audit.path` and `audit.error`.
   Leader must cite the audit path/status, workspace IDs and quarantined/missing roles in G0 evidence
   and the LOCKED SCOPE.
7. Only after role setup verifies does Leader ask the goal/task and run scan-informed brainstorming
   (options with recommendation, why and trade-offs); human approves the brainstorm plan before G0
   lock and Coordinator dispatch.

## Keeper project Markdown knowledge base

In Custodian Mode (`custodian` / Keeper Agent), `flow_keeper_add` writes an organized Markdown
record into the active project at:

`<workspace>/.kentaur-flow/keeper/`

Files: `README.md` (index/counts), `decisions.md`, `rules.md`, `summaries.md`, `handoffs.md`,
`graph-index.md`, `notes.md`, `research.md`. Each file is path-confined (symlink refused, no
traversal), atomically written (0600), secret-checked, and keeps newest records first with a
bounded size/history. The JSON Keeper store remains the backward-compatible mirror and search
index. Researcher/Editors writing Keeper records may opt into project Markdown with
`projectMarkdown: true`; Keeper Agent writes there by default. Keeper writes nowhere else in the
project. Keeper records answers rule/taste questions from the rulebook and never acts as Trainer.
