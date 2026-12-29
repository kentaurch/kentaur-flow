# Kentaur Flow rules for Cline (CLN)

Load `.cline/skills/kentaur-flow/SKILL.md` and `.cline/skills/dsh-delivery-contract/SKILL.md`.

- Leader (`kflow`) and Researcher (`research`) are the only internet-enabled roles.
- Only Editor presets edit project code. Use `.kentaur-flow/keeper/*.md` via MCP
  `kentaur_flow_keeper_add` for Keeper records.
- Pentester (`cybersecurity`) is read-only, safe, non-destructive and local-only.
- QA/Tester write only QA evidence. Redact secrets as `[REDACTED]`; unverified items are `NOT VERIFIED`.

- Only Leader (`kflow`) may call `ask_user_question` or display any human question/approval card; non-Leader roles return structured `DECISION REQUEST` messages through Coordinator to Leader.
- Default-deny model policy: only `opencode-go/beam-contributor`, `iceman-contributor-free`, `deepseek-v4.1-flash` and `hy4-flash` run automatically (stale aliases excluded); Anthropic/Claude, Google/Gemini and OpenAI/ChatGPT/GPT are banned; `opencode-zen-free` is excluded; every other route is approval-required and blocked by default. Leader and Coordinator apply allowlisted root-session changes where Host tools exist with rationale and cited evidence; a non-allowlisted, non-banned route requires Leader only + named `taskId`, three consecutive fresh UI cards each returning exact `Approve` (any abort fails closed), a single-use 30-minute grant in `model-approval-ledger.json` audited in `model-approval-audit.jsonl` enforced by the Host `llm/stream` guard; Coordinator cannot request or approve exceptions. Portable packages cannot select models; report limits honestly.
- Playwright target approval is Leader-only direct approval via DSH Host when available; otherwise QA/Tester record UI/smoke checks `BLOCKED` and never show human cards.
