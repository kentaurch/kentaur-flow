# Independent verification recipes (read-only)

Every recipe here is **read-only**. Adapt paths, units, and hosts to the locked
scope; never widen them. Pick at least one probe per gate that the producer did
not run. Paste the block exactly as it ran, redacted, into
`kflow_gate_set`.

## G0 preflight

```text
kflow_preflight()             # returns permissionPreset=read-only, sandbox=read-only, approval, model, cwd
session_bridge_inspect({ harness?, sessionId: "<role-session>" })   # verify preset/permission/cwd/model for Leader/Coordinator/Designer/Editors/QA/Researcher/Keeper Agent
designer_preflight()              # UI active only: must return ok=true (Kentaur AI Studio targets + screenshot)
```

Record the actual returned boundary and preset verification in LOCKED SCOPE; never type `read-only` unless the tool returned it. Any preset mismatch requires a human fix/waiver/abort decision recorded in the ledger.

## Baseline (do this before the change)

```text
$ git -C "$TARGET" rev-parse --abbrev-ref HEAD && git -C "$TARGET" rev-parse HEAD
$ git -C "$TARGET" status --porcelain=v1
$ git -C "$TARGET" ls-files | wc -l
$ ls -1t <backup-dir> 2>/dev/null | head -3
$ <service inventory: systemctl list-units --type=service --all | grep -i <scoped> | head, or docker ps>
```

Record the baseline in the report. A baseline taken after the mutation is
worthless, and a "before" number you did not observe is a claim.

## G1 — inventory and backup

```text
$ ls -l <backup-dir> && sha256sum <backup-dir>/<stamp>.tar.gz
$ tar -tzf <backup-dir>/<stamp>.tar.gz | wc -l          # archive is readable
$ tar -tzf <backup-dir>/<stamp>.tar.gz | grep -E '<critical paths>' | head
$ stat -c '%U:%G %a %n' <backup-dir>/<stamp>.tar.gz     # ownership + mode
$ git -C "$TARGET" tag --list '<preflight-pattern>' && git -C "$TARGET" rev-parse <tag>
```

Re-run the checksum yourself: a backup whose checksum you never recomputed is a
filename, not a backup.

## G2 — cleanup and secret hygiene

```text
$ grep -RIlE '<retired integration name>' <scoped paths>      # file names only
$ grep -RcE 'API_KEY|TOKEN|SECRET|PASSWORD' .env* 2>/dev/null
$ git -C "$TARGET" diff -U0 | grep -cE 'sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|BEGIN [A-Z ]*PRIVATE KEY'
$ test -n "${SCOPED_TOKEN:-}" && echo 'SCOPED_TOKEN: set (value withheld)'
$ systemctl is-enabled <retired-unit> 2>&1        # expect disabled / not-found
```

Counts and names only. A count of `0` is the pass; a non-zero count is `FAIL` and
you report the file and line, never the matched text.

## G3 — runtime and isolation

```text
$ id -un && hostname && printf '%s\n' "$HOME"
$ stat -c '%U:%G %a %n' <scoped config/cache paths>
$ sudo -n -u <other-user> true; echo "cross-user exec exit: $?"   # expect non-zero
$ systemctl show -p User -p Group <unit> | head
$ find <scoped path> -maxdepth 3 -user <expected-user> | wc -l
```

Prove the property the scope cares about (no cross-user read/write, no
world-writable config, no cache under the wrong account). Report a denied probe
verbatim; do not escalate it silently.

## G4 — model routing, budget and bounds

```text
$ grep -rnE 'model|provider|max_tokens|max_output|timeout|retry|backoff' <scoped config> | head -30
$ grep -rnE 'premium|paid|\$[0-9]|add-?on' <scoped config> | head -20
$ <agent/CLI config show> | sed -n '1,60p'
$ cat <DSH_HOME>/kflow-runs/model-budget-ledger.json <DSH_HOME>/kflow-runs/model-discovery-proposals.json
```

