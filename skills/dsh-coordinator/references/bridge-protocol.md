# Cross-harness bridge protocol (visible session coordination)

Twelve bounded tools coordinate root chat sessions in **DSH** (`sessionController`) or an external harness adapter without touching target files. A DSH prompt appears in the target chat inside the DSH Web UI and resumes cold sessions automatically. Supported harness ids/codes: `dsh`/`DSH` (full live bridge), `opencode`/`OPD` (live server HTTP API via `KENTAUR_FLOW_OPENCODE_URL` + auth env), plus registry/package entries `openhands`/`OHD`, `openharness`/`OHR`, `goose`/`GOO`, `hermesagent`/`HMA`, `openclaw`/`CLW`, `cline`/`CLN`. Only DSH and configured OpenCode have live session adapters; the other harness packages expose portable skills/rules/MCP and must report no live session control honestly. `session_bridge_harnesses` reports availability, capabilities and the editable `capabilities/harnesses.json` registry notes/benchmark placeholders; never fabricate benchmark scores or unlisted models.

Tools: `session_bridge_harnesses`, `session_bridge_list`, `session_bridge_inspect`, `session_bridge_create`, `session_bridge_rename`, `session_bridge_models`, `session_bridge_select_model`, `session_bridge_send`, `session_bridge_wait`, `session_bridge_read_tail`, `session_bridge_read_evidence`, `session_bridge_bootstrap_roles`, `session_bridge_verify_roles`. All target-harness tools accept optional `harness` (default `dsh`); omit `harness` on list to query all available adapters. External-harness rename/model calls require explicit `sessionId`. `session_bridge_bootstrap_roles` and `session_bridge_verify_roles` are Leader-only.

## 0. Preflight, capability choice and endpoint resolution

```text
kflow_preflight({ enforceReadOnly: true })
→ permissionPreset: read-only, sandbox: read-only, approval, active agentPreset, model
```

Read-only roles must see `permissionPreset: read-only`. Never dispatch work while the caller or target is at `danger-full-access`. Choose harnesses using `session_bridge_harnesses` plus the registry: for example PTC Mode needs a harness whose capability/availability reports PTC; fall back only through documented editor-modes fallback and state the limitation honestly.

```text
session_bridge_harnesses({})
→ adapters with id/code/label/available/reason/capabilities/benchmark

session_bridge_inspect({ harness, sessionId })
→ harness, harnessCode, title, agentPreset, permissionPreset, provider, model,
  reasoningEffort, cwd, running, agentAvailable, blank, cursor, active,
  queueLength, pendingInput
```

Confirm facts before the first send: `cwd` is inside the locked target, `agentPreset` is the expected dedicated role preset (Leader `kflow`, Coordinator `orchestrator`, Designer `designer`, Deep Scan Editor `deep-scan-editor` / Wide Scan Editor `wide-scan-editor` as assigned, Pentester `cybersecurity` when security-relevant, QA `egm`, Keeper Agent `custodian`, Researcher `research`, Trainer `teaching` when requested; Tester `tester` is a QA-only subagent, never a root session), `permissionPreset` is the approved boundary (DSH presets are locked read-only; OpenCode sessions report `opencode-session` until verified), and the title/id matches the endpoint the Leader gave you. `session_bridge_list({ harness?, query, limit })` returns compact rows for scanning. If two rows are plausible, ask; never pick the busier session. If a target uses the wrong preset, stop and ask the human (`fix-first [RECOMMENDED] / proceed with recorded waiver / abort`).

## Leader bootstrap vs Coordinator create

`session_bridge_bootstrap_roles` (Leader `kflow` only) always canonicalizes the Leader session title to `(Harness Code) - (Project Code): Leader` with read-back verification (both modes), asks auto vs manual provisioning, evaluates model candidates under the free-first / subscription / cheapest-paid policy (cap $1 per 1M input OR output unless free or human-confirmed plan), shows one batch approval card for the full roster, then creates role sessions inside the resolved DSH workspace (auto-creating it if missing, passing `workspaceId` rather than bare `cwd`) and applies read-back-verified session-local models. Tester is rejected. Project code is resolved from workspace config or inferred from folder name and shown in the card. Calling `mode: "ask"` without roles returns pending instructions after automatic is selected so Leader can collect model choices first. Manual mode returns no sessions; Leader asks for existing IDs and models. Immediately after setup Leader calls `session_bridge_verify_roles` to check preset/cwd/permission/model/title and workspace membership; valid ungrouped roster sessions are auto-attached, and other current-roster mismatches are auto-quarantined (rename `.` then archive when `workspaceRegistry.archiveSession` is available; rename-only fallback otherwise). Coordinator still supports direct `session_bridge_create` for individual missing roles; DSH creation always resolves/creates the workspace and passes `workspaceId`.

