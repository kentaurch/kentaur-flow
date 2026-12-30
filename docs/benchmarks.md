# Kentaur Flow benchmarks and verification data

All numbers below are local measurements or explicitly labeled unknowns. Nothing here is a
cross-vendor model ranking, and no benchmark score is invented. Re-run the scripts on your host
before using a number in a decision.

## Local verification dashboard

Reproduce the dashboard and raw data with:

```bash
node scripts/verify-harness-matrix.mjs
```

Outputs:

- Dashboard (transparent light): [`docs/assets/charts/harness-comparison-light.svg`](assets/charts/harness-comparison-light.svg)
- Dashboard (transparent dark): [`docs/assets/charts/harness-comparison-dark.svg`](assets/charts/harness-comparison-dark.svg)
- Legacy neutral alias: [`docs/assets/charts/harness-comparison.svg`](assets/charts/harness-comparison.svg)
- Machine-readable data: [`docs/data/harness-comparison.json`](data/harness-comparison.json)

The script executes local checks only and records `VERIFIED` only for checks that actually ran in
this checkout: Flow/OpenCode tests, package verification, each portable package's test, installer
dry-run and shared MCP server handshake, read-only host CLI detection and the Flow Graph
micro-benchmark. It never installs external harnesses and never uses the network.

Latest local run recorded `2026-12-29T08:55:39.527Z`: 8 of 8 harnesses **`VERIFIED`**, 591 of 591 local
checks passed. Per-harness metrics are in
[`docs/data/harness-comparison.json`](data/harness-comparison.json); the README table and chart reflect
those real measurements.

| Verification dimension | Scope | Status |
|---|---|---|
| Flow native plugin tests and package verification | DSH preset/tool/guard/bridge suites | `VERIFIED` in local matrix |
| OpenCode adapter tests and package verification | OpenCode plugin tests/verify checks | `VERIFIED` in local matrix |
| Portable package tests, installer dry-runs, MCP bridge handshake | OpenHands, OpenHarness, Goose, Hermes Agent, OpenClaw, Cline | `VERIFIED` in local matrix |
| Host CLI detection (`command -v` + `--version`) | Read-only PATH probe | `VERIFIED` (only `dsh 0.2.2-rc.5` detected on this host) |
| Live authenticated external harness runtime | OpenHands, OpenHarness, Goose, Hermes Agent, OpenClaw, Cline | `NOT VERIFIED` (not installed on this host) |
| Live authenticated DSH/OpenCode model/session runs | Requires live service/auth | `NOT VERIFIED` in this offline report |
| Model quality, pricing and model benchmark rankings | Not bundled; Leader must verify live from cited sources | `NOT VERIFIED` |

Local verification proves repository behavior in this environment, not external harness runtime
integration. External runtime checks remain `NOT VERIFIED` until installed and run separately.

## Native Flow Graph micro-benchmark (measured locally)

Reproduce with:

```bash
node scripts/benchmark-flow-graph.mjs
node scripts/benchmark-flow-graph.mjs --json
node scripts/benchmark-flow-graph.mjs --workspace /absolute/path/to/repo
```

Default fixture: deterministic temporary workspace with 120 JavaScript files, 10 exported functions
each (1,200 symbols). Latest local run (`2026-12-29T08:56:16.778Z`, Node `v24.22.3`, `linux-x64`):
index `653.21 ms`, freshness `95.85 ms`, symbol query `5.27 ms`,
memory brief `271.98 ms` (`2334` chars,
`3.23%` of `72200` source bytes). Full fields are
in `benchmarks.flowGraph` inside [`docs/data/harness-comparison.json`](data/harness-comparison.json).

The micro-benchmark is dependency-free and runs on one fixture. Cross-host timing, end-to-end model
token/cost savings and comparisons against other harnesses remain `NOT VERIFIED`.

## Model pricing and quality evidence policy

No model scores or prices beyond the owner-approved allowlist policy are bundled. The tiered
default-deny policy in `capabilities/model-routing.json` (v3) permits automatic routing only to
owner-approved eastern/open-weight routes `opencode-go/beam-contributor`,
`opencode-go/iceman-contributor-free` (free/$0), `opencode-go/deepseek-v4.1-flash`
($0.15/$0.60 per 1M), and `opencode-go/hy4-flash` ($0.07/$0.281 per 1M); stale aliases are not
allowlisted. Western commercial vendors (Anthropic/Claude, Google/Gemini, OpenAI/ChatGPT/GPT,
Microsoft, Mistral, xAI, Meta/Llama, Amazon, Cohere, AI21, Perplexity) are banned by default;
`opencode-zen-free` is excluded. Free models are preferred and need benchmark scores >=75/85 for
normal/hard tasks; normal tasks require >= $100 remaining per-model budget, $60-$99 is hard-only,
below $60 is blocked; price caps are normal $0.50/$1.00 and hard $2.00/$5.00 per 1M with a $1.00
per-task ceiling; unknown/stale budget or pricing is blocked; discounts rank eligible models only.
Coordinator (`orchestrator`) and Leader may select/switch allowlisted models within the tier,
benchmark, budget and price-cap policy; Leader-only triple UI approval governs named western/non-
eastern hard-task BYOK exceptions with a single-use 30-minute grant in `model-approval-ledger.json`
(audit `model-approval-audit.jsonl`) enforced by the Host `llm/stream` guard. Budget evidence/audit
uses `model-budget-ledger.json` + `model-budget-audit.jsonl`; automatic discovery uses
`scripts/model-policy-refresh.mjs` / Host refresh and writes `model-discovery-snapshot.json` +
`model-discovery-proposals.json` without auto-changing policy. Model benchmark/pricing claims in
this repository are `NOT VERIFIED` unless rechecked live at decision time.
rechecked live at decision time.
