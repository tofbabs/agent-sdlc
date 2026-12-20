# FAST-75: One brief Issue format, everywhere

- Outcome: `parseBriefIssue`, `templates/ISSUE_TEMPLATE/brief.md` and `templates/brief.md` all match wave.md "Brief Issue"; a body from the template passes the parser unchanged.
- Status: DONE
- Artifacts: Issue #75

## Tasks

### T75-1: Parser and its tests accept the body-is-the-brief format   [M]
- files: plugins/agentic-sdlc/scripts/brief-issue.mjs, plugins/agentic-sdlc/scripts/brief-issue.test.sh
- select: risk_class=none@brief:L32 one_way_doors=0@brief:L32 existing_pattern=yes@brief:L32 modules_crossed=1@brief:L32 review_bounced=no@brief:L32 risk_kind=code@brief:L32
- done when: `scripts/brief-issue.test.sh` passes with cases for a valid body without `Brief:`, a refusal for missing `## Problem`, a refusal for missing `## Scope`, `Effort:` parsed, and `Effort:` absent giving null.
- notes: Drop `Brief:` (`missing-brief`/`bad-brief`). Add errors `missing-problem` and `missing-scope`; `## Scope — in` counts as a Scope heading. Return `effort` (string or null), keeping the optional `Effort:` line (wave.md prefers the line over the `effort:*` label). Keep the lane/refs rules. The result no longer has `brief`, so T75-2 must fix its consumers.

### T75-2: Keep wave-select.mjs, update it and its tests to the new parser result   [S]
- files: plugins/agentic-sdlc/scripts/wave-select.mjs, plugins/agentic-sdlc/scripts/wave-select*.test.sh
- select: risk_class=none@brief:L36 one_way_doors=0@brief:L36 existing_pattern=yes@brief:L36 modules_crossed=1@brief:L36 review_bounced=no@brief:L36 risk_kind=code@brief:L36
- done when: every `wave-select*.test.sh` passes and `grep -rn "Brief:" plugins/agentic-sdlc/scripts` finds no use of the old pointer line.
- notes: Decision is keep, not delete. Deleting would also edit preflight.sh and validate.yml, and the brief rules out selection-rule changes. Nothing in a routine, command or skill calls it, so say so in the PR description.

### T75-3: Templates match wave.md and carry Effort   [S]
- files: templates/ISSUE_TEMPLATE/brief.md, templates/brief.md
- select: risk_class=none@brief:L34 one_way_doors=0@brief:L34 existing_pattern=yes@brief:L34 modules_crossed=1@brief:L34 review_bounced=no@brief:L34 risk_kind=code@brief:L34
- done when: a body built from `templates/ISSUE_TEMPLATE/brief.md` (placeholders filled with valid values) passes `parseBriefIssue`, and `templates/brief.md` has an `Effort:` line (S/M/L or an exact unit count).
- notes: The Issue template opens with the Lane / Depends on / Conflicts with lines and an optional `Effort:` line, then the `templates/brief.md` sections including `## Problem` and `## Scope — in`. Lands right after T75-1 so parser and template never disagree.

### T75-4: Align wave.md and run preflight   [S]
- files: plugins/agentic-sdlc/reference/wave.md
- select: risk_class=none@brief:L49 one_way_doors=0@brief:L49 existing_pattern=yes@brief:L49 modules_crossed=1@brief:L49 review_bounced=no@brief:L49 risk_kind=code@brief:L49
- done when: wave.md "Brief Issue" mentions the optional `Effort:` header line, and `./scripts/preflight.sh` exits 0.
- notes: Docs-only edit in wave.md. The PR title must be `fix:` because it touches `plugins/**`.
