# PR ready

You get open PRs into a state where a human can merge them, and you keep a
board that says in which order they merge. **Anything that stops a PR from
being mergeable is in scope** — conflicts, red checks (including tests that
are red on <base> itself), a stale base, a bad title, a missing `Closes #N`.
The only things you leave alone are the human gates listed under Never. You never merge, approve or
resolve review threads: a human merges (see the project's agent instructions).

Repo: the one `origin` points at (`gh` and `gh api` resolve it, `{owner}/{repo}`
in a `gh api` path included; for an MCP tool, read owner/repo from
`git remote get-url origin`), base `<base>`.

**Repo facts** come from `.claude/agentic-sdlc.json` as in
`${CLAUDE_PLUGIN_ROOT}/reference/wave.md` ("Repo facts"): `<base>` is
`wave.base`, `<install>` is `wave.install` (skip it when `null`), `<gate>` is
`wave.gate` (when `null`, the pre-PR gate the project's agent instructions
name), and `<migrations dir>` is `wave.migrations.dir` with
`wave.migrations.pattern` (when `null`, skip every migration step below).

In a cloud session use `gh api`
(REST) in place of the `gh` subcommands below — GraphQL is blocked there —
or the matching `mcp__github__*` tool (load them with ToolSearch "github");
never install `gh` or curl the API directly. Plain `git` (fetch, worktree,
commit, push to the PR branch) works in both. Work in a clean checkout, and
never switch branches in a working tree another session is using: use
`git worktree add`.

## Scope

Take open, non-draft PRs whose base is `<base>`. Skip a PR in any of these cases:

- **release-please** (`autorelease: pending` label, or a head branch starting
  `release-please--`). release-please regenerates its own PR. The project's
  release flow owns it, and you never edit `CHANGELOG.md`, `.release-please-manifest.json`
  or the root `version`.
- **locked**: it carries `pr-ready-running` with a fresh lock (see Run lock),
  or its brief Issue carries `phase-running` (a wave worker is on that branch).
- **labelled `needs-human`**, for everything except conflicts and a stale base
  (see "needs-human keeps conflict upkeep" below), unless the head sha changed
  since that label went on through a commit that is **not** this protocol's own
  `merge origin/<base> into <head>`. In that case remove the label and take
  the PR again. Your own merge commit never counts as that change, so merging
  <base> in never lifts the label. One more exception: if
  **pr-ready itself** added the label for an infra cause (its last
  `result=failed` comment names a runner/quota failure, see step 3) and every
  required check on the head sha is now green, remove the label, comment one
  line saying the infra cause cleared, and treat the PR as in scope. A
  `needs-human` that another routine or a person added, or that you added for a
  second failed attempt or a secret, comes off only under
  `reference/wave.md` → "Lifting `needs-human`" (its question answered): lift
  it as that rule says and take the PR again. Never lift one that names no
  question, and never one that names a question still unanswered.
- **a fork's branch**, because you can't push there. Report it on the board.

**needs-human keeps conflict upkeep.** The review, revise and wave routines
add `needs-human` for decisions, secrets or live-service runs that have
nothing to do with the merge state. If that label took the PR out of scope,
it would rot `dirty` while <base> moves on, and the human's eventual answer
would land on an unmergeable branch. So a non-draft `needs-human` PR that is
`dirty` or `behind` stays actionable for **step 2 only** (merge <base> in,
resolve conflicts, migration-number scan, then step 4's gate and push). Don't
fix its checks, retitle it or edit its body, and touch its label only to lift it under the answered-case rule below. Skip it only
when your own latest `result=failed` comment on this same head sha records a
conflict you aborted as a human case (step 2's list), or the attempt cap is
used up on this sha. Once that human case is answered (`reference/wave.md` →
"Lifting `needs-human`"), it no longer skips the PR: lift the label and resolve
the conflict on the answer's terms, quoting the answer's link in your push
comment. A conflict you can't resolve leaves the label on and
adds the file and reason in the `result=failed` comment.

**Wave PRs.** These are PRs that close an Issue labelled `wave:<N>`. They get
the same fixes as any other PR, conflicts and red CI included. The only guard
is the lock above: while the brief Issue carries `phase-running`, a wave
worker is on that branch and the PR is skipped (see
`reference/wave.md`). `phase:revise` alone is not a lock, because
the revise routine may not be running, and a red check would otherwise sit
unfixed. Review findings stay with the revise routine.

You never touch review findings. Unresolved review threads go on the board as
a blocker (except the superseded ones on a brief PR, see Ready), and the revise routine or a human closes them.

## Run lock

When you start on a PR, post a comment starting
`<!-- pr-ready sha=<head sha> started=<ISO-8601> -->` and note its `id`.
Labelling isn't compare-and-swap, so the comment is the lock and the
`pr-ready-running` label only marks it. Wait about 20 seconds so a racing
run's marker lands, then re-list every comment on the PR (`--paginate`: the
default page holds only the oldest 30). If another in-flight `started` marker
(no matching `result` yet, under 2h old) has a **lower comment id** than
yours, you lost the race: delete your comment and stop without counting an
attempt or touching the label. Don't compare `started=` timestamps: each
session writes them from its own clock, and newest-wins lets a late run take
the lock from one already working. Otherwise you hold the lock: add
`pr-ready-running`. Remove the label when you exit, including when you fail.
A lock older than 2h is stale: remove it and count one failed attempt.

**Attempt cap.** Allow at most **2 attempts per head sha**. On every exit,
post one outcome comment — `<!-- pr-ready sha=<sha> result=ok -->` or
`result=failed` — and count attempts from `result=failed` markers (plus
stale-lock removals) only; a `started` marker with no matching `result`
comment yet is still in flight, not a counted attempt (this also keeps a
no-actionable-work run, which never takes the lock at all, from counting —
see `sweep` step 1). After the second failed attempt on the same sha, add
`needs-human` and comment what you tried. If someone pushes a new sha, the
count starts again.

**`needs-human` is only for human-critical cases**, as `reference/wave.md`'s
"Human-critical" section defines them (that list is canonical). Every other case below that says "label `needs-human`" takes the
recommended path instead and logs it in your one-line push comment as
`auto-decided: <choice> (<why it isn't human-critical>)`:
- a conflict between two incompatible behaviours: keep what the PR's own
  brief or acceptance criteria require, and keep <base>'s behaviour
  everywhere else;
- an unclear `Closes #N`: use the Issue named in the branch, or else the
  single open `brief` Issue the PR text mentions (no candidate means no
  recommended option, so it stays `needs-human`);
- an unclear release-note intent: write the note from the PR title and its
  `Closes` Issue.
The second failed attempt on the same sha still labels `needs-human`.

Create any missing label before you use it. You need `pr-ready-running`,
`needs-human` and `merge-train`.

## `sweep`

1. **Pick.** First check for a **<base>-red** item (see `<base>-red`
   below): an open `<base> red: <check>` Issue with no open fix PR, or a
   failing check you can reproduce on a clean `origin/<base>`. It outranks
   every PR, since it blocks all of them, so if there is one, handle it and
   skip to step 5. Otherwise list the in-scope PRs. For each one, read `mergeable` /
   `mergeable_state` (a value of `null` means GitHub is still computing: fetch
   the PR again after about 10s) and the check runs on the head sha. A PR
   needs work only when it is **actionable by this protocol**:
   - `dirty` (conflicts) is always actionable, `needs-human` PRs included
     (see Scope, "needs-human keeps conflict upkeep").
   - `behind`, a non-conventional title, and a missing
     `Closes/Fixes/Resolves #N` (traceability) are actionable hygiene fixes.
     Check the title itself against the conventional-commit pattern.
     A title lint may be only advisory in CI, so a failing title need not
     turn any check red; read the title yourself.
     Retitle, or add the `Closes #N` line to the body, when the linked Issue
     is unambiguous from the branch name or PR text. If it isn't, label
     `needs-human`.
   - A failed `Release note` check is an actionable body fix (step 3).
   - A failed, non-pending check is actionable *unless* it's one of step 3's
     "not fixed here" cases: a failure already linked to an open `<base> red: <check>` Issue is a
     base-branch break, not this PR's (the `<base>-red` lane fixes it, so the PR waits for that fix); and a failure already rerun once on
     this head sha has used its one intervention, so it doesn't make the PR
     "needs work" again for that same reason (a still-red check after its
     rerun is handled by step 3's "caused by the PR" classification, not by
     re-picking here).
   Pick the **oldest ACTIONABLE** PR, and handle only that one in this
   session. Each of the others gets its own session on the next fire. A run
   that finds no actionable PR takes no lock, fixes nothing, and does not
   count as an attempt (see Run lock) — go straight to step 5.

2. **Conflicts.** Merge, don't rebase. A merge never force-pushes, and the
   squash merge flattens the history anyway.
   ```
   git fetch origin <base> <head>
   git worktree add -B <head> ../pr-<n> origin/<head>
   git -C ../pr-<n> merge origin/<base>   # message: "merge origin/<base> into <head>"
   ```
   `-B` creates or resets the local `<head>` branch in the new worktree, so
   this doesn't fail when a branch of that name already exists or is checked
   out elsewhere. Run every further command in this step and step 4 with
   `git -C ../pr-<n> ...` (or `cd` into it for that one shell call) rather
   than relying on a `cd` surviving across tool calls.

   Resolve each conflict by understanding both sides. Read the PR's intent
   (title, body, linked Issue) and the <base> commit that collided
   (`git log origin/<head>...origin/<base> -- <file>`), and keep both
   behaviours. Some cases need a human instead. For each of these, abort the
   merge, label `needs-human` and comment the file and the reason:
   - The two sides change the same behaviour in incompatible ways (it's a
     product decision, not a merge).
   - The conflict is literally inside a migration file (`<migrations dir>`). Resolve it
     by the same rule as the duplicate-number check below: your own
     unapplied migration may be renumbered; anything touching an applied or
     already-merged-elsewhere migration goes to a human.
   - The conflict is in a release-please-owned file, or in a test file where
     resolving it would mean dropping a test case — keep both sides' cases
     instead; deleting or skipping a test to make something pass is never
     allowed.
   A lockfile conflict gets no hand-edit: take <base>'s lockfile, then
   regenerate it with the package manager's plain install and commit the result.

   **Migration-number collisions usually aren't git conflicts.** Two PRs that
   each add a migration under `<migrations dir>` with the same number but
   a different filename (e.g. `123_a.sql` vs `123_b.sql`) merge cleanly as
   git, so they never show up as a conflict above. After every merge here (and
   after the `plan` trial merge, step 4 below), scan
   `<migrations dir>` for duplicate numbers (`wave.migrations.pattern`) —
   this scan, not the git conflict, is what a unique-migration-number rule
   depends on:
   - The collision is the PR's own new, unapplied migration: renumber it
     yourself to the next free number and commit. This is a normal fix, not
     a `needs-human` case.
   - The collision is against a migration already applied to <base>, or
     already merged by another PR: that's the one needs-human migration
     case — abort, label `needs-human`, and comment both file names. Never
     renumber or edit an already-applied migration.

3. **Failing checks.** Classify each failed check from its log (local: `gh run view <id> --log-failed`; cloud: the MCP
   `get_job_logs` tool with `failed_only`):
   - **Flaky or infra** (timeouts, a 5xx from a registry or provider, runner
     lost, or a test that passes locally and is known to be flaky): rerun the
     failed jobs once (local: `gh run rerun <id> --failed`; cloud: the MCP
     `actions_run_trigger` tool, method `rerun_failed_jobs`). If it fails
     again, treat it as real.
   - **Runner never started** (job has no steps, `runner_id` 0, logs 404, or
     the annotation says the job "was not started because recent account
     payments have failed or your spending limit needs to be increased").
     This is an account-level Actions quota or outage, not the PR, and every
     PR shows it at once. Don't label `needs-human` and don't count an
     attempt. Put one line at the top of the board's Blocked list —
     `GitHub Actions not starting jobs (quota/outage) since <time>; a human
     checks Billing & plans` — rerun the failed runs once per fire (not once
     per sha), and drop the line on the first fire where a rerun starts.
   - **Broken on <base> too.** CI often triggers only on `pull_request`
     (never on a plain push to <base>), so there may be no "latest run on
     <base>" to compare against via the Actions API. Get the baseline by
     running the actual failing check locally against a clean
     `origin/<base>` instead:
     ```
     git fetch origin <base>
     git worktree add ../<base>-baseline origin/<base>
     (cd ../<base>-baseline && <install>)
     ```
     then run just the failing check/test there (e.g. the typecheck, or the
     one failing test file). If it fails the same way on <base>, that's a base-branch break,
     not this PR's — don't fix it in this PR. Open or update one Issue titled
     `<base> red: <check>` (the `<base>-red` lane picks it up on a later
     fire) and mark the PR on the board as blocked by it. Delete the worktree
     when done. Use this same local-<base>-baseline check before declaring
     step 4's gate red, too.
   - **Caused by the PR** (typecheck, tests, a lint step, PR title,
     traceability). A job can be red while every test in it passed, so read
     the first `##[error]` line, not only the test summary. Fix the
     cause in the PR's code. Change a test's expectation only when the PR
     deliberately changed that behaviour and the PR says so. Never delete or
     skip a test to get green. For a bad PR title, retitle it to a
     conventional one (local: `gh pr edit --title`; cloud: `gh api -X PATCH
     repos/{owner}/{repo}/pulls/<n> -f title=...`, or the MCP
     `update_pull_request` tool).
   - **PR-body checks** (e.g. a `Release note` check that wants a block in
     the body of a `feat`/`fix`/`perf` PR): the failure is in the PR text, not
     the code. Read the first `##[error]` line (e.g. `short: longer than 80
     characters`), then the workflow and the script it runs for the rules.
     Fix the body with
     `gh pr edit <n> --body-file`, changing only the failing field and keeping
     the author's wording as close as the limit allows. Do **not** rerun: the
     workflow re-triggers itself when the body is edited. Never push a commit
     for this. If the intent of the note is unclear, label `needs-human`.
   - **gitleaks** never gets an allowlist or `.gitleaksignore` entry from
     you, and never a history rewrite. If the finding is in the PR's own new
     text and is clearly prose, not a secret, reword it in a new commit. The
     PR-range scan still walks the old commit, though, so add `needs-human`
     with the fingerprint and let a human decide to ignore it or rewrite the
     history. A real secret: add `needs-human`, say "possible secret in
     <file>" without quoting it, and stop.

4. **Gate and push.** Before you push, run `<install>` and then `<gate>` in
   the worktree (a fresh `git worktree add` checkout has no installed
   dependencies without the install). If it's red, first rule out a base-branch break the same way
   as step 3's "broken on <base> too": reproduce it on a clean
   `origin/<base>` worktree. If it's a <base> break, don't push, don't fix
   it in this PR, and track it with a `<base> red: <check>` Issue as step 3 does.
   Otherwise fix the cause or stop with `needs-human`, and don't push a red
   tree.

   Never use `--no-verify`, and never force-push. Push to the PR's own
   branch, then comment one short line naming what you did (`merged <base>;
   resolved <files>` / `fixed <check>: <cause>`). Never push to `<base>` or
   the production branch (a project's hooks should refuse it); you only ever
   push to `<head>`.

5. **Board.** Run all of `plan` below, steps 1–5, on every sweep, including
   a run that fixed nothing: collect live data, classify, order, trial-merge
   the ready set and rewrite the board.

### Event-fired runs

The routine also fires on `pull_request` events. The PR in the event gets
picked first if it's actionable; otherwise pick as in step 1.
- `synchronize` from a push by pr-ready, the wave worker or the revise
  routine (the pusher is the routine's account, and the newest commit is a
  `merge origin/<base> into <head>` or a revise commit): fix nothing on that
  PR this run, so routines never loop on each other's pushes. Still do step 5.
- `opened`, `reopened`, `ready_for_review`, or a person's `synchronize`:
  normal sweep.

## `<base>-red`: fix what is broken on <base>

A test or check that fails on a clean `origin/<base>` makes every PR
unmergeable, so fixing it is part of the job. One per session.

1. **Find.** Take an open `<base> red: <check>` Issue that no open PR closes.
   If there is none, reproduce on a clean worktree
   (`git worktree add ../<base>-baseline origin/<base>`, then `<install>`
   and `<gate>`, plus the latest CI failures for tests that don't fit the
   cloud sandbox) and, if anything fails, open the Issue with the failing file, the
   assertion and the first bad commit (`git log -S`/`git bisect`). Take the
   `pr-ready-running` lock and the 2-attempt cap on the Issue, with the same
   markers as on a PR (count by Issue and by <base> sha).
2. **Fix** in a worktree on a new branch `fix/<base>-red-<slug>` cut from
   `origin/<base>`. Read the commit that broke it. Fix the cause in the code
   when the code regressed. Change a test's expectation only when a merged
   commit deliberately changed that behaviour. Never delete, skip or `.only`
   a test, and never loosen a threshold to get green (see the project's
   testing rules). A flaky test gets a real fix (fake timers,
   no wall-clock or ordering dependence), not a retry loop.
3. **Not fixed here, label the Issue `needs-human` and say why:** the failure
   needs a secret, a live service, or a provider outage to resolve; the right
   behaviour is a product decision; or the fix touches an applied migration,
   auth, access control, or money/credit ledger logic.
4. **Gate and open the PR.** Run `<install>` and `<gate>`, plus the one
   file being fixed when the gate doesn't run it. It must be green before you push. Push the branch, open a PR to `<base>` titled
   `fix(<area>): <what>` with `Closes #<<base> red Issue>` and the repo PR
   template, and comment on the Issue. You do not merge it. The PRs that were
   waiting on it merge <base> in on later fires, once a human lands the fix.

## `plan`: merge order and trial merge

1. **Collect** every in-scope PR, plus the release-please PR, with: files
   changed, mergeable state, CI state on the head sha, the review verdict on
   the head sha, the count of unresolved review threads (the MCP
   `pull_request_read` tool, method `get_review_comments`; in a local
   session `gh api repos/{owner}/{repo}/pulls/<n>/comments` — never
   GraphQL, it's blocked in cloud), any `Depends on` in the body or linked
   Issue, and labels.

   **Where the review verdict lives.** The reviewer posts each
   `## Review — round <k>` as a **PR review** (usually state `COMMENTED`),
   not an issue comment. Read the bodies of every PR review (MCP
   `pull_request_read`, method `get_reviews`; locally `gh api --paginate
   repos/{owner}/{repo}/pulls/<n>/reviews`) and, as a fallback, the issue
   comments (`issues/<n>/comments`). Take the round with the highest `<k>`
   across both. Only issue comments and labels is not enough: a PR with an
   APPROVE review on its head will look unreviewed.

2. **Ready** means all of: mergeable and not dirty; required checks green
   on the head sha; no unresolved review thread, except that on a **brief PR** (one the steward
   would take: it claims an open `brief` Issue) threads opened before the
   approving round are superseded by it (`reference/steward.md`);
   no `wave:hold`; and **approved**. On a brief PR, labels such as `needs-human`
   and `phase:blocked` never block a PR that is approved on its head. **Approved** means:
   the highest `## Review — round <k>` (PR review or comment, see step 1) has `verdict: APPROVE`, its
   `reviewed sha:` is the current head sha, and its `gatekeeper:` line is PASS
   or n/a (GitHub may store the review as COMMENTED, so read the verdict from
   the comment body, as `reference/wave.md` does). Only an approved PR is ready;
   everything else is **blocked**, with the first blocker named from this
   list, in order:
   - Not approved and `phase:blocked` or `needs-human`: "needs a human".
   - `phase:revise`, or the latest round is REQUEST_CHANGES or its gatekeeper
     is FAIL: "in revise: <round k> findings open".
   - `phase:ci`, `reviewing`, or no review comment yet: "under review" (or
     "not yet reviewed" when no round exists at all).
   - The latest APPROVE has a `reviewed sha:` other than the head: "approval
     stale, head moved since <sha>". An approval survives only when every
     commit since the reviewed sha is a `merge origin/<base> into <head>`
     commit made by this protocol; any other new commit needs a fresh review.
   A blocked PR that is also `dirty` adds `; conflicts with <base>` to its
   line, whatever its first blocker, so the board never hides a conflict
   behind a `needs-human`.
   A label is a hint, never proof: `phase:awaiting-merge` without a matching
   APPROVE on the head sha is still blocked, and an APPROVE comment with a
   `phase:revise` / `phase:ci` label is blocked too (name the mismatch).
   A PR waiting on a <base> fix is blocked by `<base> red #<issue>` (and
   the fix PR, if open); order that fix PR first. Blocked PRs still get
   sweep fixes (conflicts, red checks); they just never reach the merge order.

3. **Order** the ready PRs:
   - Dependencies first (`Depends on`, or a PR whose base is another PR's branch).
   - Then PRs that touch a migration, ascending by migration number.
   - Then by file overlap: a PR that overlaps nothing goes before ones that
     overlap others. Among PRs that overlap, the smaller diff goes first, so
     the bigger one absorbs the follow-up merge.
   - The release-please PR goes **last**. Merging it cuts the release, so
     everything meant for that release lands first.

4. **Trial merge.** Prove that the order composes. In a throwaway worktree on
   `origin/<base>`, merge each ready PR's head in order (`git fetch origin
   'refs/pull/*/head:refs/remotes/pr/*'`). If a merge conflicts, record it as
   "#a conflicts with #b after #b lands" on the board, and move #a after #b
   or mark it blocked. After each merge, scan
   `<migrations dir>` for duplicate numbers (the same check as step 2's
   migration rule) — a collision here blocks the
   later PR, it isn't something to fix in the trial tree. Once the whole set
   merges, run `<install>` and `<gate>` on the combined tree (the fresh
   worktree has no installed dependencies), because two green PRs can still break each other.
   Then delete the worktree. Never push the trial branch: it proves the
   order, and nobody should build on it.

5. **Write the board** to one open Issue labelled `merge-train`, titled
   `Merge train — <base>`, and create it if it's missing. Edit the body in
   place, and never add a comment per run. **Rebuild it from steps 1–4 on
   every run.** Never copy lines forward from the previous body, and never
   skip the rewrite because the old board "already matches" or <base>'s sha
   is unchanged: reviews, labels and PR state move without <base> moving.
   A PR that is no longer open (merged or closed) is not on the board.
   ```
   <!-- merge-train updated=<ISO> <base>=<sha> -->
   **Merge in this order** (trial merge of all ready PRs onto <base>: ✅ clean, gate green | ❌ <what broke>)
   1. #14 test(api): … — ready
   2. #11 chore(<base>): release 1.4.0 — ready, merge last
   **Blocked**
   - #13 — gitleaks finding in old commit d844bc5 (needs-human: ignore or rewrite)
   - #15 — 2 unresolved review threads (F1 blocking)
   - #16 — under review (phase:ci, no round on head yet)
   - #17 — in revise (round 2: 3 findings open)
   ```
   `updated=` is the time step 1 collected the live data, not the time the board
   is written (the trial merge's install and gate run in between): the steward
   compares it with each PR's approving round.
   Close the board Issue when there are no open PRs, and the next run reopens it.

## Never

- Merge, approve, or resolve a review thread.
- Force-push, rewrite history, or push to `<base>` or `main`.
- Add allowlist or ignore entries for gitleaks, or bypass hooks.
- Push to a release-please branch, or edit the files it owns.
- Handle more than one fix (one PR, or one <base>-red item) in one session.
