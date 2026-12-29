import { describe, expect, it } from 'vitest';
import type { Ds2Frame } from '@tsunagi/ds2-core';
import { entriesOfPages, nextFaultPage } from './faultPages.ts';
import { readFaultsByJob } from './sgbd/faultRead.ts';
import { answerFrame, type SgbdResultsTable } from './sgbd/results.ts';
import { HAVE_SHIPPED_DATA, readShipped } from './testing/shipped.ts';

const DME = 0x12;
const PER_ANSWER = 11;
/** A DME with faults 1 to `stored`, which gives as many to an answer as fit. */
const payloadOf = (stored: number, from: number) => {
    if (from === 0) return Uint8Array.of(stored, 0, 2, 0, 0);
    const codes = Array.from({ length: stored }, (_, i) => i + 1).slice(from - 1, from - 1 + PER_ANSWER);
    return Uint8Array.from([codes.length, ...codes.flatMap((code) => [code, 0x41, 1, 1, ...Array<number>(18).fill(0)])]);
};
const frame = (payload: Uint8Array) => ({ address: DME, length: payload.length + 4, controlOrStatus: 0xa0, payload, checksum: 0 }) as Ds2Frame;
const first = (): { payload: Uint8Array; hex: string }[] => [{ payload: Uint8Array.of(0), hex: '12 05 04 00 13' }, { payload: Uint8Array.of(1), hex: '12 05 04 01 12' }];

function readAll(stored: number) {
    const asked = first();
    const answers = asked.map((f) => frame(payloadOf(stored, f.payload[0])));
    for (let page = nextFaultPage(DME, asked, answers); page; page = nextFaultPage(DME, asked, answers)) {
        asked.push(page);
        answers.push(frame(payloadOf(stored, page.payload[0])));
    }
    return { sent: asked.map((f) => f.hex), entries: entriesOfPages(asked, answers) };
}

describe('the pages of the MSS54 fault memory', () => {
    it.each([0, 2, 11, 12, 13, 22, 24, 255])('%i faults all come, once each and in order', (stored) => {
        const numbers = Array.from({ length: stored }, (_, i) => i + 1);
        expect(readAll(stored).entries?.map((e) => [e.number, e.errorCode])).toEqual(numbers.map((n) => [n, n]));
    });

    it('stops at a page without an entry, whatever was counted', () => {
        const asked = first();
        expect(nextFaultPage(DME, asked, [frame(payloadOf(13, 0)), frame(Uint8Array.of(0, 0))])).toBeNull();
    });

    it('asks for no other page where the count was not asked', () => {
        const [, entries] = first();
        expect(nextFaultPage(DME, [entries], [frame(payloadOf(13, 1))])).toBeNull();
    });

    it.skipIf(!HAVE_SHIPPED_DATA)('sends what the module’s own job sends', async () => {
        const table = readShipped<SgbdResultsTable>('mss54.results.json');
        // Of its jobs that read the entries, this is the one whose code is in the data.
        const own = { ...table, jobs: { FS_LESEN: table.jobs.FS_LESEN_TEXT } };
        for (const stored of [0, 2, 11, 12, 13, 24]) {
            const read = await readFaultsByJob(own, 'mss54', DME, async (_control, payload) => answerFrame(DME, 0xa0, payloadOf(stored, payload[0])), () => false);
            expect(read).toMatchObject({ outcome: 'answered', read: { status: 'OKAY', stopped: null } });
            expect(readAll(stored).sent, `${stored} faults`).toEqual(read.exchanges.map((x) => x.request));
        }
    });
});
