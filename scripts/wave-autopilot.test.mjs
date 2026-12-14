// Tests for the wave autopilot's merge decision. Run via scripts/wave-autopilot.test.sh.
// The script never merges here: every case is pure, or stops before any gh call.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'plugins', 'agentic-sdlc', 'scripts', 'wave-autopilot.mjs')
const { parseLatestRound, ciState, briefNumbers, claimsByPr, decide, touchesTests, main } = await import(SCRIPT)

const HEAD = 'abc1234def5678abc1234def5678abc1234def56'
const approved = `## Review — round 2\n- verdict: APPROVE\n- reviewed sha: ${HEAD}\n- gatekeeper: PASS`
const REPO = { full_name: 'o/r' }
const BASE = 'main'
const TEST_PATHS = ['tests/', 'apps/*/e2e/']
const pr = (over = {}) => ({ state: 'open', draft: false, base: { ref: BASE, repo: REPO }, head: { sha: HEAD, repo: REPO }, mergeable: true, labels: [], ...over })
const REVIEWER = 'review-bot'
const own = (body, at = '2026-11-20T10:00:00Z', login = REVIEWER) => ({ body, at, association: 'OWNER', login })
const ready = (over = {}) => ({ pr: pr(), round: parseLatestRound([own(approved)], REVIEWER), ci: 'green', threads: [], base: BASE, testPaths: TEST_PATHS, ...over })
const like = (got, want, why) => {
  for (const [k, v] of Object.entries(want)) assert.deepEqual(got[k], v, `${why ?? ''} ${k}`)
}

test('reads the latest unedited review by the reviewer across reviews and comments, whatever bullet style it uses', () => {
  const round = parseLatestRound([
    own(approved),
    own('## Review — round 1\n- verdict: REQUEST_CHANGES\n- reviewed sha: 1111111', '2026-11-20T09:00:00Z'),
    own('unrelated comment', '2026-11-20T11:00:00Z'),
    { ...own(approved.replace('round 2', 'round 8'), '2026-11-20T13:00:00Z'), state: 'DISMISSED' },
    { body: approved.replace('round 2', 'round 9'), at: '2026-11-20T12:00:00Z', association: 'NONE', login: REVIEWER },
    own(approved.replace('round 2', 'round 7'), '2026-11-20T12:30:00Z', 'owner-account'),
    { ...own(approved.replace('round 2', 'round 6'), '2026-11-20T12:45:00Z'), edited: true },
  ], REVIEWER)
  like(round, { round: 2, verdict: 'APPROVE', sha: HEAD, gatekeeper: 'PASS' })
  like(parseLatestRound([{ ...own('## Review — round 3\nverdict: approve\nreviewed sha: ' + HEAD + '\ngatekeeper: n/a'), association: 'COLLABORATOR' }], 'Review-Bot'),
    { round: 3, verdict: 'APPROVE', sha: HEAD, gatekeeper: 'N/A' })
})

test('judges CI on the newest run of each check, so a re-run success clears an older failure', () => {
  const old = { id: 1, name: 'Release note', status: 'completed', conclusion: 'failure' }
  const fresh = { id: 2, name: 'Release note', status: 'completed', conclusion: 'success' }
  assert.equal(ciState([old, fresh, { id: 3, name: 'QA', status: 'completed', conclusion: 'skipped' }]), 'green')
  assert.equal(ciState([fresh, { id: 4, name: 'QA', status: 'completed', conclusion: 'failure' }]), 'red')
  assert.equal(ciState([fresh, { id: 5, name: 'QA', status: 'in_progress', conclusion: null }]), 'pending')
  const detect = (id, workflow, conclusion) => ({ id, workflow, name: 'Detect changed surface', status: 'completed', conclusion })
  assert.equal(ciState([detect(1, 'ci.yml', 'failure'), detect(2, 'preview.yml', 'skipped')]), 'red')
  assert.equal(ciState([]), 'pending')
  assert.equal(ciState([fresh], [{ state: 'failure' }]), 'red')
  assert.equal(ciState([fresh], [{ state: 'pending' }]), 'pending')
})

test('reads the brief a PR claims from its wave branch or a closing keyword, not from a bare mention', () => {
  assert.deepEqual(briefNumbers({ head: { ref: 'feat/EPIC-42' }, body: '' }), [42])
  assert.deepEqual(briefNumbers({ head: { ref: 'fix/x' }, body: 'Fixes #42 and closes #43' }), [42, 43])
  assert.deepEqual(briefNumbers({ head: { ref: 'fix/y' }, body: 'Part of #42, see #<n>' }), [])
  const issues = { 42: ['brief'], 43: ['brief', 'wave:hold'], 44: ['brief'], 45: [] }
  const issueOf = (n) => ({ number: n, state: 'open', pr: false, labels: issues[n] })
  const open = (number, body) => ({ number, head: { ref: 'fix/z' }, body })
  assert.deepEqual(claimsByPr([open(1, 'Closes #42 and closes #43'), open(2, 'Closes #44, #45'), open(3, 'Closes #44')], issueOf), [
    { number: 1, briefs: [42, 43], labels: ['brief', 'wave:hold'], shared: [] },
    { number: 2, briefs: [44], labels: ['brief'], shared: [44] },
    { number: 3, briefs: [44], labels: ['brief'], shared: [44] },
  ])
})

