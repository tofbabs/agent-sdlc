# EPIC-93: Round-cap hand-off: a project's coordinator drives PRs past review.round_cap

- Brief: Issue #93
- Part: 1 of 1
- Depends on: none
- Outcome: a project can set `review.past_cap: handoff`; a PR past the cap then stays on the wave (not blocked, not deferred), the steward reports `handoff #<n> round <k>`, and any APPROVE still merges it. Default behaviour is unchanged.
- Success metric: question-me PRs past round 5 that wait for a person: today all of them, target 0.
- Status: TODO
- Artifacts: none
- Lane: deliberate — recommended fast (rubric 1): no floor fired and 1 PAIR stories, lane is fast
- Override: lane recommended=fast chosen=deliberate

## Architect handoffs
| ID | Question | Blocks | Status |
|----|----------|--------|--------|
| ARCH-1 | Should `handoff` also skip the tick's round-cap stall notice? | STORY-93-2 | RESOLVED |
| ARCH-2 | How does `wave-classify.mjs` report a handed-off PR: a new phase (e.g. `handoff`) or an existing phase plus a flag? | STORY-93-2, STORY-93-3 | RESOLVED |

### ARCH-1: Should `handoff` also skip the tick's round-cap stall notice?

- status: RESOLVED (auto-decision A on #93)
- reversibility: TWO-WAY
- category: process

**Decision:** Yes. For a handed-off PR the tick sends no round-cap notice and no `phase:ci`/`phase:revise` age notice. `defer` (default) keeps every notice.
**Why:** The steward's `handoff #<n> round <k>` row is the one signal; a second one is noise.
**Note:** `wave-tick.mjs` already skips a phase with no `stall_thresholds` entry, so add no `handoff` threshold.

### ARCH-2: Representation of a handed-off PR in the tick/classifier output

- status: RESOLVED (auto-decision A on #93)
- reversibility: TWO-WAY
- category: contract

**Decision:** `classifyBrief` returns `{ number, phase: 'handoff' }` only when `past_cap` is `handoff`, the PR is open and past the cap, and no APPROVE covers the head sha. The tick no-ops it; the steward reports it. It is a classifier result, never a GitHub label.
**Why:** One explicit result is testable; a flag on `revise` works only if every consumer remembers to check it.
**Note:** "Past the cap" here = the routines are finished: `round > round_cap`, or `round == round_cap` with a Response. An unanswered round at the cap still gets its revise. Test it after `done` and before red CI, or red CI returns `revise`.

## Stories

### STORY-93-1: `review.past_cap` and `review.soft_target` config keys

- status: TODO
- estimate: S
- select: risk_class=none@brief:L15 one_way_doors=0@brief:L15 existing_pattern=yes@brief:L19 modules_crossed=2@brief:L29 review_bounced=no@brief:L15 risk_kind=code@brief:L15
- depends_on: []
- blocked_by_arch: []

**As a** consuming-project operator
**I want** to set past-cap behaviour in `.claude/agentic-sdlc.json`
**So that** my coordinator can own rounds past the cap

**Acceptance criteria**
1. Given no `review.past_cap`, when `config.mjs get review.past_cap` runs, then it prints `defer`; `review.soft_target` prints as unset.
2. Given `review.past_cap` is `handoff`, when config is read, then it returns `handoff`.
3. Given `past_cap` is any other value, or `soft_target` is not an integer >= 1, when config is validated, then it throws a `ConfigError` naming the key.
4. Given the existing `round_cap` tests, when `scripts/config.test.sh` runs, then they still pass beside the new cases.

**Technical notes**
- `plugins/agentic-sdlc/scripts/config.mjs`: defaults (~L12), validation (~L75, follow the `round_cap` pattern), key allowlist (~L249). Tests in `plugins/agentic-sdlc/scripts/config.test.sh`.
- PR is `feat:` (touches `plugins/**`).

**Out of scope**
- Reading the keys anywhere else.

### STORY-93-2: tick leaves a handed-off PR on the wave past the cap

- status: TODO
- estimate: M
- select: risk_class=none@brief:L16 one_way_doors=0@brief:L16 existing_pattern=yes@brief:L29 modules_crossed=4@brief:L29 review_bounced=no@brief:L16 risk_kind=code@brief:L16
- depends_on: [STORY-93-1]
- blocked_by_arch: []

**As a** coordinator owner
**I want** the tick to stop blocking and deferring PRs past the cap
**So that** nobody waits for a person while I drive review and revise

**Acceptance criteria**
1. Given `past_cap` is `defer` or absent, when a PR is past the cap without APPROVE, then the classifier result, `phase:blocked`, the notice and the Kind=`failure` deferral are as today.
2. Given `handoff` and a PR past the cap (ARCH-2 definition) with no APPROVE on the head sha, green or red CI, when classified, then the phase is `handoff`; an unanswered round at the cap is still `revise`.
3. Given a `handoff` result, when the tick runs, then it changes no label (never adds `phase:handoff`), defers nothing, posts no notice or `wave-ci` comment, keeps `since`, and the board shows `handoff`.
4. Given `handoff` and an APPROVE on the head sha with green CI past the cap, when the tick runs, then it is `awaiting-merge` as today.
5. Given `handoff`, when the cap is reached, then `commands/review.md` GUARD and the review and revise routine prompts still refuse a further round (text unchanged).

**Technical notes**
- `scripts/wave-classify.mjs`: optional top-level `past_cap` beside `round_cap`, default `defer`. `scripts/wave-tick.mjs`: `labelChange` returns `[]` for `handoff`. Tests: `scripts/wave-classify.test.sh`, `scripts/wave-tick.test.sh`.
- `reference/wave.md`: Repo facts rows for both keys; `tick` 2.4 (handoff rule before "CI red"), 3b, 4; Deferral. The kept `phase:*` label counts as moving in 4a, so no blocked check-in.
- ⚠ `tick` 2.4 hard-codes `k ≥ 3`: use `review.round_cap`, or a cap of 5 parks at round 3. Same at the default. An APPROVE with `gatekeeper: FAIL` is not an APPROVE.
- `reference/review-rounds.md`: the cap still binds the routines.

**Out of scope**
- Anything that drives rounds past the cap.

### STORY-93-3: steward reports `handoff #<n> round <k>`

- status: TODO
- estimate: S
- select: risk_class=none@brief:L17 one_way_doors=0@brief:L17 existing_pattern=yes@brief:L29 modules_crossed=1@brief:L29 review_bounced=no@brief:L17 risk_kind=code@brief:L17
- depends_on: [STORY-93-2]
- blocked_by_arch: []

**As a** operator reading the steward report
**I want** one `handoff` row per handed-off PR
**So that** I see which PRs another owner is driving

**Acceptance criteria**
1. Given a handed-off PR (ARCH-2 definition) at round 6, when the steward reports, then it contains `handoff #<n> round 6` in place of `needs-human`, and takes no other action.
2. Given the same PR and round across two steward runs, then the row is emitted once, not repeated; a new round emits a new row.
3. Given `past_cap: defer`, when the steward reports, then `needs-human` is unchanged.
4. Given a handed-off PR with an APPROVE and green CI, when the steward runs, then it merges as today.

**Technical notes**
- `reference/steward.md` §2.4 and the §5 row list; pin in `scripts/steward-contract.test.sh`. Dedup: skip when the §4 `<!-- steward-log -->` already has that PR and round. It is not a stall: no `harness gap?` row, no §3 `skipped` line.
- No label marks a hand-off, so apply the ARCH-2 rule to `round-state.mjs` output (author-filtered as in §3).

**Out of scope**
- The soft-target line (STORY-93-4).

### STORY-93-4: steward past-soft-target line

- status: TODO
- estimate: S
- select: risk_class=none@brief:L9 one_way_doors=0@brief:L9 existing_pattern=yes@brief:L29 modules_crossed=1@brief:L29 review_bounced=no@brief:L9 risk_kind=code@brief:L9
- depends_on: [STORY-93-1]
- blocked_by_arch: []

**As a** operator
**I want** the report to show how many merges ran past the soft target
**So that** I can see whether review is converging

**Acceptance criteria**
1. Given `review.soft_target` is 3 and 4 of 10 merges this run needed more than 3 rounds, then §5 includes `past 3 rounds: 4 of 10, 40%`.
2. Given `soft_target` is unset, then the line is absent.
3. Given zero merges in the run, then the line is absent or reports no division by zero.

**Technical notes**
- `reference/steward.md` §5. Rounds per merged PR come from the round comments, as §2 already reads them.

**Out of scope**
- Changing merge behaviour based on `soft_target`.
