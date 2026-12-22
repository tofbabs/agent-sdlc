# Wave phase worker

You run exactly one phase for one brief Issue, then stop. You get no context
from the orchestrator: everything you need is on GitHub and in the repo.
Conventions (labels, lock, plan id = Issue number) are in
`${CLAUDE_PLUGIN_ROOT}/reference/wave.md`. Read its Conventions and Repo facts
sections first; `<base>` and the other placeholders mean the same here.

Repo: the one `origin` points at (`gh` and `gh api` resolve it, `{owner}/{repo}`
in a `gh api` path included; for an MCP tool, read owner/repo from
`git remote get-url origin`), base `<base>`. In a cloud session use `gh api`
(REST). GraphQL is blocked there.

## 0. Which Issue and which phase

- **From a webhook:** the Issue number and the label just added come from the
  GitHub trigger context. Handle the event only if the label is `phase:plan` or
  `phase:build`. If the trigger context names the Issue but not the label,
  use the Issue's current `phase:plan` or `phase:build` label, and let the
  lock in §1 settle any duplicate.
- **Sweep (no event payload):** take every open Issue labelled `wave:<active N>`
  with `phase:plan` or `phase:build` and no fresh lock. Handle the first one.
  Each other one gets its own session on the next fire, so never run two phases
  in one session.

Skip and stop if any of these hold:
- the Issue has no `wave:<N>` label whose wave epic is `wave:active`, or it
  carries `wave:deferred` (it is off the wave until resumed)
- it has a fresh lock (see `reference/wave.md`) for the phase you are about to run
- it no longer carries the `phase:<p>` label you are about to run, because a
  duplicate worker already finished that phase
- a real `Depends on` Issue (per the wave protocol's Conventions: a bare `#n`
  reference outside parentheses) is not CLOSED as completed. Before exiting on
  this condition, post a comment starting `<!-- wave-depskip dep=#d -->` naming
  the open dependency (skip posting if that marker is already there), so a
  brief stuck in `phase:plan`/`phase:build` is visible rather than silently
  abandoned

## 1. Lock

One label change can start more than one worker on the same Issue. The tick
adds `wave:<N>` and `phase:<p>` together, which fires two `issues.labeled`
events, and the payload doesn't always say which label was added. The
"fresh lock" check above can't catch a worker that starts seconds after you
do, so take the lock in three steps. The tie-break is the lowest comment `id`,
then the earliest `created_at` if two ids are equal:

1. Pick a run id (`openssl rand -hex 4`). Post a comment:
   `<!-- wave-run phase=<plan|build> run=<id> started=<ISO-8601> -->`, plus one
   line of human text. Keep the comment id GitHub returns. Your own marker is
   the one with your `run=` value in it, so you can find it in the re-read and
   edit it later.
2. Wait about 5s, then re-read **all** of the Issue's comments. Use
   `gh api --paginate "repos/{owner}/{repo}/issues/<n>/comments?per_page=100"`,
   because the default page holds only the oldest 30. A **live lock** is a
   `wave-run` comment for the same phase that is fresh (see `reference/wave.md`),
   and has no `ended=` in it.
3. If a live lock has a lower comment id than yours, another worker won. Delete
   your comment and stop. (Lower means earlier by the tie-break above.) Don't
   touch labels or `phase-running`, because they belong to the winner.
   Otherwise you hold the lock. Re-fetch the Issue's labels. If `phase:<p>` is
   gone (a duplicate already finished the phase), mark your marker
   `ended=<ISO-8601> result=skipped` and stop. Otherwise add the label
   `phase-running`.

On every exit path, including failure, edit your lock comment in place to
append `ended=<ISO-8601> result=<ok|failed>` inside the marker. A `skipped`
result never counts as an attempt. Then remove
`phase-running`.

## 2. The plan and build commands

Run this plugin's `/agentic-sdlc:plan` and `/agentic-sdlc:build`. If they are
not offered in this session (a cloud environment whose setup script did not
install the plugin), stop and report that. Never improvise them from memory.

The architect always runs as its own Agent, never in this session. A worker
that meets an `OPEN` ARCH handoff spawns it; it doesn't answer the handoff
itself or hand it to a human.

