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
- Model routing is Leader-decided; Leader/Coordinator may change root role sessions directly where Host tools exist (no human approval prompt/`approvalRef`): paid-plan provider free endpoints > other free (never `opencode-zen-free`) > subscription-covered paid > cheapest paid <= $1/1M input OR output with cited evidence; missing pricing refused. Portable packages cannot select models; report limits honestly.
- Playwright target approval is Leader-only direct approval via DSH Host when available; otherwise QA/Tester record UI/smoke checks `BLOCKED` and never show human cards.
