import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { SCRIPT, makeHome, makeRepo, markMigrated, namedPipe, read, run, scratch, write } from "./helpers.mjs";
import { startStub } from "./stub-server.mjs";

test("no command, an unknown command or an unknown flag is a usage error", async () => {
  const repo = makeRepo();
  const { env } = makeHome({ repo });
  for (const args of [[], ["sync"], ["status", "--force"]]) {
    const result = await run(args, { cwd: repo, env });
    assert.equal(result.code, 2, args.join(" "));
    assert.match(result.stderr, /^usage: darkmem-sync status/);
  }
});

test("local mode prints one line and succeeds", async () => {
  const repo = makeRepo();
  const { env } = makeHome({ repo, config: null, stores: null });
  const result = await run(["status"], { cwd: repo, env });
  assert.equal(result.code, 0);
  assert.match(result.stdout, /^darkmem-sync: local mode — darkmem is disabled \(darkmemEnabled is false\)\n$/);
});

// Off Windows there is no cygpath, so a stub that logs its argument stands in
// for the conversion Git Bash needs when MSYS_NO_PATHCONV=1 disables its own.
test("the wrapper hands node a native module path", async () => {
  const repo = makeRepo();
  const { env } = makeHome({ repo, config: null, stores: null });
  env.MSYS_NO_PATHCONV = "1";
  const log = path.join(scratch("dms-cygpath-"), "log");
  if (process.platform !== "win32") {
    const bin = scratch("dms-bin-");
    write(path.join(bin, "cygpath"), `#!/bin/sh\nprintf '%s\\n' "$2" >> '${log}'\nprintf '%s' "$2"\n`);
    fs.chmodSync(path.join(bin, "cygpath"), 0o755);
    env.PATH = `${bin}${path.delimiter}${env.PATH}`;
  }
  const result = await run(["status"], { cwd: repo, env });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /local mode/);
  if (process.platform !== "win32") assert.match(read(log), /lib\/darkmem-sync\.mjs$/m);
});

test("a malformed config is exit 2 naming the file", async () => {
  const repo = makeRepo();
  const { env } = makeHome({ repo, config: "{nope" });
  const result = await run(["status"], { cwd: repo, env });
  assert.equal(result.code, 2);
  assert.match(result.stderr, /config\.json is not valid JSON/);
});

test("status names a named pipe where a ledger belongs and never blocks on it", { skip: process.platform === "win32" && "no FIFOs" }, async () => {
  const repo = makeRepo();
  const { env, mirror, workRoot } = makeHome({ repo });
  markMigrated(mirror);
  namedPipe(path.join(workRoot, "sdd", "p1", "progress.md"));
  const result = await run(["status"], { cwd: repo, env });
  assert.equal(result.code, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /^unreadable: sdd\/p1\/progress\.md \(EFTYPE\)$/m);
});

test("status in darkmem mode names the mirror and its local changes", async () => {
  const repo = makeRepo();
  const { env, mirror, docsRoot, workRoot } = makeHome({ repo });
  write(path.join(docsRoot, "specs", "a.md"), "# A\n");
  write(path.join(workRoot, "sdd", "p1", "progress.md"), "# SDD ledger — plan: docs/superpowers/plans/p1.md\n");
  const result = await run(["status"], { cwd: repo, env });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, [
    `darkmem-sync: project proj at http://127.0.0.1:9; mirror ${mirror}`,
    "documents: configured darkmem, applied darkmem",
    "progress: configured darkmem, applied darkmem",
    "new: dforge/specs/a.md",
    "unpushed: sdd/p1/progress.md (52 bytes, never synced)",
    "",
  ].join("\n"));
  assert.equal(fs.existsSync(path.join(mirror, ".sync.lock")), false);
});

test("a held lock is exit 1, and an unreadable state file is exit 2", async () => {
  const repo = makeRepo();
  const { env, mirror } = makeHome({ repo });
  fs.mkdirSync(path.join(mirror, ".sync.lock"), { recursive: true });
  const locked = await run(["status"], { cwd: repo, env });
  assert.equal(locked.code, 1);
  assert.match(locked.stderr, /another darkmem-sync \(an unknown process\) holds .*\.sync\.lock; if that process is gone, remove the directory/);
  fs.rmdirSync(path.join(mirror, ".sync.lock"));
  fs.writeFileSync(path.join(mirror, ".sync-state.json"), "{broken");
  const broken = await run(["status"], { cwd: repo, env });
  assert.equal(broken.code, 2);
  assert.match(broken.stderr, /\.sync-state\.json is unreadable/);
  assert.equal(fs.readFileSync(path.join(mirror, ".sync-state.json"), "utf8"), "{broken");
});

