# Steward

The steward is the one agent that merges into `<base>`, and it unsticks what
the other routines leave stuck. It never does their jobs: the phase worker
plans and builds, the review routine reviews, the revise routine closes
findings, pr-ready fixes conflicts, red checks and hygiene, and the wave tick
moves labels. Doing their work here would race their locks.

**Repo facts**, read once per run with
`node ${CLAUDE_PLUGIN_ROOT}/scripts/config.mjs get <key>`: `<base>` =
`wave.base`, `<max>` = `steward.max_merges`, `<report>` = `steward.report`,
plus `wave.human_critical`, `debt.epic`, `wave.ops_label`, `wave.test_paths`, `review.round_cap`,
`review.past_cap` and `review.soft_target`. `gh api` (REST) only, paged
with `per_page=100&page=N`: cloud sessions block GraphQL.

**Human-critical** is `reference/wave.md` → "Human-critical" with the
`wave.human_critical` extras. The steward never acts on it; it reports it.

## 1. Read state

With nothing to unblock or merge, go straight to §4.

- The active wave epic (`wave:active`), the `Wave deferred ledger` Issue
  (`wave:ledger`) and the `Merge train — <base>` board Issue (`merge-train`,
  `reference/pr-ready.md` → `plan` step 5).
- Open PRs to `<base>`, minus drafts and `release-please--*` heads.
- **Live locks** — leave the item alone this run:
  - phase lock on a brief Issue: `scripts/wave-lock.mjs` outcome `held`;
  - `<!-- review-lock` (1h) or `<!-- revise-lock` (3h) PR comment with no
    `ended=` and a `started=` inside its age limit (the review and revise
    routine prompts);
  - `pr-ready-running` with a fresh lock (`reference/pr-ready.md` → Run lock).

## 2. Unblock

In this order, skipping anything human-critical or locked:

1. **Decisions.** A `decision:needed` brief was classed human-critical by the
   worker: leave it. Act only on a pending `<!-- wave-decision -->` request
   with no answer and nothing human-critical in it: post the worker's
   auto-decision comment exactly as `reference/wave.md` → Decisions gives it
   (`<!-- wave-decided auto -->` then `/decide <option> — auto-decided
   (recommended). Not human-critical because <one line>.`). The tick logs it
   (`tick` 3c) and the worker resumes the brief; the steward does neither.
2. **Deferred briefs.** The tick already resumes a closed `Depends on`, an
   answered decision and a `wait` whose date and ref have come. For any other ledger `Needs` that now holds, run the
   wave protocol's `resume <n>`; otherwise leave it.
3. **Leftover markers.** A `reviewing` or `revising` label with no live lock of
   that kind: remove the label. Never edit or delete another run's lock.
   A `needs-human` on an open PR or brief whose question is answered, as
   `reference/wave.md` → "Lifting `needs-human`" defines it: lift it exactly
   as that rule says (records filtered by `author_association` as in §3) and report `lifted needs-human on #n`. Recording a
   person's answer is not acting on a human-critical case. A label that names
   no question, or an answer that leaves part of it open, stays.
4. **Round cap.** With `review.past_cap` `defer` (the default), a PR at the
   round cap is the tick's to defer: report it as `needs-human`, do nothing
   else. With `handoff`, a PR whose highest round is past the cap, or at it
   with a Response, and not APPROVE is the hand-off owner's: report
   `handoff #n round <k>` once per PR and round (the steward log has the row
   when it was already reported) and do nothing else. It is not
   `needs-human`, and an APPROVE from any round merges it under §3.
5. **Idle wave.** No active wave and a brief labelled `wave:planned:<k>`: run
   the wave protocol's `start`. Nothing planned: report `wave idle`.

## 3. Merge

A PR merges only when every condition holds on its **current** head sha:

