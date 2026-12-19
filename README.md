# darkraise-ai-plugins

[![Validate](https://github.com/darkraise/darkraise-ai-plugins/actions/workflows/validate.yml/badge.svg)](https://github.com/darkraise/darkraise-ai-plugins/actions/workflows/validate.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Claude Code](https://img.shields.io/badge/Claude%20Code-plugins-d97757)
![Codex](https://img.shields.io/badge/Codex-plugins-black)

A plugin marketplace for [Claude Code](https://github.com/anthropics/claude-code)
and [Codex](https://github.com/openai/codex), published as `darkraise`. It
carries development workflows (a lean plan-and-verify one, a
subagent-driven one with a session cockpit, and a gated one with a HUD) and
coding-agent skills for two design systems.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/cockpit-flight-deck-dark.png">
    <img src="docs/images/cockpit-flight-deck.png" width="400" alt="The dagents cockpit pane in the Claude desktop app: account, activity line, three gauges for context, 5-hour and 7-day limits, then Context, Usage, Shells, Agents, Run, Repo and Guard panels">
  </picture>
</p>

## Plugins

| Plugin | What it does | Claude Code | Codex |
| --- | --- | :---: | :---: |
| [dforge](plugins/dforge/README.md) | Plan, mock up, build and verify: a short plan reviewed by a panel and a judge, UI mockups approved before the build, the build under a short set of rules, handed off between fresh sessions, and a verification that gives every asked item a checked row or an honest gap. Skills and agents, no scripts, plus a cockpit pane on Claude Code that can run a plan from session to session on its own. | ✓ | ✓ (no cockpit) |
| [dagents](plugins/dagents/README.md) | The subagent-driven dforge 4.x workflow, continued: each scored task runs on an implementer agent on a model ladder with a judge review (inline execution on request), and external Antigravity and Codex executors, with the same cockpit on Claude Code. | ✓ | ✓ (no cockpit) |
| [dflow](plugins/dflow/README.md) | Plans, builds, reviews and ships behind a task gate that only a passing command opens, with a board, living docs checked mechanically, UI proof and a HUD. | ✓ | |
| [darkraise-ui](plugins/darkraise-ui/README.md) | Teaches agents to write idiomatic darkraise-ui code. | ✓ | ✓ |
| [darkraise-win32ui](plugins/darkraise-win32ui/README.md) | Teaches agents to write idiomatic Darkraise.Win32UI code. | ✓ | ✓ |

dforge, dagents and dflow are alternatives: enable only one of them per
project. dagents and dflow each ship `scripts/workflow-guard.mjs`; with two or
more enabled, the one starting a session stands down and names the commands
that disable the others. Run the check yourself with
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
codex plugin list --marketplace darkraise --available --json
codex plugin add dforge@darkraise
```

Register the repository root (its Git URL or a local checkout's absolute path),
not the catalog file: Codex's CLI rejects direct catalog-file registration,
and root discovery selects the dedicated Codex catalog
(`.agents/plugins/marketplace.json`). That catalog lists `dforge`, `dagents` and
the two UI plugins; `dflow` is Claude Code only. dforge's skills are plain
Markdown and name no host's tools, so they read the same on both clients.

### Requirements

dforge needs nothing beyond the client: it is skills and agents, and a cockpit
mod that Claude Code loads by itself; in Codex, the hooks of an
[auto run](plugins/dforge/README.md#auto-run-in-codex) need Node on PATH. Its game skills alone use a CLI of their
own ([Games](plugins/dforge/README.md#games)). dagents needs
Bash, Git and `jq` (on Windows, Git for Windows provides Bash), and Node 22 or
newer on PATH for `scripts/auto-run` and `scripts/next-step`. The Claude Code
versions the dagents cockpit is tested against are listed in
[dagents' README](plugins/dagents/README.md); the mod API it uses is early
access and may change between releases.

## dforge in brief

dforge puts the effort at the two ends of a piece of work: a good plan going
in, a verified result coming out. The build between them is the session's,
under a short set of rules.

```mermaid
flowchart LR
  A[Your request] --> B[planning<br/>plan + panel]
  B --> U[ui<br/>mockups]
  U --> C[build<br/>phase by phase]
  B --> C
  C -. session break .-> H[handoff note]
  H -. fresh session .-> C
  C --> V[verifying<br/>review, gates, UI, report]
```

1. **Plan.** `dforge:planning` reads the code and writes one short plan: the
   asks, numbered; design decisions with a recommendation each; the questions
   for you, asked once; phases with the short check that ends each; the
   sessions the phases group into; acceptance per ask. Lens reviewers and one
   judge review it before you approve it once.
2. **UI mockup.** With a user interface, `dforge:ui` mocks up each screen in each
   state that matters, approved with the plan.
3. **Build.** The session builds phase by phase under the rules in
   `dforge:using-dforge`, with short checks only. At each session break, or
   when the context passes about half its window, `dforge:handoff` writes a
   note next to the plan and the next fresh session resumes from it.
4. **Verify.** `dforge:verifying` reviews the diff against the plan, runs the
   long gates once, drives every UI flow against its mockup, and reports every
   asked item as done and checked, not verified, or a gap.

The [dforge README](plugins/dforge/README.md) has the details and the notes for
upgrading from 5.x.

## The cockpit

On Claude Code, dagents ships a cockpit: a mod, not a set of skills, so it
costs the model no context. It shows a long session at a glance: context
against its handoff budget, usage limits with forecasts, running shells and
subagents, the dagents run, and the repository. It can post to Discord when a
turn needs you, and its attribution guard keeps AI attribution out of your
commits and pull requests. It opens by itself once the terminal is 144 columns
wide, `/dagents:cockpit` opens it at any width, and **Minimize** folds it into a
two-line band above the prompt.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/cockpit-band-dark.png">
    <img src="docs/images/cockpit-band.png" width="640" alt="The minimized dagents cockpit band in the desktop app: email, billing and Remote Control, slim context, 5h and 7d meters, a running shell and the repo's branch and changes">
  </picture>
</p>

See [dagents' README](plugins/dagents/README.md) for its settings.

dforge has a cockpit of its own, smaller: a pane with cards for
the account, the context against a handoff budget it also tells the model, the
agents with their tokens, the plan in hand with its phases and handoff note,
the verification report and the repository, and a row for what the session
waits for. It only reads, except for an auto run you start, which builds an
approved plan from one fresh session to the next.
`/dforge:cockpit` opens it; [dforge's README](plugins/dforge/README.md#cockpit)
has the cards, the settings and the auto run.

## Upgrading

Releases are versioned per plugin. Once a push to `main` passes validation,
CI bumps each changed plugin (a breaking commit major, a `feat` minor,
anything else patch), commits the bump to `main`, and tags and publishes it
as `<plugin>-v<version>`. Renamed plugins, retired plugins and
re-registering the marketplace are covered in [docs/migration.md](docs/migration.md);
dforge's own notes are in its README under
[Upgrading from 5.x](plugins/dforge/README.md#upgrading-from-5x).

## Contributing

Bug reports and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md)
for the repository layout, conventions and the checks to run, and the
[code of conduct](CODE_OF_CONDUCT.md). Report security issues privately as
described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Darkraise. dforge builds on
[superpowers](https://github.com/obra/superpowers) by Jesse Vincent,
[andrej-karpathy-skills](https://github.com/forrestchang/andrej-karpathy-skills)
and, for its game skills,
[game-development-studio](https://github.com/theisegoria/game-development-studio) by Ben Haire;
their MIT licenses are kept in [plugins/dforge/LICENSES](plugins/dforge/LICENSES).
