#!/usr/bin/env bash
#
# preflight.sh — run the CI invariants locally, before pushing.
#
# THIS SCRIPT DOES NOT TAG, AND DOES NOT BUMP ANYTHING. It used to do both.
# release-please now owns the version, the tag and CHANGELOG.md:
#
#   1. Land conventional commits on main (feat: / fix: cut a release).
#   2. release-please opens a release PR bumping version.txt, the manifest and
#      plugins/agentic-sdlc/.claude-plugin/plugin.json, with generated notes.
#   3. Edit that PR's CHANGELOG section if the release deserves narrative.
#   4. Merge it. That tags, and merging is the human gate.
#
# Hand-editing a version file will be reverted by the next release PR and will
# fail the version-agreement check below in the meantime.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MANIFEST="$ROOT/plugins/agentic-sdlc/.claude-plugin/plugin.json"
MARKETPLACE="$ROOT/.claude-plugin/marketplace.json"
fail=0

note() { printf '  %s\n' "$*"; }
bad()  { printf '✗ %s\n' "$*" >&2; fail=1; }
ok()   { printf '✓ %s\n' "$*"; }

# 1. Structure.
if command -v claude >/dev/null 2>&1; then
  claude plugin validate "$ROOT" >/dev/null && ok "marketplace manifest valid"
  claude plugin validate "$ROOT/plugins/agentic-sdlc" >/dev/null && ok "plugin manifest valid"
else
  note "claude CLI not found — skipping plugin validate"
fi

# 2. A version in marketplace.json is silently beaten by plugin.json.
if grep -q '"version"' "$MARKETPLACE"; then
  bad "marketplace.json declares a version — plugin.json always wins, silently. Remove it."
else
  ok "version declared in exactly one place"
fi

# 3. The three version files must agree, or a release tags without moving the
#    string Claude Code actually reads — and reaches nobody.
PLUGIN=$(python3 -c "import json;print(json.load(open('$MANIFEST'))['version'])")
TXT=$(tr -d '[:space:]' < "$ROOT/version.txt")
RPM=$(python3 -c "import json;print(json.load(open('$ROOT/.release-please-manifest.json'))['.'])")
if [ "$PLUGIN" = "$TXT" ] && [ "$PLUGIN" = "$RPM" ]; then
  ok "version files agree ($PLUGIN)"
else
  bad "version files disagree — plugin.json=$PLUGIN version.txt=$TXT manifest=$RPM"
  note "all three are machine-written; check extra-files in release-please-config.json"
fi

# 3b. This repo builds itself with its own plugin, pinned in .claude/settings.json
#     to the latest tag. release-please moves that ref in the release PR; if the
#     generic extra-file ever breaks, the repo silently keeps building with an old
#     release. Same failure as 3, aimed at ourselves.
SELF_REF=$(python3 -c "import json;print(json.load(open('$ROOT/.claude/settings.json'))['extraKnownMarketplaces']['sanimara']['source']['ref'])")
if [ "$SELF_REF" = "v$PLUGIN" ]; then
  ok "self-pin tracks the latest release ($SELF_REF)"
else
  bad "self-pin is $SELF_REF but plugin.json is $PLUGIN — .claude/settings.json ref must be v$PLUGIN"
  note "release-please moves it via the generic extra-file; do not hand-edit it"
fi

# 4. Shipped content edited on this branch needs a releasable commit, or the
#    change ships to no existing install. Advisory locally; enforced in CI
#    against the PR title, which is what gets squashed onto main.
if git -C "$ROOT" rev-parse --verify -q origin/main >/dev/null; then
  CHANGED=$(git -C "$ROOT" diff --name-only origin/main...HEAD || true)
  # grep -q with a pipe under pipefail causes SIGPIPE if grep finds a match and closes the pipe
  # before the producer finishes, making the whole pipeline fail. Capture first, then grep the output.
  if grep -q '^plugins/' <<< "$CHANGED"; then
    COMMITS=$(git -C "$ROOT" log --format=%s origin/main..HEAD)
    if grep -qE '^(feat|fix)(\([^)]*\))?!?:|^[a-z]+(\([^)]*\))?!:' <<< "$COMMITS"; then
      ok "plugins/ edited, and a feat/fix commit will cut a release"
    else
      bad "plugins/ edited with no feat: or fix: commit — this would ship to nobody"
      note "PR title is what gets squashed; retitle it feat:/fix: or split the PR"
    fi
  fi
