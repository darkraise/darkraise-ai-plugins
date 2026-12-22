---
name: debugging
description: Use when a test fails, a bug is reported or something behaves unexpectedly - finds the root cause with evidence before changing code, then fixes it test-first.
---

# Debugging

Find the cause before you change anything. A fix without a cause is a guess,
and guesses stack.

1. **Reproduce.** Get the failure to happen on demand: the exact command,
   input and output. If you cannot reproduce it, gather more evidence (logs,
   the failing environment) before going further. A picture that is wrong in a
   game: dforge:game-visual-debugging.
2. **Read the evidence.** Read the whole error and the stack trace. Read the
   code on the failing path, not only the line it points at. Of a secret say
   whether it is set, never its value: not in a command's output, not in
   `evidence/`.
3. **Find what changed.** `git log` and `git diff` against the last good state;
   compare with a working example of the same thing in the codebase.
4. **One hypothesis at a time.** State it ("X fails because Y"), predict what a
   check would show, run the smallest check that tells, and on its result keep
   or drop the hypothesis, its change with it. Take that back by hand, never by
   `git stash`, `checkout`, `restore` or `reset`: they take whatever else is not
   committed along. Change one thing at a time.
5. **Trace to the source.** When bad data shows up deep in a call chain, follow
   it back up to where it was first wrong, and fix it there.
6. **Fix test-first.** Write a test that fails for the cause you found, see it
   fail, make the smallest fix, see it pass, then run the tests around it.

Stop and rethink when:

- three fixes in a row have not worked: the model of the problem is wrong, go
  back to step 2; after three more, say what you tried and ask;
- the fix needs changing a design decision the plan made: that is the owner's;
- you are about to add a sleep, a retry or a special case for the failing
  input, or to loosen a test, skip it or give it more time.

Report the cause, the evidence that showed it and the fix, in that order.
