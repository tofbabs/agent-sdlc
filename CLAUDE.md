# agent-sdlc — builds itself

This repository is the `agentic-sdlc` plugin, and it is planned and built with
that same plugin. `.claude/settings.json` enables `agentic-sdlc@sanimara` from
this repo, pinned to the **latest released tag**. release-please moves the pin
in every release PR. So the pipeline running here is always the last release,
never the branch you are editing.

**Always run before opening a PR:** `./scripts/preflight.sh`

**Integration branch:** `main`

## The loop

The wave drives this repo the same way it drives a consuming project: the
routines plan, build, review and revise, and a PR merges only after review.

1. Write a brief from `templates/brief.md` as a GitHub Issue: the Issue body is
   the brief, opening with the `Lane:` / `Depends on:` / `Conflicts with:`
   lines (`reference/wave.md` → Brief Issue). Label it `brief` and one
   `priority:P0..P3`. It is the only document written by hand. New briefs are
   never files; `docs/briefs/` keeps the ones written before the switch.
2. The wave picks it up (`/agentic-sdlc:wave start`, or the start routine). The
   plan/build routine writes `backlog/EPIC-<issue>.md` or `FAST-<issue>.md` and
   opens one PR to `main`.
3. The review routine posts `Review — round <k>`; the revise routine closes its
   findings. GitHub refuses an approval on your own PR, so the verdict lives in
   the round comment, which is what the steward reads.
4. The steward squash-merges an approved, green PR. Releases stay human:
   merging the release-please PR is the gate.

Wave settings live in `.claude/agentic-sdlc.json` (base `main`, gate
`./scripts/preflight.sh`). The routines run in a cloud environment whose setup
script is `scripts/cloud-env-setup.sh`; it installs the pinned release, never
`main`. Install or update the routines with `/agentic-sdlc:routines install`
from a local session.

By hand, the same loop is `/agentic-sdlc:plan` → `/agentic-sdlc:build EPIC-<n>`
→ `/agentic-sdlc:review <PR-n>` (`--fast` for the lean lane).

To dogfood an **unreleased** change to the plugin itself, start a session with
`claude --plugin-dir ./plugins/agentic-sdlc`. Never point the checked-in pin at
a branch or at the working tree.

## Conventions

- **The PR title is the release.** PRs squash-merge, and release-please reads
  the subject. Use Conventional Commits. A PR that touches `plugins/**` must be
  `feat:` or `fix:` (`feat!:` when a consuming project has to act). Otherwise
  the change ships to nobody, and CI fails it.
- **Never hand-edit version files:** `plugin.json`, `version.txt`,
  `.release-please-manifest.json`, and the `ref` in `.claude/settings.json`.
  release-please writes all four, and preflight checks that they agree.
- **The agent boot path has a size budget.** It covers `agents/*.md` and
  `commands/*.md`, the budget can only shrink (`scripts/size-budget.json`), and
  protocol that is only sometimes needed belongs in `reference/`, which is
  loaded on demand.
- **Shipped scripts are tested.** `plugins/agentic-sdlc/scripts/*.mjs` each have
  a `scripts/<name>.test.sh` that preflight and CI run. Use plain Node, with no
  dependencies.
- **The signal routine proposes briefs as issues; humans write them.** An
  issue it files is a prompt for a hand-written brief, never a task to start
  coding from.
- **Keep project-specific knowledge out of `plugins/`.** What one consuming
  project learned about itself stays in that project.
- **Comments say why, never what.**
- The templates in `templates/` are what consuming projects copy. This repo
  uses them in place (the hooks run from `templates/hooks/`) and does not keep
  copies. Copies here would drift exactly the way the plugin exists to prevent.

## Layout

See the "Repository layout" section of `CONTRIBUTING.md`. Backlog files live in
`backlog/`, briefs in `brief` Issues (older ones in `docs/briefs/`), ADRs in `docs/adr/` (created by the
architect on the first one-way door). Tooling debt lives in GitHub Issues, as in
a consuming project with `debt.store: github`: every shortcut is triaged
(`reference/debt.md`), a RAISE becomes a `type:tech-debt` sub-issue of the
Tooling debt epic #76, a FOLLOW-UP is a comment on its origin Issue or PR, and
known gaps come from `debt.mjs list`. Never recreate `docs/TOOLING-DEBT.md`; the
old ledger is in git history at `8f44096`.