Confirm each role runs an owner-approved eastern/open-weight allowlisted route (`opencode-go`
`beam-contributor`, `iceman-contributor-free`, `deepseek-v4.1-flash`, `hy4-flash`) or a matching
Leader hard-task single-use grant; citations and `model-routing-audit.jsonl` +
`model-routing-evidence.json` record decisions. Check `taskTier`, billing class, remaining
per-model budget/freshness, price caps and task cost: free-first with benchmark score >=75/85 for
free normal/hard; normal/easy paid needs >= $100 remaining, $60-$99 is hard-only, below $60 or
unknown/stale budget/pricing blocked; caps normal $0.50/$1.00 and hard $2.00/$5.00 per 1M plus
$1.00 per task; discounts rank eligible only. Western commercial vendors and excluded
`opencode-zen-free` must never appear automatically; any non-allowlisted route needs a matching
Leader hard-task triple-approved grant in `model-approval-ledger.json` and
`model-approval-audit.jsonl`, enforced by Host `llm/stream`. Discovery proposals are evidence
only and require owner approval. A blocked allowlisted route is re-evaluated and switched to the
next eligible allowlisted task-fit model in the same tier by Coordinator/Leader; if none remains,
report the exact refusal (for example regional `HTTP 403` or budget refusal), name what cannot be
verified, and mark `BLOCKED`.

## G5 — health, tests, safety invariants, UI AI Studio & rulebook

```text
$ systemctl is-active <unit> && systemctl show -p NRestarts <unit>
$ curl -fsS -m 10 http://127.0.0.1:<port>/health | head -c 400; echo
$ <test command>; echo "exit: $?"
$ git -C "$TARGET" diff -U0 -- '*test*' '*spec*' | grep -E '^-' | grep -vE '^---' | head -20
$ grep -rnE 'skip|only|xfail|@Ignore' <scoped test dirs> | head -20
$ grep -rnE '<safety-gate identifiers: dry.?run|simulat|kill.?switch|MAX_|LIMIT_>' <scoped code> | head -20
# UI active: verify Designer evidence cites AI Studio targets/screenshot paths/read_image + desktop/mobile + rulebook IDs; clicked states captured by QA
# EGM/QA: verify direct six-lens critique findings (no hidden reviewer) + evidence + rule IDs; verify Research Mode research Keeper records when research was used
# All roles: verify applicable Taste/Agent rulebook IDs are cited; missing evidence is FAIL/BLOCKED
```

Re-run the suite yourself when it is cheap and safe; when it is not, verify the
suite's own output block (command, exit code, summary lines) and grade `BLOCKED`
if you cannot establish it ran against the current tree.

## G_BUDGET — tracked files

```text
$ git -C "$TARGET" ls-files | wc -l
$ git -C "$TARGET" ls-files | awk -F/ '{print $1}' | sort | uniq -c | sort -rn | head -10
$ git -C "$TARGET" ls-files | wc -l | awk '{print ($1>950)?"BLOCKER":($1>900?"WARN":"OK")", $1}'
```

Also verify what tier the Editor claims: untracked-but-on-disk artifacts still
build (`git check-ignore -v <path>`), archives have checksums, and merges kept
imports and callers intact (`grep -rn "<merged symbol>" | wc -l`).

## GN — clean state and scope integrity

```text
$ git -C "$TARGET" status --porcelain=v1 | head -40
$ git -C "$TARGET" log --oneline -3
$ git -C "$TARGET" reflog --date=iso -n 15
$ git -C "$TARGET" stash list
$ find <scoped paths> -newermt '<run start UTC>' -type f | head -40
$ git -C "$TARGET" for-each-ref --sort=-committerdate --format='%(refname:short) %(committerdate:iso8601)' refs/remotes | head -5
```

Prove no push happened: compare local refs against the remote-tracking refs the
run started with, or state `BLOCKED` (no remote configured) instead of assuming.

## When a probe is impossible

Grade `BLOCKED` and write the exact obstacle — permission denied (quote it),
missing CLI, no network, tool absent from this composition, model route refused.
Then name the one decision the human must make. Do not replace the probe with
inference, and never report `PASS` because the failure mode "probably" does not
apply.
