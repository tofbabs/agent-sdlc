#!/usr/bin/env node
// Wave autopilot — squash-merges approved wave brief PRs, when (and only when)
// the repo variable WAVE_AUTOPILOT is `on` (reference/wave.md "Autopilot"). Run
// by the consuming repo's copy of templates/workflows/wave-autopilot.yml; never
// by an agent (agents never merge).
//
// Every open PR to the wave base (`wave.base` in .claude/agentic-sdlc.json,
// read from the working directory) that belongs to an open `brief` Issue is a
// candidate, whatever its phase or wave labels say: an approved PR merges even
// if its brief was deferred or blocked. What is checked against the PR's
// current head:
//   • latest `## Review — round <k>`, written by the login in WAVE_REVIEWER_LOGIN
//     (unset or blank: nothing merges) and never edited since, is APPROVE on the
//     head sha, and its author is not the PR's author
//   • its `gatekeeper:` line is PASS or n/a (or absent and no file matching
//     `wave.test_paths` touched)
//   • CI green — newest run of each workflow + check name, as the wave skill defines it
//   • open, not draft, on the wave base, mergeable
//   • no review thread opened after the approving round is left unresolved;
//     threads opened before it were seen by that round and are resolved here
//   • no `wave:hold` label on the PR or the brief Issue (the explicit stop)
// The merge is pinned to the verified head sha, so a push in between fails it.
//
// Two tokens: every read and comment uses GH_TOKEN (the job's GITHUB_TOKEN);
// only the merge itself uses MERGE_TOKEN (a PAT, so the push to the base
// triggers workflows such as release-please). The PAT has no Checks access, so it must not read.
//
//   REPO=owner/name WAVE_AUTOPILOT=on WAVE_REVIEWER_LOGIN=… GH_TOKEN=… MERGE_TOKEN=… node wave-autopilot.mjs [--dry-run]
import { execFileSync } from "node:child_process";
import { appendFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { readConfig } from "./config.mjs";

const HOLD = "wave:hold";
const BRIEF = "brief";

const TRUSTED = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

const sameLogin = (a, b) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Highest `## Review — round <k>` across review and comment bodies; ties go to
 * the newest. Only rounds written by `reviewer` (the WAVE_REVIEWER_LOGIN, an
 * exact case-insensitive match) with write access count, so a comment shaped
 * like an APPROVE round, even from the owner account other routines share,
 * can't trigger a merge. A blank `reviewer` counts nothing. An edited round
 * counts nothing either: the author check holds only for who first wrote it,
 * any writer can edit a comment, and an edit keeps the old timestamp.
 */
export function parseLatestRound(items, reviewer = "") {
  let best = null;
  for (const { body = "", at = "", association, state, login, edited } of items) {
    if (edited || !TRUSTED.has(association) || ["DISMISSED", "PENDING"].includes(state) || !sameLogin(login, reviewer.trim())) continue;
    const m = body.match(/^#{2,3}\s*Review\s*[—–-]\s*round\s+(\d+)/im);
    if (!m) continue;
    const round = Number(m[1]);
    if (best && (round < best.round || (round === best.round && at < best.at))) continue;
    const field = (key) => body.match(new RegExp(`^\\s*[-*]?\\s*${key}:\\s*\`?([A-Za-z0-9/_]+)`, "im"))?.[1] ?? null;
    best = {
      round,
      at,
      login,
      verdict: field("verdict")?.toUpperCase() ?? null,
      sha: field("reviewed sha"),
      gatekeeper: field("gatekeeper")?.toUpperCase() ?? null,
    };
  }
  return best;
}

/**
 * green | red | pending from check runs (only the newest run of each workflow +
 * name counts: workflows reuse job names, so a newer skipped run from another
 * workflow must not hide a failure) and legacy commit statuses (already newest-per-context from the API).
 */
export function ciState(runs, statuses = []) {
  if (statuses.some((s) => s.state === "failure" || s.state === "error")) return "red";
  if (statuses.some((s) => s.state === "pending")) return "pending";
  const newest = new Map();
  for (const r of runs) {
    const key = `${r.workflow ?? ""}::${r.name}`;
    if (!newest.has(key) || r.id > newest.get(key).id) newest.set(key, r);
  }
  const latest = [...newest.values()];
  if (latest.some((r) => r.status === "completed" && ["failure", "cancelled", "timed_out", "action_required", "startup_failure", "stale"].includes(r.conclusion))) return "red";
  if (latest.length === 0 || latest.some((r) => r.status !== "completed")) return "pending";
  return "green";
}

/** Brief Issue numbers a PR claims: its wave branch, or a closing keyword in the body (not a bare mention). */
export function briefNumbers(pr) {
  const out = new Set();
  const branch = pr.head?.ref?.match(/^feat\/(?:EPIC|FAST)-(\d+)$/);
  if (branch) out.add(Number(branch[1]));
  for (const m of (pr.body ?? "").matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)\b/gi)) out.add(Number(m[1]));
  return [...out];
}

