# EPIC-17: Steward, part 3 of 3: coordinator reporting, wave.parallel, guard-hook template

- Brief: docs/briefs/steward.md
- Part: 3 of 3
- Depends on: EPIC-16
- Outcome: `steward.report: coordinator` sends run reports to a coordinator, `wave.parallel` sets briefs per worker run, and consuming projects get a guard-hook template that lets only the steward's sha-pinned squash merge into `wave.base` through.
- Status: STUB

## Architect handoffs
| ID | Question | Blocks | Status |
|----|----------|--------|--------|
| ARCH-1 | How does `steward.report: coordinator` discover the coordinator when a routine run sees no conversation? | STORY-17-1 | OPEN |

## Stories

### STORY-17-1: steward.report coordinator hook
- estimate: M
- depends_on: none

### STORY-17-2: wave.parallel wiring (briefs per worker run)
- estimate: S
- depends_on: none

### STORY-17-3: guard-hook template for the steward's merge (strict fields, base = wave.base)
- estimate: M
- depends_on: none
