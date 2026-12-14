# dflow

A Claude Code workflow plugin: plan, build, review and ship. It verifies what
goes in (the plan) and what comes out (the code), and leaves the build between
them to the session, test-first. Claude Code only.

- **One document per unit of work.** The design is the head of the plan; plans
  hold decisions, signatures and test assertions, not code.
- **A panel reads every plan.** Lens reviewers and one judge review it before
  the one approval, and `dflow plan approve` refuses a plan without the record.
- **The build keeps the books only.** `dflow done` ticks the task and commits;
  it runs nothing. The build skill's rules (test first, the simplest general
  code, the project's rule files) are held by the review.
- **Review at checkpoints, then a final.** A plan's code is reviewed when it
  ships, or, when it is small, with the next plan of its milestone; the
  programme ends with a final review of the seams and every gate. Every
  finding carries evidence that can be re-run.
- **Docs that cannot rot quietly.** Four living files, two of them with line
  budgets, a dead-path check, and a plan that names the docs it invalidates.

## Install

```text
/plugin marketplace add darkraise/darkraise-ai-plugins
/plugin install dflow@darkraise
```

Requires Node 20 or later on `PATH`, and Git. Then, in a repository:

```text
/dflow:init
```

## One workflow plugin at a time

dflow, dforge and dagents each own a whole workflow: their hooks, skills and
state collide in one session. `scripts/workflow-guard.mjs`, shipped
byte-identical in each of the three, decides which of them are active and
stands dflow down when more than one is.

- **At session start** the hook runs the guard first. The guard reads the
  managed settings (`managed-settings.json` and the `managed-settings.d/`
  drop-ins), the project's `.claude/settings.local.json` and
  `.claude/settings.json`, your user `settings.json`, and the install record
  `plugins/installed_plugins.json`. With two or more of the three enabled, the
  hook prints a block naming each one with its disable commands,
  `claude plugin disable <name>@darkraise --scope local` first, then the
  enabling scope's command for one enabled at user or project scope. It tells
  the model to show the block and use none of the plugins. For the rest of the
  session the PreCompact and Stop hooks exit at once, and the HUD draws one
  line naming the active plugins and the check to run, and nothing else. Run
  the check yourself with
  `node <plugin-root>/scripts/workflow-guard.mjs --host claude`: one line per
  active plugin with the scope that enables it, exit 3 on a conflict.
- **Skills stay invocable.** Claude Code gives a plugin no way to hide its
  skills, so a stood-down dflow's skills and CLI still run when asked for by
  name; the hook's instruction to the model is the only check.
- **Older siblings do not stand down.** A dforge release older than the one
  that ships the guard has none: dflow still stands down beside it, but that
  dforge keeps running its own hooks. Every dagents release carries the guard.
- **Blind spots.** The guard reads files only, so it misses a plugin enabled
  through `--settings` or `--plugin-dir`, settings a server delivers, and MDM,
  registry or plist policy. A file it cannot read or parse prints one
  `workflow-guard: <reason>` line and counts as no conflict.

## The loop

| Step | Command | What happens |
| --- | --- | --- |
| Plan | `/dflow:plan <what>` | Chooses the depth, writes the plan, runs the lens panel, links a board row, asks for one approval |
| Build | `/dflow:build` | For each task: tests first, implement, `dflow done <N>` |
| Review | `/dflow:review` | Tier 0, 1 or 2 by diff size and risk, in parts over 3,000 lines; a small plan of a milestone carries; findings with evidence; then it stops for you |
| Ship | `/dflow:ship` | Gates, acceptance, UI proof, docs, then closes the plan and its board row; `--final` at the programme's last row |
| Any time | `/dflow:status`, `/dflow:hud` | Where the work stands and the one next step |

A change of a couple of files with no open decision gets no plan at all.

## Documents

```
docs/dflow/
  project.md     what the system is, module map, how to run and verify it (150 lines at most)
  decisions.md   append-only decisions with their reasons
  gotchas.md     tooling and environment traps (100 lines at most)
  board.md       the backlog table
  config.json    gates, run command, thresholds
  plans/         one file per unit of work
.dflow/          run state, ignored by its own .gitignore
```

`dflow init` also marks `decisions.md` and `gotchas.md` `merge=union` in
`.gitattributes`: they only grow, so entries promoted on two branches merge
without a conflict. Promoted decisions are numbered within their plan, as
`D-<plan>/<n>`.

`dflow doctor` checks the budgets, that every repository path named in
`project.md` and `gotchas.md` exists, the board, and every open plan.

### A plan

