# Kentaur Flow rules for Cline (CLN)

Load `.cline/skills/kentaur-flow/SKILL.md` and `.cline/skills/dsh-delivery-contract/SKILL.md`.

- Leader (`kflow`) and Researcher (`research`) are the only internet-enabled roles.
- Only Editor presets edit project code. Use `.kentaur-flow/keeper/*.md` via MCP
  `kentaur_flow_keeper_add` for Keeper records.
- Pentester (`cybersecurity`) is read-only, safe, non-destructive and local-only.
- QA/Tester write only QA evidence. Redact secrets as `[REDACTED]`; unverified items are `NOT VERIFIED`.

- Only Leader (`kflow`) may call `ask_user_question` or display any human question/approval card; non-Leader roles return structured `DECISION REQUEST` messages through Coordinator to Leader.
- Model routing is Leader-decided; Leader/Coordinator may change root role sessions directly where Host tools exist (no human approval prompt/`approvalRef`): paid-plan provider free endpoints > other free (never `opencode-zen-free`) > subscription-covered paid > cheapest paid <= $1/1M input OR output with cited evidence; missing pricing refused. Portable packages cannot select models; report limits honestly.
- Playwright target approval is Leader-only direct approval via DSH Host when available; otherwise QA/Tester record UI/smoke checks `BLOCKED` and never show human cards.
