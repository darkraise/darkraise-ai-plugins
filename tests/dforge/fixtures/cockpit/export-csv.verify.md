# Verification: Export orders to CSV

**Plan:** docs/plans/2026-12-10-export-csv.md · **Head:** 9b1e2d0 · **Date:** 2026-12-14

## Asked items

| # | Asked | Result | Evidence or what is missing |
|---|---|---|---|
| 1 | Export the filtered orders to CSV | done and checked | test `export filters` passes |
| 2 | Keep the column order of the table | done and checked | test `columns order` passes |
| 3 | Dates sort as text | done and checked | test `iso dates` passes |
| 4 | A download button on the orders page | done and checked | screenshot `orders.png` matches the mockup |
| 5 | Excel opens the file | not verified | no Excel here; owner: open `sample.csv` in Excel |
| 6 | Exports of over 1M rows | gap | the writer streams, the download does not; closing it: stream the response |

## Gates

| Gate | Command | Result | Time |
|---|---|---|---|
| Unit | `npm test` | pass | 41 s |
| E2E | `npm run e2e` | pass (also at base: yes) | 180 s |
| Lint | `npm run lint` | pass | 12 s |

## Review

Two reviewers and a judge; 2 confirmed and fixed.
