# Bridge protocol (visible session coordination)

Ten bounded tools coordinate another **root** DSH chat session without touching its files. Every prompt appears in the target chat inside the DSH Web UI and resumes cold sessions automatically.

## 0. Preflight and endpoint resolution

```text
kentaur_flow_preflight({ enforceReadOnly: true })
→ permissionPreset: read-only, sandbox: read-only, approval, active agentPreset, model
```

Read-only roles must see `permissionPreset: read-only`. Never dispatch work while the caller or target is at `danger-full-access`.

```text
kentaur_flow_session_inspect({ sessionId })
→ title, agentPreset, permissionPreset, provider, model, reasoningEffort,
  cwd, running, agentAvailable, blank, cursor, active, queueLength, pendingInput
```

Confirm **four** facts before the first send: `cwd` is inside the locked target, `agentPreset` is the expected dedicated role preset (Reviewer `evaluator`, Coordinator `orchestrator`, Artist `designer`, Deep Scan Editor `deep-scan-editor` / Wide Scan Editor `wide-scan-editor` as assigned, QA/EGM `egm`, Custodian `custodian`), `permissionPreset` is the approved boundary, and the title/id matches the endpoint the Reviewer gave you. `kentaur_flow_session_list({ query, limit })` also returns these fields for scanning. If two rows are plausible, ask; never pick the busier session. If a target is not using its dedicated preset, stop and ask the human (`fix-first [RECOMMENDED] / proceed with recorded waiver / abort`) — never silently proceed. The bridge tool also enforces its own guard prompt (see below) and does not accept a model's text claim as an answer.

`session_bridge_create({ cwd, agentPreset, title, provider?, model?, reasoningEffort? })` prepares a missing role session and returns its `sessionId`; the new role session must still call `kentaur_flow_preflight` itself (and `designer_preflight` for Artist) to lock read-only. It cannot set another session's permission.

## Session management (human-gated cross-session changes)

* Every session may rename or select a model for **itself** without a human prompt; changes are **session-local only** and never rewrite the global default.
* Only **Manager presets** (`evaluator`, `orchestrator`) may rename or change the model of **another root session**. Custodian has **no** cross-session rename/model rights (nor do `deep-scan-editor`, `wide-scan-editor`, `designer`, `egm` or subagent children).
* Cross-session rename and model change are enforced in the tool, not the prompt: the tool opens a UI question whose selected answer must be exactly **`Yes`**. No agent-written text, custom text, skip, close, or missing answer counts. Any other response applies **no change and pauses**.
* A cross-session model-change prompt shows: **Session title**, **Session ID**, **Role**, **Error** (required `error` argument: verbatim refusal/reason the human must see, secret-redacted), **Current model**, and **Proposed model**. The change is performed on the target Agent only, then **read back** from the target; a read-back mismatch is reported as an error, never as success. Cross-session rename also shows title/id/role and current/proposed title and verifies the accepted title.
* `session_bridge_models({})` lists valid provider/model ids and supported reasoning effort ids. Call it before selecting a model; unsupported effort/model is refused.

## Send, then wait from the returned cursor

```text
kentaur_flow_session_send({
  sessionId, text: "<brief>", mode: "queue",
  expectedCwd: "/locked/path",
  expectedAgentPreset: "orchestrator",
  expectedPermission: "read-only"
})
→ { accepted: true, sessionId, requestId, mode, preCursor, wasRunning }

session_bridge_wait({ sessionId, afterSeq: <preCursor>, timeoutMs: 45000, maxMessages: 6 })
→ { reason: "idle" | "input-required" | "timeout", cursor, active, running,
    queueLength, pendingInput, truncated, assistantMessages: [{ seq, time, role, text }] }
```

`expectedCwd` (absolute), `expectedAgentPreset` and `expectedPermission` are **mandatory**; the tool refuses missing values and verifies the target row before queueing. On **mismatch** it queues nothing until the human selects exactly `Proceed once` in a UI prompt offering **`Fix first` / `Proceed once` / `Stop`**:

* `Fix first` (recommended): no send; fix the target session/cwd/preset/permission, then retry.
* `Proceed once`: sends this one prompt despite the mismatch; no waiver persists — the next call re-checks and can prompt again.
* `Stop`: no send; pause/report the mismatch.
* Skip, close, no answer, custom text, or unavailable UI: no send; pauses.

The result's `guardDecision` is `match` or `Proceed once`. `preCursor` is the whole point: `afterSeq` filters out history that predates your prompt, so you cannot mistake an old message for the Editor's answer. Advance the cursor (`afterSeq = cursor`) on each subsequent wait.

## Human question routing and UI limits

`userQuestions.ask` requires a live root Agent, and the Web UI renders the question card in that session's active composer (there is no cross-session inbox). The bridge routes approval questions to the human-facing **Reviewer** (`evaluator`) session when a unique live Reviewer root session exists; a subagent caller is routed to its live root ancestor. If no route exists or the UI service is unavailable, the call pauses with no side effect and tells the caller to report the open question upward. The card can still wait unanswered until the user opens the owning session; an unanswered card never becomes consent.

## Evidence and tail reads

