# PAIR LOOP — the navigator ⇄ driver protocol

Read by `/build` **only when a story selects PAIR**. It is kept out of
`commands/build.md` because an all-SOLO run would otherwise carry ~130 lines it
never uses, on every invocation.

---

## PAIR LOOP — navigator ⇄ driver, for one story

Subagents run to completion — they cannot pause mid-story — so something outside
them drives the alternation. The pairing IS this loop; it is not something the
driver does internally. Shared state is the worktree branch plus
`backlog/pair/<STORY-ID>/`, which is read and written **only** through
`pair-log.mjs` (see PAIR LOG SHAPE).

### Default: `pair-run.mjs` drives it, not you

Driven by hand, every alternation costs you two turns over your own growing
conversation — on a measured 68-agent-turn epic, ~75 orchestrator turns on the
most expensive context in the run, none of them deciding anything. So the loop
is a script. Each turn is a fresh headless `claude -p --agent agentic-sdlc:<role>`
in the worktree; you make **one call per story**:

```
0. Brief + init, exactly as step 0 of the manual loop below.
1. Bash (run_in_background: true — a story outlives the foreground timeout;
   a wave's PAIR stories run concurrently, one call each):
       node ${CLAUDE_PLUGIN_ROOT}/scripts/pair-run.mjs <STORY-ID> \
         --worktree <worktree> --base <feat/EPIC-n | origin/<base>> --gate '<gate>'
2. On exit — the JSON on stdout carries session, alternation, agent turns,
   measured cost, and the navigator's closing report (title + scopes):
     0  complete → LAND (epic), or push + `gh api repos/{owner}/{repo}/pulls -f head=… -f base=<base> -f title=…`
                   noting "pair-built" (hotfix).
     10 blocked  → architect resolves the ARCH → re-run the same command.
     6  deescalate → the navigator rejected nothing in N alternations: PAIR→SOLO
                   handoff (reference/runtime-correction.md); do not re-run.
     4  cap      → split the story; do not raise the cap.
     5  a turn failed or made no progress (usage limit, crash) → read stderr,
                   fix the cause, re-run: it resumes at the role that is owed.
     7  not permitted → this environment refuses headless turns the tools the story
                   needs (JSON: `denied_role`, `denied_tools`) → HEADLESS REFUSED, below.
```

