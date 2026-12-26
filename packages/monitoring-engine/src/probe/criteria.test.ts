import { describe, expect, it } from 'vitest';
import { judge } from './criteria.ts';
import type { Judge } from './plan.ts';

const samples = [12, 13, 14].map((v, t) => ({ t, values: { '3:ub': v } }));
const j = (provenance: Judge['provenance'], stat: Judge['stat'] = 'min'): Judge => ({ id: 'J1', channel: '3:ub', stat, op: '>=', value: 13, provenance });

describe('a judgement', () => {
    it('passes or fails against a threshold that says where it came from', () => {
        for (const p of ['program', 'sgbd', 'inpa', 'observed'] as const) expect(judge(j(p), samples), p).toMatchObject({ value: 12, pass: false });
        expect(judge(j('program', 'mean'), samples)).toMatchObject({ value: 13, pass: true });
    });

    it('gives the value and no verdict when the threshold has no source', () => {
        expect(judge(j('authored'), samples)).toMatchObject({ value: 12, n: 3, pass: null });
        expect(judge(j('authored', 'count'), samples)).toMatchObject({ value: 3, pass: null });
    });

    it('has no verdict without samples', () => {
        expect(judge(j('program'), [])).toMatchObject({ value: null, pass: null });
    });
});
