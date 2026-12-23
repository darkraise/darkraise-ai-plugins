# Landing after an auto run

For a `Close <plan>: <landing>.` with a second line that says it came after an auto
run's report. The cockpit sent it: the report is clean, or lacks only a check of
the owner's, and the plan's `**Lands by:**` line is their word for this landing and
no other. Nobody is at the prompt: ask nothing. Where dforge:planning's
[worktree.md](../planning/worktree.md) says to ask or to stop, end with `Not landed:
<why>`.

In no case: never push the default branch, merge no pull request, force nothing,
stash or commit nothing of the owner's, and delete a branch by `git branch -d`
alone, never `-D`. Commit by path, `git commit -- <files>`: else all that is staged
goes along.

A landing that broke off may have done a part of this: look before each step, and
do what is left.

`<default>` is the default branch (`git symbolic-ref --short
refs/remotes/origin/HEAD` without its `origin/`; with no remote the branch of the
plan's `**From:**` line). `<branch>` is the plan's own.

## 1. Where to stand

Read the plan and its report whole now: where Git tracks their folder, a switch
takes them off the disk until the merge.

- A plan in a worktree: you stand in the main checkout, on `<default>`, and run what
  is the branch's own in the plan's folder.
- A plan in this checkout: stand on `<branch>`. From another branch `git switch` to
  it, but never while an open plan without a report names the branch you are on.

Where Git refuses a switch or a merge for a file of the owner's, change nothing and
end: `Not landed: src/export.ts has an uncommitted change in the way`.

## 2. Has the default branch moved

With a remote `git fetch` first, with `GIT_TERMINAL_PROMPT=0` and
`GCM_INTERACTIVE=never` set, here and at the push; one that fails ends the landing.
Then ask `git merge-base --is-ancestor <one> <branch>`, in a call of its own, of each
that the landing goes by. Exit code 1, with nothing printed, says that `<branch>`
lacks it:

- `merge`: `<default>`, and `origin/<default>` where there is a remote.
- `pull request`: `origin/<default>` alone, so that nothing merged only on this
  machine is pushed along.

When `<branch>` holds them, go on with 3. Else, on `<branch>`:

1. `git merge` each one it lacks. On a conflict `git merge --abort`, and end: `Not
   landed: <default> has a conflict in <files>`. Whoever solves it takes steps 2 and
   3 after it.
2. Then run the plan's Gates again as §2 of [SKILL.md](SKILL.md) says, those on CI
   left to CI.
3. Bring the report up to date: its `**Head:**`, every gate's row, `pass` or
   `fail` alone as its result, and under `## Review` that `<default>` was merged in
   after it, its `**Reviewed:**` line as it was. Commit it, where Git tracks the
   folder.
4. A gate that fails now: fix nothing, its row says `fail`, and end: `Not landed: the
   gate "<name>" failed after <default> was merged in`.

Land nothing in this turn. End with `Brought up to date: <commit>`, the branch's
last: the cockpit looks at everything again and sends the prompt once more.

## 3. Land it

**Another plan on this branch**, by its `**Branch:**` line, with no `**Landed:**` or
`**Closed:**` line: look for one first, beside this plan where it was built, since a
worktree's report is not in the main checkout yet. With a report, such as the one whose items
this plan takes, it lands too, and gets the same `**Landed:**` or `**Pull request:**`
line in the same step. Approved and with no report it still needs the branch: land
nothing, and end: `Not landed: "<title>" on this branch is not built`.

Take the steps of "Close it" in [worktree.md](../planning/worktree.md), with these
differences:

- **The merge** is `git merge --ff-only <branch>`, never one without `--ff-only`; with
  a remote `git merge-base --is-ancestor origin/<default> <branch> && git merge
  --ff-only <branch>`. When either says that `<branch>` lacks something, put back
  what you moved aside, go back to `<branch>` and to section 2; a file in the way
  ends the landing as section 1 says.
- **`merge`, the plan in a worktree:** steps 1 to 3. Not step 4: its folder and its
  branch stay for the owner's Remove.
- **`merge`, the plan in this checkout:** as its last paragraph says. When the merge
  does not go, `git switch` back to `<branch>`. When `git branch -d` refuses, the
  plan has landed all the same: say that the branch is still there.
- **`pull request, before the push`:** first look through what the branch adds under
  `docs/dforge` for keys and tokens; one ends the landing: `Not landed: a key in
  <file>`. What `git log --oneline origin/<default>..<sha7>`, by the plan's `**From:**`
  line, prints goes along: name it in the request and in the last message. After `git
  push -u origin <branch>` open it: `gh pr create --base <default> --head <branch>`,
  with the plan's title and a body of its asks, each with its row of the report, its
  design decisions with their reasons, a line each, and the gates left to CI, all files
  named from the repository's root, as the project's rules want it. Take an open one.
  Where `gh` cannot, the owner does: `<link>` is the one the push printed, else the
  branch. Write `**Pull request:** <link>` under `**Approved:**` in the plan, and in the
  main checkout's copy of a worktree's; where Git tracks the folder commit it on
  `<branch>` and push that too. Closed without a merge: take that line out, and give a
  worktree's copy its `**Worktree:**` line back; the plan is then where its report left
  it.

## 4. The last line

Say in a line or two what was done, end with one of these, alone:

- `Landed: <commit>`, on the default branch, once the plan has its `**Landed:**` line
- `Pull request: <link>`, once the plan has that line; above it say that its checks
  run now, and that `/steward`, typed in a session on its branch, watches them;
  with none open, that the owner opens it
- `Brought up to date: <commit>`
- `Not landed: <why>`: a few words that name the file or the gate, the branch kept
