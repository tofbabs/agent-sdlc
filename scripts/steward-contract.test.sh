#!/usr/bin/env bash
#
# steward-contract.test.sh — the merge steward is the only agent that calls the
# merge API, so the conditions it merges under are pinned here: a dropped
# condition would merge an unreviewed or held PR with no other signal.

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
P="$ROOT/plugins/agentic-sdlc"
REF="$P/reference/steward.md"
CMD="$P/commands/steward.md"

fail=0
ok()  { printf '  \xe2\x9c\x93 %s\n' "$*"; }
bad() { printf '  \xe2\x9c\x97 %s\n' "$*" >&2; fail=1; }
has() { grep -qE -- "$2" "$1" 2>/dev/null && ok "$3" || bad "$3"; }

[ -f "$REF" ] && ok "reference/steward.md exists" || bad "reference/steward.md missing"
has "$CMD" 'CLAUDE_PLUGIN_ROOT\}/reference/steward\.md' "command points at the reference"
[ "$(wc -c < "$CMD")" -le "$(wc -c < "$P/commands/pr-ready.md")" ] \
  && ok "command no larger than pr-ready.md" || bad "commands/steward.md larger than pr-ready.md"

has "$REF" 'OWNER, MEMBER or COLLABORATOR' "approval counts only trusted authors"
has "$REF" 'select\(\.author_association\|IN\("OWNER","MEMBER","COLLABORATOR"\)\)' "reviews and comments filtered by author before round-state"
has "$REF" 'filter \*\*first\*\*' "filter precedes round-state"
has "$REF" 'unlisted one is skipped' "PR missing from board is skipped"
has "$REF" 'stale Blocked line does not hold a PR' "a board older than the approving round does not hold a PR"
has "$REF" 'needs-human.*conflicts, base' "other board reasons still skip a PR"
has "$REF" 'migrations dir: only the board' "stale-board bypass excludes migration PRs"
has "$REF" 'reviewed sha:' "approval is pinned to the head sha"
has "$REF" 'gatekeeper:.*PASS' "gatekeeper PASS or n/a"
has "$REF" 'ci-state\.mjs' "CI via ci-state.mjs"
has "$REF" 'highest .id. per' "newest run per check"
has "$REF" 'ccr/review_threads' "threads read via REST"
has "$REF" 'opened \*\*after\*\* the approving round' "only post-approval threads block"
has "$REF" 'mergeable_state. .clean' "mergeable and clean"
has "$REF" 'wave:hold.*needs-human.*do-not-merge' "hold labels block"
has "$REF" 'brief Issue' "holds read on the brief Issue too"
has "$REF" '[Cc]onventional title' "conventional title"
has "$REF" 'merge_method=squash -f sha=' "pinned squash merge"
has "$REF" '.behind. or .dirty. \*\*stops the' "behind/conflicting stops the run"
has "$REF" 'steward\.max_merges' "merge cap from config"
has "$REF" 'wave\.base' "base from config"
has "$REF" 'wave-lock\.mjs' "phase locks via wave-lock.mjs"
has "$REF" 'decision:needed. brief was classed human-critical' "decision:needed left alone"
has "$REF" '<!-- wave-decided auto -->' "auto-decision form"
has "$REF" 'reviewing. or .revising' "leftover lock labels cleared"
has "$REF" '<!-- steward-log -->' "in-place steward log"
has "$REF" 'final-output' "report destination"
has "$REF" 'ccr/comments/<comment id>/resolve' "superseded threads resolved after merge"

has "$REF" 'review\.past_cap' "past-cap behaviour from config"
has "$REF" 'handoff #n round <k>' "hand-off reported, not needs-human"
has "$REF" 'past <soft_target> rounds: x of y, z%' "past-soft-target rate line"

exit $fail
