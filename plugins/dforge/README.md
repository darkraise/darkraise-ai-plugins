# dforge

Plan, mock up, build and verify. dforge puts the effort at the two ends of a
piece of work: a good plan going in, a verified result coming out. The build
between them is the session's, under a short set of rules. No ledgers, and no scripts
but one small program for [heavy checks](#heavy-checks) and the hooks of a
[run in Codex](#auto-run-in-codex): the skills are plain Markdown
and can be read by any agent that takes skills; whole pieces of work went through in
Claude Code's terminal and in Codex.
On Claude Code a [cockpit](#cockpit) shows the plan in hand, and can run it
from session to session on its own.

## The four steps

| Step | Skill | What happens |
|---|---|---|
| First, when what to build is not settled | `dforge:brainstorming` | Talk the idea through: the code read first, a plain opinion, questions in rounds with a recommended answer each, the real ways with the smallest one among them. It ends with the numbered asks, in chat and in a short `design.md`, or with "not worth building": a `design.md` there is by then stays, marked dropped with the reason. |
| Plan | `dforge:planning` | Read the code; write one short plan: the owner's asks, numbered; design decisions with recommendations; questions for the owner; phases, each with a check of a minute at most; acceptance per ask; the gates the changed files call for. One reviewer reads it through every lens (requirements, design, feasibility, verification, plus risk and UI when they apply), one judge rules on the findings, and a further round goes only to a lens the judge names; the owner approves once. |
| UI mockup | `dforge:ui` | When there is a user interface: mockups of each screen in each state, with the interactions written beside them, approved with the plan, and a way to drive the finished app without a person. A picture you ask to see stands in the message itself, where the host can draw one. |
| Build | rules in `dforge:using-dforge` | Phase by phase: test first where cheap, the general behaviour, the simplest code, only what the phase needs, short checks, long commands in the background, decisions noted in the plan's log, and one commit a phase, of its own files, with a subject of 72 characters at most and the why in three lines at most. |
| Verify | `dforge:verifying` | Independent review of the diff against the plan and a judge, fixing what is Medium or worse and listing the rest; the plan's gates once, beside the review, and what CI runs left to CI; every UI flow driven in the running app and compared with its mockup, once more by an agent that drove none of them; a report that gives every asked item a row: done and checked, not verified, or a gap, and the next step, with the prompt that starts it. |

Also `dforge:debugging` (root cause before a fix) and `dforge:handoff`: a long
build runs as a chain of fresh sessions, each ending with a handoff note next to
the plan, at a phase boundary or, far past the budget, inside a phase, and the
next resuming from it, rather than one session filling its context. A plan has at most one note, and none once its
report is written. Every session that writes one ends with a line to paste into the
next, `Continue from <the note>: <the first step>.`, the note by its full path and
the step whole; when it does not, the cockpit shows that line under its answer, in
the terminal, and either way a line that names `Resume`, which does it in one press. While a question to you is open there is no such line: a session asks
or hands off, never both. Work on a game starts at `dforge:game-development-studio`
([Games](#games)).

Each piece of work has a folder of its own in `docs/dforge/work`, named by its date
and time and a short name, such as `2026-05-02-0930-export`:

| File | What it is |
|---|---|
| `design.md` | What a talk settled. Its `**Status:**` line says how far it is: `not planned`, `planned — plan.md`, `partly planned — 1 of 3 parts`, `done — <date>`, `done but for asks 5, 8`, `built without a plan — <commit>` or `dropped — <why>`. |
| `plan.md` | The plan, and the state of its build. |
| `handoff.md` | The note for the next session. Git never sees it: a `.gitignore` beside it hides both. |
| `verify.md` | The report. |
| `deferred.md` | What an auto run [left to you](#what-a-run-leaves-to-you), and what you put off yourself. |
| `mockups/`, `evidence/` | The approved screens; what reviewers found, the output of long checks, drive scripts and screenshots. |

A plan from before this layout stays in `docs/dforge/plans` with its files beside
it until it is closed; nothing is moved. A `HANDOFF.md` at the root is still read,
and replaced by a note in a folder at the next handoff.

Whether Git holds `docs/dforge` is yours to choose. Where it is ignored, every
design, plan and report lies on this disk alone, and `git clean -fdX` deletes them
all. `git init docs/dforge` gives the folder a history of its own, which `git clean`
passes over unless `-f` is given twice, and a private remote there holds against a
dead disk; dforge makes no commits in it, so ask for them in the project's
`CLAUDE.md`. Where Git tracks the folder, closing a plan commits all of it, and the
screenshots of a plan with screens, megabytes at times, stay in the project's history
and in its pull requests: `docs/dforge/**/evidence/` in `.gitignore` leaves them out
and keeps the texts.

A phase's heading says `(building from <commit>)` while it is built and `(done)`
after. When a crash or a closed terminal ends a session in between, say
`Continue <the plan's path>`: the next one finds the commits, the uncommitted
files and the processes that were left, tells you, and finishes the phase. A plan
is closed by a clean report, or once its branch has landed where it is to land, or
by you: accept the report or give the plan up, and the session writes a
`**Closed:**` line in it.

A plan's `**Branch:**` line says where it is built, from the moment its build
starts. Git has a branch in one worktree at a time, so a plan that was copied into
another worktree, by you or by Git, is not taken for a second build: a session
there builds nothing and says which branch and folder it belongs to, and so does a
session that gets a handoff line meant for another place. Built in this checkout, a
plan uses the branch you are on. Only on the default branch, on a detached head, on
the `dforge/` branch of other work, or on a branch another open plan names does the
session make `dforge/<the folder's name>` and switch to it. When you rename, merge or
delete a plan's branch yourself, the next session asks what became of it.

One plan is built in a checkout at a time. A second start is refused: `"Export CSV"
is being built in this checkout. Build this one in a worktree, or finish or close
that one first.` A build already under way always goes on. Two sessions that start
in the same second are not caught, nor is a build that uses neither the skills nor
the cockpit.

A plan can be built in a Git worktree of its own, so that your checkout stays
yours: once the plan is approved the session first asks where, and recommends
`New worktree` when you have uncommitted changes; how to build it is asked only
after `This checkout`. When another plan is being built here, a worktree or
`Not now` is all it offers. The session makes
`.claude/worktrees/<the folder's name>` on the branch `dforge/<the folder's name>`,
installs the project there and gives it ports and a database of its own where the
project has them; your uncommitted changes stay behind. With the cockpit, when
its turn ends the cockpit moves this session into the worktree, and it asks there
how to build the plan; you open nothing. Without the cockpit it builds nothing
itself and gives you the line to start there, `cd '<the worktree>'; claude 'Ask how
<the plan> is built (dforge:planning §5).'`, which starts the host's plain `claude`
in PowerShell and in bash; the session it opens asks how to build it. A session under
a profile of its own (`CLAUDE_CONFIG_DIR`) sets it in the line: a plain `claude` opens
your default one, with another account. The plan
and its note live there from then on, and the copy in the main checkout only says
where. Remove a worktree through dforge: `git worktree remove` by hand takes an
ignored note with it and says nothing. Once you accept the report you choose a
merge, a pull request or leaving the branch, and a session in your main checkout
closes it: the branch lands in the default branch, and the worktree goes after
you have seen which ignored files go with it.

With the cockpit you land it by a press. Under the report, in the worktree's own
cockpit and in the main checkout's, Plans shows `Land it  [ Merge ]  [ Pull
request ]`. A press is your word on the report as it stands. It is refused, with
the reason under the buttons, while this session works, holds unsent text or runs
an auto run; while the main checkout is not on its default branch (where no remote
names one, the branch the plan's was made from, else `main` or `master`), has a build
in hand or has tracked changes; and while another session lands a plan into the same
main checkout (press the same button again to land all the same). While a press is
being sent its row says `sending…`, and no other lands anything. It is refused once, too, when
you wrote into the main checkout's copy of the plan while the worktree built it:
the landing takes that copy away, so Plans names your words first, and a Close
that you type asks you about them. Otherwise a session in the worktree first goes
back to the main checkout, and `Close <the plan in the worktree>: merge.` (or
`pull request, before the push.`) goes into the conversation, cleared first only
when its context is over 75% of the handoff budget. The pull request's Close
pushes the branch with `-u`, opens the pull request with `gh`, and writes its link into
the plan. Where `gh` cannot, you get the link that the push printed, and Plans says
`branch pushed: open its pull request`. Beside either stands `[ It is merged ]`, which
sends `… pull request, merged.` after you merge it on the remote. One session at a
time lands into a main checkout: it holds a claim under `~/.darkraise/dforge/claims/` during its turns only, stamped
each minute, also while it waits at a permission prompt. One stamped over ten
minutes ago is taken over: the session that takes it is told to look first for a
landing half done, and one that loses its claim is told as well. In a linked
worktree, Repo names it beside `[ Leave ]`, which takes this session back
to the main checkout. Without the cockpit a session in a worktree never moves itself
or merges from there: it gives the `cd '<the main checkout>'; claude 'Close …'` line
the report ends with.

In the main checkout, Repo lists each landed worktree under `landed, to
remove:` with `[ Remove ]`. The first press shows what goes with it, and removes
nothing: its untracked files with their sizes and its changed ones; dforge's own files there that the main
checkout lacks or has in an older form; its ignored entries with their size, and
last those that a build makes again (`node_modules`, `dist` and the like); its
background sessions; and its branch, or under the list why that one stays. Of each sort twenty are named at most: where
Git ignores more, up to ten `.env` files, then the rarest kinds, the others counted
by folder.
When Git does not answer, or a session you have open stands in the folder, the
Repo says that in place of a list. The keys stand on `Keep it` then, which takes the
press back, as Escape does. The second press, `Remove`, or `Force remove` when untracked or changed
files would go, reads it all again and removes nothing if anything changed. Then the
cockpit runs `claude stop <id>` for each background session there, moves the folder aside and
back with `git worktree move` to see that nothing holds it (on Windows only:
elsewhere a terminal standing in it is not seen, and nothing is removed while the
sessions cannot be listed; after a stop it tries for ten seconds while the
session lets go), then `git worktree remove <folder>`, with `--force` only for
Force remove. The branch goes as well, by `git branch -D dforge/<name>`, when Git
says that your default branch, here or on the remote as last fetched, has its
commits. Else it stays, and so it does after a squash: the list says it
beforehand, and that command is yours to run. Where Git gives up halfway, as over a
file that a program still runs, Repo names the folder for you to delete by hand.

With the cockpit, `Where` in your main checkout offers `Background` as well, put
first for a design's part, with uncommitted changes, or when another plan is
being built here. The session makes the worktree as for `New worktree`, and when
its turn ends the cockpit starts a Claude Code background session in the
worktree, with `claude --bg --name '<the folder's name>' --permission-mode <mode>
'/dforge:cockpit run <the plan>'`, and the session tells you its id: you paste
nothing. Where it cannot start one (no terminal, a background session itself, a
session already there, no list of the sessions, or a failed start), the session ends
with that line for you to run. A start that has given no answer in 30 seconds is
looked for among the sessions there. When none is found, whether it started is not
known, and you get no line: a second session could come of it. The background
session builds the plan as an auto run to its report, with no more questions, and
then its branch [lands as the plan says](#after-a-runs-report);
the main checkout's Plans shows its run, a session with no run yet, or `▲ no session
builds it  [ Run in background ]`, which starts it again, as `/dforge:cockpit run <plan>` typed there
does, with no question: what a session that died left uncommitted is sorted by the
note. While `claude agents` cannot be read it says `▲ its session cannot be looked
up`, and has no button. The mode is the permission mode of the session that planned
it, or `manual` where that one cannot build (`default`, `plan`, `dontAsk`). In `manual` the run
waits at each prompt until you answer it. When the session runs under a profile
of its own (`CLAUDE_CONFIG_DIR`), the cockpit starts the background session under
it; a line it gives names the profile in two lines, bash and PowerShell;
`claude agents`, `claude attach` and `claude stop` too need that profile, set as
the lines set it. Several plans run at once this way, each in its own worktree
with its own run: `claude agents` lists them (`claude agents --json --cwd '<the
main checkout>'`), and `claude attach <id>` answers a prompt, goes on after a stop
with `a`, or shows why one sits idle with no run. `claude rm` is yours, and so is
`claude stop` but for a background session in a worktree you Remove. The runs
share one account's usage limits. A design's part gets no worktree until the
parts it depends on have their reports, read in their worktrees, and the session
names the parts you can plan next.

A design too big for one plan is split into parts, each a plan of its own that
lands and is useful alone. Its roadmap names each part's asks, the areas it
changes, the parts it `Depends on` and its folder. The reviewer and the judge read
such a design once, before its first part is planned; a part is planned in your main
checkout and starts once the parts it depends on have their reports. A part made
while the part it depends on has a report but has not landed is stacked on that
part's branch and lands after it, into the default branch. Before its Verify a
part merges the default branch in and is reviewed against it. The last part to land
runs the plans' Gates once on the default branch and looks up each ask of the design
in the parts' reports: the design is then `done`, or `done but for` the asks it tells
you of.

A plan can stop for you to use the product, where later phases depend on what you
find: a phase `Try it — <what>` whose first step is a stop line that says what to
try, where, how you see that it works, and the `feedback.md` your findings go in.
Go on when you are done: with no file, or an empty one, nothing is wrong and the
run goes on. A defect against what the plan asked is fixed in that phase; anything
new becomes a new design that follows the plan, for a plan of its own.

On Claude Code phases are always built in order, a group the plan names `in
parallel` too, one phase after another, and its Log says so; there several plans
run at once instead, as background sessions. On other hosts phases are built in
order unless the plan says otherwise: when two or three share no file and need
nothing from each other, planning may propose to build them at once, and you
approve that with the plan: its Sessions line then reads `phases 2-4 in
parallel`. The session makes a worktree a phase under `.claude/worktrees/`, on a
`dforge-phase/` branch, and starts one sub-agent a phase in it, with none of the
conversation; in Codex these are its own sub-agents, started in one turn. It
merges them one by one, checks the merged code after each and once more at the
end, and removes the worktrees. Where the
host has no such agents, or there is any doubt, it builds them in order. Agents
use the session's own model, unless the plan names another.

### Heavy checks

Two suites at once on one machine make each other fail at their time limits. So a gate
that the plan marks `heavy`, because it fills the machine or measures time, waits its
turn. A small program, `hooks/heavy.mjs`, holds it back until no earlier heavy command
is left, in any session, project or profile, of Claude Code or of Codex, and then runs
it in the shell it was typed in, with its own output and exit code. No session asks
another for quiet, and the wait is in the background. After 15 minutes a command runs
beside the other and says so; a check that fails then is run once more, alone. After
45 minutes of its own it is ended, with what it started; a program whose own
parent has ended by then may go on. The turns are small files in
`~/.darkraise/dforge/heavy`, and one whose program was killed counts no more. It needs
Node 18 or newer: without it a gate runs as it is.

## Games

Five skills for work on a game, taken over from
[game-development-studio](https://github.com/theisegoria/game-development-studio)
by Ben Haire (MIT) and fitted to dforge. They load by themselves when the work
calls for one.

| Skill | What it does |
|---|---|
| `dforge:game-development-studio` | Sends to the other four, and carries the rules they share. |
| `dforge:game-asset-production` | Generates, inspects, normalizes, validates and packages models, textures and sounds. |
| `dforge:game-asset-vendoring` | Copies a verified package into a game once its licence and validation are in order. |
| `dforge:game-visual-debugging` | Captures the game into sealed runs, compares them, and finds the commit that changed the picture. |
| `dforge:game-performance-optimization` | Compares measured runs and works toward one bounded target. |

They use the `game-dev` CLI and are written for `game-dev` 1.5.1. dforge neither
ships nor installs it: without it the skills say what is blocked and link its
[install guide](https://github.com/theisegoria/game-development-studio/blob/main/docs/install.md).
Blender is needed to normalize a model, and a game needs a small adapter of its
own before it can be captured; there is no ready one for Unity or Godot.

A session asks for your word before anything that bills, before it states or
waives a licence nobody gave, and where the judgement is a person's; in an auto run
only what you [approved with the plan](#what-a-run-leaves-to-you) runs, a paid call
with its ceiling. A judgement never is approved that way: it waits for you on the
list. Only the skills' words hold it to that: the CLI's own gates are flags that the session
types itself. Before you give the CLI a Tripo or Leonardo credential, deny the
paid commands in Claude Code's permission rules as well.
`Bash(game-dev provider *)` alone is not enough: `tool call`, `job resume` and
`workflow step` can bill too, and PowerShell has rules of its own.

In Codex, the original Game Development Studio plugin has skills of the same
names. With both installed, Codex may pick either copy.

## Cockpit

On Claude Code, dforge shows the work in hand beside the chat or above the input. It
only reads, except for what you press, an [auto run](#auto-run) you start, and what it
does [by itself](#the-settings): the page Automatic in the settings lists all of that
and turns much of it off.

### Where it stands

It stands in one place at a time:

- **Beside the chat,** as a pane, in Claude Code's fullscreen mode from 144 columns
  on. From 110 columns on it stands there too once you have opened it by its command
  and not closed it since.
- **Above the input,** as a small card, wherever that pane has no room: in a narrower
  terminal, and out of fullscreen. Made wider or narrower, one gives way to the other.
- **Over the whole window,** by `/dforge:cockpit full` or the card's `Open`, with every
  section unfolded; out of fullscreen above the input, in the rows that Claude Code
  leaves it. Escape leads back.

| Command | What it does |
|---|---|
| `/dforge:cockpit` | Opens it in its place, or closes it. |
| `/dforge:cockpit full` | Shows all of it over the whole window. |
| `/dforge:cockpit settings` | Opens [the settings](#the-settings), one file for all your sessions. |
| `/dforge:cockpit run`, `stop` | Starts, takes up or ends an [auto run](#auto-run). |
| `/dforge:cockpit resume`, `handoff` | Goes on [from a note](#resume), or [writes one](#hand-off) first. |
| `/dforge:cockpit deferred` | Lists [what runs left to you](#what-a-run-leaves-to-you). |

By default it opens at every session start, also when you closed it the last time;
`Never` in the settings keeps it closed. At a start the keys stay with the prompt.
`/cockpit` is the same command in short, and the one to type while a turn runs: Claude
Code runs it there and then, while `/dforge:cockpit …`, like its own `/clear`, waits
until the turn has ended. Where `/cockpit` is a command of yours or of another
plugin's already it stays that one, and you have the long form.

**The card above the input** has two lines in a frame. The first has the plan, how far
it is and how it stands, with the one button that fits that: `Stop`, `Go on`,
`Resume`, `Hand off`, `Auto run`, `Handoffs` or `Deferred`, or `Open` where the way on
takes more than one press. The second has the context, the usage limits, the model and
the branch. Its lower edge says why the plan stands still, or what the session waits
for. Under 53 columns, or in a low terminal, the frame goes with that reason, and one
line under the input says it. That line stands too while the cockpit is closed, or the
card is folded by Claude Code's own `[-]`.

**The keys** go to the pane when you open it by its command, and to pane or card by
`ctrl+x tab` or a click beside a button; Escape gives them back to the prompt. The
mouse works in fullscreen only.

| Key | What it does |
|---|---|
| `s`, `r` | Settings, Refresh |
| `[`, `]` | The plan before, the plan after; over the whole window `p` and `n` |
| `b`, Escape | One step back |
| `a`, `x`, `d` | Auto run or Go on, Stop, Dismiss |
| `e`, `l` | Resume, the list of handoffs |
| `h`, `f` | Hand off, the list of deferred items |
| `o` | Open, on the card above the input |
| Tab, Enter | The next button, and its press; on a section's title Enter folds it |

They work with their section folded too. On the card above the input only the key of
its own button does.

### The sections

It reads the plans in `docs/dforge/work` under the repository root, and older ones
in `docs/dforge/plans`, and has six sections, in this order. Shells and Agents are
there only when they have something to show:

| Section | What it shows |
|---|---|
| Account | Titled with the account's email (`Account` and the profile's folder without a claude.ai login): the plan, the model and effort, Remote Control on or off, and the usage limits. Under the 5-hour one stand the time left and whether it lasts at your pace, under the 7-day one only when it will not or is nearly used up; one whose reset has passed has no bar before the next reply. |
| Context | How much is in use of the [handoff budget](#the-settings). The bar is the whole window, with its size at the end and the budget as `┃`; under it, past the budget, the phase to hand off at, or that a handoff is due, with [Hand off](#hand-off); and how much of what was sent the prompt cache had. |
| Shells | Drawn while something runs beside the session or only watches: the commands in the background, and one in the foreground after ten seconds, each with its age, three of them by name; a workflow or a monitor that runs a command stands there too, and then the last row counts each kind. One that ends while a turn is on leaves with that turn's next step, when Claude Code tells the session of it. A command goes by the description given with it, else by its program and first words, as in `gh run watch`; that is drawn and never stored. What only watches, such as the comments on an artifact or a command you were told [runs on](#what-is-left-running), has a dim row: it is no work, and neither the wake-ups below nor an auto run wait for it. |
| Agents | There once the conversation has called one: those that run now by what they do, each with its age, three of them by name; and one bar of all calls, split by the kind of agent. |
| Plans | The plan in hand: its name; how it stands, with the buttons for that and the reason; its phases, from the `(done)` the build adds to a finished phase's heading; its handoff note with its [Resume](#resume), or the next step; and once it is verified, how many of the asked items are done and how many gates pass, one left to CI counted by itself. Under that stand the other plans that wait to land, what is deferred, and the designs that have no plan yet. |
| Repo | Titled with the repository's name: the branch and how far it stands from its upstream (ahead, behind, up to date, no upstream, gone), the checkout's folder with `[ Copy ]`, which puts its whole path on the clipboard, the changes by state, and when the last fetch was, from any session, worktree or terminal, or that it failed; in the main checkout also the landed worktrees to remove, and the `dforge/` branches that are in no default branch, neither the one here nor the remote's as last fetched, and of no open plan; read by the session in a trusted workspace only, and not at all while Repo is hidden. |

What the session waits for stands in Shells and in Agents, and it shows with every
section folded: Shells then names the command that has run longest, since when, and
how many more there are, as Agents does while only agents run. So Shells cannot be
hidden, and Agents, hidden, stands folded while one runs.

The header names the version of dforge that is loaded, where the pane is wide
enough: after an update, the new one shows once the plugins are reloaded. It stays
in sight when the sections have no room; what lies below is counted in the last row.

A bar of a usage limit or of the context takes one colour from how near it is to its
end, the limit or the handoff budget: green, yellow from 50%, orange from 75%, red
from 90% with ▲ before the figure. The headlines of Context and Account say it too, so
a folded section warns. The colours follow the session's theme, dark or light, and
every state has its own sign or word besides. A section that cannot be drawn has its
name, `could not be drawn` and the reason, and the others stay. The cockpit never holds
the session: it reads after a turn has ended and beside the model's requests.

When a session writes a `plan.md`, a `design.md`, a `verify.md` or a `deferred.md`,
with a tool or from the shell, it is told once which lines the cockpit does not read,
each with its right form, and what in the file would keep the branch from landing;
nothing is refused. Plans shows those of a plan with `×`.

With several plans, `[` and `]` step through the open ones, plans with a handoff
note first. A plan is closed by its `**Closed:**` line, or by a report with every
asked item done and checked and every gate passed; one whose branch is to land
stays open until it has. The cockpit no longer shows a closed one; only while its
auto run goes on does it stay. A stopped run whose plan
is closed or has a report that can be read goes by itself, a finished one once
its plan is closed, and a `dforge:` line says so; a run that goes on ends with
its turn when you close its plan. With no open plan the headline of Plans is `none`,
and under it stands what you can go on with. For a plan built on another branch or in a
worktree Plans says where, or that the worktree is gone, and none of its phases: they
show in the cockpit of the checkout that has that branch. It starts nothing on such a
plan, nor a second build beside one in this checkout. A switch of branch shows within
seconds; a closed plan you open again by hand, after the next turn or at Refresh.

### The settings

The settings choose the sections shown, the usage limits, the handoff budget and when
the cockpit opens at start (Always, With a plan, Never); Reset options asks first, puts
all of them back and says so. What you hide is not on the card above the input either,
but for the plan. Two pages stand behind them.

**Icons** picks the signs of the sections: picture icons, those of a Nerd Font, which
you install yourself and choose as the font of your terminal, or plain shapes.

**Automatic** lists what dforge does without a press of yours, group by group, with
when it does it and when it last did it in this project. Each row has a switch, on by
default but for the fetch; those under Safety say `always` and have none, for they
guard your work or tell you something. A switch holds in every session of yours from
the next time it would matter. Turned off:

| Switch | What happens then |
|---|---|
| Hand off at the budget | No session on a plan is told to at the first line. It hears once that you turned that off, and an auto run goes on in one session until the next line, or until its context is full. |
| Hand off by the budget and 10% | It is not told to at the second line. |
| Offer a handoff without a plan | A session on no plan hears nothing, and Context has no `Hand off`; its figure still warns. |
| Keep the cache warm | No wake-up while work runs in the background. |
| Hand off when you are away | A question stands until you answer it. |
| Carry on by itself | A run stops at a usage limit, an API error or a full context and waits for Go on; one that waits already stops for good, and says so. |
| Defer what only you can do | A run stops at the first step that only you can settle, and names it. |
| Land as agreed in the plan | The branch is kept, and the row says that landing is turned off; Merge and Pull request work as ever. |
| Hold a command to 2 minutes | A command of the main agent runs as long as it asks to. A judge's is held all the same. |

Fetch from the remote is off by default: it runs
`git fetch --quiet` of the branch's remote at once and then whenever the last
fetch is 15 minutes old, while Repo is shown and unfolded and no turn and no
auto run is live; it never asks a password, is cut off after ten minutes, and a
failure shows on Repo with git's own words.

Plans left in `docs/plans`, dforge 6.0's
default, are counted but not shown: `git mv` them to `docs/dforge/plans`.

The handoff budget is the share of the context window past which a session
hands off at its next phase end: half by default, 20% to 90% in steps of 5%
(`-` and `+` in the settings), held one step under the compaction point. The
cockpit tells the model, also while it is closed: a note when the budget
is not half, and one reminder when the context passes it. A session that builds
or verifies a plan is told to finish what is in hand, commit and hand off; one on
no plan, to say that a handoff is due. Ten percent of the window later a build is
told to stop inside its phase, and at a phase's end to hand off when one more
phase like the plan's largest would pass the budget. After a compaction the
session is told which files to read again, and one of an auto run the run's rules
too. What it told lasts with the
conversation, so a resume does not repeat it.

The cockpit lists and reads files and asks the session for its usage and the
repository's status. With no press and no run the only processes it runs are `git
branch --list`, for the upstream while Repo is open, when the branch, a commit, a
push or a fetch changed and once a minute otherwise; `git for-each-ref`, when a
`dforge/` branch or the remote's default one may have changed, with `git diff
--name-only` and `git show` for the
plans on one that is checked out nowhere; `git worktree list` and `claude agents
--json` while plans have worktrees, the latter also when a `Continue …` of yours
goes on from a handoff that another session took, or
names a plan with a phase in hand, and while a phase is marked from before this
session; and `git fetch` when you turn fetching on. The
only files it writes are [its own](#what-it-keeps-and-where). Codex loads the
skills, and dforge's hooks for an [auto run in Codex](#auto-run-in-codex).

### What it keeps, and where

| File | What stands in it |
|---|---|
| `~/.darkraise/dforge/settings.json` | The settings you pressed, once for every session, project and Claude profile: `hidden`, `collapsed`, `limits`, `openAtStart`, `budget`, `icons` (`picture`, `nerd` or `plain`), and `true` or `false` for each switch of the page Automatic: `handOff`, `handOffInside`, `offerHandoff`, `keepWarm`, `away`, `carryOn`, `defer`, `land`, `holdShell`, `fetch`. A value that is none of its own counts as the default. A change holds in the sessions that are open too. Reset leaves one word in it, that it was reset, so that no profile brings an older setting back. |
| `~/.darkraise/dforge/landings` | One file a plan: how its branch lands, the [steps you approved](#what-a-run-leaves-to-you) with how often each was used, and how the landing went. |
| `~/.darkraise/dforge/claims` | Who went on from a note, for thirty days, and who lands a plan at the moment. |
| `.dforge/runs/<checkout>.json` | The [auto run](#auto-run) of one checkout and the runs set aside there. `<checkout>.last.json` beside it is the same as of its last change. |
| `.dforge/cockpit.json` | The plan you picked in each checkout, how much context each built phase took, by which the next plan is sized, when the remote was last fetched, and under `acted` when dforge last did each thing of the page Automatic. |

`.dforge/` stands in the project's main checkout. It is made where the project has
a `docs/dforge/`, or once a run starts, and a `.gitignore` in it hides it from Git.
Every worktree of the project, every Claude profile and Codex look there, so none
of them starts a run beside one that is on. `<checkout>` is `main`, or a worktree's
folder name with eight digits made of its place under the main checkout. A project
that you move keeps its records, but for a worktree that stands outside it and has
another path then. The worktrees of a bare repository have theirs in the bare
folder. Where `.dforge/` is a link nothing is written there, and no run starts.

You can delete `.dforge/` while no run is on, stopped or set aside there; `git
clean -fdx` does it too. A run that is on writes its record anew and says so. A
stopped one is lost with its list of the files that are yours, and so are the
picks, the sizes and the fetch time. `Remove` takes a worktree's own records along;
those of one that you removed by hand stay, and nothing reads them.

A file that a power cut left cut short is not taken for an empty one. A `dforge:`
line names it. Meanwhile the settings are as the session knew them, at its start
the defaults; a run shows as its `.last.json` has it, for three minutes as on in
another session, then as stopped, to go on with; and each approved step counts as
used. Your next press that changes such a file writes it anew, and what stood in it
stays beside it as `<file>.broken-<when>-<session>`, which you can delete.

Up to dforge 6.16 each Claude profile kept its settings, runs, picks and sizes in a
store of its own; they go over by themselves, the settings at the profile's next
start. Where two profiles have set one differently, the value of the first to start
stands, and a `dforge:` line in the other names both. Where that store cannot be read a
`dforge:` line names it: nothing goes over, no run in it is seen, and each start asks it
again. A session that you opened
before the update still keeps its runs in that store, and sees none of the newer
sessions': end such sessions once the update is in. Until then a newer one shows
their run, starts none beside it, and reaches it with a Stop alone. A run whose own
terminal loads the update while it is on ends with it, this once, and Go on takes it
up. Whoever goes back to 6.16 finds the settings as they stood before the update, and
none of the runs, picks and sizes that went over: those wait in `.dforge/` for the
newer version.

### In the desktop app

The app's Code tab has the same sections in the same words, drawn with the app's own
text, bars and buttons; the Nerd Font icons are pictures there. So far only the tests
have seen this pane. It has no card above the
input. The lists, the settings, `Refresh`, the landing
(`Merge`, `Pull request`, `It is merged`), `Plan`, `Plan them`, `Dismiss`, `Leave`
and `Remove` are there; `Copy path` is the terminal's `Copy`.

What starts, stops or goes on with an auto run, and what clears a conversation,
stays with the terminal: `Auto run`, `Go on`, `Stop`, `Run in background`,
`Resume` and `Hand off` are not there. A press in the app never clears the
conversation: past three quarters of the handoff budget too, `Merge` or `Plan`
sends its prompt into it as it is. By hand you go on like this:

- **From a note or a next step.** `Copy prompt` puts the line that `Resume` sends
  on the clipboard: open a new session in that folder and paste it. `Put in input`
  puts it into this session's input, and you send it. Where the cockpit sees text
  in your input it adds nothing and says so; a draft that the app does not tell it
  of stays, and the line stands behind it. When the app takes neither, the line
  stands there to select.
- **A run.** Its row says how it stands and why, in the app as in the terminal.
  `/dforge:cockpit stop` ends it from here. To start one or to go on with it, open
  the folder in Claude Code's terminal and type `/dforge:cockpit run`.

With `Open at start` on `Always` the pane opens when the app's window joins the
session, with `With a plan` when there is one, and not again after you closed it.
Minimized it shows the plan and how many phases are built, how it stands, and the
context; it has no buttons there.

### Resume

A handoff ends a session; the next one starts from its note. In the terminal one
press does both: it clears the conversation and sends the note's
`Continue from …` line. `/resume` brings the old conversation back, and the note
stays on disk.

- **`Resume`** beside a note in Plans or on the card above the input, or `e`,
  sends the next step shown beside it, whole. While that plan's auto run
  is on, the note says `in use by the run` instead.
- **The list.** A new conversation with several notes and no run shows them all,
  the newest first, each with its own `Resume`; `l` opens and closes the list, and
  `[` and `]` leave it for a plan. It has the notes of open plans, those with
  questions for you, and those of work with no plan yet.
- **After a finish** there is no note. When the last answer's first next step is
  `Plan … with dforge:planning.`, or `Build …` or `Continue …` with a plan's path,
  Plans shows it as `next step` with a `Resume` of its own. A line such as
  `Close …` or `git …` is shown only to copy.
- **`/dforge:cockpit resume`** does the same with the cockpit closed: it takes what
  this conversation ended with, else the only note there is, and opens the list
  when there are several. A session that starts with the cockpit closed says in one
  `dforge:` line that an auto run stopped here and how it goes on, else how many
  handoffs wait here, or which phase is marked as being built. Of a plan that Codex
  builds it gives the plan's Run line instead.

A press does nothing, and a `dforge: not resumed:` line says why, while this
session works or a dialog is open, while the input holds text you have not sent,
while an auto run is on in this checkout, when the note has changed since it was
drawn, when its plan is closed or has a report, and when it belongs to another
folder or branch: for a folder the line to paste there comes with it, once for
bash and once for PowerShell when your session has a profile of its own or the path
holds a quote. A press on
a note that another session went on from, by a press or by its `Continue from …`
line, is told who took it; pressing again takes it all the same. A prompt that does not go in after the clearing is put in
your input. Only the terminal lets a mod clear a conversation: in the desktop app the
notes have [their prompt to copy](#in-the-desktop-app) instead.

A `Continue …` that you type or paste goes in whatever else is on. When an auto
run of that plan is on in another session or, by its Run line, in Codex, or the
session that took this handoff is at work in this checkout, or any other one while
a phase is marked as being built, a `dforge:` line says so, and the session asks
you before it changes a file.

### Hand off

Past the handoff budget Context and the card above the input have a `Hand off` button,
in the terminal and while no auto run is on. One press, by the button, by `h` or by `/dforge:cockpit handoff`, which works at any size of the context:

1. the session writes its note: it commits what stands on its own when it builds a
   plan, stops what it left running or names it, and puts an open question into
   the note;
2. the cockpit checks the note: that it fits this folder, branch and commit, names
   every uncommitted file and the plan, the design or your asks, and has a next
   step;
3. the conversation is cleared and goes on from the note, as a
   [Resume](#resume) does.

Nothing is cleared, and a `dforge: not handed off:` line says why, when the note
lacks something, when the session asks you something, when its turn fails, when you
press Escape or type a prompt meanwhile, or for any of Resume's reasons. What the
note lacks stays in Context, and the next press tells the session. While the note
is written, Resume and Auto run start nothing.

An auto run hands off by itself, and its notes are checked the same way: its
session is told once what a note lacks, and a second such note stops the run.

### Long waits

An hour without a request costs a session its prompt cache, and the next turn
writes the whole context again. The cockpit does three things about it in an
interactive session, also while it is closed. Each has a switch on the page
[Automatic](#the-settings).

- **A wake-up.** When the session has been idle for 50 minutes with a shell, an
  agent or other work still running, the cockpit sends it a short prompt of its
  own: look once whether the work moves, say so in one line, change nothing.
  Three in a row at most, until you write or answer; each costs about a tenth of
  what writing the cache again would. Shells counts them, or Agents while only agents run. There
  is none in an auto run, while a dialog is open or words stand in the prompt
  box, or for a cache of five minutes. It cannot help a machine that sleeps.
- **A handoff when you are away.** A question you have not answered for 50
  minutes, in a dialog or in chat, makes the session hand off: the dialog closes,
  the open questions go into a handoff note with their options and the
  recommendation, and a fresh session started with the note's prompt asks them
  again. Nothing is decided for you and nothing is committed. It comes once, until you
  write or answer, and only in a conversation that used a dforge skill, in the
  permission modes `auto` and `bypassPermissions`: in the others the handoff could
  stop at a permission prompt, so the question stays open. Work in the
  background goes first: after a question in chat the wake-ups above come before
  it, and a dialog stays open while an agent runs. There is none in an auto run,
  while a draft stands in the prompt box, or once the cache has expired. You can
  still answer in the old session: it then deletes the note and goes on.
- **Two minutes in the foreground.** A Bash or PowerShell call of the main agent
  that asks for more goes out with a limit of two minutes; Claude Code then
  moves the command to the background, where it goes on, and says when it ends. In
  auto and plan mode, where a changed call is refused, the model is told to send
  it again itself. Subagents keep their limits, and so does everyone where
  `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS` is set.

### While a judge reads

Two rules hold while one of dforge's judges works, in every session and with no
switch.

- **The files stay.** The session's own Write, Edit and NotebookEdit are refused
  in the whole checkout, but for a work's `evidence/`, until the judge has
  answered or is gone, 45 minutes at most. A change made with a shell command is
  not caught.
- **Its commands end.** A judge's command in the background, or one that asks for
  more than two minutes, is refused. One that reaches its limit is stopped at
  once, and the judge is told.

### What is left running

When a session ends its turn with a hand-off, an `Auto run stopped:` line or a
report, and commands it started still run, the cockpit holds that end once and
gives the session their list. It stops them, or names one that has to run on in a
line `Stays: <id> — <why>`; what no line names the cockpit stops, and a `dforge:`
line says which ran on and which were stopped. When a `Stays:` line names nothing on
the list, nothing is stopped. The first answer stays the one that counts, also
through a turn that the end of an agent's command starts; your prompt, your Escape
and a stop line take its place. So does a question, a next step or a hand-off in a
turn that a command which ran on starts.

A command that runs on is watched and no more: it holds back no next step and no
Resume, and is not asked about again. A `Stays:` line at the end of any other turn
does that too, for a dev server say; a wake-up reminds the session of it. Only in
an auto run is the command waited for until the hand-off, since it may be the gate
that the session waits for. One that no call of this conversation, or of
this auto run, started is never listed and never stopped: another session's, or one
you started yourself.

### Auto run

An auto run builds an approved plan over as many fresh sessions as it takes.
Each session works by the same rules as an attended one, hands off with a note
at the plan's session break or at the handoff budget, and the cockpit clears
the conversation and starts the next; the last one verifies and writes the
report. Start it from the question dforge:planning asks once you approve a
plan, with `Auto run` in the cockpit, or with `/dforge:cockpit run`. The
last two ask first, and name the plan, the branch, the permission mode and your
uncommitted changes. As a run starts, one line in its transcript says how its branch
lands, or what already keeps it from landing by itself, such as a gate on CI beside a
merge; which approved steps it may take; on which model it builds; and how much of
the 7-day limit is used. Leave the checkout alone while the run builds in it: a file
you change there goes into its commits, or stops it. `/dforge:cockpit run <plan>`, the first prompt of a
`Background` line, starts that plan's run as the `Auto run` answer does, or says
why it cannot (`Auto run not started: Not approved.`). A whole path into another
checkout starts nothing here: the line names that folder. A plan with a phase marked building gets no first run: the
cockpit says so when that was before this session, and `Continue <plan>` takes the
phase up.

The cockpit reads dforge:planning's question before you see it. One that
offers what it cannot carry out here (a plan not approved, a phase half built,
a report, another plan built in this checkout, a run on in another session) or
that is not in the words it reads goes back to the model with the question to
ask instead, and the model asks that one at once; Claude Code shows the refused
one as an error line. Auto run picked in plan mode or `dontAsk` waits: the cockpit
says so, the run starts once the mode allows one, and a prompt
you type, a Stop, `/clear` or `/resume` drops it. When this checkout holds the run of another plan, stopped or
on in this session, and that plan is not over, the cockpit asks once the turn is over, with that run's
reason for stopping: `Set it aside` starts the new run and keeps the old one,
its sessions and its files, until you pick Auto run for its plan, which goes on
with it; `Go on with it first` goes on with the old run and starts the new one
by itself once that finishes; `Not now` starts nothing. A run set aside shows
in Plans with Dismiss. Auto run picked for the plan of a stopped run
goes on with that run. Go on starts nothing when the plan is gone, closed or has
its report by then, or when another run has taken the place of the one you were
asked about.

A run's sessions never push, merge or release: the branch lands [after the
report](#after-a-runs-report), as you said when you approved the plan. In a run the
cockpit refuses `git push`, `gh pr create`, `gh pr merge`, `gh release create` and
`npm publish`, in whatever permission mode, unless you approved the command in the
plan's [Approvals](#what-a-run-leaves-to-you); a `--dry-run` goes. It reads the
command that is typed, not what a script of yours does. To have the run's own session
push something for you, stop the run first; a `Close` that you type into it may push and
merge until your next prompt, or the run's. A run leaves
alone the files you had changed before it, and those with uncommitted changes you make while it is
stopped, but for a file its last session left half done. What an install or a
generator wrote as the cockpit's new worktree was set up is the build's: a phase
may change it. When that session died
before it could say which files those are (a killed terminal, a crash), Go on
names every uncommitted file it does not know and asks: `The run's work` hands
them to the next session, `Mine` leaves them alone. Once you commit or
stash a file of yours, Go on lets the run change it. A run asks nothing: where a choice
is yours it takes the option it would recommend, writes it in the plan's log,
and the report opens with
every choice, why, and what it affected. A question dialog that its session opens
all the same is refused at once, unless you typed in that turn; a question it
writes above its hand-off is sent back once, into the handoff note, where the next
session settles it as such a choice. It works in your permission mode, so
in a mode that asks, it waits for you at each prompt. `default` and
`acceptEdits` ask even when a session reads dforge's own skill files, unless a
rule such as `Read(~/.claude/plugins/cache/darkraise/**)` allows it. Under
`bypassPermissions` no prompt stops a deletion, only a deny rule of your settings does.

The cockpit says what it is doing, in Plans, on the card above the input or in the line
under it, whichever [stands](#where-it-stands); a notification,
headed with the plan and the folder, says when it stops, finishes, has waited on you
for a minute, or has waited for an agent of its own for over an hour. What you must
read of a pick, a start, a refusal, a Stop, a Go on or a Dismiss is a `dforge:`
line in the transcript, never a toast; a press the cockpit refuses shows as a row
in the pane until the next press. Typing in a run's session never stops it: when a
turn that answers you ends without a session's closing line, the run waits for
you, as the answer says, with no notification, until a turn ends with that line, you type go on, or
you press Go on (`a`). It has no session cap: it stops only
for you. It stops when a session needs something only you have, or reaches a
step the plan marks `- Stop:`; when you interrupt it with Esc, clear the
conversation or close the terminal; when the session leaves the run's checkout;
when it hands off while the checkout is on another branch than the plan names, or
has committed on the default branch and the plan names none (the row says what to
do first; a plan whose `**Branch:**` line names the default branch goes on there);
at a spend limit, at an API error that no waiting mends (a login that has run
out, a bill, an account on hold, a model that is not there), after a hand-off with
nothing new, after two sessions in a row that finish no phase, leaving out
those told to stop inside one, after two told so that wrote nothing, when one
phase has filled three sessions, at a second note in one session that lacks
something, and after three Verify sessions without the report. After each of the
first four errors of any other kind it waits, 1, 5, 15 and 30 minutes, then an
hour each time, and tries again; the cockpit says when, and nearly
seven hours of nothing but errors stop it. It waits out a 5-hour or 7-day usage
limit by itself, once, and goes on from the note in a fresh session at its reset,
unless you typed in the session meanwhile, or went on with the plan in another Claude
Code session by a line that names it (`Continue …`, `Build …`), or the plan's text has
changed since: another session may have gone on with it then, so the run stays stopped
and tells you; a full context goes on once in a fresh session by itself, and a second in
a row stops. At every stop the row under the stop
says how to go on: `/dforge:cockpit run`. Plans adds the latest things that the run did by itself
before: tried again, was asked for its closing line, was sent back for its note, went
on; or why it did not go on by itself. `x` (Stop) or `/cockpit stop` starts no further
session and lets the turn in hand end; `/dforge:cockpit stop`, typed in that turn, is
heard as it ends, before the next session begins. When the cockpit cannot take the
run's next step, because the disk refuses its record, the plan's file stays locked or
nothing has moved for some minutes, it stops the run and tells you; a start, a Stop or
a Dismiss that the disk refuses says so. `a` (Go on) or `/dforge:cockpit run` takes a
stopped run up again, in the same conversation when it is still open or in a fresh
one, and `d` (Dismiss) or `/dforge:cockpit stop` forgets it, once a last turn that still
runs in another session has ended. A session that ends
its turn on a command still running in the background is waited for, 50 minutes
at most: then it is asked, once, and may say that it waits on. After its closing
line or the report a command that is not its own, a server you started there,
holds the run 20 minutes at most.

It needs the Claude Code terminal, with the process open and the machine awake:
the desktop app has none, and Codex has [its own](#auto-run-in-codex). Loading the
plugins anew in that terminal, after an update for instance, does not end it. One
run at a time in a checkout, whichever profile started it: plans in two worktrees can
each have one.

The cockpit does only this for a run: it sends back a build question it cannot
carry out, asks its own question about an old run in the checkout, clears the
conversation, submits one fixed prompt a session, counts the steps you approved and
refuses one past its count and a push or a release that none of them names, sends the
prompt that lands the branch, writes its
`dforge:` lines into the transcript, and keeps a small record of the run, and of
each run set aside, in the project's [`.dforge/`](#what-it-keeps-and-where). It
writes no other file of the project, and never changes your permission mode or
answers a prompt for you.

### What a run leaves to you

A run asks nothing. What only you can settle it writes into the plan's
`deferred.md`, one numbered item each, and builds on with every phase that does not
need it: a step to approve, a key or an account, a check on a phone, a change to a
file of yours, a push or a release, an ask that is not done. The phase says
`(deferred 1)`, and the report names the item of each row that is not done. The run
stops only when phases are left and all of them wait for an item.

A step that deletes, overwrites for good, pays or sends something out is a numbered
line of the plan's `## Approvals`, with the exact command, what it touches and the
most it may cost or delete; you answer each when you approve the plan. An approved
one runs once unless its line says how often: the cockpit counts the use before the
command starts and refuses it past its count. A step without a line, a rejected one
and one that differs from its line do not run: they are deferred. The same command in
another spelling is the same step: other spaces, quotes round a plain word, `./` before
a path, the flags of `rm` in another form. Where a tool does the step, its line can
hold the amount with its field, `count: 1`: a call with another amount is another step.
Your answers count
as they stood when a session of your own wrote them; a run that changes one approves
nothing. Where none did, as in a plan from somebody else, they count as they stand
when a run of it first starts: the line at its start names them. Where the file with
the counts was cut off, or is not there though the build has begun, as after the
checkout was renamed, nobody knows which steps have run: each counts as used then,
and a `dforge:` line says so. A higher count on its line, from `once` to `twice`,
allows a step again.

Plans counts what is deferred here, `3 deferred items in 2 plans  [ Show ]`. The
button, `f` or `/dforge:cockpit deferred` opens the list in the
plan's place: the open items of every plan in this checkout, in the worktrees and on
the `dforge/` branches that have not landed, and those of a `docs/dforge/deferred.md`
kept by hand. Tab goes from item to item, Enter or a click picks one, and `Plan them`
sends one prompt that plans the picked items as one small plan, into this
conversation, cleared first only when its context is over 75% of the handoff budget.
Several plans can finish before you do that. Once you approve that plan its items
are off the list; give it up and they are back. To end one by hand, write `State:
dropped — <why>` under it.

Items of a branch that was kept are planned by themselves, on that branch: the
session goes to its worktree, or switches this checkout to it, and the new plan
decides how the whole branch lands. Nothing is sent, and a row says why, while this
session works or holds unsent text, while an auto run is on, while the checkout has
a build in hand, and for an item that a plan which is not finished waits with: tell
its session what you decide. An item of the kind `later`, put off with you or found on the
way, is on the list as soon as its plan is drafted, and can be planned at any time.

A `design.md` in `docs/dforge/work/` whose `**Status:**` begins with `not planned` or
`partly planned` shows in Plans too: with no open plan the three newest with a `Plan`
each, beside an open plan one row that counts them, whose `Show` opens their list.
`Plan` sends `Plan <design.md> with dforge:planning.` as `Plan them` sends its prompt,
and is refused as that is; of a design in parts it names the first part whose needs
have a folder. A design without that line is not shown, and none is in a linked
worktree. `Close list` or Escape brings the plan back.

### After a run's report

dforge:planning asks how the branch lands, and the plan's `**Lands by:**` line has
your answer: `merge` into the default branch on this machine, `pull request`, or
`keep`. After the report the cockpit sends the `Close` prompt that does it, with
nobody there, when nothing speaks against it:

- Every ask is done, every phase is built and every gate has passed, or runs on the
  pull request. Only a check of your own may be missing, once a judge has confirmed it
  as that, and it stays on the list; any other open item that an ask or a phase waits
  for keeps the branch.
- Somebody other than its builder has read the change, each finding that had to be
  fixed is fixed, and no code was committed after that review.
- The report covers the branch's last commit, and your asks and answers stand as you
  gave them.
- dforge made the branch from the default one, and no other plan you approved is still
  to be built on it.
- Its commits hold no change of yours that was uncommitted as the run began, and
  nothing that the run made is left uncommitted.
- For a pull request, the default branch it was made from had no commits that the
  remote lacks, since the push would take them along. Plans names them, the
  question before the run does too, and `Pull request`, pressed, sends them as well.

The checkout has to be free: the cockpit waits up to 45 minutes for
another session's landing or for text you have not sent. When the default branch has
moved, the session merges it into the plan's branch, runs the gates again and brings
the report up to date first. Nothing pushes the default branch, and a pull request is
yours to merge: `[ It is merged ]` closes the plan then. Its checks run once it is
open; `/steward`, typed in a session on its branch, watches them. When you close it
without a merge, take the plan's `**Pull request:**` line out and give a worktree's
copy its `**Worktree:**` line back: `Merge` and `Pull request` are there again.

Anything else keeps the branch, and Plans says why: an ask that is not
done, a gate that failed, a conflict, words of yours in the main checkout's copy of
a worktree's plan. `Land it  [ Merge ]  [ Pull request ]` stays
there for you, but after a failed gate. Each plan's landing has a row of its own
also once another plan is on show; `Dismiss` takes it away. Where a session can mend
what is missing, the prompt that goes on stands in place of the reason, `Continue
<plan>: <why>`. A Close that you press or type, for this plan or another, begins with a look at
the branch too: what Plans has not told you, such as code committed after the report,
the session asks you about before it lands anything. A plan with no landing line keeps
its branch.

You can end a landing while it goes on: with `[ Stop ]` beside it in Plans or on the
card above the input (`x`), also when another session in the same checkout has it in hand, with `/cockpit stop`, with Escape or
with a no at its permission prompt. `/dforge:cockpit stop` and `/clear` end one that waits, but typed in
its own terminal while its turn runs they are heard only once that turn is over, and by
then it may have landed. From another session in the main checkout both forms of the
command reach it. Nothing is sent after that, and a merge or a push that its turn still
tries is refused; the branch is kept, and the buttons wait for you. A landing that you
began yourself, by `Merge`, `Pull request` or a `Close`, ends at `/cockpit stop` too, typed
in the session that lands it. A prompt of your own ends a landing that still waits. Typed
while its turn runs it only keeps the cockpit from sending more: that turn may still merge
or push, so stop it or press Escape first. From its prompt until it has ended a landing
has the conversation: an auto run, a hand-off, `Resume` or `Plan them` asked for there is
refused and names it. One that only waits gives way to a start.
A landing that stands at a permission prompt says so in Plans, and after a minute in
a notification. A plan kept to follow the run starts when the landing has ended; when
you ended it, `/dforge:cockpit run <plan>` starts that plan.

### Auto run in Codex

In Codex an auto run is one long session that builds on through Codex's own
compaction to the report: no fresh sessions, no handoff budget, no cockpit.
Pick `Auto run` in the question dforge:planning asks once you approve a plan,
and send the line it gives you: `Auto run <the plan's path> (dforge:handoff).`
That line, sent by you, starts or resumes a run in that session, new or not;
a pick in a dialog does not. The session writes `**Run:** auto run in Codex
since …` in the plan, then `stopped … — <reason>` or `finished …`.

dforge's Codex plugin ships hooks (`hooks/codex/hooks.json`) that hold the
run: when a turn ends with a phase or the report left, they send the session
on; after a compaction they restate its rules; after 20 turn ends in a row with
no phase done and no note rewritten, they stop it with `Auto run stopped: no
progress`. They run only once you trust them in Codex's start screen, after
every install or update of dforge, and need Node 18 or newer on the `PATH`.
`codex exec` never asks: there they run once trusted in the start screen, or,
for automation that vets them, with `--dangerously-bypass-hook-trust`. An
update during a run stops them until you trust them again: then send the start
line again. When the hooks do not answer, the session's first message says so,
and the run goes by its rules alone, which may stop after a phase or two. Each
decision of the hooks is a line in `runs.log`, in the plugin's data folder
(`<CODEX_HOME>/plugins/data/dforge-<marketplace>/`), their errors too.

What you type during a run comes first: the session answers you, and the run
waits until you write `go on`; Esc makes it wait the same way, and asked to
stop, it stops. A stop writes the note and ends with `Auto run stopped:
<reason>` and then the start line, which you send to go on. The newest start
line holds a plan: a session that held it before stops at its next turn end, so
end that session first. A session that never got the start line is never sent
on.

A run in Codex does not start beside one of Claude Code in the same checkout, also
one that waits out a usage limit there: the answer names that run's plan, since when
it is on, and `/dforge:cockpit stop`, which ends it. The cockpit in turn refuses
`Auto run`, `Go on`, `Resume` and `Run in background` on a plan whose `**Run:**` line
says that it is on in Codex, once: nobody can tell from the line whether that session
still lives, so the next press goes.

A run never pushes, merges or releases, and in Codex nothing lands its branch
afterwards either: that is yours. What only you can settle it leaves in the plan's
[`deferred.md`](#what-a-run-leaves-to-you), but nothing counts an approved step's
uses there. It takes the option it would recommend on a choice of yours and reports it, and waits at each prompt your approval mode
raises; with approvals off only its rules stop a push or a deletion. Under
`workspace-write`, `.git` is read-only, so commits and worktrees need `.git` in
`[sandbox_workspace_write] writable_roots`. That also lets the sandboxed model
write `.git/config` and `.git/hooks`, which run outside the sandbox at your
next git command.

## Install

```
/plugin marketplace add darkraise/darkraise-ai-plugins
/plugin install dforge@darkraise
```

The [cockpit](#cockpit) and the auto run need Claude Code 2.1.345 or newer: an
older one does not load them, and the skills and agents work there without
them. Where a host has no such agents, as in Codex, the skills say who reviews
in their place.

## Upgrading from 5.x

dforge 6 keeps the plan, the UI work and the verification and drops the
machinery around the build. Removed: every script (`task-brief`, `task-close`,
`task-step`, `review-route`, `plan-lint`, `next-step`, gates, suite runs and
the rest), the SDD ledger, per-task reviews, scored tasks and depth routing,
auto runs, the cockpit pane and its notifications, the darkmem sync, roadmaps,
registers, feature workspaces and worktree management, settings, `doctor`,
`migrate`, the Codex and Antigravity session tooling, and 21 skills. What 5.x left in
`.dforge/` is ignored; delete it when you like, but leave dforge 6's own files
there, [`runs/`, `cockpit.json` and `.gitignore`](#what-it-keeps-and-where). Old plans
still read as plans: give their asks and acceptance to `dforge:verifying`.
dforge 6.1 adds a new [cockpit](#cockpit), and a later release an
[auto run](#auto-run) that relays between sessions, with none of 5.x's
machinery behind them.

API keys that the cockpit of 5.4 to 5.11 saved are still in
`~/.dforge/api-keys.json`, others as `DFORGE_*_API_KEY` in your shell profile.
dforge 6 reads neither and has no button that removes them: delete both, and revoke
the keys you no longer use.
