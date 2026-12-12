## Invoking a skill

agy has no Skill tool. Where a skill says to call the Skill tool with
`dforge:<name>`, open `<plugin-root>/skills/<name>/SKILL.md` with `view_file`
and follow it in the same turn. The plugin root is the parent of the `skills/`
directory; the package's `SessionStart` hook names it. Naming the skill in a
message is still not invoking it.

Follow [native startup and preferences](../../../reference/antigravity-startup.md)
when entering a skill directly. It surfaces the supported workflow, worktree
and finish questions.

## Subagent dispatch

Dispatch review and QA seats with `invoke_subagent`, naming one of the
package's agents (`dforge-judge`, `dforge-judge-inherit`,
`dforge-acceptance-qa`). The agent file fixes its model tier and tool
allowlist; [native-antigravity.md](../../../reference/native-antigravity.md)
§Dispatch and review says which agent each seat takes. Put the whole brief in
the task message: the child does not see this conversation.

## Older layout check

Only the package's `SessionStart` hook runs, and it does not report a
repository or home that still uses an older layout. Run `scripts/repo-audit`
once at the start of a session; if it prints an `older layout` line, use the
`dforge:migrate` skill before any other work.

## Asking your human partner

Apply this policy whenever a skill asks for clarification, a preference or a
decision, including during execution. Honor answers and authorization already
given; ask only when something remains unresolved.

**A required question stays pending until the user answers.** Before asking,
decide whether the answer is required to choose scope, approach or the next
action. If it is, ask and wait; do not continue workflow execution while it is
pending. Treat a question as optional only when the work can proceed within
existing authorization without its answer, and say it is optional.

| Situation | Required question |
| --- | --- |
| Someone is attached to the conversation and `ask_question` is callable | Call it and wait for the answer. |
| A headless conversation (no one attached; not reachable until the unattended auto run ships) | Do not call `ask_question`. Ask in the final message and end the turn on the question. |
| No usable question tool | Ask in the final chat message and end the turn on the question. |

A tool returning, an empty or cancelled response, a preselected option,
silence or elapsed time is not an answer. Resume only when the user supplies
the required decision or explicitly changes the request so it is no longer
needed. Do not send duplicate questions or run sleep/poll loops.

`scripts/ask` records a question and releases a Claude Code Stop hook; on
Antigravity it exits 2 and writes nothing. Use the policy above instead. This
covers finishing-a-development-branch's `scripts/ask "<question>"` and
closing-a-milestone step 6.

## Ending on the next-step block

agy has no Stop hook, so nothing holds a turn that ends without the next step.
Run `scripts/next-step` at every step a skill says to end on its block, not
only on an early stop: a plan finishing, a milestone audit's stop or close, a
handoff. It infers the host and a stable per-conversation ad hoc key from
`ANTIGRAVITY_CONVERSATION_ID`; add `--host antigravity` when the variable is
not set. End the message with the block it prints, verbatim. Its launch line
is `agy --model <model>-<effort> -i '<resume prompt>'`.

## Environment detection

Skills that create worktrees or finish branches detect their environment with
read-only git commands before proceeding:

```bash
GIT_DIR=$(cd "$(git rev-parse --git-dir)" 2>/dev/null && pwd -P)
GIT_COMMON=$(cd "$(git rev-parse --git-common-dir)" 2>/dev/null && pwd -P)
BRANCH=$(git branch --show-current)
```

- `GIT_DIR != GIT_COMMON` → already in a linked worktree (skip creation)
- `BRANCH` empty → detached HEAD

A sandboxed command cannot write `.git`, so a commit fails there in a linked
worktree and in a plain checkout alike
([native-antigravity.md](../../../reference/native-antigravity.md) §Sandbox).
Commits need a command the user approves outside the sandbox; never set
BypassSandbox yourself.

## Finish preference

Ask the finish preference before a run and record it. Finishing carries out a
recorded choice at once, so it needs no scheduler
([finish-preference.md](../../../reference/finish-preference.md)).

## darkmem at session start

In a repository that syncs with darkmem
(`bash <plugin-root>/scripts/dforge-path project` prints its project), or one
with a family still in the mirror (`bash <plugin-root>/scripts/dforge-path store`
names `darkmem`), start each session with
`bash <plugin-root>/scripts/darkmem-sync reconcile`, then `bash <plugin-root>/scripts/darkmem-sync pull`,
and read what they print: a `darkmem-sync reconcile:` line names a family
that moved or stayed and why. At the stop points
[project-state.md](../../../reference/project-state.md) §darkmem sync points
names, run `bash <plugin-root>/scripts/darkmem-sync push`;
nothing pushes for you at the end of a turn.