- **Approved:** the highest `## Review — round <k>`, has `verdict:
  APPROVE`, a `reviewed sha:` equal to the head sha, and `gatekeeper:` PASS
  or n/a (or absent, with no file under `wave.test_paths` in the diff). Read it with
  `scripts/round-state.mjs`, which has no author filter, so filter **first**
  or a fork's fake round comment passes. Keep only items whose
  `author_association` is OWNER, MEMBER or COLLABORATOR, in both payloads:

  ```bash
  T='.[] | select(.author_association|IN("OWNER","MEMBER","COLLABORATOR"))'
  A='const l=require("fs").readFileSync(0,"utf8").split("\n").filter(Boolean);console.log(JSON.stringify(l.map(JSON.parse)))'
  gh api --paginate "repos/{owner}/{repo}/pulls/<n>/reviews?per_page=100" --jq "$T" | node -e "$A" > r.json
  gh api --paginate "repos/{owner}/{repo}/issues/<n>/comments?per_page=100" --jq "$T" | node -e "$A" > c.json
  node ${CLAUDE_PLUGIN_ROOT}/scripts/round-state.mjs --reviews r.json --comments c.json
  ```

  A `merge <base>` commit from pr-ready moves the head, so it needs a fresh
  round: one rule for both protocols.
- **Green:** `commits/<sha>/check-runs`, keeping the highest `id` per
  workflow + check name (`reference/wave.md` → `tick` 2.4), piped to
  `scripts/ci-state.mjs`, gives `green`.
- **Threads:** no unresolved thread opened **after** the approving round.
  `pulls/<n>/ccr/review_threads` has no timestamps: read
  `pulls/comments/<comment_ids[0]>` → `created_at` and compare it with the
  round's `submitted_at`/`created_at`. Earlier threads were in front of that
  round when it approved, so they are **superseded**, as are the approving
  round's own threads unless its finding is BLOCKING. If the threads call
  fails, do not merge; report it.
- **Mergeable:** `mergeable` true and `mergeable_state` `clean`.
- **Not held:** no `wave:hold`, `needs-human` or `do-not-merge` on the PR or
  its brief Issue, and nothing in it human-critical (a question a person has
  answered, as "Lifting `needs-human`" records it, no longer is).
- **Hygiene:** conventional title; the body links an Issue (`Closes`,
  `Fixes`, `Resolves #N`, or `Refs #N` / `Part of #N` for a slice).

**Order:** the board's merge order. No board, or a PR the board does not
list: the board is what proves the PRs compose, so a listed PR goes by the
board, an unlisted one is skipped and reported (`gap: <PR> not on the
board`), and with no board at all the order is oldest approval first, since
§3 re-reads each PR's `mergeable_state` after every merge.

**A stale Blocked line does not hold a PR.** The board is rebuilt only by
pr-ready (hourly and on PR pushes), and an approving round posts neither, so a
PR approved after the board's `updated=` is still listed as "in revise",
"under review" or "approval stale". Those reasons are what the conditions above
re-derive from the PR itself, so when the board is older than the PR's approving
round, a Blocked line for **only** one of them is ignored and the PR is judged
by the conditions alone, unless `wave.migrations.pattern` is set and the PR
touches the migrations dir: only the board's trial merge compares open PRs'
migration numbers with each other, so that PR keeps waiting for a fresh board.
Any other board reason (`needs-human`, conflicts, base
red, migration collision, "#a conflicts with #b after #b lands") still skips it,
and so does a board newer than the approving round. Such a PR was not in the
board's trial merge, so it goes after the board's ready PRs, oldest approval
first, and every condition above is still required on its head sha, including
`mergeable_state` `clean` after each merge. Report it as `merged #n (board
stale)`.

A PR failing a condition is skipped (say
which) and the next entry tried. A PR that is `behind` or `dirty` **stops the
run**: pr-ready owns it, and merging past it would reorder the train. At most
`<max>` merges per run, only into `<base>`; re-read the next PR after each
merge, since every merge moves `<base>` under it.

**Merge**, pinned to the verified sha so a push in between cannot ride in:

```bash
gh api -X PUT repos/{owner}/{repo}/pulls/<n>/merge \
  -f merge_method=squash -f sha=<head sha> -f commit_title="<PR title> (#<n>)"
```

