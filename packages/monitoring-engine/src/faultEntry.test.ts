import { describe, expect, it } from 'vitest';
import type { ErrorMemoryEntry } from '@tsunagi/ds2-mss54';
import type { EcuProfile } from './ecuCatalog.ts';
import { faultEntries, faultSourceOfRaw, faultSourceOfScan, type FaultEntry } from './faultEntry.ts';
import { toSavedScan } from './faultState.ts';
import { PRACTICE_SMG2_SAFETY_LEVEL3 } from './practiceCar.ts';
import type { ScanRun } from './probe/scan.ts';
import { readFaultsByJob } from './sgbd/faultRead.ts';
import { answerFrame, type SgbdResultsTable } from './sgbd/results.ts';
import { HAVE_SHIPPED_DATA, readShipped } from './testing/shipped.ts';

/**
 * One fault in one shape, whichever way it was read (要望 #14). The morning's SMG II fault is the case
 * the design was written from: it must come out as what, present or stored, when, the conditions, the
 * count — named from SMG II's own tables, with the SGBD's German beside each name, and no severity.
 */
describe.skipIf(!HAVE_SHIPPED_DATA)('SMG II 0xB2, read by its own FS_LESEN', () => {
    const table = () => readShipped<SgbdResultsTable>('smg2.results.json');
    const profile = () => readShipped<EcuProfile>('smg2.jobs.json');
    const read = async () => {
        const r = await readFaultsByJob(table(), 'smg2', 0x32, async () => answerFrame(0x32, 0xa0, Uint8Array.from(PRACTICE_SMG2_SAFETY_LEVEL3)), () => false);
        expect(r.outcome).toBe('answered');
        return r;
    };

    it('practiceSmg2Fault: the practice bytes are what SMG II’s own job reads as the morning’s entry', async () => {
        const r = await read();
        expect(r.read.status).toBe('OKAY');
        expect(r.read.faults).toHaveLength(1);
        expect(r.read.faults[0]).toMatchObject({ code: 0xb2, text: 'Sicherheitskonzept Ebene 3' });
    });

    it('answers the questions, named from its own tables, the SGBD’s names kept beside', async () => {
        const r = await read();
        const [e] = faultEntries({ via: 'sgbd-job', faults: r.read.faults }, profile());
        expect(e).toMatchObject({ code: 0xb2, codeText: '0xB2', sgbdText: 'Sicherheitskonzept Ebene 3', via: 'sgbd-job', unverified: false, count: 1, sporadic: true, lamp: null });
        expect(e.name?.ja).toBe('安全コンセプト レベル3');
        // Present now is not said by this read: the SGBD writes "--" for a clear bit, not "nicht vorhanden".
        expect(e.present).toBeNull();
        // When: the odometer of each record.
        expect(e.when.map((c) => [c.set, c.value, c.unit])).toEqual([[1, 173480, 'km'], [2, 173480, 'km'], [3, 173480, 'km']]);
        expect(e.when[0]).toMatchObject({ number: 0x17, sgbd: 'Kilometerstand', name: { ja: '走行距離' } });
        const first = e.conditions.filter((c) => c.set === 1);
        const at = (sgbd: string) => first.find((c) => c.sgbd === sgbd);
        expect(at('Umgebungstemperatur')).toMatchObject({ value: 17, unit: 'Grad C', number: 0x1c, name: { ja: '外気温' } });
        expect(at('Spannungsversorgung Ubatt')).toMatchObject({ value: 11.35, unit: 'V' });
        expect(at('Fehlercode MU')).toMatchObject({ value: 5, unit: null });
        expect(at('Reset-Counter MU')).toMatchObject({ value: 1 });
        // Nothing of the SGBD's result names is left where a person reads.
        expect(JSON.stringify(e.conditions.map((c) => c.name))).not.toMatch(/F_UW/);
        expect(e.other.some((v) => /^F_UW\d/.test(v.name))).toBe(false);
        expect(e).not.toHaveProperty('severity');
    });

    it('a scan of it keeps the source and the fault read’s bytes, and not the IDENT it was chosen by', async () => {
        const r = await read();
        const run: ScanRun = {
            startedAt: 1,
            endedAt: 2,
            end: 'done',
            results: [{
                address: '0x32',
                modules: ['smg2'],
                outcome: 'answered',
                exchanges: [{ request: '32 04 00 36', response: '39 39 39' }, ...r.exchanges],
                sgbdFaults: { ...r.read, module: 'smg2' },
                variant: { sgbd: 'SMG2', moduleId: 'smg2', basis: 'identified' },
            }],
        };
        const m = toSavedScan(run).modules[0];
        expect(m.source).toEqual(faultSourceOfScan(run.results[0]));
        expect(m.reads?.map((x) => x.request)).toEqual(['32 05 04 01 32']);
        // The saved one asks the same questions as the fresh one.
        expect(faultEntries(m.source!, profile())).toEqual(faultEntries({ via: 'sgbd-job', faults: r.read.faults }, profile()));
    });
});

