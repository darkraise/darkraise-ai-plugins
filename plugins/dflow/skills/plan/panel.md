# The plan panel

Each lens is one reviewer in a fresh context. It reads the plan and the code
the plan names, edits nothing, and records each finding with
`dflow review add --file <plan> --line <n> … --lens <lens>`, quoting the
plan line it cites. A lens reviewer never rules on a finding; the judge does,
and the judge records no finding of its own.

Grade by what breaks: `blocking` when the plan cannot deliver what was asked
as written, `should` for a real gap with a limited effect, `nit` for the rest.

## requirements

Read the `**Asked:**` line against the plan. Each numbered item the owner
asked for is carried into an Acceptance line, and every Acceptance line ends
with `(asked <n>, …)` naming the items it serves. Find an item no line cites,
a citation of an item that does not exist, a line that does not deliver the
item it cites, and anything in Acceptance or the tasks that nobody asked for.

## design

Do the architecture, interfaces and data shapes hold? Read the Design
decisions against the code they change: what fails, which caller breaks,
which state is unhandled, and is there a simpler way that meets the same
Acceptance? A decision with no reason, or a reason the code contradicts, is a
finding.

## feasibility

Do the files, functions, commands and APIs the plan names exist, with the
signatures it assumes? Can each task be built from what the tasks before it
produce? Find a task that needs a later task, a file outside every task's
`Files`, and a step that cannot be done with what the repository holds.

## verification

Can each Acceptance line be checked by the command it names, and does that
command fail while the line is unmet? Are the end-to-end and performance
checks named, each with a time budget, and runnable on CI, or marked
`"ci": false` with a stated reason? Is each test at the lowest level that
fails for the right reason, and is there a test per behaviour and none for
wording, constants or style?

## risk

The risk the plan or a task names: security, data loss, migration or
concurrency. Find the input an attacker or an old client could send, the
data a partial failure leaves behind, the step with no way back, and the
interleaving that loses a write. Each must have a task that handles it and an
Acceptance line that shows it handled.

## ui

Every user-facing state is planned: empty, loading, error, filled, and the
input each state takes. Widths from the narrowest to the widest are covered,
the design source is named, and the plan's `## UI` section matches the `UI`
Acceptance lines.