## Coordinator autonomous create and rename

```text
session_bridge_create({
  harness?, cwd, agentPreset, projectCode?, title?, provider?, model?, reasoningEffort?
})
```

* **Coordinator (`orchestrator`) only.** Never Tester (QA-only subagent). `cwd` must be absolute. `agentPreset` is one of the role presets above. Project code comes from explicit `projectCode` or workspace `.kentaur-flow.json` (`{"projectCode":"KT"}`), `.kentaur-flow/project.json`, or `.kentaur-flow/config.json`; if absent, Coordinator asks Leader/human at G0 and passes it. Codes are uppercase 2–8 chars starting with a letter (`KT`, `KS`, `KF` extensible).
* The title is fixed automatically to **`(Harness Code) - (Project Code): (Agent Role)`**, e.g. `DSH - KT: QA`, `OPD - KS: DS Editor`, `OHD - KF: WS Editor`, `GOO - KT: Designer`, `DSH - KS: Keeper`, `OHD - KT: Pentester`, `GOO - KT: Trainer`. Role labels: `Leader`, `Coordinator`, `Designer`, `DS Editor`, `WS Editor`, `Pentester`, `QA`, `Tester`, `Researcher`, `Keeper`, `Trainer`. An explicit `title` must equal that exact string or the call is refused.
* Optional model route is validated against that harness's model catalog and read back. The new DSH role session must still call `kflow_preflight` itself (and `designer_preflight` for Designer) to lock read-only; OpenCode should run `kentaur_flow_preflight` and confirm permissions; registry-only harness packages have manual permissions. Creating a session never changes another session's permission.
* Coordinator may **independently rename a session it created via `session_bridge_create`** without human permission, as long as the new title follows the same naming convention with the same harness and role. Other existing-session renames still require an explicit human `Yes` UI selection. Auto-rename tracking is in-memory for the current Host process.
* Renaming the caller's own DSH session needs no approval. Only Manager presets (`kflow`, `orchestrator`) may request a rename of another root session; Keeper Agent and all other roles are refused.

## Model governance (Leader asks; Coordinator applies)

1. **Only Leader (`kflow`) asks the human which model each chat session should use** and recommends with reasons from the target harness live model list (`session_bridge_models({ harness })`), capability registry and cited pricing/quality evidence. Policy: free models first (quality-reviewed), then subscribed models explicitly covered by the owner's plan, then cheapest paid; refuse any model priced above $1 per 1M input OR output unless free or covered by a confirmed plan. Other roles never ask model-choice questions. Leader may provision the roster with `session_bridge_bootstrap_roles` (one batch human approval card; session-local models) and must verify/quarantine current-roster sessions with `session_bridge_verify_roles` before dispatch.
2. Leader records the human's approved choice and relays it to Coordinator with target harness/session, current model, proposed model/effort, verbatim error/reason, and an approval reference (`approvalRef`).
3. **Coordinator (`orchestrator`) applies cross-session changes** with `session_bridge_select_model({ harness, sessionId, provider, model, reasoningEffort?, error, approvalRef })`. `approvalRef` and `error` are mandatory for every cross-session change; Coordinator does not ask the human a second time. The adapter validates the route against the current catalog, applies it to the target session only, and reads it back; a mismatch is reported as an error, never success. Changes are session-local and never rewrite the global default.
4. Every DSH session may change its **own** model without approval. Cross-session changes by any non-Coordinator preset (Leader, Editors, Designer, Pentester, QA, Keeper Agent, Researcher, Trainer) are refused. Keeper Agent has no cross-session rename/model rights.
5. `session_bridge_models({})` lists valid provider/model ids and supported reasoning effort ids; call it before proposing or applying a model. Unsupported model/effort is refused.

