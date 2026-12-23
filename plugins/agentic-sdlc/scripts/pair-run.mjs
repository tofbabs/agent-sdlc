#!/usr/bin/env node
//
// pair-run.mjs — runs one PAIR story's navigator ⇄ driver loop headless.
//
// WHY THIS IS A SCRIPT AND NOT THE ORCHESTRATOR
//
// Driven by hand, every alternation cost the orchestrator two full turns over its
// own ever-growing conversation (spawn, read status, spawn again) — on a measured
// 68-agent-turn epic that was ~75 orchestrator turns, on Opus, at the largest
// context in the run. None of those turns made a decision: the loop is
// "navigator, status, driver, repeat". So the loop lives here, each turn is a
// fresh `claude -p --agent …` process, and the orchestrator makes one call per
// story and wakes only for what needs judgment: a block, a failure, the landing.
//
// Resumable: the next role comes from `pair-log.mjs status`, so re-running after a
// crash or a usage limit continues where the story stopped.
//
// Exit codes: 0 complete · 10 blocked on an ARCH · 6 de-escalate (the navigator
// rejected nothing across N alternations; /build hands the story to SOLO) · 4
// alternation cap · 5 a turn failed (stderr says which; re-run to resume) · 7 this
// environment refuses the turns' tool calls (/build drives the pair in-session) · 2 usage.
//
// Zero dependencies, Node 22.

import { spawnSync } from 'node:child_process'
import { existsSync, appendFileSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PAIR_LOG = join(PLUGIN_ROOT, 'scripts', 'pair-log.mjs')
const REPORT_MAX_CHARS = 2000

const [, , storyId, ...rest] = process.argv
const flags = {}
for (let i = 0; i < rest.length; i++) {
  if (!rest[i].startsWith('--')) continue
  const key = rest[i].slice(2)
  const next = rest[i + 1]
  if (next === undefined || next.startsWith('--')) flags[key] = true
  else {
    flags[key] = next
    i++
  }
}

const USAGE = `usage:
  pair-run.mjs <STORY-ID> --worktree <dir> --base <epic branch | origin/<base>>
               [--claude <bin>] [--navigator-model <m>] [--driver-model <m>]
               [--turn-budget-usd <n>] [--gate <cmd>]
  Extra CLI args for every turn (permissions, settings): env PAIR_RUN_CLAUDE_ARGS.`

const die = (code, msg) => {
  process.stderr.write(`pair-run: ${msg}\n`)
  process.exit(code)
}

if (!storyId || storyId.startsWith('--')) die(2, USAGE)
if (typeof flags.worktree !== 'string' || typeof flags.base !== 'string') die(2, USAGE)
const cwd = resolve(flags.worktree)
if (!existsSync(cwd)) die(2, `worktree not found: ${cwd}`)

const claude = typeof flags.claude === 'string' ? flags.claude : 'claude'
const extraArgs = (process.env.PAIR_RUN_CLAUDE_ARGS || '').split(/\s+/).filter(Boolean)
const meterDir = join(cwd, '.agentic-sdlc', 'meter')

const status = () => {
  const r = spawnSync('node', [PAIR_LOG, 'status', storyId], { cwd, encoding: 'utf8' })
  if (r.status !== 0) die(2, `pair-log status failed: ${r.stderr.trim()}`)
  return Object.fromEntries(
    r.stdout
      .trim()
      .split(/\s+/)
      .map((kv) => kv.split('=')),
  )
}

// Headless turns get no permission prompts, so the pair-log write shape has to
// clear the allow-list itself (ARCH-1) — granted per-turn, scoped to this story's
// drafts dir, never as a standing project setting.
const draftsDir = (turnCwd) => {
  const r = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: turnCwd, encoding: 'utf8' })
  const top = r.status === 0 ? r.stdout.trim() : turnCwd
  return join(top, 'backlog', 'pair', storyId, 'drafts')
}