describe('the other readings, in the same shape', () => {
    const profile = {
        texts: [{ de: 'Fahrzeuggeschwindigkeit', ja: '車速', en: 'Vehicle speed' }, { de: 'Motordrehzahl', ja: 'エンジン回転数', en: 'Engine speed' }, { de: 'Kilometerstand', ja: 'Kilometerstand', en: '' }],
        faultText: [{ code: '0x2A', text: 0, env: ['0x00', '0x01', '0x00', '0x00'] }],
        envFields: [{ code: '0x00', text: 1, unit: '1/min', scale: 40 }, { code: '0x01', text: 2, unit: 'km', scale: 10 }],
    } as unknown as EcuProfile;

    it('MSS54: present and sporadic from its type byte, its freeze frames named and scaled', () => {
        const entry = { errorCode: 0x2a, errorType: 0xc8, frequencyCounter: 3, logisticsCounter: 7, environmentSets: [{ condition1: 20, condition2: 100, condition3: 0, condition4: 0, counter: 1 }] } as unknown as ErrorMemoryEntry;
        const [e] = faultEntries({ via: 'mss54-decoder', entries: [entry] }, profile);
        expect(e).toMatchObject({ codeText: '0x2A', present: true, presentFrom: 'mss54-type-bit', sporadic: true, count: 3, name: { ja: '車速' } });
        expect(e.conditions[0]).toMatchObject({ set: 1, value: 800, unit: '1/min', name: { ja: 'エンジン回転数' } });
        // A catalogue "translation" that is the German again is none.
        expect(e.when[0]).toMatchObject({ value: 1000, unit: 'km', name: { de: 'Kilometerstand', ja: null, en: null } });
        expect(e.other).toContainEqual({ name: 'logisticsCounter', value: 7, unit: null });
    });

    it('MSS54 without its catalogue: no condition is made of bytes nobody named', () => {
        const entry = { errorCode: 0x2a, errorType: 0x08, frequencyCounter: 1, logisticsCounter: 0, environmentSets: [{ condition1: 1, condition2: 2, condition3: 3, condition4: 4, counter: 1 }] } as unknown as ErrorMemoryEntry;
        const [e] = faultEntries({ via: 'mss54-decoder', entries: [entry] }, null);
        expect(e).toMatchObject({ codeText: '0x2A', name: null, conditions: [], when: [] });
    });

    it('the layout and the $58 estimate say they are not yet confirmed on a car', () => {
        const [l] = faultEntries({ via: 'fault-layout', faults: [{ code: '0x2A', count: 2, present: false }] }, profile);
        expect(l).toMatchObject({ unverified: true, present: false, presentFrom: 'layout-bit', count: 2, name: { ja: '車速' } });
        const [k] = faultEntries({ via: 'kwp-iso14230', dtcs: [{ code: '0x5d8c', status: 0x24 }] }, null);
        expect(k).toMatchObject<Partial<FaultEntry>>({ unverified: true, present: null, codeText: '0x5D8C', other: [{ name: 'status', value: '0x24', unit: null }] });
    });

    it('the warning lamp and present-or-stored as the MK60’s own words say them', () => {
        const [e] = faultEntries({
            via: 'sgbd-job',
            faults: [{ code: 0x5d8c, text: 'x', kinds: ['Fehler momentan nicht vorhanden, aber bereits gespeichert', 'Fehler wuerde das Aufleuchten einer Warnlampe verursachen'], values: [] }],
        }, null);
        expect(e).toMatchObject({ present: false, presentFrom: 'sgbd-kind-text', lamp: true, count: null, when: [], conditions: [] });
    });

    it('a module read on its own screen: the job first, then the layout, then the estimate', () => {
        expect(faultSourceOfRaw([{ jobFaults: { faults: [], status: 'OKAY', stopped: null } }])).toEqual({ via: 'sgbd-job', faults: [] });
        expect(faultSourceOfRaw([{ jobFaults: { faults: [], status: 'ERROR', stopped: null } }])).toBeNull();
        expect(faultSourceOfRaw([{ decoded: [] }])?.via).toBe('fault-layout');
        expect(faultSourceOfRaw([{ kwpDtcs: [] }])?.via).toBe('kwp-iso14230');
    });
});
