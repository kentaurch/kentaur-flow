# Kentaur Flow benchmarks and capability evidence

All numbers below are **local measurements or explicitly labeled unknowns**. Nothing here is a
cross-vendor model ranking, and no benchmark score is invented. Re-run the script on your own host
before using a number in a decision.

## Native Flow Graph micro-benchmark (measured locally)

Reproduce with:

```bash
node scripts/benchmark-flow-graph.mjs
node scripts/benchmark-flow-graph.mjs --json
node scripts/benchmark-flow-graph.mjs --workspace /absolute/path/to/repo
```

Default fixture: deterministic temporary workspace with 120 JavaScript files, 10 exported functions
each (1,200 symbols). Last local run recorded `2026-12-28T18:48:38.462Z` on Node `v24.22.3`,
`linux-x64`:

| Metric | Measured result | Status |
|---|---|---|
| Index 120 files / 1,200 symbols / 2,280 edges | 624.05 ms | Measured locally (single run, warm filesystem) |
| Freshness check | 81.92 ms (`fresh=true`) | Measured locally |
| Symbol query (`fn0_8`) | 2.51 ms | Measured locally |
| Compact memory brief | 177.30 ms, 2,334 chars | Measured locally |
| Memory brief / source byte ratio | 3.23% (2,334 / 72,200 bytes) | Measured locally |
| Cross-host performance | Not tested | `NOT VERIFIED` |
| Token/cost savings vs other harnesses or whole-file reading | Not tested as an end-to-end model run | `NOT VERIFIED` |
| Model quality/benchmark scores for harness/provider models | Not bundled; Leader must verify live | `NOT VERIFIED` |

These timings are a dependency-free local micro-benchmark on one fixture; they are not a claim about
other repos, hardware, models, or end-to-end task latency. Local fixture only; cross-harness/model
performance and budget savings remain **`NOT VERIFIED`** until independently measured.

## Harness capability matrix (evidence status)

`capabilities/harnesses.json` is the editable capability registry surfaced by
`session_bridge_harnesses`. Live session control is implemented for DSH (Host `sessionController`)
and OpenCode (HTTP API adapter). The remaining harness packages are portable skill/rule/MCP
integrations: live session create/rename/model control is `NOT VERIFIED` and honestly reported as
unavailable by the bridge.

| Harness | Code | Package | Live session bridge | Live harness smoke test |
|---|---|---|---|---|
| DeepSeek Harness | `DSH` | native plugin in this repo | Yes | Offline tests verified; live authenticated run `NOT VERIFIED` in this checkout |
| OpenCode Desktop/server | `OPD` | `opencode-kentaur-flow/` | Yes (HTTP API) | Adapter tests verified with mocks; live server `NOT VERIFIED` here |
| OpenHands | `OHD` | `openhands-kentaur-flow/` | Registry/package only | MCP/install/offline tests verified; live OpenHands `NOT VERIFIED` |
| OpenHarness | `OHR` | `openharness-kentaur-flow/` | Registry/package only | MCP/install/offline tests verified; live OpenHarness `NOT VERIFIED` |
| Goose | `GOO` | `goose-kentaur-flow/` | Registry/package only | MCP/install/offline tests verified; live Goose `NOT VERIFIED` |
| Hermes Agent | `HMA` | `hermesagent-kentaur-flow/` | Registry/package only | MCP/install/offline tests verified; live Hermes `NOT VERIFIED` |
| OpenClaw | `CLW` | `openclaw-kentaur-flow/` | Registry/package only | MCP/install/offline tests verified; live OpenClaw `NOT VERIFIED` |
| Cline | `CLN` | `cline-kentaur-flow/` | Registry/package only | MCP/install/offline tests verified; live Cline `NOT VERIFIED` |

## Model pricing/quality evidence policy

No model scores or prices are bundled. Leader (`kflow`) must use live harness model lists plus cited
evidence from artificialanalysis.ai, arena.ai, openrouter.ai or benchlm.ai when available:
free models first (quality-reviewed), then subscribed models explicitly covered by the owner's plan,
then cheapest paid; refuse any model above **$1 per 1M input OR output tokens** unless currently free
or covered by a confirmed owner subscription/token plan. Missing pricing evidence is refused for paid
selection. Model benchmark/pricing claims in this repository are **`NOT VERIFIED`** unless rechecked
live by the Leader at decision time.
