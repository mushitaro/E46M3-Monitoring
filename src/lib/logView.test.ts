import { describe, expect, it } from 'vitest';
import { filterCounts, filterLog, foldHex, mergeLog, type AiLogLine } from './logView';
import type { CommsLogLine } from '@tsunagi/monitoring-engine';

const link: CommsLogLine[] = [
    { t: 1, kind: 'tx', text: 'IDENT 32 04 00 36 (smg2)' },
    { t: 2, kind: 'rx', text: 'a0 12 34 56 78' },
    { t: 4, kind: 'warn', text: 'smg2: not sent — the car is moving' },
    { t: 5, kind: 'error', text: 'no answer' },
    { t: 6, kind: 'info', text: 'Disconnected.' },
];
const ai: AiLogLine[] = [
    { t: 2, kind: 'ai', text: 'monitoring_faults (smg2)' },
    { t: 3, kind: 'ai', text: 'monitoring_display' },
];

describe('the >_ log (canvas N4)', () => {
    it('is the link’s lines and the assistant’s in one column by time, the link’s first in a tie', () => {
        expect(mergeLog(link, ai).map((l) => `${l.t}${l.kind}`)).toEqual(['1tx', '2rx', '2ai', '3ai', '4warn', '5error', '6info']);
    });

    it('filters すべて・AI・エラー・送受, a refusal counted with the errors', () => {
        const all = mergeLog(link, ai);
        expect(filterLog(all, 'all')).toHaveLength(7);
        expect(filterLog(all, 'ai').map((l) => l.kind)).toEqual(['ai', 'ai']);
        expect(filterLog(all, 'error').map((l) => l.kind)).toEqual(['warn', 'error']);
        expect(filterLog(all, 'comms').map((l) => l.kind)).toEqual(['tx', 'rx']);
        expect(filterCounts(all)).toEqual({ all: 7, ai: 2, error: 2, comms: 2 });
    });

    it('folds the bytes away, and keeps the line as written for when it is opened', () => {
        const bytes = (n: number) => `<${n}>`;
        expect(foldHex('IDENT 32 04 00 36 (smg2)', bytes)).toEqual({ text: 'IDENT <4> (smg2)', raw: 'IDENT 32 04 00 36 (smg2)' });
        expect(foldHex('a0 12 34 56 78', bytes)).toEqual({ text: '<5>', raw: 'a0 12 34 56 78' });
        expect(foldHex('LENKWINKEL [1/2]: b8 29 f1 03 31 01 ff (to sas at 0x57)', bytes).text).toBe('LENKWINKEL [1/2]: <7> (to sas at 0x57)');
    });

    it('leaves words and short numbers alone', () => {
        const bytes = (n: number) => `<${n}>`;
        for (const s of ['no answer; once more after 500 ms of quiet', 'speed 0 km/h, CAN 12 km/h', 'Module mss54 at 0x12.', 'block 19: 10 bytes, needs 12', 'ab cd']) {
            expect(foldHex(s, bytes)).toEqual({ text: s, raw: null });
        }
    });
});