Both roles run on Sonnet by default. The navigator is ~90% of a pair's cost
(measured, STORY-2-8: $12.37 of $13.63), so a stronger model there is the human's
call, never yours: pass `--navigator-model <m>` / `--driver-model <m>` only for an
override resolved per `reference/models.md`. Also optional: `--turn-budget-usd <n>`. Workspace
trust gates a project's `permissions.allow`, so under `-p` a never-trusted folder
ignores it; `pair-run` grants the pair-log write surface itself (ARCH-1: `read`,
`state`, `append`, `session` on the resolved `pair-log.mjs`, plus `Edit` scoped to
the story's `drafts/`) on every turn, and everything else — a trusted project's own
allow-list, `PAIR_RUN_CLAUDE_ARGS` for extra CLI flags (e.g. `--permission-mode
acceptEdits`) — is governed as before. Each turn's cost lands in
`.agentic-sdlc/meter/pair-run-<STORY-ID>.jsonl`.

Run the manual loop below **only** when `claude` is not on PATH or headless runs
are not permitted in this environment (exit 7).

### HEADLESS REFUSED — exit 7

A permission refusal is not a failed build. Do not stop, do not re-run
`pair-run`, and never widen permissions to get past it (`PAIR_RUN_CLAUDE_ARGS`,
a settings edit): that choice is the human's. Instead:

1. Keep the worktree and its pair log. Uncommitted files there are the refused
   turn's work; tell the next agent they exist. Skip step 0 of the manual loop.
2. Continue the manual loop at `denied_role`, because its turn did not finish.
   That holds even when its entry landed and `pair-log status` shows the other
   role as `next`: the other role has nothing to work on yet. A navigator re-run
   this way counts one extra alternation toward the cap; accept it.
   In-session agents run under this session's own permission checks.
3. Drive every other PAIR story of this run the same way, without trying
   `pair-run` again.
4. An in-session agent is refused too → stop, and report the exact tool and
   command refused. In a wave phase that is a failure (`reference/wave-phase.md` §4).

### Manual fallback

#### Every turn is a FRESH agent. Never `SendMessage`.

**Each step below spawns a new `Agent()`. Do not continue a previous navigator or
driver with `SendMessage`, and do not keep a pair agent alive across turns.** This
is the single most expensive mistake available in this command, and it is the
tempting one — a live partner "remembers the session", which sounds like exactly
what a pair wants.

It is not, because a subagent's context is re-sent on *every internal tool-call
round trip*, not once per turn — 18 of them per navigator turn and 42 per driver
turn, measured. Keep the agent alive and its context climbs with every increment,
so turn *k* costs `round trips × context(k)` and the story costs
**O(alternations²)**. Measured on EPIC-15 STORY-15-1 (16 navigator + 15 driver
turns): driver context 50k → 405k, 139M input tokens for that one agent, ~380M
across the run.

A fresh agent starts at a flat ~60-80k every turn and the story goes linear. The
pair log exists *precisely* to make freshness affordable — it is the session's
memory, so the agent doesn't have to be. Carrying both means paying for memory
twice and letting the more expensive copy be the one that grows.

```
0. Write the story's brief (ACs verbatim + binding constraints) to a temp file,
   then, in the story's worktree:
       node ${CLAUDE_PLUGIN_ROOT}/scripts/pair-log.mjs init <STORY-ID> --brief <tmp>
   That creates backlog/pair/<STORY-ID>/ — brief.md, state.md, turns.md,
   session.json.

1. Agent(subagent_type: "agentic-sdlc:navigator", [model: <override>,]
         prompt: "PAIR on <STORY-ID> in <worktree>,
         branch feat/STORY-<id> off <epic branch | origin/<base>>. Your only
         read of the pair log is `node <pair-log> read <STORY-ID> --role
         navigator` (bounded: brief, STATE, last 2 entries, last commit);
         open source files as you need them. Review the last increment, write the failing tests
         for the next behaviour, refresh STATE. Write STATE to
         <drafts>/state.md and the turn entry to <drafts>/entry.md with the
         Write tool, both in one message, then run exactly one Bash call:
         `node <pair-log> state <STORY-ID> --from <drafts>/state.md && node
         <pair-log> append <STORY-ID> --role navigator [--rejected] --from
         <drafts>/entry.md` — no pipes, no heredocs, no $VARS in that command.
         All ACs green → close the story in this same turn per your CLOSE
         step. Then stop.")

2. Read the session field — never the log itself, or you accumulate one copy per
   alternation:
       node ${CLAUDE_PLUGIN_ROOT}/scripts/pair-log.mjs status <STORY-ID>
     session=complete  → the navigator already ran the full gate, committed the
                         final state and reported title + scopes. No further
                         agent. Epic wave → story done, back to the wave (LAND).
                         Hotfix path → push feat/<STORY-ID> and
                         `gh api repos/{owner}/{repo}/pulls -f head=… -f base=<base> -f title=…`, noting "pair-built".
     session=blocked   → Agent(subagent_type: "agentic-sdlc:architect", prompt: "Resolve
                         ARCH-<n> — a pair is blocked and waiting.") → back to 1.
     otherwise         → continue.

3. Agent(subagent_type: "agentic-sdlc:driver", [model: <override>,] prompt: "PAIR driver turn on <STORY-ID>
         in <worktree>. Your only read of the pair log is
         `node <pair-log> read <STORY-ID> --role driver` (bounded: STATE, last 2
         entries, last commit); open source files as you need them. Make the
         failing tests pass, implementing only what they demand; commit. Write
         the turn entry to <drafts>/entry.md with the Write tool, then run
         exactly one Bash call: `node <pair-log> append <STORY-ID> --role
         driver --from <drafts>/entry.md` — no pipes, no heredocs, no $VARS
         in that command. Then stop.")

4. → back to 1.

CAP: 20 alternations per story, counted by the script and reported by `status`.
Hitting the cap means the increments are too small or the story is too big —
split the story rather than raising the cap.
```

**There is no closing driver turn.** The navigator's completing turn already ran
the suite to verify every AC; it runs the full gate too and commits, so a
separate driver spawn — a whole boot plus ~40 round trips — only to re-run the
same gate is gone. A red gate is not completion: the navigator routes it to the
driver as a REDO, and the loop continues.

**Two agents, two prompts.** The driver is its own slim agent (`agents/driver.md`),
not the coder in a mode: the coder's prompt carries SOLO, FAST and REVISE, and a
pair story re-sent all of it — plus a `cat` of the pair protocol — on every
driver round trip of every alternation.

**`status`, not a grep for `SESSION: COMPLETE`.** The old marker was prose inside
a turn-log entry, so the 10-line truncation clips one written on line 11 —
verified — and the symptom is a pair loop running silently to its cap. The
session is a machine field now, and the two are decoupled.

Do not skip navigator turns to "speed up" — the alternation is the mechanism. A
driver running unreviewed increments is just SOLO mode with a worse name and
double the cost. When the story finishes, its worktree is in the same committed
state a SOLO story would be — increments on `feat/STORY-<id>`, nothing pushed —
and re-joins the cascade at **THE LOOP step 4 (LAND)** in `commands/build.md`,
where the orchestrator squashes the whole branch into one commit on the epic
branch.

The pair log at `backlog/pair/<STORY-ID>/` is **local scaffolding, never
committed**: `backlog/pair/` is gitignored, nothing of it lands in the squash, and
it dies with the story worktree. The one fact that must outlive it — that the
story was paired, and how many alternations it took — survives because
`pair-log.mjs` mirrors every `session.json` write to
`<git common dir>/agentic-sdlc/pair/<STORY-ID>/session.json`, a machine-local
store every worktree shares. `run-report.mjs` reads the mirror, falling back to
the in-tree path for pair logs committed before this change.

### PAIR LOG SHAPE

The log has to stay **O(1) to read**, because a fresh agent reads it every turn
and an unboundedly growing log just moves the quadratic out of the agent's context
and into the file. It is a **directory of five entries**, and only one of them grows:

| File | Written by | Growth | Read by |
|---|---|---|---|
| `brief.md` | orchestrator, once at `init` | fixed | **navigator only** |
| `state.md` | navigator, overwritten every turn | ≤15 lines | both |
| `turns.md` | `append` only | grows | last 2 entries only |
| `session.json` | the script only | fixed | orchestrator |
| `drafts/` | the agent's own Write tool | transient | — |

**Nothing reads or writes `state.md`, `turns.md` or `session.json` directly —
`pair-log.mjs` is the whole surface.** That is not ceremony. Both limits below
were prose in the previous version of this document and neither had ever been
exercised by a run; the script makes them things the tooling cannot do, rather
than things an agent is asked not to do.

**Write shape (ARCH-1):** under `claude -p`, a piped heredoc into
`${CLAUDE_PLUGIN_ROOT}/...` matches no permission rule and is denied — about
20% of turns measured. `state` and `append` instead take `--from <path>`: the
agent Writes the body to `<drafts>/state.md` or `<drafts>/entry.md` (the
absolute drafts dir comes from the prompt, never `${CLAUDE_PLUGIN_ROOT}`), then
runs one literal `node <abs> state|append <ID> --from <drafts>/<file>` Bash
call. The body goes through the same `clamp()` as stdin always did — same caps,
same fence-stripping, same truncation warnings. `--from` refuses, before any
read, a path that does not resolve inside that story's `drafts/` (exit 2,
nothing written, nothing touched) — `pair-run` also grants `read`, so an
ungated `--from` would let the write grant double as a way to read anything
else back out through this command's stdout. A path that does resolve inside
is deleted after a successful write.
Stdin still works unchanged for a mid-upgrade caller or the manual fallback.
`session` takes no body, so it is unaffected. `init` creates `drafts/`.