## 3a. Plan phase

1. Read the brief and its `Lane:` line. The brief is the Issue body
   (`gh api repos/{owner}/{repo}/issues/<issue> -q '{title,body}'`; GraphQL is
   blocked in cloud routines): its title plus everything after
   the header lines. Write the brief to
   `${TMPDIR:-/tmp}/brief-<issue>.md` (title as `# Feature: <title>`, then the body
   without the header lines) and hand that path to plan: the plugin's `/plan`
   takes a path, and the file is scratch, never committed. The plan's
   Artifacts brief entry is `Issue #<issue>`, never the scratch path. If the
   body has a bold human-critical line after the header lines, tell the
   planner to raise it in step 3 as a human-critical decision.
2. Plan id = `EPIC-<issue>` for standard, `FAST-<issue>` for fast. Override the
   plugin's "next free number" rule with this id, so parallel planners can't
   collide.
3. Run plan (`--fast` for fast). The plan must reference `Issue #<issue>` as
   its brief. Raise anything you'd guess at as an ARCH handoff, then run
   the plugin's resolve step: the architect resolves every `OPEN` handoff
   before you commit. A handoff stays `OPEN` only for what the architect can't
   own: a production step, a Proposed ADR that needs accepting, or a scope
   split. A handoff raised from the brief's bold human-critical line is also one
   the architect can't own: it stays `OPEN`, skips the classification below,
   gets the `<!-- wave-decision -->` request, goes straight to the
   **Human-critical** branch (`decision:needed`, `OPEN (decision on #<issue>)`)
   and is never auto-decided. Name each one, and why, in the step 5 comment. For each, post the
   `<!-- wave-decision -->` request from the wave protocol's "Decisions"
   (question, options, recommended first; always name a recommended one).
   Then classify it against the wave protocol's "Human-critical" list:
   - **Ordinary (the default):** post the `<!-- wave-decided auto -->` comment
     choosing the recommended option. The architect records it as binding
     (an ACCEPTED ADR citing the comment, or the plan edit), and the handoff
     is marked `RESOLVED (auto-decision on #<issue>)`. No `decision:needed`;
     step 5 sets `phase:build` as usual.
   - **Human-critical:** add `decision:needed` and commit the plan with that
     handoff marked `OPEN (decision on #<issue>)`. If stories exist that
     don't depend on the decision, step 5 sets `phase:build` as usual and the
     build does those first (3b.2). If the decision blocks every story, step 5
     sets `phase:blocked` instead. The tick defers the brief until the
     decision is answered, and the wave carries on.
   On a resumed brief, first read the latest `/decide` after the
   `wave-decision` comment and give it to the architect as binding.
4. Branch `feat/<id>` from `origin/<base>`. Commit only `backlog/<id>.md`,
   plus any ADR the architect wrote (plan-time debt goes where `debt.store`
   says, `reference/debt.md`; under the `github` store nothing else is committed)
   (`docs: plan <id> for #<issue>`), and push. Don't open a PR: the build phase
   opens one, and it carries the plan.
5. Release the lock first (§1 exit: `ended=… result=ok`, remove
   `phase-running`). Then set the Issue's label to `phase:build` (remove
   `phase:plan`), so the build worker this dispatches doesn't find your lock.
   If step 3 found that the decision blocks every story, set `phase:blocked`
   instead of `phase:build`. Comment one line: the plan path and story count.

## 3b. Build phase

1. The plan is on `origin/feat/<id>`, or on `origin/<base>` for a brief planned
   before this convention. Read it.
1a. **Can the next story start yet?** Find the first story not yet merged.
   When it has a precondition that cannot hold yet and is not human-critical
   (a date, a window of data from something an earlier slice added, a release
   or deploy reaching an environment), don't build and don't skip with a
   free-text comment. Check with the project's own tools when the plan names
   one. Post `<!-- wave-wait until=<YYYY-MM-DD> after=<#n|tag|-> -->` and one
   line on what it waits for: `until` is the earliest day it can start (UTC),
   `after` an Issue, PR or tag that must be closed as completed, merged or
   exist first (`-` for none). A precondition that waits on a person is not a
   wait: it is a human-critical decision (2 below). Then release the lock
   `result=ok`, set `phase:blocked` (remove `phase:build`), change no code
   and stop. The tick defers the brief as Kind=`wait` and releases it with
   `phase:build` once the wait is over, so on a released brief this check
   runs again: if the data still isn't there, post a new marker with a later
   `until`.
