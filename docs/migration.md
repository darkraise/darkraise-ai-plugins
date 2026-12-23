# Migration

Notes for moving to the current plugin names and for re-registering the
marketplace.

dforge 6 began again with skills and agents only: plan, UI mockup, build rules
and verify (see [Upgrading from 5.x](../plugins/dforge/README.md#upgrading-from-5x)).
It has no migrate skill and no `dforge-config`; its cockpit, since 6.1, is a new one
with settings of its own. The older-layout steps below that name `/dforge:migrate`,
the cockpit or `dforge-config` describe dforge 5.x and earlier; dagents, dforge 4.17.1
renamed, carries them under its own names (`/dagents:migrate`, its cockpit and
`dagents-config`).

## Re-registering the marketplace

Refresh an existing root marketplace registration before installing renamed
plugins. A source pinned to an old commit must explicitly move to the revised
release. If adding the renamed URL conflicts with the existing `darkraise`
registration, record the installed plugin IDs and scopes, remove the old
registration, add the new root, and reinstall the selected supported plugins.
Preserve plugin data when uninstalling; do not assume that removing a
marketplace keeps its installations.

## dflow is retired

dflow has left the catalog. Once your copy of the marketplace is up to date,
Claude Code drops the enabled `dflow@darkraise` from your settings and loads the
plugin no longer. It may do so without a message, and enabling the plugin again
has no effect. The installed copy stays, and `claude plugin list` shows it as
disabled. Remove it with `claude plugin uninstall dflow@darkraise`, with
`--scope project` or `--scope local` for a copy installed there. Until you do,
dagents 1.11.0 and older may stand down beside it; a newer dagents does not.

dforge takes its place for planning, building and verifying:
`/plugin install dforge@darkraise`. A project's `.dflow/` folder and its records
under `docs/dflow/` are left alone; delete them by hand when you no longer need
them. The last version, 2.0.0, stays at the tag `dflow-v2.0.0`.

## dforge 4.x to dagents

dforge 4.17.1 updates to dforge 5.0.0, which drops the 4.x agent workflow
(implementer agents, subagent mode, external executors). That workflow
continues as the dagents plugin. To keep it in a project:

1. Install dagents: `/plugin install dagents@darkraise`.
2. Disable dforge in the project:
   `claude plugin disable dforge@darkraise --scope local`. Only one of the two
   may be enabled per project: with both, the workflow guard stands dagents
   down.
3. Run `/dagents:migrate`. It moves `docs/dforge/` and `.dforge/` to
   `docs/dagents/` and `.dagents/`, and the home record to `~/.dagents/`. It
   copies darkmem's `dforge/` documents and workstreams to `dagents/` and
   deletes nothing there; it prints the darkmem tool calls (they need an
   admin-scoped key) that delete the `dforge/` copies once no dforge checkout
   maps the project.

## From the previous public catalog

The catalog's previous public release listed `dr-superpowers`, `dr-cockpit`,
`dcc-darkraise-ui`, `dcc-darkraise-win32ui` and `dr-status`. The first four
are replaced; `dr-status` kept its name until it was retired (see
[Retired plugins](#retired-plugins)).

| Installed | Install instead |
|---|---|
| `dr-superpowers`, `dr-cockpit` | `dforge` |
| `dcc-darkraise-ui` | `darkraise-ui` |
| `dcc-darkraise-win32ui` | `darkraise-win32ui` |

1. Refresh the marketplace registration (see above), so the new names are
   listed.
2. Install `dforge` and start one session before you uninstall the old
   plugins: that first session imports `dr-cockpit`'s options and its Discord
   webhook and mention, once. Then uninstall both:

       /plugin install dforge@darkraise
       /plugin uninstall dr-superpowers@darkraise
       /plugin uninstall dr-cockpit@darkraise

   On Codex: `codex plugin add dforge@darkraise`, then
   `codex plugin remove dr-superpowers@darkraise`.
3. In each repository that used `dr-superpowers`, run `/dforge:migrate` (on
   Codex, ask for the `dforge:migrate` skill). It moves the old directories
   and the home to their dforge names in one step.
4. Rename any `DR_SUPERPOWERS_*` variable a shell profile sets to its
   `DFORGE_*` name. The document-store and progress-source variables have
   none: set `documentStore` and `progressSource` with `dforge-config`.
5. Install `darkraise-ui` and `darkraise-win32ui` in place of the `dcc-`
   plugins, which have the same skills, then uninstall the old ones.

The dr-forge releases described next never reached the public catalog; skip
them.

## Replaced plugins

Disable the old Claude `dcc-superpower-companions` plugin before enabling
`dforge`, so its hooks do not run twice. The old `dcc-statusline` plugin has no
replacement; see [Retired plugins](#retired-plugins).

`dr-forge` 2.0.0 replaces `dr-superpowers` and `dr-cockpit`: install it, start
one session so it imports their settings, then uninstall both (see
[Migrating from dr-superpowers and dr-cockpit](../plugins/dagents/README.md#migrating-from-dr-superpowers-and-dr-cockpit)).
`dr-forge` 3.0.0 then renames the pre-3.0 repository directories and the home
with `forge-migrate` (see
[Migrating to 3.0](../plugins/dagents/README.md#migrating-to-30)).

`dforge` 4.0.0 replaces `dr-forge`: install `dforge@darkraise`, uninstall
`dr-forge@darkraise`, and run `/dforge:migrate` in each repository. It takes a
dr-superpowers repository straight to 4.0 as well (see
[Migrating to 4.0](../plugins/dagents/README.md#migrating-to-40)).

`darkraise-ui` and `darkraise-win32ui` 0.3.0 replace `dcc-darkraise-ui` and
`dcc-darkraise-win32ui`, with the same skills: install the new names, then
uninstall the old ones.

## Retired plugins

For dflow, see [dflow is retired](#dflow-is-retired).

`dr-status` is retired and no longer in the catalog. Its status line runs from
the copy it installed (by default `~/.claude/dcc-statusline/`), so it keeps
working after you uninstall the plugin, but it gets no further updates. To
remove it, run `/dr-status:dr-status uninstall` (add `--all` for every
account) while the plugin is still installed, then uninstall
`dr-status@darkraise`. That removes only the `statusLine` key it registered;
the copied scripts, `~/.claude/dcc-statusline.json` and
`~/.claude/dcc-statusline-installations.json` stay until you delete them.

Telegram notification support is retired. Uninstall `dcc-telegram-notify` from
existing clients yourself; removing its catalog entry does not remove cached
installations. Likewise uninstall an old statusline installation from Codex.
Repository changes do not delete Telegram configuration, erase tokens or revoke
the bot token. Those remain separate actions for you to take.
