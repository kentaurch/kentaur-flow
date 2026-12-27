# dsh-kentaur-flow

Kentaur Flow is a multi-role, evidence-first delivery pipeline packaged as an
installable DeepSeek Harness (DSH) web-profile bundle. It provides dedicated
agent presets, Host operations tools, a session bridge, a fail-closed Playwright
target guard, role/UI-audit skills, blank universal rulebook templates and an
optional code-only Graphify wrapper.

## Roles and presets

| Role | Preset ID | Permission | Purpose |
|---|---|---|---|
| Reviewer | `evaluator` | read-only | Scope lock, evidence ledger, gate grading, final verdict |
| Coordinator | `orchestrator` | read-only | Assigns and audits work over the session bridge |
| Artist | `designer` | read-only | UI/layout review using DSH AI Studio evidence |
| Codebase Editor | `ptc` | DSH policy (typically full access) | Sole writer inside an approved scope; required subagents |
| QA / EGM | `egr` | read-only | Fresh `egm_reviewer` Goldfish critics, Playwright/user-tester UI checks, QA evidence only |
| Goldfish reviewer | `egr-readonly` | read-only | Fresh single-use reviewer child used by `egm_reviewer` |
| User Tester | `user-tester` | read-only | Browser-only UI subagent for QA |
| Custodian | `custodian` | read-only | Rulebook recorder; rule writes require exact UI `Approve` |

The bundle also registers:

- **Evaluator operations plugin** (`dsh-kentaur-flow/evaluator-ops`): 14 Host
  tools for preflight, durable run ledger, unified rulebook, QA evidence writer,
  Playwright target approval/guard and reviewer retirement.
- **Playwright target guard** (`plugin/playwright-guard.js`): fail-closed
  in-memory allowlist plus loopback HTTP/HTTPS proxy; no target is approved by
  default, restarts clear approvals, and all browser requests/redirects/tabs are
  constrained to the approved origin.
- **Session bridge** (`dsh-kentaur-flow/session-bridge`): 10 tools for
  cross-session list/inspect/create/rename/models/select_model/send/wait/
  read_tail/read_evidence with mandatory target guards and human approval for
  cross-session changes.
- **Skills**: ten DSH skills (`dsh-delivery-contract`, `dsh-reviewer`,
  `dsh-coordinator`, `dsh-designer`, `dsh-editor-implementer`, `dsh-qa-egm`,
  `dsh-custodian`, `dsh-taste`, `dsh-agent-rules`, `dsh-ui-audit`).
- **Blank universal rulebook templates**: `rulebook/taste.md` and
  `rulebook/agent-rules.md`. Installer seeds them only when absent; it never
  overwrites existing rulebook content.

## Requirements

- **DSH**: tested against DeepSeek Harness `0.2.2-rc.5` (Node.js >= 22; Node 24
  recommended). Other DSH versions may work but are not verified.
- **DSH web profile**: an initialized profile (installer adds a `link:`
  dependency, bundle entry and `node_modules` symlink).
- **DSH AI Studio** (required for Designer/Artist UI evidence): the external
  `dsh-ai-studio` plugin must be installed and provide
  `dsh_ai_studio_targets` and `dsh_ai_studio_screenshot`. Without it,
  `designer_preflight` fails and Artist reports `BLOCKED` with the exact reason.
- **dsh-egm** (required for QA Goldfish reviews): external Apache-2.0 package
  providing `egm_reviewer` and supporting the `egr-readonly` child. It is not
  vendored here. If installed, the installer applies an idempotent compatibility
  patch to a copy of its `adapters/dsh/reviewer-host.js`; `compat/apply-dsh-egm-compat.mjs`
  can also be run standalone. See `THIRD_PARTY_NOTICES.md`.
- **Playwright MCP** (required for QA/User Tester browser tools): install
  `@playwright/mcp` and a Chromium browser cache separately and make the
  `playwright-mcp` executable available on `PATH`, or set
  `DSH_PLAYWRIGHT_MCP_CLI` to the executable/CLI path. `PLAYWRIGHT_BROWSERS_PATH`
  defaults to `$HOME/.cache/ms-playwright`. Playwright is optional for roles
  that do not perform browser QA.
- **Graphify** (optional): install the Graphify Python runtime and a DSH
  Graphify plugin (for example `dsh-graphify` in compact mode) separately.
  `bin/graphify-code-only` is a lightweight wrapper that forwards only
  `--code-only` builds, `update`, version/help and reads `KENTAUR_GRAPHIFY_BIN`
  (default `$HOME/.local/share/kentaur-flow/graphify-venv/bin/graphify`). When
  invoked as root, it refuses targets not owned by root or located beneath a
  non-root-writable path, so a root-owned `/usr/local/bin` copy never executes
  a user-writable runtime as root.
- **No credentials**: this package reads no API keys, tokens, `.env` files or
  browser credentials. Runtime model/provider credentials belong to DSH.

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `DSH_HOME` | `~/.dsh` | DSH state root for installer/uninstaller and runtime rulebook/QA paths |
| `KENTAUR_FLOW_GUARD_PORT` | `38179` | Loopback port for Playwright target-guard proxy and `--proxy-server` |
| `DSH_PLAYWRIGHT_MCP_CLI` | `playwright-mcp` | Playwright MCP executable command |
| `PLAYWRIGHT_BROWSERS_PATH` | `$HOME/.cache/ms-playwright` | Chromium cache for Playwright |
| `DSH_QA_EVIDENCE_DIR` | `$DSH_HOME/qa-evidence` | Single QA report/screenshot directory |
| `KENTAUR_FLOW_BLOCKED_HOSTNAMES` | empty | Optional comma-separated extra blocked hostnames for the guard |
| `KENTAUR_GRAPHIFY_BIN` | `$HOME/.local/share/kentaur-flow/graphify-venv/bin/graphify` | Graphify executable used by the code-only wrapper |