fi

# 5. pair-log.mjs enforces the two limits that keep a PAIR story's carryover
#    linear. They were prose before and drifted in every measured story, so they
#    are now code — and code that ships in the plugin gets tested here.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/pair-log.test.sh" >/dev/null 2>&1; then
    ok "pair-log invariants hold"
  else
    bad "pair-log tests failed — run scripts/pair-log.test.sh to see which invariant broke"
  fi
  if "$ROOT/scripts/pair-run.test.sh" >/dev/null 2>&1; then
    ok "pair-run loop invariants hold"
  else
    bad "pair-run tests failed — run scripts/pair-run.test.sh to see which stop condition broke"
  fi
else
  note "node not found — skipping pair-log tests"
fi

# 6. meter.mjs is the instrument the whole cost programme rests on. Its totals
#    must reproduce byte-exactly and — the load-bearing case — a transcript with a
#    field missing must DEGRADE cleanly rather than silently report zeros, which
#    would make every downstream cost claim false. Same node guard as section 5.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/meter.test.sh" >/dev/null 2>&1; then
    ok "meter invariants hold"
  else
    bad "meter tests failed — run scripts/meter.test.sh to see which invariant broke"
  fi
else
  note "node not found — skipping meter tests"
fi

# 6a. round-state.mjs decides which review round is next; a wrong read re-runs or
#     skips a round.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/round-state.test.sh" >/dev/null 2>&1; then
    ok "round-state reads review rounds from comment bodies"
  else
    bad "round-state tests failed — run scripts/round-state.test.sh to see which check broke"
  fi
else
  note "node not found — skipping round-state tests"
fi

# 6a1. config.mjs is the one reader of the project config; check, consent and review
#     lean on it, and a bad value must stop the command rather than fall back.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/config.test.sh" >/dev/null 2>&1; then
    ok "config reader, writer and defaults hold"
  else
    bad "config tests failed — run scripts/config.test.sh to see which check broke"
  fi
  if "$ROOT/scripts/wave-autopilot.test.sh" >/dev/null 2>&1; then
    ok "wave autopilot merges only what the round, CI and base allow"
  else
    bad "wave-autopilot tests failed — run scripts/wave-autopilot.test.sh to see which merge rule broke"
  fi
  if "$ROOT/scripts/debt.test.sh" >/dev/null 2>&1; then
    ok "debt store: raise, follow-up and promote land where the store says"
  else
    bad "debt tests failed — run scripts/debt.test.sh to see which check broke"
  fi
else
  note "node not found — skipping config tests"
fi

# 6a2. The round comment contract is one reference; boot-path files only point at it.
if "$ROOT/scripts/review-rounds-contract.test.sh" >/dev/null 2>&1; then
  ok "review round contract lives in reference/review-rounds.md"
else
  bad "review-rounds contract tests failed — run scripts/review-rounds-contract.test.sh"
fi

# 6a3. The steward is the only merger; its merge conditions must not drift.
if "$ROOT/scripts/steward-contract.test.sh" >/dev/null 2>&1; then
  ok "steward merge contract lives in reference/steward.md"
else
  bad "steward contract tests failed — run scripts/steward-contract.test.sh"
fi

# 6b. consent.mjs holds the team-wide telemetry answer; a regression here either
#     nags users or exports without their say-so.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/consent.test.sh" >/dev/null 2>&1; then
    ok "consent store and wiring hold"
  else
    bad "consent tests failed — run scripts/consent.test.sh to see which check broke"
  fi