/**
 * One entry per open PR that claims at least one open `brief` Issue, with the
 * union of every claimed brief's labels (so `wave:hold` on any of them holds the
 * PR) and the claimed briefs that another open PR claims too (`shared`: skip).
 */
export function claimsByPr(prs, issueOf) {
  const byBrief = new Map();
  const byPr = new Map();
  for (const p of prs) {
    for (const n of briefNumbers(p)) {
      const i = issueOf(n);
      if (!i || i.pr || i.state !== "open" || !i.labels.includes(BRIEF)) continue;
      byBrief.set(n, (byBrief.get(n) ?? 0) + 1);
      byPr.set(p.number, [...(byPr.get(p.number) ?? []), i]);
    }
  }
  return [...byPr].map(([number, issues]) => ({
    number,
    briefs: issues.map((i) => i.number),
    labels: [...new Set(issues.flatMap((i) => i.labels))],
    shared: issues.filter((i) => byBrief.get(i.number) > 1).map((i) => i.number),
  }));
}

// `wave.test_paths` globs: `*` stays inside one path segment, `**/` matches any
// leading directories, and a trailing `/` matches everything below it.
export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (glob.startsWith("**/", i)) { re += "(?:.*/)?"; i += 2; }
    else if (glob.startsWith("**", i)) { re += ".*"; i += 1; }
    else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}${glob.endsWith("/") ? "" : "$"}`);
}

export const touchesTests = (files, testPaths) => {
  const res = testPaths.map(globToRegExp);
  return files.some((f) => res.some((re) => re.test(f)));
};

/**
 * Merge or not, and why. `quiet` reasons are normal pipeline states (not yet
 * approved, a push since the approval, CI or mergeability settling): no hold
 * comment. The rest need a person or another agent round.
 * `threads` are the PR's unresolved review threads ({ id, at } where `at` is the
 * thread's newest comment). The approving round saw every thread whose last word
 * came before it, so those are returned in `resolve`; a thread opened or replied
 * to after it holds the merge.
 */
export function decide({ pr, labels = [], round, ci, threads = [], files = [], base, testPaths }) {
  const no = (reason, quiet = false) => ({ merge: false, reason, quiet });
  if (labels.includes(HOLD) || pr.labels?.some((l) => l.name === HOLD)) return no(`\`${HOLD}\` label`);
  if (pr.state !== "open") return no("PR is not open");
  if (pr.draft) return no("PR is a draft", true);
  if (pr.base?.ref !== base) return no(`base is ${pr.base?.ref}, not ${base}`);
  if (pr.head.repo?.full_name !== pr.base.repo?.full_name) return no("head is a fork");
  if (!round) return no("no `## Review — round <k>` yet", true);
  if (sameLogin(round.login, pr.user?.login)) return no(`round ${round.round} was written by the PR author (${pr.user.login})`);
  if (round.verdict !== "APPROVE") return no(`round ${round.round} verdict is ${round.verdict ?? "missing"}`, true);
  if (!/^[0-9a-f]{40}$/i.test(round.sha ?? "") || pr.head.sha !== round.sha.toLowerCase()) return no(`round ${round.round} reviewed ${round.sha ?? "no sha"}, head is ${pr.head.sha.slice(0, 7)}`, true);
  if (round.gatekeeper === "FAIL") return no(`round ${round.round} gatekeeper: FAIL`);
  if (round.gatekeeper && !["PASS", "N/A"].includes(round.gatekeeper)) return no(`round ${round.round} gatekeeper: ${round.gatekeeper}`);
  if (!round.gatekeeper && touchesTests(files, testPaths)) return no("approved without the test gatekeeper on a PR touching tests");
  if (ci === "red") return no("CI red");
  if (ci !== "green") return no("CI pending", true);
  if (pr.mergeable === null || pr.mergeable === undefined) return no("mergeability still computing", true);
  if (pr.mergeable === false) return no(`not mergeable (${pr.mergeable_state})`);
  const after = threads.filter((t) => !t.at || !round.at || t.at > round.at);
  if (after.length) return no(`${after.length} review thread(s) active after round ${round.round} still unresolved`);
  const resolve = threads.map((t) => t.id);
  const superseded = resolve.length ? `, ${resolve.length} earlier thread(s) superseded by the approval` : "";
  return { merge: true, resolve, reason: `round ${round.round} APPROVE on ${pr.head.sha.slice(0, 7)}, CI green${superseded}` };
}

