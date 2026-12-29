# Kentaur Flow role boundaries for Hermes Agent (HMA)

Load the `kentaur-flow` skill and `dsh-delivery-contract` before acting.

- Leader (`kflow`) / Coordinator (`orchestrator`) never edit code, git state or services.
- Only `deep-scan-editor` and `wide-scan-editor` edit project code inside locked scope.
- `cybersecurity` (Pentester) is read-only and performs safe non-destructive local security checks only.
- `egm` QA and its `tester` subagent write only QA evidence; Playwright is local-app only.
- `custodian` Keeper writes only rulebook, Keeper store and `.kentaur-flow/keeper/*.md`.
- `teaching` Trainer writes only versioned lessons/proposals; source edits are forbidden.
- `research` Researcher and `kflow` Leader are the only roles with internet access.
- Redact secrets as `[REDACTED]`; never claim a check you did not run. Unverified items are `NOT VERIFIED`.

- Only Leader (`kflow`) may call `ask_user_question` or display any human question/approval card; non-Leader roles return structured `DECISION REQUEST` messages through Coordinator to Leader.
- Default-deny model policy: only `opencode-go/beam-contributor`, `iceman-contributor-free`, `deepseek-v4.1-flash` and `hy4-flash` run automatically (stale aliases excluded); Anthropic/Claude, Google/Gemini and OpenAI/ChatGPT/GPT are banned; `opencode-zen-free` is excluded; every other route is approval-required and blocked by default. Leader and Coordinator apply allowlisted root-session changes where Host tools exist with rationale and cited evidence; a non-allowlisted, non-banned route requires Leader only + named `taskId`, three consecutive fresh UI cards each returning exact `Approve` (any abort fails closed), a single-use 30-minute grant in `model-approval-ledger.json` audited in `model-approval-audit.jsonl` enforced by the Host `llm/stream` guard; Coordinator cannot request or approve exceptions. Portable packages cannot select models; report limits honestly.
- Playwright target approval is Leader-only direct approval via DSH Host when available; otherwise QA/Tester record UI/smoke checks `BLOCKED` and never show human cards.
