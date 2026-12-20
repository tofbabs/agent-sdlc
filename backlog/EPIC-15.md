# EPIC-15: Steward, part 1 of 3: the role, its config, autopilot's docs retired

- Brief: docs/briefs/steward.md
- Part: 1 of 3
- Depends on: none
- Artifacts: none
- Lane: deliberate — recommended deliberate (rubric 1): floor risk_class, one_way_door fired, lane is deliberate
- Parts: EPIC-16 (routine template, pr-ready, autopilot runtime) and EPIC-17 (reporting, wave.parallel, guard hook), stubs filled in once this merges
- Outcome: `/agentic-sdlc:steward` merges ready PRs into `wave.base`, unblocks non-human-critical stalls and logs on the wave ledger; the `autopilot` subcommand and its docs are gone.
- Success metric: median time from APPROVE on the head sha to merge, on brief PRs (target under 70 min once the routine exists in Part 2)
- Status: IN_REVIEW

## Architect handoffs
| ID | Question | Blocks | Status |
|----|----------|--------|--------|
| ARCH-1 | Removing `autopilot` breaks any project that turned it on: is this `feat!:`, or `feat:` with a deprecation window? | STORY-15-3 | RESOLVED: `feat:` here (deprecation window, runtime keeps working); the `feat!:` lands with EPIC-16 STORY-16-2, which deletes the runtime |

Config location is settled by ADR-0006 and ADR-0007: `.claude/agentic-sdlc.json`, additive keys, read through `config.mjs`.

## Stories

### STORY-15-1: Steward and parallel config keys

- status: DONE
- mode: SOLO — recommended SOLO (rubric 1): score 2 at or below 2 is SOLO
- estimate: S
- select: risk_class=none@brief:L87-L88 one_way_doors=0@brief:L87-L88 existing_pattern=yes@brief:L87-L88 modules_crossed=2@brief:L87-L88 review_bounced=no@brief:L87-L88 risk_kind=code@brief:L87-L88
- depends_on: []
- blocked_by_arch: []

**As a** consuming project **I want** `steward.max_merges`, `steward.report` and `wave.parallel` as config keys with defaults **So that** the steward is tuned in `.claude/agentic-sdlc.json` and never by a forked prompt.

**Acceptance criteria**
1. Given no config file, when `config.mjs get steward.max_merges` runs, then it prints `3`.
2. Given no config file, when `config.mjs get steward.report` and `get wave.parallel` run, then they print `final-output` and `1`.
3. Given `steward.report` set to a value other than `final-output` or `coordinator`, when config is read, then it exits non-zero with a message naming the key.
4. Given `steward.max_merges` below 1 or not an integer, when config is read, then it exits non-zero.

**Technical notes**
- `plugins/agentic-sdlc/scripts/config.mjs` and `scripts/config.test.sh`; follow how existing `wave.*` keys are declared.
- This story only declares and validates keys. Behaviour for `wave.parallel` and `coordinator` arrives in Part 3.

**Out of scope**
- Anything that reads `wave.parallel` or sends a report.

### STORY-15-2: Steward reference and command

- status: DONE
- estimate: M
- select: risk_class=auth@brief:L63-L73 one_way_doors=0@brief:L56-L74 existing_pattern=yes@brief:L115-L119 modules_crossed=3@brief:L56-L76 review_bounced=no@brief:L56-L76 risk_kind=code@brief:L56-L76
- depends_on: [STORY-15-1]
- blocked_by_arch: []

**As an** operator **I want** `/agentic-sdlc:steward` and its protocol **So that** ready PRs merge without me and I get one short report.

**Acceptance criteria**
1. Given the command, when it is read, then it points to `reference/steward.md` for the protocol and the boot-path size budget in `scripts/size-budget.json` does not grow.
2. Given the reference, when a PR meets every merge condition at its head sha (APPROVE round with matching `reviewed sha:` from OWNER, MEMBER or COLLABORATOR; gatekeeper PASS or n/a; newest run of each check green; no unresolved thread opened after the approving round; mergeable and clean; no `wave:hold`, `needs-human` or `do-not-merge` on PR or brief Issue; conventional title and Issue link), then the steward squash-merges it pinned with `sha=`.
3. Given a PR that fails any one condition, when the steward runs, then it skips to the next board entry, and stops the run when one turns behind or conflicting.
4. Given more ready PRs than `steward.max_merges`, when it runs, then it merges at most that many, and only into `wave.base`.
5. Given a `decision:needed` brief, a human-critical decision, or leftover `reviewing`/`revising` labels with no live lock, when it runs, then it leaves the first two alone, clears the labels, logs each action in the in-place `<!-- steward-log -->` ledger comment, and ends with one report.

**Technical notes**
- New: `reference/steward.md`, `commands/steward.md`. Reuses `scripts/wave-lock.mjs`, `ci-state.mjs`, `round-state.mjs`; GitHub REST only, threads via `pulls/<n>/ccr/review_threads` and `.../comments/<id>/resolve`.
- Auto-decision form is `<!-- wave-decided auto -->` plus `/decide <option>`, non-human-critical only; `wave start` when a planned bucket exists, else report "wave idle".
- Superseded threads (before the approving round, or non-blocking from it) are resolved after the merge.
- Port from the QuestionMe steward skill, generalised. No QuestionMe labels, rules or ADR paths in `plugins/`.

