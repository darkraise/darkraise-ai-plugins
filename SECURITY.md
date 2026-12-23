# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem. Report it privately
through GitHub: open the repository's **Security** tab and choose **Report a
vulnerability**. Include the plugin and version, what an attacker can do, and
the steps to reproduce it.

You can expect an acknowledgement within a week. Fixes are released as a new
plugin version, and the advisory credits the reporter unless asked otherwise.

## Supported versions

Only the latest release of each plugin receives security fixes.

## Scope

These plugins run on your machine with your permissions, so the following are in
scope:

- Hooks and scripts that run shell commands, read or write files, or call a
  network service (for example the Discord webhook, the darkmem sync and the
  Codex and agy review runners).
- The attribution guard and the redactor that filters notification excerpts.
- Storage of credentials and tokens: the Discord webhook URL, and the darkmem API
  key, which is read from an environment variable and should never be written to
  disk by a plugin.
- The marketplace catalogs and plugin manifests.

Problems in Claude Code, Codex, Discord or darkmem themselves belong with their
maintainers.

## What dforge does by itself

dforge's skills are words to a model. On Claude Code its cockpit also acts, with
your rights and in your permission mode:

- In an auto run you started it clears the conversation and starts the next
  session; for a plan you send to a worktree it starts a background session. Into
  a session that has waited for 50 minutes it sends a short prompt of its own.
- After a run's report it lands the plan's branch as the plan says: a merge into
  the default branch on this machine, or a push of that branch with a pull
  request. It never pushes the default branch, and sends nothing to a service of
  its own.
- It stops commands that a finished session left running. On your press it
  removes a landed worktree, its background sessions and its branch.
- It holds a few rules itself. While a judge reads, the session's editing tools
  are refused. In a run it refuses a step of the plan's Approvals that you rejected,
  that is used up or that is typed otherwise; `git push`, `gh pr create`,
  `gh pr merge`, `gh release create` and `npm publish` where the Approvals do not name
  them; and a question dialog while nobody is at the prompt. It knows a command by its
  text alone.

A heavy check runs through `hooks/heavy.mjs`, a program that a session starts: it
runs the one command it is given, and ends that with what it started when its time
is over, when it is stopped, or when the shell it came from is gone. A program whose
own parent has ended by then may go on.

Every other rule, such as to delete or pay for nothing you did not approve, is
words: under `bypassPermissions`, and in Codex with approvals off, nothing else
stands behind it.

dforge 5 could save API keys in `~/.dforge/api-keys.json`, and read others from
`DFORGE_*_API_KEY` in your shell profile. dforge 6 uses neither: delete both, and
revoke the keys you no longer use.
