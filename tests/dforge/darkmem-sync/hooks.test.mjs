import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createClient } from "../../../plugins/dforge/scripts/lib/darkmem-client.mjs";
import { runHook as runRegistered } from "../fixtures/hook-run.mjs";
import { STUB_KEY, startStub } from "./stub-server.mjs";
import { makeHome, makeRepo, scratch, write } from "./helpers.mjs";

// The session-start guard reads the host's own Claude settings unless told otherwise.
const guardDir = scratch("dmh-guard-");
for (const name of ["WORKFLOW_GUARD_CLAUDE_DIR", "WORKFLOW_GUARD_MANAGED_DIR", "WORKFLOW_GUARD_PROJECT_DIR"]) process.env[name] = guardDir;

const LIB = fileURLToPath(new URL("../../../plugins/dforge/scripts/lib/darkmem-hook.sh", import.meta.url));

// Runs bash asynchronously: the stub in this process must keep answering.
function bash(args, { cwd, env, input }) {
  return new Promise(resolve => {
    const child = execFile(process.env.DR_TEST_BASH ?? "bash", args, { cwd, env, timeout: 120000 }, (error, stdout, stderr) => {
      resolve({ code: error ? (typeof error.code === "number" ? error.code : -1) : 0, stdout, stderr });
    });
    // A child may exit before reading its input; its exit code and output
    // still decide the test, and an unheard write error would fail whichever
    // test runs. Windows pipes report it as EOF rather than EPIPE.
    child.stdin.on("error", error => { if (error.code !== "EPIPE" && error.code !== "EOF") throw error; });
    child.stdin.end(input ?? "");
  });
}

const sessionLines = (dir, sid, env, room = "", seconds = "") => bash(["-c", '. "$1"; darkmem_session_lines "$2" "$3" "$4" "$5"', "hook-test", LIB, dir, sid, room, seconds], { cwd: dir, env });
const MORE = /^darkmem-sync: (\d+) more lines; run darkmem-sync reconcile or status to see them$/m;
const pushQuietly = (dir, sid, env) => bash(["-c", '. "$1"; darkmem_push_quietly "$2" "$3"', "hook-test", LIB, dir, sid], { cwd: dir, env });
test("a child that exits without reading its input still reports its exit code", async () => {
  const result = await bash(["-c", "exit 3"], { cwd: scratch("dmh-epipe-"), env: process.env, input: "x".repeat(1 << 20) });
  assert.equal(result.code, 3);
});

const fit = (input, lines, chars) => bash(["-c", '. "$1"; _darkmem_fit "$2" "$3"', "hook-test", LIB, String(lines), String(chars)], { cwd: scratch("dmh-fit-"), env: process.env, input });

// The hooks must export the session id themselves, so the test environment
// carries none.
// Git Bash ships GNU timeout, so the hooks never bound with the watchdog on
// Windows, and there its process-group kill leaves the command's child alive
// in some runs.
const WATCHDOG_SKIP = process.platform === "win32" && "the hooks use GNU timeout on Windows, never the watchdog";

// A killed process can outlive its kill by a moment, longest on Windows.
// The pid is bash's $!, so bash checks it: on Git Bash that is an MSYS pid,
// which Node's process.kill would look up among unrelated Windows pids.
async function assertGone(pidFile) {
  const pid = fs.readFileSync(pidFile, "utf8").trim();
  assert.match(pid, /^\d+$/, "the pid file holds a pid");
  const gone = await bash(["-c", 'for _ in $(seq 50); do kill -0 "$1" 2>/dev/null || exit 0; sleep 0.1; done; exit 1', "assert-gone", pid], { cwd: path.dirname(pidFile), env: process.env });
  assert.equal(gone.code, 0, "the command's child was killed too");
}

function hookEnv(home) {
  const env = { ...home.env };
  delete env.DFORGE_SESSION_ID;
  delete env.DR_SUPERPOWERS_SESSION_ID;
  delete env.CLAUDE_CONFIG_DIR;
  return env;
}

async function setup(t, homeOptions = {}) {
  const stub = await startStub();
  t.after(() => stub.close());
  const repo = makeRepo();
  const home = makeHome({ repo, url: stub.url, ...homeOptions });
  const seed = createClient({ url: stub.url, apiKey: STUB_KEY, runKey: "seed" });
  return { stub, repo, home, seed, env: hookEnv(home) };
}

