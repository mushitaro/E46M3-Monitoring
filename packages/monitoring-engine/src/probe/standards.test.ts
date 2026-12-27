import { describe, expect, it } from 'vitest';
import { MSS54_CHANNELS, type ChannelId } from '@tsunagi/ds2-mss54';
import { STANDARDS, judgeByStandards, standardFor } from './standards.ts';

type Values = Record<string, number | null>;
/** Samples `every` seconds apart from `from` on, each with the values `at(t)` gives. */
const every = (seconds: number, at: (t: number) => Values, step = 0.5, from = 0) =>
    Array.from({ length: Math.round(seconds / step) + 1 }, (_, i) => ({ time: from + i * step, values: at(from + i * step) }));
const verdict = (id: string, samples: { time: number; values: Values }[], from?: number) => {
    const recorded = [...new Set(samples.flatMap((s) => Object.keys(s.values)))];
    const r = judgeByStandards(recorded, samples, { from }).results.find((x) => x.id === id);
    if (!r) throw new Error(`${id} was not judged`);
    return r;
};
const oil = (...mm: number[]) => verdict('oil-level', mm.map((v, time) => ({ time, values: { '3:tog_level_k': v } })));
const PHYD = 'smg2:STATUS_IO_LESEN:STAT_PHYD_WERT';

