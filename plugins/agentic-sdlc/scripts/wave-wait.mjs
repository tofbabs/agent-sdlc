// Reads a brief's newest wave-wait marker and says whether its wait is over,
// from a pre-fetched payload (stdin, or a file path argument):
//   {comments, now, after_ref?}
// comments are the Issue's comments (bodies or {body}), oldest first. after_ref
// is the evidence for the marker's `after=` ref, fetched by the command:
//   #n  → the `issues/<n>` payload, for a PR too: {state, state_reason?, pull_request?: {merged_at}}
//   tag → {exists}
// Never calls gh, so a tick and a start reach the same answer from one payload.
//
// The build worker posts the marker when the plan's next story can't start yet
// for a reason no person has to act on (a date, a data window, a release):
//   <!-- wave-wait until=<YYYY-MM-DD> after=<#n|tag|-> -->
import { readFileSync } from 'node:fs';

const MARKER = /<!--\s*wave-wait\s+([^>]*?)\s*-->/g;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const bodyOf = (c) => (typeof c === 'string' ? c : c?.body ?? '');

export function newestMarker(comments) {
  const all = (comments ?? []).flatMap((c) =>
    [...bodyOf(c).matchAll(MARKER)].map((m) => Object.fromEntries([...m[1].matchAll(/(\w+)=(\S+)/g)].map((a) => [a[1], a[2]]))),
  );
  return all[all.length - 1] ?? null;
}

// A ref that GitHub closed as anything but completed will never complete, so
// it is a failed wait for a person to look at, not a wait that runs forever.
function refState(after, ev) {
  if (after.startsWith('#')) {
    if (!ev || typeof ev.state !== 'string') return 'unknown';
    if (ev.pull_request?.merged_at) return 'holds';
    if (ev.state !== 'closed') return 'pending';
    // A merged PR reports no state_reason either; only merged_at completes a PR.
    if (ev.pull_request) return 'failed';
    return ev.state_reason === 'completed' ? 'holds' : 'failed';
  }
  if (!ev || typeof ev.exists !== 'boolean') return 'unknown';
  return ev.exists ? 'holds' : 'pending';
}

export function evaluate({ comments, now, after_ref: ev }) {
  const nowMs = Date.parse(now);
  if (Number.isNaN(nowMs)) throw new Error('now must be an ISO-8601 timestamp');
  const m = newestMarker(comments);
  if (!m) return { ok: true, waiting: false };
  const after = m.after && m.after !== '-' ? m.after : null;
  // A marker the tick can't check could never release itself; reporting it
  // keeps the brief from sitting in the ledger with a Needs nobody can clear.
  // Round-trip: Date rolls 2026-02-30 over to 2 March, which would release early.
  const d = new Date(`${m.until}T00:00:00Z`);
  if (!DATE.test(m.until ?? '') || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== m.until) {
    return { ok: false, error: 'until-malformed', waiting: true, until: m.until ?? null, after };
  }
  const needs = after ? `until ${m.until} after ${after}` : `until ${m.until}`;
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const dateHolds = today >= m.until;
  const ref = after ? refState(after, ev) : 'holds';
  if (ref === 'unknown') return { ok: false, error: 'after-ref-missing', waiting: true, until: m.until, after, needs };
  if (ref === 'failed') return { ok: true, waiting: true, until: m.until, after, needs, released: false, failed: `${after} closed without completing` };
  return { ok: true, waiting: true, until: m.until, after, needs, released: dateHolds && ref === 'holds' };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const raw = readFileSync(process.argv[2] ?? 0, 'utf8');
    console.log(JSON.stringify(evaluate(JSON.parse(raw))));
  } catch (e) {
    console.error(`wave-wait: ${e.message}`);
    process.exit(2);
  }
}
