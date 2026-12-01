// Lock names and atomic replacement, as lib/lock.sh gives them, so a Node
// process and a shell lock the same file under the same name.
import childProcess from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { naming } from './env.mjs';
import { facts } from './git.mjs';
import { msysDir, toNative } from './paths.mjs';

const win32 = process.platform === 'win32';

// dr_link_target: FILE with its symbolic links followed, spelled as the shell
// builds it; the file need not exist. Fails on a loop.
function linkTarget(file) {
  for (let hops = 0; ; hops++) {
    const stat = fs.lstatSync(toNative(file), { throwIfNoEntry: false });
    if (!stat || !stat.isSymbolicLink()) return file;
    if (hops >= 40) throw new Error(`too many symbolic links: ${file}`);
    const target = fs.readlinkSync(toNative(file));
    // On win32 a link read natively names C:\x, which is absolute too.
    file = target.startsWith('/') || path.isAbsolute(target) ? target : `${path.dirname(file)}/${target}`;
  }
}

// `cd -P DIR && pwd -P`: on win32 only the MSYS shell spells it as lib/lock.sh
// sees it; elsewhere it is the real path.
function physicalDir(dir) {
  return win32 ? msysDir(dir) : fs.realpathSync(dir);
}

// The git common directory and object format for DIR, as
// `git rev-parse --git-common-dir` answers them; it also answers inside a git
// directory, where facts(), which needs a work tree, gives null.
function repository(dir) {
  const known = facts(dir);
  if (known) return { commonDir: known.commonDir, objectFormat: known.objectFormat };
  const result = childProcess.spawnSync('git', ['-C', toNative(dir), 'rev-parse', '--path-format=absolute', '--git-common-dir', '--show-object-format'], { encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) return null;
  const [commonDir, objectFormat] = result.stdout.split(/\r?\n/);
  return { commonDir, objectFormat };
}

// lockBase(file) — the path dr_lock_base prints: inside the git common
// directory for a file in a repository, else a dotfile beside the file.
export function lockBase(file) {
  const target = linkTarget(file);
  const dir = physicalDir(path.dirname(target));
  const name = path.basename(target);
  const repo = repository(dir);
  if (!repo) return `${dir}/.${name}`;
  // What `printf '%s' "$dir/$name" | git hash-object --stdin` prints.
  const content = Buffer.from(`${dir}/${name}`, 'utf8');
  const key = crypto.createHash(repo.objectFormat === 'sha256' ? 'sha256' : 'sha1')
    .update(`blob ${content.length}\0`).update(content).digest('hex');
  const locks = `${repo.commonDir}/${naming.locksDir}`;
  fs.mkdirSync(locks, { recursive: true });
  return `${locks}/${name}.${key.slice(0, 12)}`;
}

// replace(file, text) — dr_replace: write a dotfile beside the file, then
// rename it over the file, so a reader never sees a partial file. A link is
// written through to its target, and an existing file keeps its mode.
export function replace(file, text) {
  const target = toNative(linkTarget(file));
  const old = fs.statSync(target, { throwIfNoEntry: false });
  const prefix = path.join(path.dirname(target), `.${path.basename(target)}.`);
  let tmp;
  let fd;
  for (let tries = 0; fd === undefined; tries++) {
    tmp = prefix + crypto.randomBytes(6).toString('base64url').slice(0, 6);
    try {
      fd = fs.openSync(tmp, 'wx', 0o600);
    } catch (error) {
      if (error.code !== 'EEXIST' || tries >= 100) throw error;
    }
  }
  try {
    try {
      if (old) fs.fchmodSync(fd, old.mode & 0o7777);
      fs.writeFileSync(fd, text);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, target);
  } catch (error) {
    fs.rmSync(tmp, { force: true });
    throw error;
  }
}