else
  note "node not found — skipping consent tests"
fi

# 6b-terms. A yes covers the terms it was given under; widening PATTERNS without
#     bumping TERMS would silently extend consent.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/consent-terms.test.sh" >/dev/null 2>&1; then
    ok "consent terms versioning holds"
  else
    bad "consent terms tests failed — run scripts/consent-terms.test.sh to see which check broke"
  fi
else
  note "node not found — skipping consent terms tests"
fi

# 6a. run-report.mjs derives the report that gets exported. Its cost section
#     must be the meter record verbatim, a missing input must be null and named
#     rather than zeroed, and no field may accept an unbounded string — the
#     report is code-free by schema, so a regression here is a leak. Same node
#     guard as above.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/run-report.test.sh" >/dev/null 2>&1; then
    ok "run-report invariants hold"
  else
    bad "run-report tests failed — run scripts/run-report.test.sh to see which invariant broke"
  fi
else
  note "node not found — skipping run-report tests"
fi

# 6a-schema. The report schema is shared with the ingest Worker: it must stay
#     free of node: imports and run-report.mjs must reuse it, not copy it.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/run-report-schema.test.sh" >/dev/null 2>&1; then
    ok "run-report schema module invariants hold"
  else
    bad "run-report schema tests failed — run scripts/run-report-schema.test.sh to see which invariant broke"
  fi
else
  note "node not found — skipping run-report schema tests"
fi

# 6a-signal. The signal routine re-validates untrusted stored reports; a
#     regression here lets a poisoned report reach grouping.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/signal-scan.test.sh" >/dev/null 2>&1; then
    ok "signal-scan invariants hold"
  else
    bad "signal-scan tests failed — run scripts/signal-scan.test.sh to see which invariant broke"
  fi
else
  note "node not found — skipping signal-scan tests"
fi

# 6a-render. Issues are public; a regression here could publish a run_id or token.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/signal-render.test.sh" >/dev/null 2>&1; then
    ok "signal-render invariants hold"
  else
    bad "signal-render tests failed — run scripts/signal-render.test.sh to see which invariant broke"
  fi
else
  note "node not found — skipping signal-render tests"
fi

# 6a-sync. Issue matching runs against a stubbed gh, so a regression cannot reach the network.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/signal-sync.test.sh" >/dev/null 2>&1; then
    ok "signal-sync invariants hold"
  else
    bad "signal-sync tests failed — run scripts/signal-sync.test.sh to see which invariant broke"
  fi
else
  note "node not found — skipping signal-sync tests"
fi

# 6a-ingest. The edge handler (ingest/src/handler.mjs) under plain Node against
#     an in-memory db: validation, limits, idempotency and /register.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/ingest.test.sh" >/dev/null 2>&1 && "$ROOT/scripts/ingest-limits.test.sh" >/dev/null 2>&1 && "$ROOT/scripts/ingest-retention.test.sh" >/dev/null 2>&1; then
    ok "ingest handler tests pass"
  else
    bad "ingest handler tests failed — run scripts/ingest.test.sh, scripts/ingest-limits.test.sh and scripts/ingest-retention.test.sh"
  fi
else
  note "node not found — skipping ingest tests"
fi

# 6a-hook. run-report.sh is the UserPromptSubmit/SessionEnd hook wrapping
#     run-report.mjs: its stdout must stay empty on every path (UserPromptSubmit's
#     stdout is injected into the model's context), SessionEnd must return well
#     under its shared 1.5s budget by spawning the report build detached, and a
#     missing node or run-report.mjs must degrade to exit 0 exactly like meter.sh.
#     Run under /bin/bash explicitly — macOS's bash 3.2 is the one that matters.
if command -v node >/dev/null 2>&1; then
  if /bin/bash "$ROOT/scripts/run-report-hook.test.sh" >/dev/null 2>&1; then
    ok "run-report hook invariants hold"
  else
    bad "run-report hook tests failed — run scripts/run-report-hook.test.sh to see which invariant broke"
  fi
