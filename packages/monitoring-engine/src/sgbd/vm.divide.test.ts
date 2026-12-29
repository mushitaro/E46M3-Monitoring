import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HAVE_SHIPPED_DATA, readShipped, SHIPPED_DATA } from '../testing/shipped.ts';
import { initialShm } from './jobFrame.ts';
import type { SgbdResultsTable } from './results.ts';
import { traceSgbdJob } from './vm.ts';

/**
 * Jobs that divide and use the remainder, against EdiabasLib's run of the same code on the same
 * answers: the dates of the programming record (AIF), EWS's check character, and the logins.
 *
 * Before 0.10.10 the interpreter left the divisor where the remainder belongs, and nothing noticed: the
 * recorded frames compare what a job SENDS, on answers of nothing but zeros.
 */
interface Case { module: string; job: string; exchanges: [string, string][]; results: [string, string][] }
const FILE = 'vm-divide.oracle.json';
const HAVE = HAVE_SHIPPED_DATA && existsSync(path.join(SHIPPED_DATA, FILE));

const tables = new Map<string, SgbdResultsTable>();
const tableOf = (m: string) => tables.get(m) ?? tables.set(m, readShipped<SgbdResultsTable>(`${m}.results.json`)).get(m)!;
const bytes = (h: string) => new Uint8Array(Buffer.from(h, 'hex'));
function trace(module: string, job: string, reply: (request: Uint8Array, i: number) => Uint8Array | null) {
    const t = tableOf(module);
    const j = t.jobs[job];
    return traceSgbdJob({ code: bytes(Buffer.from(j.code, 'base64').toString('hex')), base: j.base }, { tables: t.tables, shm: initialShm(t), padAnswers: true, maxSends: 300, reply });
}

describe.skipIf(!HAVE)('division as EdiabasLib does it', () => {
    const cases = HAVE ? readShipped<{ cases: Case[] }>(FILE).cases : [];

    it.each([...new Set(cases.map((c) => `${c.module} ${c.job}`))])('%s reads the same values', (id) => {
        for (const c of cases.filter((x) => `${x.module} ${x.job}` === id)) {
            // By address, as a module answers: a job may read one entry twice.
            const answers = new Map(c.exchanges);
            const { run } = trace(c.module, c.job, (q) => { const a = answers.get(Buffer.from(q).toString('hex')); return a ? bytes(a) : null; });
            for (const [name, text] of c.results) {
                const got = run.results.filter((r) => r.name === name).at(-1);
                expect(got && String(got.value.value).trim(), `${id} ${name}`).toBe(text.trim());
            }
        }
    });

    it('MSS54’s login key uses the byte the random number points at', () => {
        for (let k = 0; k < 40; k++) {
            const body = [0x12, 52, 0xa0, ...Array.from({ length: 48 }, (_, i) => 1 + (i * 37 + k * 11) % 255)];
            const t = [...body, body.reduce((a, b) => a ^ b, 0)];
            const { requests } = trace('mss54', 'SEED_KEY', () => Uint8Array.from(t));
            const r = requests[0][6];
            expect([...requests[1].slice(3)]).toEqual([0, 1, 2, 3].map((n) => (t[18 + n] + t[(r + n) % 46] + t[41 + n]) & 0xff));
        }
    });
});
