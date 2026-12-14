/**
 * The owner gate, in front of everything this origin serves — and, behind it, the files that are not
 * ours to hand to everyone.
 *
 * The ACW build is open to everyone (operator, 2026-12-02; tsunagi-m docs/acw/PLAN.md §3.2):
 * `GATE_MODE` is `open` in wrangler.jsonc, so `createGate` (tsunagi-m3's canonical copy in
 * `_owner-gate/`, checked by `npm run gate:verify`) lets every browser through and puts an owner on the
 * request only when m3 confirms one with `owner_preview`. The API answers 401 without an owner, and the
 * page asks the gate before it sends anything (src/lib/sync/ownerApi.ts). Without the setting the gate
 * is closed again, exactly as before: a browser without a session goes to m3 and back.
 *
 * `publicPaths` is for the closed gate: the manifest and the icons it and the documents name, because a
 * browser fetches those WITHOUT cookies when it installs the app. They are the BRANDED names — the
 * preview build is the only one deployed here, and scripts/brand-preview.mjs moves every reference to
 * the -dev- set — and scripts/verify-export.mjs fails a branded build that references an icon not
 * listed here. The one entry that is neither is `/.well-known/assetlinks.json`, for the head unit's
 * launcher — see its comment below.
 */
import { createGate, type GateContext } from './_owner-gate/gate';
import { ownerOf, unauthorized } from './_owner-gate/owner';

const gate = createGate({
    clientId: 'monitoring-preview',
    canonicalHost: 'e46m3-monitoring-preview.pages.dev',
    // The title of the gate's own pages: the build's name as its users see it, the manifest's
    // `name` (ACW, operator 2026-12-02). clientId and canonicalHost are identifiers; they keep
    // `preview`.
    name: 'E46M3 /// MONITORING — ACW',
    publicPaths: [
        '/manifest.webmanifest',
        '/icons/monitoring-dev-192.png',
        '/icons/monitoring-dev-512.png',
        '/icons/monitoring-dev-maskable-192.png',
        '/icons/monitoring-dev-maskable-512.png',
        '/icons/monitoring-dev-256.png',
        '/icons/monitoring-dev-32.png',
        // Read by Chrome, with no cookie, to decide whether TSUNAGI///Manifold (the head unit's
        // launcher, app.tsunagi.e46m3.launcher) may open this build as a full-screen Trusted Web
        // Activity — its M console's MONITORING key opens this origin (operator, 2026-10-28). A 401
        // here is not an error Chrome reports anywhere: it shows its toolbar and carries on. The
        // file names one package and one signing-certificate fingerprint, both already public (TUNER
        // serves the same bytes). Nothing under /ecu-data/ is opened by this entry: it is one exact
        // path, not a prefix. Measured 401 on 2026-10-28, before the file or this line existed.
        '/.well-known/assetlinks.json',
    ],
});

/**
 * Served to a signed-in owner only, whether the gate is open or closed (operator, 2026-12-02; m3 ledger
 * §3a decision 18; THIRD-PARTY-NOTICES.md §3.3): the module tables under /ecu-data/ (BMW's SGBD and the
 * karter16 decompilation, §3.1–3.2) and the J5 names page under /review/ (SGBD text). Nobody else gets
 * them by opening the address either. The app says what a sign-in adds (src/lib/ecuDataAccess.ts).
 */
export const OWNER_ONLY = ['/ecu-data/', '/review/'];

/**
 * The path as the asset server may read it: % decoded byte by byte (not decodeURIComponent, which gives
 * up on the whole path over one bad escape), backslashes read as slashes, runs of slashes made one, and
 * case folded. The folder is then looked for anywhere in it: the asset server is more forgiving than a
 * prefix test (`/%5cbootloader/…` and `/x%2f..%2fbootloader%2f…` reached the file under `wrangler pages
 * dev` in BOOT, C2 2026-12-02). No other address of this app has a folder of these names (counted on the
 * build: scripts/verify-export.mjs).
 */
export function spelledPath(pathname: string): string {
    return pathname
        .replace(/%([0-9a-f]{2})/gi, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)))
        .replaceAll('\\', '/')
        .replace(/\/{2,}/g, '/')
        .toLowerCase();
}

export const isOwnerOnly = (pathname: string): boolean => {
    const path = spelledPath(pathname);
    return OWNER_ONLY.some((dir) => path.includes(dir));
};

// Pages hands the middleware its full EventContext; the gate reads four members of it and says so
// in its own type, which is why this file needs no @cloudflare/workers-types.
//
// One thing is added around the canonical gate: a WebSocket upgrade it admits (the assistant
// bridge, functions/api/bridge/socket.ts) goes back to the browser as it came. The gate re-marks
// every response it passes by rebuilding it, and a 101 does not survive being rebuilt — so the gate
// is handed a stand-in to re-mark, and the real answer is returned instead. It is only ever the
// answer of a request the gate let through: refused, the gate never calls next().
//
// Behind the gate, a file that is for owners only is refused (401) unless the gate put an owner on the
// request — the gate's own `next` runs after it has decided who is asking, which is why the check sits
// inside it rather than in a second middleware.
//
// And one door is left outside the gate: /api/bridge/dev-request and /api/bridge/dev-status. The relay
// calls them, not a browser, so there is no cookie to show — each request carries the relay's own
// one-time ticket instead, and the route refuses anything else (functions/_lib/devTicket.ts). The two
// exact paths, not a prefix; nothing else of this origin is served without the gate. The doors a
// Mainstay's server uses (engine reports, the engine's data) are not here either: they are the engine
// door of M's platform (tsunagi-m-platform services/engine, `/engine/*`), deployed apart from this
// ACW build (operator 2026-11-12). The desk's inbox for those reports is workers/desk. This build's
// own /ecu-data/ is read from that same door once it is configured here (functions/ecu-data, operator
// 2026-11-14) — still behind this gate and for owners only: the route runs after it, and checks again.
const DEV_PATHS = ['/api/bridge/dev-request', '/api/bridge/dev-status'];

export const onRequest = async (context: GateContext): Promise<Response> => {
    const pathname = new URL(context.request.url).pathname;
    if (DEV_PATHS.includes(pathname)) return context.next();
    let upgrade: Response | null = null;
    const res = await gate({
        ...context,
        next: async () => {
            if (isOwnerOnly(pathname) && !ownerOf(context.data)) return unauthorized();
            const r = await context.next();
            if (r.status !== 101) return r;
            upgrade = r;
            return new Response(null, { status: 204 });
        },
    });
    return upgrade ?? res;
};
