import { describe, expect, it } from 'vitest';
import { liveMandate, runnablePlan, type NotebookEntry } from './rules.ts';
import { retimed } from './clock.ts';

/** CO-WORK written before the page heard the server's time, put right on the device (T15, #15). */

const NOW = Date.UTC(2026, 10, 28, 9, 0, 0);
const NAV = Date.UTC(2007, 2, 17, 9, 0, 0); // the head unit's clock, after its GPS rollover
const D = 86_400_000;
const e = (id: string, at: number, body: NotebookEntry['body'], sessionId = 'rec-00000001', by: NotebookEntry['by'] = 'driver'): NotebookEntry => ({ id, sessionId, at, by, body });
const mandate = (id: string, at: number, sessionId?: string) => e(id, at, { kind: 'mandate', words: '調べて', modules: [], until: at + 7 * D }, sessionId);
const plan = (id: string, at: number, m: string) => e(id, at, { kind: 'plan', v: 1, mandate: m, purpose: 'p', steps: [] }, undefined, 'chat');

describe('CO-WORK times on the device, once the server’s time is heard', () => {
    it('moves what this page wrote by the step its clock took, so a mandate given in 2007 stands now', () => {
        const step = NOW - NAV;
        const m = mandate('m-0000001', NAV);
        const p = plan('p-0000001', NAV + 1000, m.id);
        // Before: the plan's mandate ended in 2007, and PROBE refuses it.
        expect(runnablePlan([m, p], NOW)).toEqual({ ok: false, reason: 'mandate-ended' });
        const moved = retimed([m, p], new Set([m.id, p.id]), step, NOW);
        expect(moved.map((x) => x.at)).toEqual([NOW, NOW + 1000]);
        expect(moved[0].body.kind === 'mandate' && moved[0].body.until).toBe(NOW + 7 * D);
        expect(liveMandate(moved, m.id, NOW + 2000)).not.toBeNull();
        expect(runnablePlan(moved, NOW + 2000).ok).toBe(true);
    });

    it('settles what an earlier page left undated so the last of it is now, record by record', () => {
        const a = mandate('m-0000001', NAV);
        const b = plan('p-0000001', NAV + 5000, a.id);
        const other = mandate('m-0000002', NAV + 60_000, 'rec-00000002');
        const moved = retimed([a, b, other], new Set(), 0, NOW);
        const at = Object.fromEntries(moved.map((x) => [x.id, x.at]));
        expect(at).toEqual({ 'm-0000001': NOW - 5000, 'p-0000001': NOW, 'm-0000002': NOW });
    });

    it('leaves alone what was already right', () => {
        const ok = mandate('m-0000001', NOW - D);
        expect(retimed([ok], new Set(), 0, NOW)).toEqual([]);
        expect(retimed([ok], new Set([ok.id]), 0, NOW)).toEqual([]);
    });
});
