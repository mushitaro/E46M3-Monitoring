#!/usr/bin/env node
/**
 * `packages/monitoring-engine/src/mate` is a copy of TSUNAGI///Mate: the USB cable and the link (time,
 * order, repeats). This fails the build when it was edited here, because the edit would be lost at the
 * next update and missing in the other apps. It is also the one place where a newer version is taken in:
 *
 *   node scripts/verify-mate-sync.mjs                     compare with mate.vendor.json
 *   node scripts/verify-mate-sync.mjs --update <clone>    copy again from a clean checkout
 *
 * It sits inside the engine, not beside it as a package of its own: another app takes the engine in as a
 * git submodule, and a new package would have to be added to that app's lock file by hand.
 *
 * The comparison needs no checkout of the other repository, so it also runs in the cloud.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const engine = fileURLToPath(new URL('../packages/monitoring-engine/', import.meta.url));
const manifestPath = join(engine, 'mate.vendor.json');
const folder = join(engine, 'src/mate');
const TAKEN = { LICENSE: 'LICENSE', 'PROVENANCE.md': 'PROVENANCE.md', src: '.' };

function hashes() {
    if (!existsSync(folder)) return {};
    const files = readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1).replaceAll('\\', '/'))
        .sort();
    // Line endings are evened out: Git may check the same file out with CRLF on Windows.
    return Object.fromEntries(files.map((file) => [
        file,
        createHash('sha256').update(readFileSync(join(folder, file), 'utf8').replaceAll('\r\n', '\n')).digest('hex'),
    ]));
}

const [flag, clone] = process.argv.slice(2);
if (flag === '--update') {
    if (!clone) throw new Error('--update takes the folder of a mate-tsunagi checkout');
    const git = (...args) => execFileSync('git', ['-C', clone, ...args], { encoding: 'utf8' }).trim();
    if (git('status', '--porcelain')) throw new Error(`${clone} has uncommitted changes, so no commit describes the copy`);
    rmSync(folder, { recursive: true, force: true });
    for (const [from, to] of Object.entries(TAKEN)) cpSync(join(clone, from), join(folder, to), { recursive: true });
    const manifest = {
        '//': 'Written by scripts/verify-mate-sync.mjs --update. Change the other repository, not the copy.',
        repository: 'https://github.com/mushitaro/mate-tsunagi',
        commit: git('rev-parse', 'HEAD'),
        files: hashes(),
    };
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
}

const { commit, files: expected } = JSON.parse(readFileSync(manifestPath, 'utf8'));
const actual = hashes();
const wrong = [...new Set([...Object.keys(expected), ...Object.keys(actual)])].filter((file) => expected[file] !== actual[file]);
if (wrong.length > 0) {
    console.error(`[mate] the copy differs from packages/monitoring-engine/mate.vendor.json:\n  ${wrong.join('\n  ')}`);
    process.exit(1);
}
console.log(`[mate] mate ${commit.slice(0, 7)} matches packages/monitoring-engine/mate.vendor.json.`);
