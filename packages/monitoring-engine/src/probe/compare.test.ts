import { describe, expect, it } from 'vitest';
import { channelStats, compareRuns, trend } from './compare.ts';
import { judge } from './criteria.ts';
import type { ProbeRun } from './executor.ts';

/** Two observations of the same car, as PROBE keeps them, and what changed between them. */
const run = (n: number, values: Array<Record<string, number | null>>, extra: Partial<ProbeRun> = {}) => ({
    planId: 'p',
    planV: 1,
    startedAt: n * 1000,
    endedAt: n * 1000 + values.length * 250,
    end: 'stopped' as const,
    samples: values.map((v, i) => ({ t: i / 4, values: v })),
    exchanges: [],
    captures: [],
    steps: [],
    judges: [],
    sessionId: 'rec-0001',
    n,
    ...extra,
});

describe('comparing two observations', () => {
    it('puts the value that moved most for its own spread first', () => {
        const a = run(1, [{ '3:n': 800, '3:tmot': 90 }, { '3:n': 820, '3:tmot': 90 }]);
        const b = run(2, [{ '3:n': 805, '3:tmot': 95 }, { '3:n': 815, '3:tmot': 95 }]);
        const c = compareRuns(a, b);
        expect(c.channels[0].channel).toBe('3:tmot');
        expect(c.channels[0].delta).toBe(5);
        expect(c.channels[1]).toMatchObject({ channel: '3:n', delta: 0 });
        expect(c.a).toMatchObject({ record: 'rec-0001', n: 1, samples: 2 });
    });

    it('says which channels only one run has, and leaves out values that were not read', () => {
        const c = compareRuns(run(1, [{ '3:n': 800, '19:v': null }]), run(2, [{ '3:n': 800, '22:ti': 3 }]));
        expect(c.onlyIn).toEqual({ a: [], b: ['22:ti'] });
        expect(c.channels.map((x) => x.channel)).toEqual(['3:n']);
    });

    it('compares learned values and every module’s fault answer', () => {
        const ex = (response: string) => [{ t: 0, step: 1, module: 'dsc_e46', what: 'FS_LESEN', request: '56 05 04 01 56', response, outcome: 'ok' as const, motion: 'parked' as const }];
        const a = run(1, [], { adaptations: { 'adapt:6:lu_adapt': 1.2 }, exchanges: ex('00') });
        const b = run(2, [], { adaptations: { 'adapt:6:lu_adapt': 1.7 }, exchanges: ex('01 5d 20') });
        const c = compareRuns(a, b);
        expect(c.adaptations).toEqual([{ key: 'adapt:6:lu_adapt', a: 1.2, b: 1.7, delta: 0.5 }]);
        expect(c.faults).toEqual([{ module: 'dsc_e46', what: 'FS_LESEN', a: '00', b: '01 5d 20', same: false }]);
    });
});

// What the guide's symptom topic rests on: a value's mean is over the whole run, so two drives differ
// in it by how they were driven; the same judgement under the same `where` compares one condition.
describe('comparing two drives under one condition', () => {
    const where = [{ channel: '3:n', op: '>' as const, value: 3000 }];
    const form = (w: typeof where) => ({
        v: 1,
        steps: [{ n: 1, do: 'x', kind: 'sample' as const, channels: ['3:n', '19:tz1'] }],
        judge: [{ id: 'J1', channel: '19:tz1', stat: 'mean' as const, where: w, op: '>=' as const, value: 20, provenance: 'authored' as const }],
    });
    const drive = (n: number, values: Array<Record<string, number>>, f: ReturnType<typeof form>) => {
        const r = run(n, values);
        return { ...r, judges: f.judge.map((j) => judge(j, r.samples)) };
    };
    const pulled = { '3:n': 4000, '19:tz1': 25 };
    const idling = { '3:n': 900, '19:tz1': 10 };

    it('shows no change in the judgement when only the share of idling differs, though the mean moves', () => {
        const f = form(where);
        const c = compareRuns(drive(1, [pulled, pulled, idling], f), drive(2, [pulled, idling, idling], f), { forms: { a: f, b: f } });
        expect(c.channels.find((x) => x.channel === '19:tz1')?.delta).toBe(-5);
        expect(c.judges).toEqual([{ id: 'J1', a: { value: 25, pass: true }, b: { value: 25, pass: true } }]);
    });

    it('has no value for a parked run, and no row at all for a different condition', () => {
        const f = form(where);
        const parked = compareRuns(drive(1, [idling, idling], f), drive(2, [pulled], f), { forms: { a: f, b: f } });
        expect(parked.judges).toEqual([{ id: 'J1', a: { value: null, pass: null }, b: { value: 25, pass: true } }]);
        const g = form([{ channel: '3:n', op: '>' as const, value: 5000 }]);
        expect(compareRuns(drive(1, [pulled], g), drive(2, [pulled], f), { forms: { a: g, b: f } }).judges).toEqual([]);
    });
});

describe('one value across the history', () => {
    it('gives each run’s statistics, oldest first, and null where a run did not read it', () => {
        const t = trend([run(1, [{ '3:tmot': 88 }]), run(2, []), run(3, [{ '3:tmot': 91 }])], ['3:tmot']);
        expect(t[0].points.map((p) => p.stats?.mean ?? null)).toEqual([88, null, 91]);
    });
});

describe('the statistics of a run in progress', () => {
    it('carries on from where it stopped as samples are added, with the same numbers as a fresh count', () => {
        const samples: ProbeRun['samples'] = [];
        const fresh = () => channelStats({ samples: samples.map((s) => ({ ...s })) });
        for (let i = 0; i < 50; i++) {
            samples.push({ t: i / 4, values: { '35:evan1_ist': 100 + (i % 7), '3:ub': i % 5 === 0 ? null : 13.5 + (i % 3) / 10 } });
            if (i % 9 === 0) expect(channelStats({ samples })).toEqual(fresh());
        }
        expect(channelStats({ samples })).toEqual(fresh());
        expect(channelStats({ samples }).get('35:evan1_ist')!.n).toBe(50);
    });

    it('counts afresh a list that became shorter', () => {
        const samples: ProbeRun['samples'] = [{ t: 0, values: { a: 1 } }, { t: 1, values: { a: 3 } }];
        expect(channelStats({ samples }).get('a')!.mean).toBe(2);
        samples.length = 1;
        expect(channelStats({ samples }).get('a')).toEqual({ n: 1, mean: 1, min: 1, max: 1 });
    });
});
