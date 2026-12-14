---
description: Run delivery waves of brief Issues through plan → build → review → revise. start [--briefs], tick, status, pause, plan, deferred, decide, resume, autopilot on|off|status.
allowed-tools: Read, Write, Bash(cat:*), Bash(node:*), Bash(gh api:*), Bash(gh run:*)
argument-hint: start [--briefs <n>,<n>] | tick | status | pause | plan --wave <N> --briefs <n>,<n> | deferred | decide | resume <n> | autopilot on|off|status
---

`$ARGUMENTS` names the subcommand. Read `${CLAUDE_PLUGIN_ROOT}/reference/wave.md` (Conventions and Repo facts first) and follow its section for that subcommand exactly. GitHub is the only state; never merge.
