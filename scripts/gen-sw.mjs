/**
 * Turns scripts/sw.template.js into out/sw.js, with this build's file list and a cache name
 * derived from this build's contents.
 *
 * Ported from E46M3CSL_TuningTool. Runs after `next build` and after `build-id.mjs` (see
 * package.json). After the build because the thing it is listing is the export itself — the hashed
 * chunk names under `_next/static/` do not exist until the build has produced them. After the
 * stamp because it hashes the bytes it is about to cache, and a stamp written afterwards would
 * ship under the previous build's cache name, leaving the device serving the older HTML from disk.
 *
 * ## The cache name is a content hash, not a version or a git sha
 *
 * A git sha changes on every commit, including ones that do not change a single byte of the
 * output, and each change throws away a cache the car has already downloaded over a garage's WiFi.
 * A hand-maintained version number changes when somebody remembers. Hashing the bytes that are
 * actually being cached makes the name change exactly when the contents do, which is the only rule
 * that is both automatic and correct.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const OUT = 'out';
const TEMPLATE = join('scripts', 'sw.template.js');
const CACHE_PREFIX = 'e46m3mon-';

/**
 * Not precached, each for its own reason:
 *
 *   sw.js          the worker cannot be one of its own assets
 *   version.json   build-id.mjs writes it for the deploy verifier, which fetches it from the
 *                  network on purpose. A cached copy would answer "which build is deployed" with
 *                  whatever was deployed last time, which is the one wrong answer that matters.
 *   kill-list.json the central list of withdrawn jobs (lib/ledger). Its whole job is to change
 *                  without a deploy reaching the worker first; a precached copy would keep a job
 *                  runnable on the device after it had been withdrawn. Not precached, so the worker
 *                  passes it to the network, and a failed fetch leaves the page's last list standing.
 *   *.map          source maps are for a debugger on a desk, not for a car
 *   .well-known/*  reserved for host-level verification files that the browser fetches outside
 *                  this scope. Nothing uses it today; the exclusion is here so that adding one
 *                  later does not silently enter the precache.
 *
 *   _headers, _routes.json, _redirects
 *                  Cloudflare Pages reads these as configuration and does not serve them as files.
 *                  Listed, they would be a precache entry the host can never answer — and one
 *                  failed entry fails the whole install.
 *
 * The tuner also excluded /CNAME. There is none here — this app has no GitHub Pages deployment
 * (AGENTS.md), so the rule would guard a file that cannot exist.
 */
const PAGES_CONFIG = new Set(['/_headers', '/_routes.json', '/_redirects']);
const isAsset = (url) =>
    url !== '/sw.js' &&
    url !== '/version.json' &&
    url !== '/kill-list.json' &&
    !PAGES_CONFIG.has(url) &&
    !url.endsWith('.map') &&
    !url.startsWith('/.well-known/') &&
    // The owner's review pages (J5): opened by their own address, never cached for offline use.
    !url.startsWith('/review/');

/**
 * Where the worker FETCHES a document from, which is not where it is stored.
 *
 * Cloudflare Pages answers `/index.html` with a 308 to `/`, and `/usb-check.html` with a 308 to
 * `/usb-check`. Behind the owner gate a redirect is no longer a harmless detour: it is exactly what
 * an expired session looks like, so the worker treats any redirect it did not expect as a failed
 * update (sw.template.js, `cacheOne`). Fetching the extensionless URL the host actually serves
 * means a healthy install sees no redirect at all; the response is then stored under the original
 * `.html` key, which is what the navigate branch looks up.
 */
const fetchUrlOf = (url) => {
    if (!url.endsWith('.html')) return url;
    if (url === '/index.html') return '/';
    if (url.endsWith('/index.html')) return url.slice(0, -'index.html'.length);
    return url.slice(0, -'.html'.length);
};

function walk(dir) {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? walk(path) : [path];
    });
}

const paths = walk(OUT).sort();

/**
 * `{ url, fetch, bytes }` rather than a bare url: `fetch` is where to ask for it (above), and the
 * size is so the worker can report a download the page can show.
 *
 * The size has to come from here. The worker could read `content-length` off each response instead,
 * but that is the COMPRESSED length where the host compresses and the decoded length where it does
 * not, so a total summed from it would be a different number from the bytes that actually arrive,
 * and the bar would end somewhere other than 100 %. The on-disk size is what the browser hands the
 * worker after decoding, on every host, which makes it the only total the parts can be counted
 * against.
 *
 * Counting files instead of bytes was the other option and it is not close: the ECU catalogue is a
 * handful of files that dwarf the rest, so a file-counted bar would sit still and then jump.
 */
