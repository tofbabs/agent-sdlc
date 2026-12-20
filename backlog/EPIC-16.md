# EPIC-16: Steward, part 2 of 3: routine, one Ready definition, autopilot runtime removed

- Brief: docs/briefs/steward.md
- Part: 2 of 3
- Depends on: EPIC-15
- Outcome: the steward runs as an installed routine (hourly plus review-submitted and PR-closed hooks), pr-ready's "Ready" points at the steward's merge conditions, and the autopilot script, tests, workflow template and CI references are gone.
- Status: STUB

## Architect handoffs
| ID | Question | Blocks | Status |
|----|----------|--------|--------|
| ARCH-1 | Should the steward's merge-ready check also run in the tick's tick-on-approve fast path, or only in its own routine? | STORY-16-3 | OPEN |

## Stories

### STORY-16-1: pr-ready "Ready" references the steward's merge conditions
- estimate: S
- depends_on: none

### STORY-16-2: delete the autopilot runtime and its CI references
- estimate: S
- depends_on: none
- PR type: `feat!:` with a `BREAKING CHANGE:` footer listing the consuming project's steps; release with or after STORY-16-3 (EPIC-15 ARCH-1).

### STORY-16-3: steward routine template in wave-routines.json, installed by /agentic-sdlc:routines
- estimate: M
- depends_on: STORY-16-1
