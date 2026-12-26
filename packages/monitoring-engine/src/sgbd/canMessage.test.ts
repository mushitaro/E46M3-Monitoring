import { describe, expect, it } from 'vitest';
import { jobIndex, type EcuProfile } from '../ecuCatalog.ts';
import { EMPTY_LEDGER } from '../ledger.ts';
import { bestTelegram } from '../telegrams.ts';
import { HAVE_SHIPPED_DATA, readShipped, readShippedTable } from '../testing/shipped.ts';
import { readCanValues } from './canMessage.ts';
import { moduleChannels, moduleLogGate, moduleLogValues, type ModuleLogRead } from './logChannels.ts';
import { answerFrame, decodeRead, type SgbdResultsTable } from './results.ts';
import { traceSgbdJob } from './vm.ts';

const JOB = 'STATUS_CAN_EINSPRITZMENGE_LESEN';
const FRAME = '80 09 06 0a 03 00 00 00 86';
// Lamps 0, 0x0102 µl, the oil lamp, 90 °C, -, 107, -.
const MESSAGE = Uint8Array.from([0x00, 0x02, 0x01, 0x02, 138, 0x00, 107, 0x00]);

describe('the oil bytes of CAN 0x545 in the cluster’s answer', () => {
    it('reads level, lamp and temperature', () => {
        expect(readCanValues('kombi46r', JOB, 0xa0, MESSAGE).map((v) => v.value)).toEqual([107, 1, 90]);
    });

    it('leaves out what a short answer does not hold, and reads nothing from a refusal or another module', () => {
        expect(readCanValues('kombi46r', JOB, 0xa0, MESSAGE.slice(0, 4)).map((v) => v.name)).toEqual(['CAN545_OIL_LEVEL_LAMP']);
        expect(readCanValues('kombi46r', JOB, 0xa0, new Uint8Array(0))).toEqual([]);
        expect(readCanValues('kombi46r', JOB, 0xff, MESSAGE)).toEqual([]);
        expect(readCanValues('kombi46', JOB, 0xa0, MESSAGE)).toEqual([]);
    });
});

describe.skipIf(!HAVE_SHIPPED_DATA)('KOMBI46R’s slot 3 is 0x545, by its own code', () => {
    const profile = HAVE_SHIPPED_DATA ? readShipped<EcuProfile>('kombi46r.jobs.json') : null;
    const telegrams = HAVE_SHIPPED_DATA ? readShippedTable('kombi46r') : null;
    const results = HAVE_SHIPPED_DATA ? readShipped<SgbdResultsTable>('kombi46r.results.json') : null;

    it('its lamps job reads the same frame, with the lamps where 0x545 has them', () => {
        const j = results!.jobs.STATUS_CAN_SIGNALE_LESEN;
        const code = { code: Uint8Array.from(atob(j.code), (c) => c.charCodeAt(0)), base: j.base };
        const lamps = (message: number[]) => {
            const r = traceSgbdJob(code, { tables: results!.tables, reply: (_q, i) => answerFrame(0x80, 0xa0, i === 1 ? Uint8Array.from(message) : new Uint8Array(8)) });
            expect(Array.from(r.requests[1])).toEqual([0x80, 0x09, 0x06, 0x0a, 0x03, 0, 0, 0]);
            return r.run.results.filter((x) => x.name.endsWith('_EIN') && x.value.kind === 'int' && x.value.value === 1).map((x) => x.name);
        };
        expect(lamps([0x02, 0, 0, 0, 0, 0, 0, 0])).toEqual(['STAT_LAMPE_CHECK_ENGINE_EIN']);
        expect(lamps([0, 0, 0, 0x08, 0, 0, 0, 0])).toEqual(['STAT_LAMPE_UEBERTEMPERATUR_EIN']);
    });

    it('is offered to DATALOG on the frame the injection job already sends, moving too, beside the job’s own value', () => {
        const list = moduleChannels('kombi46r', { address: 0x80, profile: profile!, jobs: jobIndex(profile!), telegrams: telegrams!, results: results! }).filter((c) => c.job === JOB);
        expect(list.map((c) => c.result)).toEqual(['STAT_EINSPRITZMENGE_WERT', 'CAN545_OIL_LEVEL_RAW', 'CAN545_OIL_LEVEL_LAMP', 'CAN545_OIL_TEMPERATURE']);
        expect(list.slice(1).every((c) => c.ja.includes('推定') && c.name.includes('inferred'))).toBe(true);
        const read: ModuleLogRead = { module: 'kombi46r', address: 0x80, job: jobIndex(profile!).get(JOB)!, telegram: bestTelegram(telegrams!, JOB), results: results!, wanted: new Set(['STAT_EINSPRITZMENGE_WERT', 'CAN545_OIL_LEVEL_RAW']) };
        const sent = Uint8Array.from(FRAME.split(' '), (h) => parseInt(h, 16));
        expect(moduleLogGate(read, EMPTY_LEDGER, 'moving')).toEqual({ frame: sent });
        expect(moduleLogValues(read, sent, { address: 0x80, length: 12, controlOrStatus: 0xa0, payload: MESSAGE, checksum: 0 })).toEqual({
            [`kombi46r:${JOB}:STAT_EINSPRITZMENGE_WERT`]: 0x0102,
            [`kombi46r:${JOB}:CAN545_OIL_LEVEL_RAW`]: 107,
        });
        expect(decodeRead(results!, JOB, FRAME, answerFrame(0x80, 0xa0, MESSAGE))?.status).toBe('OKAY');
    });
});