```markdown
# Rate-limit meter

**Board:** 12 · **Branch:** feat/rate-meter
**Goal:** one sentence.
**Asked:** 1. show how much of the rate limit is left 2. warn when it is low
**Acceptance:**
- A1: `npm test -- meter` passes (asked 1)
- A2 UI: the meter turns red below 10% remaining (asked 2)
**Docs:** project.md, decisions.md
**Risk:** none

## Design

- D1: a parser function, not a class — one call site
- Interfaces: `parseLimit(headers): Limit | null`

## Tasks

### Task 1: Parse the limit header
**Files:** src/limit.ts, tests/limit.test.ts · **After:** — · **Run:** inline · **Size:** S
- [ ] Test: `x-ratelimit-remaining: 5` parses to `{ remaining: 5 }`
- [ ] Implement `parseLimit`
- [ ] Verify: `npm test -- limit.test.ts`

## Log
```

Header fields sit before the first `##`. `Asked` numbers what the owner asked
for, and each Acceptance line cites the items it serves. `Risk` is `none`,
`security`, `data-loss`, `migration` or `concurrency`. A task's `Run` is
`inline` or `worker`, its `Size` S, M or L, and it may carry its own `Risk`.
A task's `Verify:` step is the test command the session runs itself. Log
lines read `- <date> T<N> <K>: <text>`, where K is D (decision), G (gotcha),
A (plan amended), B (blocked), U (unblocked) or N (note).

`dflow ship` writes the rest of the header: `**Shipped:**`; on a tagged row
`**Range:**` (the merge-base and the files the branch changed), and
`**Carried:** yes`, `**Reviewed:** #<rows>` or `**Final:** <sha> #<rows>` as
the review went.

### The board

`| # | Item | Assigned | Acceptance | State | Note |` with the states `open`,
`planned`, `doing`, `verify`, `done`, `deferred` and `n/a`. The CLI moves a
plan's row: `planned` at approval, `doing` at the first finished task, `verify`
when every task is done, `done` at ship.

An Item that starts with a tag, `[M1] Rate meter`, puts the row in milestone
`M1`. Every tagged row not yet closed by a final is the programme; an
untagged row is its own. A plan branch writes only its own row, and the Note
shows what its header records: `unreviewed <sha>` on a carried row,
`shipped <date>; reviewed #3 #5` on the row whose review covered them, and
`final <sha> #3 #5 #8` on the row that ran the final. `dflow doctor` reports
a Note that disagrees with its plan's header; correct those on the default
branch.

## Definition of done

A **task** is done when its boxes are ticked: `dflow done` ticks them and
commits, and the plan file alone holds task state (`todo`, `done`,
`blocked`). Nothing is checked per task; the review reads the whole diff.

