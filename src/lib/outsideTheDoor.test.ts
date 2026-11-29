/**
 * Every file the engine and the screens read from /ecu-data/ at run time must be one the platform's
 * engine door carries (functions/_lib/door.ts ENGINE_DATA_FILE), or be named in
 * scripts/outside-the-door.json — and then `deploy --data-from-door` refuses (scripts/deploy.mjs).
 *
 * The door's list is the platform's contract, copied byte for byte; it is not widened here. What this
 * holds is that the gap is never silent: a new runtime read outside the door fails here, and so does a
 * name left in the list after the door started carrying it.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ENGINE_DATA_FILE } from '../../functions/_lib/door';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const outside: string[] = JSON.parse(readFileSync(path.join(ROOT, 'scripts', 'outside-the-door.json'), 'utf8')).files;

function sources(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const p = path.join(dir, name);
        if (statSync(p).isDirectory()) return name === 'node_modules' ? [] : sources(p);
        return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
    });
}

/** The names passed to readEcuData, with a module id standing in for `${…}`. */
function runtimeReads(): Map<string, string> {
    const found = new Map<string, string>();
    for (const file of [...sources(path.join(ROOT, 'packages')), ...sources(path.join(ROOT, 'src'))]) {
        const text = readFileSync(file, 'utf8');
        for (const m of text.matchAll(/readEcuData\(\s*(['"`])([^'"`]+)\1/g)) {
            found.set(m[2].replace(/\$\{[^}]+\}/g, 'mss54'), path.relative(ROOT, file));
        }
    }
    return found;
}

describe('what the app reads at run time, and what the engine door carries', () => {
    const reads = runtimeReads();

    it('finds the reads (the scan is not empty)', () => {
        expect(reads.has('index.json')).toBe(true);
        expect(reads.has('mss54.telegrams.json')).toBe(true);
        expect(reads.has('job-frames.oracle.json')).toBe(true);
    });

    it('every runtime read is carried by the door or named outside it', () => {
        const silent = [...reads].filter(([name]) => !ENGINE_DATA_FILE.test(name) && !outside.includes(name));
        expect(silent).toEqual([]);
    });

    it('a name outside the door is one the app reads and the door still refuses', () => {
        for (const name of outside) {
            expect(reads.has(name), `${name} is no longer read`).toBe(true);
            expect(ENGINE_DATA_FILE.test(name), `${name} is carried by the door now: take it out of the list`).toBe(false);
        }
    });
});
