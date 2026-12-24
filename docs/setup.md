# Setup — install and the project contract

Back to the [README](../README.md).

Everything a consuming project does to adopt the pipeline: install and pin it, the
paths the agents assume exist, what deliberately stays in the project, and the
cloud routines.

---

## Install

Add the marketplace and enable the plugin, pinned to a tag:

<!-- x-release-please-start-version -->
```bash
claude plugin marketplace add tofbabs/agent-sdlc@v0.2.19
claude plugin install agentic-sdlc@sanimara
```
<!-- x-release-please-end -->

Better, do it declaratively so the pin is checked in and reviewable. In the
consuming project's `.claude/settings.json`:

<!-- x-release-please-start-version -->
```json
{
  "extraKnownMarketplaces": {
    "sanimara": {
      "source": {
        "source": "github",
        "repo": "tofbabs/agent-sdlc",
        "ref": "v0.2.19"
      }
    }
  },
  "enabledPlugins": { "agentic-sdlc@sanimara": true }
}
```
<!-- x-release-please-end -->

Teammates are prompted to install on folder-trust. **Upgrading is a one-line diff
to `ref`** — reviewable, revertable, and visible in `git log`.

> **The install is bound to one directory.** `enabledPlugins` declares the intent,
> but the install is recorded in `~/.claude/plugins/installed_plugins.json` against
> a specific `projectPath`. A second directory with the same settings — a workspace
> root above the repo, a git worktree, a sibling checkout — gets **nothing** until
> it is installed there too, and the symptom is silent: `/agentic-sdlc:plan` simply
> is not offered. Fix it from that directory with
> `claude plugin install agentic-sdlc@sanimara --scope local`, then restart.

The plugin is listed by relative path inside this repo, so the marketplace `ref`
pins the plugin transitively. One knob, not two.

> A marketplace source accepts `ref` (branch or tag) but **not** `sha`. Only
> plugin entries inside `marketplace.json` accept both. Tags are the currency here.

> **Everything is namespaced by the plugin name.** `plugin.json`'s `name` is what
> namespaces components, so the commands are `/agentic-sdlc:plan`,
> `/agentic-sdlc:build` and `/agentic-sdlc:review`, and the agents register as
> `agentic-sdlc:planner`, `agentic-sdlc:architect`, `agentic-sdlc:coder`,
> `agentic-sdlc:navigator`, `agentic-sdlc:code-reviewer` —
> there are no bare `/plan`, `/build`, `/review` or `planner` variants. A project
> moving off local `.claude/agents` loses the unprefixed names it was used to; the
> docs it wrote against them need updating with the pin.

---

## The contract a consuming project must satisfy

The agents assume these exist. Nothing enforces it — a missing one shows up as an
agent reading a path that isn't there.

| Path | Purpose | Required |
|---|---|---|
| `CLAUDE.md` | Conventions, and **the check command** the coder runs before opening a PR | yes |
| `backlog/` | Where `/plan` writes `EPIC-<n>.md` (or `FAST-<n>.md` under `--fast`), and where `/build` and `/review` read them | yes |
| `docs/TOOLING-DEBT.md` | The ledger. Appended to by architect and coder; triaged by the gap-scan routine. `--fast` runs write one row per shortcut here — the mode's whole justification | yes |
| a brief, per feature | **The input to `/plan`** — the one document written by hand. Path is yours; `/plan <path>` takes it | yes, per feature |
| `docs/adr/` | ACCEPTED ADRs are binding on every agent | created on first one-way door |
| `CLAUDE.md` line `**Integration branch:** <name>` | Names the branch `/build` branches from and opens its PR against. Absent → `main` | only if the project does not integrate on `main` |

`templates/` has a starting point for each. Copy them in on first setup:

