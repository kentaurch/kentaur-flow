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

No model scores or prices beyond the owner-approved allowlist policy are bundled. The default-deny
allowlist in `capabilities/model-routing.json` permits automatic routing only to
`opencode-go/beam-contributor`, `opencode-go/iceman-contributor-free` (free/$0),
`opencode-go/deepseek-v4.1-flash` ($0.15/$0.60 per 1M), and `opencode-go/hy4-flash`
($0.07/$0.281 per 1M); stale aliases `beam-free`/`longcat-2.5-free` are not allowlisted.
Anthropic/Claude, Google/Gemini and OpenAI/ChatGPT/GPT are unconditionally banned;
`opencode-zen-free` (`dsh-opencode-free`) is excluded. Every other non-banned route is
approval-required and blocked by default: Leader (`kflow`) must obtain three consecutive fresh UI
confirmations for one named model + role + session + task/run showing reason and cost/usage impact;
any abort fails closed. Confirmation issues a single-use 30-minute grant in
`kflow-runs/model-approval-ledger.json` (audit: `model-approval-audit.jsonl`), enforced by the Host
`llm/stream` guard. Leader and Coordinator apply allowlisted session-local changes with
`session_bridge_select_model` (required rationale and cited evidence from artificialanalysis.ai,
arena.ai, openrouter.ai, benchlm.ai or provider docs; read-back; audit to
`kflow-runs/model-routing-audit.jsonl` + `model-routing-evidence.json`); Coordinator cannot request
or approve exceptions. Model benchmark/pricing claims in this repository are `NOT VERIFIED` unless
rechecked live at decision time.