else
  note "node not found — skipping run-report hook tests"
fi

# 6a-export. The same hook chains report upload after the report, only on an
#     explicit share=true, and detached. Upload scripts are tracing stubs there.
if command -v node >/dev/null 2>&1; then
  if /bin/bash "$ROOT/scripts/run-report-export-hook.test.sh" >/dev/null 2>&1; then
    ok "run-report export hook invariants hold"
  else
    bad "run-report export hook tests failed — run scripts/run-report-export-hook.test.sh to see which invariant broke"
  fi
else
  note "node not found — skipping run-report export hook tests"
fi

# 6b. plan-artifacts.mjs keeps parallel sessions from colliding on backlog IDs
#     and makes a plan ship with its build branch. Same node guard as above.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/plan-artifacts.test.sh" >/dev/null 2>&1; then
    ok "plan-artifacts invariants hold"
  else
    bad "plan-artifacts tests failed — run scripts/plan-artifacts.test.sh to see which invariant broke"
  fi
else
  note "node not found — skipping plan-artifacts tests"
fi

# 6b2. ci-state.mjs decides whether /review spends a round at all; a wrong
#      classification either wastes rounds on red heads or starves green ones.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/ci-state.test.sh" >/dev/null 2>&1; then
    ok "ci-state classification holds"
  else
    bad "ci-state tests failed — run scripts/ci-state.test.sh to see which case broke"
  fi
else
  note "node not found — skipping ci-state tests"
fi

# 6c. mode-select-fields.mjs is the single source of truth for selection-field
#     enums and evidence rules; mode-select.mjs (STORY-2-3+) and the planner
#     both read it instead of hardcoding a value a second time. Same node
#     guard as above.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/mode-select-fields.test.sh" >/dev/null 2>&1; then
    ok "mode-select-fields invariants hold"
  else
    bad "mode-select-fields tests failed — run scripts/mode-select-fields.test.sh to see which invariant broke"
  fi
else
  note "node not found — skipping mode-select-fields tests"
fi

# 6d. mode-select.mjs applies hard floors first, then the versioned ARCH-2
#     rubric, so the same inputs always produce the same decision and thresholds
#     retune without a code change. A floor a retune could remove, or a decision
#     that drifts between identical runs, is the failure this guards. Same node
#     guard as above.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/mode-select.test.sh" >/dev/null 2>&1; then
    ok "mode-select invariants hold"
  else
    bad "mode-select tests failed — run scripts/mode-select.test.sh to see which invariant broke"
  fi
else
  note "node not found — skipping mode-select tests"
fi

# 6b. Decision records: the ID is the join key every later outcome hangs off, so
#     its derivation and the store's idempotency on the identity tuple are
#     contract, not detail. Same node guard as above.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/decisions.test.sh" >/dev/null 2>&1; then
    ok "decision-record invariants hold"
  else
    bad "decisions tests failed — run scripts/decisions.test.sh to see which invariant broke"
  fi
else
  note "node not found — skipping decisions tests"
fi

# 6c. Outcome events, the gh sweep and the verdict rules: a verdict is only as
#     trustworthy as its fixture, and the accounting check is the proof that
#     every decision ends in exactly one state.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/outcomes.test.sh" >/dev/null 2>&1; then
    ok "outcome events, sweep and verdict invariants hold"
  else
    bad "outcomes tests failed — run scripts/outcomes.test.sh to see which invariant broke"
  fi
else
  note "node not found — skipping outcomes tests"
fi

# 6c2. Cloud sessions block GraphQL, so shipped content may only call gh REST.
if "$ROOT/scripts/gh-rest-only.test.sh" >/dev/null 2>&1; then
  ok "gh REST-only guard flags every banned subcommand"
else
  bad "gh-rest-only tests failed — run scripts/gh-rest-only.test.sh to see which check broke"
fi
if hits=$("$ROOT/scripts/check-gh-rest-only.sh" 2>&1); then
  ok "shipped content calls gh over REST only"
