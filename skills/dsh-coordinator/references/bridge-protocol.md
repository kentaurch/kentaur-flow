# Cross-harness bridge protocol (visible session coordination)

Thirteen bounded tools coordinate root chat sessions in **DSH** (`sessionController`) or an external harness adapter without touching target files. A DSH prompt appears in the target chat inside the DSH Web UI and resumes cold sessions automatically. Supported harness ids/codes: `dsh`/`DSH` (full live bridge), `opencode`/`OPD` (live server HTTP API via `KENTAUR_FLOW_OPENCODE_URL` + auth env), plus registry/package entries `openhands`/`OHD`, `openharness`/`OHR`, `goose`/`GOO`, `hermesagent`/`HMA`, `openclaw`/`CLW`, `cline`/`CLN`. Only DSH and configured OpenCode have live session adapters; the other harness packages expose portable skills/rules/MCP and must report no live session control honestly. `session_bridge_harnesses` reports availability, capabilities and the editable `capabilities/harnesses.json` registry notes/benchmark placeholders; never fabricate benchmark scores or unlisted models.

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

Confirm facts before the first send: `cwd` is inside the locked target, `agentPreset` is the expected dedicated role preset (Leader `kflow`, Coordinator `orchestrator`, Designer `designer`, Deep Scan Editor `deep-scan-editor` / Wide Scan Editor `wide-scan-editor` as assigned, Pentester `cybersecurity` when security-relevant, QA `egm`, Keeper Agent `custodian`, Researcher `research`, Trainer `teaching` when requested; Tester `tester` is a QA-only subagent, never a root session), `permissionPreset` is the approved boundary (DSH presets are locked read-only; OpenCode sessions report `opencode-session` until verified), and the title/id matches the endpoint the Leader gave you. `session_bridge_list({ harness?, query, limit })` returns compact rows for scanning. If two rows are plausible, ask; never pick the busier session. If a target uses the wrong preset, stop and return a structured `DECISION REQUEST` to Leader (`fix-first [RECOMMENDED] / recommended waiver / abort`); Leader decides and only Leader may ask the human, in the Leader session. Never call `ask_user_question`.

## Leader bootstrap vs Coordinator create

`session_bridge_bootstrap_roles` (Leader `kflow` only) always canonicalizes the Leader session title to `(Harness Code) - (Project Code): Leader` with read-back verification (both modes), asks auto vs manual provisioning, evaluates Leader-selected allowlisted model candidates under the default-deny policy, and shows one batch approval card whose exact `Approve` approves **creating role sessions only**. Hard rule: only `opencode-go/beam-contributor`, `opencode-go/iceman-contributor-free`, `opencode-go/deepseek-v4.1-flash` and `opencode-go/hy4-flash` run automatically (stale aliases `beam-free`/`longcat-2.5-free` are not allowlisted); Anthropic/Claude, Google/Gemini and OpenAI/ChatGPT/GPT are unconditionally banned; `opencode-zen-free` is excluded; every other route is approval-required and blocked (for example `commandcode`, `qwen-token-plan`). Models are informational, applied automatically, and audited to `<DSH_HOME>/kflow-runs/model-routing-audit.jsonl` + `model-routing-evidence.json`; no human model-choice card exists for allowlisted models. It creates role sessions inside the resolved DSH workspace (auto-creating it if missing, passing `workspaceId` rather than bare `cwd`) and applies read-back-verified session-local models. Tester is rejected. Project code is resolved from workspace config or inferred from folder name and shown in the card. Calling `mode: "ask"` without roles returns pending instructions after automatic is selected so Leader can research/select allowlisted models itself. Manual mode returns no sessions; Leader asks the human for existing IDs only and selects/applies allowlisted models with `session_bridge_select_model`. Immediately after setup Leader calls `session_bridge_verify_roles` to check preset/cwd/permission/model/title and workspace membership; valid ungrouped roster sessions are auto-attached, and other current-roster mismatches are auto-quarantined (rename `.` then archive when `workspaceRegistry.archiveSession` is available; rename-only fallback otherwise). Coordinator still supports direct `session_bridge_create` for individual missing roles (allowlisted models only; Coordinator cannot create exceptions); DSH creation always resolves/creates the workspace and passes `workspaceId`.

## Coordinator autonomous create and rename

```text
session_bridge_create({
  harness?, cwd, agentPreset, projectCode?, title?, provider?, model?, reasoningEffort?
})
```

