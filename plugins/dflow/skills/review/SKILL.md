---
name: review
description: Use when every task of a dflow plan is done and before it ships - sizes the review to the diff, gets an independent review whose findings carry reproducible evidence, and fixes only what reproduces.
---

# Review

## 1. Build the pack

```
dflow review pack
```

It prints the tier, the mechanical facts and the pack's path. Act on the facts first:

- A weakened test, files outside the plan, an Acceptance line changed without the owner: fix it, or log the reason.

## 2. Run the tier it names

- **Tier 0.** Read the diff yourself against every acceptance line and design decision. Record anything wrong with `dflow review add`.
- **Tier 1.** Dispatch one `dflow:reviewer` (model opus; effort medium, or high when the plan has a risk). Its whole prompt: `Review pack: <path>`.
- **Tier 2.** Run the workflow script `${CLAUDE_PLUGIN_ROOT}/workflows/deep-review.js` with the Workflow tool, `args: { "pack": "<path>" }`. Invoking this skill is the owner's request for it. Without the Workflow tool, dispatch two reviewers in one message (one told to look at correctness and plan conformance, one at the plan's risk), then a third to refute their findings with `dflow review judge`.

- **Parts.** A pack over `review.maxLines` lists its parts. Run the workflow with `args: { "pack": "<path>", "parts": <the parts of dflow review pack --json>, "risk": <its risk> }`: one correctness reviewer per part, one risk reviewer per part when a risk is set, one verifier. Then `dflow review record --part <n>` for each part in its `reviewedParts`; `--tier 2` refuses until every part has one.

A pack that names carried plans covers them too: their files from the oldest base. Review them as part of this change.

The reviewer writes findings to disk. Do not ask it to repeat them in its reply. If the workflow returns `complete: false`, a lens or the verifier did not run: run it again before recording the review.

## 3. Prove and fix

```
dflow review verify
```

It checks quote evidence itself and lists each evidence command without running it, because a reviewer wrote them. Read each command, run it from the repository root with Bash, and record its exit status: `dflow review check <id> --exit <status>`. A command that would change or send anything outside the repository is not evidence: resolve that finding as declined and say why.

- `reproduced`: the defect is shown. Fix it here, in this session, and commit with a normal `fix(<scope>): …` commit.
- `unproven`: the evidence did not show a defect. Do not fix blind; report it.
- `could not run` (exit 126 or 127): the command is broken, not the code. Report it; resolve the finding by hand.
- A finding you disagree with: `dflow review resolve <id> declined "<technical reason>"`. The owner sees every declined finding at ship.

After the fixes, run each command again and record its status with `dflow review check`: a command finding closes itself once its command passes. A quote finding is closed by hand once you have checked the line: `dflow review resolve <id> fixed`.

A fix to a `blocking` finding gets one re-check: send the same reviewer the fix commit's range and ask only whether that finding is closed.

## 4. Record and report

```
dflow review record --tier <N>
```

Tell the owner every finding at every severity (`dflow review list --all`), graded by what it breaks, with what you fixed, declined or left unproven. Then do what the `Next:` line of `dflow review record` says. By default that is to end your turn: shipping closes the plan, and the owner decides when. Only a repository that sets `autoShip` sends you on to the dflow:ship skill.
