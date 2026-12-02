#!/usr/bin/env bash
#
# debt.test.sh — where a triaged shortcut lands. Repo store: debt.mjs refuses to
# write (the agents append to the ledger themselves). GitHub store: RAISE is an
# Issue linked under the debt epic, FOLLOW-UP is a comment on the origin, and
# PROMOTE turns a follow-up into an Issue exactly once. A fake gh records every
# call, so no network.

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
D="$ROOT/plugins/agentic-sdlc/scripts/debt.mjs"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

fail=0
ok()  { printf '  ✓ %s\n' "$*"; }
bad() { printf '  ✗ %s\n' "$*" >&2; fail=1; }
check() { [ "$2" = "$3" ] && ok "$1" || bad "$1 — got: $2, want: $3"; }

# Fake gh: logs "<args> <stdin>" per call, answers by route.
cat > "$TMP/gh" <<'EOF'
#!/usr/bin/env bash
in=""; case " $* " in *" --input - "*) in=$(cat) ;; esac
printf '%s | %s\n' "$*" "$in" >> "$GH_LOG"
case "$*" in
  *"-X POST repos/o/r/issues --input -"*) echo '{"number":101,"id":5001,"html_url":"https://x/o/r/issues/101"}' ;;
  *"sub_issues"*) [ -n "${FAIL_LINK:-}" ] && { echo "boom" >&2; exit 1; }; echo '{}' ;;
  *"-X POST repos/o/r/issues/7/comments"*) echo '{"id":77,"html_url":"https://x/o/r/issues/7#issuecomment-77"}' ;;
  *"-X PATCH repos/o/r/issues/comments/77"*) echo '{}' ;;
  "api repos/o/r/issues/comments/77") cat "$COMMENT_JSON" ;;
  "api repos/o/r/issues?labels=type%3Atech-debt&state=open&per_page=100")
    echo '[{"number":3,"title":"a debt"},{"number":4,"title":"a PR","pull_request":{}}]' ;;
  *) echo "unexpected: $*" >&2; exit 1 ;;
esac
EOF
chmod +x "$TMP/gh"
export DEBT_GH="$TMP/gh" GH_LOG="$TMP/log"

mkdir -p "$TMP/repo/.claude" "$TMP/gh-proj/.claude"
echo '{"debt":{"store":"github","epic":9,"repo":"o/r"}}' > "$TMP/gh-proj/.claude/agentic-sdlc.json"
run() { ( cd "$1" && shift && node "$D" "$@" ); }

echo "repo store (default)"
check "store prints repo" "$(run "$TMP/repo" store)" "repo"
run "$TMP/repo" raise --title t --body b >/dev/null 2>"$TMP/err"; rc=$?
check "raise refuses in repo store" "$rc" "2"
grep -q 'docs/TOOLING-DEBT.md' "$TMP/err" && ok "refusal points at the ledger" || bad "refusal: $(cat "$TMP/err")"
[ ! -e "$GH_LOG" ] && ok "repo store never calls gh" || bad "gh was called"

echo "github store"
check "store prints github" "$(run "$TMP/gh-proj" store)" "github"
check "list prints open debt Issues, not PRs" "$(run "$TMP/gh-proj" list)" "#3 a debt"

: > "$GH_LOG"
out=$(run "$TMP/gh-proj" raise --title "Fix it" --body "Problem: x" --origin 12)
check "raise prints the new Issue URL" "$out" "https://x/o/r/issues/101"
line=$(grep -- '-X POST repos/o/r/issues --input -' "$GH_LOG")
printf '%s' "$line" | grep -q '"labels":\["type:tech-debt","priority:P3"\]' && ok "raise labels debt + low priority" || bad "labels: $line"
printf '%s' "$line" | grep -q 'Debt epic: #9\\nRaised from: #12' && ok "raise body links epic and origin" || bad "body: $line"
grep -q 'repos/o/r/issues/9/sub_issues --input - | {"sub_issue_id":5001}' "$GH_LOG" && ok "raise links the Issue under the epic" || bad "no sub-issue link: $(cat "$GH_LOG")"

FAIL_LINK=1 run "$TMP/gh-proj" raise --title t --body b >/dev/null 2>"$TMP/err"; rc=$?
check "a failed epic link exits 1" "$rc" "1"
grep -q 'created #101' "$TMP/err" && ok "and names the Issue it did create" || bad "err: $(cat "$TMP/err")"

: > "$GH_LOG"
out=$(run "$TMP/gh-proj" follow-up --origin 7 --title "Tidy later" --body "Why: y")
check "follow-up prints the comment URL" "$out" "https://x/o/r/issues/7#issuecomment-77"
grep -q 'issues/7/comments' "$GH_LOG" && ! grep -q -- '-X POST repos/o/r/issues --input' "$GH_LOG" \
  && ok "follow-up comments on the origin and opens no Issue" || bad "log: $(cat "$GH_LOG")"
run "$TMP/gh-proj" follow-up --title t --body b >/dev/null 2>&1; check "follow-up needs --origin" "$?" "2"

echo "promote"
body=$(node --input-type=module -e "import { followUpBody } from '$D'; process.stdout.write(followUpBody('Tidy later', 'Why: y'))")
node -e 'process.stdout.write(JSON.stringify({body: process.argv[1], html_url: "https://x/c/77", issue_url: "https://api/repos/o/r/issues/7"}))' "$body" > "$TMP/c.json"
export COMMENT_JSON="$TMP/c.json"
: > "$GH_LOG"
out=$(run "$TMP/gh-proj" promote --comment 77)
check "promote prints the new Issue URL" "$out" "https://x/o/r/issues/101"
line=$(grep -- '-X POST repos/o/r/issues --input -' "$GH_LOG")
printf '%s' "$line" | grep -q '"title":"Tidy later"' && printf '%s' "$line" | grep -q 'Why: y' \
  && printf '%s' "$line" | grep -q 'Raised from: #7' && printf '%s' "$line" | grep -q 'Promoted from: https://x/c/77' \
  && ! printf '%s' "$line" | grep -q 'agentic-sdlc:follow-up' \
  && ok "promoted Issue carries title, body and both links, not the marker" || bad "promote body: $line"
grep -q 'PATCH repos/o/r/issues/comments/77 .*promoted=#101' "$GH_LOG" && ok "the comment is marked promoted" || bad "no mark: $(cat "$GH_LOG")"

node -e 'process.stdout.write(JSON.stringify({body: "<!-- agentic-sdlc:follow-up promoted=#101 -->\nx", html_url: "u", issue_url: "i/7"}))' > "$TMP/c.json"
run "$TMP/gh-proj" promote --comment 77 >/dev/null 2>"$TMP/err"; rc=$?
check "promoting twice is refused" "$rc" "2"
grep -q 'already promoted to #101' "$TMP/err" && ok "and names the Issue" || bad "err: $(cat "$TMP/err")"
node -e 'process.stdout.write(JSON.stringify({body: "just a comment", html_url: "u", issue_url: "i/7"}))' > "$TMP/c.json"
run "$TMP/gh-proj" promote --comment 77 >/dev/null 2>&1; check "a plain comment is not promotable" "$?" "2"

[ "$fail" -eq 0 ] || { printf '\ndebt tests failed\n' >&2; exit 1; }
printf '\ndebt tests passed\n'
