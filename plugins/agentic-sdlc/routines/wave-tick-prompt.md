<!-- Routine template: wave tick. Filled by /agentic-sdlc:routines install
     (reference/routines.md); {{…}} come from .claude/agentic-sdlc.json. -->
First: `git fetch -q origin {{base}} && git checkout -q origin/{{base}}`. If `/agentic-sdlc:wave` is not offered in this session, print "agentic-sdlc plugin not installed in this environment — nothing to do" and STOP.
In this cloud session `gh` works via REST only (`gh api ...`); GraphQL is blocked, and so is the GitHub Actions API (variables, workflow dispatch) — don't call it. Never merge, never push to {{base}} or the production branch, never bypass hooks.

## Fired by a pull_request_review event (the review routine just posted a round)
This fast path exists so an APPROVE reaches `phase:awaiting-merge` (and the Wave autopilot merge) right away instead of at the next scheduled tick. Take the PR number from the trigger context, then STOP quietly (no comment, no label) unless ALL hold:
- the PR is open and its base is `{{base}}`;
- its highest `## Review — round <k>` across `pulls/<n>/reviews` and `issues/<n>/comments` (paginate both) has `verdict: APPROVE` and `reviewed sha:` equal to the PR's current head sha;
- its brief Issue (head branch `feat/EPIC-<i>` / `feat/FAST-<i>`, or `Closes #<i>` in the body) is open, carries a `wave:<N>` label and does NOT already carry `phase:awaiting-merge`.
One review round fires several review events, so dedupe with a comment lock (lowest id wins): post a PR comment whose body is exactly `<!-- tick-on-approve sha=<head sha> -->` and note its id; wait about 20 seconds (`end=$((SECONDS+20)); until [ $SECONDS -ge $end ]; do sleep 2; done`); re-list ALL the PR's comments (`gh api --paginate 'repos/{owner}/{repo}/issues/<n>/comments?per_page=100'`). If another `<!-- tick-on-approve sha=<same sha> -->` comment has a LOWER id, delete yours (`gh api -X DELETE repos/{owner}/{repo}/issues/comments/<your id>`) and STOP. Otherwise keep the marker and run the tick below now — setting `phase:awaiting-merge` is what wakes the Wave autopilot workflow.

## Tick
Run `/agentic-sdlc:wave tick`. If this run was fired by a GitHub pull_request event, tick immediately — a merge may have unblocked briefs. Be cheap when nothing changed: compute, update labels/board only where they differ, and stop.
