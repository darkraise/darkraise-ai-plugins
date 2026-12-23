---
name: verifying
description: Use when every phase of a plan is built, before calling the work done - independent review of the diff against the plan, the long gates once, the UI driven against its mockups, and a report that gives every asked item a checked row or an honest gap.
---

# Verifying

Start the long gates first, in the background; the review and the UI go on beside
them.

## 1. Review

Write the diff to a file: `git diff --output=<file> <base>..HEAD -- ':!docs/dforge'`
(base: the `**From:**` line or the Log). A plan with a `**Design:** … · part` line
takes [parts.md](../planning/parts.md)'s "Before its Verify" first: it merges the
default branch in and names the base. One reviewer reads up to about 3,000 changed
lines; more are split by area among reviewers dispatched in one message.

The reviewer is `dforge:judge-opus`, or `dforge:judge-fable` when the plan's
panel read it through the `risk` lens. Where one cannot run:
[no-agents.md](../planning/no-agents.md).

Each reviewer gets [reviewer.md](reviewer.md), the plan's path, the diff file and
its part. Then one judge (`dforge:judge-opus`) rules on the findings, by "The judge"
there. Until each has answered, change no file of the checkout but in `evidence/`,
not through a shell either. Fix each confirmed Blocker, High and Medium finding,
commit, and send the fix's diff to the judge once, a red gate's with it. List each
confirmed Low finding in the report and leave it.

## 2. Gates

Run each gate the plan names once, within its budget, and go by its own exit code,
not a pipe's. The report has a row for each, by its name there.

- One marked `heavy` waits its turn among all sessions here: run it by
  [commands.md](../using-dforge/commands.md)'s "A heavy one".
- A fix waits until the gates that read its files have ended. Then run again only
  the gates those fixes can reach.
- A gate that measures time runs alone, last.
- A gate CI runs on the push is not run here, nor a suite that cannot pass on this
  machine at all: its row says `on CI` until its run is read.
- Failures known before the work are listed by name, in the project's rules or
  the plan's Gates. A gate with no others is `pass, known failures only`. Run any
  failure not on that list once at the base, in a `git worktree add --detach`
  removed after, never by stash or checkout: fix what the work broke, report the rest.

## 3. UI

Drive each acceptance line marked `UI` in the running app, as the plan says and by
keyboard too, at the mockups' sizes and with their data. Save a screenshot of each
state in `evidence/`; after a fix drive again the flows it can reach. Look at each
yourself beside its mockup and interaction lines. Then `dforge:judge-sonnet-high`
does so, by "The pictures" in reviewer.md, told the paths and not what you saw. What
differs is fixed, or its row says `no`. A flow you cannot drive goes on the owner's
demo list with exact steps.

## 4. The report

Write the report next to the plan as `verify.md` (`<plan>.verify.md` in
`docs/dforge/plans/`), with [report-template.md](report-template.md). After an auto
run it and your last message open with its table `## Choices made for the owner`.
Every asked item gets exactly one row:

- **Done and checked:** the evidence (test, command and result, screenshot); a file
  that the item is about has been opened.
- **Not verified:** why not, and what the owner should try.
- **Gap:** what the item asks and the result lacks, and what closing it takes.

After an auto run every row that is not "done and checked" names its item, and the
message lists the items: [deferred.md](../handoff/deferred.md), "At Verify".

Hold every row against the item's words, not the plan's phases. Then tell the
owner: the outcome first, the rows that are not "done and checked", the
demo list, the gates and the findings. While such a row stands the work is not done:
ask about each in the message, above `## Next`.

End the report and the message with `## Next`: a numbered list, not bullets, of at
most three lines, the recommended one first, each `<n>. <step> — <why> · ` and then
the exact prompt or command that starts it, in backticks; the first step begins
`**Recommended:**`. Draw them in order from what only the owner can settle to
close the plan (a row left open, an `Owner choice`); a fix worth making before it
lands (a confirmed Low that changes what the owner sees or reads); the next piece (the
design's next part, another open plan or design, a follow-up from "Not in scope,
noticed"). Prompts take the skills' forms: `Plan <design.md> part <n> with
dforge:planning.`, `Continue <plan.md>`, `Build <plan.md> (dforge:using-dforge).`, a
`git` or `gh` command. Verify starts none of them. `## Next` has no `?` outside
backticks.

Once the report is written, delete the plan's handoff note, and the questions note
this work started from, their `.gitignore` as
[work-folder.md](../using-dforge/work-folder.md) says, and stop what you left running
in the background, but what the message names: `Stays: <its id> — <why>`. A clean
report, every asked row done and checked, no gate failed or still `on CI`, closes the
plan by itself, or once its branch has landed. When the plan was built on a `dforge/…`
branch, ask in the message's text, above `## Next`, how its branch lands: a merge, a
pull request or leaving it; never in a dialog, which takes the message's place, and
with the one of `**Lands by:**` recommended. An auto run asks nothing and lands
nothing: the cockpit lands the branch after the report, by that line. On their
answer, read dforge:planning's worktree.md and take the steps of "Close it" yourself:
a bare `git merge` and `git worktree remove` lose the plan's ignored files. In a
worktree never move or merge: with the cockpit have the owner press Merge, Pull
request or Leave; else end with `cd '<the main checkout>'; claude 'Close <the plan's
absolute path in the worktree>: <landing>.'`, on another host the folder and the
`Close …` prompt.