describe('the table', () => {
    it('names only channels there are, and says whose program every limit came from', () => {
        expect(new Set(STANDARDS.map((s) => s.id)).size).toBe(STANDARDS.length);
        for (const s of STANDARDS) {
            for (const c of [s.channel, ...(s.minus ? [s.minus] : []), ...(s.when ?? []).map((w) => w.channel)]) {
                expect(MSS54_CHANNELS.has(c as ChannelId) || c.startsWith('smg2:STATUS_IO_LESEN:'), `${s.id}: ${c}`).toBe(true);
            }
            expect(s.low !== undefined || s.high !== undefined || s.curve !== undefined, s.id).toBe(true);
            expect(s.basis.ja, s.id).toMatch(/^(DME のプログラム（CSL 0401）|SMG II のプログラム（E46 M3 の一台から読んだもの）)：/);
            expect(s.basis.en, s.id).toMatch(/^(The DME's program \(CSL 0401\)|SMG II's program \(read out of one E46 M3\)): /);
        }
    });

    it('has no standard where the car\'s data gives no limit', () => {
        const none = ['3:toel', '3:pumg', '35:evan2_ist', '35:avan2_ist', 'smg2:STATUS_IO_LESEN:STAT_HYDRAULIKTEMPERATUR_WERT'];
        for (const c of none) expect(standardFor(c), c).toBeNull();
        expect(judgeByStandards(none, every(1, () => Object.fromEntries(none.map((c) => [c, 1]))))).toEqual({ results: [], noStandard: none });
        expect(standardFor('3:ub')?.id).toBe('battery-running');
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

describe('the supplies', () => {
    const ub = (volts: number, n = 800) => ({ '3:n': n, '3:ub': volts });

    it('judges the battery with the engine running, the limit itself outside', () => {
        expect(verdict('battery-running', every(5, () => ub(13.9)))).toMatchObject({ verdict: 'ok', value: 13.9 });
        expect(verdict('battery-running', every(5, () => ub(9)))).toMatchObject({ verdict: 'ok' });
        expect(verdict('battery-running', every(5, () => ub(8.9)))).toMatchObject({ verdict: 'low', low: 8.9, atLimit: true });
        expect(verdict('battery-running', every(5, () => ub(16)))).toMatchObject({ verdict: 'high', high: 16 });
        expect(verdict('battery-running', every(5, () => ub(11, 0)))).toMatchObject({ verdict: 'no-samples', value: null });
    });

    it('leaves the first minute after a start out, also when only the last seconds are asked for', () => {
        const start = every(100, (t) => ub(t < 60 ? 8.5 : 13.9, t < 5 ? 0 : 800));
        expect(verdict('battery-running', start)).toMatchObject({ verdict: 'ok' });
        expect(verdict('battery-running', start.filter((s) => s.time <= 30), 20)).toMatchObject({ verdict: 'no-samples', n: 0 });
    });

    it('tells the reading nearest a limit, and the one furthest past it', () => {
        const at = (...v: number[]) => verdict('sensor-supply-1', v.map((x, time) => ({ time, values: { '3:uext1m': x } })));
        expect(at(5, 4.7, 5.1)).toMatchObject({ verdict: 'ok', value: 4.7 });
        expect(at(5, 4.4, 4.2, 5.1)).toMatchObject({ verdict: 'low', value: 4.2 });
    });

    it('names what is missing instead of passing', () => {
        expect(verdict('battery-running', every(5, () => ({ '3:ub': 8 })))).toMatchObject({ verdict: 'no-samples', needs: ['3:n'] });
    });

    it('takes a condition from the same quantity in another block', () => {
        expect(verdict('battery-running', every(5, () => ({ '35:n': 900, '3:ub': 8 })))).toMatchObject({ verdict: 'low' });
    });
});

describe('a limit that has to last', () => {
    const hot = (from: number, to: number) => every(30, (t) => ({ '3:tmot': t >= from && t < to ? 118 : 90 }));

    it('calls the coolant hot after ten seconds at 117 °C, and not after nine', () => {
        expect(verdict('coolant', hot(10, 25))).toMatchObject({ verdict: 'high', value: 118 });
        expect(verdict('coolant', hot(10, 19))).toMatchObject({ verdict: 'ok' });
    });

    it('gives no verdict on a recording too short to say', () => {
        expect(verdict('coolant', every(4, () => ({ '3:tmot': 118 })))).toMatchObject({ verdict: 'no-samples', value: 118 });
        expect(verdict('coolant', every(4, () => ({ '3:tmot': 90 })))).toMatchObject({ verdict: 'ok', value: 90 });
    });

    it('looks back past the window it is asked about', () => {
        expect(verdict('coolant', every(30, () => ({ '3:tmot': 118 })), 28)).toMatchObject({ verdict: 'high' });
    });

    const idle = (n: number, extra: Values = {}) => ({ '3:n': n, '3:llr_n_soll': 850, '19:v': 0, '4:zustand_motor': 4, '3:tmot': 85, ...extra });

    it('judges the idle speed only while the DME says it idles', () => {
        expect(verdict('idle-speed', every(10, () => idle(700)))).toMatchObject({ verdict: 'ok', value: -150 });
        expect(verdict('idle-speed', every(10, () => idle(600)))).toMatchObject({ verdict: 'low', value: -250, low: -200 });
        expect(verdict('idle-speed', every(10, () => idle(1300)))).toMatchObject({ verdict: 'high', value: 450 });
        expect(verdict('idle-speed', every(10, () => idle(3000, { '4:zustand_motor': 8 })))).toMatchObject({ verdict: 'no-samples', n: 0 });
    });

    it('adds up twenty of 44 seconds for the lambda correction', () => {
        const at = (share: number) => every(60, (t) => ({ '19:la_f_regler1': t % 10 < share * 10 ? 1.25 : 1, '3:tmot': 85, '3:n': 2000 }), 0.25);
        expect(verdict('lambda-1', at(0.7))).toMatchObject({ verdict: 'high', high: 1.18 });
        expect(verdict('lambda-1', at(0.2))).toMatchObject({ verdict: 'ok' });
    });

    it('knows nothing of the time a gap leaves out', () => {
        const two = [...every(6, () => ({ '3:tmot': 118 })), ...every(6, () => ({ '3:tmot': 118 }), 0.5, 40)];
        expect(verdict('coolant', two)).toMatchObject({ verdict: 'no-samples' });
    });
});

describe('two sensors of one thing', () => {
    const pedal = (a: number, b: number) => verdict('pedal-sensors', [{ time: 0, values: { '3:pwg1': a, '3:pwg2': b } }]);

    it('allows a wider gap the further the pedal is pressed', () => {
        expect(pedal(0, 3.9)).toMatchObject({ verdict: 'ok', low: -4, high: 4 });
        expect(pedal(0, 4.1)).toMatchObject({ verdict: 'low', value: -4.1 });
        expect(pedal(56, 50)).toMatchObject({ verdict: 'ok', high: 7 });
        expect(pedal(33, 25)).toMatchObject({ verdict: 'high', high: 5.5 });
    });
});

describe('the camshafts', () => {
    const cam = (gap: (t: number) => number, running = () => true) =>
        (t: number) => ({ '35:n': running() ? 3000 : 0, '35:evan1_ist': 20 + gap(t), '35:evan1_soll': 20 });

    it('judges the gap as the DME smooths it: a move that lags for a moment is not a fault', () => {
        expect(verdict('vanos-evan1', every(40, cam((t) => (t >= 10 && t < 11 ? 30 : 0)), undefined))).toMatchObject({ verdict: 'ok' });
        expect(verdict('vanos-evan1', every(40, cam((t) => (t >= 10 ? 12 : 0))))).toMatchObject({ verdict: 'high', high: 10 });
        expect(verdict('vanos-evan1', every(40, cam(() => -9)))).toMatchObject({ verdict: 'ok', value: -9 });
    });

    it('gives no verdict when the gap is wide but the recording is short', () => {
        expect(verdict('vanos-evan1', every(3, cam(() => 12)))).toMatchObject({ verdict: 'no-samples' });
    });

    it('waits for the oil pressure after a start it saw', () => {
        const start = every(60, (t) => ({ '35:n': t < 2 ? 0 : 1000, '35:evan1_ist': 40, '35:evan1_soll': 20 }));
        expect(verdict('vanos-evan1', start)).toMatchObject({ verdict: 'no-samples', n: 0 });
    });

    it('leaves out a sample without one of the two', () => {
        const j = verdict('vanos-avan1', every(40, (t) => ({ '35:n': 3000, '35:avan1_ist': t % 1 ? null : 5, '35:avan1_soll': 20 })));
        expect(j).toMatchObject({ verdict: 'low', n: 41 });
    });
});

describe('SMG II', () => {
    const bar = (...v: number[]) => verdict('smg2-pressure', v.map((x, time) => ({ time, values: { [PHYD]: x } })));

    it('calls the pressure low below 40 and high above 88', () => {
        expect(bar(55, 70, 40)).toMatchObject({ verdict: 'ok', value: 40 });
        expect(bar(55, 39)).toMatchObject({ verdict: 'low', value: 39 });
        expect(bar(70, 89)).toMatchObject({ verdict: 'high' });
    });

    it('does not call a pump still building its pressure low, but one that never does', () => {
        expect(bar(5, 20, 45, 60)).toMatchObject({ verdict: 'ok', n: 2, value: 45 });
        expect(bar(5, 20, 20)).toMatchObject({ verdict: 'low', value: 5 });
    });
});

it('puts what is outside first and lists what has no standard', () => {
    const j = judgeByStandards(['3:tog_level_k', '3:uext1m', '3:pumg'], [{ time: 0, values: { '3:tog_level_k': 90, '3:uext1m': 5.6, '3:pumg': 1000 } }]);
    expect(j.results.map((r) => r.verdict)).toEqual(['high', 'ok']);
    expect(j.noStandard).toEqual(['3:pumg']);
});
