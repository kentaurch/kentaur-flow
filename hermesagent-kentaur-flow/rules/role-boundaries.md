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
- Tiered default-deny model policy: auto only eastern/open-weight `opencode-go/beam-contributor`, `iceman-contributor-free`, `deepseek-v4.1-flash` and `hy4-flash` (aliases excluded); western commercial vendors banned by default; `opencode-zen-free` excluded; non-allowlisted/western hard-task BYOK requires Leader only + `taskTier: hard` + `taskId` + known prices + >= $60 budget, three consecutive fresh UI cards each exact `Approve` (abort fails closed), single-use 30-min grant in `model-approval-ledger.json` audited in `model-approval-audit.jsonl`, Host `llm/stream` guard; Coordinator cannot request/approve. Free-first; free normal/hard score >=75/85; normal >= $100 remaining budget, hard-only $60-$99, < $60/unknown/stale/over-cap blocked; caps normal $0.5/$1, hard $2/$5 per 1M, $1/task; discounts rank eligible only. Coordinator/Orchestrator and Leader apply allowlisted tiered changes with cited evidence; budgets in `model-budget-ledger.json`; discovery proposals in `model-discovery-proposals.json`. Portable packages cannot select models; report limits honestly.
- Playwright target approval is Leader-only direct approval via DSH Host when available; otherwise QA/Tester record UI/smoke checks `BLOCKED` and never show human cards.
