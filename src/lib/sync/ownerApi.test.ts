/**
 * The one way this app sends to its own API (lib/sync/ownerApi): an ACW visitor — nobody signed in, and
 * nobody ever on this device — makes no request but the gate's own question, and no module reaches the
 * API around it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PREVIEW_NOTICE_KEY } from '../previewNotice';
import { bridgeMayAsk, signInOfGate } from '../signInState';

function memoryStorage() {
    const m = new Map<string, string>();
    return {
        getItem: (k: string) => (m.has(k) ? (m.get(k) as string) : null),
        setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k),
    };
}
const preview = {
    querySelector: (sel: string) => (sel === 'meta[name="app-variant"]' ? { getAttribute: () => 'preview' } : null),
};

describe('an ACW visitor', () => {
    let storage: ReturnType<typeof memoryStorage>;
    let fetch: ReturnType<typeof vi.fn>;
    beforeEach(() => {
        vi.resetModules();
        storage = memoryStorage();
        storage.setItem(PREVIEW_NOTICE_KEY, '2026-12-14T00:00:00.000Z');
        vi.stubGlobal('localStorage', storage);
        vi.stubGlobal('document', preview);
        fetch = vi.fn(async (url: string) =>
            String(url).startsWith('/_gate/status')
                ? Response.json({ state: 'expired', account_label: null })
                : Response.json({ error: 'unauthorized' }, { status: 401 }),
        );
        vi.stubGlobal('fetch', fetch);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });
    const asked = () => fetch.mock.calls.map(([url, init]) => `${(init as RequestInit | undefined)?.method ?? 'GET'} ${String(url).replace(/\?.*$/, '')}`);

    it('asks the gate, hears "no one", and sends nothing — whatever asks to send', async () => {
        const { ownerApi, asOwner } = await import('./ownerApi');
        const cloud = await import('./cloud');
        const r = await ownerApi('/api/sessions', { method: 'POST', body: { a: 1 } });
        expect(r).toMatchObject({ ok: false, status: 0, refused: 'signed-out' });
        expect(await asOwner(async () => 'ran')).toBeNull();
        expect((await cloud.listCloudSessions()).ok).toBe(false);
        expect((await cloud.deleteDiagnostic('x')).ok).toBe(false);
        expect(asked().every((a) => a === 'GET /_gate/status')).toBe(true);
        expect(asked().length).toBe(4);
        // Never signed in on this device: a visitor, not a lapsed owner.
        expect((await import('../signInState')).signInStore.snapshot()).toBe('none');
    });

    it('keeps no record for anyone: error and read records are not even made', async () => {
        const records = await import('./errorRecords');
        const reads = await import('./readRecords');
        records.reportFailure({ ecu: 'mss54', job: 'x', error: 'e', errorKind: 'timeout', transport: 'mock', mock: true, ident: null, excerpt: [] } as never);
        reads.recordRead({ module: 'mss54', job: 'LIVE_19', outcome: 'ok', motion: 'parked', at: 1 } as never);
        await new Promise((r) => setTimeout(r, 20));
        expect(fetch).not.toHaveBeenCalled();
    });

    it('a device that was signed in hears the same answer as lapsed, and its records wait', async () => {
        storage.setItem('owner-sync:account', 'acct-00000001');
        const { ownerApi } = await import('./ownerApi');
        await ownerApi('/api/reads', { method: 'POST', body: {} });
        expect((await import('../signInState')).signInStore.snapshot()).toBe('lapsed');
        expect(asked()).toEqual(['GET /_gate/status']);
    });
});

describe('the bridge asks for a ticket only where there can be an owner', () => {
    it('never for a visitor; before anything is heard, only on a device that was signed in', () => {
        expect(bridgeMayAsk('none', false)).toBe(false);
        expect(bridgeMayAsk('unknown', false)).toBe(false);
        expect(bridgeMayAsk('unknown', true)).toBe(true);
        expect(bridgeMayAsk('ok', false)).toBe(true);
        expect(bridgeMayAsk('lapsed', true)).toBe(true);
    });

    it('reads the gate the same way everywhere', () => {
        expect(signInOfGate('active', false)).toBe('ok');
        expect(signInOfGate('expired', false)).toBe('none');
        expect(signInOfGate('expired', true)).toBe('lapsed');
        expect(signInOfGate('unknown', true)).toBeNull();
    });
});

describe('no way around it', () => {
    const src = join(__dirname, '..', '..');
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' })
        .map((f) => f.replaceAll('\\', '/'))
        .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f));

    it('only ownerApi takes `api` from owner-sync; every other module sends through it', () => {
        const takers = files.filter((f) => {
            const text = readFileSync(join(src, f), 'utf8');
            return /import\s*\{[^}]*\bapi\b[^}]*\}\s*from\s*'[^']*owner-sync'/.test(text);
        });
        expect(takers).toEqual(['lib/sync/ownerApi.ts']);
    });

    it('nothing fetches /api/ by itself: the only address outside ownerApi is the bridge ticket, which waits for an owner', () => {
        const direct = files.filter((f) => {
            if (f.startsWith('lib/sync/')) return false;
            return /fetch\([^)]*['"`]\/api\//.test(readFileSync(join(src, f), 'utf8'));
        });
        expect(direct).toEqual([]);
    });
});
