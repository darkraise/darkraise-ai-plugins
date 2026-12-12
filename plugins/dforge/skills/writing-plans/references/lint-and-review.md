## Lint and Review

1. **Lint.** Run `scripts/plan-lint PLAN_FILE`
   (see using-dforge §Session Budget) until it reports `0 errors`.
   Fix each WARN, or
   explain it in one line of the plan's Assumptions. The checker covers the
   header sections, the task headings and index, the Execution line,
   placeholders, and every task's assignment lines.
   Then run `scripts/depth-route PLAN_FILE` and say its line aloud
   (`depth=<d> spec=<d> tasks=<d> reason=<items>`). The depth sizes the review
   below and the handoff after it; `review-route` reads the same depth, so
   never pick it by hand.
2. **Review.** Write the lint output to the plan's workspace:
   `scripts/plan-lint PLAN_FILE > <workspace>/plan-lint.txt`, where
   `<workspace>` is the directory `scripts/sdd-workspace PLAN_FILE` prints.
   Before each round `<r>`, copy the plan to `<workspace>/plan-round-<r>.md`,
   then run each reviewer gate, `scripts/agy-gate` and `scripts/codex-gate`
   (say a line aloud when it ends `source=probe`), then
   `scripts/review-route PLAN_FILE --plan-round <r>`, and review with the
   seat it prints, using
   [plan-reviewer-prompt.md](plan-reviewer-prompt.md). A gate
   keeps an off answer for the session, so add `--refresh` when a reviewer may
   have come back since then, such as after a login. Every seat
   scores executability, coherence, coverage and assumptions (1-20) against
   [plan-review.md](../../../criteria/plan-review.md) and lists findings. On
   exit 2, review with the seat
   `scripts/seat-floor --kind plan-round dforge:judge-opus` names (on a
   native plan, a native judge at the host's judge floor or above) and say why,
   quoting its message; on its `skip` line no Claude round runs, as for
   `primary=skip` below.
   - **`primary=native:<seat>`** (every round of a native plan: a
     `<model>/<effort>` pair on Codex, an `<agent>/<tier>` on Antigravity).
     Dispatch a native judge at that seat or above
     ([native-host.md](../../../reference/native-host.md)): the full-plan
     template in round 1, the Later rounds template after it, each with
     `[REPORT_FILE]` set to `<workspace>/plan-review-round-<r>-report.md`. No
     external CLI round runs.
   - **`primary=panel:plan`** (round 1). Write the prompt its Round 1 on
     external reviewers section describes to `<workspace>/plan-review-prompt.md`,
     then run, as a background Bash call with `timeout` 5590000 ms (the panel's
     bound is longer than a foreground call's ten-minute cap, and a background
     call's limit defaults to 30 minutes):

     ```bash
     bash <plugin-root>/scripts/run-review-panel --kind plan --tier heavy --cwd <repository-root> \
       --out-dir <workspace>/plan-review-round-1-panel --prompt <workspace>/plan-review-prompt.md
     ```

     Read its status lines
     ([external-review.md](../../../reference/external-review.md) §The panel).
     Each `OK` or `FALLBACK` line is a review: read its four scores and
     `findings` from `<out-dir>/<id>.json`, and read every list. On
     `FALLBACK`, say the substitution aloud with the runner's reason. With two
     score sets, the lowest score per criterion decides step 3's gate. With
     `lists=0` no reviewer produced a review: dispatch the printed `fallback`
     (`dforge:judge-opus`) with the full-plan template and
     `[REPORT_FILE]` set to `<workspace>/plan-review-round-1-report.md`, and
     say why with each reviewer's reason. Never run the panel twice in one
     round.
   - **`reason=reviewers-off`** (round 1 while no gate has opened its review
     surface). No panel runs. The `primary` is `dforge:judge-opus`.
     Dispatch it with the full-plan template and
     `[REPORT_FILE]` set to `<workspace>/plan-review-round-1-report.md`, and say
     `reviewers off — <reasons>`, quoting each gate line's `reason`
     (`untrusted` when it printed `usable=true`).
   - **`primary=skip`, or `fallback=skip` when no external reviewer returned
     a list** (the line ends `floor=<family>`: the Claude seat is below the
     session's model). The round is recorded, not dispatched. Dispatch no
     judge, state the line
     `scripts/seat-floor --kind plan-round dforge:judge-opus` prints,
     `Review skipped: plan-round — …`, and in step 4 write the plan's review
     record as
     `**Plan review:** <YYYY-MM-DD> — skipped (below the session's model, <family>)`.
     An external reviewer's list is the round's review as usual.
   - **`primary=dforge:judge-opus`** (every later round). Write
     `diff -u <workspace>/plan-round-<r-1>.md PLAN_FILE > <workspace>/plan-delta-<r>.diff`,
     dispatch the seat with the Later rounds template, passing that file and
     the previous round's findings file, with
     `[REPORT_FILE]` set to `<workspace>/plan-review-round-<r>-report.md`.

   The seat writes its report to that file and replies in at most 10 lines.
   Read the report's `## Verdict` section and its Critical and Important
   findings; the reply carries only the scores, the finding counts and the
   report path, never the findings themselves.
3. **Fix and repeat.** Fix every Critical and Important finding and re-lint;
   Minor findings are advisory. Run the next round only when a round returned
   a Critical finding or any score of 8 or below, and only while the round is
   below the `cap=` that `review-route` printed.
   On a Claude plan the cap is 2 whatever the task totals: round 2 is the
   delta round, and there is no third. Only the plan's depth lowers it: 1 at
   light and standard, so round 1 is the only round. On a
   native plan the cap follows the highest raw task total, not the weighted
   routing score, at every depth: 1 when it is 3 or less, 2 for 4 or 5, 3 for
   6. At the cap a native plan's Critical finding
   earns exactly one more delta round (`reason=cap-critical`), scoped to its
   fix, which earns no other; a Claude plan has no such round. A delta round
   replaces a fresh full review. Any Critical finding still open after the
   last round, and any score of 8 or below at the cap, go to your human partner
   (in an auto run, onto the pending list). A borderline score (9-13) gets
   a one-line decision in the plan's Assumptions.
4. **Record.** Only now, add the header line
   `**Plan review:** <YYYY-MM-DD> — <seat> — executability e / coherence c / coverage v / assumptions a (round r)`
   as the last line of the header, directly above `## Global Constraints`.
   `<seat>` is the seat that ran the last round: every reviewer that returned
   a list, `<id> <model> / <effort>` from its status line joined with ` + `,
   or the judge agent. The header template deliberately omits it, so `plan-lint` warns
   until the review has run.
