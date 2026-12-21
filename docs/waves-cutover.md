# Moving a project onto the plugin's wave pipeline

For a project that runs waves from repo-local `wave`, `wave-phase` and
`pr-ready` skills, or one that wants waves for the first time. After the
cutover the whole pipeline comes from the plugin: `/agentic-sdlc:wave`,
`/agentic-sdlc:phase`, `/agentic-sdlc:pr-ready`, `/agentic-sdlc:routines`,
the steward and six cloud routines.

## 1. Write the config

Add the repo facts to `.claude/agentic-sdlc.json`. Every key is optional; a
missing key takes the default shown in `reference/wave.md` ("Repo facts").

```json
{
  "schema": 1,
  "wave": {
    "base": "staging",
    "install": "pnpm install --frozen-lockfile",
    "gate": "pnpm typecheck && pnpm lint && pnpm test && pnpm build",
    "test_paths": ["tests/", "apps/*/e2e/"],
    "budget_units": 32,
    "ops_label": "type:ops",
    "migrations": { "dir": "db/migrations", "pattern": "^(\\d+)_" },
    "human_critical": ["sets policy under the LEGAL epic"],
    "pr": { "skill": "ship-pr", "security_agent": "security-pass", "test_gatekeeper": "test-pyramid-check" }
  },
  "routines": { "environment_id": "env_…" }
}
```

`pr.skill`, `pr.security_agent` and `pr.test_gatekeeper` name the project's
own skill and agents; leave them `null` if it has none. `human_critical` adds
project-specific items to the generic list; it never replaces it.

## 2. Merging

Do not install the autopilot workflow (`templates/workflows/wave-autopilot.yml`)
or its variables: it is deprecated. A copy already installed keeps working
until the release that deletes `scripts/wave-autopilot.mjs` (EPIC-16), when it
must be removed. Merge with `/agentic-sdlc:steward` instead
(`reference/steward.md`).

## 3. Create the cloud environment

Create the environment the routines run in. Its setup script must install the
plugin, because cloud sessions don't load project-settings plugins:

```bash
claude plugin marketplace add tofbabs/agent-sdlc
claude plugin install agentic-sdlc@sanimara
```

Put its id in `routines.environment_id`.

**Keep one plugin version everywhere.** Two places run the plugin: the cloud
routines (whatever this setup script installs, which is the latest release)
and local sessions (the pin in `.claude/settings.json`). The reviewer writes
the `## Review — round <k>`, `reviewed sha:` and `gatekeeper:` lines and the
steward parses them, so a format change between versions holds every PR until
they agree. It fails closed: a PR is held, never merged on a misread round.
Keep the settings pin on the latest release.

## 4. Install the routines

From a local Claude Code session: `/agentic-sdlc:routines install`. It is
idempotent and prints every routine's URL. Then `/agentic-sdlc:routines status`.

## 5. Disable the old routines

Pause every routine that ran the same roles from the repo-local skills
(tick, plan/build worker, start, review, revise, pr-ready). Leave them paused
for one wave before deleting them.

## 6. Delete the local copies

Delete `.claude/skills/{wave,wave-phase,pr-ready}`, and any repo-local
`wave-autopilot.mjs` and its test. Point the project's agent instructions at
the plugin commands.

## 7. Move pointer briefs into their Issues

The plugin reads the brief from the Issue body (`reference/wave.md` → Brief
Issue) and refuses a body without a `## Problem` and a `## Scope` heading. A
project whose brief Issues only point at a file (`Brief: docs/briefs/<n>.md`
above the header lines) has every open brief refused at `start`. Before the
first plugin `start`, paste each open brief file's text into its Issue under
the `Lane:` / `Depends on:` / `Conflicts with:` lines. Keep the files: closed
briefs still link to them.

## 8. Check parity

Run `/agentic-sdlc:wave status` and one `/agentic-sdlc:wave tick`. The board
must match the one the old skill posted, and the tick must change no labels
on a quiet wave.