* **Coordinator (`orchestrator`) only.** Never Tester (QA-only subagent). `cwd` must be absolute. `agentPreset` is one of the role presets above. Project code comes from explicit `projectCode` or workspace `.kentaur-flow.json` (`{"projectCode":"KT"}`), `.kentaur-flow/project.json`, or `.kentaur-flow/config.json`; if absent, Coordinator sends a structured `DECISION REQUEST` to Leader at G0 and passes the decision; never ask the human directly. Codes are uppercase 2–8 chars starting with a letter (`KT`, `KS`, `KF` extensible).
* The title is fixed automatically to **`(Harness Code) - (Project Code): (Agent Role)`**, e.g. `DSH - KT: QA`, `OPD - KS: DS Editor`, `OHD - KF: WS Editor`, `GOO - KT: Designer`, `DSH - KS: Keeper`, `OHD - KT: Pentester`, `GOO - KT: Trainer`. Role labels: `Leader`, `Coordinator`, `Designer`, `DS Editor`, `WS Editor`, `Pentester`, `QA`, `Tester`, `Researcher`, `Keeper`, `Trainer`. An explicit `title` must equal that exact string or the call is refused.
* Optional model route is validated against that harness's model catalog and read back. The new DSH role session must still call `kflow_preflight` itself (and `designer_preflight` for Designer) to lock read-only; OpenCode should run `kentaur_flow_preflight` and confirm permissions; registry-only harness packages have manual permissions. Creating a session never changes another session's permission.
* Coordinator may **independently rename a session it created via `session_bridge_create`** without human permission, as long as the new title follows the same naming convention with the same harness and role. Other existing-session renames still require an explicit human `Yes` selection on the card routed only to the Leader session. Auto-rename tracking is in-memory for the current Host process.
* Renaming the caller's own DSH session needs no approval. Only Manager presets (`kflow`, `orchestrator`) may request a rename of another root session; Keeper Agent and all other roles are refused.

## Model governance (tiered default-deny; Coordinator/Orchestrator applies within policy; Leader exceptions)

