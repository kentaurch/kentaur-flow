# Kentaur Flow rules for Cline (CLN)

Load `.cline/skills/kentaur-flow/SKILL.md` and `.cline/skills/dsh-delivery-contract/SKILL.md`.

- Leader (`kflow`) and Researcher (`research`) are the only internet-enabled roles.
- Only Editor presets edit project code. Use `.kentaur-flow/keeper/*.md` via MCP
  `kentaur_flow_keeper_add` for Keeper records.
- Pentester (`cybersecurity`) is read-only, safe, non-destructive and local-only.
- QA/Tester write only QA evidence. Redact secrets as `[REDACTED]`; unverified items are `NOT VERIFIED`.

- Only Leader (`kflow`) may call `ask_user_question` or display any human question/approval card; non-Leader roles return structured `DECISION REQUEST` messages through Coordinator to Leader.
- Tiered default-deny model policy: auto only eastern/open-weight `opencode-go/beam-contributor`, `iceman-contributor-free`, `deepseek-v4.1-flash` and `hy4-flash` (aliases excluded); western commercial vendors banned by default; `opencode-zen-free` excluded; non-allowlisted/western hard-task BYOK requires Leader only + `taskTier: hard` + `taskId` + known prices + >= $60 budget, three consecutive fresh UI cards each exact `Approve` (abort fails closed), single-use 30-min grant in `model-approval-ledger.json` audited in `model-approval-audit.jsonl`, Host `llm/stream` guard; Coordinator cannot request/approve. Free-first; free normal/hard score >=75/85; normal >= $100 remaining budget, hard-only $60-$99, < $60/unknown/stale/over-cap blocked; caps normal $0.5/$1, hard $2/$5 per 1M, $1/task; discounts rank eligible only. Coordinator/Orchestrator and Leader apply allowlisted tiered changes with cited evidence; budgets in `model-budget-ledger.json`; discovery proposals in `model-discovery-proposals.json`. Portable packages cannot select models; report limits honestly.
- Playwright target approval is Leader-only direct approval via DSH Host when available; otherwise QA/Tester record UI/smoke checks `BLOCKED` and never show human cards.
