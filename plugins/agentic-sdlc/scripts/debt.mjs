#!/usr/bin/env node
//
// debt.mjs — record a deliberate shortcut where the project keeps its debt.
//
// WHY THIS EXISTS
//
// With `debt.store: repo` (the default) shortcuts are rows in
// docs/TOOLING-DEBT.md, appended by the agents themselves. That ledger is a
// shared file every branch appends to, so it conflicts, and nothing stops it
// growing: a consuming project measured ~600 rows, of which 16 still mattered
// when it was triaged. `debt.store: github` keeps debt out of the repo, and
// the agent's triage verdict decides where each entry goes
// (reference/debt.md):
//
//   raise      a debt Issue, a sub-issue of the configured debt epic
//   follow-up  a comment on the Issue or PR the work came from; it stays
//              there unless a human approves promoting it
//   promote    a follow-up comment → a debt Issue, once a human approved it
//
// Only `gh api` REST routes: cloud sessions block GraphQL
// (scripts/check-gh-rest-only.sh). DEBT_GH overrides the binary for tests.
// Zero dependencies, Node 22.

import { readFileSync, realpathSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { readConfig, ConfigError } from './config.mjs'

export const MARKER = '<!-- agentic-sdlc:follow-up -->'
const PROMOTED_RE = /<!-- agentic-sdlc:follow-up promoted=#(\d+) -->/
const TITLE_RE = /^\*\*Follow-up \(not promoted\):\*\* (.+)$/m
const FOOTER_RE = /\n*<sub>Follow-up logged by agentic-sdlc\.[^\n]*<\/sub>\s*$/

export function followUpBody(title, body) {
  return [
    MARKER,
    `**Follow-up (not promoted):** ${title}`,
    '',
    body.trim(),
    '',
    "<sub>Follow-up logged by agentic-sdlc. It stays here unless a human approves promoting it to a debt Issue (`debt.mjs promote --comment <id>`, the number at the end of this comment's link).</sub>",
  ].join('\n')
}

// null when the comment is not a follow-up; { promoted: n } when it already was.
export function parseFollowUp(text) {
  const done = PROMOTED_RE.exec(text)
  if (done) return { promoted: Number(done[1]) }
  if (!text.startsWith(MARKER)) return null
  const t = TITLE_RE.exec(text)
  if (!t) return null
  const body = text.slice(t.index + t[0].length).replace(FOOTER_RE, '').trim()
  return { title: t[1].trim(), body }
}

export function issueBody(body, { epic, origin, promotedFrom }) {
  const trail = [`Debt epic: #${epic}`]
  if (origin) trail.push(`Raised from: #${origin}`)
  if (promotedFrom) trail.push(`Promoted from: ${promotedFrom}`)
  return `${body.trim()}\n\n---\n${trail.join('\n')}\n`
}

function die(msg, code = 2) {
  process.stderr.write(`debt: ${msg}\n`)
  process.exit(code)
}

function gh(args, input) {
  const r = spawnSync(process.env.DEBT_GH || 'gh', ['api', ...args], {
    encoding: 'utf8',
    input: input === undefined ? undefined : JSON.stringify(input),
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    timeout: 30_000,
  })
  if (r.error || r.status !== 0) return { ok: false, err: (r.stderr || String(r.error || '')).trim() }
  try {
    return { ok: true, data: r.stdout.trim() ? JSON.parse(r.stdout) : null }
  } catch {
    return { ok: false, err: 'gh returned non-JSON output' }
  }
}

function must(res, what) {
  if (!res.ok) die(`${what} failed: ${res.err || 'gh exited non-zero'}`, 1)
  return res.data
}

function raise(cfg, repo, { title, body, origin, promotedFrom }) {
  const { epic, label, priority_label } = cfg
  const issue = must(
    gh(['-X', 'POST', `repos/${repo}/issues`, '--input', '-'], {
      title,
      body: issueBody(body, { epic, origin, promotedFrom }),
      labels: [label, priority_label],
    }),
    'creating the debt Issue',
  )
  const link = gh(['-X', 'POST', `repos/${repo}/issues/${epic}/sub_issues`, '--input', '-'], { sub_issue_id: issue.id })
  if (!link.ok) die(`created #${issue.number} (${issue.html_url}) but could not link it to epic #${epic}: ${link.err}`, 1)
  return issue
}

function parseArgs(argv) {
  const flags = {}
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) die(`unexpected argument: ${argv[i]}`)
    flags[argv[i].slice(2)] = argv[++i]
  }
  return flags
}

