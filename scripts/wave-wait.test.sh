#!/usr/bin/env bash
#
# wave-wait.test.sh — a waiting brief leaves the wave and comes back by itself,
# so when it comes back is pinned here: too early and the worker re-waits in a
# loop, never and the brief sits in the ledger with nobody to clear it.

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WW="$ROOT/plugins/agentic-sdlc/scripts/wave-wait.mjs"

fail=0
ok()  { printf '  ✓ %s\n' "$*"; }
bad() { printf '  ✗ %s\n' "$*" >&2; fail=1; }

# pick <name> <payload> <key> <expected-json> pins one key of the result.
pick() {
  local got
  got=$(printf '%s' "$2" | node "$WW" 2>&1 | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.stringify(JSON.parse(s)[process.argv[1]]??null))}catch{console.log(s)}})' "$3")
  [ "$got" = "$4" ] && ok "$1" || bad "$1: got '$got', want '$4'"
}

mk() { printf '{"now":"%s","comments":[%s]%s}' "$1" "$2" "${3:+,\"after_ref\":$3}"; }
W() { printf '"<!-- wave-wait until=%s after=%s -->\\nwaits for 3 days of staging data"' "$1" "$2"; }

pick "no marker: not waiting" "$(mk 2026-12-21T10:00:00Z '"hello"')" waiting 'false'

pick "date ahead: not released" "$(mk 2026-12-23T23:59:00Z "$(W 2026-12-24 -)")" released 'false'
pick "on the date: released" "$(mk 2026-12-24T00:00:00Z "$(W 2026-12-24 -)")" released 'true'
pick "Needs names the date" "$(mk 2026-12-21T00:00:00Z "$(W 2026-12-24 -)")" needs '"until 2026-12-24"'

# The worker re-checks after release and may push the date out; only the
# newest marker counts, so an old, passed date can't release it again.
pick "newest marker wins" "$(mk 2026-12-25T00:00:00Z "$(W 2026-12-24 -),$(W 2026-12-27 -)")" released 'false'

pick "Needs names the ref" "$(mk 2026-12-21T00:00:00Z "$(W 2026-12-24 '#2410')" '{"state":"open"}')" needs '"until 2026-12-24 after #2410"'
pick "date passed, Issue open: not released" "$(mk 2026-12-25T00:00:00Z "$(W 2026-12-24 '#2410')" '{"state":"open"}')" released 'false'
pick "date passed, Issue completed: released" "$(mk 2026-12-25T00:00:00Z "$(W 2026-12-24 '#2410')" '{"state":"closed","state_reason":"completed"}')" released 'true'
pick "Issue done, date ahead: not released" "$(mk 2026-12-22T00:00:00Z "$(W 2026-12-24 '#2410')" '{"state":"closed","state_reason":"completed"}')" released 'false'
pick "PR merged: released" "$(mk 2026-12-25T00:00:00Z "$(W 2026-12-24 '#2411')" '{"state":"closed","state_reason":null,"pull_request":{"merged_at":"2026-12-24T00:00:00Z"}}')" released 'true'
pick "PR closed unmerged: failed" "$(mk 2026-12-25T00:00:00Z "$(W 2026-12-24 '#2411')" '{"state":"closed","state_reason":null,"pull_request":{"merged_at":null}}')" failed '"#2411 closed without completing"'
pick "Issue not planned: failed" "$(mk 2026-12-25T00:00:00Z "$(W 2026-12-24 '#2410')" '{"state":"closed","state_reason":"not_planned"}')" failed '"#2410 closed without completing"'
pick "tag missing: not released" "$(mk 2026-12-25T00:00:00Z "$(W 2026-12-24 v1.40.0)" '{"exists":false}')" released 'false'
pick "tag exists: released" "$(mk 2026-12-25T00:00:00Z "$(W 2026-12-24 v1.40.0)" '{"exists":true}')" released 'true'

# Without the ref's evidence the answer would be a guess, so the script refuses.
pick "ref named, no evidence: error" "$(mk 2026-12-25T00:00:00Z "$(W 2026-12-24 v1.40.0)")" error '"after-ref-missing"'
pick "bad date: error" "$(mk 2026-12-25T00:00:00Z "$(W 24-12-2026 -)")" error '"until-malformed"'
pick "impossible date: error" "$(mk 2026-03-01T00:00:00Z "$(W 2026-02-30 -)")" error '"until-malformed"'

out=$(printf '{"now":"nope","comments":[]}' | node "$WW" 2>&1); rc=$?
[ "$rc" = 2 ] && ok "bad now exits 2" || bad "bad now: rc=$rc out=$out"

exit $fail