const listed = paths
    .map((path) => ({ url: '/' + relative(OUT, path).split(sep).join('/'), path }))
    .filter(({ url }) => isAsset(url))
    .map(({ url, path }) => ({ url, fetch: fetchUrlOf(url), bytes: statSync(path).size }));

/**
 * The module tables, for a signed-in owner only (ACW, operator 2026-12-02; functions/_middleware.ts
 * `OWNER_ONLY`). Everyone else is answered 401 for them, so they cannot be in the all-or-nothing list
 * the app's own files are: one refusal would stop every visitor's install. They are their own list,
 * cached after the app's files only when the first of them comes back as itself (sw.template.js).
 *
 * The folder is looked for anywhere in the address, as the gate looks for it. `ownOnly` counts what
 * that rule takes from the app's own files: it must be none, or the gate would refuse a visitor a file
 * the app needs.
 */
const OWNER_DIRS = ['/ecu-data/', '/review/'];
const ownerOnly = (url) => OWNER_DIRS.some((dir) => url.toLowerCase().includes(dir));
const assets = listed.filter(({ url }) => !ownerOnly(url));
const ownerAssets = listed.filter(({ url }) => url.startsWith('/ecu-data/'));
const ownOnly = listed.filter(({ url }) => ownerOnly(url) && !url.startsWith('/ecu-data/'));
if (ownOnly.length > 0) {
    throw new Error(`gen-sw: ${ownOnly.length} of the app's own files have an owner-only folder in their address: ${ownOnly[0].url}`);
}

if (!assets.some(({ url }) => url === '/index.html')) {
    // Without the document there is no offline app, only a cache. Fail here rather than ship a
    // worker that installs cleanly and serves nothing.
    throw new Error('gen-sw: out/index.html is missing — did next build run?');
}

// Every document in the export, so the worker's navigate branch can resolve a deep link to the
// right one instead of always answering with the shell. See sw.template.js.
const documents = assets.map(({ url }) => url).filter((url) => url.endsWith('.html'));

// Hash the bytes, in a fixed order, with the name alongside the content so that moving a file to a
// new path counts as a change even if its bytes do not.
const digest = createHash('sha256');
for (const path of paths) {
    const url = '/' + relative(OUT, path).split(sep).join('/');
    if (!isAsset(url)) continue;
    // Both lists: a new data set is a new cache, as before the split.
    digest.update(url);
    digest.update(readFileSync(path));
}
const cacheName = `${CACHE_PREFIX}${digest.digest('hex').slice(0, 12)}`;

const worker = readFileSync(TEMPLATE, 'utf8')
    .replace("'__CACHE_NAME__'", JSON.stringify(cacheName))
    .replace('__DOCUMENTS__', JSON.stringify(documents, null, 4))
    .replace('__OWNER_ASSETS__', JSON.stringify(ownerAssets, null, 4))
    .replace('__ASSETS__', JSON.stringify(assets, null, 4));

for (const placeholder of ['__CACHE_NAME__', '__ASSETS__', '__OWNER_ASSETS__', '__DOCUMENTS__']) {
    // A template whose placeholder silently survived produces a worker that throws on load, which
    // presents as "the app has no offline cache" with nothing pointing here.
    if (worker.includes(placeholder)) throw new Error(`gen-sw: ${placeholder} was not substituted`);
}

writeFileSync(join(OUT, 'sw.js'), worker);

const bytes = assets.reduce((sum, { bytes: n }) => sum + n, 0);
const ownerBytes = ownerAssets.reduce((sum, { bytes: n }) => sum + n, 0);

console.log(
    `gen-sw: ${assets.length} assets (${documents.length} documents), ` +
    `${(bytes / 1024 / 1024).toFixed(1)} MB; owner-only ${ownerAssets.length} (${(ownerBytes / 1024 / 1024).toFixed(1)} MB); ` +
    `app files under an owner-only folder ${ownOnly.length}; cache ${cacheName}`
);
