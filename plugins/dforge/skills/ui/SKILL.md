---
name: ui
description: Use when planned work has a user interface - makes mockups of every screen in every state before the build, gets them approved with the plan, and names how the finished UI will be driven and compared against them.
---

# UI

A UI is verified against something the owner approved, not against how it
happened to come out. The mockups are that reference.

## 1. Find out how the app is driven

Before mockups, settle how Verify will drive the finished app without a person:
the project's UI test runner, a browser it can automate, or a capture hook (an
environment variable that opens a screen, sets its data and saves a
screenshot, as a desktop app can add in a few lines). Read the platform guide
in [platforms/](references/platforms/). If there is no way yet, the plan's
first phase adds one; say so in the plan.

## 2. Make the mockups

One mockup per screen, in each state the asked items touch. Walk
[state-catalogue.md](references/state-catalogue.md) for every screen: empty,
loading, error, a few items, the worst-case data (longest text, most items,
largest numbers, missing images). Walk
[interaction-rules.md](references/interaction-rules.md) for every control:
pointer, keyboard, focus, what happens on success and on failure.

Make them in the cheapest form that shows the layout honestly:

- an HTML page (one file per screen, states side by side), or
- images (generated or drawn), or
- for a change to an existing screen, a screenshot of today's screen with the
  change marked.

Beside each mockup, write its interactions as short numbered lines (`UX-1:
Escape closes the dialog and returns focus to the button that opened it`) and
the dataset it shows. Keep them in the plans folder next to the plan, and list
them under the plan's `## UI` heading.

## 3. Carry them into the plan

- Each asked item with a UI gets an acceptance line marked `UI` that names the
  flow, the screen state and the data it is checked with.
- Each phase that changes a screen names the mockup it builds, and ends with a
  screenshot of that screen through the drive method from step 1.

The owner approves the mockups with the plan, in the same approval.

## 4. In Verify

dforge:verifying drives every UI acceptance line in the running app, at the
sizes and with the data the mockups name, saves a screenshot of each state,
and compares it with the mockup: layout, content, every state present, every
interaction doing what its line says. A difference is a finding, or, when the
built version is better, a note for the owner to accept.

## Red flags

- A mockup with only the happy state.
- Interactions left to "the usual behaviour".
- A UI line that can only be checked by the owner clicking around, when a
  capture hook would take an afternoon to add.
