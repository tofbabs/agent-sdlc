# agentic-sdlc

[![validate](https://github.com/tofbabs/agent-sdlc/actions/workflows/validate.yml/badge.svg)](https://github.com/tofbabs/agent-sdlc/actions/workflows/validate.yml)
[![Release](https://github.com/tofbabs/agent-sdlc/actions/workflows/release-please.yml/badge.svg)](https://github.com/tofbabs/agent-sdlc/actions/workflows/release-please.yml)

A versioned, reusable **planner → architect → coder → reviewer** pipeline for
Claude Code, distributed as a plugin so many projects can pull the same protocol
in at a pinned version and move forward deliberately instead of drifting.

It is stack- and language-agnostic: the protocol lives in the plugin, and
everything a specific project learned about itself stays in that project.

## Who this is for

You are probably here because you have hit one of these:

- **Agents that sprawl.** A one-line brief comes back as a plausible, confident,
  *wrong* backlog — ten epics where you wanted two, a stack nobody chose,
  decisions buried in code that should have been decisions on paper.
- **Copy-paste protocol rot.** You wrote a good `.claude/agents` setup once, then
  copied it into three more repos. Now they have all drifted and nobody can say
  what changed or why.
- **No dial between "quick" and "careful".** A throwaway spike and a payments
  migration get the same ceremony, so you either over-engineer prototypes or
  under-engineer the things that hold real data.
- **Silent, unaccounted shortcuts.** The corners you cut to ship live in people's
  heads, not on paper, so the debt is invisible until it bites.
- **Token bills that scale with ceremony, not value.** Long-lived agents re-send
  their whole context on every internal round trip; agents `grep` their way
  around a codebase and drown in noise.

If a team ships product with Claude Code across more than one repository and wants
the *how* to be reviewable, pinned, and shared rather than folklore, this is the
shape of the answer.

## What it does, in three commands

```
/agentic-sdlc:plan <brief>     planner → epics, stories, ARCH handoffs
                               architect → resolves the handoffs, decides
                               you skim (non-blocking)

/agentic-sdlc:build EPIC-<n>   per story, SOLO or PAIR:
                                 SOLO  coder builds the story end to end
                                 PAIR  navigator ⇄ driver ping-pong TDD, one increment a turn
                               each story lands as one commit on feat/EPIC-<n>
                               architect → unblocks mid-build
                               ends at "one PR is open"

/agentic-sdlc:review <PR-n>    code-reviewer reads the PR head in its own worktree
                               posts `## Review — round <k>` + a verdict
                               REQUEST_CHANGES → /build's REVISE loop closes it
                               APPROVE → the human merges
```

Or the lean lane, on the same commands:

```
/agentic-sdlc:plan <brief> --fast    planner → a ~40-line task list, one `done when` each
                                     no ARCH handoffs — one-way doors tagged, not blocked

/agentic-sdlc:build FAST-<n> --fast  SOLO throughout, one branch, no worktrees
                                     tests: the check, plus the negative case on any
                                     auth/money/destructive-data/contract surface
                                     gate once, one PR, every shortcut in the ledger
```

**The one blocking gate is the human.** The build and review commands never
merge their own PR. In a wave, only the steward merges, and only an approved,
green PR. A person still gates the release-please merge, any PR held with
`wave:hold`, and every human-critical decision.

## Waves: the same loop, running unattended

A **brief** is a GitHub Issue (labelled `brief`, with a priority). The Issue body
is the brief; there is no brief file. A **wave** is a set of briefs that are safe
to build at the same time, and the wave pipeline carries each one through plan,
build, review and revise with GitHub (labels, Issues and comments) as the only state.

```
/agentic-sdlc:wave start|tick|status|pause|plan|deferred|decide|resume
                               open a wave, advance it one step, show the board,
                               reserve briefs for a later wave, answer decisions
/agentic-sdlc:phase            wave worker: one plan or build phase for one brief
/agentic-sdlc:pr-ready         conflicts, red checks and PR hygiene; keeps the
                               merge-train board; never merges
/agentic-sdlc:steward          the one merger: pinned squash into the base branch
                               in merge-train order, and unsticks the wave
/agentic-sdlc:routines         operator, local session: install, show, run, pause
                               and resume the six cloud routines
```

Six cloud routines drive it (tick, plan/build worker, start, PR review, revise,
pr-ready). Five are fired by webhooks with an hourly cron as the backstop;
`start` runs daily and is off by default. Only what needs a person stops a
brief, for example spend, production, secrets, a step outside the repo, legal
or safety policy, irreversible data loss, weakened auth, or a decision with no
recommended option (the full list is "Human-critical" in
`plugins/agentic-sdlc/reference/wave.md`). A brief that blocks is deferred into
a central ledger, so the rest of the wave keeps going.

The pipeline's per-repo settings live in `.claude/agentic-sdlc.json`: the base
branch, the gate command, test paths, extra human-critical rules, the review
round cap, and the cloud environment (agent models stay on the
`**Agent models:**` line in `CLAUDE.md`). See
**[docs/waves-cutover.md](docs/waves-cutover.md)** to move a project onto the
pipeline. This repository builds itself through the same loop; releases stay human.

## The quality dial

Everything sits on one axis: **how much rigor you spend per unit of work.** You
pick the rung — the rung decides how many agents run, how many tests are required,
and whether decisions get written to paper. The one thing that never changes with
the rung is that **the corners you cut are always recorded**. With the default
`repo` store (no triage) they are appended to `docs/TOOLING-DEBT.md`. With `debt.store:
github`, a RAISE becomes a debt Issue under a debt epic, a FOLLOW-UP is a comment
on its origin Issue or PR, and a DROP records nothing. That is the difference
between a shortcut and drift.

From least to most rigor: **`--fast` SOLO** → **deliberate SOLO** →
**deliberate PAIR** (ping-pong TDD) → **reviewed** (the code-reviewer gate, which
sits on top of any of the three). Pick the lowest rung you would be comfortable
defending if the code outlived its intended life; persisted data, contracts,
money, auth and PII always climb.

The full ladder, the two-lane table, and how LSP-first navigation and `--fast`
buy back tokens and output quality are in **[docs/concepts.md](docs/concepts.md)**.

## Quick install

```bash
# <latest-release-tag> is the newest vX.Y.Z on the Releases page
claude plugin marketplace add tofbabs/agent-sdlc@<latest-release-tag>
claude plugin install agentic-sdlc@sanimara
```

Better, pin it declaratively in the consuming project's `.claude/settings.json`
so the version is checked in and reviewable — see
**[docs/setup.md](docs/setup.md)** for the declarative form, the paths a project
must provide, and the one-per-machine LSP requirement.

## Documentation

| Doc | What's in it |
|---|---|
| **[docs/concepts.md](docs/concepts.md)** | The quality ladder, the two lanes, and the token-utility / output-quality story behind LSP-first navigation and `--fast` |
| **[docs/setup.md](docs/setup.md)** | Install (declarative pin), the contract a consuming project must satisfy, what stays in the project, and the cloud routines |
| **[docs/waves-cutover.md](docs/waves-cutover.md)** | Moving a project onto the wave pipeline: config, routines, steward |
| **[docs/positioning.md](docs/positioning.md)** | Where this sits among other SDLC tools, and its relationship to superpowers |
| **[CONTRIBUTING.md](CONTRIBUTING.md)** | How to propose changes, the release process, anti-drift rules, the repository layout, and the roadmap |

## License

Released under the [MIT License](LICENSE) — Copyright (c) 2026 Sanimara.
