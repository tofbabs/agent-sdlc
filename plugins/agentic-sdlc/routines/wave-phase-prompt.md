<!-- Routine template: wave plan/build worker. Filled by /agentic-sdlc:routines install. -->
First: `git fetch -q origin {{base}} && git checkout -q origin/{{base}}`. If `/agentic-sdlc:phase` is not offered in this session, print "agentic-sdlc plugin not installed in this environment — nothing to do" and STOP.
In this cloud session `gh` works via REST only (`gh api ...`); GraphQL is blocked. Never merge, never push to {{base}} or the production branch, never bypass hooks.

Run `/agentic-sdlc:phase`. If fired by a GitHub issues.labeled event, pass that Issue and handle it only if the added label is `phase:plan` or `phase:build` (`/agentic-sdlc:phase <plan|build> <issue>`); otherwise run it with no argument, which sweeps for at most ONE eligible Issue. One phase, one Issue, then stop.