## Send, then wait from the returned cursor

```text
session_bridge_send({
  harness?, sessionId, text: "<brief>", mode: "queue",
  expectedCwd: "/locked/path",
  expectedAgentPreset: "orchestrator",
  expectedPermission: "read-only"
})
→ { accepted: true, sessionId, requestId, mode, preCursor, wasRunning }

session_bridge_wait({ harness?, sessionId, afterSeq: <preCursor>, timeoutMs: 45000, maxMessages: 6 })
→ { reason: "idle" | "input-required" | "timeout", cursor, active, running,
    queueLength, pendingInput, truncated, assistantMessages: [{ seq, time, role, text }] }
```

`expectedCwd` (absolute), `expectedAgentPreset` and `expectedPermission` are **mandatory**; the tool verifies the target row before queueing. On **mismatch** it queues nothing until the human selects exactly `Proceed once` in a UI prompt offering **`Fix first` / `Proceed once` / `Stop`**:

* `Fix first` (recommended): no send; fix the target session/cwd/preset/permission, then retry.
* `Proceed once`: sends this one prompt despite the mismatch; no waiver persists — the next call re-checks and can prompt again.
* `Stop`: no send; pause/report the mismatch.
* Skip, close, no answer, custom text, or unavailable UI: no send; pauses.

The result's `guardDecision` is `match` or `Proceed once`. `preCursor` is the whole point: `afterSeq` filters out history that predates your prompt, so you cannot mistake an old message for the Editor's answer. Advance the cursor (`afterSeq = cursor`) on each subsequent wait. `mode: "steer"` is only for stopping a wrong action; use `"queue"` for normal briefs and fix prompts.

## Human question routing and UI limits

`userQuestions.ask` requires a live root Agent, and the Web UI renders the card in that session's active composer (there is no cross-session inbox). The bridge routes approval questions to the human-facing **Leader** (`kflow`) session when a unique live Leader root session exists; a subagent caller is routed to its live root ancestor. If no route exists or the UI service is unavailable, the call pauses with no side effect and tells the caller to report the open question upward. An unanswered card never becomes consent.

## Evidence and tail reads

```text
session_bridge_read_tail({ harness?, sessionId, afterSeq, maxMessages })
→ state plus recent user/assistant text messages (seq, time, role, text)

session_bridge_read_evidence({ harness?, sessionId, afterSeq, maxRecords })
→ state plus tool/call and tool/result records:
  { seq, time, kind, callId, name, text, isError, redacted }
```

Use `session_bridge_read_evidence` to verify what a Coordinator, Designer, Editor or QA session actually ran instead of trusting a prose summary. Tool evidence text is secret-redacted (`[REDACTED]`) and length-bounded; if `redacted: true`, know that a secret-shaped value existed there and report the hygiene finding without reproducing it. `session_bridge_read_tail` returns message text only and skips tool events. Registry-only harness packages have no live adapter/evidence; OpenCode adapter evidence comes from session messages; report unavailable evidence honestly.

For UI work, require Designer evidence from `designer_preflight` + `kentaur_ai_studio_targets` + `kentaur_ai_studio_screenshot` + `read_image`; no shell/web/browser tools and no browser/curl fallback. Clicked states must be captured by QA (Elephant) through Coordinator, never by Designer. For QA, require direct six-lens EGM critique findings with file/line or tool evidence, rule IDs, QA evidence paths, and Playwright/AI Studio evidence where UI is in scope; QA may spawn the fresh-context **Tester** (Goldfish) subagent for plain-goal UI/UX walkthroughs, with Tester reporting evidence back to QA. Only **Leader** (`kflow`) and **Researcher** (`research`) may use internet tools; all other roles (including Pentester and Trainer) route web research through the bridge, and sourced findings are saved via Keeper Agent research records (`flow_keeper_add` kind `research`). Pentester (`cybersecurity`) evidence is conditional for security-relevant changes and separate from QA quality; Trainer (`teaching`) produces versioned lessons and human-approved prompt/skill proposals. Keeper Agent mirrors project knowledge into `.kentaur-flow/keeper/*.md`. All roles cite universal Taste/Agent rule IDs where relevant.

## Polling discipline and error handling

