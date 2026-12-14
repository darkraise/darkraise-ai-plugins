import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parseBoard, rewriteRow } from '../board.mjs';
import { contextSize, formatTokens } from '../context.mjs';
import { nextTask, parsePlan, taskStates, tickTask } from '../plan.mjs';
import { head, relative } from '../repo.mjs';
import { appendEvent, loadState, planState, updateState, taskRecord } from '../state.mjs';
import { refreshHud, taskBrief } from '../status.mjs';
import { fail, git, gitList, mustGit, readText, shortSha, today, writeJson } from '../util.mjs';
import { requireActive } from './next.mjs';

function staged(ctx) {
  return gitList(ctx.root, ['diff', '--cached', '--name-only', '--no-renames', '-z']);
}

export async function run(ctx, argv, { out }) {
  const { values, positionals } = parseArgs({
    args: argv, allowPositionals: true,
    options: { message: { type: 'string', short: 'm' }, 'allow-empty': { type: 'boolean' } },
  });
  const number = Number(positionals[0]);
  if (!Number.isInteger(number) || !values.message) fail('usage: dflow done <N> -m "<type>(<scope>): <subject>"');
  const state = loadState(ctx.paths);
  const active = requireActive(ctx, state);
  if (!active.plan.fields.approved) fail(`${active.rel} is not approved`);
  const record = planState(state, active.slug);
  const tasks = taskStates(active.plan, record);
  const task = tasks.find(candidate => candidate.number === number);
  if (!task) fail(`${active.rel} has no Task ${number}`);
  if (task.done) fail(`Task ${number} is already done`);
  if (task.state === 'blocked') fail(`Task ${number} is blocked (${task.blockedReason}); clear it with \`dflow unblock ${number} "<what changed>"\``);
  if (!task.ready) fail(`Task ${number} waits on Task ${task.after.filter(dependency => !tasks.find(candidate => candidate.number === dependency)?.done).join(', ')}`);

  const boardRel = relative(ctx.root, ctx.paths.board);
  const own = file => file === active.rel || file === boardRel;
  const stagedFiles = staged(ctx).filter(file => !own(file));
  if (!stagedFiles.length && !values['allow-empty']) fail(`nothing is staged; \`git add\` Task ${number}'s files first (or pass --allow-empty for a task that changes no file)`);

  const planBefore = active.text;
  const boardBefore = readText(ctx.paths.board);
  const planText = tickTask(planBefore, number);
  fs.writeFileSync(active.file, planText);
  const after = parsePlan(planText);
  const finished = after.tasks.every(candidate => candidate.done);
  const toAdd = [active.rel];
  if (boardBefore !== null) {
    const row = parseBoard(boardBefore).rows.find(candidate => String(candidate.number) === String(active.plan.fields.board));
    const change = !row ? null
      : finished && row.state !== 'done' ? { state: 'verify', note: `all ${after.tasks.length} tasks done ${today(ctx.env)}` }
        : ['open', 'planned'].includes(row.state) ? { state: 'doing' } : null;
    if (change) {
      fs.writeFileSync(ctx.paths.board, rewriteRow(boardBefore, row.number, change));
      toAdd.push(boardRel);
    }
  }
  mustGit(ctx.root, ['add', '--', ...toAdd]);
  const commit = git(ctx.root, ['commit', '-q', '-m', values.message]);
  if (!commit.ok) {
    fs.writeFileSync(active.file, planBefore);
    if (boardBefore !== null) fs.writeFileSync(ctx.paths.board, boardBefore);
    git(ctx.root, ['reset', '-q', '--', ...toAdd]);
    fail(`the commit failed and nothing was ticked:\n${(commit.stderr || commit.stdout).trim()}`);
  }

  const sha = head(ctx.root);
  updateState(ctx.paths, fresh => {
    const entry = taskRecord(fresh, active.slug, number);
    entry.state = 'done';
    entry.commit = sha;
    if (task.risk !== 'none') entry.reviewPending = true;
  });
  appendEvent(ctx, { plan: active.slug, event: 'done', task: number, commit: sha, ...(task.risk !== 'none' ? { review: true } : {}) });

  const doneCount = after.tasks.filter(candidate => candidate.done).length;
  out(`Task ${number} done · ${shortSha(sha)} · ${doneCount}/${after.tasks.length}`);
  if (task.risk !== 'none') out(`Task ${number} carries risk "${task.risk}": review its commit now (dflow review pack --task ${number}) before building on it.`);
  const size = contextSize(ctx, state);
  // Only the mod compacts on the flag; a figure read from the transcript would end the turn with nothing to follow.
  if (size && size.source === 'mod' && size.tokens >= ctx.config.context.resetAt) {
    // The session id names the conversation to compact: another session open
    // in this checkout must leave the flag alone.
    writeJson(path.join(ctx.paths.stateDir, 'reset.json'), { plan: active.slug, session: ctx.env.CLAUDE_CODE_SESSION_ID || null, at: new Date().toISOString() });
    out(`RESET: the context is ${formatTokens(size.tokens)}, past the ${formatTokens(ctx.config.context.resetAt)} threshold. End this turn now with one line; the build resumes from the plan in a compacted context.`);
  }
  const reloaded = { ...active, text: planText, plan: after };
  const upcoming = nextTask(taskStates(after, planState(loadState(ctx.paths), active.slug)));
  out('');
  if (finished) out('Every task is done. Next: /dflow:review');
  else if (!upcoming) out('No remaining task is ready (blocked or waiting on a blocked task). Run `dflow status`.');
  else {
    const started = updateState(ctx.paths, fresh => {
      const following = taskRecord(fresh, active.slug, upcoming.number);
      if (following.state === 'wip') return false;
      following.state = 'wip';
      return true;
    });
    if (started) appendEvent(ctx, { plan: active.slug, event: 'wip', task: upcoming.number });
    for (const line of taskBrief(ctx, reloaded, upcoming, { designLimit: 0 })) out(line);
  }
  refreshHud(ctx);
  return 0;
}
