# Wave orchestration

A **wave** is a set of briefs that are safe to build at the same time: none
depends on another, none conflicts with another, and every dependency has
already merged. One wave is active at a time. The orchestrator never writes
code, plans, reviews or fixes. It reads state, sets labels and posts the board.
The phase workers do the work, each in its own session (`/agentic-sdlc:phase`,
the review routine, the revise routine; prompts in the plugin's
`routines/`, installed by `/agentic-sdlc:routines install`).

**GitHub is the only state.** Nothing is kept in this session or on disk. Work
out every fact again on every run. Repo: the one `origin` points at, base `<base>`.
In a cloud session use `gh api` (REST). GraphQL is blocked there.

## Repo facts

Everything project-specific comes from `.claude/agentic-sdlc.json`, read with
`node ${CLAUDE_PLUGIN_ROOT}/scripts/config.mjs get <key>`. Read each one once
per run. In this file:

| Placeholder | Key | Default |
|---|---|---|
| `<base>` | `wave.base` (the integration branch every brief PR targets) | `main` |
| `<test paths>` | `wave.test_paths` (globs; a PR touching one needs the test gatekeeper) | `tests/`, `test/`, `**/e2e/`, `**/__tests__/`, `**/*.test.*`, `**/*.spec.*` |
| `<install>` | `wave.install` (run before the gate; `null`: skip) | none |
| `<gate>` | `wave.gate` — the **full** pre-PR gate (never a changed-only subset); `null`: the pre-PR line in the project's agent instructions | none |
| `<budget>` | `wave.budget_units` | `32` |
| `<ops label>` | `wave.ops_label` (`null`: no such label) | `type:ops` |
| `<human-critical extras>` | `wave.human_critical` (appended to the list in "Human-critical") | none |

"The project's agent instructions" means its `AGENTS.md` and/or `CLAUDE.md`.

## Conventions

**Never a brief.** An Issue labelled `<ops label>` closes on recorded evidence, never on a PR, so it is never a brief (skip this rule when `wave.ops_label` is `null`): every validation here (`start` 1b and Pool, `start --briefs`, `plan --briefs`, `tick` 1b, `resume <n>`) refuses it and names the label.

**Brief Issue.** One open Issue per brief, labelled `brief` and one
`priority:P0..P3`. Its body opens with these lines, which you parse:

```
Lane: fast | standard
Depends on: #a #b        (or "—")
Conflicts with: #c #d    (or "—")   ← shares hot files; never in flight together
Effort: <n>              (optional exact unit count; see Wave budget)
```

**The Issue body is the brief.** Everything after the header lines (Problem,
Outcome, Success metric, Scope — in/out, Technical context, Open questions) is
the brief text. A brief Issue is valid with the header lines plus a body with
at least a `## Problem` heading and a `## Scope` heading (e.g.
`## Scope — in`). Anything else is refused at `start`, `start --briefs` and
`plan --briefs`, naming what's missing (the "valid brief" check in each).

Only a bare `#n` outside parentheses in a `Depends on` or `Conflicts with` line
counts as a real reference — a parenthetical aside such as `(#12 for stale
semantics)` is commentary, not a dependency or conflict.

**Plan id = Issue number.** The plan is `backlog/EPIC-<issue>.md` (standard) or
`backlog/FAST-<issue>.md` (fast). The branch is `feat/EPIC-<issue>` or
`feat/FAST-<issue>`. A brief planned before this convention keeps its old id;
find it by grepping `backlog/` on `origin/<base>` and open `feat/*` branches
for `#<issue>`.

**Wave budget.** A wave holds at most this much work, counted in the units
the brief writer uses (`templates/brief.md`, "Effort"):

```
WAVE_BUDGET_UNITS = <budget>  # wave.budget_units; 32 = 8 L. A triage routine reads the same key
```

A brief's units come from its `effort:*` label: **S = 1, M = 2, L = 4**. Only
an exact unit count in the `Effort:` line (`Effort: 3`) replaces the label; S, M, L
words there do not. The count exists because the brief writer files a 3-unit brief as `effort:L`. No `effort:*` label
counts as **L (4)**, so a missing label never sneaks work in.
**XL** is never selected automatically: name it as "split this brief" in
`status` and the "Cannot continue" report. Where an operator's bucket still
contains one, it counts as **8** units and always triggers the over-budget
warning. A wave's units are the sum over
every brief carrying `wave:<N>` or `wave:planned:<N>`. The budget is enforced
by automatic selection (`start` step 4), by `tick` 1b when it adds a released
brief to the active wave, and by a triage routine (where the project has one)
when it fills planned buckets (a person's own override first, then
`WAVE_BUDGET_UNITS`). An operator's own bucket (`start --briefs`,
`plan`) and `resume <n>` may go over it with a warning, because a person's
choice wins.

**Feature epic.** An Issue labelled `type:epic` that groups briefs by what they
build. It is the brief's sub-issue parent (set by the brief writer). A wave epic is
labelled `wave`, only lists its briefs in a checklist and parents nothing, so a
brief keeps its one GitHub parent (its feature epic).

**Wave epic.** An Issue titled `Wave <N>: <one-line theme>`, labelled `wave` and
`wave:active` while open. Its body lists the briefs (`- [ ] #n title`). It
holds one board comment whose body starts with `<!-- wave-board -->`, which is
always edited in place.

**Labels on a brief in a wave:** `wave:<N>` plus exactly one phase label:

| Label | Meaning | Who acts next |
|---|---|---|
| `phase:plan` | no plan yet | plan worker |
| `phase:build` | plan committed, no PR | build worker |
| `phase:ci` | PR open, CI running or not yet reviewed | review routine (waits for green CI) |
| `phase:revise` | latest round is REQUEST_CHANGES or its `gatekeeper:` line is FAIL, or CI is red | revise routine |
| `phase:awaiting-merge` | APPROVE on the head sha, `gatekeeper:` PASS or n/a, CI green | a human merges, or the steward (see "Merging") |
| `phase:blocked` | needs a human: a **human-critical** decision (see "Human-critical"), round cap (only when `review.past_cap` is `defer`, the default), repeated crash, approved without the test gatekeeper on a PR touching tests. Every other "needs a human" takes the recommended option and is logged instead (see "Decisions"). Or needs only time: the build worker's `wave-wait` marker says an agent can do the next story, but not yet (`wave-phase.md` 3b). Transient: the next `tick` defers the brief (see "Deferral") | `tick` |
| `phase:done` | Issue closed (its closing PR merged) | — |

**Deferred brief.** Carries `wave:deferred` and **no** `wave:<N>`, phase or
`wave:queued` label. It is off the wave, so the wave can close without it, and
it is never in the `start` pool until it is resumed. It also carries
`decision:needed` while it waits on an architecture decision. Its reason, its
dependents and its open PR live in the **ledger**.

**Ledger.** One open Issue titled `Wave deferred ledger`, labelled
`wave:ledger`. Create it the first time something is deferred. It holds one
comment starting `<!-- wave-ledger -->`, always edited in place:

```
<!-- wave-ledger -->
## Deferred — updated <ISO>
| Brief | Kind | Why | Needs | Dependents | PR | Since |
```