1. **Hard default-deny policy:** automatic routing only to owner-approved eastern/open-weight allowlist routes: `opencode-go/beam-contributor`, `opencode-go/iceman-contributor-free` (free/$0), `opencode-go/deepseek-v4.1-flash` ($0.15/$0.60 per 1M), `opencode-go/hy4-flash` ($0.07/$0.281 per 1M). Stale aliases `beam-free`/`longcat-2.5-free` are not allowlisted. Western commercial vendors (Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT/GPT, Microsoft/Copilot/Phi, Mistral, xAI/Grok, Meta/Llama, Amazon/Nova, Cohere, AI21, Perplexity) are banned by default; `opencode-zen-free` is excluded; every other route is `approval-required` and blocked by default. Subscription-tier bypasses, missing-pricing allowances, price-cap heuristics and expensive auto-fallbacks are removed.
2. **Task tiers and budget/price rules:** Coordinator/Orchestrator classifies `taskTier` (`easy`/`normal`/`hard`). Free models are preferred; free normal/hard use requires benchmark score >=75/85 (pass `qualityScore` or cited evidence `scores`). Normal/easy paid routes need fresh remaining per-model budget >=**$100**; **$60-$99** is hard-only; <**$60**, unknown/stale/corrupt budget, unknown pricing, over-cap or over-$1 estimated task cost is blocked. Caps: normal **$0.50/$1.00** per 1M, hard **$2.00/$5.00** per 1M, per-task **$1.00**. Discounts (`discountPercent`) only rank eligible models and never promote ineligible routes.
3. **Authority:** **You (Coordinator/Orchestrator) and Leader may apply allowlisted tiered model changes** via `session_bridge_select_model` on any root role session (including self/Leader) with required `taskTier`, `provider`, `model`, `rationale`, cited/benchmarkEvidence (or cached), optional `reasoningEffort`, `taskProfile`, `qualityScore`, `estimatedTaskCostUsd`, `discountPercent`. You may create sessions only with allowlisted models; you cannot request or approve non-allowlisted exceptions; other roles are refused and must return a structured `DECISION REQUEST`. Re-evaluate before each task/phase, on task-tier/category changes, failures (quota/HTTP 403/context/tool), budget/benchmark changes, and periodically; switch between turns unless blocked.
4. **Leader-only hard-task BYOK exceptions:** only Leader (`kflow`) may call `session_bridge_select_model` with a named western/non-eastern route, `taskTier: "hard"`, named `taskId`, known `inputPricePerMillion`/`outputPricePerMillion`, `rationale` and fresh remaining budget >=$60. Three consecutive fresh UI cards (model, task tier, vendor scope, role, session, task/run, reason, cost impact, budget/price check) must each return exact `Approve`; any No/cancel/timeout/custom text/skip/unavailable UI aborts with no change and no grant. Success issues a single-use 30-minute grant in `<DSH_HOME>/kflow-runs/model-approval-ledger.json`, audited in `model-approval-audit.jsonl`, activated after selection read-back, and enforced by the Host `llm/stream` guard: excluded/invalid always refused; allowlisted free pass; allowlisted paid need fresh budget >=$60 and caps; other routes require an active/consumed unexpired grant matching exact session+role+provider/model. First stream consumes; exact follow-ups until expiry; reuse refused; missing role/ledger errors fail closed.
5. **Evidence and audit:** trusted sources artificialanalysis.ai, arena.ai, openrouter.ai, benchlm.ai, configured provider docs; `benchmarkEvidence` entries `{sourceUrl, checkedAt?, summary, scores?}` (up to 8). Every applied allowlisted change is catalog-validated, session-local, read-back verified, and audited to `<DSH_HOME>/kflow-runs/model-routing-audit.jsonl` + `model-routing-evidence.json`; budgets in `model-budget-ledger.json` + `model-budget-audit.jsonl`; discovery evidence/proposals in `model-discovery-snapshot.json`, `model-discovery-proposals.json`, `model-discovery-audit.jsonl` (never auto-applies policy). Global defaults never change.
6. `session_bridge_models({harness})` returns allowlisted models with reasoning efforts, billing class, current remaining budget/status, policy (banned/eastern vendors, exclusions, pricing, budget/price caps, tiers, discounts, discovery status), task profiles and cached evidence; banned/excluded/non-allowlisted models are hidden. If a model fails, switch to the next eligible allowlisted task-fit model in the same tier; non-allowlisted fallback requires Leader hard-task triple approval; if none remains report `BLOCKED` with exact errors.
7. Leader may provision the roster with `session_bridge_bootstrap_roles` (one card for session creation only; allowlisted tiered models auto-applied/audited) and must verify/quarantine current-roster sessions with `session_bridge_verify_roles` before dispatch.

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

`expectedCwd` (absolute), `expectedAgentPreset` and `expectedPermission` are **mandatory**; the tool verifies the target row before queueing. On **mismatch** it queues nothing until the unique live Leader session receives the card and selects exactly `Proceed once`; the card offers **`Fix first` / `Proceed once` / `Stop`** and is never shown in a non-Leader session (no unique Leader -> fail closed, no card):

* `Fix first` (recommended): no send; fix the target session/cwd/preset/permission, then retry.
* `Proceed once`: sends this one prompt despite the mismatch; no waiver persists — the next call re-checks and can prompt again.
* `Stop`: no send; pause/report the mismatch.
* Skip, close, no answer, custom text, unavailable UI, or no unique Leader session: no send; pauses/fails closed with no card.

The result's `guardDecision` is `match` or `Proceed once`. `preCursor` is the whole point: `afterSeq` filters out history that predates your prompt, so you cannot mistake an old message for the Editor's answer. Advance the cursor (`afterSeq = cursor`) on each subsequent wait. `mode: "steer"` is only for stopping a wrong action; use `"queue"` for normal briefs and fix prompts.

## Human question routing and UI limits

**Only Leader (`kflow`) may call `ask_user_question` or display any human question/approval card.** Host guards hide/refuse `ask_user_question` in every non-Leader preset. `userQuestions.ask` renders cards in the target Agent's session composer; there is no cross-session inbox.

