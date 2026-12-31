import { describe, expect, it } from 'vitest';
import { ADOPT_AFTER_DISCONNECTED_MS, primeAgainMs, shouldAdoptBuild, takeAdoptTurn } from './adoptBuild';

const base = { waiting: true, linkState: 'disconnected', disconnectedSince: 0, now: ADOPT_AFTER_DISCONNECTED_MS, unsaved: false, updating: false };

describe('a new build is taken only when nothing is lost', () => {
    it('swaps once the link has been down a while and nothing is unsaved', () => {
        expect(shouldAdoptBuild(base)).toBe(true);
    });

    it('never while the link is up — connected, busy, recording or running PROBE', () => {
        for (const linkState of ['connected', 'connecting', 'busy', 'logging']) {
            expect(shouldAdoptBuild({ ...base, linkState }), linkState).toBe(false);
        }
    });

    it('not for a cable that blinks: the link must have been down long enough', () => {
        expect(shouldAdoptBuild({ ...base, now: ADOPT_AFTER_DISCONNECTED_MS - 1 })).toBe(false);
        expect(shouldAdoptBuild({ ...base, disconnectedSince: null })).toBe(false);
    });

    it('not while something on the screen is unsaved, nor with nothing waiting, nor twice', () => {
        expect(shouldAdoptBuild({ ...base, unsaved: true })).toBe(false);
        expect(shouldAdoptBuild({ ...base, waiting: false })).toBe(false);
        expect(shouldAdoptBuild({ ...base, updating: true })).toBe(false);
    });
});

describe('the swap nobody pressed for happens once per step', () => {
    const store = () => {
        const m = new Map<string, string>();
        return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    };

    it('not again when the page came back on the same build', () => {
        const s = store();
        expect(takeAdoptTurn('1.a|d', '3.c|d', s)).toBe(true);
        expect(takeAdoptTurn('1.a|d', '3.c|d', s)).toBe(false);
    });

    it('again for the next step: the worker taken was older than the build on offer, or a newer one came', () => {
        const s = store();
        expect(takeAdoptTurn('1.a|d', '3.c|d', s)).toBe(true);
        expect(takeAdoptTurn('2.b|d', '3.c|d', s)).toBe(true);
        expect(takeAdoptTurn('3.c|d', '3.c|e', s)).toBe(true);
    });

    it('never where the turn cannot be kept', () => {
        expect(takeAdoptTurn('a', 'b', null)).toBe(false);
        expect(takeAdoptTurn('a', 'b', { getItem: () => null, setItem: () => { throw new Error('full'); } })).toBe(false);
    });
});

it('a failed download is started again, further apart each time, at most half an hour', () => {
    expect([1, 2, 3, 4, 5, 9].map((n) => primeAgainMs(n) / 60_000)).toEqual([2, 4, 8, 16, 30, 30]);
});
