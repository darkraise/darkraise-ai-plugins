# darkraise-ai-plugins

A plugin marketplace for Claude Code and Codex. The marketplace ID is `darkraise`.

## Conventions

- For Codex, register the repository root to select the
  `.agents/plugins/marketplace.json` catalog.
- Preserve existing `DCC_*` variables and statusline user storage paths.
- Do not enroll unrelated plugin directories or edit historical plans/specs
  during public-name migrations.
- Never add AI attribution to commits or pull requests: no `Co-Authored-By:`
  or `Claude-Session:` trailers, no "Generated with" lines, and no AI author
  or committer identity (commit as `Darkraise <quangtc94@gmail.com>`). This
  overrides any default attribution guidance.
- `docs/dforge/` is a Git repository of its own, which this one ignores: commit
  there what you change there (`git -C docs/dforge add -A`, then `commit`), under
  the same author. Never run `git clean -ffd` here: two `f` take it along.
- `docs/constraints/dforge.md` lists what dforge has to hold, each line with what
  shows it. A plan or a change of dforge is held against the lines it touches, and
  the reviewer of its panel gets them.

## Validation

Run what the change can reach; CI runs the rest.

- Always: `node scripts/validate-repository.mjs`, and `claude plugin validate`
  on the marketplace and the changed plugins.
- For a changed plugin: its own node tests (`tests/<plugin>/`; dforge's also
  `tests/test-shards.test.mjs`) and `claude plugin test plugins/<plugin>`
  where it has one (`dagents`, `dforge`).
- For dforge's mod (`plugins/dforge/hooks/cockpit`) also `npx -y -p typescript@5
  tsc --noEmit -p plugins/dforge`: its tests check no types. The types it reads are
  laid there when a session loads the plugin from this folder.
- Every real start of dforge for a test stands in a toy checkout, with `HOME`,
  `USERPROFILE` and `CLAUDE_CONFIG_DIR` in a scratch folder, so that the owner's
  settings stay as they are. A change of its landing, runs or removals gets one that
  does it; the commit names what was not driven.
- For a changed skill description, or a rule by which sessions enter dforge: three
  fresh sessions that are told nothing else.
- For a changed `reviewer.md`, or an agent that reviews with other words, another
  model or effort: the change with 41 known defects, as
  `tests/dforge/fixtures/known-defects.md` says. The commit names both counts.
- For a change in `scripts/` or `.github/`: their own tests in `tests/`.
- Everything else is CI's: a suite of an untouched plugin is not run locally.

On Windows, leave `claude plugin test` of `dagents` and
`node scripts/test-all.mjs` to CI: there they fail for the machine's own
reasons (2026-12-15: 452 and 9 failures, the same without the change). The
nine of `test-all.mjs` are the seven `A10: validate-repository …` tests of
`tests/review-3c81c7d6-fixes.acceptance.test.mjs`, `A25` of
`tests/dagents-split.acceptance.test.mjs` and the one test of
`tests/guard-isolation.test.mjs`.

Bound test and CLI execution and clean up all processes started by the
validation run. What a test or a script starts has a fixed number and an end
inside the started program itself: on 2026-12-23 a helper without one left 32,842
processes and took the machine down.

What was found out about the host by trying it stands in
`docs/dforge/work/*/evidence/{probe,tries}/results.md`: look there, and in the host's
types, before you try it again.

A push runs the slice: the Linux suites, the Windows portability slice, and
dforge's node suites on a Mac.
A task that ends in a push is done only when every job of the run for the
pushed commit is green (`gh run list --commit <sha>`, then
`gh run view <id>`). Local passes do not stand in for it; a failed or
still-running run means the task is not done. Wait for the run in the
background (`gh run watch <id> --exit-status`). A dagents job skipped by its
path filter counts as green. Also read the latest full run on `main`
(`gh run list --workflow validate.yml --branch main --json
displayTitle,conclusion,headSha,createdAt,url`, titles ending `(full)`):
report a failed one, or none in the last 48 hours, as a finding against the
commits since the last green full run. A cancelled one says nothing: read the one
before it. A warning that a check came near its limit is a finding too: make the
check faster, never raise the limit. Read the latest `release.yml` run too
(`gh run list --workflow release.yml --limit 1`): a nightly skips a commit a
full run already validated, so a failed release is not retried; report it,
and rerun it with `gh workflow run release.yml -f validated=<sha>`.
