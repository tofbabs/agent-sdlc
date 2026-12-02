# Tooling debt — triage, then record

Read by the architect, coder and driver when they take a deliberate shortcut,
and by `/build` when it ledgers plan-time debt. Speed now is fine **as long as
it is recorded**. An unrecorded shortcut becomes architecture by accident.

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/debt.mjs store   # repo | github
```

`debt.store` comes from `.claude/agentic-sdlc.json` (default `repo`).

---

## `repo` (default): the ledger file

Append to `docs/TOOLING-DEBT.md`:

```markdown
### <thing>
- Raised: <date> by <architect (ARCH-<n>) | coder (STORY-<id>) | driver>
- Current: <what we're doing instead>
- Risk: LOW | MEDIUM | HIGH
- Category: <debt_category> (run-report-categories.mjs)
- Address when: <concrete trigger — "before external users", "above 100 rps">
```

At plan time the architect writes these rows under `## Debt` in the backlog
file instead, and `plan-artifacts.mjs carry` moves them into the ledger on the
build branch (`reference/plan-artifacts.md`).

---

## `github`: triage every entry, then record it

No ledger file and no `## Debt` section: `carry` refuses a plan that has one.
GitHub is shared by every branch, so record each entry when you find it,
including at plan time. First give it exactly one verdict.

**RAISE**: a debt Issue, only when both hold:

1. **It is real now.** You can point at the code (`file:line`) that has the
   gap. It is not a guess about code that doesn't exist yet.
2. **A realistic failure would hurt.** It would hit users, money or credits,
   auth, security or privacy, content safety, data that users see, or the
   reliability of what is live, **and** its trigger is close: the stage the
   project is at now, or the next one.

**FOLLOW-UP**: anything worth remembering that is not a RAISE. Examples:
cleanups, test or harness niceties, evals and calibration, docs, a scale
trigger far off, production-only work while production is parked, or a gate
that is off by default. It stays a comment on the Issue or PR the work came
from. **Agents never promote a follow-up.** A human approves that.

**DROP**: nothing to act on, for example a shortcut a later story in the same
epic already removes, or one that duplicates an open debt Issue
(`debt.mjs list`). Say so in your report and record nothing.

When unsure between RAISE and FOLLOW-UP, choose FOLLOW-UP. A promotion costs
one command; a noise Issue costs every reader of the backlog.

```bash
D=${CLAUDE_PLUGIN_ROOT}/scripts/debt.mjs
node $D list                                    # open debt Issues; don't re-raise
node $D raise --title "<imperative fix>" --body-file <f> --origin <issue|PR>
node $D follow-up --origin <issue|PR> --title "<thing>" --body-file <f>
node $D promote --comment <id>                  # human-approved only
```

`--origin` is the Issue the work came from: the brief or story Issue, or the
PR when there is no Issue. Body, for both verdicts:

```markdown
**Problem:** <what is wrong now, 1-3 sentences>
**Evidence:** <file:line>
**Risk:** LOW | MEDIUM | HIGH: <what breaks, for whom>
**Category:** <debt_category> (run-report-categories.mjs)
**Trigger:** <observable condition that makes it urgent>
**Fix:** <1-2 sentences>
**Raised by:** <architect (ARCH-<n>) | coder (STORY-<id>) | driver>
```

A raised Issue gets `debt.label` and `debt.priority_label` (defaults
`type:tech-debt`, `priority:P3`) and becomes a sub-issue of `debt.epic`.
Report each verdict, with the URL `debt.mjs` printed, in your final report.

**Reviewers:** in github mode a shortcut with a follow-up comment or a debt
Issue counts as recorded. One with neither is the finding.
