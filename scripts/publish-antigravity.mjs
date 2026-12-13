#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

let options;
try {
  ({ values: options } = parseArgs({ options: { remote: { type: 'string' }, 'dry-run': { type: 'boolean' }, probe: { type: 'boolean' } } }));
} catch (error) {
  console.error(`publish-antigravity: ${error.message}`);
  process.exit(2);
}
const remote = options.remote ?? 'origin';
const isDryRun = options['dry-run'] ?? false;
const root = fileURLToPath(new URL('../', import.meta.url));
// The workflow step kills this script at 180 s; every call ends before that,
// so a slow push still reaches its warning and the release-notes edit.
const deadline = Date.now() + 160_000;
// Never the builder in the tagged tree: an older tag's copy may predate a rule.
const builder = fileURLToPath(new URL('./build-antigravity.mjs', import.meta.url));
const HOOKS = 'plugins/dforge/antigravity/hooks.json';

const warn = message => console.log(`::warning::${message}`);

function run(command, args, { cwd = root, check = true, timeout = 120_000 } = {}) {
  timeout = Math.max(1_000, Math.min(timeout, deadline - Date.now()));
  const r = spawnSync(command, args, { cwd, encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'pipe'] });
  if (check && r.status !== 0) {
    const why = r.error ? r.error.message : (r.stderr || r.stdout || '').trim();
    throw new Error(`${command} ${args.join(' ')} failed: ${why}`);
  }
  return r;
}
const git = (args, opts) => run('git', args, opts);
const gitOk = (args, opts) => git(args, { ...opts, check: false }).status === 0;
const gitOut = (args, opts) => git(args, opts).stdout.trim();

// Test-only: an argv prefix that stands in for gh, so a stub runs on every
// platform (a shell stub on PATH is not found by spawn on Windows).
const ghPrefix = process.env.PUBLISH_ANTIGRAVITY_GH ? JSON.parse(process.env.PUBLISH_ANTIGRAVITY_GH) : ['gh'];
const gh = args => run(ghPrefix[0], [...ghPrefix.slice(1), ...args], { check: false, timeout: 60_000 });

function repoSlug() {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  const url = git(['remote', 'get-url', remote], { check: false }).stdout.trim();
  return url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/)?.[1] ?? null;
}

const versionOf = tag => tag.slice('dforge-v'.length);
const packageTag = version => `dforge-agy-v${version}`;
const hasTag = name => gitOk(['rev-parse', '--verify', '--quiet', `refs/tags/${name}`]);

// A forced update first; a refused update is retried as a delete and a fresh create.
function moveBranch(commit, branch = 'antigravity') {
  if (gitOk(['push', '--force', remote, `${commit}:refs/heads/${branch}`])) return true;
  git(['push', remote, `:refs/heads/${branch}`], { check: false });
  return gitOk(['push', remote, `${commit}:refs/heads/${branch}`]);
}

