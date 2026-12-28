# Editor modes — Standard Mode vs PTC Mode

Kentaur Flow has two Codebase Editor presets owned by this repository. Do not rely on
host-provided `standard`/`ptc` provider presets; installing Kentaur Flow supplies both.

| Editor | Preset | Mode | Use for | Tool mechanism |
|---|---|---|---|---|
| Deep Scan Editor Agent | `deep-scan-editor` | Standard Mode | Focused, deep file/module inspection, precise edits, debugging, tests | Standard inspect → plan → edit → verify tool loop with file/search/shell tools |
| Wide Scan Editor Agent | `wide-scan-editor` | PTC Mode | Broad repo-wide/multi-file scans, inventories, refactors, batch edits | Programmatic tool calling through `run_code` + generated SDK; batch/parallel read calls, sequenced writes |

## Assignment and write ownership

- Coordinator chooses by task breadth. One active writer per file scope is mandatory.
- If both editors are needed: Wide Scan runs first for broad mapping/bulk scope; Deep Scan follows for detailed work, owns shared files (package files, lockfiles, configs, index files), and is the default final-merge owner unless Coordinator records another owner in LOCKED SCOPE.
- If only one editor is assigned, that editor owns shared files and final merge for its scope.
- Both editors use required same-role subagents for two or more independent parts, make a pre-flight backup with recomputed `sha256sum`, enforce the file budget, preserve safety invariants, report verbatim secret-redacted evidence to Coordinator, and never use internet tools.

## Portable fallback for other harnesses

OpenCode ships two matching agents (`kentaur-deep-scan-editor`, `kentaur-wide-scan-editor`)
and both role skills. In harnesses without native presets:

- Standard Mode: run the explicit Standard inspect/plan/edit/verify loop with normal tools.
- PTC Mode: use the harness's Code Mode/programmatic tool calling when available; otherwise
  use a structured broad-scan fallback with normal search/batch tools and explicitly report
  that native PTC Mode was unavailable. Never claim `run_code` or a preset exists if absent.
