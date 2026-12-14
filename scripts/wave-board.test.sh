#!/usr/bin/env bash
#
# wave-board.test.sh — the board comment is rendered from JSON alone, so the
# same wave state always yields the same text and `start` can edit it in place.

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WB="$ROOT/plugins/agentic-sdlc/scripts/wave-board.mjs"

fail=0
ok()  { printf '  ✓ %s\n' "$*"; }
bad() { printf '  ✗ %s\n' "$*" >&2; fail=1; }

render() { printf '%s' "$1" | node "$WB" 2>&1; }

has() { # name, payload, needle (whole line)
  local got; got=$(render "$2")
  if printf '%s\n' "$got" | grep -qxF -- "$3"; then ok "$1"; else bad "$1: line '$3' not in '$got'"; fi
}

STATE='{"wave":3,"epic":40,"now":"2026-01-01T12:05:00Z","briefs":[
{"number":7,"phase":"plan","since":"2026-01-01T11:50:00Z"},
{"number":5,"phase":"build","pr":61,"since":"2026-01-01T10:00:00Z"}]}'

has "heading names the wave and its epic Issue" "$STATE" "## Wave 3 (epic #40)"
has "header row" "$STATE" "| Brief | Phase | PR | In phase |"
has "a brief with a PR shows both numbers and hours+minutes in phase" "$STATE" "| #5 | build | #61 | 2h 5m |"
has "a brief without a PR shows a dash and minutes only" "$STATE" "| #7 | plan | — | 15m |"

first=$(render "$STATE" | grep -n '^| #' | head -1)
case "$first" in *"| #5 |"*) ok "rows are ordered by brief number" ;; *) bad "rows not ordered: $first" ;; esac

# The marker is how `start` and `status` find the one comment to edit in place
# among an Issue's comments, so it must be the first line and name the wave.
head=$(render "$STATE" | head -1)
[ "$head" = "<!-- wave-board:3 -->" ] && ok "first line is a hidden marker naming the wave" || bad "marker missing: '$head'"

# A missing since would print NaNm into a public comment; the render must fail.
BAD='{"wave":3,"epic":40,"now":"2026-01-01T12:05:00Z","briefs":[{"number":7,"phase":"plan"}]}'
if printf '%s' "$BAD" | node "$WB" >/dev/null 2>&1; then bad "a missing since was rendered"; else ok "a missing since fails instead of rendering NaN"; fi

# An unwired test script never runs in CI, so a board regression would ship.
grep -qF 'wave-board.test.sh' "$ROOT/scripts/preflight.sh" && ok "preflight runs the wave-board tests" || bad "preflight does not run wave-board.test.sh"

exit $fail