function issueNo(v, name) {
  if (!/^\d+$/.test(v ?? '')) die(`--${name} must be an Issue or PR number`)
  return Number(v)
}

function text(flags) {
  if (flags['body-file']) return readFileSync(flags['body-file'], 'utf8')
  if (flags.body) return flags.body
  die('give --body-file <path> or --body <text>')
}

const USAGE = `usage:
  debt.mjs store
  debt.mjs list
  debt.mjs raise     --title <t> (--body-file <f> | --body <b>) [--origin <issue|pr>]
  debt.mjs follow-up --origin <issue|pr> --title <t> (--body-file <f> | --body <b>)
  debt.mjs promote   --comment <id> [--title <t>]`

function main([cmd, ...argv]) {
  const flags = parseArgs(argv)
  let cfg
  try {
    cfg = readConfig(flags.cwd ?? process.cwd()).debt
  } catch (e) {
    if (e instanceof ConfigError) die(e.message)
    throw e
  }
  if (cmd === 'store') return console.log(cfg.store)
  if (!['list', 'raise', 'follow-up', 'promote'].includes(cmd)) die(USAGE)
  if (cfg.store !== 'github') {
    if (cmd === 'list') return console.log('debt.store is repo: known debt is docs/TOOLING-DEBT.md')
    die('debt.store is repo — append the entry to docs/TOOLING-DEBT.md instead (reference/debt.md)')
  }
  const repo = cfg.repo ?? '{owner}/{repo}'

  if (cmd === 'list') {
    const q = new URLSearchParams({ labels: cfg.label, state: 'open', per_page: '100' })
    const issues = must(gh([`repos/${repo}/issues?${q}`]), 'listing debt Issues')
    for (const i of issues) if (!i.pull_request) console.log(`#${i.number} ${i.title}`)
    return
  }

  if (cmd === 'raise') {
    if (!flags.title) die('--title is required')
    const origin = flags.origin === undefined ? undefined : issueNo(flags.origin, 'origin')
    return console.log(raise(cfg, repo, { title: flags.title, body: text(flags), origin }).html_url)
  }

  if (cmd === 'follow-up') {
    const origin = issueNo(flags.origin, 'origin')
    if (!flags.title) die('--title is required')
    const c = must(
      gh(['-X', 'POST', `repos/${repo}/issues/${origin}/comments`, '--input', '-'], { body: followUpBody(flags.title, text(flags)) }),
      `commenting on #${origin}`,
    )
    return console.log(c.html_url)
  }

  // promote — run only on a human's say-so (reference/debt.md)
  const id = issueNo(flags.comment, 'comment')
  const c = must(gh([`repos/${repo}/issues/comments/${id}`]), `reading comment ${id}`)
  const f = parseFollowUp(c.body ?? '')
  if (!f) die(`comment ${id} is not an agentic-sdlc follow-up`)
  if (f.promoted) die(`comment ${id} was already promoted to #${f.promoted}`)
  const origin = Number(String(c.issue_url).split('/').pop()) || undefined
  const title = flags.title ?? f.title
  const issue = raise(cfg, repo, { title, body: f.body, origin, promotedFrom: c.html_url })
  const marked = `<!-- agentic-sdlc:follow-up promoted=#${issue.number} -->\n**Follow-up — promoted to #${issue.number}:** ${title}\n\n${f.body}\n`
  const upd = gh(['-X', 'PATCH', `repos/${repo}/issues/comments/${id}`, '--input', '-'], { body: marked })
  if (!upd.ok) process.stderr.write(`debt: promoted to #${issue.number} but could not mark comment ${id}: ${upd.err}\n`)
  console.log(issue.html_url)
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(process.argv.slice(2))
}