- Prefer `session_bridge_wait` (bounded, 45s typical, max 55000) over repeated `session_bridge_read_tail`. A busy loop wastes the run.
- **Retry:** only transient read-only failures after verifying target state (for example `ECONNRESET`, `502`/`503`/`504`, temporary unavailable). Do not retry `session_bridge_send` blindly; an unacknowledged prompt is not accepted delivery. Use `session_bridge_read_tail`/state to see whether anything was queued.
- **Region/HTTP 403 / blocked route:** pause, report the verbatim error as `BLOCKED` to Leader; only Leader asks the human for a model change and relays approval. Coordinator applies an approved change only with `approvalRef` + verbatim `error` via `session_bridge_select_model`.
- **Context overflow:** pause, request fresh context/summary or a human-approved model change through Leader; never invent output.
- **Stall:** `reason: "timeout"` is a normal outcome — read passive state, then wait again. After 3 consecutive timeouts with no new message, pause and report a **stall** with observed state (cursor, queueLength, running); never claim completion from silence.
- **Wrong folder/guard mismatch:** use the `Fix first` / `Proceed once` / `Stop` prompt semantics above; never bypass with text.
- **Unanswered:** any skip, close, no answer, custom text where an option is required, or unavailable UI pauses with no send/change and is reported; never treat silence or typed claims as approval.
- Use `session_bridge_read_tail` or `session_bridge_read_evidence` before a fix round so the fix prompt responds to the actual failure rather than memory.
- **Cross-harness limits:** unavailable adapter, unsupported capability, non-live harness package, or missing external session must be reported honestly. Registry-only harness packages expose portable skills/MCP; they do not support `session_bridge_create`/live session control. Poll/retry rules still apply.

## Hard refusals (they are features)

- **Self-send:** sending to your own DSH session id is refused. Pick the real endpoint.
- **Subagent child target:** child sessions are not valid targets. If the Editor is a child, the pipeline is miscomposed: report it to the Leader, do not spawn a workaround session to hide it.
- **Create non-Coordinator / Tester root:** only Coordinator (`orchestrator`) may call `session_bridge_create`; Tester is a QA-only subagent and cannot be created as a root session.
- **Naming violation:** wrong or malformed `(Harness Code) - (Project Code): (Role)` titles are refused; missing project code without workspace config asks G0/human.
- **Guard mismatch:** expected cwd/preset/permission mismatch queues nothing and opens the `Fix first` / `Proceed once` / `Stop` UI prompt; only exact `Proceed once` sends once.
- **Model change without Leader approval reference:** cross-session model change requires Coordinator preset + non-empty `approvalRef` + verbatim `error`; self DSH changes need no approval. Non-managers, Keeper Agent and subagents are refused cleanly.
- **Unrelated cross-session rename without human Yes:** refused/paused; Coordinator-created sessions under convention auto-rename without prompt.
- **Missing endpoint:** if `session_bridge_inspect`/`list` returns no plausible Editor, stop and ask the human which session is the Editor. Never "simulate" the Editor and paste your own words as its reply.

## One full round, end to end

```text
0 preflight → confirm caller read-only; check harnesses/capabilities
1 inspect   → confirm editor harness/sessionId, cwd, preset, permission, model
2 create/rename if missing → Coordinator creates under (Harness Code) - (Project Code): (Role)
2 send      → intake brief with expected* guards; record preCursor
3 wait      → afterSeq=preCursor; expect the spec note or the first gate block
4 audit     → check blocks against audit-checklist.md; read actual tool evidence
5 read      → grab exact failing block/tool result before writing the fix
6 send      → one targeted fix prompt per failed gate (round +1, full gate table)
7 wait/loop → until all gates PASS or round 3 ends
8 report    → gate table + verbatim evidence + residual + rulebook IDs to Leader
```

Keep one message per logical request. A brief that asks for the spec note, the implementation, and the report at once produces evidence you cannot audit.

## Reporting a stall

```text
STALL — editor session <id> (<title>, <harness>)
observed: reason=timeout x3, cursor=<n>, queueLength=<n>, running=<bool>,
          last message seq=<n> at <UTC> (role=<role>)
sent:     round <n> fix prompt for G<x> at <UTC>
need:     decision — re-send with steer, swap endpoint, or abort the run
```

No invented results, no "the Editor probably finished", no partial PASS.
