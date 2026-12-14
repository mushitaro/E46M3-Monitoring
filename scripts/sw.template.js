/**
 * Offline cache for E46M3 /// MONITORING.
 *
 * Ported from E46M3CSL_TuningTool with three changes, each marked at its site: the cache prefix,
 * the gate and /api bypass, and a navigate branch that can resolve more than one document. The
 * prose is otherwise unedited — most of it records a failure measured on a real deployment, and
 * those do not become less true here.
 *
 * ## Behind the owner gate
 *
 * The preview is served through functions/_middleware.ts, which answers a request without a
 * session with a redirect to m3 (a page load) or a 401 (anything else). Both are things this worker
 * must never mistake for the app. So an update counts only when EVERY asset came back as itself —
 * 2xx, same-origin, not bounced through /_gate/, and of the type its name says — and anything else
 * leaves the previous version installed and working. See `cacheOne` and the fetch handler.
 *
 * `scripts/gen-sw.mjs` fills in the placeholders after `next build` and
 * writes the result to `out/sw.js`. This file is never served — it lives in
 * scripts/ rather than public/ so that Next does not publish the template
 * alongside the thing generated from it.
 *
 * ## Why this is hand-written
 *
 * Workbox and Serwist are routing frameworks, and this site has nothing to
 * route: one HTML entry point, a fixed set of hashed assets beside it, and no
 * runtime calls to anything. Fifteen kilobytes of matcher machinery would be an
 * answer to a question the bundle does not ask. What it does need is precise:
 * take everything, serve it from disk first, and never change under a page that
 * is already open.
 *
 * ## Cache-first, and why that is the right way round here
 *
 * Every asset below `/_next/static/` carries a content hash in its name, so a
 * cached copy can never be stale — a changed file is a different URL. The only
 * unhashed thing is the HTML, and serving that from cache is the entire point:
 * it is what makes the app start in a garage with no signal.
 *
 * The cost is that a deploy lands one launch late. See the activate handler.
 */
const CACHE = '__CACHE_NAME__';
/**
 * `[{ url, fetch, bytes }]` — `url` is the cache key, `fetch` is where the host serves it (a
 * document's extensionless URL; see gen-sw.mjs), and the on-disk size rides along so the install
 * can be reported.
 */
const ASSETS = __ASSETS__;
/**
 * The module tables (/ecu-data/*), for a signed-in owner only (ACW, operator 2026-12-02). Not in ASSETS:
 * the gate answers a visitor 401 for each, and ASSETS is all-or-nothing. After ASSETS, the first of
 * these is asked for: if it comes back as itself, the rest follow into the same cache; if not (a
 * visitor, a lapsed sign-in), its body is cancelled — an unread 401 holds one of HTTP/1.1's six
 * connections, which stopped BOOT's install (C2, 2026-12-02) — the held data is dropped, and the
 * install goes on without them. A table that fails after the first leaves the tables out, not the app.
 */
const OWNER_ASSETS = __OWNER_ASSETS__;
/** Every .html in the export. The navigate branch resolves against this rather than assuming one. */
const DOCUMENTS = __DOCUMENTS__;

/**
 * The module data (/ecu-data/*), when it comes from M's platform instead of the build (operator,
 * 2026-11-14; functions/ecu-data/[[path]].ts). It is a different thing from the app: its version is
 * the data set's, not the build's, so it lives in its own cache, `ecu-data-<version>`, which an app
 * update does not drop. The rules, from the platform's decision for tools used in the car:
 *
 *   - kept only on this device, behind the owner gate, and only while the version is the same: a
 *     file of a new version replaces the cache, and the old version's cache is deleted at once;
 *   - network first, because the version can change without a deploy; the held copy answers only
 *     when the network cannot (offline, the platform's day spent, could not ask);
 *   - a 401/403 or a bounce through /_gate/ means this device is no longer signed in: the held data
 *     is deleted and the refusal is returned, never a held copy in its place.
 *
 * While the build still carries the data (before the door is configured for this deployment), the
 * files are precached with the app as before and answered from there.
 */
