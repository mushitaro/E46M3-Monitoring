import type { NotebookEntry } from '../../packages/monitoring-engine/src/notebook/rules';

/**
 * The device's clock, put right on the way in.
 *
 * The head unit's clock is not the owner's to set: it boots at 2006 and GPS may leave it in 2007
 * (a week-number rollover). An entry it writes then carries 2007, and a mandate given that day ends
 * in 2007 — the desk reads it as long expired, and nothing the owner asked for is handed over.
 *
 * The tab sends its own `Date.now()` as `clientNow` with every batch. When that is more than a day
 * from the server's, every time in the batch moves by the same difference, so the record keeps its
 * order and a mandate keeps its length. Within a day nothing moves (the same tolerance the gate uses).
 * The device puts its own copy right when its page learns the server's time (packages/monitoring-engine/src/notebook/clock.ts).
 */

export const CLOCK_TOLERANCE_MS = 86_400_000;

/** How far to move the batch's times: 0 when the device's clock agrees, or was not sent. */
export function clockShift(clientNow: unknown, now: number): number {
    if (typeof clientNow !== 'number' || !Number.isFinite(clientNow) || clientNow <= 0) return 0;
    const d = now - clientNow;
    return Math.abs(d) > CLOCK_TOLERANCE_MS ? d : 0;
}

/**
 * Entries still dated before the WORKS build existed once the batch's shift is applied, and how one
 * entry's times move: the device puts its own copy right by the same two (packages/monitoring-engine/src/notebook/clock.ts).
 * Those here were written in a page that never heard the server's time and sent from a later one that
 * had (lib/clock): the batch's `clientNow` is right, and theirs is not, by an amount nobody recorded.
 */
export { settleUndated, shiftEntry } from '../../packages/monitoring-engine/src/notebook/clock';
