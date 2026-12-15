# Rework the importer so that large uploads stream to the queue in batches and never block the web tier

**Asked:** 1. Item 1 of the importer, version 1.0. 2. Item 2 of the importer, version 2.0. 3. Item 3 of the importer, version 3.0. 4. Item 4 of the importer, version 4.0. 5. Item 5 of the importer, version 5.0. 6. Item 6 of the importer, version 6.0. 7. Item 7 of the importer, version 7.0. 8. Item 8 of the importer, version 8.0. 9. Item 9 of the importer, version 9.0. 10. Item 10 of the importer, version 10.0. 11. Item 11 of the importer, version 11.0. 12. Item 12 of the importer, version 12.0. 13. Item 13 of the importer, version 13.0. 14. Item 14 of the importer, version 14.0.
**Panel:** requirements, design, feasibility, verification, risk; judge opus; 6 confirmed and fixed, 2 refuted
**Approved:** 2026-12-02

## Phases

### Phase 1: Schema (done)
Delivers: asked 1
- Check: `make test`

### Phase 2: Reader (done)
Delivers: asked 2
- Check: `make test`

### Phase 3: Batch the inserts (done)
Delivers: asked 3
- Check: `make test`

### Phase 4: Retry policy for the remote store that handles every transient failure (done)
Delivers: asked 4
- Check: `make test`

### Phase 5: Dead-letter queue (done)
Delivers: asked 5
- Check: `make test`

### Phase 6: Metrics
Delivers: asked 6
- Check: `make test`

### Phase 7: Backfill command
Delivers: asked 7
- Check: `make test`

### Phase 8: Docs
Delivers: asked 8
- Check: `make test`

### Phase 9: Remove the old importer
Delivers: asked 9
- Check: `make test`

### Phase 10: Load test
Delivers: asked 10
- Check: `make test`

### Phase 11: Cut over
Delivers: asked 11
- Check: `make test`

## Sessions

Session 1: phases 1-2 · Session 2: phases 3-4 · Session 3: phases 5-7 · Session 4: phases 8-11 · Session 5: Verify

## Log

