// PostToolUse hook (Edit, Write): when the edited file is a UI file
// (scripts/ui-proof paths), return ui-lint's findings as additional context,
// and on the first UI edit of a session that has not loaded dforge:ui-ux,
// name the skill once; in fast mode it does neither. It never blocks: it
// prints nothing or one hookSpecificOutput object, and exits 0.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { failAt, home, trace, trAlnum } from '../env.mjs';
import { readHookInput, standDownActive } from '../hook-input.mjs';
import { dforgeStoresInit, ExitError } from '../stores.mjs';
import { UIUX_DEFAULT_GLOBS, uiuxGlobs, uiuxIsUi, uiuxRanSkill } from '../ui-ux.mjs';

const isFile = (p) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

// A malformed store config costs only the steps that need the stores, as the
// shell's $(…) did: without a profile the globs are the defaults, and when
// the stores cannot be read the profile's globs are none.
function globsFor(root) {
  let docsRoot = null;
  try {
    docsRoot = dforgeStoresInit(root, { native: true }).docsRoot;
  } catch (error) {
    if (!(error instanceof ExitError)) throw error;
  }
  if (docsRoot && !existsSync(`${docsRoot}/ui-ux/profile.md`)) return UIUX_DEFAULT_GLOBS;
  try {
    return uiuxGlobs(root, { native: true });
  } catch (error) {
    if (!(error instanceof ExitError)) throw error;
    return [];
  }
}

export async function main() {
  let text;
  try {
    text = readFileSync(0, 'utf8');
  } catch {
    return 0;
  }
  const input = readHookInput(text);
  if (input === null || standDownActive(input.sessionId)) return 0;
  const given = typeof input.toolInput?.file_path === 'string' ? input.toolInput.file_path : '';
  if (!given) return 0;
  let file = given.replace(/\\/g, '/');
  if (!/^(\/|[A-Za-z]:\/)/.test(file)) file = `${input.cwd || process.cwd().replace(/\\/g, '/')}/${file}`;
  if (!isFile(file)) return 0;
  let dir = file.slice(0, file.lastIndexOf('/'));
  if (dir === '' || /^[A-Za-z]:$/.test(dir)) dir = `${dir}/`;
  // git prints its top level resolved (C:/ on Windows, symlinks followed), so
  // the relative path comes from --show-prefix, not from cutting FILE.
  const top = spawnSync('git', ['-C', dir, 'rev-parse', '--show-toplevel', '--show-prefix'], { encoding: 'utf8', timeout: 10000 });
  const [root = '', prefix = ''] = (top.status === 0 ? top.stdout : '').split('\n').map((line) => line.replace(/\r$/, ''));
  if (!root) return 0;
  const rel = `${prefix}${file.slice(file.lastIndexOf('/') + 1)}`;
  if (!uiuxIsUi(rel, globsFor(root))) {
    trace('edit:not-ui');
    return 0;
  }
  trace('edit:ui');
  const { fastModeOn } = await import('../fast-mode.mjs');
  if (fastModeOn(input.transcriptPath)) return 0;
  const { lintFiles } = await import('../ui-lint.mjs');
  const lint = lintFiles([rel], (name) => `${root}/${name}`);

  let remind = '';
  let marker = '';
  if (input.sessionId) {
    marker = `${home()}/.claude/dforge/sessions/turns/${trAlnum(input.sessionId)}.ui-ux`;
    if (!existsSync(marker)) {
      if (uiuxRanSkill(input.transcriptPath)) mark(marker);
      else remind = `This edit changes a UI file (${rel}). Load dforge:ui-ux with the Skill tool: it owns UI/UX work, and the work is not done until it is proven in the running UI.`;
    }
  }

  let context = '';
  if (lint.findings.length > 0) {
    context = `dforge ui-lint, ${lint.findings.length} finding(s) in ${rel}:\n${lint.findings.map((line) => `- ${line}`).join('\n')}`;
  }
  if (lint.status === 2) context = `dforge ui-lint could not run on ${rel}; its findings are unknown, so lint it by hand.`;
  if (remind) context = context ? `${context}\n\n${remind}` : remind;
  if (!context) return 0;
  if (failAt('edit-before-output')) throw new Error('DFORGE_FAIL_AT=edit-before-output');
  // jq -n's indented form, which escapes DEL as jq does.
  const out = JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: context } }, null, 2);
  process.stdout.write(`${out.replace(/\x7f/g, '\\u007f')}\n`);
  // The marker is written once the reminder is printed, so a hook that dies
  // first leaves the reminder for the next edit.
  if (remind) mark(marker);
  return 0;
}

function mark(marker) {
  try {
    mkdirSync(marker.slice(0, marker.lastIndexOf('/')), { recursive: true });
    writeFileSync(marker, '');
  } catch {}
}
