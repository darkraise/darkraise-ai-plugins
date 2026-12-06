# darkraise-ai-plugins

[![Validate](https://github.com/darkraise/darkraise-ai-plugins/actions/workflows/validate.yml/badge.svg)](https://github.com/darkraise/darkraise-ai-plugins/actions/workflows/validate.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Claude Code](https://img.shields.io/badge/Claude%20Code-plugins-d97757)
![Codex](https://img.shields.io/badge/Codex-plugins-black)

A plugin marketplace for [Claude Code](https://github.com/anthropics/claude-code)
and [Codex](https://github.com/openai/codex), published as `darkraise`. It
carries a spec-to-merge development workflow, a session cockpit, an
account-aware status line and coding-agent skills for two design systems.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/cockpit-flight-deck-dark.png">
    <img src="docs/images/cockpit-flight-deck.png" width="400" alt="The dforge cockpit pane in the Claude desktop app: account, activity line, three gauges for context, 5-hour and 7-day limits, then Context, Usage, Shells, Agents, Run, Repo and Guard panels">
  </picture>
</p>

## Plugins

| Plugin | What it does | Claude Code | Codex |
| --- | --- | :---: | :---: |
| [dforge](plugins/dforge/README.md) | Turns a request into a reviewed spec, a scored plan and an in-session execution run. On Claude Code it adds the cockpit pane, Discord notifications and an attribution guard. | ✓ | ✓ (no cockpit) |
| [dagents](plugins/dagents/README.md) | The subagent-driven dforge 4.x workflow, continued: each scored task runs on an implementer agent on a model ladder with a judge review (inline execution on request), and external Antigravity and Codex executors, with the same cockpit on Claude Code. | ✓ | ✓ (no cockpit) |
| [dflow](plugins/dflow/README.md) | Plans, builds, reviews and ships behind a task gate that only a passing command opens, with a board, living docs checked mechanically, UI proof and a HUD. | ✓ | |
| [darkraise-ui](plugins/darkraise-ui/README.md) | Teaches agents to write idiomatic darkraise-ui code. | ✓ | ✓ |
| [darkraise-win32ui](plugins/darkraise-win32ui/README.md) | Teaches agents to write idiomatic Darkraise.Win32UI code. | ✓ | ✓ |

dforge, dagents and dflow are alternatives: enable only one of them per
project. Each ships `scripts/workflow-guard.mjs`; with two or more enabled, the
one starting a session stands down and names the commands that disable the
others. Run the check yourself with
`node <plugin-root>/scripts/workflow-guard.mjs --host claude` (or
`--host codex`): it prints one line per enabled plugin and exits 3 on a
conflict.

## Install

### Claude Code

```text
/plugin marketplace add darkraise/darkraise-ai-plugins
/plugin install dforge@darkraise
```

The other plugins install the same way (`dagents@darkraise`, `dflow@darkraise`,
`darkraise-ui@darkraise`, `darkraise-win32ui@darkraise`). Start a new
session, or run `/reload-plugins`, afterwards. An installed copy stays at the
version it was installed at; take a new release with
`claude plugin update <plugin>@darkraise`.

Disable the upstream `superpowers`, `dcc-superpower-companions` and
`andrej-karpathy-skills` plugins, and the earlier `dr-superpowers` and
`dr-cockpit`, before you enable `dforge`: same-named skills in two enabled
plugins can trigger twice.

### Codex

```text
codex plugin marketplace add https://github.com/darkraise/darkraise-ai-plugins.git
codex plugin list --marketplace darkraise --available
codex plugin add dforge@darkraise
```

Register the repository root (its Git URL or a local checkout's absolute path),
not the catalog file: Codex's CLI rejects direct catalog-file registration,
and root discovery selects the dedicated Codex catalog
(`.agents/plugins/marketplace.json`). That catalog lists `dforge`, `dagents` and
the two UI plugins; `dflow` is Claude Code only. On Codex, dforge uses the
client's native agent tools; see
[native-codex.md](plugins/dforge/reference/native-codex.md).

### Requirements

dforge needs Bash, Git and `jq` (on Windows, Git for Windows provides Bash).
`scripts/auto-run` and `scripts/next-step` also need Node 22 or newer on PATH;
`DFORGE_IMPL=sh` (`DAGENTS_IMPL=sh` for dagents) runs their shell
implementation, which needs no node.
The Claude Code versions the cockpit is tested against are listed under
[Cockpit](plugins/dforge/README.md#cockpit) in dforge's README; the mod API it
uses is early access and may change between releases.

## dforge in brief

dforge is a standalone fork of
[superpowers](https://github.com/obra/superpowers) 6.3.0. A strong model plans,
the session implements each task, and one strong judge seat makes every
judgment call. Its skills fire on their own: a `SessionStart` hook
loads the routing rules, so you describe what you want and the right skill takes
over. You can also name one, for example "use dforge:brainstorming".

```mermaid
flowchart LR
  A[Your request] --> B[brainstorming<br/>spec]
  B --> C[writing-plans<br/>scored plan]
  C --> E[executing-plans]
  E --> G[final review]
  G --> H[finishing-a-development-branch]
  E -. budget reached .-> I[handoff]
  I -. new session .-> J[resume-execution]
  J --> E
```

A feature, start to finish:

1. **Describe the change.** "Add CSV export to the reports page." `brainstorming`
   asks clarifying questions one at a time, proposes approaches and writes a
   spec under `docs/dforge/specs/`.
2. **Approve the spec.** `writing-plans` turns it into a plan under
   `docs/dforge/plans/`. Each task is scored on four axes (files, spec
   completeness, coupling, risk), and the highest score sets the model and effort
   the plan's Execution line needs. `plan-lint` checks the plan and a judge
   reviews it before it is saved. Saving a plan ends the session.
3. **Start a fresh session and say "resume".** `resume-execution` hands over to
   `executing-plans`, where the session implements the tasks itself.
4. **Let it run.** Progress goes to `.dforge/sdd/<plan>/progress.md`. A
   whole-branch review follows the last task, then
   `finishing-a-development-branch` offers to merge, open a pull request, keep
   the branch or wait.

Every request re-reads the whole context, so dforge prints a budget line
before each task and review and hands off to a fresh session when the budget is
reached. Other skills include `project-status`, `planning-a-product`,
`systematic-debugging`, `running-gates` and `test-simplifier`. The
[dforge README](plugins/dforge/README.md) covers the scoring rubric, the
judge roster, the Codex and agy reviewer panel,
the settings and the cockpit in full.

## The cockpit

On Claude Code, dforge ships a cockpit: a mod, not a set of skills, so it
costs the model no context. It shows a long session at a glance: context
against its handoff budget, usage limits with forecasts, running shells and
subagents, the dforge run, and the repository. It can post to Discord when a
turn needs you, and its attribution guard keeps AI attribution out of your
commits and pull requests. It opens by itself once the terminal is 144 columns
wide, `/dforge:cockpit` opens it at any width, and **Minimize** folds it into a
two-line band above the prompt.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/cockpit-band-dark.png">
    <img src="docs/images/cockpit-band.png" width="640" alt="The minimized dforge cockpit band in the desktop app: email, billing and Remote Control, slim context, 5h and 7d meters, a running shell and the repo's branch and changes">
  </picture>
</p>

See the [cockpit section](plugins/dforge/README.md#cockpit) and
[settings](plugins/dforge/README.md#settings) of the dforge README.

## Upgrading

Releases are versioned per plugin. Once a push to `main` passes validation,
CI bumps each changed plugin (a breaking commit major, a `feat` minor,
anything else patch), commits the bump to `main`, and tags and publishes it
as `<plugin>-v<version>`. Renamed plugins, retired plugins and
re-registering the marketplace are covered in [docs/migration.md](docs/migration.md);
dforge's own steps are in its README under
[Migrating to 5.0](plugins/dforge/README.md#migrating-to-50) and the earlier
Migrating sections.

## Contributing

Bug reports and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md)
for the repository layout, conventions and the checks to run, and the
[code of conduct](CODE_OF_CONDUCT.md). Report security issues privately as
described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Darkraise. dforge builds on
[superpowers](https://github.com/obra/superpowers) by Jesse Vincent and
[andrej-karpathy-skills](https://github.com/forrestchang/andrej-karpathy-skills);
their MIT licenses are kept in [plugins/dforge/LICENSES](plugins/dforge/LICENSES).
