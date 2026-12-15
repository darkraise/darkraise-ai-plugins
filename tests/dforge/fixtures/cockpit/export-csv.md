# Export orders to CSV

**Asked:** 1. Export the filtered orders to CSV. 2. Keep the column order of the table. 3. Dates sort as text. 4. A download button on the orders page. 5. Excel opens the file. 6. Exports of over 1M rows.
**Panel:** requirements, design, feasibility, verification, ui; judge opus; 3 confirmed and fixed, 1 refuted
**Approved:** 2026-12-10

## What reading the code found

- The orders query already filters on the server.

## Phases

### Phase 1: Parse the order query (done)
Delivers: asked 1 · Changes: `src/orders/query.ts`
- Check: `npm test -- query`

### Phase 2: Column mapping (done)
Delivers: asked 2, 3 · Changes: `src/export/columns.ts`
- Check: `npm test -- columns`

### Phase 3: Streaming writer
Delivers: asked 6 · Changes: `src/export/writer.ts`
- Check: `npm test -- writer`

### Phase 4: Download button
Delivers: asked 4, 5 · Changes: `src/pages/orders.tsx`
- Check: screenshot of the orders page

## Sessions

Session 1: phases 1-2 · Session 2: phases 3-4 · Session 3: Verify — each ends with a handoff note

## Acceptance

- A1 (asked 1): `npm test -- export`

## Log

- 2026-12-11 phase 1: the query keeps its server-side filter — no second filter path
- 2026-12-11 phase 2: column order comes from the table config — one source of truth
- 2026-12-11 phase 2: CSV dialect RFC 4180 with CRLF — Excel opens it unchanged
- 2026-12-11 phase 2: dates as ISO 8601 UTC — sortable
- 2026-12-12 phase 3: the writer flushes every 1000 rows — memory stays flat on the 2M-row sample