```bash
cp templates/TOOLING-DEBT.md          <project>/docs/
cp templates/backlog/EPIC-template.md <project>/backlog/
cp templates/backlog/FAST-template.md <project>/backlog/   # only if you use --fast
cp templates/brief.md                 <project>/docs/templates/
cp templates/ADR.md                   <project>/docs/templates/
cp templates/hooks/lsp-preflight.sh   <project>/.claude/hooks/   # optional; see "Code navigation is LSP-first"
cp templates/hooks/meter.sh           <project>/.claude/hooks/   # optional; records per-run cost, see below
cp templates/hooks/run-report.sh      <project>/.claude/hooks/   # optional; one report per pipeline run, see below
# then merge templates/hooks/settings.hooks.json into <project>/.claude/settings.json
# and add .agentic-sdlc/ to <project>/.gitignore — meter.sh, run-report.sh and the
# marker they share all write under it, and none of it belongs in the repo
# and add backlog/pair/ to <project>/.gitignore — a PAIR story's pair log is
# scaffolding for its worktree; pair-log.mjs keeps the session record run-report
# needs under <git common dir>/agentic-sdlc/, so nothing of it is committed
```

> **Where `meter.sh` finds `meter.mjs`.** `${CLAUDE_PLUGIN_ROOT}` does not expand in
> project settings, so the hook looks where `claude plugin install` puts the plugin:
> `~/.claude/plugins/cache/<marketplace>/agentic-sdlc/<version>/scripts/meter.mjs`,
> taking the highest version, then the marketplace clone at
> `~/.claude/plugins/marketplaces/<marketplace>/plugins/agentic-sdlc/scripts/meter.mjs`.
> (`~/.claude` is `$CLAUDE_CONFIG_DIR` when that is set.) Set `METER_MJS` to point
> anywhere else. If none resolves, the hook still exits 0 and records nothing, saying
> so only on stderr (`claude --debug`). So check that `.agentic-sdlc/meter/` is
> filling up after your first session.

> **`run-report.sh` writes one JSON report per pipeline run**, derived from the
> marker, the backlog file, the newest meter record and the PR's comments — never
> a code-free log of events, a rebuild from scratch every time. Register it for
> BOTH `UserPromptSubmit` and `SessionEnd` (see `templates/hooks/settings.hooks.json`):
> `UserPromptSubmit` recognizes `/agentic-sdlc:plan`, `:build` and `:review` and
> writes or continues `.agentic-sdlc/run-state.json`; `SessionEnd` spawns the report
> build detached, so it never eats into that event's shared time budget, and writes
> `.agentic-sdlc/runs/<run_id>.json`. It resolves `run-report.mjs` the same way
> `meter.sh` resolves `meter.mjs` — `$RUN_REPORT_MJS` first, then the install cache,
> then the marketplace clone — and degrades the same way: exit 0, nothing written.
> `UserPromptSubmit`'s stdout is injected straight into the model's context, so
> that path stays silent on stderr too, just in case; a resolution failure on
> `SessionEnd` is safe to note on stderr (visible under `claude --debug`).

### The brief is part of the protocol

`/plan` takes a brief and generates everything downstream from it, so its shape
decides what the backlog looks like. `templates/brief.md` is that shape.

Two sections carry most of the weight and the template says so in place:
`Scope — out`, which is what stops the planner inventing epics, and `Technical
context`, which on a greenfield repo is the only evidence the architect has for
choosing a stack. A brief thin on either produces a plausible, sprawling, wrong
backlog — cheaply, and in parallel.

### ADRs use a house format, deliberately

`templates/ADR.md` has no "Options Considered" section. MADR and its relatives do,
and that contradicts `architect.md`, which is told to decide rather than produce
an options paper. Rejected alternatives appear under **Decision**, as things
already ruled out and why.

An ADR is for a **one-way door** only. Everything cheaper is resolved in place in
the epic file as `ARCH-<n>` with `reversibility: TWO-WAY`.

### CLAUDE.md names the integration branch, if it isn't `main`

`/build` branches the epic from `origin/<base>`, merges `origin/<base>` in
between waves, and opens the epic PR against `<base>`. It resolves `<base>` from
a literal line in the project's `CLAUDE.md`:

> **Integration branch:** `staging`

No such line and `<base>` is `main`, which is why most projects need nothing
here. A project that integrates on `staging`, `develop` or a release train needs
the line — otherwise every epic PR is opened against the wrong branch, and the
agents never guess.