const DATA_CACHE_PREFIX = 'ecu-data-';
const DATA_VERSION = /^[a-z0-9][a-z0-9._-]{0,39}$/;

async function dropData() {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith(DATA_CACHE_PREFIX)).map((k) => caches.delete(k)));
}

async function heldData(url) {
    const keys = await caches.keys();
    for (const k of keys.filter((n) => n.startsWith(DATA_CACHE_PREFIX))) {
        const hit = await (await caches.open(k)).match(url);
        if (hit) return hit;
    }
    return null;
}

async function ecuData(request) {
    const precached = await caches.match(request.url, { cacheName: CACHE });
    if (precached) return precached;

    let res = null;
    try {
        res = await fetch(request);
    } catch {
        res = null;
    }
    const bounced = res && res.redirected && new URL(res.url).pathname.startsWith('/_gate/');
    if (res && (res.status === 401 || res.status === 403 || bounced)) {
        await dropData();
        return res;
    }
    if (res && res.ok && res.type === 'basic' && !res.redirected) {
        const version = res.headers.get('x-m-dataset-version');
        if (version && DATA_VERSION.test(version)) {
            const name = DATA_CACHE_PREFIX + version;
            await (await caches.open(name)).put(request.url, rewrap(await res.clone().blob(), res));
            const keys = await caches.keys();
            await Promise.all(keys.filter((k) => k.startsWith(DATA_CACHE_PREFIX) && k !== name).map((k) => caches.delete(k)));
        }
        return res;
    }
    if (res && res.status === 404) return res;
    const held = await heldData(request.url);
    if (held) return held;
    if (res) return res;
    return new Response(JSON.stringify({ error: 'offline' }), { status: 503, headers: { 'content-type': 'application/json' } });
}

/** How often the install tells the page where it has got to. 10 Hz, the same rate the DME link
 *  throttles its own transfer progress to, and for the same reason: it is already smoother than a
 *  bar needs, and the page paints at 60 Hz regardless of how often it is told. */
const PROGRESS_MS = 100;

/**
 * A copy of a response holding the bytes we actually have.
 *
 * ## Flattening the redirect
 *
 * `cache.add(url)` is the obvious call and it is the one that broke this app on
 * Cloudflare Pages. Pages answers `/index.html` with a **308 to `/`**; `add`
 * follows it and stores a response whose `redirected` flag is true. Per spec a
 * redirected response **may not satisfy a navigation request**, so every
 * navigation under this worker failed with `net::ERR_FAILED` — a blank screen,
 * with the worker looking like the culprit and the redirect nowhere in sight.
 *
 * GitHub Pages serves `/index.html` at 200, which is why production never showed
 * it and why this was found on a phone rather than at a desk. The host is not
 * something this file gets to assume, so the fix is here rather than in a
 * redirect rule: re-wrapping through `new Response` produces a copy with
 * `redirected === false`, which navigation accepts from any host.
 *
 * ## Why the framing headers are dropped
 *
 * This used to copy `response.headers` through untouched, on the redirect path only. The body it
 * copies them onto has already been decoded by the fetch — `Content-Encoding: br` and the
 * compressed `Content-Length` describe the bytes on the wire, not the bytes in this Response, and
 * both hosts here serve compressed. `Transfer-Encoding: chunked` is the same kind of claim about a
 * connection this Response does not have; the local Pages emulator sets it on every asset. Keeping
 * any of them means storing a response whose headers contradict its body, which is a decode failure
 * waiting for whichever engine decides to believe them. Nothing needs them: what a cached asset has
 * to carry is its `Content-Type`.
 *
 * That was latent rather than observed — the old code only re-wrapped `/index.html`, and only on
 * the host that redirects. It stops being latent here, because now every asset is re-wrapped.
 * Verified from the stored entries afterwards: content-type and nosniff survive, the framing three
 * are gone, `redirected` is false, and a reload was served 9 chunks out of 9 by this worker with 0
 * bytes off the network.
 */
