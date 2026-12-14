# Export orders to CSV handoff 2 — 2026-12-12

- Commit each phase; ask before changing an acceptance line.

## Where things are

- Repository shop, branch feat/export-csv, head 3f2a1c9, pushed.
- The plan: docs/plans/2026-12-10-export-csv.md; phases 1-2 done; next is phase 3.

## Commands

npm test

## Done and checked

- Phase 1: the query test passes (`npm test -- query`).
- Phase 2: the columns test passes (`npm test -- columns`).

## Not verified

- Excel on macOS opens the file: no Mac here; open it in Excel for Mac.

## Gaps against the ask

- Asked 6: exports over 1M rows are not streamed yet; phase 3 closes it.

## Gotchas

- None

## Next

1. Phase 3: write the streaming writer test
2. Then the writer itself.
