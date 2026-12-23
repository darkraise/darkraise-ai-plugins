# Contributing

Thanks for your interest. This repository is a plugin marketplace for Claude
Code and Codex; each plugin lives under `plugins/<name>/`. Bug reports, fixes and
documentation improvements are welcome. For a new feature or a new plugin, open
an issue first so the scope can be agreed before you write code.
Everyone taking part is expected to follow the
[code of conduct](CODE_OF_CONDUCT.md).

## Repository layout

| Path | Contents |
| --- | --- |
| `.claude-plugin/marketplace.json` | The Claude Code catalog: `dforge`, `dagents`, `darkraise-ui`, `darkraise-win32ui`. |
| `.agents/plugins/marketplace.json` | The Codex catalog: `dforge`, `dagents` and the two UI plugins. Codex discovers it from the repository root. |
| `plugins/<name>/` | One plugin as it installs: its manifests, skills, hooks and scripts, plus a mod's `*.test.ts` files and the fixtures they import, which `claude plugin test` finds only inside the plugin. |
| `scripts/` | Repository validation and the full test runner. |
| `tests/` | Repository-level tests (catalog layout, shards, UI discovery), and in `tests/<name>/` each plugin's shell and Node suites, kept out of the installed plugin. |
| `docs/` | The marketplace's design record, the migration guide, the README images and, in `constraints/`, what dforge has to hold and what shows it. Maintainers' dforge working records stay local and are ignored. |

## Conventions

- The marketplace ID is `darkraise`. A plugin's directory name, its catalog
  entries and its client manifest names must agree.
- Keep the Claude (`.claude-plugin/plugin.json`) and Codex
  (`.codex-plugin/plugin.json`) manifest versions equal. Add a Codex manifest
  only for a plugin Codex supports; list any other in `CLAUDE_ONLY` in
  `scripts/validate-repository.mjs`.
- Preserve existing `DCC_*` environment variables and the statusline's user
  storage paths.
- Do not enroll unrelated plugin directories in a catalog.
- A plugin that leaves the Claude Code catalog gets an entry in that file's
  `renames`: `null` when it is retired, else its new name. Claude Code looks up
  there what became of an installed plugin, so an entry stays for good.
- Write code, comments, documentation and commit messages in English.
- Comment only where the reason is not obvious from the code.

### Commits

Use `<type>(<scope>): <subject>`, where the type is one of `feat`, `fix`,
`docs`, `style`, `refactor`, `test`, `chore` or `perf`. Keep the subject to 50
characters, in the imperative, without a trailing period, and add a body
(wrapped at 72 characters) for anything that needs the reasoning. Keep commits
atomic: one concern each.

## Checking your change

You need Node.js 22, Bash, Git, `jq` and the Claude Code CLI. Run these from the
repository root with a timeout on each, and stop anything they start:

```text
node scripts/validate-repository.mjs
node scripts/test-all.mjs
node scripts/test-all.mjs --plugin dagents
claude plugin validate .
claude plugin validate plugins/<plugin>
claude plugin test plugins/dagents
claude plugin test plugins/dforge
```

`node scripts/test-all.mjs` runs the full maintained suite except dagents',
which `--plugin dagents` runs, and prints each suite's duration. On Linux and
macOS it runs one suite per core, on Windows two at a time, heaviest first,
and prints each suite's output when that suite ends; `--jobs N` sets the
count, and `--jobs 1` runs the suites in order with their output streamed.
On Windows a suite's limit is multiplied by the number running at a time.
Unset `CLAUDE_CONFIG_DIR` first, since a value leaking in from
your shell changes the budget tests. A suite that runs against the real home
directory sets `DAGENTS_NO_SETTINGS=1`, under which every `dagents_setting`
answers its default without reading `~/.dagents/config.json`. Installation and upgrade tests use
disposable profiles, caches and Git repositories; they must never modify your
installed plugins or call a paid model.

CI runs at two scopes. Each push runs the Linux suites, one Windows job,
`node scripts/test-all.mjs --slice`, which runs dforge's Node suites and the
workflow guard's (`windowsSlice` in `scripts/test-shards.mjs`), and one macOS
job with dforge's Node suites and dagents' smoke suite. The Linux suites
run as three jobs beside `validate`, and dagents' as two beside
`validate-dagents`; every job runs on GitHub's hosted runners. The full run comes
nightly at 02:17 UTC+7, and on `gh workflow run validate.yml -f scope=full`: the
Linux suites and every Windows shard, 3 for the main suite and 8 under
`--plugin dagents` (`--shard <n>/<count>`; add `--list` to inspect a shard
without running it), each uploading its JUnit timings as an artifact, plus
the core Node tests on macOS. A push to `main` whose every job passed
releases the plugins it changed, but only while the last full run of `main`
is green: a red one holds every release back until a full run passes, which
then releases (dispatch one to clear it sooner). A cancelled one does not
count: the one before it does. A full run of
`main` where every job passed releases too. A suite that fails on Windows
only in a full run joins `windowsSlice`, so the next push catches it. A
manual `release.yml` dispatch without `validated` releases `main` as it is,
bypassing both. A new shell suite is discovered automatically, but it needs a
weight in `scripts/test-shards.mjs`: `tests/test-shards.test.mjs` fails without
one. A weight above 80% of the suite's limit (its `suiteSeconds` in
`scripts/test-shards.mjs`, else 600 s) fails the same test until the limit is
raised or the suite is split.

### Tests

Add a test with a behavior change, and write it first: watch it fail for the
expected reason, then make it pass. Put each test at the lowest layer that can
fail for the change. dagents' shell suites live in
`tests/dagents/*.test.sh` and print one `ok` or `FAIL` line per check,
ending with a `N passed, M failed` line; dforge 6's text checks are
`tests/dforge/skills.test.mjs`. A check on a skill's words says in its title what
reads them or what goes wrong without them, and matches the few words that carry
it, not the whole sentence, which the next edit rewords.

## Pull requests

1. Branch from `main`.
2. Make the change, with its tests and any documentation it affects.
3. Run the checks above and say in the pull request which ones you ran.
4. Describe what changed and why, and link the issue it closes.

By contributing you agree that your contribution is licensed under the
[MIT License](LICENSE).
