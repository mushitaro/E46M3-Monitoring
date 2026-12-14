/**
 * The service worker's install, with the ACW gate open and the module tables for owners only
 * (scripts/sw.template.js `OWNER_ASSETS`). BOOT's packages/web/src/sw.test.ts, for this worker: run as
 * it is written, on fakes.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const asset = (url: string) => ({ url, fetch: url === '/index.html' ? '/' : url, bytes: 4 });
const ASSETS = ['/index.html', '/_next/static/chunks/a.js'].map(asset);
const OWNER_ASSETS = ['/ecu-data/index.json', '/ecu-data/mss54.jobs.json'].map(asset);
const TYPE: Record<string, string> = { '/': 'text/html', '/_next/static/chunks/a.js': 'text/javascript' };

/** One install. `refuse` answers instead of the file. */
async function install(refuse: (path: string) => number | null, held: string[] = ['ecu-data-v1']) {
    const stored = new Map<string, string>();
    const dataCaches = new Set(held);
    /** The refused answers whose connection was let go: unread, they hold it (C2, BOOT). */
    const released: string[] = [];
    const asked: string[] = [];
    const handlers: Record<string, (event: unknown) => void> = {};
    const self = {
        addEventListener: (name: string, fn: (event: unknown) => void) => { handlers[name] = fn; },
        clients: { matchAll: async () => [] },
        location: { origin: 'https://e46m3-monitoring-preview.pages.dev' },
    };
    const caches = {
        open: async () => ({
            put: async (key: string) => { stored.set(key, 'fresh'); },
            delete: async (key: string) => stored.delete(key),
        }),
        keys: async () => [...dataCaches],
        delete: async (name: string) => { if (dataCaches.has(name)) dataCaches.delete(name); else stored.clear(); return true; },
        match: async () => undefined,
    };
    const fetch = async (path: string) => {
        asked.push(path);
        const status = refuse(path) ?? 200;
        const type = status === 200 ? TYPE[path] ?? 'application/json' : 'application/json';
        const body = status === 200 ? null : { cancel: async () => { released.push(path); } };
        return {
            ok: status === 200, status, type: 'basic', redirected: false, url: `https://e46m3-monitoring-preview.pages.dev${path}`,
            body, headers: { get: (h: string) => (h === 'content-type' ? type : null) }, blob: async () => new Blob(['x']),
        };
    };
    const source = readFileSync(join(__dirname, '..', '..', 'scripts', 'sw.template.js'), 'utf8')
        .replace("'__CACHE_NAME__'", JSON.stringify('e46m3mon-000000000000'))
        .replace('__DOCUMENTS__', JSON.stringify(['/index.html']))
        .replace('__OWNER_ASSETS__', JSON.stringify(OWNER_ASSETS))
        .replace('__ASSETS__', JSON.stringify(ASSETS));
    new Function('self', 'caches', 'fetch', source)(self, caches, fetch);
    let work: Promise<unknown> = Promise.resolve();
    handlers.install!({ waitUntil: (p: Promise<unknown>) => { work = p; } });
    const error = await work.then(() => null, (e: unknown) => e);
    return { error, stored: [...stored.keys()], released, asked, dataCaches: [...dataCaches] };
}

const visitor = (path: string) => (path.startsWith('/ecu-data/') ? 401 : null);

describe('installing a build, with the gate open', () => {
    it('takes everything for a signed-in owner', async () => {
        const { error, stored } = await install(() => null);
        expect(error).toBeNull();
        expect(stored).toEqual([...ASSETS, ...OWNER_ASSETS].map((a) => a.url));
    });

    it('installs the app for a visitor, without the tables: one table asked for, its body let go, the held data dropped', async () => {
        const { error, stored, released, asked, dataCaches } = await install(visitor);
        expect(error).toBeNull();
        expect(stored).toEqual(ASSETS.map((a) => a.url));
        expect(asked.filter((p) => p.startsWith('/ecu-data/'))).toEqual(['/ecu-data/index.json']);
        expect(released).toEqual(['/ecu-data/index.json']);
        expect(dataCaches).toEqual([]);
    });

    it('leaves the tables out, not the app, when one fails after the first', async () => {
        const { error, stored } = await install((p) => (p === '/ecu-data/mss54.jobs.json' ? 503 : null));
        expect(error).toBeNull();
        expect(stored).toEqual(ASSETS.map((a) => a.url));
    });

    it('still takes nothing when the app itself is refused', async () => {
        for (const refuse of [(p: string) => (p === '/' ? 401 : null), (p: string) => (p.startsWith('/_next/') ? 503 : null)]) {
            const { error, stored } = await install(refuse);
            expect(error).toBeInstanceOf(Error);
            expect(stored).toEqual([]);
        }
    });
});
