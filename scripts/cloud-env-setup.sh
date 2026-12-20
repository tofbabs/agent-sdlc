#!/usr/bin/env bash
#
# Setup script for the cloud environment this repo's wave routines run in.
# Paste it into the environment's "Setup script" box.
#
# Cloud sessions don't load plugins from project settings, so the routines
# would otherwise have no /agentic-sdlc:* commands. It installs the RELEASED
# tag that .claude/settings.json pins, never main, so the pipeline that builds
# this repo is always the last release, the same rule a local session follows.
# The pin is read from main on GitHub because the setup script may run before
# the checkout exists.

set -euo pipefail

REPO=tofbabs/agent-sdlc
ref=$(curl -fsSL "https://raw.githubusercontent.com/$REPO/main/.claude/settings.json" \
  | grep -oE '"ref": *"v[0-9][^"]*"' | head -1 | grep -oE 'v[0-9][^"]*')
[ -n "$ref" ] || { echo "cloud-env-setup: no plugin ref in .claude/settings.json" >&2; exit 1; }

claude plugin marketplace add "$REPO#$ref"
claude plugin install agentic-sdlc@sanimara
echo "cloud-env-setup: agentic-sdlc $ref installed"