test("session lines show reconcile's refusal and pull's result, without notes", async t => {
  const s = await setup(t, { stores: { documents: "darkmem", progress: "local" } });
  write(path.join(s.repo, ".dforge", "sdd", "p1", "progress.md"), "# SDD ledger — plan: docs/dforge/plans/p1.md\nTask 1: implementer x (assigned; base abc1234)\n");
  await s.seed.putDocument({ project: "proj", uri: "dforge/specs/a.md", content: "# A\n" });
  await s.seed.putDocument({ project: "proj", uri: "dforge/.x.md", content: "hidden\n" });
  const result = await sessionLines(s.repo, "sid-hook", s.env);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /^darkmem-sync reconcile: progress stay local \(configured darkmem\): a plan is in progress/m);
  assert.match(result.stdout, /^darkmem-sync pull: 1 documents, 0 ledgers, 0 checkpoints; 0 conflicts, 0 failures$/m);
  assert.doesNotMatch(result.stdout, /^note:/m);
});

test("the line cap trims only detail lines, keeping both families' lines", async t => {
  const s = await setup(t, { stores: { documents: "local", progress: "local" } });
  for (let i = 0; i < 25; i += 1) {
    const slug = `p${String(i).padStart(2, "0")}`;
    write(path.join(s.repo, ".dforge", "sdd", slug, "progress.md"), `# SDD ledger — plan: docs/dforge/plans/${slug}.md\nTask 1: a\n`);
  }
  const result = await sessionLines(s.repo, "sid-hook", s.env);
  assert.equal(result.code, 0, result.stderr);
  const lines = result.stdout.split("\n").filter(Boolean);
  assert.equal(lines.length, 20);
  assert.match(result.stdout, /^darkmem-sync reconcile: documents stay local \(configured darkmem\): a plan is in progress/m);
  assert.match(result.stdout, /^darkmem-sync reconcile: progress stay local \(configured darkmem\): a plan is in progress/m);
  assert.match(lines.at(-1), MORE);
  assert.equal(lines.filter(line => /^[ \t]/.test(line)).length, 17);
});

test("unindented lines outlast the line cap; the character room trims them last", async t => {
  const s = await setup(t);
  for (let i = 0; i < 25; i += 1) {
    await s.seed.putDocument({ project: "proj", uri: `dforge/n${String(i).padStart(2, "0")}.`, content: "x\n" });
  }
  const result = await sessionLines(s.repo, "sid-hook", s.env);
  assert.equal(result.code, 0, result.stderr);
  const lines = result.stdout.split("\n").filter(Boolean);
  assert.equal(lines.filter(line => line.startsWith("failed: dforge/n")).length, 25);
  assert.match(lines.at(-1), /^darkmem-sync pull: 0 documents, 0 ledgers, 0 checkpoints; 0 conflicts, 25 failures$/);
  assert.doesNotMatch(result.stdout, MORE);
  const tight = await sessionLines(s.repo, "sid-hook", s.env, "400");
  assert.ok(tight.stdout.length <= 400, `${tight.stdout.length} characters`);
  assert.match(tight.stdout, /^failed: dforge\/n00\.: /m);
  assert.match(tight.stdout.trimEnd().split("\n").at(-1), MORE);
});

test("the character room keeps unindented lines in order: the first that misses ends them", async () => {
  const result = await fit(`first\n${"x".repeat(50)}\nlast\n`, 20, 120);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, "first\ndarkmem-sync: 2 more lines; run darkmem-sync reconcile or status to see them\n");
});

test("a malformed ~/.dforge/config.json is one line naming it, and nothing is synced", async t => {
  const s = await setup(t, { config: "{ not json" });
  const result = await sessionLines(s.repo, "sid-hook", s.env);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /^darkmem-config: .+config\.json is not valid JSON: [^\n]*\n$/);
  assert.equal(s.stub.db.requests.length, 0);
});

