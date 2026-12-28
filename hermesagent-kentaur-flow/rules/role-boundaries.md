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