function rewrap(body, response) {
    const headers = new Headers(response.headers);
    for (const framing of ['content-encoding', 'content-length', 'transfer-encoding']) {
        headers.delete(framing);
    }
    return new Response(body, { status: 200, statusText: 'OK', headers });
}

/**
 * What a file's name says it is. A response whose Content-Type disagrees is not that file — the
 * case that matters is HTML where a script or a table was expected, which is what a login page or
 * an error page looks like from here.
 */
const TYPES = {
    '.html': 'text/html',
    '.js': 'javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.webmanifest': 'manifest+json',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2',
    '.txt': 'text/plain',
};

function typeMatches(url, response) {
    const type = (response.headers.get('content-type') || '').toLowerCase();
    const dot = url.lastIndexOf('.');
    const expected = dot > url.lastIndexOf('/') ? TYPES[url.slice(dot)] : undefined;
    if (expected) return type.includes(expected);
    // An extension this table does not know: accept it, unless it is a document pretending.
    return !type.includes('text/html');
}

/**
 * Whether a response is the asset itself and not something standing in for it.
 *
 * `ok` alone is not enough behind the gate: a redirect that was followed can still end in a 200.
 * `basic` rules out anything from another origin (m3's sign-in page arrives cross-origin, and a
 * CORS failure is already a rejection). A redirect is tolerated only if it stayed on this origin
 * and did not pass through /_gate/ — the host's own tidy-ups, never the gate sending us away.
 */
function isGenuine(asset, response) {
    if (!response.ok || response.type !== 'basic') return false;
    if (response.redirected) {
        const to = new URL(response.url);
        if (to.origin !== self.location.origin || to.pathname.startsWith('/_gate/')) return false;
    }
    return typeMatches(asset.url, response);
}

/**
 * Stores one asset, counting the bytes as they land.
 *
 * Read through a reader rather than in one `blob()`, so `onBytes` is called during the download and
 * not once at the end of it. That distinction is the whole progress display: one Plotly chunk is
 * 4.4 MB of this build's 6.0, so a bar fed by completed files — or by completed bodies — would sit
 * near a quarter of the way across for almost the entire install and then jump to full.
 */
async function cacheOne(cache, asset, onBytes) {
    const url = asset.url;
    const response = await fetch(asset.fetch || url, { cache: 'reload', credentials: 'same-origin' });
    if (!isGenuine(asset, response)) {
        throw new Error(`${response.status} ${response.type}${response.redirected ? ' redirected' : ''} for ${url}`);
    }

    if (!response.body) {
        // No stream to read from. Not expected for any asset in the export, but a Response is
        // allowed to have a null body and losing the precache over a missing progress tick would
        // be the wrong trade.
        const blob = await response.blob();
        onBytes(blob.size);
        await cache.put(url, rewrap(blob, response));
        return;
    }

    const reader = response.body.getReader();
    const chunks = [];
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        onBytes(value.byteLength);
    }
    await cache.put(url, rewrap(new Blob(chunks), response));
}

/**
 * The tables, when this device is let in to them: see OWNER_ASSETS. Never throws: the app is already
 * in the cache, and a visitor's install must succeed without them.
 */