test("the lock is released even when the state file cannot be saved", async () => {
  const repo = makeRepo();
  const { env, mirror } = makeHome({ repo });
  fs.mkdirSync(path.join(mirror, "..sync-state.json.tmp"), { recursive: true });
  const failed = await run(["status"], { cwd: repo, env });
  assert.equal(failed.code, 2, failed.stdout + failed.stderr);
  assert.equal(
    failed.stderr.replace(/ could not be saved \(\w+\);/, " could not be saved (CODE);"),
    `darkmem-sync: ${path.join(mirror, ".sync-state.json")} could not be saved (CODE); the run stopped, and the next run checks what this one wrote\n`,
  );
  assert.equal(fs.existsSync(path.join(mirror, ".sync.lock")), false);
  fs.rmdirSync(path.join(mirror, "..sync-state.json.tmp"));
  assert.equal((await run(["status"], { cwd: repo, env })).code, 0);
});

test("status names a local family as not synced and leaves its files out", async () => {
  const repo = makeRepo();
  const { env, docsRoot, workRoot } = makeHome({ repo, stores: { documents: "darkmem", progress: "local" } });
  write(path.join(docsRoot, "specs", "a.md"), "# A\n");
  write(path.join(workRoot, "sdd", "p1", "progress.md"), "one\n");
  const result = await run(["status"], { cwd: repo, env });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /^documents: configured darkmem, applied darkmem$/m);
  assert.match(result.stdout, /^progress: configured darkmem, applied local, not synced$/m);
  assert.match(result.stdout, /^new: dforge\/specs\/a\.md$/m);
  assert.doesNotMatch(result.stdout, /sdd\/p1/);
});

test("without the key status still runs, and pull and push skip with exit 3", async () => {
  const repo = makeRepo();
  const { env, mirror } = makeHome({ repo });
  delete env.DARKMEM_API_KEY;
  assert.equal((await run(["status"], { cwd: repo, env })).code, 0);
  for (const command of ["pull", "push"]) {
    const result = await run([command], { cwd: repo, env });
    assert.equal(result.code, 3, command);
    assert.equal(result.stderr, `darkmem-sync: ${command} skipped: DARKMEM_API_KEY is not set; working offline from the mirror\n`);
  }
  assert.equal(fs.existsSync(path.join(mirror, ".sync.lock")), false);
});

test("a mapped repository with both families local has nothing to pull or push", async () => {
  const repo = makeRepo();
  const { env } = makeHome({ repo, stores: { documents: "local", progress: "local" } });
  for (const command of ["pull", "push"]) {
    const result = await run([command], { cwd: repo, env });
    assert.equal(result.code, 0, command);
    assert.equal(result.stdout, `darkmem-sync: nothing to ${command}: documents and progress are both applied local\n`);
  }
});

test("push waits for a held lock and then runs; past its wait it refuses as before", async t => {
  const stub = await startStub();
  t.after(() => stub.close());
  const repo = makeRepo();
  const { env, mirror, workRoot } = makeHome({ repo, url: stub.url });
  const ledger = "# SDD ledger — plan: docs/dforge/plans/p1.md\nTask 1: a\n";
  write(path.join(workRoot, "sdd", "p1", "progress.md"), ledger);
  const appended = () => stub.db.workstreams.find(w => w.key === "p1")?.entries.map(e => e.body).join("") ?? null;
  const lock = path.join(mirror, ".sync.lock");
  fs.mkdirSync(lock, { recursive: true });
  const released = setTimeout(() => fs.rmdirSync(lock), 1500);
  t.after(() => clearTimeout(released));
  const started = Date.now();
  const waited = await run(["push"], { cwd: repo, env: { ...env, DARKMEM_SYNC_LOCK_WAIT_MS: "20000" } });
  assert.equal(waited.code, 0, waited.stdout + waited.stderr);
  assert.ok(Date.now() - started >= 1400, "push waited for the lock");
  assert.equal(appended(), ledger, "the push ran once the lock was free");
  assert.equal(fs.existsSync(lock), false, "push released the lock it took");
  fs.appendFileSync(path.join(workRoot, "sdd", "p1", "progress.md"), "Task 1: complete\n");
  fs.mkdirSync(lock, { recursive: true });
  const again = Date.now();
  const refused = await run(["push"], { cwd: repo, env: { ...env, DARKMEM_SYNC_LOCK_WAIT_MS: "1500" } });
  const waitedFor = Date.now() - again;
  assert.equal(refused.code, 1);
  assert.ok(waitedFor >= 1400 && waitedFor < 15000, `refused after its wait, not at once or never (${waitedFor} ms)`);
  assert.match(refused.stderr, /another darkmem-sync \(an unknown process\) holds .*\.sync\.lock; if that process is gone, remove the directory/);
  assert.equal(appended(), ledger, "a refused push sends nothing");
  fs.rmdirSync(lock);
});

