# Built in the background

On `Background` (§5) a background session builds the plan in its own worktree,
as an auto run to the report; after the report it lands the branch as the plan's
`**Lands by:**` line says. The cockpit starts it when the turn that made the
worktree ends, and tells you what to say; this session starts nothing.

In the dialog `Background` has the description that the cockpit's line under
dforge:planning gives, word for word: any other is sent back.

1. **A part waits for its parents.** A design's part starts only when every part it
   `Depends on` has its report. Its report is its `verify.md` in its live folder:
   the worktree its main-checkout copy names in `**Worktree:**` while it has one,
   else the main checkout. A part that waits gets no worktree; say which part it
   waits for and where its report will be, and end there.
2. **The worktree.** Take [worktree.md](worktree.md)'s "Make it", steps 1-4, as
   for `New worktree`.
3. **The message.** End that turn with one line that the worktree is made. The
   message comes after the cockpit's words: say that the plan is built in the
   background, then:
   - the profile, when the cockpit names one: the lines start that profile's
     `claude`; a plain `claude` may start another, and the run with it:
     `claude agents`, `claude attach` and `claude stop` too need that profile,
     set as the lines set it;
   - watch it with `claude agents`, or `claude agents --json --cwd '<the main
     checkout>'`;
   - answer it, or go on after a stop with `a`, in `claude attach <its id>`;
     there too the owner sees why one sits idle with no run;
   - it stays until `claude stop <its id>`, or the cockpit's Remove of its
     worktree once the plan has landed, which stops it first;
   - the runs share one account's limits;
   - in `manual` it waits at each prompt until answered in `claude attach`:
     say so, and that the mode in the line may be changed;
   - for a design's part, each roadmap part with no plan whose `Depends on`
     parts all have reports, read as step 1 says, as `Plan <the design's path>
     part <n> with dforge:planning.`
4. **The cockpit's line, last.** Only when its words give it: alone in backticks,
   the last line of the message; with a profile its two lines, bash, then
   PowerShell, each alone, the last two.

Nothing more is asked: the background session asks nothing, defers what only the
owner can settle, and stops only for what dforge:handoff's auto-run.md says.