// ── GitHub I/O ────────────────────────────────────────────────────────────────

const gh = (args, token) =>
  execFileSync("gh", args, { encoding: "utf8", maxBuffer: 64 << 20, env: token ? { ...process.env, GH_TOKEN: token } : process.env });
const lines = (path, jq) =>
  gh(["api", "--paginate", path, "--jq", jq]).split("\n").filter(Boolean).map((l) => JSON.parse(l));

// Every node of one paginated pull-request connection, shaped by `jq`.
function prConnection(repo, number, field, nodeFields, jq) {
  const [owner, name] = repo.split("/");
  const out = gh([
    "api", "graphql", "--paginate", "-f", `owner=${owner}`, "-f", `name=${name}`, "-F", `n=${number}`,
    "-f", `query=query($owner:String!,$name:String!,$n:Int!,$endCursor:String){repository(owner:$owner,name:$name){pullRequest(number:$n){${field}(first:100,after:$endCursor){pageInfo{hasNextPage endCursor} nodes{${nodeFields}}}}}}`,
    "--jq", `.data.repository.pullRequest.${field}.nodes[] | ${jq} | tojson`,
  ]);
  return out.split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

const unresolvedThreads = (repo, number) =>
  prConnection(repo, number, "reviewThreads", "id isResolved comments(last:1){nodes{createdAt}}",
    "select(.isResolved | not) | {id, at: .comments.nodes[0].createdAt}");

// Review and comment bodies, with `edited` from lastEditedAt (REST has no edit
// marker on reviews), so parseLatestRound can refuse an edited round. GraphQL
// drops the `[bot]` suffix that WAVE_REVIEWER_LOGIN carries for an app, so put
// it back: an app and a user may share a name, and only the exact one counts.
const AUTHOR = "author{login __typename}";
const LOGIN = 'login: (if .author == null then null elif .author.__typename == "Bot" then .author.login + "[bot]" else .author.login end)';
const roundItems = (repo, number) => [
  ...prConnection(repo, number, "reviews", `body submittedAt authorAssociation state lastEditedAt ${AUTHOR}`,
    `{body, at: .submittedAt, association: .authorAssociation, state, ${LOGIN}, edited: (.lastEditedAt != null)}`),
  ...prConnection(repo, number, "comments", `body createdAt authorAssociation lastEditedAt ${AUTHOR}`,
    `{body, at: .createdAt, association: .authorAssociation, ${LOGIN}, edited: (.lastEditedAt != null)}`),
];

const resolveThread = (id) =>
  gh(["api", "graphql", "-f", `id=${id}`, "-f", "query=mutation($id:ID!){resolveReviewThread(input:{threadId:$id}){thread{isResolved}}}"]);

function commentOnce(repo, pr, marker, body) {
  const seen = lines(`repos/${repo}/issues/${pr}/comments?per_page=100`, ".[] | .body | tojson").some((b) => b.startsWith(marker));
  if (!seen) gh(["api", "-X", "POST", `repos/${repo}/issues/${pr}/comments`, "-f", `body=${marker}\n${body}`]);
}

export function main(argv = process.argv.slice(2), env = process.env, cwd = process.cwd()) {
  const repo = env.REPO;
  const { base, test_paths: testPaths } = readConfig(cwd).wave;
  const dryRun = argv.includes("--dry-run");
  const reviewer = (env.WAVE_REVIEWER_LOGIN ?? "").trim();
  if (!repo) throw new Error("REPO=owner/name is required");
  if ((env.WAVE_AUTOPILOT ?? "").trim().toLowerCase() !== "on") {
    console.log("WAVE_AUTOPILOT is not `on` — nothing merged.");
    return { merged: [], skipped: [] };
  }
  if (!reviewer) {
    const why = "WAVE_REVIEWER_LOGIN is unset or blank, so no review round can be trusted: nothing merged.";
    console.log(`::warning::${why}`);
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `Wave autopilot${dryRun ? " (dry run)" : ""}: ${why}\n`);
    return { merged: [], skipped: [] };
  }
  if (!dryRun && !env.MERGE_TOKEN) throw new Error("MERGE_TOKEN is required (a GH_TOKEN push triggers no workflows)");

  // PR-first: every open PR to the base claiming an open `brief` Issue, whatever
  // that Issue's phase or wave labels are.
  const prs = lines(`repos/${repo}/pulls?state=open&base=${base}&per_page=100`, ".[] | select(.head.repo.full_name == .base.repo.full_name) | {number, body, head: {ref: .head.ref}}");
  const issueCache = new Map();
  const issue = (n) => {
    if (!issueCache.has(n)) {
      try {
        issueCache.set(n, JSON.parse(gh(["api", `repos/${repo}/issues/${n}`, "--jq", "{number, state, pr: (.pull_request != null), labels: [.labels[].name]}"])));
      } catch {
        issueCache.set(n, null);
      }
    }
    return issueCache.get(n);
  };
  const claims = claimsByPr(prs, issue);

  const merged = [];
  const skipped = [];
  let failed = 0;
  for (const claim of claims) {
    const { number, labels } = claim;
    const brief = claim.briefs.join(", #");
    if (claim.shared.length) {
      skipped.push({ brief, pr: number, reason: `#${claim.shared.join(", #")} also claimed by another open PR` });
      continue;
    }
    try {
      const pr = JSON.parse(gh(["api", `repos/${repo}/pulls/${number}`]));
      const round = parseLatestRound(roundItems(repo, number), reviewer);
      const suiteWorkflow = new Map(lines(`repos/${repo}/actions/runs?head_sha=${pr.head.sha}&per_page=100`, ".workflow_runs[] | {suite: .check_suite_id, path}").map((w) => [w.suite, w.path]));
      const runs = lines(`repos/${repo}/commits/${pr.head.sha}/check-runs?per_page=100`, ".check_runs[] | {id, name, status, conclusion, suite: .check_suite.id}")
        .map((r) => ({ ...r, workflow: suiteWorkflow.get(r.suite) ?? `suite:${r.suite}` }));
      const files = round && !round.gatekeeper ? lines(`repos/${repo}/pulls/${number}/files?per_page=100`, ".[] | .filename | tojson") : [];
      const threads = unresolvedThreads(repo, number);
      const statuses = JSON.parse(gh(["api", `repos/${repo}/commits/${pr.head.sha}/status`, "--jq", "[.statuses[] | {state}]"]));
      const verdict = decide({ pr, labels, round, ci: ciState(runs, statuses), threads, files, base, testPaths });

      if (!verdict.merge) {
        skipped.push({ brief, pr: number, reason: verdict.reason });
        if (!verdict.quiet && !dryRun) {
          commentOnce(repo, number, `<!-- wave-autopilot sha=${pr.head.sha} -->`,
            `## Wave autopilot held — ${pr.head.sha.slice(0, 7)}\nNot merged: ${verdict.reason}. Autopilot retries on the next review round or wave-board update once this clears.`);
        }
        continue;
      }
      if (dryRun) {
        merged.push({ brief, pr: number, reason: `[dry run] ${verdict.reason}` });
        continue;
      }
      try {
        gh(["api", "-X", "PUT", `repos/${repo}/pulls/${number}/merge`, "-f", "merge_method=squash", "-f", `sha=${pr.head.sha}`, "-f", `commit_title=${pr.title} (#${number})`], env.MERGE_TOKEN);
        merged.push({ brief, pr: number, reason: verdict.reason });
        // Only after a successful merge: the approving round saw these threads, so
        // resolve them to make the record match. A failed merge leaves them open.
        let unresolved = 0;
        for (const id of verdict.resolve) {
          try {
            resolveThread(id);
          } catch {
            unresolved++;
          }
        }
        const note = unresolved ? `; ${unresolved} thread(s) could not be resolved (check the token's pull-requests permission)` : "";
        if (unresolved) merged[merged.length - 1].reason += note;
        try {
          gh(["api", "-X", "POST", `repos/${repo}/issues/${number}/comments`, "-f", `body=🤖 Wave autopilot merged ${pr.head.sha.slice(0, 7)}: ${verdict.reason}${note}. Turn it off with \`/agentic-sdlc:wave autopilot off\`.`]);
        } catch {
          // The PR is merged; the comment is only a courtesy.
        }
      } catch (e) {
        failed++;
        skipped.push({ brief, pr: number, reason: `merge failed: ${String(e.stderr || e.message).trim().split("\n")[0]}` });
      }
    } catch (e) {
      failed++;
      skipped.push({ brief, pr: number, reason: `error: ${String(e.stderr || e.message).trim().split("\n").pop()}` });
    }
  }

  const row = (r) => `| #${r.brief} | ${r.pr ? `#${r.pr}` : "—"} | ${r.reason} |`;
  const summary = [
    `## Wave autopilot${dryRun ? " (dry run)" : ""}`,
    `${merged.length} merged · ${skipped.length} held`,
    "| Brief | PR | Result |", "|---|---|---|",
    ...merged.map((r) => row({ ...r, reason: `merged — ${r.reason}` })),
    ...skipped.map(row),
  ].join("\n");
  console.log(summary);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary + "\n");
  if (failed) process.exitCode = 1;
  return { merged, skipped };
}

// realpath: the workflow may reach this file through a symlink, and it must still run as a CLI.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main();
