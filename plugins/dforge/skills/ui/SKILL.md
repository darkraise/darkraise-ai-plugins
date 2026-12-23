---
name: ui
description: Use when planned work has a user interface, or the owner asks to see a mockup, picture or proposal (in the answer, as `![name](absolute path, with /)`) - every screen and state drawn, approved, held against the UI.
---

# UI

A UI is verified against something the owner approved, not against how it
happened to come out. The mockups are that reference.

## 1. Find out how the app is driven

First read the `## UI` part of the project's newest reports
(`docs/dforge/work/*/verify.md`): how the app was driven, at which sizes, and what its
platform cut off.

Before mockups, settle how Verify will drive the finished app without a person:
the project's UI test runner, a browser it can automate, or a capture hook (an
environment variable that opens a screen, sets its data and saves a
screenshot, as a desktop app can add in a few lines). Read the platform guide
in [platforms/](references/platforms/), and try the way once. If there is no way yet,
the plan's first phase adds one; say so in the plan.

## 2. Make the mockups

One mockup per screen, in each state the asked items touch. Walk
[state-catalogue.md](references/state-catalogue.md) for every screen: empty,
loading, error, a few items, the worst-case data (longest text, most items,
largest numbers, missing images). Walk
[interaction-rules.md](references/interaction-rules.md) for every control:
pointer, keyboard, focus, what happens on success and on failure.

Where the look itself is open, first draw one screen in two or three ways and let the
owner pick. Else draw with the project's own components, colours and words, and mark
what is new to it. Make them in the cheapest form that shows the layout honestly:

- an HTML page (one file per screen, states side by side), or
- images (generated or drawn), or
- for a change to an existing screen, a screenshot of today's screen with the
  change marked.

Beside each mockup, write its interactions as short numbered lines (`UX-1:
Escape closes the dialog and returns focus to the button that opened it`), the
dataset it shows, and the sizes and themes it has to hold at: what no mockup names
nobody proves. Keep them in `mockups/` beside the plan, and list them under the
plan's `## UI` heading.

## 3. Carry them into the plan

- Each asked item with a UI gets an acceptance line marked `UI` that names the
  flow, the screen state and the data it is checked with. That is a copy or a
  temporary folder; where it has to be the owner's own, the line says what the drive
  leaves there.
- Each phase that changes a screen names the mockup it builds, and ends with a
  screenshot of that screen through the drive method from step 1.
- The platform guide's automated checks are a gate of the plan.

The owner approves the mockups with the plan, in the same approval: that message
shows them or names their path, to be opened before the yes. Verify then drives each
`UI` line in the running app, and holds a picture of each state against its mockup.

## What the owner asks to see

A proposal, a mockup or a screenshot that they ask for stands in the message itself,
not as a path alone: text whole, a picture (of an HTML page a screenshot) on a line of
its own as `![<what it shows>](<its absolute path, in forward slashes>)`, the path
between `<` and `>` when it holds a space. Codex draws that in its app and in a terminal
that can; one drawn anew gets a new file name, for the app may show the old one again.
Where the host has a tool that sends the owner a file, take that. The path and a
sentence on what the picture shows stand under it: a terminal that draws none has those
alone.

## Red flags

- A mockup with only the happy state.
- Interactions left to "the usual behaviour".
- A UI line that can only be checked by the owner clicking around, when a
  capture hook would take an afternoon to add.