A **plan** is done when `dflow ship` finds every task done, a standing pass
for every gate that is due and every acceptance command (see Gates), a fresh
proof for every `UI` line, a review at the required tier that covers the
current code and the carried plans its pack covers, with no blocking finding
open, the named docs changed, and `dflow doctor` clean. A small plan of a
milestone may carry instead: it ships unreviewed, and a later plan of the
milestone reviews it. The programme's last plan ships with `dflow ship
--final`, which also needs the final review and runs every gate. A task the
owner drops is removed from the plan with a logged amendment.

## Commands

| Command | Purpose |
| --- | --- |
| `dflow init [--gate "name=cmd"]` | Scaffold `docs/dflow`, add gates |
| `dflow plan new\|check\|approve\|use` | Create, lint, approve or select a plan |
| `dflow status [--json\|--brief]` | State and the one next step |
| `dflow next` | Start the next ready task and print its brief |
| `dflow done <N> -m "<msg>" [--allow-empty]` | Tick and commit |
| `dflow block\|unblock <N> "<text>"` | Record or clear a hard blocker |
| `dflow log <N\|-> <D\|G\|A\|N> "<text>"` | Append a plan log line |
| `dflow gate [name…] [--force] [--keep-going] [--final]` | Run the gates that are due; `--final` adds the final ones |
| `dflow review pack\|add\|list\|verify\|check\|resolve\|judge\|record` | The review; `pack --final`, `record --final`, `record --part <n>`, `record --plan --lenses …` |
| `dflow proof <A-id> --shot <file> --text "<seen>"` | Record UI evidence |
| `dflow ship [--check] [--final]` | Check the definition of done and close the plan |
| `dflow doctor` | Docs, board, Note and plan checks |
| `dflow wave`, `dflow worktree add\|merge\|drop <N>` | Worker tasks side by side |
| `dflow plans [--conflicts]`, `dflow session <row>` | Plans across worktrees |
| `dflow cost [--plan <slug>]` | Token use by phase and model |
| `dflow context` | Context size and the reset threshold |

## Review

`dflow review pack` computes the tier and the mechanical facts: files changed
outside every task's `Files`, weakened tests, Acceptance lines changed after
approval, changed dflow configuration, added TODO lines and logged
deviations. Each Acceptance line not marked `UI` must be shown by a test in
the diff, or it is a finding.

**Checkpoints.** A plan on a tagged row carries when its milestone's
unreviewed lines (its own diff and the recorded diffs of the milestone's
carried plans, without the Markdown under `docs/dflow/`) are under
`review.minLines` (400), no risk is set and another row of the milestone is
open: `dflow review pack` prints `carried` and the plan ships unreviewed.
Otherwise the pack covers this plan and every carried plan of the milestone,
and those of a finished milestone, as one range from the oldest recorded
base. A pack over `review.maxLines` (3,000) is tier 2 in parts, split by
plan, then by top-level path, none over the limit unless one file is: one
reviewer per part, `dflow review record --part <n>` for each.

**The final.** On the programme's last open row, `dflow review pack --final`
builds the programme pack: the files more than one plan changed, the files
the plans' Designs name under `Interfaces:`, and any carried plan no review
named. `dflow review record --final` records it, and `dflow ship --final`
closes the programme.

| Tier | When | Who |
| --- | --- | --- |
| 0 | 40 changed lines or fewer, no risk | the session |
| 1 | default | one `dflow:reviewer` (Opus 5.5) |
| 2 | a risk is set, over 800 lines or over 25 files | the `deep-review` workflow: two reviewers, one verifier |

A finding has a file, a line, a claim, what it breaks, and either a command
that exits non-zero while the defect exists or an exact quote. A reviewer
wrote the commands, so dflow never runs them: `dflow review verify` checks the
quotes and lists the commands, the session runs each one with its own shell
tool, where your permission settings apply, and records the result with
`dflow review check <id> --exit <status>`. A failing command proves the
finding, the same command passing later closes it, and exit 126 or 127 (the
command could not run) proves nothing.

Once the review is recorded the session reports it and stops: shipping closes
the plan and promotes its decisions, so it waits for your `/dflow:ship`. Set
`"autoShip": true` in `docs/dflow/config.json` to let the session go straight
on to ship; it still asks before pushing.

## Context

Every tool call re-reads the whole context, so dflow keeps it small: CLI output
is capped, the session works from a task brief, and when the context passes
`context.resetAt` (150,000 tokens by default) `dflow done` prints a `RESET:`
line at the task boundary. The HUD mod then compacts and resumes the build.
The mod keeps the size and the reset request per session, so another session
open in the same checkout is never compacted by it.
Without the mod, the PreCompact hook prints what the summary of a build in
progress should keep, and after a compaction the SessionStart hook names the
next step.

## HUD

The dflow mod draws the build's state from `.dflow/hud.json`, which the CLI
rewrites on every state change. It draws only in a checkout whose git root
holds `.dflow`.

- `/dflow:hud` cycles band, pane and off, and reopens a pane closed by hand;
  `/dflow:hud band|pane|off` sets one. The choice is kept across sessions.
- `/dflow:hud sections` opens the pane on the Sections view;
  `/dflow:hud sections plan,context,repo` sets which cards show, in order.

The pane shows a Now row, then one framed card per section, then the Next row:

- **Account** (the account's color): email, name and organization, model and
  effort, Remote Control, and the config directory.
- **Plan** (yellow): progress, the plan's title and file, a meter, up to eight
  tasks around the current one, and any `⚠` checks.
- **Context** (cyan): the reading against the reset point (`┃`) and
  auto-compaction (`┊`), a trend, and the six largest `/context` categories.
- **Usage** (blue): the 5-hour and 7-day limits with pace and reset, other
  limits, and the session's cost.
- **Board** (white): the board row or counts.
- **Workers** (magenta): each running worker's task and branch.
- **Repo** (green): the repository, the folder, the branch with ahead and
  behind, and changed and untracked files.

Pressing a card's title collapses it. The buttons take hotkeys while the pane
has the keyboard: `c` Compact, `d` Dense or Detailed (one line per card), `s`
Sections (hide, show or reorder the cards), `m` Minimize (to the band), `r`
Resume and `b` Back from the Sections view.

The band is a frame in the account's color above the prompt: the email,
billing and Remote Control on its top rule beside **Expand**; a line with the
folder, branch, model, effort, plan progress and workers; a line with the
context, the 5-hour and 7-day limits and the cost; and a red line when a task
is blocked. Gates and findings are `dflow status` and `dflow ship`'s to
report. Each line
shrinks to fit, and below 48 columns the frame goes.

A session that starts on an approved plan with work left offers to resume it:
a card above the Now row, or a row above the band, with **Resume** (runs
`/dflow:build`) and **Dismiss**.

The HUD costs no model tokens. git status runs every ten seconds unless the
HUD is off, and the `/context` breakdown is estimated locally only while the
Context card is shown.

## Parallel work

Tasks marked `Run: worker` run side by side as `dflow:worker` subagents
(Sonnet 5.5) in worktrees the CLI creates from the current head, when two or
more are ready with disjoint files. Separate plans run as separate background
sessions (`dflow session <row>` prints the command); `dflow plans --conflicts`
refuses overlap.

## Configuration

`docs/dflow/config.json`, all keys optional:

```json
{
  "gates": [
    { "name": "test", "cmd": "npm test", "timeout": 600 },
    { "name": "ui", "cmd": "npm run test:ui", "paths": ["src/ui/"] },
    { "name": "e2e", "cmd": "npm run e2e", "when": "final", "timeout": 1200 },
    { "name": "perf", "cmd": "npm run bench", "ci": false, "why": "needs the developer's GPU", "timeout": 900 }
  ],
  "gateTimeout": 300,
  "run": { "cmd": "npm run dev", "url": "http://localhost:3000" },
  "ui": { "paths": ["src/ui/"] },
  "budgets": { "project.md": 150, "gotchas.md": 100 },
  "context": { "resetAt": 150000 },
  "review": { "tier0Lines": 40, "tier2Lines": 800, "tier2Files": 25, "minLines": 400, "maxLines": 3000 },
  "tests": { "patterns": ["**/*.test.*", "tests/"] },
  "autoShip": false,
  "defaultBranch": "main"
}
```

### Gates

A gate is a named command with a time budget: `timeout` in seconds, or 300
when it states none (acceptance commands take the same default). A gate runs
on CI; a check CI cannot run sets `"ci": false` with its `why` and its own
`timeout`, and `dflow gate` refuses one without them. A gate marked
`"when": "final"` runs only at the final (`dflow ship --final`, `dflow gate
--final`), and at the ship of an untagged plan, which is its own programme.
A gate is not a command that needs a person, nor a script written only to
gate.

Gates are listed cheapest first, and `dflow gate` runs them in that order
with three rules that keep the wait short:

- **A pass stands until the code changes.** Each gate's result is recorded
  against its commit. It still counts at a later commit when nothing the gate
  covers differs between the two, so a commit that only updates the living
  docs, the plan or the board reruns nothing. The same holds for acceptance
  commands. A pass on uncommitted changes, of a command since edited, or of a
  commit that a rebase replaced does not stand.
- **A gate can name what it covers.** With `"paths": ["src/ui/", "*.css"]`
  a gate is skipped on a branch that changes none of those files, and its
  pass stands until one of them changes. Without `paths` a gate covers every
  file but the Markdown under `docs/dflow/`; a gate that reads those names
  them in `paths`.
- **The first failure stops the run.** The gates after it are listed as
  skipped; `--keep-going` runs them all.

`dflow gate` runs only what is due and `dflow gate --force` runs
everything again, which is the answer when something git does not track
changed (a dependency, the environment). `dflow gate <name>` runs that gate
whatever its state. `dflow ship` checks the conditions that cost nothing
first (review, proofs, docs, doctor) and runs gates and acceptance commands
only once those hold; an acceptance command identical to a gate that just
passed is not run a second time.

A gate may also carry `green`, a regular expression (multiline) that the last
256 KiB of the command's output must match: a gate whose command exits 0
without a match fails, which catches a suite that passes because it ran
nothing. A `green` that is not a valid pattern fails the gate without running
its command.

## Upgrading from 1.x

- `dflow done` runs no command: the verify run, its failure count, the
  refusal of files outside `Files` and of weakened tests are gone, with the
  `--extra` and `--weaken` flags and `dflow amend`. Both facts moved to the
  review pack.
- A gate or an acceptance command with no `timeout` is stopped after 300
  seconds (900 before). Give a longer gate its own `timeout`.
- `verifyTimeout`, `tests.maxRatio` and `tests.maxSuiteGrowth` are read and
  ignored; `tests.patterns` stays.
- `dflow plan approve` needs a panel record (`dflow review record --plan
  --lenses …`) of the current plan text. A plan approved under 1.x still
  ships, `**Asked:**` line or not.
- Task states are `todo`, `done` and `blocked`, from the plan file alone; a
  box ticked by hand counts.
- The HUD has no Checks card; a saved section list naming it loses the name.
- Untagged board rows work as before: one review and every gate at ship. A
  shipped 1.x plan is in no programme.

## Development

```text
node --test "tests/dflow/*.test.mjs"
claude plugin validate plugins/dflow
claude plugin test plugins/dflow
```

The design record is `docs/dflow/design.md`. The eval suite is described in
`evals/README.md`.
