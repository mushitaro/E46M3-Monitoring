import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GATE_WAIT_MS, ownerEcuData, resetEcuDataAccessForTest, tablesLockedStore } from './ecuDataAccess';

const preview = {
    querySelector: (sel: string) => (sel === 'meta[name="app-variant"]' ? { getAttribute: () => 'preview' } : null),
};

function server(gate: 'active' | 'expired' | 404) {
    return vi.fn(async (url: string) => {
        const path = String(url).replace(/\?.*$/, '');
        if (path === '/_gate/status') return gate === 404 ? new Response('no', { status: 404 }) : Response.json({ state: gate, account_label: null });
        return gate === 'active' || gate === 404 ? Response.json({ schema: 2, modules: [] }) : Response.json({ error: 'unauthorized' }, { status: 401 });
    });
}
const asked = (f: ReturnType<typeof server>) => f.mock.calls.map(([u]) => String(u).replace(/\?.*$/, ''));

describe('the module tables, through the gate', () => {
    beforeEach(() => {
        resetEcuDataAccessForTest();
        vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    });
    afterEach(() => vi.unstubAllGlobals());

    it('an ACW visitor: one question to the gate, and no table asked for at all', async () => {
        vi.stubGlobal('document', preview);
        const f = server('expired');
        vi.stubGlobal('fetch', f);
        for (const file of ['index.json', 'mss54.jobs.json', 'variants.json', 'fault-layouts.json']) {
            const r = await ownerEcuData(file);
            expect(r.status).toBe(401);
        }
        expect(asked(f)).toEqual(['/_gate/status']);
        expect(tablesLockedStore.snapshot()).toBe(true);
    });

    it('a signed-in owner: the gate once, then the tables as before', async () => {
        vi.stubGlobal('document', preview);
        const f = server('active');
        vi.stubGlobal('fetch', f);
        expect((await ownerEcuData('index.json')).ok).toBe(true);
        expect((await ownerEcuData('mss54.jobs.json')).ok).toBe(true);
        expect(asked(f)).toEqual(['/_gate/status', './ecu-data/index.json', './ecu-data/mss54.jobs.json']);
        expect(tablesLockedStore.snapshot()).toBe(false);
    });

    it('no gate to ask (the e2e runner, a dev server): the tables as before', async () => {
        vi.stubGlobal('document', preview);
        const f = server(404);
        vi.stubGlobal('fetch', f);
        expect((await ownerEcuData('index.json')).ok).toBe(true);
        expect(tablesLockedStore.snapshot()).toBe(false);
    });

    it('outside the ACW build nothing is asked first', async () => {
        vi.stubGlobal('document', { querySelector: () => null });
        const f = server('active');
        vi.stubGlobal('fetch', f);
        await ownerEcuData('index.json');
        expect(asked(f)).toEqual(['./ecu-data/index.json']);
    });

    /** A gate that answers only when told to, as on a line that hangs. */
    function hanging(state: 'active' | 'expired') {
        let answer = () => {};
        const f = vi.fn((url: string) =>
            String(url).startsWith('/_gate/status')
                ? new Promise<Response>((r) => (answer = () => r(Response.json({ state, account_label: null }))))
                : Promise.resolve(Response.json({ schema: 2, modules: [] })),
        );
        return { f, answer: () => answer() };
    }

    describe('a gate that does not answer', () => {
        beforeEach(() => {
            vi.useFakeTimers();
            vi.stubGlobal('document', preview);
        });
        afterEach(() => vi.useRealTimers());

        it('a device signed in before: the tables are read after the wait, and only the first read waits', async () => {
            vi.stubGlobal('localStorage', { getItem: () => 'owner', setItem: () => {}, removeItem: () => {} });
            const { f, answer } = hanging('expired');
            vi.stubGlobal('fetch', f);
            const first = ownerEcuData('variants.json');
            await vi.advanceTimersByTimeAsync(GATE_WAIT_MS - 1);
            expect(f).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(1);
            expect((await first).ok).toBe(true);
            expect((await ownerEcuData('fault-layouts.json')).ok).toBe(true);
            // The answer still counts when it comes.
            answer();
            await vi.advanceTimersByTimeAsync(0);
            expect(tablesLockedStore.snapshot()).toBe(true);
            expect((await ownerEcuData('index.json')).status).toBe(401);
        });

        it('a device never signed in: no table is asked for, however long it takes', async () => {
            const { f, answer } = hanging('expired');
            vi.stubGlobal('fetch', f);
            const first = ownerEcuData('variants.json');
            await vi.advanceTimersByTimeAsync(60_000);
            expect(f).toHaveBeenCalledTimes(1);
            answer();
            expect((await first).status).toBe(401);
        });
    });
});