**The driver never sees `brief.md`, and there is no flag that shows it one.**
The driver runs 42 internal round trips per turn to the navigator's 18, so a byte
it carries costs 2.3× a byte the navigator carries — and the brief is ~78% of the
read and static for the whole story. Stripping it is the single largest lever
available: 3.6M → 1.6M tokens on STORY-15-1's 31 alternations.

What replaces it is one line in STATE:

```
- ACs met / remaining: <ids>
- constraints in play: <what THIS increment must respect>
- next reds planned: <short list>
- open flag / REDO: <or none>
```

**`constraints in play` is what makes the strip safe.** The binding constraints
do not vanish — the navigator routes the ones this increment must respect into
the one block the driver does read. Because STATE is overwritten rather than
appended, that line costs the same on turn 20 as on turn 2. A driver that
violates a constraint the navigator never routed is a *navigator* defect.

`alternation` is gone from STATE — the script counts it and `status` reports it,
so it cannot drift and STATE gets `constraints in play` at no net cost.

STATE is the continuity mechanism, and it is fixed-size *because it is rewritten,
not appended*. Forward-looking reasoning — the plan, the reds you can see coming,
the traps — belongs there. The turn log records what happened; it is not a place
to restate the plan.

**The 10-line cap is now enforced, not requested.** `append` truncates at 10
lines and strips fenced code blocks outright, warning on stderr. On STORY-15-1
the mean entry ran 2.6KB and 43 lines against a template of ~150 bytes and a
10-line budget — every entry over, in both measured stories. Truncation rather
than rejection is deliberate: a rejected driver retries at 42 round trips.

---
