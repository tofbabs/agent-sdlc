# Feature: Steward — one merger and unblocker for the wave pipeline

## Problem

The wave pipeline (tick, plan/build worker, review, revise, pr-ready) carries
a brief from Issue to an approved PR, then stops. Merging was left to a human
or to the opt-in `wave-autopilot` workflow. In the first consuming project to
run waves at scale (QuestionMe, December 2026), autopilot never merged a PR:
it needs a `WAVE_REVIEWER_LOGIN` that differs from the shared routine
identity, which that project never had. So approved PRs waited hours for a
person, stalled waves blocked the waves behind them, and the operator's chat
sessions started doing pr-ready's and the tick's work by hand (rerunning CI,
merging the base into PR branches, queuing waves), racing the routines.

Two more gaps surfaced in the same week:

- Nothing reported routine results back to where the operator works, so they
  re-checked PRs by hand.
- Approved PRs stalled on non-blocking review threads opened in the approving
  round itself, because the "superseded thread" rule covered only threads
  opened *before* that round.

QuestionMe fixed all of this in its own repo (its `steward` skill, PR
tofbabs/question-me#2353, plus the guard-bash exception in #2361). This brief
moves that into the plugin, so every consuming project gets it, and retires
autopilot here too.

## Users

- **Operator**: wants waves to run to merged code without babysitting, and
  wants one short report of what was merged, what was unblocked and what
  needs them.
- **Consuming projects**: want to install one routine set and get the whole
  loop, with no project-specific prompt forks.

## Outcome

- A `steward` role ships in the plugin: a reference doc, a command
  (`/agentic-sdlc:steward`), and a routine template in `wave-routines.json`.
  Each run it unblocks what is not human-critical, merges ready PRs into the
  wave base, logs every action on the wave ledger, and reports.
- `wave-autopilot` is gone: script, its test, the `autopilot` subcommand and
  every reference.
- pr-ready's "ready" and the steward's merge conditions are one definition, so
  the merge-train board never lists a PR the steward refuses.
- Consuming projects keep only config (`.claude/agentic-sdlc.json`) and their
  own rules; no forked copies of `wave`, `pr-ready` or routine prompts.

## Success metric

Median time from APPROVE on the head sha to merge, on brief PRs.
Baseline in QuestionMe before the steward: hours (no automated merge).
Target: under 70 minutes with the hourly steward; under 15 once the steward
also fires on `pull_request_review.submitted`.

## Scope — in

- `reference/steward.md`: read state; unblock (post the worker's auto-decision
  form `<!-- wave-decided auto -->` + `/decide <option>` for non-human-critical
  decisions only, leave `decision:needed` briefs alone, clear leftover
  `reviewing`/`revising` labels with no live lock, run `wave start` when a
  planned bucket exists, report "wave idle" otherwise); merge; log on the
  ledger in an in-place `<!-- steward-log -->` comment; report; hard rules.
- Merge conditions, all on the current head sha: latest review round APPROVE
  with `reviewed sha:` = head, counted only from an author whose
  `author_association` is OWNER, MEMBER or COLLABORATOR; gatekeeper PASS or
  n/a; newest run of every check green; no unresolved thread opened after the
  approving round (threads opened before it, and non-blocking threads from the
  approving review itself, are superseded and resolved after the merge);
  mergeable and clean; no `wave:hold`/`needs-human`/`do-not-merge` on the PR or
  its brief Issue; conventional title and an Issue link. Squash, pinned with
  `sha=`. Skip a failing PR and try the next board entry; stop when one turns
  behind or conflicting. At most N merges per run (config).
- Merges only into `wave.base`. Never into any other branch.
- `commands/steward.md` (inside the boot-path size budget; the protocol lives
  in `reference/`).
- Routine template: hourly cron plus hooks on `pull_request_review.submitted`
  and `pull_request.closed` on the base; installed by `/agentic-sdlc:routines`.
- Reporting hook: `steward.report` config — `final-output` (default) or
  `coordinator` (send one message to the project chat's coordinator and
  resolve the run's thread, for hosts that run routines as project threads).
- pr-ready "Ready" rewritten to reference the steward's merge conditions.
- Retire autopilot: `scripts/wave-autopilot.mjs`, `scripts/wave-autopilot.test.sh`,
  the `autopilot` subcommand in `commands/wave.md` and `reference/wave.md`, and
  references in `reference/routines.md`, `reference/pr-ready.md` and the
  tick/review routine prompts.
- Config keys in `scripts/config.mjs` with defaults: `steward.max_merges`
  (3), `steward.report`, `wave.parallel` (briefs per worker run, default 1).
- A guard-hook template in `templates/hooks/` that asks for every merge except
  a PUT to `pulls/<n>/merge` whose parsed fields (last value wins, no
  `--input`, nothing dynamic) are `merge_method=squash` and a 40-hex `sha`,
  for a PR whose base is `wave.base`.

## Scope — out

- Merging to a release or production branch. Releases stay human.
- Approving reviews, or any code change by the steward.
- A distinct reviewer identity (the shared-identity risk is recorded as debt,
  not solved here).
- The planner, architect, coder, navigator/driver and code-reviewer agents.
- QuestionMe-specific rules (metric pyramid, its labels, its ADR location):
  those stay in that repo.
- Migrating any consuming project's live routines (each operator runs
  `/agentic-sdlc:routines install`).

## Value dependency

Partial delivery has value. Retiring autopilot plus the steward reference and
command already lets a project merge without a human. The routine template,
the reporting hook, `wave.parallel` and the guard-hook template each add value
on their own, in that order.

## Technical context

- Existing systems: `reference/wave.md`, `reference/pr-ready.md`,
  `reference/routines.md`, `routines/wave-routines.json`, `scripts/config.mjs`,
  `scripts/wave-lock.mjs`, `scripts/ci-state.mjs`, `scripts/round-state.mjs`.
- Proven implementation to port (generalised): tofbabs/question-me
  `.claude/skills/steward/SKILL.md` at staging after #2353, its `pr-ready`
  "Ready" section, and the hook change and tests in #2361.
- Hard constraints: GitHub REST only (`gh api`); GraphQL is blocked in cloud
  routines. Review threads are read and resolved via
  `pulls/<n>/ccr/review_threads` and `pulls/<n>/ccr/comments/<id>/resolve`.
  Shipped scripts are plain Node with a `.test.sh` each. Boot-path size budget
  may only shrink.
- Deployment target: the plugin marketplace (`sanimara`), via release-please.
- Genuinely open questions: below.

## Constraints

- Data / compliance: the steward must never act on human-critical items
  (spend, production, secrets, legal/consent/safety, irreversible data loss,
  weakening auth/RLS/credits, no recommended option).
- Deadline: none.

## Open questions

- Is this a breaking change for projects that turned autopilot on (`feat!:`)?
  Autopilot never merged in the only project known to run it, but others may.
- Should the steward's merge-ready check also run inside the tick's
  tick-on-approve fast path, instead of only in its own routine?
- How should `steward.report: coordinator` discover the coordinator, given
  routine runs see no conversation?