If GitHub refuses, or a hook asks for approval nobody can give unattended, do
not retry or work around it: report the exact error and move on. After a
merge succeeds, resolve each superseded thread
(`gh api -X POST repos/{owner}/{repo}/pulls/<n>/ccr/comments/<comment id>/resolve`)
and post one PR comment: `Merged by the steward at <sha>; superseded threads
resolved:` with a link to each (and any it could not resolve).
Then run the wave `tick` once per run, not per merge, so merged briefs reach
`phase:done` in the same pass.

## 4. Close finished Issues

GitHub closes only what a merged PR says `Closes`. Every run, after §3 and
even when nothing merged, close what is finished and still open, at most 10:

- **Epics:** `type:epic`, none of `wave`/`wave:ledger`/`merge-train`, not the
  debt epic (`debt.epic`, the standing container for `type:tech-debt`
  sub-issues: closing it would orphan later debt), at least one sub-issue, and
  every sub-issue closed as `completed`, read and counted as in
  `reference/wave.md` → `tick` step 6. This also covers epics whose last
  sub-issue closed outside a wave.
- **Issues a PR only referenced:** an Issue named by `Refs #N` or `Part of #N`
  in a PR merged into `<base>` in the last 7 days. Never one labelled `brief`,
  `wave:<n>`, `wave:queued`, `<ops label>` or any `phase:*`: the wave tick
  owns briefs (`tick` 2.2/2.3, which sets `phase:build` between parts and
  never `phase:done` on a `Part of`), and ops Issues close on recorded
  evidence per `reference/wave.md` → Conventions. For any other Issue, close it
  only when every item it asks for is shown done on `<base>`: read its body
  and comments and check each item there. An item that is human-critical, or a
  step outside the repo that no OWNER, MEMBER or COLLABORATOR comment records
  as done, is not shown done: report it. Leave the Issue when any item is
  unchecked or undone, an open PR names it, it carries `decision:needed` or
  `wave:deferred`, or it was reopened after that merge.

Comment with the evidence, then close as `completed`. When the code merged and
something is still to do, report `open #n: <what is left>` and leave it. Post
one `<!-- steward-open pr=<p> -->` comment on the Issue naming what is left,
only when none for that `pr=<p>` exists yet. Report it again only on a change
that is not the steward's own: a comment newer than the marker that does not
carry it, a newer `labeled` or `reopened` event, or a newly merged PR that
references the Issue (a new `pr=<p>`). Never compare `updated_at`: posting the
marker moves it, so the Issue would look changed on every run. This, not the
steward log's 50-row window, decides it. The cap of 10
closes and the 7-day window are fixed, not config keys.

## 5. Log

One comment on the ledger Issue whose body starts `<!-- steward-log -->`,
edited in place, newest first, last 50 rows:

| time (UTC) | item | stall or merge | action | result | link |

Every action in §2, §3 and §4 gets a row. The same stall on the same item in two
runs in a row adds a `harness gap?` row with the likely cause: a gap is fixed
at its source (a protocol by PR, a routine's settings), and loosening a gate
needs the operator.

## 6. Report

One line per action, each with its link: `merged #n`, `decided #n: <option>`,
`resumed #n`, `cleared <label> on #n`,
`closed #n: <evidence>`, `open #n: <what is left>`, `lifted needs-human on #n`, `started wave <N>`, `skipped #n:
<condition>`, `needs-human #n: <question> (recommended: <option>)`, `gap:
<what>`, `handoff #n round <k>`, `wave idle`. Then counts: open PRs, merge-ready, merged this run.
When `review.soft_target` is set, add `past <soft_target> rounds: x of y, z%`:
of the y PRs merged into `<base>` in the last 7 days (release PRs aside), the
x whose highest `## Review — round <k>` (author-filtered as in §3) is above
`soft_target`.
Nothing done: say so in one line.

`<report>` = `final-output`: the report is the run's final message.
`coordinator`: delivery is wired in a later part; until then, fall back to
`final-output`.

## Never

- Merge outside §3, into anything but `<base>`, or by any call but the pinned
  squash. Merges to a release branch are the operator's.
- Approve or dismiss a review, push code, bypass hooks, or edit
  release-please-owned files.
- Resolve a thread §3 does not count as superseded, or before the merge.
- Act on anything human-critical or under a live lock.