async function cacheOwnerAssets(cache, onBytes, allow = () => {}) {
    if (OWNER_ASSETS.length === 0) return 'none';
    const first = OWNER_ASSETS[0];
    let probe;
    try {
        probe = await fetch(first.fetch || first.url, { cache: 'reload', credentials: 'same-origin' });
    } catch {
        return 'unreachable';
    }
    const genuine = isGenuine(first, probe);
    try {
        await probe.body?.cancel();
    } catch {
        // Already read or closed: nothing held.
    }
    if (!genuine) {
        await dropData();
        return 'refused';
    }
    allow();
    const results = await Promise.allSettled(OWNER_ASSETS.map((asset) => cacheOne(cache, asset, onBytes)));
    if (results.some((r) => r.status === 'rejected')) {
        await Promise.all(OWNER_ASSETS.map((asset) => cache.delete(asset.url)));
        return 'partial';
    }
    return 'cached';
}

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE);
        // The tables count only once they are let in: a visitor's bar ends at the app's own files.
        let total = ASSETS.reduce((sum, asset) => sum + asset.bytes, 0);
        const ownerBytes = OWNER_ASSETS.reduce((sum, asset) => sum + asset.bytes, 0);
        let loaded = 0;
        let postedAt = 0;

        /**
         * Tell every window in scope how far this has got.
         *
         * `includeUncontrolled: true` is the load-bearing option: this worker is still installing,
         * so it controls nothing. The page that wants to hear this is the one the OLD worker is
         * driving, and without the flag `matchAll` returns an empty list and the download is silent
         * — which is the state the app was in when the wait had no display at all.
         *
         * Nothing is awaited by the caller. A page that is not listening (any build before this
         * one) is not an error, and a postMessage must never be able to hold up a download.
         */
        const report = (force) => {
            const now = Date.now();
            if (!force && now - postedAt < PROGRESS_MS) return;
            postedAt = now;
            self.clients.matchAll({ includeUncontrolled: true, type: 'window' }).then((clients) => {
                for (const client of clients) {
                    client.postMessage({ type: 'PRECACHE_PROGRESS', loaded, total, cache: CACHE });
                }
            });
        };

        report(true);

        // Added one at a time rather than with addAll, only so that a failure
        // can say which URL failed. The outcome is still all-or-nothing on
        // purpose: a half-filled cache produces an app that starts offline and
        // then dies on whichever chunk was missing, which is a worse failure
        // than not being offline-capable at all, because it looks like a bug in
        // the tool rather than a missing download.
        const results = await Promise.allSettled(ASSETS.map((asset) => cacheOne(cache, asset, (n) => {
            loaded += n;
            report(false);
        })));
        const failed = ASSETS.filter((_, i) => results[i].status === 'rejected');
        if (failed.length > 0) {
            // The new cache goes; the old one is untouched, because only `activate` deletes caches
            // and a worker whose install threw never activates. The installed version keeps
            // running — which is the whole point when the failure was an expired session.
            await caches.delete(CACHE);
            throw new Error(
                `precache incomplete: ${failed.length}/${ASSETS.length} failed, ` +
                `first was ${failed[0].url}`
            );
        }

        await cacheOwnerAssets(cache, (n) => {
            loaded += n;
            report(false);
        }, () => {
            total += ownerBytes;
        });

        // Forced, so the bar lands on the real total rather than wherever the last throttled tick
        // left it. The page uses this to know the download is done, not just nearly done.
        report(true);
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        // Drop every previous version. The cache name is a hash of the build's
        // own contents, so anything that is not the current name is a build
        // nobody can reach any more.
        const keys = await caches.keys();
        // The module data's caches are not the build's: their version is the data set's (see
        // DATA_CACHE_PREFIX), so an app update leaves them alone.
        await Promise.all(keys.filter((k) => k !== CACHE && !k.startsWith(DATA_CACHE_PREFIX)).map((k) => caches.delete(k)));
        await self.clients.claim();
    })());
});

/**
 * There is deliberately no *unconditional* `skipWaiting()`.
 *
 * A new worker therefore sits in `waiting` until every page controlled by the
 * old one is gone. That is the behaviour an offline-first instrument wants: the
 * alternative is swapping the JavaScript underneath somebody who is part-way
 * through editing a map with an ECU on the other end of a cable.
 *
 * What that reasoning objects to is the swap being *automatic*, and asking is
 * exactly what the menu's "Update available — reload" row does. So the page can
 * request the swap, and only then:
 *
 *   waiting.postMessage({ type: 'SKIP_WAITING' })
 *
 * `activate` already claims every client, so the page hears `controllerchange`
 * and reloads into the new build — see `reloadForUpdate` in
 * `src/hooks/useAppUpdate.ts`, which is the only thing that sends this. Nothing
 * here fires on its own; without that message the worker still waits.
 *
 * Left alone, a deploy still appears one launch later than it was pushed.
 * Closing the tool and reopening it remains an update.
 */
