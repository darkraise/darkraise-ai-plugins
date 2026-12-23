# A Codex auto run

In Codex an auto run is one session that builds on through Codex's compaction
to the verification report: no fresh session and no handoff budget.
[auto-run.md](auto-run.md) holds too, but for its "How a session ends". It defers
as [deferred.md](deferred.md) says. Nothing lands by itself in Codex: after the
report the owner says how, whatever the plan's `**Lands by:**` line names.

## Start

The owner sends `Auto run <the plan's path> (dforge:handoff).`, in a new
session or this one. When dforge:planning §5 offers `Auto run` in Codex, its
description is: "This session builds on to the verification report through
Codex's compaction, with no more questions. It never pushes or merges, takes
the recommended option on a choice that is the owner's and reports it, and
waits at each prompt the approval mode raises; with approvals off only its
rules stop a push or a deletion. dforge's Codex hooks keep it going once
trusted in Codex's start screen." On that pick, give the line for the owner to
send, alone in backticks, and end the turn: only their prompt starts a run.

On the line, write `**Run:** auto run in Codex since <YYYY-MM-DD HH:MM>` under
`**Approved:**`, beside `**Branch:**`; take the note if there is one, as
dforge:handoff's "Resume" says, and build. A plan with no note yet is no stop:
build from its first phase that is neither done, deferred nor waiting, and write
the note at that phase's end.

## The turn

Do not end your turn while a phase or the report is left, but for a stop of
auto-run.md's "What to stop for" or the owner's word. "Phase done, shall I go
on?" is no stop, and nothing is asked.

A group that the plan's `## Sessions` line builds `in parallel` is built as
dforge:using-dforge's parallel.md says, one sub-agent a phase: the owner's
approval of the plan is the ask for them.

## The phase end and the note

Each phase end commits and rewrites the note. Its `**Resume:**` line adds:
"after a compaction, read this note and the plan again and go on from
`## Next`." A break of the plan's `## Sessions` only rewrites the note: no
`Continue from` line, and the build goes on.

## The owner's words

A prompt of the owner comes first, Esc too: answer it, and say that the run
waits until they write go on. On "go on" build on from the note's `## Next`.
On "stop" the run stops.

## The stop and the way on

A stop sets the Run line to `stopped <YYYY-MM-DD HH:MM> — <reason>`, writes the
note, and ends the message with `Auto run stopped: <reason>` and then, alone
in backticks, the start line: the way on.

## The finish

The report (dforge:verifying) ends the run: set the Run line to
`finished <YYYY-MM-DD HH:MM>`.

## The hooks and an update

dforge's Codex hooks send a turn that ends too early on, restate these rules
after a compaction, and make the run wait on the owner's words. They answer
the start line beside it: `dforge's Codex hooks hold this auto run …`, or
`Auto run not started: <reason>`, which starts nothing: say why and end. With
no such line the hooks did not answer: say so once, in your first message,
with the likely cause: not trusted (Codex asks in its start screen after an
install or update of dforge; `codex exec` never asks), no Node 18 or newer, or an
error in `<PLUGIN_DATA>/runs.log`. The run then goes by these rules alone. A dforge
update during a run stops the hooks until they are trusted again: then the
owner sends the start line again.
