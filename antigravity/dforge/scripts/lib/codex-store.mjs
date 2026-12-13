import fs from 'node:fs';
import path from 'node:path';
import { acquireLock } from './darkmem-mirror.mjs';

export function directory(root, ...parts) {
  let dir = fs.realpathSync(root);
  for (const part of ['.dforge', ...parts]) {
    if (!part || part === '..' || part.includes('/') || part.includes('\\')) throw new Error('invalid state directory');
    dir = path.join(dir, part);
    if (fs.lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`refusing symlink ${dir}`);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (part === '.dforge') {
      try { fs.writeFileSync(path.join(dir, '.gitignore'), '*\n', { flag: 'wx', mode: 0o600 }); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    }
  }
  return dir;
}

export function read(file, fallback = null) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return fallback;
  if (!stat.isFile() || stat.size > 1024 * 1024) throw new Error(`invalid state file ${file}`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function write(file, value) {
  if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`refusing symlink ${file}`);
  const temp = `${file}.${process.pid}.tmp`;
  const text = `${JSON.stringify(value, null, 2)}\n`;
  if (Buffer.byteLength(text) > 1024 * 1024) throw new Error('native record exceeds 1 MiB; reduce the result or inspect the oversized request interactively');
  try {
    fs.writeFileSync(temp, text, { flag: 'wx', mode: 0o600 });
    fs.renameSync(temp, file);
  } finally { fs.rmSync(temp, { force: true }); }
}

export function change(file, fn) {
  const deadline = Date.now() + 10000;
  let release;
  while (!(release = acquireLock(`${file}.lock`))) {
    if (Date.now() >= deadline) throw new Error(`record is busy: ${file}`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
  }
  try {
    const next = fn(read(file)); write(file, next); return next;
  } finally { release(); }
}

export function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (error) { return error.code !== 'ESRCH'; }
}