**Out of scope**
- The routine template, the reporting hook, `wave.parallel` behaviour, the guard hook, the pr-ready rewrite.

### STORY-15-3: Retire the autopilot subcommand and its docs

- status: DONE
- estimate: M
- select: risk_class=none@brief:L82-L86 one_way_doors=0@brief:L82-L86 existing_pattern=yes@brief:L82-L86 modules_crossed=7@brief:L82-L86 review_bounced=no@brief:L82-L86 risk_kind=code@brief:L82-L86
- depends_on: [STORY-15-2]
- blocked_by_arch: [ARCH-1]

**As a** consuming project **I want** one merger, not two **So that** the docs never send me to a workflow that cannot merge.

**Acceptance criteria**
1. Given `commands/wave.md` and `reference/wave.md`, when searched for `autopilot`, then nothing matches, and the steward is named where autopilot was.
2. Given `reference/routines.md`, `reference/pr-ready.md`, `routines/wave-tick-prompt.md` and `routines/wave-review-prompt.md`, when searched for `autopilot`, then nothing matches.
3. Given `config.mjs`, when searched for the `wave.autopilot` keys, then they are removed, and `config.test.sh` still passes.
4. Given `./scripts/preflight.sh`, when run, then it passes with the size budget not grown.

**Technical notes**
- The `wave-autopilot.mjs` script, its tests, the workflow template and the validate/preflight references go in Part 2. This story leaves the runtime **working, not inert**: a project with `WAVE_AUTOPILOT=on` keeps merging through its workflow copy, because the script reads only `wave.base` and `wave.test_paths` from config and takes its variable names from the workflow's env, not from `wave.autopilot.*` (ARCH-1).
- Dropping `wave.autopilot` from `KNOWN` and the defaults is safe for a project that set it: ADR-0006 rule 3 makes it an "unknown key, ignored" warning, never a failure. Do not add a special case for it.
- Keep the tick applying `wave:hold` to a human-critical deferral's PR (reference/wave.md, today worded "so autopilot cannot merge it"). Reword it to name the steward; a project still running autopilot through the window relies on the same label. Drop the reading of `<!-- wave-autopilot sha=… -->` hold comments and the "or `wave autopilot on`" nudge.
- `docs/waves-cutover.md`: replace step 2 ("Copy the autopilot workflow") and the `AGENT_SDLC_REF` sentence with a deprecation note: do not install the workflow; an existing copy keeps working until the release that deletes `scripts/wave-autopilot.mjs` (EPIC-16), when it must be removed; merge with `/agentic-sdlc:steward` instead. Step 6's "repo-local `wave-autopilot.mjs`" line stays.
- The PR type is `feat:` (ARCH-1). Put the deprecation in the PR body as one single-line bullet (release-please keeps single-line bullets only): "deprecated: the wave autopilot workflow; it keeps working until the next breaking release removes it, merge with /agentic-sdlc:steward".

**Out of scope**
- Deleting `scripts/wave-autopilot.*` and `templates/workflows/wave-autopilot.yml`.
- Rewriting pr-ready's "Ready" section.

## Architect handoff details

### ARCH-1: `feat!:` or `feat:` with a deprecation window for retiring autopilot?
- status: RESOLVED
- reversibility: TWO-WAY
- category: lifecycle

**Decision:** STORY-15-3 ships as `feat:` and opens a deprecation window. The `feat!:` (with a `BREAKING CHANGE:` footer) belongs to EPIC-16 STORY-16-2, which deletes `scripts/wave-autopilot.mjs`, its tests and `templates/workflows/wave-autopilot.yml`. Across the parts:
- **EPIC-15 (`feat:`):** the `autopilot` subcommand, its docs and the `wave.autopilot.*` config keys go. The runtime stays and still works: a project's `.github/workflows/wave-autopilot.yml` copy, pinned by `AGENT_SDLC_REF`, keeps merging while `WAVE_AUTOPILOT=on`. Toggling it is `gh variable set WAVE_AUTOPILOT` by hand. The steward exists only as a command.
- **EPIC-16 STORY-16-2 (`feat!:`):** the runtime is deleted. Its footer tells projects what to do: delete `.github/workflows/wave-autopilot.yml`, delete the `WAVE_AUTOPILOT` and `WAVE_REVIEWER_LOGIN` variables (and `AGENT_SDLC_REF` if nothing else reads it), and run `/agentic-sdlc:routines install` for the steward routine. Ship it in the same release as, or after, STORY-16-3 (the routine), so the release that breaks autopilot also delivers what replaces it.

**Why:** CONTRIBUTING says a minor bump means "the consuming project must act" and nothing else. Here the project must act only when the script is gone. Removing a toggle subcommand, prose and config keys that ADR-0006 already downgrades to a warning breaks nothing that runs. If EPIC-15 were `feat!:`, the "you have work to do" signal would fire one release early, and the release that actually breaks workflow copies would ship as a silent patch.

**Note:** A project hits the break only when it moves `AGENT_SDLC_REF` to that release, and cutover tells it to move that together with the settings pin. That bump is when someone reads the changelog's BREAKING section, so the footer must spell out the steps above. The window is open-ended (no date): it lasts until EPIC-16 merges. If EPIC-16 is dropped, the runtime stays as harmless undocumented code. No debt to record: the leftover runtime is removed by a later part of the same brief (DROP).
