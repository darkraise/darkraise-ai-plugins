---
name: using-dforge
description: Use when starting any conversation - establishes how to find and use skills, requiring skill invocation before ANY response including clarifying questions
---

<SUBAGENT-STOP>
If you were dispatched as a subagent to execute a specific task, ignore this skill.
</SUBAGENT-STOP>

## The Rule

Invoke applicable skills before responding or acting, including questions and exploration. Announce "Using [skill] to [purpose]"; track checklist items. Brainstorm before plan mode.

## Routing

| When | Skill |
|---|---|
| A new product from scratch | dforge:planning-a-product |
| Building or changing behaviour | dforge:brainstorming |
| Anything a user sees or does | dforge:ui-ux |
| A bug, failing test or surprise | dforge:systematic-debugging |
| An approach decision is open | dforge:selecting-approaches |
| A spec is approved | dforge:writing-plans |
| Executing a plan | dforge:executing-plans |
| Writing code | dforge:test-driven-development |
| Isolating work | dforge:using-git-worktrees |
| Before claiming done | dforge:verification-before-completion |
| Asking for or receiving review | dforge:requesting-code-review, dforge:receiving-code-review |
| Work complete | dforge:finishing-a-development-branch |
| Stopping mid-work, or picking it up | dforge:handoff, dforge:resume-execution |
| Writing a skill | dforge:writing-skills |
| Where the work stands, what to do next | dforge:project-status |
| A phase or milestone done | dforge:closing-a-milestone |
| Before the final review or merge, when `gates.md` exists | dforge:running-gates |
| Session notes have accumulated | dforge:distilling-docs |
| Slow or heavy tests | dforge:test-simplifier |
| A repository or home on an older layout | dforge:migrate |
| Something in the workspace is broken, or the pane warns | dforge:doctor |

## Principles

- **Think before coding.** State assumptions. During execution, rule and log choices within existing authorization; ask when a required user decision remains.
- **Simplicity.** Write the least code needed; avoid speculative abstraction.
- **Scope.** Change only what the task needs; report adjacent problems.
- **Verify.** Define success checks first; run them before claiming done.
- **Questions name the agent.** In questions, use "Claude" (else the host's name) for "I/me/my"; "you" means the human. Other prose keeps first person.

## Seats

Native: [native-host.md](../../reference/native-host.md) seats, isolated, no `subagent_type`. Claude only: every dispatch names a seat: a `dforge:` agent or a typed built-in (`Explore`); `general-purpose` takes an explicit `model`. No forks. Read-only checks go to `dforge:judge-sonnet-high`, or `dforge:judge-opus` across several files. First run `scripts/seat-floor --kind read-only <seat>` and dispatch its `seat=`.

## Process Depth

Take the lightest path that fits. Write a spec and a plan only when a trigger holds: a new project or subsystem; an interface that something outside its own files depends on changes; the files touched cannot be enumerated after exploring; a load-bearing approach question is open; irreducible risk (security, data loss, migration, concurrency); behaviour too intricate for a chat design; or your human partner asked for a spec. State the choice in one line before acting, `Process: <spike|bounded|architectural> — <trigger | no trigger>`, and still get approval (under `autoRun=on`, the spec review). Native: its startup. Architectural: `Process: architectural, depth <d> — <triggers>`, `<d>` from `scripts/depth-route --spec-triggers`. Every plan executes inline: the session implements every task, heavy tasks included.

With the darkmem MCP, prefer its `code_search` over Explore subagents.

## Session Budget

- Run scripts as `bash <plugin-root>/scripts/<name>` inside the project worktree; relative plans resolve there. Plugin root is printed below (native: parent of `skills/`).
- Finish the plan; budgets guard against auto-compaction. `task-brief`, `review-package` and `context-size` print the budget: `ok` means continue; `handoff` means finish the current task, then use dforge:handoff. See [session-budget.md](../../reference/session-budget.md).
- Resuming: run `scripts/repo-audit`; use dforge:resume-execution for a plan with a ledger.
- After compaction, trust the snapshot, ledger and `git log` over the summary.
- `<state>`, `<docs>`, `<ledger dir>` and `<handoff>` in these skills: `bash <plugin-root>/scripts/dforge-path state|docs [RELATIVE]|ledger <plan>|handoff <next-step mode arguments>` prints each in the checkout it runs in, or in the darkmem mirror where `documentStore` or `progressSource` keeps it ([project-state.md](../../reference/project-state.md)).

## Platform and Precedence

- Native: [required questions wait for answers](../../reference/native-host.md#questions); no Stop hook: run `scripts/next-step` wherever a skill ends on its block.
- Codex: follow [startup](../../reference/codex-startup.md). First run `node <plugin-root>/scripts/workflow-guard.mjs --host codex --self dforge`; on exit 3 show its output and stop. Then read `<plugin-root>/skills/using-dforge/references/codex-tools.md`.
- Antigravity (`invoke_subagent`): follow [startup](../../reference/antigravity-startup.md); read `<plugin-root>/skills/using-dforge/references/antigravity-tools.md`.
- No todo tool? Use the ledger or a checklist.
- User instructions (CLAUDE.md, AGENTS.md, direct requests, fast mode) outrank skills, which outrank defaults.
