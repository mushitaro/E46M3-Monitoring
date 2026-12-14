import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ownerEcuData, resetEcuDataAccessForTest, tablesLockedStore } from './ecuDataAccess';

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
});
