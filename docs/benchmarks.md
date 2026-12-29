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

- Dashboard: [`docs/assets/charts/harness-comparison.svg`](assets/charts/harness-comparison.svg)
- Machine-readable data: [`docs/data/harness-comparison.json`](data/harness-comparison.json)

The script executes local checks only and records `VERIFIED` only for checks that actually ran in
this checkout: Flow/OpenCode tests, package verification, each portable package's test, installer
dry-run and shared MCP server handshake, read-only host CLI detection and the Flow Graph
micro-benchmark. It never installs external harnesses and never uses the network.

Latest local run recorded `2026-12-29T08:28:45.551Z`: 8 of 8 harnesses **`VERIFIED`**, 586 of 586 local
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
each (1,200 symbols). Latest local run (`2026-12-29T08:29:19.774Z`, Node `v24.22.3`, `linux-x64`):
index `615.47 ms`, freshness `141.54 ms`, symbol query `1.56 ms`,
memory brief `247.51 ms` (`2334` chars,
`3.23%` of `72200` source bytes). Full fields are
in `benchmarks.flowGraph` inside [`docs/data/harness-comparison.json`](data/harness-comparison.json).

The micro-benchmark is dependency-free and runs on one fixture. Cross-host timing, end-to-end model
token/cost savings and comparisons against other harnesses remain `NOT VERIFIED`.

## Model pricing and quality evidence policy

No model scores or prices are bundled. Leader (`kflow`) decides autonomous task-fit routing using
live harness model lists plus cited evidence from artificialanalysis.ai, arena.ai, openrouter.ai,
benchlm.ai and provider documentation. Policy order: free endpoints from configured owner-paid-plan
providers (`opencode-go`, `commandcode`, any `qwen-token-plan` free endpoint) > other genuine free
models > paid models explicitly covered by an owner-confirmed plan > cheapest paid within
**$1 per 1M input OR output tokens** with cited pricing. Excluded free routers
(`opencode-zen-free`/`dsh-opencode-free`) are never selected; missing pricing or plan evidence is
refused. Leader and Coordinator apply session-local changes with `session_bridge_select_model`
(required rationale/evidence, read-back, audit to `kflow-runs/model-routing-audit.jsonl` +
`model-routing-evidence.json`); no human model approval card exists. Model benchmark/pricing claims
in this repository are `NOT VERIFIED` unless rechecked live by the Leader at decision time.