else
  bad "GraphQL-backed gh subcommands in shipped content:"$'\n'"$hits"
fi

# 6d. The anonymous repo ID: a per-clone random salt, stable across worktrees,
#     with nothing identifying the repo, user or machine anywhere in it.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/repo-id.test.sh" >/dev/null 2>&1; then
    ok "repo ID is stable, per-clone and anonymous"
  else
    bad "repo-id tests failed — run scripts/repo-id.test.sh to see which invariant broke"
  fi
  if "$ROOT/scripts/export-identity.test.sh" >/dev/null 2>&1; then
    ok "export identity registers once and stores a private token"
  else
    bad "export-identity tests failed — run scripts/export-identity.test.sh to see which invariant broke"
  fi
  if "$ROOT/scripts/export-identity-more.test.sh" >/dev/null 2>&1; then
    ok "export identity cools down, converges across worktrees and stays out of the tree"
  else
    bad "export-identity-more tests failed — run scripts/export-identity-more.test.sh to see which invariant broke"
  fi
  if "$ROOT/scripts/export-revoke.test.sh" >/dev/null 2>&1 && "$ROOT/scripts/export-revoke-cli.test.sh" >/dev/null 2>&1; then
    ok "export revoke drops local state only after the server confirms"
  else
    bad "export revoke tests failed — run scripts/export-revoke.test.sh and scripts/export-revoke-cli.test.sh"
  fi
else
  note "node not found — skipping repo-id tests"
fi

# 6e. The export client: queue, backoff and kill switch, against a local stub.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/export.test.sh" >/dev/null 2>&1; then
    ok "export client queues, backs off and honours the kill switch"
  else
    bad "export tests failed — run scripts/export.test.sh to see which invariant broke"
  fi
else
  note "node not found — skipping export tests"
fi

# 6f. The export client under failure: oversize, 401, 413, backoff, kill switch
#     and a black-hole endpoint, so telemetry can never hold a session open.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/export-resilience.test.sh" >/dev/null 2>&1; then
    ok "export client survives black holes, backoff and the kill switch"
  else
    bad "export resilience tests failed — run scripts/export-resilience.test.sh to see which invariant broke"
  fi
else
  note "node not found — skipping export resilience tests"
fi

# 6g. Outcome events, decisions and settlements leave in the same payload,
#     keyed by decision_id only.
if command -v node >/dev/null 2>&1; then
  if "$ROOT/scripts/export-outcomes.test.sh" >/dev/null 2>&1; then
    ok "outcome events export in the same payload, keyed by decision_id only"
  else
    bad "export outcomes tests failed — run scripts/export-outcomes.test.sh to see which invariant broke"
  fi
else
  note "node not found — skipping export outcomes tests"
fi

# 6b. /review always states the reviewer's model rather than inheriting one.
if "$ROOT/scripts/review-model.test.sh" >/dev/null 2>&1; then
  ok "reviewer spawn always states a model"
else
  bad "review-model tests failed — run scripts/review-model.test.sh to see which check broke"
fi

# 6c. The brief Issue template and its parser must agree, or every Issue filed
#     from the template is refused.
if "$ROOT/scripts/brief-issue.test.sh" >/dev/null 2>&1; then
  ok "brief Issue template parses and the parser holds"
else
  bad "brief-issue tests failed — run scripts/brief-issue.test.sh to see which check broke"
fi

# 6d. Wave selection is pure on a payload; a drifting rule would silently
#     re-pick different briefs for the same board.
if bash "$ROOT/scripts/wave-select.test.sh" >/dev/null 2>&1; then
  ok "wave selection rules hold"
else
  bad "wave-select tests failed — run scripts/wave-select.test.sh to see which check broke"
fi

if bash "$ROOT/scripts/wave-select-report.test.sh" >/dev/null 2>&1; then
  ok "wave exhaustion report holds"
else
  bad "wave-select-report tests failed — run scripts/wave-select-report.test.sh to see which check broke"
