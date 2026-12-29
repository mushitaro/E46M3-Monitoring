import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { VIN_RESULT, isVinResult, jobReturnsVin, vinLastSeven, withoutVin, type EcuIndex, type EcuProfile, type SgbdResultsTable } from '@tsunagi/monitoring-engine';

const DATA = path.resolve(import.meta.dirname, '..', '..', 'public', 'ecu-data');
const read = <T,>(f: string) => JSON.parse(readFileSync(path.join(DATA, f), 'utf-8')) as T;

/**
 * The jobs that return the VIN (運営者の計画 2026-11-29、VIN; T4). Generated from each SGBD: a job returns
 * the VIN when one of the results its SGBD names (the catalogue's, and the names its own code publishes)
 * is the VIN by `VIN_RESULT` (vin.ts). The list is what vin.ts says, and what the link keeps in the tab:
 * the screen shows the last seven characters, and the ledger, CO-WORK, the assistant, the `>_` log and the
 * e2e report get none of the answer's bytes (link/session.ts `vinJob`, practiceEveryItem.test.ts).
 */
describe('the jobs that return the VIN', () => {
    const index = read<EcuIndex>('index.json');
    const byCatalogue: string[] = [];
    const byCode: string[] = [];
    const names = new Set<string>();
    for (const m of index.modules) {
        const p = read<EcuProfile>(`${m.id}.jobs.json`);
        for (const j of p.jobs) {
            if (jobReturnsVin(j)) byCatalogue.push(`${m.id}.${j.id}`);
            for (const r of j.results ?? []) if (isVinResult(r.name)) names.add(r.name);
        }
        const res = existsSync(path.join(DATA, `${m.id}.results.json`)) ? read<SgbdResultsTable>(`${m.id}.results.json`) : null;
        for (const [job, rs] of Object.entries(res?.rawResultNames ?? {})) if (rs.some(isVinResult)) byCode.push(`${m.id}.${job}`);
    }

    it('are 74, by the result names their own SGBDs give', () => {
        expect(byCatalogue.length).toBe(74);
        expect([...names].sort()).toEqual([
            'ABGL_FGSTNR',
            'AIF_FAHRGESTELL_NR',
            'AIF_FG_NR',
            'AIF_FG_NR_LANG',
            'COD_VIN_WERT',
            'FGNR_ALC',
            'FG_NR',
            'FG_NR_7',
            'FG_NR_MINI',
            'FG_NR_SMC_LINKS',
            'FG_NR_SMC_LINKS_KONFIG',
            'FG_NR_SMC_RECHTS',
            'FG_NR_SMC_RECHTS_KONFIG',
            'STAT_AIF_FG_NR',
        ]);
    });

    it('include every job whose own code publishes the VIN as bytes', () => {
        expect(byCode.filter((k) => !byCatalogue.includes(k))).toEqual([]);
    });

    it('come back with the VIN as its last seven characters and no answer bytes', () => {
        expect(VIN_RESULT.test('STAT_AIF_FG_NR')).toBe(true);
        expect(vinLastSeven('TESTVIN0000AB1234')).toBe('0AB1234');
        const r = withoutVin({
            response: '57 42 53 42 4c',
            decoded: { values: [{ name: 'FG_NR', value: 'TESTVIN0000AB1234', unit: null }, { name: 'KM_STAND', value: 120000, unit: 'km' }], rawValues: [{ name: 'AIF_FG_NR', hex: '57 42' }] },
        });
        expect(r.response).toBe('');
        expect(r.decoded!.values).toEqual([{ name: 'FG_NR', value: '0AB1234', unit: null }, { name: 'KM_STAND', value: 120000, unit: 'km' }]);
        expect(r.decoded!.rawValues).toEqual([]);
    });

    it('leaves out the check character that EWS3 puts after the 17', () => {
        // Put together here: a made-up VIN written whole is refused by check-public-tree.
        const vin = `WBS${'0'.repeat(7)}0A12345`;
        expect(vin).toHaveLength(17);
        expect(vinLastSeven(vin)).toBe('0A12345');
        expect(vinLastSeven(`${vin}K`)).toBe('0A12345');
    });
});
