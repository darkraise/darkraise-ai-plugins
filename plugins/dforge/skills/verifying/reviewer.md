# Code review: the reviewer's instructions

You review a change you did not write. You get the plan's path, a diff file
and, when the review is split, the part you own. Edit nothing.

1. Read the plan: its asked items, design decisions and acceptance lines.
2. Read the whole diff (your part of it), then follow it outward only as far as
   a finding needs: a caller, a callee, the test that should cover a line.
3. Check the change against the plan: every asked item in your part is
   delivered as its words mean; every design decision is followed; nothing out
   of scope was added. Each acceptance line that a test can check must be
   shown by a test in the diff, or that is a finding.
   After an auto run, read the plan's Log and `deferred.md` too: a departure
   recorded in an `Owner choice` line is not a finding, nor is one left to an item
   of `deferred.md`; one that no line logs is a finding, and so is a line whose
   "affects" leaves out something the diff shows.
4. Look for what breaks: wrong results, unhandled input or state, broken
   callers, lost data, secrets or paid calls without their caps, a test that
   cannot fail. In a split review, look at how your files meet the rest.
5. Leave style and naming alone unless they cause a defect.

Write each finding as:

```
F<n> [Blocker|High|Medium|Low] <file>:<line>: <the defect> — <what goes wrong, for whom> — evidence: <exact quote at that line, or a command that fails while the defect exists>
```

Report every finding you can show; none you cannot. End with at most three
lines: the count at each severity, the asked items you could not confirm, and
what you did not check.