// Prompts carry the literal commands (no pipes, no heredocs, no $VARS) because
// the allow-list below matches literal text — a shape the prompt can't drift
// out of at runtime the way a paraphrase could.
const PROMPTS = {
  navigator: (drafts) =>
    `PAIR on ${storyId}. You are already in the story worktree, on the story branch off ${flags.base}; stay in it. Your only read of the pair log is \`node ${PAIR_LOG} read ${storyId} --role navigator\` (bounded: brief, STATE, last 2 entries, last commit); open source files as you need them. Review the last increment, write the failing tests for the next behaviour, refresh STATE. Write STATE to ${drafts}/state.md and the turn entry to ${drafts}/entry.md with the Write tool, both in one message, then run exactly one Bash call: \`node ${PAIR_LOG} state ${storyId} --from ${drafts}/state.md && node ${PAIR_LOG} append ${storyId} --role navigator --from ${drafts}/entry.md\` (add \`--rejected\` right after \`--role navigator\` if this turn rejected the last increment). No pipes, no heredocs, no $VARS in that command. All ACs green → close the story in this same turn per your CLOSE step${typeof flags.gate === 'string' ? ` (gate: \`${flags.gate}\`)` : ''} (scopes: \`git diff --stat ${flags.base}...HEAD\`; then \`node ${PAIR_LOG} session ${storyId} --set complete\`). Blocked → raise the ARCH, then \`node ${PAIR_LOG} session ${storyId} --set blocked --arch ARCH-<n>\`. Then stop.`,
  driver: (drafts) =>
    `PAIR driver turn on ${storyId}. You are already in the story worktree; stay in it. Your only read of the pair log is \`node ${PAIR_LOG} read ${storyId} --role driver\` (bounded: STATE, last 2 entries, last commit); open source files as you need them. Make the failing tests pass, implementing only what they demand; commit. Write the turn entry to ${drafts}/entry.md with the Write tool, then run exactly one Bash call: \`node ${PAIR_LOG} append ${storyId} --role driver --from ${drafts}/entry.md\`. No pipes, no heredocs, no $VARS in that command. Blocked → \`node ${PAIR_LOG} session ${storyId} --set blocked --arch ARCH-<n>\`. Then stop.`,
}

// A stray refusal (one heredoc, retried in an allowed shape) is routine, so a denial
// alone proves nothing. A denied turn that also left no commit, no verdict and no
// closing state got no work through, and every re-run would be refused the same way.
const head = () => spawnSync('git', ['rev-parse', '-q', '--verify', 'HEAD'], { cwd, encoding: 'utf8' }).stdout.trim()
const wasRefused = (turn, s) =>
  turn.denied.length > 0 &&
  s.session === 'active' &&
  (s.next === turn.role || (turn.head === head() && s.rejections === turn.rejections))

const totals = { turns: 0, cost_usd: 0 }
let lastNavigatorReport = ''

const runTurn = (role) => {
  const model = flags[`${role}-model`]
  const drafts = draftsDir(cwd)
  const prompt = PROMPTS[role](drafts)
  const args = ['-p', prompt, '--agent', `agentic-sdlc:${role}`, '--output-format', 'json']
  if (typeof model === 'string') args.push('--model', model)
  if (typeof flags['turn-budget-usd'] === 'string') args.push('--max-budget-usd', flags['turn-budget-usd'])
  // Scoped to exactly the pair-log write shape (ARCH-1) — read/state/append/session on
  // PAIR_LOG, Edit only inside this story's drafts dir. No `init`, no `Bash(node *)`, no
  // --dangerously-skip-permissions: the grant must not reach past what STORY-3-2 added.
  // Leading-slash doubling ("//" + absolute path) is the allow-list's own syntax for an
  // absolute path rule.
  args.push(
    '--allowedTools',
    `Bash(node ${PAIR_LOG} read *)`,
    `Bash(node ${PAIR_LOG} state *)`,
    `Bash(node ${PAIR_LOG} append *)`,
    `Bash(node ${PAIR_LOG} session *)`,
    `Edit(/${drafts}/**)`,
  )
  args.push(...extraArgs)

  const started = Date.now()
  const r = spawnSync(claude, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT },
  })
  let out = null
  try {
    out = JSON.parse(r.stdout)
  } catch {
    out = null
  }
  const cost = Number(out?.total_cost_usd) || 0
  totals.turns += 1
  totals.cost_usd += cost

  // tool_input (and tool_use_id) can carry the full denied command, body included —
  // never write those to the meter file. Only the tool name and a count are safe.
  const denials = Array.isArray(out?.permission_denials) ? out.permission_denials : []
  const denied_tools = denials.map((d) => d?.tool_name).filter((name) => typeof name === 'string')

  // One line per turn, so a run's measured cost is on disk without anyone having
  // to read a transcript — the evidence later cost cuts are argued from.
  try {
    mkdirSync(meterDir, { recursive: true })
    appendFileSync(
      join(meterDir, `pair-run-${storyId}.jsonl`),
      `${JSON.stringify({
        story: storyId,
        role,
        cost_usd: cost,
        num_turns: out?.num_turns ?? null,
        ms: Date.now() - started,
        ok: r.status === 0 && !out?.is_error,
        denied_count: denials.length,
        denied_tools,
      })}\n`,
    )
  } catch {
    // Metering is advisory; a read-only tree must not stop the story.
  }

  if (r.error) die(5, `${role} turn could not start ${claude}: ${r.error.message}`)
  if (r.status !== 0 || !out || out.is_error) {
    const why = (out?.result || r.stderr || r.stdout || '').trim().slice(0, 500)
    die(5, `${role} turn failed (exit ${r.status}) — re-run to resume.\n${why}`)
  }
  if (role === 'navigator') lastNavigatorReport = String(out.result || '')
  process.stderr.write(`pair-run: ${storyId} ${role} done ($${cost.toFixed(2)})\n`)
  return denied_tools
}

const finish = (code, s, extra = {}) => {
  process.stdout.write(
    `${JSON.stringify(
      {
        story: storyId,
        session: s.session,
        arch: s.arch,
        deescalate: s.deescalate === 'yes',
        alternation: s.alternation,
        agent_turns: totals.turns,
        cost_usd: Number(totals.cost_usd.toFixed(4)),
        navigator_report: lastNavigatorReport.slice(-REPORT_MAX_CHARS),
        ...extra,
      },
      null,
      2,
    )}\n`,
  )
  process.exit(code)
}

let ran = null
for (;;) {
  const s = status()
  if (s.session === 'complete') finish(0, s)
  if (s.session === 'blocked') finish(10, s)
  if (ran && wasRefused(ran, s)) {
    process.stderr.write(
      `pair-run: ${ran.role} turn was refused ${ran.denied.join(', ')} and landed nothing. Headless turns are not ` +
        'permitted here: continue with HEADLESS REFUSED in reference/pair-loop.md; do not re-run or widen permissions.\n',
    )
    finish(7, s, { denied_role: ran.role, denied_tools: [...new Set(ran.denied)] })
  }
  if (s.deescalate === 'yes') finish(6, s)
  // A turn that exits cleanly but never appends leaves `next` unchanged; without
  // this the loop would re-spawn the same role forever at full price.
  if (ran && s.next === ran.role) die(5, `${ran.role} turn made no pair-log entry — inspect, then re-run to resume`)
  const [n, cap] = s.alternation.split('/').map(Number)
  if (s.next === 'navigator' && n >= cap) finish(4, s)
  const before = { role: s.next, head: head(), rejections: s.rejections }
  ran = { ...before, denied: runTurn(s.next) }
}