fi

if bash "$ROOT/scripts/wave-board.test.sh" >/dev/null 2>&1; then
  ok "wave board protocol holds"
else
  bad "wave-board tests failed — run scripts/wave-board.test.sh to see which check broke"
fi

if bash "$ROOT/scripts/wave-lock.test.sh" >/dev/null 2>&1; then
  ok "wave phase lock rules hold"
else
  bad "wave-lock tests failed — run scripts/wave-lock.test.sh to see which check broke"
fi

if bash "$ROOT/scripts/wave-classify.test.sh" >/dev/null 2>&1; then
  ok "wave phase classifier rules hold"
else
  bad "wave-classify tests failed — run scripts/wave-classify.test.sh to see which check broke"
fi

if bash "$ROOT/scripts/wave-wait.test.sh" >/dev/null 2>&1; then
  ok "wave wait release rules hold"
else
  bad "wave-wait tests failed — run scripts/wave-wait.test.sh to see which check broke"
fi

if bash "$ROOT/scripts/wave-tick.test.sh" >/dev/null 2>&1; then
  ok "wave tick rules hold"
else
  bad "wave-tick tests failed — run scripts/wave-tick.test.sh to see which check broke"
fi

# 7. The agent boot path is a cost surface: a byte added to coder.md is paid ~40
#    times on a PAIR story. The budget is ratchet-only — a file over its cap, or a
#    cap raised above origin/main, fails. reference/*.md is exempt by design.
if command -v node >/dev/null 2>&1; then
  if node "$ROOT/scripts/size-budget.mjs" >/dev/null 2>&1; then
    ok "size budget holds"
  else
    bad "size budget exceeded — run node scripts/size-budget.mjs to see which file grew"
  fi
else
  note "node not found — skipping size budget"
fi

# 8. An oversized epic must not reach a PR. Only epics added or changed on this
#    branch are checked (plus uncommitted ones, so a local run catches them
#    before commit); the legacy epics predate the caps and are grandfathered.
GRANDFATHERED_EPICS="EPIC-1 EPIC-2 EPIC-3 EPIC-7"
if command -v node >/dev/null 2>&1; then
  BASE_REF=""
  for r in origin/main main; do
    if git -C "$ROOT" rev-parse --verify -q "$r" >/dev/null; then BASE_REF=$r; break; fi
  done
  MERGE_BASE=""
  [ -n "$BASE_REF" ] && MERGE_BASE=$(git -C "$ROOT" merge-base "$BASE_REF" HEAD 2>/dev/null || true)
  if [ -z "$MERGE_BASE" ]; then
    note "no base ref to diff against — skipping epic size check"
  else
    EPIC_FILES=$( { git -C "$ROOT" diff --name-only "$MERGE_BASE" HEAD -- backlog
                    git -C "$ROOT" diff --name-only HEAD -- backlog
                    git -C "$ROOT" ls-files --others --exclude-standard -- backlog
                  } | grep -E '^backlog/EPIC-[0-9]+\.md$' | sort -u || true)
    checked=0
    for f in $EPIC_FILES; do
      [ -f "$ROOT/$f" ] || continue
      epic=$(basename "$f" .md)
      case " $GRANDFATHERED_EPICS " in *" $epic "*) continue ;; esac
      checked=$((checked + 1))
      if out=$(cd "$ROOT" && node plugins/agentic-sdlc/scripts/plan-artifacts.mjs check "$epic" 2>&1); then
        ok "$epic passes plan-artifacts check"
      else
        bad "$epic fails plan-artifacts check"
        printf '%s\n' "$out" | sed 's/^/    /' >&2
      fi
    done
    [ "$checked" -gt 0 ] || note "no non-grandfathered epics changed — epic check skipped"
  fi
else
  note "node not found — skipping epic check"
fi

[ "$fail" -eq 0 ] || { printf '\npreflight failed\n' >&2; exit 1; }
printf '\npreflight passed — push, then let the release PR do the rest\n'