For isolated test instances, set `DSH_HOME` to a throwaway directory and
`KENTAUR_FLOW_GUARD_PORT` to a spare port; never point test runs at live state
or live credentials.

## Install

Initialize a DSH profile first if needed, for example:

```bash
DSH_HOME="<DSH_HOME>" dsh plugin --profile web list
```

Then install `dsh-kentaur-flow` from this package directory:

```bash
DSH_HOME="<DSH_HOME>" node "<package-dir>/bin/install.mjs" \
  --profile web \
  --graphify-bin-dir "<graphify-bin-dir>"
```

The installer:

1. backs up the profile `package.json`;
2. adds `dsh-kentaur-flow` as `link:<package-dir>` and appends it to
   `dsh.profile.bundles`;
3. creates `node_modules/dsh-kentaur-flow` symlink;
4. copies the ten skills to `<DSH_HOME>/skills/<name>` (backing up existing
   directories);
5. seeds blank rulebook templates only when missing and creates
   `<DSH_HOME>/qa-evidence` (0700) if absent;
6. installs the Graphify wrapper (default `<DSH_HOME>/bin/graphify`, or
   `--graphify-bin-dir`);
7. applies the idempotent `dsh-egm` compatibility patch if `dsh-egm` is
   installed in the profile or passed with `--dsh-egm-dir`;
8. writes `<DSH_HOME>/.kentaur-flow-install.json` (0600) for clean uninstall.

Restart the DSH service after installing or changing the bundle. The bundle
patch is `cordis.patch.yml` and inserts all seven presets, the operations
plugin and the session bridge.

### Manual verification

```bash
node "<package-dir>/scripts/verify-package.mjs"
```

Run package tests:

```bash
cd "<package-dir>"
node scripts/run-tests.mjs
```

Tests cover the evaluator operations plugin (`test/evaluator-ops.test.mjs`),
the session bridge (`session-bridge/test/*.test.mjs`), `dsh-egm` compatibility
(`test/dsh-egm-compat.test.mjs`) and package structure/secrets/paths
(`test/package.test.mjs`). If `DSH_EGM_DIR` points to an installed `dsh-egm`
package, the bridge/reviewer isolation test also runs.

### dsh-egm compatibility patch

`dsh-egm` is a separate Apache-2.0 dependency; no upstream source is vendored in
this package. DSH `0.2.2-rc.5` requires two API adjustments in
`dsh-egm/adapters/dsh/reviewer-host.js` (`getProvider('spawn')` and top-level
activation fields). Apply idempotently:

```bash
node "<package-dir>/compat/apply-dsh-egm-compat.mjs" \
  --dsh-egm-dir "<installed-dsh-egm-dir>" \
  [--backup-dir "<backup-dir>"] [--check]
```

The script validates the expected layout, backs up the original file before
writing, and is a no-op when already compatible.

## Security and approval behavior

- Approval cards are **human-only**. Never answer cards programmatically; no
  model-written text counts as approval.
- Rulebook writes (`rulebook_add`/`rulebook_update`) require an exact selected
  `Approve` option; custom text, `Reject`, skip, close or timeout writes nothing.
- Waivers require an exact selected `Yes` plus a separate typed reason and a
  non-empty remaining-risk field; `G0` can never be waived.
- Playwright target approvals require an exact `Approve` option and are
  in-memory only (cleared on restart). The guard blocks unapproved/internal
  targets, loopback bypasses and all proxy requests/redirects outside the
  allowlist.
- The evaluator ops plugin locks dedicated read-only roles to `read-only` at
  session start and hides forbidden external subagent/unsafe browser tools from
  their schemas.
- No hidden network, credential, or package-install behavior exists in the
  installer, guard or tests.

## Uninstall

```bash
DSH_HOME="<DSH_HOME>" node "<package-dir>/bin/uninstall.mjs" --profile web
```

The uninstaller removes the package dependency/bundle entry and symlink,
restores skills replaced by the installer (or removes the ones it added),
restores any replaced Graphify wrapper, removes blank rulebook/QA-evidence files
only when the installer created them, and reverts the `dsh-egm` patch only if
this install changed it. It never deletes workspaces, sessions or unrelated
skills/rulebooks. Backups remain under `<DSH_HOME>/backups/`.

## Repository layout

```text
package.json                  DSH bundle metadata and exports
cordis.patch.yml              Bundle patch: presets, ops plugin, session bridge
plugin/index.js               Evaluator operations Host plugin
plugin/playwright-guard.js    Fail-closed Playwright target guard/proxy
session-bridge/               Session bridge plugin and tests
skills/                       Ten DSH skills
rulebook/                     Blank universal rulebook templates
bin/install.mjs               Offline profile installer
bin/uninstall.mjs             Manifest-based uninstaller
bin/graphify-code-only        Code-only Graphify wrapper
compat/apply-dsh-egm-compat.mjs  Idempotent external dsh-egm compatibility patch
scripts/verify-package.mjs    Offline structure/secret/path verifier
test/                         Package, ops and compatibility tests
```

## License

MIT — see `LICENSE`. Third-party dependencies are listed in
`THIRD_PARTY_NOTICES.md` and are not bundled.
