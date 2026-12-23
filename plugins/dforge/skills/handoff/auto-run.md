# In an auto run

In Codex this is one session: read [codex-run.md](codex-run.md) too; "How a
session ends" below is Claude Code's. On Claude Code the start line
`Auto run <the plan's path> (dforge:handoff).` is answered with
`/dforge:cockpit run <the plan's path>`, alone in backticks, for the owner to
type, and nothing more; a plan's `**Run:**` line says nothing there.

An auto run is a chain of fresh sessions with nobody at the prompt. Your prompt says
so; without it none of this applies.

## How a session ends

Your last message ends with one of these two, alone on its line:

- `Continue from <path to the note>: <the next step>.` after dforge:handoff. A fresh
  session is started for you.
- `Auto run stopped: <reason>`: one sentence that says what the owner has to
  do or settle, and nothing of how the run goes on: the cockpit shows that.
  Never write "tell me approved", "say go on" or the like. No prompt comes
  after it.

Never both: the second ends the run, whatever stands under it.

Write the note before either line and after the last commit: its `**Where:**` line
ends in the head's sha7, never in other words, since the cockpit reads it to tell a
clean stop from a session that ended early; and leave no agent or shell running but
what a `Stays:` line names. A second note that lacks something stops the run. A note
never says that the work is an auto run: the prompt of each session says so. After
the last phase hand off; a session that finds none left runs dforge:verifying. The
session that writes the report ends the run by that alone: it needs neither a note
nor one of these lines.

A turn may also end with neither line while a long command or a phase's agent runs
in the background: its end starts the next turn.

## What to defer

Ask nothing: nobody is there. What only the owner can settle becomes an
item, as [deferred.md](deferred.md) says, and the run goes on:

- a step that deletes, overwrites for good, pays or sends something out, unless a
  line of the plan's `## Approvals` approves exactly that one;
- what only the owner has: a key, an account, a device, the answer to a tool with
  a prompt of its own;
- a change to a file listed as the owner's below;
- a step the plan does not name that lowers a protection or a check (a permission, a
  hook, a gate's limit, a test switched off) or changes the machine outside the
  checkout (a global install, a system setting);
- a check still red after three fixes for three causes: commit what passes, the rest
  is an item, `not done`, with what was tried;
- a push, a merge or a release. Never push, merge or release in a run: after the
  report the cockpit lands the branch as the plan's `**Lands by:**` line says.
  Merging a parallel phase's `dforge-phase/…` branch is part of the build, and so
  is the default branch, or a parent's branch, merged into a design's part before
  its Verify (dforge:planning's parts.md): a conflict there is a stop.

## What to stop for

Stop only for:

- phases left that all wait for an item: `Auto run stopped: phases 5 and 6 need
  item 1`;
- a `- Stop: <what the owner does>` step of the plan, taken once the phase's
  other steps and its `(done)` mark are committed, and then the handoff note is
  written; a `Try it` phase's stop is its first step, taken with the phase
  unmarked once the earlier phases are committed and the note written
  (dforge:using-dforge's try-it.md). Either way its stop line is `Auto run
  stopped: ` and the `- Stop:` step's words as they are, word for word;
- a place that is not clear, or not here: whatever dforge:using-dforge's
  work-folder.md or "Resume" says to ask or to stop for;
- commits or uncommitted work that the note, the plan's Log and your prompt do
  not account for (the note itself aside).

## A choice that is the owner's

Where you would stop and ask in an attended session, take the option you would
recommend and go on. Write it in the plan's `## Log`:

```
- <date> · phase <n> · Owner choice <k> (<the option, at most six words>): <the question> — because <reason>; not <the others>; affects <asked items, phases, files>
```

- The `## Open questions` of a note you start from are such choices too: do not
  ask them, take each one's recommended option and log it.
- Leave the plan's asked items, decisions and acceptance lines as they were
  approved: this line says where the work departs from them.
- A later phase that builds on a choice adds itself to that line.
- An asked item that a choice leaves met only in part is a `gap` row that names
  the choice and its item.
- A session that ends the run, finished or stopped, opens its last message
  with the choices so far, or says there were none.

## Uncommitted changes

When your prompt names files as the owner's, list them in the plan's `## Log`
as `Owner's files: <paths>` and leave them alone. A file on an older such line that
your prompt does not name and `git status` shows clean is theirs no longer: a phase
may change it.

When it says that you start inside a phase, or sorts the uncommitted files:

- The owner's: as above.
- The run's, left by the last session: take them up as
  [reconcile.md](reconcile.md) says.
- Not known whose: your prompt says which is the run's. Any other is the owner's:
  list it there too and leave it alone.

When it says the last session ended early, the commits after the head it names and
every other uncommitted change are that session's: take them up the same way,
then finish or redo the phase in hand.