The ledger Issue also holds two more in-place comments: the **auto-decision
log** and the `<!-- wave-checkin -->` comment (see "Blocked check-in"). Only the tick writes it (`tick` step 3c), newest first, keeping the last 50 rows:

```
<!-- wave-decisions -->
## Auto-decisions — updated <ISO>
| When | Brief | PR | Question | Chose | Why not human-critical | Link |
```

Kind = `decision` · `failure` (round cap / two failed attempts) · `human`
(merged-without-closing, test-gate, dependency closed not completed) ·
`dependent` (deferred only because it depends on a deferred brief) · `wait`
(an agent can do the rest, but not before a date or an outside event; the
build worker's `wave-wait` marker). Needs = the
one concrete thing that unblocks it; for `wait`, `until <date>` plus
`after <ref>` when the marker names one. A resolved row is deleted, not struck out.

A brief in a custom wave (`start --briefs`) whose dependencies have not merged
carries `wave:<N>` and `wave:queued` and **no phase label**. No worker acts on it
until `tick` releases it (`tick` step 2.0).

**Planned wave.** A brief reserved for a future wave carries
`wave:planned:<N>` and nothing else from this protocol — no `wave:<n>`, no phase
label. Only `plan` adds it. N orders the planned buckets: `start` opens the
lowest one first (`start` step 1b). It is never a `wave:<n>` label, so it
doesn't count toward "highest existing `wave:<n>`" and no worker acts on it.
The wave actually opened still gets N = highest existing `wave:<n>` + 1, which
can differ from the planned number if a custom wave ran in between.

**Run lock.** A worker that starts a phase posts a comment starting
`<!-- wave-run phase=<p> run=<id> started=<ISO-8601> -->`. If two workers
race, the comment with the lowest id wins. The loser deletes its comment, and
only the winner adds `phase-running` (`reference/wave-phase.md` §1). When it exits, the
winner appends `ended=<ISO-8601> result=<ok|failed>` to its marker and removes
`phase-running`.

**Start claim.** A run holds at most one start marker; a hand-off between `start` and a custom wave reuses it, never posts a second. `start` (plain and custom) has the same race, so it claims
before it selects or creates. It posts `<!-- wave-start run=<id> started=<ISO-8601> -->`
on the ledger Issue (Conventions, "Wave deferred ledger") as a separate comment,
never the ledger's own in-place comment. `<id>` comes from `openssl rand -hex 4`,
as in `reference/wave-phase.md` §1; your own marker is the one carrying your `run=`. If the
ledger does not exist yet, create it, then re-list `wave:ledger` Issues and use
the lowest-numbered one (close any other as a duplicate) before claiming. After
about 5s re-read **all** ledger comments (paginated). A claim is **live** while it
has no `ended=` and is younger than 10 minutes, whatever wave number it will open;
a marker past that age never blocks. If a live claim has a lower comment id than
yours (tie-break: earliest `created_at`), another start is running: delete your
marker and STOP, writing nothing else. After winning, re-run the `start` step 1
gate: any open `wave:active` Issue means delete your marker and STOP.

Immediately after creating the wave epic, and before any brief relabel,
planned-label removal or paused-epic close, list open `wave:active` epics. If
more than one exists, the lowest Issue number wins; a loser closes only its own
epic as not planned ("duplicate of #x") and has no labels to undo.

On **every** exit path, including each STOP after the claim is taken, append
`ended=<ISO-8601> result=<ok|lost|failed|none>` to your marker: `ok` for the
winner that opened a wave, `lost` for a run that created an epic and lost the
re-check, `failed` for a crash or error, `none` for a STOP with nothing opened
("Cannot continue", "Backlog exhausted", "Only deferred briefs remain", a
conflict or validation STOP, a gate STOP). A loser that never created an epic
deletes its marker instead, so it leaves nothing behind. The wave number N is
only for the record: note it as `N=<n>` on the `ended=` line.

A lock is **fresh** while its marker has no `ended=` and is younger than 1h
(plan) or 4h (build). Age alone decides this. A marker past that age is never
fresh, whether or not the tick has closed it as stale. Only a fresh lock is
live and blocks a worker.

A lock is **stale** when three things hold. It is the latest `wave-run` marker
for the phase label the Issue carries now. It has no `ended=`. It is older
than 1h (plan) or 4h (build). To clear a stale lock, the tick edits that
marker in place to append `ended=<ISO-8601> result=stale`, and removes
`phase-running`. That way each stale lock is counted exactly once.

**Failed attempts** for a phase = the number of `wave-run` markers for that
phase with `result=failed` or `result=stale`. Two of them set `phase:blocked`.

Create any missing label before using it.

## `status`

Print the board (format under `tick` step 5) for the active wave, or "no active
wave" plus the candidates `start` would pick. Also name any open `wave:paused`
epic (its number and theme), since only `start --briefs` retires it. Then list
each planned bucket, lowest first: its number, its briefs, their open
`Depends on` Issues and `<used>/<budget> units`. Show the active wave's units
too, and list any open XL brief as "split this brief". When a planned
bucket exists, it is what `start` would pick, not the automatic candidates.
If more than one open `wave:active` epic exists, print an ERROR naming each one (a start-claim failure; the lowest Issue number is the keeper). Change nothing. End with a "Deferred" line: the ledger Issue and the count by
kind (see `deferred`).

## `start`

`start --briefs <n>,<n>,…` opens a **custom wave** from exactly those brief
Issues, in the order given (see "Custom wave" below). Plain `start` selects
automatically, as follows.

1. **Gate.** If any open Issue has label `wave:active`, print "Wave <N> is
   still active" with its board and STOP. Never open a second wave. If none
   is active but an open Issue has label `wave:paused`, print "Wave <N>
   paused" and STOP instead of selecting — only `start --briefs` replaces or
   retires a paused wave.
1a. **Claim.** Take the start claim now (Conventions, "Start claim"), before any
   deferral or selection, so it holds through 1b, 1c and steps 2-5. Every STOP
   below ends the claim (`ended=<ISO> result=none`).
1b. **Planned bucket.** If any open brief carries a `wave:planned:<k>` label,
   take the lowest k and open exactly those briefs instead of selecting —
   no priority sort, no topping up with other eligible briefs. Run it as a
   custom wave (below), entering it at step 2: the 1a claim is already held
   and the gate has passed, so do not take a second claim. Briefs go in
   Issue-number order, with two differences:
   - A brief with a real `Depends on` Issue that is open and outside the
     bucket never stops the wave (a dependency deferred out of the last wave
     does this). Defer it on that basis (see "Deferral", Kind=`dependent`,
     Why = `waiting on #d`): remove its `wave:planned:<k>`, add
     `wave:deferred`, add its ledger row, and open the rest. A dependency
     inside the bucket is held as `wave:queued`, as in any custom wave. If
     every brief is deferred, keep the ledger rows, notify "Planned wave <k>
     deferred: <what each brief waits on>", and go back to 1b for the
     next-lowest planned bucket. Continue with step 2 only when no planned
     bucket is left.
   - A brief carrying `wave:deferred` is skipped, not opened: remove its
     `wave:planned:<k>` and name its ledger row in the notification. Only the
     ledger's `Needs` returns it (Deferral §5).
   - When the wave opens, remove `wave:planned:<k>` from every brief in it.

   A conflict inside the bucket still STOPs, as in a custom wave. Notify it:
   the plan needs fixing. With no planned bucket, continue with step 2.
1c. **Reconcile and release.** Before building the pool, run the ledger
   reconcile (Deferral §5). Then release every `Kind=dependent` brief whose
   real `Depends on` Issues are all CLOSED as completed ("Deferral" §6), every
   `Kind=wait` brief whose wait is over (§6), and every `decision:needed`
   brief with an answer (`tick` 1b), into the pool. Each
   then counts as an ordinary pool brief.
2. **Pool.** Every open Issue labelled `brief` and not `wave:deferred`. An open Issue that still
   carries `phase:done` is stale: drop that label and its old `wave:<n>`, and
   treat it like any other brief. Drop every pool Issue that is not a valid
   brief (Conventions: header lines plus a body with a
   `## Problem` heading and a `## Scope` heading, e.g. `## Scope — in`) and
   name each one, with what's missing, in the notification and the report; the
   automatic pool never stops for it.
3. **Eligible.** Keep a brief only if every `Depends on` Issue is CLOSED as
   completed (its PR merged). An open PR on a dependency is not enough: every
   brief in an automatic wave can start on day one. Drop XL briefs (see
   "Wave budget").
4. **Select.** The aim is the most high-priority work running at the same
   time, inside the budget. Sort eligible briefs by:
   1. priority (P0 first) — all P0s are tried before any P1, and so on;
   2. how many open briefs depend on it, directly or through a chain (more
      first) — clearing these widens the next wave;
   3. units (smaller first) — more briefs fit, so more agents run at once
      and no single brief holds the wave open;
   4. Issue number.

   Walk the list with `remaining = WAVE_BUDGET_UNITS`. Add a brief when it
   neither appears in nor lists the `Conflicts with` of a brief already
   selected, and its units ≤ `remaining`; then subtract its units. A brief
   that doesn't fit is **skipped, not a stop**: keep walking, so a smaller
   brief further down can fill the gap. Stop when `remaining` is 0 or the list
   ends. A skipped brief keeps its place in the order for the next wave.
5. **Nothing selected?**
   - Pool empty and no open brief carries `wave:deferred` → "Backlog
     exhausted: every brief has merged." Notify and STOP.
   - Pool empty but deferred briefs remain → "Only deferred briefs remain (see
     ledger #L)." Notify and STOP. When only `Kind=wait` rows remain, the wave
     is not blocked: say so in the status line with the earliest `until`.
   - Otherwise → "Cannot continue." List each remaining brief and what blocks it
     (unmerged dependency, a PR awaiting merge, conflict, XL needing a split).
     Notify and STOP.
6. **Open the wave.** The claim from step 1a is already held. N = highest existing
   `wave:<n>` + 1. Create the wave epic (labels `wave`, `wave:active`), then run the
   claim's re-check at once: list open `wave:active` epics and, if more than one
   exists and yours is not the lowest Issue number, close yours as a duplicate,
   mark the claim `ended=<ISO> result=lost` and STOP. Only after the re-check, for
   each selected brief add `wave:<N>` and its starting phase from the phase rules
   in `tick` step 2. A brief that already has a plan starts at `phase:build`, and
   one with an open PR starts where that PR is. Mark the claim
   `ended=<ISO> result=ok N=<N>`.
7. Post the board, then notify: "Wave <N> started: <count> briefs,
   <used>/<budget> units".

## Custom wave (`start --briefs <n>,<n>,…`)

For when the operator wants a specific bucket run instead of the automatic
selection. Everything else (labels, board, `tick`, close) works as in a normal
wave.

1. **Gate.** Same as `start` step 1: a `wave:active` Issue stops it. To replace
   the active wave, `pause` it first. Then take the start claim (Conventions,
   "Start claim"), unless you arrived from `start` 1b, which already holds it,
   before validating or deferring anything; every STOP below ends
   it (`ended=<ISO> result=none`).
2. **Validate.** Every listed Issue must be open and labelled `brief`. Report
   any that aren't and STOP. Each must also be a valid brief (Conventions:
   header lines plus a body with a `## Problem` heading and
   a `## Scope` heading, e.g. `## Scope — in`); STOP naming what's missing.
   Skip priority sorting: the operator chose the
   bucket. A chosen brief carrying `wave:deferred` is refused: name its ledger
   row and STOP (`resume <n>` returns it). For each chosen brief, every real `Depends on` Issue (Conventions)
   must be CLOSED as completed or itself one of the chosen Issues; if any is
   open and outside the bucket, defer that brief (Kind=`dependent`, Why =
   `waiting on #d`, see "Deferral") and open the wave with the rest instead of
   stopping. Stop only if every chosen brief is deferred. A dependency closed
   as anything but completed is `Kind=human`. Do not skip the
   `Conflicts with` walk: if any two chosen briefs conflict (one appears in,
   or lists, the other's `Conflicts with` — the same one-directional check as
   `start` step 4), STOP and name the pair. The operator adds a `Depends on`
   between them to order them — step 4 below then queues the later one — and
   reruns. If the chosen briefs sum to more than `WAVE_BUDGET_UNITS`, open the
   wave anyway and put "over budget: <used>/<budget> units" in the epic body
   and the notification — the operator chose the bucket.