```text
kentaur_flow_session_context({ sessionId, afterSeq, maxMessages })
→ state plus recent user/assistant text messages (seq, time, role, text)

session_bridge_read_evidence({ sessionId, afterSeq, maxRecords })
→ state plus tool/call and tool/result records:
  { seq, time, kind, callId, name, text, isError, redacted }
```

Use `session_bridge_read_evidence` to verify what a Coordinator, Artist, Editor or QA/EGM session actually ran instead of trusting its prose summary. Tool evidence text is secret-redacted (`[REDACTED]`) and length-bounded; if `redacted: true`, know that a secret-shaped value existed there and report the hygiene finding without reproducing it. `kentaur_flow_session_context` returns message text only and skips tool events.

For UI work, require Artist evidence from `designer_preflight` + `kentaur_ai_studio_targets` + `kentaur_ai_studio_screenshot` + `read_image`; no shell/web/browser tools and no browser/curl fallback. Clicked states must be captured by QA through Coordinator, never by Artist. For QA/EGM, require direct six-lens EGM critique findings with file/line or tool evidence, rule IDs, and Playwright/AI Studio evidence where UI is in scope (no hidden reviewer subagent). QA and all non-Internet roles must route web research to Internet Mode/Researcher through the bridge; cited research is saved via Keeper research records. All roles cite universal Taste/Agent rule IDs where relevant.

## Polling discipline and error handling

- Prefer `session_bridge_wait` (bounded, 45s typical, max 55000) over repeated `kentaur_flow_session_context`. A busy loop wastes the run.
- **Retry:** only transient read-only failures after verifying target state (for example `ECONNRESET`, `502`/`503`/`504`, temporary unavailable). Do not retry `kentaur_flow_session_send` blindly; an unacknowledged prompt is not accepted delivery. Use `kentaur_flow_session_context`/`state` to see whether anything was queued.
- **Region/HTTP 403:** blocked route — pause, report the verbatim error as `BLOCKED`, and require a fresh human `Yes` for any proposed cross-session model change via `session_bridge_select_model` with the error shown.
- **Context overflow:** pause, request fresh context/summary or a human-approved model change; never invent output.
- **Stall:** `reason: "timeout"` is a normal outcome — read passive state, then wait again. After 3 consecutive timeouts with no new message, pause and report a **stall** with observed state (cursor, queueLength, running); never claim completion from silence.
- **Wrong folder/guard mismatch:** use the `Fix first` / `Proceed once` / `Stop` prompt semantics above; never bypass with text.
- **Unanswered:** any skip, close, no answer, custom text where an option is required, or unavailable UI pauses with no send/change and is reported; never treat silence or typed claims as approval.
- Use `kentaur_flow_session_context` or `session_bridge_read_evidence` before a fix round so the fix prompt responds to the actual failure rather than memory.
- `mode: "steer"` interrupts a running turn. Use it only to stop a wrong action (out-of-scope edit, destructive command). Use `"queue"` for normal briefs and fix prompts.

## Hard refusals (they are features)

- **Self-send**: sending to your own session id is refused — an agent that talks to itself proves nothing. Pick the real endpoint.
- **Subagent child target**: child sessions are not valid targets. If the Editor is a child, the pipeline is miscomposed: report it to the Reviewer, do not spawn a workaround session to hide it. Renames/model changes for another root session are allowed only for Manager presets; non-managers get a clean refusal.
- **Guard mismatch**: expected cwd/preset/permission mismatch queues nothing and opens the `Fix first` / `Proceed once` / `Stop` UI prompt; only exact `Proceed once` sends once.
- **Cross-session change without human Yes**: model change/rename is refused; custom text/skip/no answer pauses; `error` is mandatory for a cross-session model change.
- **Custodian or non-manager managing another session**: clean refusal; Custodian has no cross-session rename/model rights.
- **Cold session**: a send resumes a cold session automatically; that is expected, not an error.
- **Missing endpoint**: if `kentaur_flow_session_inspect`/`list` returns no plausible Editor, stop and ask the human which session is the Editor. Never "simulate" the Editor and paste your own words as its reply.

## One full round, end to end

```text
0 preflight → confirm caller read-only
1 inspect   → confirm editor sessionId, cwd, preset, permission, model
2 send      → intake brief with expected* guards; record preCursor
3 wait      → afterSeq=preCursor; expect the spec note or the first gate block
4 audit     → check blocks against audit-checklist.md; read actual tool evidence
5 read      → grab exact failing block/tool result before writing the fix
6 send      → one targeted fix prompt per failed gate (round +1, full gate table)
7 wait/loop → until all gates PASS or round 3 ends
8 report    → gate table + verbatim evidence + residual + rulebook IDs to Reviewer
```

Keep one message per logical request. A brief that asks for the spec note, the implementation, and the report at once produces evidence you cannot audit.

## Reporting a stall

```text
STALL — editor session <id> (<title>)
observed: reason=timeout x3, cursor=<n>, queueLength=<n>, running=<bool>,
          last message seq=<n> at <UTC> (role=<role>)
sent:     round <n> fix prompt for G<x> at <UTC>
need:     decision — re-send with steer, swap endpoint, or abort the run
```

No invented results, no "the Editor probably finished", no partial PASS.