self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;

    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;

    // CHANGE 2 of 3: the gate's routes and the API are network-only, and they are decided HERE,
    // before the navigate branch — which would otherwise answer /_gate/start (the "sign in again"
    // navigation) or /_gate/callback (m3 sending the owner back) with the cached app shell, and
    // the owner would never get signed in. /api/* is SYNC: an answer from a cache would be a lie
    // about what the account holds.
    //
    // This used to say the bypass was deliberately absent, because there was no endpoint. There is
    // one now (functions/api/, the preview's per-owner SYNC), and the other half of that old note
    // holds: public/_headers keeps connect-src 'self', which already covers these same-origin
    // calls, so nothing there needed widening.
    if (url.pathname.startsWith('/_gate/') || url.pathname.startsWith('/api/')) return;

    // The owner's review pages (/review/…, the J5 names page): their own documents, not this app.
    // The navigate branch below would answer them with the app shell, so they go to the network.
    if (url.pathname.startsWith('/review/')) return;

    // CHANGE 3 of 3: this app exports more than one route.
    //
    // The tuner answers EVERY navigation from /index.html, and says so — it has one route, so the
    // shortcut is exact there. Here it would not be: /usb-check is the page you open when the
    // phone itself is the thing under suspicion, and answering it with the main app would be the
    // worst possible silence — no error, no clue, on the one screen whose job is to produce clues.
    //
    // Next's static export writes a route as either `<path>/index.html` or `<path>.html` depending
    // on trailingSlash; both are tried rather than assumed, and scripts/verify-export.mjs asserts
    // that whichever one this build emitted is actually in ASSETS. The shell remains the last
    // resort, so a deep link to a route that does not exist still opens the app rather than the
    // browser's error page.
    if (request.mode === 'navigate') {
        event.respondWith((async () => {
            const path = url.pathname.replace(/\/+$/, '');
            const candidates = path === ''
                ? ['/index.html']
                : [`${path}/index.html`, `${path}.html`, '/index.html'];
            let cached = null;
            for (const candidate of candidates) {
                if (!DOCUMENTS.includes(candidate)) continue;
                const hit = await caches.match(candidate);
                if (hit) { cached = hit; break; }
            }
            if (!cached) cached = await caches.match('/index.html');
            // `redirected` is checked as well as presence, and that check is what
            // lets a cache poisoned by an older build heal itself. A worker that
            // stored the shell before `cacheOne` existed has a copy navigation
            // will refuse, and returning it strands the client on a blank screen
            // with no page running to ask for an update — the one failure this
            // app cannot recover from on its own. Falling through to the network
            // costs a request and ends the deadlock.
            if (cached && !cached.redirected) return cached;
            try {
                return await fetch(request);
            } catch {
                // Offline AND holding only a poisoned shell. Nothing here can
                // fix that, but a redirected response is still a document —
                // re-wrapping it is the difference between the app opening and
                // the browser's error page.
                if (cached) {
                    return new Response(await cached.blob(), {
                        status: 200, statusText: 'OK', headers: cached.headers,
                    });
                }
                throw new Error('offline and no cached shell');
            }
        })());
        return;
    }

    if (url.pathname.startsWith('/ecu-data/')) {
        event.respondWith(ecuData(request));
        return;
    }

    event.respondWith((async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        // Not precached — a favicon variant the browser invented, say. Try the
        // network and let it fail honestly if there is none.
        return fetch(request);
    })());
});