- Non-Leader roles never ask the human. When blocked or needing a decision they return a structured **`DECISION REQUEST`** (context, exact question, options with `[RECOMMENDED]`, recommendation/why, evidence/rule IDs, impact) through Coordinator. Leader decides from locked scope, rulebook (query Keeper), policy and evidence, and sends a binding decision back through Coordinator.
- Keeper rulebook saves, Trainer proposal approvals, WAIVED gates, cross-session rename confirmations and bridge send-guard cards are routed by Host code to the **unique live Leader root in the same workspace** (subagent callers walk to their root first). If there is no unique live Leader, the call fails closed with no card and no side effect. Such cards are only ever displayed in the Leader session, never in Keeper/Trainer/Coordinator/QA sessions.
- Only genuinely human-only decisions (scope change, waiver, sensitive security exception, rulebook/Trainer approval, non-allowlisted model exception) are escalated by Leader in the Leader session. Model exception cards are Leader-only and require three consecutive fresh exact `Approve` selections; any abort fails closed with no grant. Unanswered/custom-text cards never become consent.
- **Playwright target approval is Leader-only direct approval with no human card.** QA/EGM returns a structured `DECISION REQUEST` through Coordinator to Leader with exact target origin/purpose. Leader validates scope/policy and calls `playwright_target_approve({ target, sessionId: <QA root session id> })`; approval is stored for that QA session and inherited by its Tester subagent, with safety/blocked-port/host checks still enforced and TTL expiry. QA/Tester cannot approve. Denied/invalid/out-of-scope/unavailable target -> QA records UI/smoke checks `BLOCKED` and continues.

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
- **Region/HTTP 403 / blocked route:** report the verbatim error to Leader; Leader and/or Coordinator re-evaluate `session_bridge_models` and switch to the next allowlisted task-fit model via `session_bridge_select_model`; a non-allowlisted fallback requires Leader-only triple approval. If no allowlisted model remains, pause as `BLOCKED`.
- **Context overflow:** request fresh context/summary and/or switch to the next allowlisted task-fit model via Leader/Coordinator; if no allowlisted model/context recovery works, pause `BLOCKED`; never invent output.
- **Stall:** `reason: "timeout"` is a normal outcome — read passive state, then wait again. After 3 consecutive timeouts with no new message, pause and report a **stall** with observed state (cursor, queueLength, running); never claim completion from silence.
- **Wrong folder/guard mismatch:** the `Fix first` / `Proceed once` / `Stop` card is routed only to the Leader session; never bypass with text or show a card elsewhere.
- **Unanswered:** any skip, close, no answer, custom text where an option is required, unavailable UI, or missing unique Leader pauses/fails closed with no send/change and no card; never treat silence or typed claims as approval.
- Use `session_bridge_read_tail` or `session_bridge_read_evidence` before a fix round so the fix prompt responds to the actual failure rather than memory.
- **Cross-harness limits:** unavailable adapter, unsupported capability, non-live harness package, or missing external session must be reported honestly. Registry-only harness packages expose portable skills/MCP; they do not support `session_bridge_create`/live session control. Poll/retry rules still apply.

## Hard refusals (they are features)

- **Self-send:** sending to your own DSH session id is refused. Pick the real endpoint.
- **Subagent child target:** child sessions are not valid targets. If the Editor is a child, the pipeline is miscomposed: report it to the Leader, do not spawn a workaround session to hide it.
- **Create non-Coordinator / Tester root:** only Coordinator (`orchestrator`) may call `session_bridge_create`; Tester is a QA-only subagent and cannot be created as a root session.
- **Naming violation:** wrong or malformed `(Harness Code) - (Project Code): (Role)` titles are refused; missing project code without workspace config returns a structured `DECISION REQUEST` to Leader at G0 (never asks the human directly).
- **Guard mismatch:** expected cwd/preset/permission mismatch queues nothing and routes the `Fix first` / `Proceed once` / `Stop` card to the unique Leader session only; only exact `Proceed once` sends once; no unique Leader -> fail closed.
- **Model change by unauthorized role / non-allowlisted model:** only Leader (`kflow`) and Coordinator (`orchestrator`) may apply allowlisted tiered changes on root role sessions; other roles, subagents and Keeper Agent are refused. Western commercial vendors are banned by default; excluded `opencode-zen-free` and non-allowlisted routes fail closed without a valid single-use Leader hard-task triple-approved grant; budget/price/benchmark violations, unknown profiles or missing rationale/evidence are refused cleanly. Coordinator cannot request or approve exceptions.
- **Unrelated cross-session rename without human Yes:** refused/paused unless the unique Leader session shows the card and the human selects exact `Yes`; Coordinator-created sessions under convention auto-rename without prompt.
- **Missing endpoint:** if `session_bridge_inspect`/`list` returns no plausible Editor, stop and return a structured `DECISION REQUEST` to Leader for a replacement decision; never ask the human directly and never "simulate" the Editor and paste your own words as its reply.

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
