import { describe, expect, it } from 'vitest';
import type { AdaptationRead, EcuProfile } from '@tsunagi/monitoring-engine';
import { adaptationTable, adaptationValue } from './adaptationTable';

const profile = {
    texts: [{ de: 'Lambdaregleradaption 1', ja: 'ラムダ制御適応1', en: 'Lambda controller adaptation 1' }],
    jobs: [{ id: 'STATUS_ADAPTIONSBLOCK_06', results: [{ name: 'STAT_LAA_REGLER1_WERT', type: 'real', role: 'value', comment: 0 }] }],
} as unknown as EcuProfile;

const block = (over: Partial<AdaptationRead>): AdaptationRead => ({
    selection: 6,
    name: 'Standard adaptions',
    values: [
        { symbol: 'laa_regler1', name: 'Lambda regulator adaptation 1', de: 'Lambdaregleradaption 1', unit: '', group: 'Lambda', sgbdResult: 'STAT_LAA_REGLER1_WERT', value: 0.0123 },
        { symbol: 'n_max', name: 'Maximum rpm reached', de: 'erreichte Maximaldrehzahl in 1/min', unit: 'rpm', group: 'Limits', value: 8000 },
    ],
    payloadLength: 96,
    requiredLength: 96,
    short: false,
    error: null,
    at: 1000,
    ...over,
});

describe('adaptationTable (canvas M5)', () => {
    it('names each value by the module’s own text for its SGBD result, then the SGBD German', () => {
        const t = adaptationTable([block({})], profile)!;
        expect(t.entries.map((e) => e.name.ja)).toEqual(['ラムダ制御適応1', 'erreichte Maximaldrehzahl in 1/min']);
        expect(t.entries[0].name.en).toBe('Lambda controller adaptation 1');
        expect(t.at).toBe(1000);
    });

    it('keeps a block the module refused out of the values, and says so', () => {
        const t = adaptationTable([block({}), block({ selection: 22, values: [], error: 'refused', at: 2000 })], profile)!;
        expect(t.entries).toHaveLength(2);
        expect(t.failed).toEqual([{ block: 22, error: 'refused' }]);
        expect(t.at).toBe(2000);
    });

    it('writes whole numbers whole and the rest to three places', () => {
        expect(adaptationValue(8000)).toBe('8000');
        expect(adaptationValue(0.0123)).toBe('0.012');
        expect(adaptationValue(null)).toBe('—');
    });

    it('is nothing before a read', () => {
        expect(adaptationTable(null, profile)).toBeNull();
    });
});
