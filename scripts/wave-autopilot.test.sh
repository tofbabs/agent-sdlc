#!/usr/bin/env bash
#
# wave-autopilot.test.sh — the autopilot merges only what an approved round on
# the head, green CI and the configured base allow; pinned without calling gh.

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

node --test "$ROOT/scripts/wave-autopilot.test.mjs" || { printf '\nwave-autopilot tests failed\n' >&2; exit 1; }
printf '\nwave-autopilot tests passed\n'
