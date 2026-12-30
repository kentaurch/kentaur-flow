# Gates B — routing, health, budget, sign-off (G4, G5, G_BUDGET, GN)

Companion to `gates-a-intake-and-isolation.md`. Same rules: grade only from
observable state, paste verbatim (redacted) output, never invent a result.

## G4 — Model routing, budget and execution bounds

**Pass criteria.** Every role/subagent/default/harness route uses an owner-approved
eastern/open-weight allowlisted model (`opencode-go` `beam-contributor`,
`iceman-contributor-free`, `deepseek-v4.1-flash`, `hy4-flash`) with cited benchmark/provider-doc
evidence in the routing audit/evidence files, or holds a matching single-use Leader-approved
hard-task BYOK exception grant from `model-approval-ledger.json` (three fresh UI approvals, hard
task tier, named model + role + session + task/run, known prices, >= $60 budget, audited in
`model-approval-audit.jsonl`, enforced by the Host `llm/stream` guard). Task tier, budget and price
rules pass: free-first and free normal/hard benchmark score >=75/85; normal/easy paid remaining
per-model budget >= $100; $60-$99 hard-only; below $60, unknown/stale budget, unknown pricing,
over-cap or over-$1 task cost blocked; caps normal $0.50/$1.00, hard $2.00/$5.00 per 1M; discounts
rank eligible only. Token/context caps, timeouts, retries and backoff are set to approved values;
no unintended paid tier, add-on or route drift exists. A blocked allowlisted route is
re-evaluated and switched to the next eligible allowlisted task-fit model in the same tier by
Coordinator/Leader, or reported `BLOCKED` if none.

**Evidence.**

```text
$ <model config dump, e.g. grep -rn 'model\|provider\|max_tokens\|timeout\|retry\|backoff' <scoped config files>
$ <CLI/agent config show> | sed -n '1,80p'      # route list per role/task
$ grep -rn 'claude\|gemini\|gpt-\|opencode-zen-free\|commandcode\|qwen-token-plan' <scoped config> | head -20
$ cat <DSH_HOME>/kflow-runs/model-routing-audit.jsonl <DSH_HOME>/kflow-runs/model-budget-ledger.json <DSH_HOME>/kflow-runs/model-approval-ledger.json
```

**FAIL if** a banned western commercial vendor, excluded provider (`opencode-zen-free`), or
non-allowlisted route is active without a valid Leader hard-task grant, budget/price/benchmark
evidence is missing or stale, or a cap is missing so a run can consume unbounded context/cost, or an
unapproved paid route was enabled. **BLOCKED if** the route is unavailable (for example regional
HTTP 403, revoked key, provider outage, budget below floor, stale budget): report the exact refusal
and switch to the next eligible allowlisted task-fit model in the same tier; a non-allowlisted
fallback requires Leader-only hard-task triple approval. Only when no eligible allowlisted model
remains, mark `BLOCKED`. Never simulate the missing model's output, and never grade a dependent
gate on a substitution's word alone.

## G5 — Service health, tests, and safety invariants

**Pass criteria.** Every scoped service is healthy and every scoped test suite
passes, with **no weakened, skipped, or deleted assertions**, and every
safety/execution/isolation gate intact (dry-run or simulation guards, trading or
execution interlocks, protected owner/test accounts and bots, environment
separation, read-only mounts).

**Evidence.**

```text
$ systemctl is-active <unit> && systemctl show -p NRestarts <unit>
$ curl -fsS -m 10 http://127.0.0.1:<port>/health | head -c 400; echo
$ <test command, e.g. npm test -- --reporter=dot>       # verbatim pass/fail summary
$ git -C /abs/repo diff -U0 -- '*test*' '*spec*' | grep -E '^-' | grep -vE '^---' | head -20   # removed assertions
$ grep -rn 'skip\|only\|xfail' <scoped test dirs> | head -20
```

**FAIL if** any scoped check fails, a test was skipped/loosened/deleted to reach
green, a safety interlock was removed or bypassed, or a protected account/bot was
touched. Weakening a test is a scope violation even when the suite goes green.
**Evidence rule.** The test summary must come from the run, with its exit code;
"tests pass" without the run is a claim.

## G_BUDGET — Tracked file count (<= 950)

**Pass criteria.** `git ls-files | wc -l` is at or below **950**. Above **900** is
a soft warning that must be reported with a plan. Above **950** is a blocker and
must be remediated in this order, stopping as soon as the count is compliant:

1. **Untrack** build outputs, compiled mirrors, binaries, caches: `git rm --cached`
   plus ignore rules, files kept on disk, builds and tests still pass.
2. **Archive** a pre-flight tag and a SHA-256-verified archive under `.backups/`,
   then remove only confirmed zero-reference clutter.
3. **Merge** cohesive same-domain, same-lifecycle micro-files into parent modules
   or canonical docs, updating every import/export/caller — never dropping tests,
   weakening assertions, or altering applied migrations.
4. **Split** the repository, or use an explicitly approved temporary editing
   branch, and only if source files plus applied migrations still exceed 950
   after tiers 1-3.

**Evidence.**

```text
$ git -C /abs/repo ls-files | wc -l
$ git -C /abs/repo ls-files | awk -F/ '{print $1}' | sort | uniq -c | sort -rn | head
$ git -C /abs/repo log --oneline -1 && git -C /abs/repo tag --list 'pre-budget-*'
```

The Leader re-runs the count itself; a number quoted by the Editor or the
Coordinator is a claim until reproduced. Deletions additionally require zero-reference
proof (imports, exports, configs, tests, runtime callers); merges additionally
require same-domain and same-lifecycle parity proof (imports, callers, tests, and
applied migrations still intact).

## GN — Clean state and scope integrity

**Pass criteria.** The working tree/state is clean or its remaining changes are
exactly the approved ones; the local commit SHA is recorded where the target is
Git-backed; **zero out-of-scope mutations**; **zero unapproved pushes**.

**Evidence.**

```text
$ git -C /abs/repo status --porcelain=v1
$ git -C /abs/repo rev-parse HEAD && git -C /abs/repo log --oneline -3
$ git -C /abs/repo diff --stat HEAD~1..HEAD
$ git -C /abs/repo reflog --date=iso -n 10            # includes any push-triggering action
$ git -C /abs/repo stash list
$ find <scoped paths> -newermt '<run start UTC>' -type f | head -40   # mutation scope probe
```

**FAIL if** the tree holds unapproved changes, a file outside the scope tuple
changed, an untracked artifact appeared in the target, or any push happened
without explicit human approval routed through Leader. **BLOCKED if** the state cannot be inspected
(permissions, detached or shallow checkout): say which probe failed and why.

## Sign-off rule

All gates `PASS`, or explicitly human-waived with the residual recorded in the
Leader session, is the only state that may be signed `PASS`. Any `FAIL` or `BLOCKED` is a `FAIL`
sign-off with the fix request and the round number attached. There is no partial
pass, no "mostly green", and no conditional pass that expects the reader to
remember the condition.