test("session lines print nothing for an unmapped repository or one with nothing to pull", async t => {
  const s = await setup(t);
  const other = makeHome({ repo: makeRepo(), url: s.stub.url });
  assert.deepEqual(await sessionLines(s.repo, "sid-hook", hookEnv(other)), { code: 0, stdout: "", stderr: "" });
  const none = makeHome({ repo: s.repo, url: s.stub.url, config: null, stores: null });
  assert.deepEqual(await sessionLines(s.repo, "sid-hook", hookEnv(none)), { code: 0, stdout: "", stderr: "" });
  const local = makeHome({
    repo: s.repo, url: s.stub.url, stores: { documents: "local", progress: "local" },
    config: { darkmemEnabled: true, darkmem: { url: s.stub.url, api_key_env: "DARKMEM_API_KEY", repos: { [s.repo]: { project: "proj", documentStore: "local", progressSource: "local" } } } },
  });
  assert.deepEqual(await sessionLines(s.repo, "sid-hook", hookEnv(local)), { code: 0, stdout: "", stderr: "" });
  assert.equal(s.stub.db.requests.length, 0);
});

test("darkmem turned off still reconciles a family left in the mirror, and the Stop push sends nothing", async t => {
  const s = await setup(t);
  const off = makeHome({ repo: s.repo, url: s.stub.url, enabled: "off", stores: { documents: "darkmem", progress: "local" } });
  write(path.join(off.docsRoot, "a.md"), "a\n");
  const result = await sessionLines(s.repo, "sid-hook", hookEnv(off));
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /^darkmem-sync reconcile: documents moved to local/m);
  assert.doesNotMatch(result.stdout, /pull skipped/);
  assert.equal(fs.readFileSync(path.join(s.repo, "docs", "dforge", "a.md"), "utf8"), "a\n");
  const before = s.stub.db.requests.length;
  assert.deepEqual(await pushQuietly(s.repo, "sid-stop", hookEnv(off)), { code: 0, stdout: "", stderr: "" });
  assert.equal(s.stub.db.requests.length, before);
});

test("a pull that changes nothing prints no line", async t => {
  const s = await setup(t);
  const result = await sessionLines(s.repo, "sid-hook", s.env);
  assert.deepEqual(result, { code: 0, stdout: "", stderr: "" });
  assert.ok(s.stub.db.requests.some(r => r.path === "/api/v1/documents/manifest"), "the pull ran");
});

test("the quiet push prints nothing and declares the session it was given", async t => {
  const s = await setup(t);
  write(path.join(s.home.workRoot, "sdd", "p1", "progress.md"), "# SDD ledger — plan: docs/dforge/plans/p1.md\nTask 1: a\n");
  const result = await pushQuietly(s.repo, "sid-hook", s.env);
  assert.deepEqual(result, { code: 0, stdout: "", stderr: "" });
  const append = s.stub.db.requests.find(r => r.method === "POST" && r.path === "/api/v1/worklog/entries");
  assert.ok(append, "push appended the ledger");
  assert.equal(append.body.run_key, "sid-hook");
});

const SCRIPTS = fileURLToPath(new URL("../../../plugins/dforge/scripts/", import.meta.url));
const HOOKS_JSON = fileURLToPath(new URL("../../../plugins/dforge/hooks/hooks.json", import.meta.url));
const hasJq = spawnSync("jq", ["--version"]).status === 0;
// The hooks bound their commands with timeout only when it is GNU coreutils.
const hasGnuTimeout = /GNU coreutils/.test(spawnSync("timeout", ["--version"], { encoding: "utf8" }).stdout ?? "");
const runHook = (name, payload, options) => bash([path.join(SCRIPTS, name)], { ...options, input: JSON.stringify(payload) });