test("a negative or infinite lock wait falls back to the default wait", async t => {
  const stub = await startStub();
  t.after(() => stub.close());
  const repo = makeRepo();
  const { env, mirror, workRoot } = makeHome({ repo, url: stub.url });
  const ledger = "# SDD ledger — plan: docs/dforge/plans/p1.md\nTask 1: a\n";
  write(path.join(workRoot, "sdd", "p1", "progress.md"), ledger);
  const lock = path.join(mirror, ".sync.lock");
  fs.mkdirSync(lock, { recursive: true });
  const released = setTimeout(() => fs.rmdirSync(lock), 1500);
  t.after(() => clearTimeout(released));
  const started = Date.now();
  const waited = await run(["push"], { cwd: repo, env: { ...env, DARKMEM_SYNC_LOCK_WAIT_MS: "-5" } });
  assert.equal(waited.code, 0, waited.stdout + waited.stderr);
  assert.ok(Date.now() - started >= 1400, "a negative wait did not refuse at once");
});

test("a sync stopped by SIGTERM releases the mirror lock and exits 143", { skip: process.platform === "win32" && "POSIX signals" }, async t => {
  const server = http.createServer(() => {});
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const repo = makeRepo();
  const home = makeHome({ repo, url: `http://127.0.0.1:${server.address().port}` });
  const child = spawn("bash", [SCRIPT, "pull"], { cwd: repo, env: { ...home.env, DARKMEM_SYNC_TIMEOUT_MS: "30000" }, stdio: "ignore" });
  t.after(() => child.kill("SIGKILL"));
  const exited = new Promise(resolve => child.on("exit", code => resolve(code)));
  const lock = path.join(home.mirror, ".sync.lock");
  for (let i = 0; i < 200 && !fs.existsSync(lock); i += 1) await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(fs.existsSync(lock), true, "the pull took the mirror lock");
  const sent = Date.now();
  child.kill("SIGTERM");
  assert.equal(await exited, 143);
  assert.ok(Date.now() - sent < 5000, "the child exited within 5 s");
  assert.equal(fs.existsSync(lock), false, "the lock was released");
});

test("a SIGTERM that lands as the mirror lock is placed releases it and exits 143", { skip: process.platform === "win32" && "POSIX signals" }, async t => {
  const server = http.createServer(() => {});
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const repo = makeRepo();
  const home = makeHome({ repo, url: `http://127.0.0.1:${server.address().port}` });
  // Holds node for a second right after the rename that places the lock, so
  // the signal arrives before the sync has run another line.
  const preload = path.join(scratch("dms-preload-"), "hold.mjs");
  write(preload, `import fs from "node:fs";
const rename = fs.renameSync;
fs.renameSync = (from, to) => {
  rename(from, to);
  if (String(to).endsWith(".sync.lock")) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
};
`);
  const env = { ...home.env, DARKMEM_SYNC_TIMEOUT_MS: "30000", NODE_OPTIONS: `--import=${pathToFileURL(preload).href}` };
  const child = spawn("bash", [SCRIPT, "pull"], { cwd: repo, env, stdio: "ignore" });
  t.after(() => child.kill("SIGKILL"));
  const exited = new Promise(resolve => child.on("exit", (code, signal) => resolve(code ?? signal)));
  const lock = path.join(home.mirror, ".sync.lock");
  for (let i = 0; i < 1000 && !fs.existsSync(lock); i += 1) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(fs.existsSync(lock), true, "the pull took the mirror lock");
  child.kill("SIGTERM");
  assert.equal(await exited, 143);
  assert.equal(fs.existsSync(lock), false, "the lock was released");
});
