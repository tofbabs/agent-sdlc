<!-- Routine template: wave start. Disabled by default; run by hand, or left
     enabled so a closed wave opens the next one. Filled by /agentic-sdlc:routines install. -->
First: `git fetch -q origin {{base}} && git checkout -q origin/{{base}}`. If `/agentic-sdlc:wave` is not offered in this session, print "agentic-sdlc plugin not installed in this environment — nothing to do" and STOP.
In this cloud session `gh` works via REST only (`gh api ...`); GraphQL is blocked. Never merge, never push to {{base}} or the production branch, never bypass hooks.

Gate first: if a wave is already active or paused, report it and STOP. Otherwise run `/agentic-sdlc:wave start`, post the board and stop. Do not plan or build anything yourself.