test("the hooks are bounded: SessionStart 300 seconds, Stop 120 then the UI proof hold at 60, and the darkmem push runs in the background", () => {
  const hooks = JSON.parse(fs.readFileSync(HOOKS_JSON, "utf8")).hooks;
  assert.equal(hooks.SessionStart[0].hooks[0].timeout, 300);
  const [turnEnd, stopPush, ...more] = hooks.Stop[0].hooks;
  assert.equal(turnEnd.command, 'command -v node >/dev/null 2>&1 || exit 0; DFORGE_WRAPPER_PID=$$ exec node "${CLAUDE_PLUGIN_ROOT}/scripts/lib/core/entry.mjs" hook stop');
  assert.equal(turnEnd.async, false);
  assert.equal(turnEnd.timeout, 120);
  assert.match(stopPush.command, /scripts\/darkmem-stop-push\.sh/);
  assert.equal(stopPush.async, true);
  assert.equal(stopPush.timeout, undefined, "Claude Code does not enforce an async hook's timeout; the push bounds itself");
  const [uiTurnEnd, ...rest] = more;
  assert.match(uiTurnEnd.command, /scripts\/ui-turn-end\.sh/);
  assert.equal(uiTurnEnd.async, false);
  assert.equal(uiTurnEnd.timeout, 60);
  assert.deepEqual(rest, []);
});

test("session start adds the darkmem lines on every source, compaction included", { skip: !hasJq && "jq is not on PATH" }, async t => {
  const s = await setup(t);
  const payload = source => ({ hook_event_name: "SessionStart", session_id: "sid-start", transcript_path: "", cwd: s.repo, source });
  for (const [source, uri] of [["startup", "dforge/specs/a.md"], ["compact", "dforge/specs/b.md"]]) {
    await s.seed.putDocument({ project: "proj", uri, content: `# ${uri}\n` });
    const result = await runHook("session-start.sh", payload(source), { cwd: s.repo, env: s.env });
    assert.equal(result.code, 0, result.stderr);
    const context = JSON.parse(result.stdout).hookSpecificOutput.additionalContext;
    assert.match(context, /darkmem-sync pull: 1 documents, 0 ledgers, 0 checkpoints; 0 conflicts, 0 failures/, source);
    assert.match(context, /dforge:using-dforge/, source);
  }
});

test("session start with under 100 characters of room still syncs, and adds no darkmem line", { skip: !hasJq && "jq is not on PATH" }, async t => {
  const s = await setup(t);
  await s.seed.putDocument({ project: "proj", uri: "dforge/specs/a.md", content: "# A\n" });
  // A roadmap line longer than the hook's whole cap leaves the darkmem lines no room.
  const name = "x".repeat(9200);
  write(path.join(s.home.docsRoot, "registers", "m1.md"), "# M1 — item register\n\n**Source:** roadmap\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n| 1 | Search | - | - | open | - |\n");
  write(path.join(s.home.docsRoot, "roadmap.md"), `# Shop — roadmap\n\n| M | Name | Exit criteria | Register | State | Note |\n|---|---|---|---|---|---|\n| M1 | ${name} | every epic resolved | docs/dforge/registers/m1.md | open | - |\n`);
  const payload = { hook_event_name: "SessionStart", session_id: "sid-start", transcript_path: "", cwd: s.repo, source: "startup" };
  const result = await runHook("session-start.sh", payload, { cwd: s.repo, env: s.env });
  assert.equal(result.code, 0, result.stderr);
  const context = JSON.parse(result.stdout).hookSpecificOutput.additionalContext;
  assert.match(context, /^Roadmap: M1 x{9200}/m, "the roadmap line took the room");
  assert.doesNotMatch(context, /darkmem-sync/);
  assert.equal(fs.readFileSync(path.join(s.home.docsRoot, "specs", "a.md"), "utf8"), "# A\n", "the pull still ran");
});

test("the Stop push sends under its session id, a retried stop too, and prints nothing; hook stop sends nothing", { skip: !hasJq && "jq is not on PATH" }, async t => {
  const s = await setup(t);
  const ledger = path.join(s.home.workRoot, "sdd", "p1", "progress.md");
  write(ledger, "# SDD ledger — plan: docs/dforge/plans/p1.md\nTask 1: a\n");
  const payload = active => ({ hook_event_name: "Stop", session_id: "sid-stop", cwd: s.repo, transcript_path: "", stop_hook_active: active });
  const appends = () => s.stub.db.requests.filter(r => r.method === "POST" && r.path === "/api/v1/worklog/entries");
  const requests = s.stub.db.requests.length;
  assert.deepEqual(runRegistered("stop", { input: JSON.stringify(payload(false)), cwd: s.repo, env: s.env }), { status: 0, stdout: "", stderr: "" });
  assert.equal(s.stub.db.requests.length, requests, "hook stop makes no darkmem request");
  assert.deepEqual(await runHook("darkmem-stop-push.sh", payload(false), { cwd: s.repo, env: s.env }), { code: 0, stdout: "", stderr: "" });
  assert.equal(appends().length, 1, "the Stop push sent the ledger");
  fs.appendFileSync(ledger, "Task 1: complete (commits abc1234..def5678, review clean)\n");
  assert.deepEqual(await runHook("darkmem-stop-push.sh", payload(true), { cwd: s.repo, env: s.env }), { code: 0, stdout: "", stderr: "" });
  assert.equal(appends().length, 2, "a retried stop pushes the lines written since");
  assert.ok(appends().every(r => r.body.run_key === "sid-stop"));
});

