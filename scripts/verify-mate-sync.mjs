#!/usr/bin/env node
/**
 * The link to the car is made of two copies of other repositories, inside the engine's `src/`:
 *
 *   mate      TSUNAGI///Mate: the USB cable and the link (time, order, repeats)
 *   ds2-next  the telegrams: how a message is framed, judged and read, module by module
 *
 * This fails the build when a copy was edited here, because the edit would be lost at the next update
 * and missing in the other apps. It is also the one place where a newer version is taken in:
 *
 *   node scripts/verify-mate-sync.mjs                              compare with mate.vendor.json
 *   node scripts/verify-mate-sync.mjs --update mate <clone>        copy again from a clean checkout
 *   node scripts/verify-mate-sync.mjs --update ds2-next <clone>
 *
 * They sit inside the engine, not beside it as packages of their own: another app takes the engine in as
 * a git submodule, and a new package would have to be added to that app's lock file by hand.
 *
 * The comparison needs no checkout of the other repositories, so it also runs in the cloud.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const engine = fileURLToPath(new URL('../packages/monitoring-engine/', import.meta.url));
const manifestPath = join(engine, 'mate.vendor.json');
const NOTE = 'Written by scripts/verify-mate-sync.mjs --update. Change the other repository, not the copy.';

/** What is taken from each, and to where in the copy. */
const COPIES = {
    mate: {
        repository: 'https://github.com/mushitaro/mate-tsunagi',
        taken: { LICENSE: 'LICENSE', 'PROVENANCE.md': 'PROVENANCE.md', src: '.' },
    },
    // `src/` alone: the rest of that folder names BMW's data and stays in the private repository.
    'ds2-next': {
        repository: 'https://github.com/mushitaro/E46M3-Monitoring-data',
        taken: { 'ds2-next/src': '.' },
    },
};
const folder = (name) => join(engine, 'src', name);

function hashes(copy) {
    if (!existsSync(copy)) return {};
    const files = readdirSync(copy, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name).slice(copy.length + 1).replaceAll('\\', '/'))
        .sort();
    // Line endings are evened out: Git may check the same file out with CRLF on Windows.
    return Object.fromEntries(files.map((file) => [
        file,
        createHash('sha256').update(readFileSync(join(copy, file), 'utf8').replaceAll('\r\n', '\n')).digest('hex'),
    ]));
}

const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
const [flag, name, clone] = process.argv.slice(2);
if (flag === '--update') {
    const copy = COPIES[name];
    if (!copy || !clone) throw new Error(`--update takes ${Object.keys(COPIES).join(' or ')}, and the folder of its checkout`);
    const git = (...args) => execFileSync('git', ['-C', clone, ...args], { encoding: 'utf8' }).trim();
    if (git('status', '--porcelain')) throw new Error(`${clone} has uncommitted changes, so no commit describes the copy`);
    rmSync(folder(name), { recursive: true, force: true });
    for (const [from, to] of Object.entries(copy.taken)) cpSync(join(clone, from), join(folder(name), to), { recursive: true });
    manifest['//'] = NOTE;
    manifest[name] = { repository: copy.repository, commit: git('rev-parse', 'HEAD'), files: hashes(folder(name)) };
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
}

const wrong = Object.keys(COPIES).flatMap((copy) => {
    const expected = manifest[copy]?.files ?? {};
    const actual = hashes(folder(copy));
    return [...new Set([...Object.keys(expected), ...Object.keys(actual)])]
        .filter((file) => expected[file] !== actual[file])
        .map((file) => `${copy}/${file}`);
});
if (wrong.length > 0) {
    console.error(`[mate] a copy differs from packages/monitoring-engine/mate.vendor.json:\n  ${wrong.join('\n  ')}`);
    process.exit(1);
}
// Both carry the seam between them. Two versions of it would type-check and still not fit.
const [ours, theirs] = Object.keys(COPIES).map((copy) => manifest[copy]?.files['peer.ts']);
if (ours && theirs && ours !== theirs) {
    console.error('[mate] mate/peer.ts and ds2-next/peer.ts are two versions of the seam. Take in versions that belong together.');
    process.exit(1);
}
console.log(`[mate] ${Object.keys(COPIES).map((copy) => `${copy} ${manifest[copy]?.commit.slice(0, 7)}`).join(' and ')} match packages/monitoring-engine/mate.vendor.json.`);
