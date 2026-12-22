# Plan panel: the lenses

The reviewer reads the plan and the code it names through each lens its
dispatch names, one after another, and edits nothing. Write each finding as:

```
F<n> [Blocker|High|Medium|Low] [<lens>] <plan line or section>: <what is wrong> — <what goes wrong if it ships this way> — evidence: <quote from the plan or the code, with its path>
```

A defect that several lenses see is one finding, under the lens it breaks
most. Report only what you can show. Grade by what it breaks, not by how small
the fix is. End with one line per lens: what you did not check.

## requirements

Is every asked item carried into a phase and an acceptance line, in the
owner's sense of the words? Is an ask of the owner's messages, or of the design this
comes from, missing: no item here, not out of scope with a reason, in no other part?
Is anything planned that no item asks for? Does an acceptance line prove less than
its item asks (a "can open" where the item asks for "can do")? Run the search of
[contract.md](../using-dforge/contract.md) yourself: does "Left from before" tell what
it prints? Is what only waits an item of `deferred.md`?

## design

Do the architecture, interfaces and data shapes hold for every asked item?
What fails first, at what size or input? Follow one failure to its end: who sees
it, and what becomes of the data that is there? Is there a simpler design that meets
the same asks? Are the honest constraints named? What the plan drops or replaces:
does it say what that held, and what holds it now?

## feasibility

Do the files, functions, APIs, tools and accounts the plan names exist and do what
it assumes? What does it rest on that no reading can show, and is that tried first?
Can each phase be built from what the earlier ones leave? Is any phase too large to
finish and check in one go? Add up the files it names, or the parts of them it reads
and changes: over 75 KB on a 1M window, 15 KB on 200k, it has to be split. Does each
phase's `Needs:` name every phase it builds on? Does a phase or a gate delete,
overwrite for good, pay or send something out with no line under `## Approvals`, or
with one that is not the command it will run? Is `## Sessions` the template's line or
a `| Session | Phases |` table, the two forms the cockpit reads?

## verification

Can each acceptance line be checked by the named test, command or flow, and
would that check fail if the item were not met? Does any say "works" with no
way to see it? Are the gates named, each with a time budget, and is there none that
the project's rules or its CI name and the plan leaves out without a word? Does each
phase end with a short check? For UI, does each UI line name the screen state and
data it is checked with?

## risk

The risk the work carries: security (input, secrets, permissions), data
(loss, migration, rollback), money (paid APIs, caps), concurrency. What could
go wrong that a test in the plan would not catch?

## ui

Do the mockups cover every screen and every state (empty, loading, error, full,
worst-case data) the asked items need, each with its sizes and themes? Can the
platform draw them? Is each interaction written, keyboard included? Can each UI
acceptance line be driven in the running app? Does each phase that changes a screen
end with a look at it, or, where that takes minutes, one phase before Verify?

## The judge

You rule on the findings above; you raise none of your own, but on what was changed
in the plan after the reviewer read it. For each, read the plan line and the code it
cites and try to refute it. Rule `confirmed` when it holds (say if the severity
should change) or `refuted` with the reason when you can show it is wrong. When you
cannot tell, confirm. Merge duplicates: refute the later one as a duplicate. Reply
one line per finding: `F<n> confirmed|refuted — <reason>`. End with the
lenses that need a further round, each with why (the review missed what the plan
risks there), or "none".