test("the Stop push bounds its config lookup apart from the push, which keeps its own bound", {
  skip: (!hasJq && "jq is not on PATH")
    || (!hasGnuTimeout && "GNU timeout is not on PATH")
    || (process.platform === "win32" && "the PATH shim is a POSIX shell script"),
}, async t => {
  const s = await setup(t);
  write(path.join(s.home.workRoot, "sdd", "p1", "progress.md"), "# SDD ledger — plan: docs/dforge/plans/p1.md\nTask 1: a\n");
  const dir = scratch("dmh-tmo-");
  const log = path.join(dir, "timeout.log");
  const real = spawnSync("bash", ["-c", "command -v timeout"], { encoding: "utf8" }).stdout.trim();
  fs.mkdirSync(path.join(dir, "bin"));
  fs.writeFileSync(path.join(dir, "bin", "timeout"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${log}"\nexec "${real}" "$@"\n`, { mode: 0o755 });
  const env = { ...s.env, PATH: `${path.join(dir, "bin")}${path.delimiter}${s.env.PATH}` };
  const payload = { hook_event_name: "Stop", session_id: "sid-stop", cwd: s.repo, transcript_path: "", stop_hook_active: false };
  assert.deepEqual(await runHook("darkmem-stop-push.sh", payload, { cwd: s.repo, env }), { code: 0, stdout: "", stderr: "" });
  const calls = fs.readFileSync(log, "utf8").split("\n").filter(Boolean);
  assert.deepEqual(calls.filter(line => /darkmem_push_quietly/.test(line)), [], "no bound wraps the push's own bound");
  assert.equal(calls.filter(line => / push$/.test(line) && /darkmem-sync/.test(line)).length, 1, calls.join("\n"));
  assert.match(calls.find(line => /dforge_project/.test(line)) ?? "", /^-k \d+ 30 bash -c /);
  assert.match(calls.find(line => / push$/.test(line) && /darkmem-sync/.test(line)) ?? "", /^-k \d+ 100 bash /);
  assert.ok(s.stub.db.requests.some(r => r.method === "POST" && r.path === "/api/v1/worklog/entries"), "the push still sent the ledger");
});

// A directory holding a wrapper for every command on PATH (first one wins)
// except timeout and gtimeout.
function noTimeoutBin(dir, searchPath) {
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  for (const d of searchPath.split(path.delimiter)) {
    let names;
    try { names = fs.readdirSync(d); } catch { continue; }
    for (const name of names) {
      if (/^g?timeout(\.exe)?$/.test(name) || fs.existsSync(path.join(bin, name))) continue;
      const file = path.join(d, name);
      try {
        if (!fs.statSync(file).isFile()) continue;
        fs.accessSync(file, fs.constants.X_OK);
      } catch { continue; }
      fs.writeFileSync(path.join(bin, name), `#!/bin/sh\nexec "${file}" "$@"\n`, { mode: 0o755 });
    }
  }
  return bin;
}

test("the hooks bound their commands with gtimeout where timeout is missing", {
  skip: (!hasJq && "jq is not on PATH")
    || (!hasGnuTimeout && "GNU timeout is not on PATH")
    || (process.platform === "win32" && "the PATH shim is a POSIX shell script"),
}, async t => {
  const s = await setup(t);
  write(path.join(s.home.workRoot, "sdd", "p1", "progress.md"), "# SDD ledger — plan: docs/dforge/plans/p1.md\nTask 1: a\n");
  const dir = scratch("dmh-gtmo-");
  const log = path.join(dir, "gtimeout.log");
  const real = spawnSync("bash", ["-c", "command -v timeout"], { encoding: "utf8" }).stdout.trim();
  const bin = noTimeoutBin(dir, s.env.PATH);
  fs.writeFileSync(path.join(bin, "gtimeout"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${log}"\nexec "${real}" "$@"\n`, { mode: 0o755 });
  const env = { ...s.env, PATH: bin };
  const payload = { hook_event_name: "Stop", session_id: "sid-stop", cwd: s.repo, transcript_path: "", stop_hook_active: false };
  assert.deepEqual(await runHook("darkmem-stop-push.sh", payload, { cwd: s.repo, env }), { code: 0, stdout: "", stderr: "" });
  const calls = fs.existsSync(log) ? fs.readFileSync(log, "utf8").split("\n").filter(Boolean) : [];
  assert.match(calls.find(line => /dforge_project/.test(line)) ?? "", /^-k \d+ 30 bash -c /, calls.join("\n"));
});

test("the watchdog bounds a command and its children where GNU timeout is missing", { skip: WATCHDOG_SKIP }, async () => {
  const dir = scratch("dmh-wd-");
  const pidFile = path.join(dir, "child.pid");
  const quick = await bash(["-c", '. "$1"; _darkmem_watchdog 5 bash -c "echo out; echo err >&2; exit 3"', "hook-test", LIB], { cwd: dir, env: process.env });
  assert.deepEqual(quick, { code: 3, stdout: "out\n", stderr: "err\n" });
  const started = Date.now();
  const slow = await bash(["-c", '. "$1"; _darkmem_watchdog 1 bash -c "sleep 30 & echo \\$! > \\"\\$0\\"; wait" "$2"', "hook-test", LIB, pidFile], { cwd: dir, env: process.env });
  assert.ok(Date.now() - started < 10000, "the command was stopped at its bound");
  assert.notEqual(slow.code, 0);
  assert.equal(slow.stderr, "", "no job-control notice reaches stderr");
  await assertGone(pidFile);
});

test("a timed-out command whose children end on SIGTERM costs no KILL grace", { skip: WATCHDOG_SKIP }, async () => {
  const dir = scratch("dmh-wd-grace-");
  const pidFile = path.join(dir, "child.pid");
  const started = Date.now();
  // The default 5 s grace: the watchdog waits for it only while a group member lives.
  const env = { ...process.env };
  delete env.DARKMEM_KILL_GRACE;
  await bash(["-c", '. "$1"; _darkmem_watchdog 1 bash -c "sleep 30 & echo \\$! > \\"\\$0\\"; wait" "$2"', "hook-test", LIB, pidFile], { cwd: dir, env });
  assert.ok(Date.now() - started < 5000, `returned after ${Date.now() - started} ms, past the bound and into the grace`);
  await assertGone(pidFile);
});

test("_darkmem_bounded falls back to the watchdog where GNU timeout is missing", { skip: process.platform === "win32" && "file symbolic links need privileges on Windows" }, async () => {
  const dir = scratch("dmh-bin-");
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  for (const tool of ["bash", "sleep"]) {
    fs.symlinkSync(spawnSync("bash", ["-c", `command -v ${tool}`], { encoding: "utf8" }).stdout.trim(), path.join(bin, tool));
  }
  const pidFile = path.join(dir, "child.pid");
  const started = Date.now();
  const result = await bash(["-c", '. "$1"; PATH="$3"; command -v timeout && exit 9; _darkmem_bounded 1 bash -c "sleep 30 & echo \\$! > \\"\\$0\\"; wait" "$2"', "hook-test", LIB, pidFile, bin], { cwd: dir, env: process.env });
  assert.notEqual(result.code, 9, "timeout must not be on the trimmed PATH");
  assert.ok(Date.now() - started < 10000, "the watchdog stopped the command at its bound");
  assert.notEqual(result.code, 0);
  await assertGone(pidFile);
});

// Ignores SIGTERM, as does its child: only SIGKILL stops it before it ends by itself.
const STUBBORN = `'trap "" TERM; sleep 20 & echo $! > "$0"; wait'`;

test("the watchdog escalates to SIGKILL when SIGTERM does not stop the command", { skip: WATCHDOG_SKIP }, async () => {
  const dir = scratch("dmh-kill-");
  const pidFile = path.join(dir, "child.pid");
  const started = Date.now();
  const result = await bash(["-c", `. "$1"; _darkmem_watchdog 1 bash -c ${STUBBORN} "$2"`, "hook-test", LIB, pidFile], { cwd: dir, env: { ...process.env, DARKMEM_KILL_GRACE: "1" } });
  assert.ok(Date.now() - started < 10000, "the command was killed after the grace period");
  assert.notEqual(result.code, 0);
  await assertGone(pidFile);
});

test("the watchdog still kills a child that outlives a leader its SIGTERM stopped", { skip: WATCHDOG_SKIP }, async () => {
  const dir = scratch("dmh-orphan-");
  const pidFile = path.join(dir, "child.pid");
  const stubborn = path.join(dir, "stubborn.sh");
  fs.writeFileSync(stubborn, 'trap "" TERM; sleep 20 & echo $! > "$1"; wait\n');
  const started = Date.now();
  // The leader dies on SIGTERM; its stubborn child, in the same process group, does not.
  const result = await bash(["-c", `. "$1"; _darkmem_watchdog 1 bash -c 'bash "$1" "$0" & wait' "$2" "$3"`, "hook-test", LIB, pidFile, stubborn], { cwd: dir, env: { ...process.env, DARKMEM_KILL_GRACE: "1" } });
  assert.ok(Date.now() - started < 10000, "the call returned after the grace period");
  assert.notEqual(result.code, 0);
  await assertGone(pidFile);
});

test("GNU timeout escalates to SIGKILL when SIGTERM does not stop the command", { skip: !hasGnuTimeout && "GNU timeout is not on PATH" }, async () => {
  const dir = scratch("dmh-tkill-");
  const pidFile = path.join(dir, "child.pid");
  const started = Date.now();
  const result = await bash(["-c", `. "$1"; _darkmem_bounded 1 bash -c ${STUBBORN} "$2"`, "hook-test", LIB, pidFile], { cwd: dir, env: { ...process.env, DARKMEM_KILL_GRACE: "1" } });
  assert.ok(Date.now() - started < 10000, "the command was killed after the grace period");
  assert.notEqual(result.code, 0);
  await assertGone(pidFile);
});

test("a timeout that is not GNU's leaves the bound to the watchdog", { skip: WATCHDOG_SKIP }, async () => {
  const dir = scratch("dmh-utimeout-");
  const pidFile = path.join(dir, "child.pid");
  // As uutils' timeout answers; it would run the command with no bound at all.
  // The directory joins PATH in POSIX form: a C:\ entry splits at its colon.
  fs.writeFileSync(path.join(dir, "timeout"), '#!/usr/bin/env bash\ncase $1 in --version) echo "timeout (uutils coreutils) 0.10.0" ;; *) shift 3; exec "$@" ;; esac\n', { mode: 0o755 });
  const started = Date.now();
  const result = await bash(["-c", `PATH="$(cygpath -u "$3" 2>/dev/null || printf '%s' "$3"):$PATH"; . "$1"; _darkmem_bounded 1 bash -c ${STUBBORN} "$2"`, "hook-test", LIB, pidFile, dir], { cwd: dir, env: { ...process.env, DARKMEM_KILL_GRACE: "1" } });
  assert.ok(Date.now() - started < 10000, "the command was killed after the grace period");
  assert.notEqual(result.code, 0);
  await assertGone(pidFile);
});

test("the watchdog leaves the caller's job-control setting as it found it", async () => {
  const dir = scratch("dmh-jc-");
  const probe = setting => bash(["-c", `. "$1"; ${setting}; _darkmem_watchdog 5 true; case $- in *m*) echo on ;; *) echo off ;; esac`, "hook-test", LIB], { cwd: dir, env: process.env });
  assert.equal((await probe("set -m")).stdout, "on\n");
  assert.equal((await probe("set +m")).stdout, "off\n");
});

test("the Stop push refuses at once while another darkmem-sync holds the mirror lock", async t => {
  const s = await setup(t);
  write(path.join(s.home.workRoot, "sdd", "p1", "progress.md"), "# SDD ledger — plan: docs/dforge/plans/p1.md\nTask 1: a\n");
  const lock = path.join(s.home.mirror, ".sync.lock");
  fs.mkdirSync(lock, { recursive: true });
  const released = setTimeout(() => fs.rmdirSync(lock), 3000);
  t.after(() => clearTimeout(released));
  const started = Date.now();
  const result = await pushQuietly(s.repo, "sid-hook", s.env);
  assert.deepEqual(result, { code: 0, stdout: "", stderr: "" });
  assert.ok(Date.now() - started < 2500, "the Stop push did not wait for the lock");
  assert.equal(s.stub.db.requests.some(r => r.method === "POST" && r.path === "/api/v1/worklog/entries"), false, "nothing was sent");
});

test("session start waits for a Stop push's mirror lock before it pulls", async t => {
  const s = await setup(t);
  await s.seed.putDocument({ project: "proj", uri: "dforge/specs/a.md", content: "# A\n" });
  const lock = path.join(s.home.mirror, ".sync.lock");
  fs.mkdirSync(lock, { recursive: true });
  const released = setTimeout(() => fs.rmdirSync(lock), 2000);
  t.after(() => clearTimeout(released));
  const result = await sessionLines(s.repo, "sid-hook", s.env);
  assert.equal(result.code, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /holds/);
  assert.match(result.stdout, /^darkmem-sync pull: 1 documents, 0 ledgers, 0 checkpoints; 0 conflicts, 0 failures$/m);
});

test("session lines skip the sync, and say so, when too little of the hook's time is left", async t => {
  const s = await setup(t);
  const started = Date.now();
  const result = await sessionLines(s.repo, "sid-hook", s.env, "", "20");
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, "darkmem-sync: reconcile and pull skipped at session start: too little of the hook's time is left; run darkmem-sync reconcile, then pull\n");
  assert.ok(Date.now() - started < 10000);
  assert.equal(s.stub.db.requests.length, 0);
});

test("a session-start sync that overruns its step bound is one line naming the command", async t => {
  const s = await setup(t);
  const shim = scratch("dmh-slow-");
  const realNode = process.execPath.replace(/\\/g, "/");
  fs.writeFileSync(path.join(shim, "node"),
    `#!/usr/bin/env bash\ncase " $* " in *"darkmem-sync.mjs reconcile "*) exec sleep 60 ;; esac\nexec "${realNode}" "$@"\n`,
    { mode: 0o755 });
  const key = Object.keys(s.env).find(k => k.toUpperCase() === "PATH") ?? "PATH";
  const env = { ...s.env, [key]: shim + path.delimiter + (s.env[key] ?? ""), DARKMEM_SESSION_STEP_SECONDS: "2", DARKMEM_KILL_GRACE: "1" };
  const started = Date.now();
  const result = await sessionLines(s.repo, "sid-hook", env);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /^darkmem-sync did not finish at session start; run darkmem-sync reconcile by its plugin-root path$/m);
  assert.ok(Date.now() - started < 30000, "the overrun ended at the step bound, not the reconcile's own end");
});

test("a session-start pull that overruns its step bound is one line naming pull", async t => {
  const s = await setup(t);
  const shim = scratch("dmh-slow-pull-");
  const realNode = process.execPath.replace(/\\/g, "/");
  fs.writeFileSync(path.join(shim, "node"),
    `#!/usr/bin/env bash\ncase " $* " in *"darkmem-sync.mjs pull "*) exec sleep 60 ;; esac\nexec "${realNode}" "$@"\n`,
    { mode: 0o755 });
  const key = Object.keys(s.env).find(k => k.toUpperCase() === "PATH") ?? "PATH";
  const env = { ...s.env, [key]: shim + path.delimiter + (s.env[key] ?? ""), DARKMEM_SESSION_STEP_SECONDS: "2", DARKMEM_KILL_GRACE: "1" };
  const started = Date.now();
  const result = await sessionLines(s.repo, "sid-hook", env);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /^darkmem-sync did not finish at session start; run darkmem-sync pull by its plugin-root path$/m);
  assert.ok(Date.now() - started < 30000, "the overrun ended at the step bound, not the pull's own end");
});
