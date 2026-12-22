# FAST-89: Keep the install version pin in docs/setup.md from going stale
- Outcome: the tag in docs/setup.md moves with each release-please PR, with no hand edit.
- Status: DONE
- Artifacts: Issue #89
- Lane: fast — recommended fast (rubric 1): no floor fired and 0 PAIR stories, lane is fast

## Tasks

### T89-1: Add docs/setup.md as a generic release-please extra-file   [S]
- files: release-please-config.json, docs/setup.md
- select: risk_class=none@brief:L1 one_way_doors=0@brief:L1 existing_pattern=yes@brief:L1 modules_crossed=2@brief:L1 review_bounced=no@brief:L1 risk_kind=code@brief:L1
- done when: `release-please-config.json` lists `{ "type": "generic", "path": "docs/setup.md" }`, and both tag lines (16, 30) sit inside `<!-- x-release-please-start-version -->` / `<!-- x-release-please-end -->` markdown comments; setup.md otherwise renders unchanged.
- notes: Chose the extra-file option (keeps the snippet copy-pasteable). The JSON snippet cannot hold an inline marker, so use block markers, not the same-line marker. Put the start marker before the opening fence and the end marker after the closing fence, one pair per code block, so nothing sits inside the fence. The generic updater swaps only the semver digits and leaves the `v` prefix, as in .claude/settings.json. Do not hand-bump setup.md to v0.2.17; the first release PR moves it. Extend the "$comment" in the config to mention the second pin.

## Review note
- PR title `docs:` (nothing under plugins/**). It touches release-please-config.json (release config), so a person should look at it before merge.
- Dropped a preflight assertion for setup.md: it would fail the gate on main until the first release PR moves the file, and the brief does not ask for it.
