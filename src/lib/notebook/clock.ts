/**
 * CO-WORK's times, put right once the page knows the server's time (#15, 2026-11-28).
 *
 * The head unit's clock is not the owner's to set: it boots at 2006 and GPS may leave it in 2007. A
 * mandate given before the page has heard the server's time (lib/clock `appNow`) is written in 2007
 * and ends in 2007 — on the device it reads as long ended, and PROBE refuses the plan under it the
 * moment the clock is right. The account puts its own copy right on the way in
 * (functions/_lib/deviceClock); the device puts its own right here, by the same functions:
 *
 *   - an entry written in this page before the server's time was heard moves by the step the page's
 *     clock then took, which is exactly how far off it was;
 *   - an entry still dated before the WORKS build existed (written in a page that closed before it
 *     heard the server) moves with the others like it so the last of them is now — the order and a
 *     mandate's length kept, as the account does.
 *
 * Pure, and free of DOM and Node types: the tab and the account's routes share it.
 */
import { PLAUSIBLE_FROM } from '@tsunagi/monitoring-engine';
import type { NotebookEntry } from './rules';

/** The entry with its times moved by `shift`: when it was written, and a mandate's end. */
export function shiftEntry(e: NotebookEntry, shift: number): NotebookEntry {
    if (shift === 0 || !e || typeof e.at !== 'number') return e;
    const body = e.body?.kind === 'mandate' && typeof e.body.until === 'number' ? { ...e.body, until: e.body.until + shift } : e.body;
    return { ...e, at: e.at + shift, body };
}

/**
 * Entries dated before the WORKS build existed, moved together so the last of them is now: their
 * order and a mandate's length kept, rather than kept twenty years in the past, where a mandate given
 * today has long ended.
 */
export function settleUndated(entries: NotebookEntry[], now: number): NotebookEntry[] {
    const old = entries.filter((e) => e && typeof e.at === 'number' && e.at < PLAUSIBLE_FROM);
    if (old.length === 0) return entries;
    const shift = now - Math.max(...old.map((e) => e.at));
    return entries.map((e) => (old.includes(e) ? shiftEntry(e, shift) : e));
}

/**
 * The device's entries whose times change now that the server's time is known: those this page wrote
 * before it (`writtenHere`) by the page's step, then any still undated, settled. Only the changed
 * ones, ready to be put back in place.
 */
export function retimed(entries: readonly NotebookEntry[], writtenHere: ReadonlySet<string>, step: number, now: number): NotebookEntry[] {
    const stepped = entries.map((e) => (writtenHere.has(e.id) ? shiftEntry(e, step) : e));
    // Each record on its own: one record's old entries do not move another's.
    const byRecord = new Map<string, NotebookEntry[]>();
    for (const e of stepped) byRecord.set(e.sessionId, [...(byRecord.get(e.sessionId) ?? []), e]);
    const settled = new Map<string, NotebookEntry>();
    for (const r of byRecord.values()) for (const e of settleUndated(r, now)) settled.set(e.id, e);
    return entries.flatMap((e) => {
        const x = settled.get(e.id)!;
        return x.at !== e.at ? [x] : [];
    });
}
