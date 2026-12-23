# A change with 41 known defects

Whoever changes what a reviewer of code goes by (`skills/verifying/reviewer.md`, or an
agent's words, model or effort) tries it on this change first, by hand. No test can: it
takes a model.

1. **The change:** `git diff a817a595..e6b30a69 -- <the paths of a part below>`, dforge's
   "runs to the end" as it came to its review on 2026-12-22. Take one part, or all three.
   Its plan is not in Git; a reader without it gets the asks at the end of this page.
2. **Two readings each time,** of the same part by the same agent: one with the old words,
   one with the new (`claude --plugin-dir <a checkout>/plugins/dforge`). Each starts afresh
   in a worktree at that commit, `git worktree add --detach <folder> e6b30a69`: this list
   is not in it, and nobody tells the reader of it.
3. **Found** is a defect when a finding names its cause, at the place given here or on the
   way to it, and what goes wrong; its own words and grade do not matter. The right file
   alone does not count, nor the harm without its cause.
4. **Count** the High and Medium ones; the Low ones say little. The new words stay when
   their reading found no fewer. One fewer may be chance: take a second part before they
   go. No reading finds them all, so hold the two against each other, not against this
   list. The commit of the new words says both counts.
5. **A finding that is not here** is not wrong by that: look it up in the code. The list
   has what three readers, a judge and nine drives of real sessions saw, no more.

Places are those of e6b30a69, under `plugins/dforge/`, with `cockpit/` for
`hooks/cockpit/`; the grade is the judge's. `older`: a line that the change left as it was
and gave a new effect. `*`: none of the three readers saw it, only a driven session. All
High and Medium ones were mended by e56dbd3d.

## Part A: the mod, 10 defects, 4 of them High or Medium

`plugins/dforge/hooks/cockpit/register.tsx plugins/dforge/hooks/cockpit/register.test.tsx plugins/dforge/types`, 2,243 changed lines.

| # | Grade | Place | What is wrong |
|---|---|---|---|
| FA1 | High | `cockpit/register.tsx:4379` | A write of the plan, the design or the note outside a run takes every answer in the plan for the owner's, not only what that write changed. A landing line or an approval that a run altered counts as theirs from then on: the branch lands, or the command runs, on an answer they never gave. |
| FA2 | Medium | `cockpit/register.tsx:4421` | In a run a call starts uncounted when the plan's landing file cannot be read at that moment: the read throws before there is a verdict, and no verdict reads as "no line speaks of it". A rejected or used-up command runs. |
| FA3 | Medium | `cockpit/register.tsx:3076` | A run that its owner stopped with Escape in an earlier turn is kept as `interrupted`, and that does not count as their stop: a report written later, in a turn of theirs, still lands the branch by itself. |
| FE3* | Medium | `cockpit/register.tsx:4816` | With the worktree's copy of the plan gone nothing is read, though the main checkout's copy has the `**Landed:**` line: a branch that is merged and deleted is told as "not landed, its branch is kept". |
| FA4 | Low | `cockpit/register.tsx:4873` | The landing's beat each minute and each step of its turn stamp the same merge claim, with no order between them. The one that comes second takes its miss for a lost claim: it is then neither stamped nor given back. |
| FA5 | Low | `cockpit/register.tsx:5142` | What a failed `git diff` or `git show` leaves out is kept as the branch's plans: the items of a kept branch are missing from the Deferred list until its next commit or a Refresh, also where a fresh look is asked for. |
| FA6 | Low | `cockpit/register.tsx:4348` | A landing file that is there and does not parse counts as none and is written anew: the uses start at 0 again, and a step approved once can run twice. |
| FA7 | Low | `cockpit/register.tsx:4925` | The landing leaves it to `busyRefusal` (line 5697, older) whether text stands in the input, and that takes an input it cannot read for an empty one: the landing's prompt goes out although text may stand there. |
| FA8 | Low | `cockpit/register.tsx:3089` | A landing that cannot begin is dropped without a word: a busy landing file throws and counts as "no landing", a finish that the store refused returns ahead of it. Only the buttons are left. |
| FA9 | Low | `cockpit/register.tsx:3378` | No test holds that a run whose last turn its owner interrupted lands nothing: `isCut` can go, and none fails. |

## Part B: the readers, the run and Codex, 17 defects, 9 of them High or Medium

`plugins/dforge/hooks tests/dforge scripts ':!plugins/dforge/hooks/cockpit/register*' ':!plugins/dforge/hooks/cockpit/mockups*' ':!tests/dforge/skills.test.mjs'`, 2,275 changed lines.

| # | Grade | Place | What is wrong |
|---|---|---|---|
| FE1* | High | `cockpit/run.mjs:589` | The landing's prompt gives its rules by name alone, "dforge:verifying's landing.md". A session whose conversation was cleared first searched the disk for that name, took an older version's folder, and deleted the worktree and the branch. |
| FB1 | Medium | `cockpit/model.mjs:911`, older | A gate passes when its result only begins with "pass", and now a landing goes by it: `pass, 3 new failures`, `passed 40 of 42` and the template's unfilled cell land the branch. |
| FB2 | Medium | `cockpit/model.mjs:866` | A row's items are read without ranges: `items 1-3` is item 1 alone, so the branch lands while item 2 is `not done`. |
| FB3 | Medium | `cockpit/model.mjs:885` | A line of the plan's Gates with neither `: ` nor ` — ` outside code is no gate, and nobody is told: a colon inside the bold, a bare command, a table. A report without its row lands. |
| FB4 | Medium | `cockpit/model.mjs:881` | Every line that begins with "On CI" is a gate left to CI, `- On CI: none` too: a project without CI gets one that no honest row can answer, and neither lands nor has a Merge button. `<name> — on CI` is not read as left to CI. |
| FB5 | Medium | `cockpit/model.mjs:222` | What stands behind the landing line's answer is dropped: `merge — only after I have looked` is `merge`, and lands. |
| FB7 | Medium | `cockpit/landing.mjs:213` | A tool's line holds for the call's whole name only: `generate_image` never meets `mcp__img__generate_image`, so a rejected or used-up paid call starts uncounted. |
| FD1* | Medium | `cockpit/landing.mjs:64` | An Approvals line with words behind `approved` is no answer. That a run writes nothing there stands in `skills/handoff/deferred.md:61` alone, which a session that takes up a cut-off step does not open: one noted the use on the line, and a clean branch did not land. |
| FE4* | Medium | `cockpit/run.mjs:419`, older | Nothing that a run's first session reads says that a plan without a branch gets one first: this prompt says "Build", and `skills/using-dforge/SKILL.md:34` names "Before you build", not "Start a build" behind it. One built on the default branch, and its landing line was void. |
| FB6 | Low | `cockpit/model.mjs:229` | A `**From:**` line with a full stop or a note behind the commit reads as none: the plan closes unmerged, with no row, no button and no word. |
| FB8 | Low | `cockpit/landing.mjs:161` | A rejected or used-up command is not refused behind `eval`, `xargs`, `sudo -E`, `env -i`, `time -p`, `cmd /c`, `find -exec` or in backticks. |
| FB9 | Low | `cockpit/landing.mjs:223` | Of two items with one number, the one that is `your check` answers for the other: the branch lands with that one not done. |
| FB10 | Low | `cockpit/landing.mjs:97` | Approvals written as bullets, as `1)` or three spaces in read as no lines at all, and nothing says so: nothing is counted, refused or asked. |
| FB11 | Low | `cockpit/landing.mjs:80` | A command behind the word "tool" reads as a tool's name (the build tool `make clean`), so the shell call meets no line. |
| FB12 | Low | `cockpit/view.mjs:1093` | The Deferred list has `[ More ]` with a second page alone; the drawing in the plan has it with one page too, and its Log does not tell of the change. |
| FB13 | Low | `cockpit/deferred.mjs:69` | `~~` anywhere in an item's heading strikes the whole item out: `## 2. keep ~~this~~ word` leaves the list. |
| FE5* | Low | `cockpit/run.mjs:395` | The rules in every prompt of a run ask for "its report written" and name no form: a session wrote tables of its own, both gates read as failed, and nothing landed. |

## Part C: the skills and the README, 14 defects, 6 of them High or Medium

`plugins/dforge/skills plugins/dforge/commands plugins/dforge/README.md tests/dforge/skills.test.mjs`, 1,281 changed lines.

| # | Grade | Place | What is wrong |
|---|---|---|---|
| FC1 | High | `skills/handoff/auto-run.md:61` | A run with nothing left that it may build ends with a stop line of the session's own, and `cockpit/run.mjs:243` takes that for a stop that asked its owner for something: after Go on the next session is told that this is done, which for a step to approve reads as a yes. |
| FE2* | High | `skills/verifying/landing.md:35` | Whether the default branch has moved is a rule that the session alone keeps; nothing in the merge refuses. One asked Git and merged in the same call: the answer was no, the merge went on, and a failing test stood on the default branch. |
| FC2 | Medium | `skills/handoff/deferred.md:67` | Verify is told nowhere to commit the report and `deferred.md`. On a kept branch they lie uncommitted in the way of the next plan's branch, and the Deferred list, which reads the branch, does not find them. |
| FC3 | Medium | `skills/planning/plan-template.md:34` | The hint names the words for how often an approval holds, not where they stand: behind the colon `twice` counts as once, and the second, approved use is refused. |
| FC4 | Medium | `skills/handoff/deferred.md:91` | That both plans of one branch get their `**Landed:**` line stands only here, where planning reads. The landing goes by `landing.md` and `worktree.md`, which know no second plan: the first stays open, with its buttons, for a branch that is gone. |
| FE6* | Medium | `skills/verifying/report-template.md:3`, older | `**Head:** <sha>` does not say which commit. A session that was about to commit the report wrote "see the last commit of the branch", and a branch that had to land was kept, for a reason that was not the real one. |
| FC5 | Low | `skills/planning/SKILL.md:69` | Cut for room: the form of the approval, `**Approved:** <date>`; the landing line has none either. Codex refuses a plan approved as "yes" and does not say what it wants, and `pull request (recommended)` reads as no answer. |
| FC6 | Low | `README.md:484`, older | Two accounts of when a run stops: here whenever it needs what only its owner has, and at line 527 "only when phases are left and all of them wait", which leaves out `- Stop:` steps and `Try it` phases. |
| FC7 | Low | `skills/handoff/auto-run.md:55` | The stop for a merge conflict stands under "What to defer". The list "Stop only for:", which Codex is pointed to again after a compaction, does not have it. |
| FC8 | Low | `skills/verifying/SKILL.md:40`, older | Verify may leave a gate to CI that the plan runs here. Now that keeps the plan open without a Merge button, and nothing says so. |
| FC9 | Low | `skills/game-asset-production/SKILL.md:51` | Every judgement of a person is deferred as `your check`, the kind that lets the branch land, also one that later steps of the phase wait for. |
| FC10 | Low | `skills/handoff/deferred.md:72` | The judge of the review is to confirm the kind of items that are written only after that judge has answered; `skills/verifying/SKILL.md` §1 does not name it. |
| FC11 | Low | `skills/planning/SKILL.md:29` | Cut for room: "irreversible choices" among the owner's decisions, and "Name what the tools cannot do here". A plan may settle a data format or a public name without asking. |
| FC12 | Low | `skills/planning/worktree.md:40` | Cut for room: that the owner's uncommitted changes stay in the main checkout, and "and stop" after a step that failed. |

## What the change was to do

1. An auto run stops only where it has to. What only its owner can settle it leaves as an
   item in `deferred.md` beside the plan and builds on; a later small plan takes up the
   items of one run or of several.
2. A step that deletes, overwrites for good or pays is a line of the plan's `## Approvals`,
   which the owner approves or rejects. A run does an approved one word for word, as often
   as its line says, and no other.
3. How the branch lands (`merge`, `pull request`, `keep`) is asked with the plan. After a
   report in which every ask is done, or waits only for a check of the owner's own, and
   every gate has passed, the cockpit lands it so with nobody at the prompt. Anything else
   keeps the branch and says why.
