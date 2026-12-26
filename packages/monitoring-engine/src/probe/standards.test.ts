import { describe, expect, it } from 'vitest';
import { MSS54_CHANNELS, type ChannelId } from '@tsunagi/ds2-mss54';
import { STANDARDS, judgeByStandards, standardFor } from './standards.ts';

const run = (rows: Array<Record<string, number | null>>) => rows.map((values, time) => ({ time, values }));
const oil = (...mm: number[]) => judgeByStandards(['3:tog_level_k'], run(mm.map((v) => ({ '3:tog_level_k': v })))).results[0];

describe('the table', () => {
    it('names only live channels the DME has, says where every limit came from, and has a limit to judge by', () => {
        expect(new Set(STANDARDS.map((s) => s.id)).size).toBe(STANDARDS.length);
        for (const s of STANDARDS) {
            for (const c of [s.channel, ...(s.minus ? [s.minus] : []), ...(s.when ?? []).map((w) => w.channel)]) {
                expect(MSS54_CHANNELS.has(c as ChannelId), `${s.id}: ${c}`).toBe(true);
            }
            expect(s.basis.ja.length * s.basis.en.length, s.id).toBeGreaterThan(0);
            expect(s.low !== undefined || s.high !== undefined, s.id).toBe(true);
            // A guide figure is never worded as anything else.
            if (s.source === 'authored') expect(s.basis.ja, s.id).toMatch(/^アプリの目安/);
            else expect(s.basis.ja, s.id).toMatch(/プログラム/);
        }
    });

    it('finds a standard from the other block that carries the same quantity, and none where there is none', () => {
        expect(standardFor('3:tog_level_k')?.id).toBe('oil-level');
        expect(standardFor('35:n')?.id).toBe('idle-speed');
        expect(standardFor('3:pumg')).toBeNull();
    });
});

describe('the oil level', () => {
    it('warns below 82 mm, is within from 82, and the display is full from 99', () => {
        expect(oil(81, 81).verdict).toBe('low');
        expect(oil(82, 82).verdict).toBe('ok');
        expect(oil(98, 98).verdict).toBe('ok');
        expect(oil(99, 99).verdict).toBe('full');
    });

    it('reads a steady 110 as not measured, leaves the 110s before the first reading out, and keeps a later one', () => {
        expect(oil(110, 110, 110)).toMatchObject({ verdict: 'unmeasured', value: null });
        expect(oil(110, 110, 80, 80)).toMatchObject({ verdict: 'low', value: 80, n: 2 });
        expect(oil(100, 110, 120)).toMatchObject({ verdict: 'full', value: 110, n: 3 });
    });
});

describe('judging a recording', () => {
    it('judges the voltage only while the engine runs', () => {
        const j = judgeByStandards(['3:n', '3:ub'], run([{ '3:n': 0, '3:ub': 11 }, { '3:n': 800, '3:ub': 14 }]));
        expect(j.results.find((r) => r.id === 'battery-running')).toMatchObject({ verdict: 'ok', n: 1, value: 14 });
        const off = judgeByStandards(['3:n', '3:ub'], run([{ '3:n': 0, '3:ub': 11 }]));
        expect(off.results.find((r) => r.id === 'battery-running')).toMatchObject({ verdict: 'no-samples', value: null });
    });

    it('names what is missing instead of passing', () => {
        const j = judgeByStandards(['3:ub'], run([{ '3:ub': 9 }]));
        expect(j.results[0]).toMatchObject({ verdict: 'no-samples', needs: ['3:n'] });
    });

    it('takes a condition from the same quantity in another block', () => {
        const j = judgeByStandards(['35:n', '3:ub'], run([{ '35:n': 900, '3:ub': 12 }]));
        expect(j.results.find((r) => r.id === 'battery-running')?.verdict).toBe('low');
    });

    it('judges a target against its actual, sample by sample', () => {
        const j = judgeByStandards(['35:n', '35:avan1_ist', '35:avan1_soll'], run([{ '35:n': 3000, '35:avan1_ist': 10, '35:avan1_soll': 20 }, { '35:n': 3000, '35:avan1_ist': null, '35:avan1_soll': 20 }]));
        expect(j.results.find((r) => r.id === 'vanos-avan1')).toMatchObject({ verdict: 'low', value: -10, n: 1 });
    });

    it('puts what is outside first and lists what has no standard', () => {
        const j = judgeByStandards(['3:tog_level_k', '3:tmot', '3:pumg'], run([{ '3:tog_level_k': 90, '3:tmot': 120, '3:pumg': 1000 }]));
        expect(j.results.map((r) => r.verdict)).toEqual(['high', 'ok']);
        expect(j.noStandard).toEqual(['3:pumg']);
    });
});
