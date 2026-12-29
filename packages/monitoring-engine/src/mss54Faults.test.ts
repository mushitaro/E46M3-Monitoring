import { describe, expect, it } from 'vitest';
import { frameFrom } from './ds2Frame.ts';
import { mss54FaultsIn, readMss54Faults } from './mss54Faults.ts';

const entry = (code: number) => [code, 0x41, 2, 1, ...Array.from({ length: 18 }, (_, i) => (code + i * 7) & 0xff)];
const answer = (codes: number[]) => Uint8Array.from([0xa0, codes.length, ...codes.flatMap(entry)]);

describe('the fault memory of the MSS54', () => {
    it('is asked on until every fault it counted has come', async () => {
        const codes = Array.from({ length: 13 }, (_, i) => i + 1);
        const asked: number[][] = [];
        const read = await readMss54Faults({
            read: async (body) => {
                asked.push([...body]);
                return body[1] === 0 ? Uint8Array.of(0xa0, 13, 0x01, 0x02, 0x03, 0x04) : answer(codes.slice(body[1] - 1, body[1] + 10));
            },
        });
        expect(asked).toEqual([[4, 0], [4, 1], [4, 12]]);
        expect(read.entries.map((e) => [e.number, e.errorCode])).toEqual(codes.map((c) => [c, c]));
        expect(read.quickTest).toMatchObject({ status: 13, counterA: 0x0102, counterB: 0x0304 });
    });

    it('asks nothing more when it holds none', async () => {
        const asked: number[] = [];
        const read = await readMss54Faults({ read: async (body) => (asked.push(body[1]), Uint8Array.of(0xa0, 0, 0, 0, 0, 0)) });
        expect([asked, read.entries]).toEqual([[0], []]);
    });

    it('reads one kept answer, with the three times each fault was stored', async () => {
        const kept = [
            0x2a, 0x08, 0x03, 0x05,
            0x11, 0x22, 0x33, 0x44, 0x01, 0x00,
            0x55, 0x66, 0x77, 0x88, 0x00, 0x0a,
            0x99, 0xaa, 0xbb, 0xcc, 0x12, 0x34,
        ];
        expect(await mss54FaultsIn(frameFrom(0x12, Uint8Array.of(0xa0, 1, ...kept)))).toEqual([
            {
                source: 'errorMemory', number: 1, errorCode: 0x2a, errorType: 0x08, currentErrorType: null, currentFilter: null,
                frequencyCounter: 0x03, logisticsCounter: 0x05,
                environmentSets: [
                    { condition1: 0x11, condition2: 0x22, condition3: 0x33, condition4: 0x44, counter: 0x0100 },
                    { condition1: 0x55, condition2: 0x66, condition3: 0x77, condition4: 0x88, counter: 0x000a },
                    { condition1: 0x99, condition2: 0xaa, condition3: 0xbb, condition4: 0xcc, counter: 0x1234 },
                ],
            },
        ]);
        expect(await mss54FaultsIn(frameFrom(0x12, Uint8Array.of(0xa0, 0, 0)))).toEqual([]);
        await expect(mss54FaultsIn(frameFrom(0x12, answer([1]).slice(0, -1)))).rejects.toMatchObject({ code: 'PAYLOAD_TOO_SHORT' });
    });
});