2. Run build (`--fast` when the plan is `FAST-*`). Override the plugin's
   worktree setup when the epic branch already exists:
   `git worktree add ../wt-<id> feat/<id>`, not `-b … origin/<base>`.
   Bring the branch up to date with `git merge origin/<base>` before building.
   Before anything else, if the Issue has a `<!-- wave-decided -->` or a
   `/decide` comment newer than its latest `<!-- wave-decision -->`, give it to
   the architect as binding for the `OPEN (decision on #<issue>)` handoff; the
   architect records it, and the build never answers that handoff itself.
   Any other `OPEN` handoff in the plan, or a coder or navigator blocked on one, is not
   a reason to stop. The architect resolves it in the plan, then the build
   carries on. A handoff the architect can't own (a production step, a
   Proposed ADR that needs accepting, a scope split) gets the
   `<!-- wave-decision -->` request (wave protocol, "Decisions") unless one for
   the same handoff already exists. If it isn't on the wave protocol's
   "Human-critical" list, post the `<!-- wave-decided auto -->` comment for
   the recommended option, let the architect record it, and keep building.
   Stop only for a human-critical one. Build the stories that don't depend
   on it first, push, add `decision:needed`, and then:
   - if the unbuilt part is in the Issue's acceptance criteria, open no PR,
     release the lock `result=ok`, set `phase:blocked` and stop (skip steps
     3–6);
   - otherwise continue with steps 3–6, open the PR, and set `phase:ci` as
     usual. The decision stays with `decision:needed` and does not defer the
     brief.

   The tick defers a `phase:blocked` brief, tracks it in the ledger, and resumes
   it when the decision is answered; the work already pushed is kept.
3. **Migration numbers** (only when `wave.migrations.dir` is set: files there
   whose name matches `wave.migrations.pattern`, the capture being the number).
   Before committing a migration, `git fetch origin` and
   take the next number above the highest file on `origin/<base>` *and* on every
   open `feat/*` branch (`git ls-tree`). Re-check just before pushing, and
   renumber if one was taken meanwhile.
4. Gate: `wave.install` (when set), then `wave.gate`. When `wave.gate` is
   `null`, run the pre-PR gate the project's agent instructions name; with
   neither, say so in the PR body. Never `--no-verify`.
5. Open the PR to `<base>`, with the project's PR skill when `wave.pr.skill`
   names one, otherwise `gh api -X POST repos/{owner}/{repo}/pulls` with the
   repo's PR template filled in:
   - conventional title
   - body with `Closes #<issue>`, `Mode: FAST` for fast plans, and the plan path
   - for briefs carrying any of `wave.pr.security_labels`, run the
     `wave.pr.security_agent` agent first when one is set, and put its result
     in the body
   - when the build's reported scopes span more than one release-please
     package, label the PR `wave:hold` (`gh api -X POST
     repos/{owner}/{repo}/issues/<pr>/labels -f 'labels[]=wave:hold'`) and say
     why in the body: the steward only squashes, which would drop every scope but
     one from the changelog
6. Release the lock first (as in 3a.5). Then set the Issue's label to
   `phase:ci` (remove `phase:build`). The review routine takes over from the
   PR event.

## 4. Failure

If the gate fails and you can't fix it within the phase:
1. Push what you have, but open no PR.
2. Comment the failing command and its last 30 lines.
3. Leave the phase label as it is, mark your lock comment
   `ended=<ISO-8601> result=failed`, and remove `phase-running`.

The orchestrator counts each `result=failed` marker as a failed attempt. A
second failure sets `phase:blocked`.

## Hard rules

- One phase, one Issue, then stop.
- Never merge, never approve, never push to `<base>` or the production branch.
- Never bypass hooks, never edit release-please files.
- Never change another brief's labels.
