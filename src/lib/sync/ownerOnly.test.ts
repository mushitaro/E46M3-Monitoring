/**
 * The ACW build, open to everyone (GATE_MODE=open, operator 2026-12-02): what a browser without a
 * sign-in gets from this origin, and what it never gets — the module tables (BMW SGBD and the karter16
 * decompilation, THIRD-PARTY-NOTICES.md §3), the J5 names page, and the API. The spellings are SMG2's
 * (src/lib/previewNotice.test.ts `SPELLED_AROUND`), for this app's folders.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isOwnerOnly, onRequest, OWNER_ONLY } from '../../../functions/_middleware';

afterEach(() => vi.unstubAllGlobals());

/** One request through the real middleware, as Pages runs it, with the asset server behind it. */
async function through(path: string, env: Record<string, string>, cookie?: string): Promise<number> {
    vi.stubGlobal('caches', { default: { match: async () => undefined, put: async () => {} } });
    const request = new Request(`http://localhost:8788${path}`, cookie ? { headers: { cookie } } : {});
    const res = await onRequest({
        request,
        data: {},
        env: { M3_CLIENT_SECRET: 'x'.repeat(40), ...env } as never,
        next: async () => new Response('the file', { status: 200 }),
    } as never);
    return res.status;
}
const OPEN = { GATE_MODE: 'open' };
const OWNER = { GATE_DEV_ACCOUNT: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' };

describe('the ACW gate, open', () => {
    it('opens the app to everyone, and only with the setting', async () => {
        expect(await through('/', OPEN)).toBe(200);
        expect(await through('/sw.js', OPEN)).toBe(200);
        expect(await through('/_next/static/chunks/main.js', OPEN)).toBe(200);
        expect(await through('/kill-list.json', OPEN)).toBe(200);
        // Without the setting the gate is closed, as before: nothing without a session.
        expect(await through('/sw.js', {})).toBe(401);
    });

    const NOT_OURS = [
        '/ecu-data/index.json', '/ecu-data/mss54.json', '/ecu-data/catalog.json', '/ecu-data/variants.json',
        '/review/names.html',
        // The same files, spelled other ways.
        '/ECU-DATA/index.json', '//ecu-data/index.json', '/%65cu-data/index.json', '/ecu-data%2Findex.json',
        '/./ecu-data/index.json', '/%72eview/names.html', '/ecu-data/index.json?x=1', '/Review/names.html',
    ];

    it('gives the module tables and the names page to a signed-in owner, and to nobody who opens their address', async () => {
        for (const path of NOT_OURS) {
            expect(await through(path, OPEN), path).toBe(401);
            expect(await through(path, { ...OPEN, ...OWNER }), path).toBe(200);
        }
    });

    // Spelled so that a prefix test on the decoded path does not see them. Each its own test, so a failing
    // guard says which spellings it lets out.
    const SPELLED_AROUND = [
        // A backslash, which the asset server reads as a slash.
        '/%5cecu-data/index.json', '/%5Creview/names.html', '/%5c%5cecu-data%5cindex.json', '/review%5cnames.html', '/ecu-data%5Cmss54.json',
        // Another folder first, and back out of it.
        '/x%2f..%2fecu-data%2findex.json', '/x/..%5cecu-data%5cindex.json', '/x/..%2freview%2fnames.html', '/.%2fecu-data/index.json',
        // Case and escapes together.
        '/%5c%45cU-dAtA%2Findex.json', '/x%2F%2e%2e%2F%52eViEw%5Cnames.html', '/%45%43%55-data%5Cindex.json',
        // An escape that is none: the rest of the path still says where it is.
        '/%zz/ecu-data/index.json', '/ecu-data/%', '/%65cu-data/%', '/%65cu-data/%zz', '/%5creview/%E3%81',
    ];
    for (const path of SPELLED_AROUND) {
        it(`keeps ${path} to a signed-in owner`, async () => {
            expect(await through(path, OPEN)).toBe(401);
            expect(await through(path, { ...OPEN, ...OWNER })).toBe(200);
        });
    }

    it('decodes once, as the asset server does: an escaped escape names no file and is left to its 404', async () => {
        for (const path of ['/%255cecu-data/index.json', '/review%255cnames.html']) expect(await through(path, OPEN), path).toBe(200);
    });

    it('nor to a sign-in without the right, one m3 ended, or while m3 cannot be asked', async () => {
        const answers: [string, () => Response | Promise<Response>, number][] = [
            ['the right', () => Response.json({ active: true, account_id: OWNER.GATE_DEV_ACCOUNT, scopes: ['owner_preview'] }), 200],
            ['no right', () => Response.json({ active: true, account_id: OWNER.GATE_DEV_ACCOUNT, scopes: ['account'] }), 401],
            ['ended', () => Response.json({ active: false }), 401],
            ['m3 down', () => Promise.reject(new Error('down')), 401],
        ];
        let n = 0;
        for (const [what, answer, status] of answers) {
            vi.stubGlobal('fetch', vi.fn(async () => answer()));
            // A token of its own each time: the gate remembers the ones it let in for a minute.
            const cookie = `__Host-owner=${'abcd'[n++].repeat(43)}`;
            expect(await through('/ecu-data/index.json', OPEN, cookie), what).toBe(status);
            expect(await through('/review/names.html', OPEN, cookie), what).toBe(status);
            expect(await through('/', OPEN, cookie), `${what}: the app itself`).toBe(200);
        }
    });

    it('does not over-block: no address the app itself needs has an owner-only folder in it', () => {
        // The build's own files, as gen-sw lists them for the service worker (scripts/verify-export.mjs
        // counts the same on the real build). Here: the source tree that becomes them.
        const roots = ['src', 'public'].map((r) => join(__dirname, '..', '..', '..', r));
        const hits: string[] = [];
        for (const root of roots) {
            for (const f of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
                const path = '/' + f.replaceAll('\\', '/');
                if (path.startsWith('/ecu-data/') || path.startsWith('/review/')) continue;
                if (isOwnerOnly(path)) hits.push(path);
            }
        }
        expect(hits).toEqual([]);
        expect(OWNER_ONLY).toEqual(['/ecu-data/', '/review/']);
    });
});

describe('the API, without an owner', () => {
    const dir = join(__dirname, '..', '..', '..', 'functions', 'api');
    const routes = readdirSync(dir, { recursive: true, encoding: 'utf8' })
        .map((f) => f.replaceAll('\\', '/'))
        .filter((f) => f.endsWith('.ts') && !f.includes('dev-'));

    it('every route is here', () => {
        expect(routes.sort()).toEqual([
            'bridge/socket.ts', 'bridge/ticket.ts', 'diagnostics/[id].ts', 'diagnostics/index.ts',
            'notebook/index.ts', 'reads/index.ts', 'runs/index.ts', 'sessions/[id].ts', 'sessions/index.ts',
        ]);
    });

    for (const route of routes) {
        it(`${route}: 401 for every method, before anything else is read`, async () => {
            const mod = (await import(/* @vite-ignore */ join(dir, route))) as Record<string, (ctx: unknown) => Promise<Response>>;
            const methods = Object.keys(mod).filter((k) => /^onRequest(Get|Post|Delete|Put|Patch)?$/.test(k));
            expect(methods.length, route).toBeGreaterThan(0);
            for (const m of methods) {
                const res = await mod[m]({
                    request: new Request('https://e46m3-monitoring-preview.pages.dev/api/x', { method: 'POST', body: '{}', headers: { upgrade: 'websocket' } }),
                    env: {},
                    data: {},
                    params: { id: 'x' },
                });
                expect(res.status, `${route} ${m}`).toBe(401);
            }
        });
    }

    it('and the route itself is named in the source, so a new one cannot skip the check', () => {
        for (const route of routes) expect(readFileSync(join(dir, route), 'utf8'), route).toMatch(/ownerOf\(|requireOwner\(/);
    });
});

// The route behind /ecu-data/ asks again, after the middleware (functions/ecu-data/[[path]].ts): the
// platform's engine door is never asked for someone the gate did not name. Called here directly, with
// no owner, in both of its configurations: the build's own copy, and the platform's door.
describe('the /ecu-data/ route itself, without an owner', () => {
    for (const [what, env] of [
        ['the build\'s own copy', {}],
        ['the platform\'s engine door', { M_ENGINE_DATA_URL: 'https://door.test/engine/data', M_MAINSTAY: 'm3', M_ENGINE_DATA_KEY_ID: 'k1', M_ENGINE_DATA_KEY: 'x'.repeat(64) }],
    ] as const) {
        it(`401, and neither ${what} nor anything else is asked`, async () => {
            const { onRequestGet } = await import('../../../functions/ecu-data/[[path]]');
            let asked = 0;
            vi.stubGlobal('fetch', async () => {
                asked++;
                return new Response('{}', { status: 200 });
            });
            for (const data of [{}, { owner: null }, { owner: undefined }]) {
                const res = await onRequestGet({
                    request: new Request('https://e46m3-monitoring-preview.pages.dev/ecu-data/index.json'),
                    env: env as never,
                    params: { path: ['index.json'] },
                    data,
                    next: async () => {
                        asked++;
                        return new Response('the build\'s own copy', { status: 200 });
                    },
                });
                expect(res.status).toBe(401);
                expect(await res.text()).not.toContain('own copy');
            }
            expect(asked).toBe(0);
        });
    }
});

// What is deployed is open only if wrangler.jsonc says so: functions/_owner-gate/gate.ts reads
// GATE_MODE, and anything but `open` closes the gate again. scripts/verify-deploy.mjs sees the deployed
// answer only after a deploy; this sees the setting before one (TUNER's verify:acw-open, as a test).
describe('wrangler.jsonc', () => {
    it('sets GATE_MODE to "open" for the ACW project, once, and nowhere else', () => {
        const text = readFileSync(join(__dirname, '..', '..', '..', 'wrangler.jsonc'), 'utf8');
        // JSONC: line comments out (none of this file's strings holds a `//` after a space or at a line's start).
        const config = JSON.parse(text.replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1')) as {
            name: string;
            vars?: Record<string, string>;
            env?: Record<string, { vars?: Record<string, string> }>;
        };
        expect(config.name).toBe('e46m3-monitoring-preview');
        expect(config.vars?.GATE_MODE).toBe('open');
        expect(text.match(/"GATE_MODE"/g)?.length).toBe(1);
        for (const [name, e] of Object.entries(config.env ?? {})) expect(e.vars?.GATE_MODE, `env.${name}`).toBeUndefined();
    });
});
