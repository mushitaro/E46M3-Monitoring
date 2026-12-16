-- The operator's rows, under the account id the gate now gives them.
--
-- Every row here was filed under the account the owner gate resolved when it was sent (0001,
-- 0002, 0003). Since 2026-11-27 m3 no longer answers that itself: identity moved to M's platform
-- (tsunagi-m-platform), and m3 passes the gate's question through to it. When m3's people were
-- carried there, the operator's m3 account (ac5c6c31-…) was joined onto the account the operator
-- already had on the platform (`migrate:m3 --same`, the platform's docs/design.md §8): its sessions
-- and rights now belong to 50e199f8-…, and ac5c6c31-… exists nowhere any more. So the gate has put
-- 50e199f8-… on every request since, and every query in functions/api carries `owner = ?`:
--
--   - SYNC's list (GET /api/sessions, /api/diagnostics) shows only what was sent after the move;
--   - a restore (GET /api/sessions/:id) of an earlier session answers 404;
--   - sending an earlier session or record again answers 409, as if it were someone else's
--     (the upserts replace only `WHERE owner = excluded.owner`);
--   - a CO-WORK record handed over before the move has its notebook and runs under the old id, so
--     GET /api/notebook and /api/runs for it answer nothing, and its wake row is never refreshed.
--
-- Measured on the store, 2026-12-16 (read only), old id / new id:
--   monitoring_sessions 16 / 1, monitoring_diagnostics 46 / 9, monitoring_notebook 182 / 17,
--   monitoring_reads 352 / 33, monitoring_runs 9 / 1, monitoring_wake 6 / 2; no other owner.
-- No key or unique constraint names `owner` (every primary key is `id`, the wake's is `record`),
-- and no record has rows under both ids, so nothing here can collide.
--
-- Only this app's tables. The database is shared with the M35080 tool, whose own row under the old
-- id (m35080_diagnostics) is moved by that repository's migration, not from here (wrangler.jsonc).
--
-- Before applying remotely (the operator's decision — it writes to the store):
--   npx wrangler d1 export tsunagi-m-preview-runs --remote --output <outside git>
-- note the time-travel point, and count by owner before and after (the totals must match):
--   SELECT owner, count(*) FROM monitoring_sessions GROUP BY owner;   -- and the five others
-- then `npx wrangler d1 migrations apply tsunagi-m-preview-runs --remote`.
-- Pinned by src/lib/sync/ownerMoved.test.ts.

UPDATE monitoring_sessions    SET owner = '50e199f8-22c8-4201-b3d8-ea2b15d0d715' WHERE owner = 'ac5c6c31-5137-4fd7-9b5d-ceb17f98027c';
UPDATE monitoring_diagnostics SET owner = '50e199f8-22c8-4201-b3d8-ea2b15d0d715' WHERE owner = 'ac5c6c31-5137-4fd7-9b5d-ceb17f98027c';
UPDATE monitoring_notebook    SET owner = '50e199f8-22c8-4201-b3d8-ea2b15d0d715' WHERE owner = 'ac5c6c31-5137-4fd7-9b5d-ceb17f98027c';
UPDATE monitoring_reads       SET owner = '50e199f8-22c8-4201-b3d8-ea2b15d0d715' WHERE owner = 'ac5c6c31-5137-4fd7-9b5d-ceb17f98027c';
UPDATE monitoring_runs        SET owner = '50e199f8-22c8-4201-b3d8-ea2b15d0d715' WHERE owner = 'ac5c6c31-5137-4fd7-9b5d-ceb17f98027c';
UPDATE monitoring_wake        SET owner = '50e199f8-22c8-4201-b3d8-ea2b15d0d715' WHERE owner = 'ac5c6c31-5137-4fd7-9b5d-ceb17f98027c';
