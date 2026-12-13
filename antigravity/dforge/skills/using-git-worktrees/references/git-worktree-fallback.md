# Step 1b: Git worktree fallback

**Only use this if Step 1a does not apply** — you have no native worktree tool available, or Step 1 sent you here for a declared directory or a base. Create a worktree manually using git.

## Directory Selection

Follow this priority order. Explicit user preference always beats observed filesystem state.

1. **Check your instructions for a declared worktree directory preference.** If the user has already specified one, use it without asking.

2. **Check for an existing project-local worktree directory:**
   ```bash
   ls -d .worktrees 2>/dev/null     # Preferred (hidden)
   ls -d worktrees 2>/dev/null      # Alternative
   ```
   If found, use it. If both exist, `.worktrees` wins.

3. **If there is no other guidance available**, default to `.worktrees/` at the project root.

## Safety Verification (project-local directories only)

**MUST verify the chosen directory is ignored before creating worktree** —
the one `$LOCATION` names, not any of the candidates. The trailing slash lets
a directory pattern such as `.worktrees/` match before the directory exists:

```bash
git check-ignore -q "$LOCATION/" 2>/dev/null
```

**If NOT ignored:** Add to .gitignore, commit the change, then proceed. The
commit names its path and stages and commits it in one command, under the
finish lock, in a Bash call whose `timeout` is 600000:
`bash <plugin-root>/scripts/finish-lock with --wait 540 -- bash -c 'git add -- .gitignore && git commit -m "<message>" -- .gitignore'`.
The `git commit` and its message stay in the text of the Bash call, where the
attribution guard reads them; the message holds no backtick, `$`, `"` or `\`, which the inner shell would expand, and an apostrophe in it is written `'\''`
inside the single-quoted script, never moved to a `-F` file. In a linked
worktree `with` runs it at once. On exit 4 repeat the call until
`DFORGE_FINISH_WAIT` seconds (default 3600) have passed since the first;
after that commit without the lock only while the primary's HEAD is on the
branch the commit goes to (a run's `base`), an auto run recording
`bash <plugin-root>/scripts/auto-run ruling add "commit: did not wait further for the finish lock"`;
otherwise an auto run stops with
`--reason "the primary is on <branch>, held by <holder>"`. Attended, say what
holds the lock at the first exit 4, and ask at the bound.

**Why critical:** Prevents accidentally committing worktree contents to repository.

## Create the Worktree

```bash
# Determine path based on chosen location
path="$LOCATION/$BRANCH_NAME"

git worktree add "$path" -b "$BRANCH_NAME"
cd "$path"
```

Right after the worktree is created, run
`bash <plugin-root>/scripts/plan-worktree mark --plan PLAN_FILE` inside it
(`mark` alone for work without a plan). When a native tool exists, enter the
worktree with that tool's `path` rather than `cd`, so the session's folder is
the worktree.

For a worktree run started in the primary (an auto run under
`isolation worktree`), name the start point and create the worktree under
the finish lock, so it never starts from a branch a finish has switched the
primary to, in a Bash call whose `timeout` is 600000:

```bash
bash <plugin-root>/scripts/finish-lock with --wait 540 -- git worktree add "$path" -b "$BRANCH_NAME" <the run's base>
```

`<the run's base>` is the `base` that `scripts/auto-run status` names, `HEAD`
when the run has none. The wait and its bound are the commit's above: on
exit 4 repeat the call until `DFORGE_FINISH_WAIT` seconds have passed since
the first, then stop the run with
`--reason "the primary is on <branch>, held by <holder>"`.

**Sandbox fallback:** If `git worktree add` fails with a permission error (sandbox denial), tell the user the sandbox blocked worktree creation and you're working in the current directory instead. Then run setup and baseline tests in place. In an auto run under `isolation worktree`, do not work in place: run `scripts/auto-run stop --reason "the sandbox refused the execution worktree"` and end as [auto-run.md](../../../reference/auto-run.md) §Stopping says.
