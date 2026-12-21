#!/usr/bin/env node
// Reads a brief Issue body: header lines plus the Problem and Scope headings.
// Pure: no network, no gh.

const LANES = ['standard', 'fast'];

const field = (body, label) => {
  const m = new RegExp(`^${label}:[ \\t]*(.*?)[ \\t]*$`, 'm').exec(body);
  return m ? m[1] : null;
};

// An em dash stands for "none" so the line is never left blank. Anything
// else must be strictly #N, comma- or space-separated; a guess here would
// schedule the wrong work.
const refs = (value) => {
  if (value === '—') return [];
  const parts = value.split(/[,\s]+/).filter(Boolean);
  if (!parts.every((p) => /^#\d+$/.test(p))) return null;
  return parts.map((p) => Number(p.slice(1)));
};

const fail = (error) => ({ ok: false, error });

// The body is the brief, so a body without a problem and a scope is not one;
// the em dash in `## Scope — in` is why the match stops at the word.
const hasHeading = (body, word) => new RegExp(`^##[ \\t]+${word}\\b`, 'm').test(body);

export function parseBriefIssue(body) {
  const lane = field(body, 'Lane');
  if (lane === null || lane === '') return fail('missing-lane');
  if (!LANES.includes(lane)) return fail('unknown-lane');
  const dep = field(body, 'Depends on');
  if (dep === null || dep === '') return fail('missing-depends-on');
  const dependsOn = refs(dep);
  if (!dependsOn) return fail('bad-depends-on');
  const con = field(body, 'Conflicts with');
  if (con === null || con === '') return fail('missing-conflicts-with');
  const conflictsWith = refs(con);
  if (!conflictsWith) return fail('bad-conflicts-with');
  if (!hasHeading(body, 'Problem')) return fail('missing-problem');
  if (!hasHeading(body, 'Scope')) return fail('missing-scope');
  // Free text (S/M/L or a unit count): the budget rule interprets it, not the parser.
  const effort = field(body, 'Effort') || null;
  return { ok: true, lane, effort, dependsOn, conflictsWith };
}

// Either Issue may be the only one to have declared the clash, so both sides
// are consulted.
export function conflicts(issues, a, b) {
  return !!(issues[a]?.conflictsWith?.includes(b) || issues[b]?.conflictsWith?.includes(a));
}