test('merges an approved, green, mergeable PR, and holds only on what a person or a new round must clear', () => {
  like(decide(ready()), { merge: true })
  const held = {
    hold: ready({ labels: ['wave:hold'] }),
    prHold: ready({ pr: pr({ labels: [{ name: 'wave:hold' }] }) }),
    otherBase: ready({ pr: pr({ base: { ref: 'release', repo: REPO } }) }),
    fork: ready({ pr: pr({ head: { sha: HEAD, repo: { full_name: 'fork/r' } } }) }),
    gateFail: ready({ round: { ...ready().round, gatekeeper: 'FAIL' } }),
    noGateOnTests: ready({ round: { ...ready().round, gatekeeper: null }, files: ['tests/api/x.test.ts'] }),
    red: ready({ ci: 'red' }),
    conflict: ready({ pr: pr({ mergeable: false, mergeable_state: 'dirty' }) }),
    threadAfterApproval: ready({ threads: [{ id: 'T2', at: '2026-11-20T11:00:00Z' }] }),
  }
  for (const [why, input] of Object.entries(held)) like(decide(input), { merge: false, quiet: false }, why)
  const settling = {
    pending: ready({ ci: 'pending' }),
    computing: ready({ pr: pr({ mergeable: null }) }),
    draft: ready({ pr: pr({ draft: true }) }),
    newPush: ready({ pr: pr({ head: { sha: 'ffff' + HEAD.slice(4), repo: REPO } }) }),
    shortSha: ready({ round: { ...ready().round, sha: HEAD.slice(0, 7) } }),
    changes: ready({ round: { ...ready().round, verdict: 'REQUEST_CHANGES' } }),
    noRound: ready({ round: null }),
  }
  for (const [why, input] of Object.entries(settling)) like(decide(input), { merge: false, quiet: true }, why)
  like(decide(ready({ threads: [{ id: 'T1', at: '2026-11-20T09:30:00Z' }] })), { merge: true, resolve: ['T1'] })
  like(decide(ready({ round: { ...ready().round, gatekeeper: null }, files: ['scripts/x.mjs'] })), { merge: true })
})

test('test paths are globs: one-segment *, any-depth **/, and a trailing / for a whole tree', () => {
  const paths = ['tests/', 'apps/*/e2e/', '**/*.spec.*']
  assert.equal(touchesTests(['tests/a/b.js'], paths), true)
  assert.equal(touchesTests(['apps/web/e2e/login.ts'], paths), true)
  assert.equal(touchesTests(['apps/web/deep/e2e/x.ts'], paths), false)
  assert.equal(touchesTests(['src/a/b/c.spec.ts'], paths), true)
  assert.equal(touchesTests(['src/spec.md', 'testsuite/x.js'], paths), false)
})

test('trusts a round only from the reviewer login, never from the PR author, and nothing when none is set', () => {
  const forged = own(approved, '2026-11-20T10:00:00Z', 'owner-account')
  assert.equal(parseLatestRound([forged], REVIEWER), null)
  assert.equal(parseLatestRound([own(approved)], ''), null)
  assert.equal(parseLatestRound([own(approved)], 'review-bot[bot]'), null)
  like(decide(ready({ pr: pr({ user: { login: REVIEWER } }) })), { merge: false, quiet: false })
  like(decide(ready({ pr: pr({ user: { login: 'owner-account' } }) })), { merge: true })
  const dir = mkdtempSync(join(tmpdir(), 'wave-autopilot-'))
  const summary = join(dir, 'summary.md')
  const realLog = console.log
  const logged = []
  console.log = (m) => logged.push(String(m))
  try {
    for (const args of [[], ['--dry-run']]) {
      for (const blank of [undefined, '', '   ']) {
        writeFileSync(summary, '')
        logged.length = 0
        const env = { REPO: 'o/r', WAVE_AUTOPILOT: 'on', WAVE_REVIEWER_LOGIN: blank, GITHUB_STEP_SUMMARY: summary }
        assert.deepEqual(main(args, env, dir), { merged: [], skipped: [] })
        const lines = readFileSync(summary, 'utf8').trimEnd().split('\n')
        assert.equal(lines.length, 1)
        assert.ok(lines[0].includes('WAVE_REVIEWER_LOGIN'))
        assert.equal(lines[0].includes('(dry run)'), args.length > 0)
        assert.equal(logged.filter((m) => m.startsWith('::warning::')).length, 1)
      }
    }
  } finally {
    console.log = realLog
    rmSync(dir, { recursive: true, force: true })
  }
})

test('does nothing at all unless WAVE_AUTOPILOT is on', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wave-autopilot-'))
  const realLog = console.log
  console.log = () => {}
  try {
    for (const flag of [undefined, '', 'off', 'true']) {
      assert.deepEqual(main([], { REPO: 'o/r', WAVE_AUTOPILOT: flag }, dir), { merged: [], skipped: [] })
    }
  } finally {
    console.log = realLog
    rmSync(dir, { recursive: true, force: true })
  }
})

test("refuses to run on a consumer's broken config rather than guessing a base", () => {
  const dir = mkdtempSync(join(tmpdir(), 'wave-autopilot-'))
  mkdirSync(join(dir, '.claude'))
  writeFileSync(join(dir, '.claude', 'agentic-sdlc.json'), '{"wave":{"base":""}}')
  try {
    assert.throws(() => main([], { REPO: 'o/r', WAVE_AUTOPILOT: 'on' }, dir), /wave\.base/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