### CLAUDE.md must state the check command

`coder.md` tells the coder to run "whatever checks exist (`CLAUDE.md` lists them)".
If `CLAUDE.md` doesn't name them, the coder either invents a toolchain or skips
verification. Both are bad. Put a literal line in the project's `CLAUDE.md`:

> **Always run before opening a PR:** `<the actual command>`

That and the integration-branch line are the two literal lines `/build` reads out
of `CLAUDE.md`; everything else in the file is conventions for the agents.

### Code navigation is LSP-first

Every agent carries the `LSP` tool and is told to use it — not `Grep` — for
anything semantic. (Why this matters for token cost and output quality is in
[concepts.md](concepts.md#lsp-first-navigation--fewer-tokens-better-answers).)

The `LSP` tool needs a **code-intelligence plugin installed for the project's
language** (TypeScript, Python, Rust, …), and it is not available in cloud
sessions. Install that plugin once per machine and the agents navigate by the
language's own resolution; without it they fall back to grep, correctly but more
noisily.

Nothing *enforces* the install — but `templates/hooks/lsp-preflight.sh` makes the
gap visible instead of silent. It is a `SessionStart` hook that detects the
project's language from its manifest files, checks whether a matching language
server is on `PATH`, and — if one is missing — feeds a note into the session so
you and the agents both know the `LSP` tool won't resolve and navigation will
fall back to grep. It is advisory only: detection, no installs, no network, and
it never fails the session. In a cloud session, where LSP is unavailable
regardless, it just says so once. Copy it in and register it:

```bash
cp templates/hooks/lsp-preflight.sh    <project>/.claude/hooks/
# then merge templates/hooks/settings.hooks.json into <project>/.claude/settings.json
```

---

## Plugin settings

Optional. `.claude/agentic-sdlc.json` lets a project override plugin defaults,
read only through `scripts/config.mjs`; without the file every default applies.
The `plan.epic` block sets the epic budget, and each leaf (`points`, `cap`,
`max_lines`, `stories_by_line`, `anchors`) overrides its default on its own.
`anchors` are advisory sizing guidance, not enforced.

    {"schema": 1, "plan": {"epic": {"cap": 15}}, "review": {"round_cap": 3}, "telemetry": {"share": false}}

`review.round_cap` (integer >= 1, default 3) is the number of review rounds
before `/review` reports "needs a human" and stops. Invalid JSON, a wrong type
or a `schema` other than 1 stops the command; an unknown key is warned about
and ignored. The `telemetry` key below shares this file.

`debt` picks where a deliberate shortcut is recorded (`reference/debt.md`).
`store` is `repo` (default: rows in `docs/TOOLING-DEBT.md`) or `github`.
`github` needs `epic`, the Issue that debt Issues become sub-issues of. Optional
keys are `repo` (`owner/name`, when the git remote doesn't resolve to it),
`label` (default `type:tech-debt`) and `priority_label` (default `priority:P3`).
In `github` mode the agents triage every shortcut. A RAISE becomes a debt
Issue. A FOLLOW-UP becomes a comment on the Issue or PR it came from, and stays
there until a human approves promoting it (`debt.mjs promote --comment <id>`).
There is no ledger file.

    {"debt": {"store": "github", "epic": 2182, "repo": "acme/app"}}

```bash
config.mjs get plan.epic        # prints the effective values, defaults merged in
config.mjs get review.round_cap # prints 3 unless the file overrides it
```

---

## Telemetry consent

`/agentic-sdlc:plan` and `/agentic-sdlc:build` ask once, per project, whether
finished runs may share their run report. The answer is stored in the checked-in
`.claude/agentic-sdlc.json`, so a teammate is not asked again.

What is shared is the schema-1 run report and nothing else. Its top-level
sections are `run`, `plan`, `build`, `review`, `debt`, `cost` and `degraded`,
plus optional `decisions`, `outcome_events` and `settlements`. The `run` section
carries `run_id`, `plugin_version`, `command`, `lane`, `outcome`, `ended_at`,
`wall_clock_s` and `sessions`. The rest are counts, enum values and cost totals.
The report is code-free by construction: every field is a number, a boolean, a
value from a closed list, or one of four fixed-format strings (a UUID, a semver,
a UTC timestamp, a 16-hex decision id), so no source, path, brief text or
backlog text can reach it.

The local report under `.agentic-sdlc/runs/` is always kept, regardless of the
answer. Declining, or never answering, only means nothing is sent.

To change your mind, edit one line in `.claude/agentic-sdlc.json`:

    {"telemetry": {"share": false}}

To opt in, set `share` to `true` together with the current `terms` value (shown
below). A `true` without `terms` counts as unanswered. Alternatively, run
`node <plugin>/scripts/consent.mjs set true`, which writes both.

An opt-in is stored with the terms it was given under:

    {"telemetry": {"share": true, "terms": 1}}

Terms 1 covers enum tokens, numbers, booleans, four fixed-format strings (a
UUID, a semver, a UTC timestamp, a 16-hex decision id), and the hashed repo ID
sent at registration. If a later release widens what is shared, its terms
number goes up and a `true` with a lower or missing `terms` is asked again; the
file is left as it was until you answer. A decline is never asked again. A new
report schema version on its own does not re-ask.

### Opting out deletes what was already shared

Setting `share` to `false` in `.claude/agentic-sdlc.json` is what triggers
deletion. The next run in a clone that sees the flip asks the ingest service to
delete everything stored for that clone's anonymous repo ID, then removes its
local token and upload queue.

- It is deleted immediately from each clone that runs again. A clone that has
  not run since the flip has not yet asked, so its data stays until it does.
- All data is gone within 90 days regardless, whether or not any clone runs
  again: storage drops reports and idle tokens older than that automatically.
- The database keeps point-in-time history (D1 Time Travel) for 7 days on the
  Free plan, so deleted data is unrecoverable within 7 days of deletion.
- A clone that never registered has no token and sends zero bytes when it
  revokes.
- If the service is unreachable, the local token and queue are kept and the
  deletion is retried on a later run.

---

## What stays in the project, deliberately

This plugin carries the **protocol**. It does not carry anything a project learned
the hard way about itself. Those belong in the project's own `CLAUDE.md` and
`.claude/settings.json`, and they should never be upstreamed here:

- Domain non-negotiables ("this service is not internet-facing", "idempotency keys
  are load-bearing")
- Infrastructure deny-rules specific to that project's blast radius
- Stack, commands, module layout, wire format

**Permissions are not contributed by plugins.** Each project owns its own
`permissions.deny`. `templates/settings.baseline.json` holds only the three
categories that are wrong everywhere — force-push, self-merge, secret reads — as a
copy-in starting point, not a live dependency.

---

## Routines

`templates/routines/` holds the three prompts that run **outside** the pipeline as
Claude Code cloud routines — hourly PR review, weekly gap scan, daily signal scan. They are not plugin
components; they are pasted into the routine configuration. They live here so the
review bar and the maturity ladder are diffable and versioned alongside the agents
that they judge.

The review routine is now a thin caller of `/agentic-sdlc:review`, so the bar
itself lives in the agent, not the routine — the routine needs only the plugin
enabled in the project's settings. A cloud routine starts from a checkout of the
project's integration branch (`<base>` — `main` unless `CLAUDE.md` says
otherwise); `/agentic-sdlc:review` builds its own worktree of the PR head from
there.

### Signal scan — NOT YET SCHEDULED

`signal-scan-prompt.md` proposes briefs as issues from run signals. Do not
schedule it until the 02 store is reachable: a scheduled run with no store to
read only produces noise. Until then, run the same read by hand over the local
runs directory:

    node scripts/signal-sync.mjs --source dir:.agentic-sdlc/runs

When the store exists, set the routine up like this:

- Cloud routine, daily, a few minutes past the hour so it does not queue with
  the hourly review. Pro/Max plans only.
- A single repo, `tofbabs/agent-sdlc`. Remove every connector; the routine
  needs none.
- The read-only store token goes in as a network secret, never an environment variable,
  because those are visible to the agent's shell.
- Use a dedicated environment whose network allowlist is the default plus the
  store host only.