// Asks whether the job's token may push a tag and move a branch whose old
// commit carries older workflow files, without making a release.
function probe() {
  git(['fetch', '--quiet', remote, `+refs/heads/main:refs/remotes/${remote}/main`]);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-antigravity-probe-'));
  const worktree = path.join(scratch, 'main');
  let added = false;
  try {
    git(['worktree', 'add', '--quiet', '--detach', worktree, `${remote}/main`]);
    added = true;
    fs.mkdirSync(path.join(worktree, 'antigravity-probe'), { recursive: true });
    fs.writeFileSync(path.join(worktree, 'antigravity-probe', 'README.md'), 'Release-token probe for the Antigravity publisher; deleted by the probe.\n');
    git(['add', '-f', '--', 'antigravity-probe/README.md'], { cwd: worktree });
    git(['commit', '--quiet', '-m', 'chore(dforge): Antigravity release-token probe'], { cwd: worktree });
    const commit = gitOut(['rev-parse', 'HEAD'], { cwd: worktree });
    const tag = gitOk(['push', remote, `${commit}:refs/tags/agy-probe-v0`]);
    const branch = moveBranch(commit, 'agy-probe-old');
    if (tag) git(['push', remote, ':refs/tags/agy-probe-v0'], { check: false });
    git(['push', remote, ':refs/heads/agy-probe-old'], { check: false });
    console.log(`probe tag=${tag ? 'ok' : 'refused'} branch=${branch ? 'ok' : 'refused'}`);
    return 0;
  } finally {
    if (added) git(['worktree', 'remove', '--force', worktree], { check: false });
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

function main() {
  git(['fetch', '--quiet', '--tags', remote, `+refs/heads/main:refs/remotes/${remote}/main`]);
  const tags = gitOut(['tag', '--list', 'dforge-v*', '--sort=v:refname']).split('\n').filter(Boolean);
  const buildable = tags.filter(tag => gitOk(['cat-file', '-e', `${tag}:${HOOKS}`]));
  if (buildable.length === 0) {
    console.log('publish-antigravity: no buildable dforge tag');
    return 0;
  }
  // Only the newest buildable tag is ever published: publishing an older gap
  // would move the antigravity branch back to an older package.
  const target = buildable.at(-1);
  const version = versionOf(target);
  // A gap below the newest published package was reported when it was left.
  const published = buildable.findLastIndex(tag => hasTag(packageTag(versionOf(tag))));
  const gaps = buildable.slice(published + 1, -1);
  if (gaps.length > 0) warn(`${gaps.length} older buildable dforge tag${gaps.length === 1 ? ' has' : 's have'} no Antigravity package (${gaps.join(', ')}); only the newest is published`);

  const agyTag = packageTag(version);
  if (hasTag(agyTag)) {
    const packaged = gitOut(['rev-parse', `${agyTag}^{commit}`]);
    const branch = gitOut(['ls-remote', remote, 'refs/heads/antigravity']).split(/\s+/)[0] ?? '';
    if (branch === packaged) {
      console.log(`publish-antigravity: ${agyTag} is published`);
      return 0;
    }
    console.log(`publish-antigravity: ${agyTag} is published; moving antigravity to it`);
    if (!isDryRun && !moveBranch(packaged)) warn(`the antigravity branch could not be moved to ${agyTag}`);
    return 0;
  }

  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-antigravity-'));
  const worktree = path.join(scratch, 'main');
  let added = false;
  try {
    const out = path.join(scratch, 'build');
    const build = run(process.execPath, [builder, '--source', target, '--check', '--out', out], { check: false, timeout: 150_000 });
    process.stdout.write(build.stdout ?? '');
    process.stderr.write(build.stderr ?? '');
    if (build.status !== 0) {
      console.error(`publish-antigravity: the build of ${target} failed (exit ${build.status ?? build.signal})`);
      return 1;
    }
    if (isDryRun) {
      console.log(`publish-antigravity: would publish ${agyTag} from ${target} on ${remote}/main and move antigravity to it`);
      return 0;
    }

    git(['worktree', 'add', '--quiet', '--detach', worktree, `${remote}/main`]);
    added = true;
    const destination = path.join(worktree, 'antigravity', 'dforge');
    fs.rmSync(destination, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.cpSync(path.join(out, 'dforge'), destination, { recursive: true });
    // -f: every built file came from a tracked file, so an ignore rule must not drop one.
    git(['add', '-A', '-f', '--', 'antigravity/dforge'], { cwd: worktree });
    git(['commit', '--quiet', '-m', `chore(dforge): Antigravity package ${version}`], { cwd: worktree });
    const commit = gitOut(['rev-parse', 'HEAD'], { cwd: worktree });
    git(['tag', '-a', agyTag, commit, '-m', `dforge ${version} for Antigravity`]);

    if (!gitOk(['push', remote, `refs/tags/${agyTag}`])) {
      git(['tag', '-d', agyTag], { check: false });
      warn(`${agyTag} was refused; the Antigravity package for ${target} is not published`);
      return 0;
    }
    console.log(`publish-antigravity: pushed ${agyTag}`);
    if (moveBranch(commit)) console.log(`publish-antigravity: moved antigravity to ${agyTag}`);
    else warn(`the antigravity branch could not be moved to ${agyTag}; the tag is published`);

    const slug = repoSlug();
    const link = slug ? `https://github.com/${slug}/tree/${agyTag}/antigravity/dforge` : agyTag;
    const view = gh(['release', 'view', target, '--json', 'body', '--jq', '.body']);
    const edit = view.status === 0
      ? gh(['release', 'edit', target, '--notes', `${view.stdout.replace(/\s+$/, '')}\n\nAntigravity: ${link}`])
      : view;
    if (edit.status !== 0) warn(`the ${target} release notes do not link the Antigravity package: ${(edit.stderr || edit.error?.message || '').trim()}`);
    return 0;
  } finally {
    if (added) git(['worktree', 'remove', '--force', worktree], { check: false });
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

try {
  process.exitCode = options.probe ? probe() : main();
} catch (error) {
  console.error(`publish-antigravity: ${error.message}`);
  warn(`publish-antigravity stopped: ${error.message.split('\n')[0]}`);
  process.exitCode = 1;
}