3. **Open the wave** as in `start` step 6 (the claim is already held): create the
   epic listing the briefs in the given order, then run the duplicate re-check
   immediately. Only after the re-check: a brief that is in another wave loses
   that `wave:<n>` label, and one in a planned bucket loses its
   `wave:planned:<k>` label. If an open `wave:paused` epic exists, close it as not
   planned with a comment linking to this wave — that is what retires a paused
   wave. A loser does none of this.
4. **Hold unmet dependencies.** First strip every `phase:*` label a brief
   already carries — one kept across `pause`, or picked for a new bucket,
   may still carry a stale `phase:done` or `phase:blocked` from before
   (mirroring `start` step 2's stripping of stale `phase:done`). A brief
   whose every `Depends on` Issue is CLOSED as completed then gets its
   starting phase. Any other brief gets `wave:queued` and no phase label —
   never both. A dependency that is itself in this bucket counts as unmet
   until it closes. Say in the wave epic body which brief each queued one waits
   on.
5. Post the board (queued briefs show phase `queued`) and notify.

## `plan --wave <N> --briefs <n>,<n>,…`

Reserves exactly these briefs for a future wave, so that when the wave before
it closes, `tick` → `start` opens this set and nothing else. It only writes
`wave:planned:<N>` labels; it never opens a wave or adds a phase label.

1. **Validate.** STOP and report on the first failure:
   - N is greater than the highest existing `wave:<n>`.
   - Every listed Issue is a valid brief (Conventions: header lines plus a
     body with a `## Problem` heading and a `## Scope`
     heading, e.g. `## Scope — in`); name what's missing.
   - Every listed Issue is open and labelled `brief`, and carries no
     `wave:<n>` label (it isn't in the active or a paused wave) and no
     `wave:deferred` label (name its ledger row; `resume <n>` returns it).
   - No two listed briefs conflict (the `Conflicts with` walk of `start`
     step 4).
   - Every real `Depends on` Issue of each brief is CLOSED as completed, in
     the active wave, in a planned bucket numbered below N, or in this list.
     A dependency inside this list is held as `wave:queued` when the wave
     opens. Anything else would stall the bucket: name it.

   Going over `WAVE_BUDGET_UNITS` is not a failure: write the labels and print
   "Wave <N> over budget: <used>/<budget> units". A triage routine reserves
   pinned buckets through this command, and a pin may overflow.
2. **Write labels.** A listed brief already in another planned bucket moves:
   remove its old `wave:planned:<k>`. Add `wave:planned:<N>` to each listed
   brief. If bucket N already existed, remove `wave:planned:<N>` from any
   brief not in this list — rerunning `plan` for a bucket replaces it.
3. Print the planned buckets as `status` does.

`plan --wave <N> --clear` removes `wave:planned:<N>` from every brief; they
return to the pool.

## `pause`

`pause` takes the active wave out of play without losing anything. Use it before
opening a custom wave in its place.

1. Refuse while any brief carries a fresh `phase-running` lock, or has an open
   PR: say which, and STOP. The operator finishes or abandons that work first.
2. Remove `wave:active` from the wave epic and add `wave:paused`.
3. On every brief in the wave that is still open: remove `wave:<N>`, its phase
   label and `wave:queued`. It returns to the pool. The operator may name
   briefs to keep in the next wave instead; leave those for `start --briefs`
   to relabel.
4. Comment on the epic listing where each brief went. Leave the epic open.

## `tick`

1. Find the active wave: the lowest-numbered open `wave:active` epic; report any
   others as an ERROR, as `status` does, and act only on the keeper. If none, but an open Issue carries
   `wave:paused`, report "Wave <N> paused" and STOP — only `start --briefs`
   may replace or retire it; auto-running `start` here would race the
   operator. Otherwise, with no active and no paused wave, run `start`. If it
   opened a wave, or STOPped with "Backlog exhausted", clear any open
   check-in (see "Blocked check-in") and STOP. If it STOPped with "Cannot
   continue", "Only deferred briefs remain" (unless only `Kind=wait` rows
   remain: clear any open check-in instead) or a conflict in a planned bucket
   ("the plan needs fixing"), run the check-in, then STOP. That list is
   exhaustive: any other STOP (a lost start claim, the step-1 gate re-check
   after winning the claim, the `result=lost` duplicate re-check in step 6,
   custom-wave validation) means another run is opening a wave, and does neither
   a check-in nor a clear. The `wave:paused` STOP above clears any open
   check-in ("paused by the operator") and sends nothing.
1b. **Resume deferred briefs.** First run the ledger reconcile (Deferral §5).
   Then every `Kind=dependent` ledger row whose brief's real `Depends on`
   Issues are all CLOSED as completed: remove `wave:deferred`, drop the row, add
   `wave:<N>` and let step 2 give it its phase. Every `Kind=wait` row whose
   wait is over (Deferral §6) is released the same way, but set `phase:build`
   on it yourself, so the build worker re-checks its precondition before it
   codes. Before adding `wave:<N>` to any
   released or resumed brief, run the one-directional `Conflicts with` check
   (`start` step 4) against the open briefs in this wave, and check that its
   units fit in `WAVE_BUDGET_UNITS` minus the wave's current units; on a
   conflict or a miss, leave it in the pool (no `wave:<N>`, no
   `wave:deferred`) instead. The same two checks gate a brief released by an
   answered decision below. Then, for each open
   `decision:needed` brief, find
   its latest `<!-- wave-decision -->` comment and any later comment starting
   `/decide` from a user with `author_association` OWNER, MEMBER or
   COLLABORATOR (see "Decisions"). If there is one: post
   `<!-- wave-decided -->` quoting the choice, remove `decision:needed`,
   `wave:deferred` and, from its open PR, the `wave:hold` the tick placed (only
   when a `<!-- wave-hold auto pr=<p> -->` comment exists there; a hold a person
   added by hand stays), lift a `needs-human` raised for the same question on
   the brief or that PR (see "Lifting `needs-human`"), add `wave:<N>` (the
   active wave) and let step 2 give it its phase, and drop its ledger row. Dependents deferred only because of it
   (`Kind=dependent`) are released the same way once their last blocker is
   gone. `/agentic-sdlc:wave resume <n>` posts a supplied answer as a `/decide` comment, so
   it is read the same way.

2. **Work out each brief's phase**, first match wins:
   0. Issue open and labelled `wave:queued`: a real `Depends on` Issue
      (Conventions) that is still open leaves it untouched (no phase label,
      board phase `queued`, waiting on that Issue). A real `Depends on` Issue
      that is closed as anything
      other than completed (e.g. "closed as not planned", "closed as
      duplicate") escalates it instead: remove `wave:queued`, set
      `phase:blocked`, record "dependency #d closed as <reason>" as what it's
      waiting on, and notify once (skip renotifying if already blocked for
      that dependency). Only once every real `Depends on` Issue is CLOSED as
      completed does it release: remove `wave:queued` and continue with
      2.1–2.6, which sets its starting phase and so dispatches its worker.
   1. Issue CLOSED → `phase:done`, and remove `wave:queued` if still present
      (the brief's Issue can close directly while queued). Only a closed
      Issue is done.
   2. Issue open, and a merged PR has `Closes #<issue>` (or `Fixes`/`Resolves`)
      whose `merged_at` is later than the Issue's latest `reopened` event (list
      events via `GET /repos/{owner}/{repo}/issues/<n>/events`; no
      `reopened` event in the list means any such merged PR counts): close the
      Issue as completed, with the comment
      `🛬 Landed on <base> via PR #<pr> (commit <short sha>)`, then `phase:done`.
      GitHub normally closes it on merge. This catches the times it doesn't.
      If no qualifying PR postdates the reopen, fall through to 2.3–2.6 — a
      human reopened this Issue for more work, so don't re-close it.
   3. Issue open, 2.2 didn't match (the brief's branch has a merged PR whose
      body only says `Part of #<issue>`, or has neither `Closes`/`Fixes`/
      `Resolves` nor `Part of`, or has `Closes` but its `merged_at` predates
      the Issue's latest `reopened` event), no PR is open, and no `labeled
      phase:build` timeline event on the Issue is newer than this step's own
      `<!-- wave-partof pr=<p> -->` comment (a human relabel clears the block
      until a new PR exists): the brief is not finished. Post one comment —
      starting `<!-- wave-partof pr=<p> -->` — listing what that PR says is
      left (or, if its body has no `Part of` either, noting it merged with no
      closing keyword, or that it predates a reopen). Skip posting if a
      comment with that marker already exists on the Issue. Then take the
      recommended path (see "Decisions"): when what is left is work an agent
      can do in the repo, set `phase:build` and post a `<!-- wave-decided auto -->`
      comment ("more agent work: <what is left>"). That holds even when the
      work has to wait for a date, a data window or a release: the build
      worker judges whether it can start, and if it can't, it posts a
      `wave-wait` marker and sets `phase:blocked` (`wave-phase.md` 3b), which
      the next tick defers as Kind=`wait`. The relabel is newer than
      the marker, so this step doesn't match again. When everything left is
      human-critical (operator steps outside the repo, a production step,
      spend; see "Human-critical"), set `phase:blocked` and notify "Brief #n
      needs a human: <the steps>". A human then closes the Issue, or relabels
      `phase:build` if a defect shows. Never `phase:done`.
   4. Open PR whose head is the brief's branch, or whose body has `Closes #<issue>`:
      - A `/decide <other>` from a writer newer than the brief's latest
        `wave-decided auto` comment and with no `<!-- wave-override-held
        pr=<p> decide=<comment id> -->` marker on the PR for that comment
        (Decisions → Overriding): add `wave:hold` to the PR if absent, post that
        marker (so the operator's later removal of the hold sticks) and notify "#n auto-decision overridden — implement it
        (REQUEST_CHANGES round or fresh `phase:build`), then remove `wave:hold`".
        Keep the phase the rules below give. This comes first so an APPROVE
        round cannot merge the old choice.
      - Read the PR's reviews (`pulls/<n>/reviews`) AND comments
        (`issues/<n>/comments`) for the highest `## Review — round <k>` and its
        `verdict:`, `reviewed sha:` and `gatekeeper:` lines; a round can live in
        either. GitHub may have stored the review as COMMENTED, so read the
        verdict from the body. Also check for a matching `## Response — round <k>`.
      - Check runs on the head sha: keep only the **newest run of each workflow
        + check name** (highest `id`; workflows reuse job names, so a newer
        skipped run from another workflow must not hide a failure). GitHub keeps every run, and checks like
        `Release note` re-run on the same sha when the PR body is edited, so a
        stale failure sits next to a newer success; counting it makes a fixed
        PR look red forever. Of those newest runs: **green** = all completed with
        none failed, cancelled or timed out (skipped and neutral are fine);
        **red** = any failed; **pending** otherwise. The review and revise
        routines use this same definition.
      - CI red → `phase:revise`. If there is no `<!-- wave-ci sha=<head> -->`
        comment yet, post one. It starts `## CI failed — <short sha>` and lists the
        failing checks with their log URLs. The revise routine treats it as
        actionable.
      - k ≥ `review.round_cap` and (the round-k verdict is not APPROVE, or its
        `gatekeeper:` line is FAIL) → `phase:blocked`, notify. Only when
        `review.past_cap` is `defer` (the default). With `handoff`, the cap
        changes no phase: the PR stays on the wave, is not deferred or held,
        and the rules below give its phase as for any round. The review and
        revise routines still refuse past the cap, so the project's hand-off
        owner (a project chat or coordinator) drives review and revise from
        there to APPROVE, and an APPROVE from any round reaches
        `phase:awaiting-merge` as usual. Mark the board row's Waiting on as
        `handoff (round <k>)`.
      - Round k is REQUEST_CHANGES, or its `gatekeeper:` line is FAIL, with no
        Response → `phase:revise`. The test gatekeeper gates approval, so a
        FAIL wins over an APPROVE verdict.
      - Round k is REQUEST_CHANGES with a Response that marks any finding
        BLOCKED → the tick settles it (see "Decisions"). Take each BLOCKED
        finding F<j> that has no `<!-- wave-decided auto pr=<p> finding=F<j> -->`
        comment on the PR yet. If the finding is not human-critical, and the
        finding or the Response names a recommended option (or the finding
        gives one concrete fix), post that comment on the PR, beginning
        `## Decision — round <k> F<j>` (the revise routine prompt,
        the plugin's `routines/wave-revise-prompt.md`, feeds it to the coder): "Binding for the next revise round:
        <the option>. Auto-decided (recommended); a human may override with
        `/decide`." Then set `phase:revise`. Three cases go to `phase:blocked`
        instead, with the notification "PR #p round k needs a human: <the
        findings>": the finding is human-critical; it names no option; or it
        already has an auto-decision and a later Response still marks it
        BLOCKED. That last rule stops an auto-decision from looping.
      - Round k is REQUEST_CHANGES with a Response and no finding BLOCKED →
        `phase:ci`: the review routine re-reviews, even when the head sha is
        unchanged (a Response that only DISPUTED findings or fixed the PR body
        pushes nothing).
      - Round k is APPROVE on the head sha, its `gatekeeper:` line is PASS or
        n/a, and CI green → `phase:awaiting-merge`.
      - Round k is APPROVE on the head sha but has no `gatekeeper:` line (a
        review from before the gate): `phase:awaiting-merge` only if the PR's
        diff against `<base>` touches nothing matching `<test paths>`
        and CI green. CI pending → `phase:ci`. Touches tests → `phase:blocked`,
        notify "approved without the test gatekeeper — run the project's test gatekeeper (`wave.pr.test_gatekeeper`),
        then merge, or push a commit so a fresh review round runs with the gate".
        This block doesn't clear on its own: round k never gains a
        `gatekeeper:` line, so removing the label alone re-blocks on the next tick.
      - Otherwise → `phase:ci`.
   5. A plan exists (on `origin/<base>` or the brief's branch) → `phase:build`.
   6. Otherwise → `phase:plan`.

   Leave a brief that carries `phase-running` with a fresh lock untouched. Never
   overwrite `phase:blocked` unless the blocking condition is gone, for example
   a human removed the label or a new commit landed.
3. **Write labels.** Change a phase label only when it differs. Adding
   `phase:plan` or `phase:build` is what dispatches the worker.
3a. **The tick never merges.** Merging belongs to the steward (see "Merging").
3b. **Defer, don't wait.** Every brief now at `phase:blocked`, and every brief
   in the wave that `Depends on` a deferred brief (transitively), is deferred
   rather than left to hold the wave open — see "Deferral". Do this in the
   same tick that sets the label.
3c. **Log auto-decisions.** Add a row to the ledger's `<!-- wave-decisions -->`
   comment for every `<!-- wave-decided auto … -->` comment on a wave brief
   Issue or its PR that the log doesn't have yet (match on the comment URL).
   Workers never write the log; only the tick does, so it can't race. Name this
   tick's auto-decisions in the notification and on the board. A human
   `/decide <other>` newer than an auto-decision overrides it (see
   "Decisions").
4. **Stalls.** Notify once per condition. Record each notification in the board
   so the next run doesn't repeat it (work out step 4a's "totally blocked"
   first; while it holds, skip these notices, since the hourly check-in
   replaces them). A PR handed off past the cap (`tick` 2.4) gets none of
   them: the routines stopped on purpose and its owner drives it:
   - `phase:awaiting-merge` for more than 24h. Name the briefs it blocks.
   - `phase:ci` for more than 2h with no review on a green head.
   - `phase:revise` for more than 3h with no new commit.
4a. **Totally blocked?** Evaluate this before step 4. The wave is totally blocked when no agent can move
   it: no open brief in it is at `phase:plan`, `phase:build`, `phase:ci` or
   `phase:revise`, none carries a fresh `phase-running` lock, and at least one
   open brief still carries `wave:<N>` (all at `phase:awaiting-merge` or
   `wave:queued` behind one of them). Run the check-in (see "Blocked
   check-in"). Otherwise clear any open check-in.
5. **Board.** Edit the `<!-- wave-board -->` comment in place:

   ```
   <!-- wave-board -->
   ## Wave <N> — updated <ISO> · <used>/<budget> units
   | Brief | Feature epic | Units | Phase | Since | PR | Round | Waiting on |
   ```

   The Feature epic cell is the brief's parent, read with
   `gh api repos/{owner}/{repo}/issues/<n>/parent` (REST, never GraphQL), or `—`
   when it has none (a 404 "No parent issue found" means none, not a failed read).

   Then a "Blocks" line naming dependent briefs waiting on this wave, a
   "Deferred" line linking the ledger Issue and listing the briefs deferred out
   of this wave, and the stall notifications already sent.
6. **Close.** When every brief Issue still carrying `wave:<N>` is CLOSED.
   Deferred briefs never hold the wave open; one at `phase:awaiting-merge`
   does, until its PR merges (a human, or the steward).
   - Check again on GitHub that each one is closed. A `phase:done` label on an
     open Issue doesn't count.
   - Tick the line of each CLOSED brief in the wave epic body (`- [x] #n`).
     Leave a deferred brief's checkbox unticked and append
     " (deferred → ledger #L)" if not already there — it stayed open, it
     didn't complete. This is the only place the suffix is written.
   - Deferred briefs keep `wave:deferred` and stay out of the pool until
     resumed; the ledger is how they come back.
   - Close the wave epic as completed.
   - Close finished feature epics. For each brief closed in this wave, read its
     parent with `gh api repos/{owner}/{repo}/issues/<n>/parent` (REST only;
     a 404 "No parent issue found" means no parent, so skip that brief
     silently). Once per parent, read all its sub-issues with
     `gh api --paginate "repos/{owner}/{repo}/issues/<parent>/sub_issues?per_page=100"`
     and compare the count read with `sub_issues_summary.total` from
     `issues/<parent>`; a mismatch is a failed read. Close the parent as
     completed, with a comment naming `Wave <N>` and the sub-issue count, only
     when it carries `type:epic`, carries none of `wave`, `wave:ledger`,
     `merge-train`, has at least one sub-issue, and every sub-issue is closed with
     `state_reason` `completed`. Leave it open when any sub-issue is open or was
     closed as anything other than completed (e.g. `not_planned`, `duplicate`),
     and name it and why in the notification ("left open: #E, #n closed as not
     planned"). If a read fails, skip that epic and mention it; the wave still
     closes. This step is safe to re-run on a closed wave epic that still has
     `wave:active`, so a session that died here finishes it on the next tick.
   - Remove `wave:active`.
   - Notify "Wave <N> complete — <d> deferred, see ledger #L" (just "Wave <N>
     complete" when nothing was deferred). Append `closed feature epics: #E…`
     and each one left open; add nothing when there are none.
   - Run `start` in the same session, then apply step 1's check-in/clear rule
     to its outcome. That is how work keeps going until nothing more can run.

## Deferral

The wave never stops for a blocker. `tick` step 3b moves it aside and carries on.

1. **Which briefs.** Each brief that is `phase:blocked` (any cause in the label
   table; a decision gets here only when it is human-critical), plus every brief in the wave whose real `Depends on` chain reaches a
   deferred brief (`Kind=dependent`, "Why" = `waiting on #d`). A blocked brief
   whose newest `<!-- wave-wait … -->` comment is newer than its latest
   `labeled phase:build` event is Kind=`wait`: read it with
   `scripts/wave-wait.mjs` (§6, same payload), "Why" = the marker comment's line of text,
   "Needs" = the script's `needs`. If the script reports an `error`, defer it
   as Kind=`human` instead, Needs = "fix the wave-wait marker on #n". Never defer for
   `phase:ci`, `phase:revise` or `phase:awaiting-merge`: those have an actor
   who is not a human, or a merge that closes the wave.
2. **Take it off the wave.** Remove `wave:<N>`, its phase label,
   `phase-running` and `wave:queued`; add `wave:deferred`. Its open PR (if any)
   stays open and is recorded in the ledger. When the cause is human-critical
   (Kind=`decision`, Kind=`human`, or a BLOCKED finding classed human-critical),
   add `wave:hold` to that PR so the steward will not merge it and post
   `<!-- wave-hold auto pr=<p> -->` on it; resume and Reconcile remove the hold
   only when that marker exists, so a hold a person added stays.
   Ordinary deferrals (dependent, wait, round cap cleared by approval) get no
   hold; a `wait` brief has no PR of its own anyway, since its earlier slices
   merged.
   The review and revise
   routines do not yet skip it (their templates do not check for it), so they
   may keep reviewing and revising a deferred PR; the ledger row still holds.
   Untick nothing; the wave epic line is annotated at Close (`tick` step 6).
3. **Track it.** Find or create the ledger Issue (Conventions). Add or update
   the brief's row: kind, why (one line, the same text as the notification),
   needs (one concrete action), dependents, PR, since. Comment once on the
   brief's own Issue: `<!-- wave-deferred -->` + the ledger link + what unblocks
   it. Notify once per new deferral: "Brief #n deferred: <why>. Wave <N>
   continues."
4. **Decisions** get a decision comment (below) in the same pass.
5. **Resume.** A deferred brief returns when its `Needs` is done: a decision is
   answered (`tick` 1b), or a human removes `wave:deferred` (or runs
   `/agentic-sdlc:wave resume <n>`). Removing the label returns it to the pool for the next
   `start`; `resume <n>` while a wave is active re-adds it to that wave
   (and to the wave epic's checklist) instead.

   **Needs is a clearing action the tick can see**, and a brief returns only
   once it holds, so a resume cannot loop back into the same block:
   - `failure`, round cap: the latest `## Review — round <k>` is APPROVE
     with `gatekeeper:` PASS or n/a (a human pushed a fix and it was approved),
     or the brief's PR closed.
   - `failure`, two failed attempts: the failed `wave-run` markers ended by
     editing them to `result=skipped`.
   - `human`, merged-without-closing: a fresh `phase:build` label event newer
     than the `wave-partof` marker, or the Issue closed.
   - `human`, test-gate: the PR merged (the Issue then closes).
   - `human`, dependency closed not completed: the brief's `Depends on` line
     edited to drop or replace that Issue.
   - `decision`: an answering `/decide`.
   - `wait`: `scripts/wave-wait.mjs` reports `released` (§6).

   `resume <n>` refuses, and names the unmet Needs, while that condition still
   holds. A `wait` brief is the exception: the operator may know the data is
   in early, and the build worker re-checks before it codes, so `resume`
   releases it with `phase:build`.

   **Reconcile.** Run it in `tick` 1b and `start` 1c: for each ledger row whose
   Issue is CLOSED, or has lost `wave:deferred`, delete the row and strip
   `wave:deferred` and `decision:needed`, and the tick-placed `wave:hold` (one
   with a `<!-- wave-hold auto -->` marker, also on its open PR). A row's `Dependents` are then
   released by §6; an Issue left closed counts as released only when CLOSED as
   completed.
6. **Dependency-deferred briefs release themselves.** A `Kind=dependent` brief
   waiting on `#d` (deferred at `start`, or a dependent of a deferred brief) is
   released as soon as every real `Depends on` Issue is CLOSED as completed
   (that alone is the test, in 1b and 1c):
   by `tick` step 1b into the active wave, or by `start` step 1c into the pool
   when no wave is active. Nobody has to act.

   A `Kind=wait` brief releases itself the same way, in the same two steps and
   under the same `Conflicts with` and budget checks, once its wait is over.
   Fetch `issues/<brief>/comments` with `--paginate` (`per_page=100`) and,
   when the newest marker names `after=#n`, `issues/<n>` (a PR too); for
   `after=<tag>`, `git/ref/tags/<tag>` (`{"exists": true}` on 200, `false` on
   404). Pipe `{comments, now, after_ref}` to
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/wave-wait.mjs`. `released: true` releases
   it. A `failed` result (the ref closed without completing) turns the row
   into Kind=`human` with Needs "replace the wait on #n: <failed>" and notifies
   once. If the worker finds the precondition still unmet after release, it
   posts a new marker with a later date, so a brief cannot loop on the same
   day.

## Blocked check-in

A wave that cannot move never goes quiet. While it is totally blocked (`tick`
step 1 or 4a), every hourly tick asks the operator for the one thing that
unblocks the most work, until it moves again. The routines post on GitHub as
the operator, and GitHub does not notify anyone of their own comments, so the
**PushNotification** is the signal and the comment is the record.

1. **Rate.** The check-in lives in one comment on the ledger Issue (create the
   ledger if missing, Conventions), starting
   `<!-- wave-checkin blocked-since=<ISO> last-sent=<ISO|none> n=<k> -->`, always
   edited in place. When the block is first seen, write the comment with
   `blocked-since`, `last-sent=none` and `n=0`, and send nothing: the steward may merge a PR at `phase:awaiting-merge`
   within minutes. Send only
   once `blocked-since` is at least 55 minutes old. Once `n>=1`, do nothing when
   `last-sent` is under 55 minutes old (the rate check applies only after a
   check-in was sent): the
   tick also fires on PR events, and the operator gets one check-in an hour,
   not one per event.
2. **Work out the asks.** List what would unblock the wave, then rank by units
   of work released (the brief plus every brief that waits on it, through
   `Depends on` and `wave:queued`), most first. Each ask names one concrete
   action and where to do it:
   - a PR at `phase:awaiting-merge`: "merge PR #p" (or run
     `/agentic-sdlc:steward`);
   - a conflict in a planned bucket: "planned wave <k>: #a conflicts with #b —
     add a `Depends on` between them, or rerun `plan --wave <k>`";
   - a `decision:needed` brief: the question, the options, the recommended
     one, and "comment `/decide <option>` on #n";
   - a ledger row: its `Needs` (Deferral §5), word for word, except
     `Kind=wait` rows, which need nobody (all rows `wait`: no check-in);
   - "Cannot continue": every blocker `start` step 5 listed,
     word for word (unmerged dependency, a PR awaiting merge, conflict, XL to
     split);
   - "Only deferred briefs remain": the ledger rows, ranked the same way.
   Keep the top five; say how many more there are.
3. **Ask.** Edit the comment: blocked since, why (one line), the ranked asks,
   and "Next check-in ~<ISO + 1h>. Do any one of these and the next tick
   picks it up." Set `last-sent` to now and add 1 to `n`. Then
   PushNotification, under 200 characters: "Wave blocked <duration>: <top
   ask> (unblocks <u> units). <k> more on #L." Without PushNotification, put
   the same line at the top of the final report.
4. **Change nothing else.** The check-in never answers a decision, merges,
   resumes a brief or edits a ledger row. The operator's action is picked up
   by the paths that already exist (`tick` 1b, Reconcile, `start`, the steward),
   so the next tick carries on from there.
5. **Clear.** When a tick finds the wave no longer totally blocked (a brief is
   moving again, or `start` opened a wave), and an open check-in comment
   exists: edit it to `<!-- wave-checkin cleared=<ISO> -->` plus "Unblocked
   at <ISO>: <what changed>", and, only when the check-in was
   actually sent (`n>=1`), send one PushNotification "Wave moving again: <what
   changed>". With `n=0` nothing was ever sent, so clear it silently. A later block starts a fresh `blocked-since`.
   "Backlog exhausted" clears too: nothing is blocked, there is nothing left.
   A paused wave never gets a check-in: a person paused it. A check-in already
   open when the wave is paused is cleared with "paused by the operator" (no
   "moving again" ping).

## Human-critical

The wave stops for a person only when an agent must not act, or when a wrong
call is expensive to undo. A decision, a BLOCKED finding or a `needs-human`
case is **human-critical** when it does any of these:

- spends money, or changes a paid plan, a vendor or a quota;
- touches production;
- needs a step outside the repo: an external console (hosting, database,
  observability or payment dashboards), real messages to real people, account
  access;
- creates, rotates, exposes or allowlists a secret (including a gitleaks
  ignore or a history rewrite);
- sets legal, privacy/consent or safety/moderation policy (and any ADR that
  decides consent or personal data);
- loses data irreversibly (dropping or rewriting populated tables, editing an
  applied migration);
- weakens auth, access control (row-level security, permissions) or the
  integrity of money, credit or billing records;
- matches one of the project's `<human-critical extras>`;
- has no recommended option.

A human-critical deferral puts `wave:hold` on the brief's open PR (Deferral §2),
so even an approved round cannot merge it until a person resumes it.

Everything else is ordinary, and an agent settles it with the recommended
option. That covers accepting a Proposed ADR that isn't on the list above, a
scope split, API shape, naming, test placement, a product default the brief
leaves open, and a merge conflict between two behaviours. When you can't tell,
treat it as ordinary and log it: an override costs one follow-up PR, a stalled
wave costs the whole wave.

### Lifting `needs-human`

`needs-human` stands for one open question, the one the comment that added it
names: a BLOCKED finding `F<j>` in the latest `## Response`, the cause in
pr-ready's latest `result=failed` comment, or a pending decision named in a
one-line Issue comment. It comes off as soon as that question is answered, so an approved
PR never waits for someone to notice a stale label. It is answered when, after
the label went on, either:

- **a person's answer is recorded** on the PR, its brief, or the Issue the
  question pointed to: a writer's `/decide`, a `<!-- wave-decided -->`
  comment, or a human-authored `## Decision — round <k> F<j>` that quotes the
  answer. The record counts only if its author's `author_association` is
  OWNER, MEMBER or COLLABORATOR (the filter in `reference/steward.md` §3). An
  agent's recommendation or auto-decision never answers a human-critical
  question; or
- **a review round on the current head closes the finding** the label was
  raised for: the round re-lists it as `RESOLVED` (ADR-0005), citing the
  Response or Decision that closed it. Only a round by an OWNER, MEMBER or
  COLLABORATOR author counts, since `round-state.mjs` has no author filter.

The label comes off in one step (`gh api -X DELETE
repos/{owner}/{repo}/issues/<n>/labels/needs-human`) plus one line:
`needs-human lifted: <question> answered in <link>`. Revise does it after its
push lands, only when the Decision is a writer's `/decide`. Every other case,
including an auto-decided finding that a later round re-lists as `RESOLVED`,
is left to the steward sweep (`reference/steward.md` §2), the sole owner.
The review routine and the reviewer never touch the label. If the label names
no question, or the answer leaves part of it open, it stays. Lifting it
lifts nothing else: `wave:hold` comes off only through Reconcile/resume
(`tick` 1b, `start` 1c) or a person, and a new question gets a new label and
comment.

## Decisions

A decision the architect can't own never idles a wave. That means a Proposed
ADR that needs accepting, a scope split, or an option the brief leaves open.
**By default the worker takes the recommended option and logs it.** Only a
human-critical decision waits for a person. That brief is deferred, and the
rest of the wave carries on.

**The request.** The worker posts a comment on the brief's Issue:

```
<!-- wave-decision -->
## Decision needed: <one-line question>
**Context:** <2–3 lines, with the plan/ADR path>
| Option | Trade-off |
| A. <name> (recommended) | <one line> |
| B. <name> | <one line> |
**Reply** with a comment `/decide A` (or `/decide <your own answer>`), or run `/agentic-sdlc:wave decide` in Claude Code.
```

Every request names a recommended option. The architect picks one even when
the options are close.

**Ordinary decision (the default): decide automatically.** In the same pass,
the worker posts

```
<!-- wave-decided auto -->
/decide A — auto-decided (recommended). Not human-critical because <one line>.
A human may override with `/decide <other>` while the PR is open.
```

and carries on as if a human had answered. It adds no `decision:needed` and
sets no `phase:blocked`. The architect records the choice: an ACCEPTED ADR
marked "accepted by wave auto-decision, <comment link>", or the plan edit it
implies. The tick copies the decision into the auto-decision log (`tick` 3c).

**Human-critical decision: defer.** The worker sets `decision:needed`. It
also sets `phase:blocked` when no story can proceed without the answer. When
independent stories exist, the plan worker sets `phase:build` instead, and the
build worker sets `phase:blocked` after building them. The next tick defers a
blocked brief (Kind=`decision`, Needs = "answer on #n") and the wave continues.

**Overriding an auto-decision.** A human `/decide <other>` newer than the
`wave-decided auto` comment wins. While the PR is open, the tick adds `wave:hold`
to it (`tick` 2.4) and notifies; the operator then implements the override with a
fresh `phase:build` or a REQUEST_CHANGES round, and removes the hold; the tick
posts a `wave-override-held` marker with the hold, so it does not re-add it. If the PR
has already merged, the tick notifies "auto-decision on #n overridden after
merge — open a follow-up", and the operator files it.

**Answering a deferred decision, two ways, same result:**
- *Comment on the Issue:* `/decide A` or `/decide <free text>`, from someone
  with write access. The tick resumes the brief (step 1b) and posts
  `<!-- wave-decided -->` quoting the choice.
- *Claude Code:* `/agentic-sdlc:wave decide` lists every `decision:needed` brief from the
  ledger. For each one, ask the operator with `AskUserQuestion` (the request's
  options, recommended first), post the answer as the `/decide` comment above,
  then run `tick` so the brief resumes now. You can answer several in a row.

**Using the answer.** The resumed worker treats the `/decide`, human or auto,
as binding. The architect records it as an ACCEPTED ADR (or the plan edit it
implies) before planning or building continues, and cites the comment.

## `deferred`

Read-only. Print the ledger table (create nothing), grouped: decisions first
(these are the operator's to answer), then failures and human items, then
dependents, then waits. For each, say what a person does next; for a wait,
"nothing: returns by itself <needs>". End with the count and the
ledger Issue link. When there are decisions, offer `/agentic-sdlc:wave decide`.

## `decide [<n>]`

Walk the pending decisions as in "Decisions → Claude Code" (just `#n` if given),
post each answer, then run `tick`.

## `resume <n>`

For a deferred brief whose `Needs` the operator says is done (refuse an Issue labelled `type:ops`; it is never a brief, see Conventions): remove
`decision:needed` and `wave:deferred`, re-add it to the active wave (or leave it
in the pool when none is active), and drop its ledger row. Refuse a brief that
still has an unanswered decision unless the operator supplies the answer, which
`resume` posts as a `/decide` comment first. Also refuse while its ledger
`Needs` condition still holds (Deferral §5), and apply the `Conflicts with`
check of `tick` 1b before re-adding it to an active wave. The budget check of
`tick` 1b is an operator override here: re-add it even when it goes over
`WAVE_BUDGET_UNITS`, and print "Wave <N> over budget: <used>/<budget> units".

## Merging

A human merges every PR at `phase:awaiting-merge`, or `/agentic-sdlc:steward`
does (`reference/steward.md`: it re-checks the round, CI and base, merges in
merge-train order, and is capped). The tick and this protocol never merge.

To hold back one PR, add `wave:hold` to the PR or its brief Issue; remove it to
release. The tick removes only a hold it placed itself (marked `wave-hold auto`),
never one added by hand.

## Hard rules

- Never merge, approve, push code, or edit plans, briefs or PR branches.
  Merges belong to the steward.
- Never wait on a blocker. Settle an ordinary one with the recommended option
  and log it, or defer a human-critical one, and keep the rest of the wave
  moving. Never answer a human-critical decision yourself (see "Human-critical").
- Close a brief Issue only when a merged PR says `Closes #<issue>` and that
  PR's `merged_at` is later than the Issue's latest `reopened` event (`tick`
  step 2.2). Never close one because a `Part of` PR merged.
- Never start a brief whose dependency is not merged. A custom wave may
  include such a brief, but only as `wave:queued` with no phase label.
- Never set or change a brief's parent: the feature epic stays its parent.
- Close a feature epic only in `tick` step 6, under its guard (`type:epic`, none
  of `wave`/`wave:ledger`/`merge-train`, at least one sub-issue, every sub-issue
  closed as completed).
- Never open a wave while another has `wave:active`, and never without winning
  the start claim (Conventions, "Start claim"), and never leave a claim open on
  any exit.
- Automatic selection and `tick` 1b never exceed `WAVE_BUDGET_UNITS` and never
  put a brief in the same wave as one of its own dependencies.
- Never select automatically while a `wave:planned:<k>` bucket exists — open
  the lowest one exactly (`start` step 1b). Only `plan` adds that label.
- Never auto-start a new wave while an open `wave:paused` epic exists (`tick`
  step 1, `start` step 1) — only `start --briefs` replaces or retires it.
- Notifications use `PushNotification` when it is available. Otherwise put them
  in the final report.
- Never go quiet while totally blocked: check in hourly (see "Blocked
  check-in") until the wave moves again.
