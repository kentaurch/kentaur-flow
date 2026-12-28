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

Latest local run recorded `2026-12-28T19:34:45.160Z`: 8 of 8 harnesses **`VERIFIED`**, 527 of 527 local
checks passed. Per-harness metrics are in
[`docs/data/harness-comparison.json`](data/harness-comparison.json); the README table and chart are
generated from those real measurements.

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
each (1,200 symbols). Latest local run (`2026-12-28T19:35:19.310Z`, Node `v24.22.3`, `linux-x64`):
index `984.97 ms`, freshness `191.14 ms`, symbol query `2.2 ms`,
memory brief `599.6 ms` (`2334` chars,
`3.23%` of `72200` source bytes). Full fields are
in `benchmarks.flowGraph` inside [`docs/data/harness-comparison.json`](data/harness-comparison.json).

The micro-benchmark is dependency-free and runs on one fixture. Cross-host timing, end-to-end model
token/cost savings and comparisons against other harnesses remain `NOT VERIFIED`.

## Model pricing and quality evidence policy

No model scores or prices are bundled. Leader (`kflow`) must use live harness model lists plus cited
evidence from artificialanalysis.ai, arena.ai, openrouter.ai or benchlm.ai when available:
free models first (quality-reviewed), then subscribed models explicitly covered by the owner's plan,
then cheapest paid; refuse any model above **$1 per 1M input OR output tokens** unless currently free
or covered by a confirmed owner subscription/token plan. Missing pricing evidence is refused for
paid selection. Model benchmark/pricing claims in this repository are `NOT VERIFIED` unless
rechecked live by the Leader at decision time.
