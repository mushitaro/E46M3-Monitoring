/**
 * What a live value is held against, so a recording can be judged as soon as it is taken.
 *
 * Every standard says where its limits came from, and the answer carries it:
 *
 *  - `program`  — read out of a DME program by analysis. It is that program's own threshold, not a
 *                 measurement on this car, and `basis` names the program.
 *  - `authored` — this app's own guide figure. Nobody can trace it to BMW, and it is said to be one.
 *
 * A value with no entry has NO standard, and the answer says that: silence would read as "fine". Add
 * an entry only with its basis; do not turn a guess into `program`.
 *
 * Pure: samples in, verdicts out. A verdict is a reading against a figure, never a cause.
 */
import { sameQuantity } from './captureWindows.ts';
import { holds } from './criteria.ts';
import type { Clause } from './plan.ts';

export interface Standard {
    id: string;
    channel: string;
    /** Judge `channel - minus` in the same sample: a target against its actual, two sensors of one thing. */
    minus?: string;
    /** Only samples where all of these hold are judged. */
    when?: readonly Clause[];
    stat: 'mean' | 'max';
    /** Below this is `low`; above `high` is `high`. */
    low?: number;
    high?: number;
    /** From here up the car's own display is full: a statement about the display, not a fault. */
    fullFrom?: number;
    /** The value the DME holds before it has measured: samples of it before the first other value are no reading. */
    unmeasuredAt?: number;
    source: 'program' | 'authored';
    basis: { ja: string; en: string };
}

const RUNNING: readonly Clause[] = [{ channel: '3:n', op: '>=', value: 500 }];
const IDLE: readonly Clause[] = [
    { channel: '19:v', op: '==', value: 0 },
    { channel: '3:n', op: '>=', value: 500 },
    { channel: '3:n', op: '<=', value: 1200 },
];
const GUIDE = (ja: string, en: string) => ({ source: 'authored' as const, basis: { ja: `アプリの目安：${ja}`, en: `This app's guide figure: ${en}` } });
const vanos = (cam: string): Standard => ({
    id: `vanos-${cam}`,
    channel: `35:${cam}_ist`,
    minus: `35:${cam}_soll`,
    when: [{ channel: '35:n', op: '>=', value: 500 }],
    stat: 'mean',
    low: -5,
    high: 5,
    ...GUIDE('カムの実角と目標角の差の平均', "the mean gap between the cam's actual and target angle"),
});

export const STANDARDS: readonly Standard[] = [
    {
        id: 'oil-level',
        channel: '3:tog_level_k',
        stat: 'mean',
        low: 82,
        fullFrom: 99,
        unmeasuredAt: 110,
        source: 'program',
        basis: {
            ja: 'DME のプログラム CSL 0401 の解析：82 mm 未満で警告、99 mm で表示が満量、110 mm ちょうどは未測定。入れすぎの境目は分かっていない',
            en: 'Analysis of the DME program CSL 0401: warning below 82 mm, display full at 99 mm, exactly 110 mm is not measured yet. No overfill limit is known',
        },
    },
    { id: 'battery-running', channel: '3:ub', when: RUNNING, stat: 'mean', low: 13, high: 14.8, ...GUIDE('エンジンが回っているときの電圧', 'voltage with the engine running') },
    { id: 'coolant', channel: '3:tmot', stat: 'max', high: 110, ...GUIDE('水温の上限', 'upper coolant temperature') },
    { id: 'oil-temperature', channel: '3:toel', stat: 'max', high: 130, ...GUIDE('油温の上限', 'upper oil temperature') },
    { id: 'sensor-supply-1', channel: '3:uext1m', stat: 'mean', low: 4.75, high: 5.25, ...GUIDE('センサ電源 5 V の ±5 %', 'the 5 V sensor supply, ±5 %') },
    { id: 'sensor-supply-2', channel: '3:uext2m', stat: 'mean', low: 4.75, high: 5.25, ...GUIDE('センサ電源 5 V の ±5 %', 'the 5 V sensor supply, ±5 %') },
    { id: 'idle-speed', channel: '3:n', minus: '3:llr_n_soll', when: IDLE, stat: 'mean', low: -100, high: 100, ...GUIDE('停車・アイドルの回転と目標の差の平均', 'the mean gap between idle speed and its target, stationary') },
    { id: 'throttle-sensors', channel: '3:wdk1', minus: '3:wdk2', stat: 'mean', low: -3, high: 3, ...GUIDE('スロットルの二つのセンサの差の平均', 'the mean gap between the two throttle sensors') },
    { id: 'pedal-sensors', channel: '3:pwg1', minus: '3:pwg2', stat: 'mean', low: -3, high: 3, ...GUIDE('ペダルの二つのセンサの差の平均', 'the mean gap between the two pedal sensors') },
    { id: 'lambda-1', channel: '19:la_f_regler1', stat: 'mean', low: 0.9, high: 1.1, ...GUIDE('空燃比の補正 ±10 %', 'lambda correction, ±10 %') },
    { id: 'lambda-2', channel: '19:la_f_regler2', stat: 'mean', low: 0.9, high: 1.1, ...GUIDE('空燃比の補正 ±10 %', 'lambda correction, ±10 %') },
    vanos('evan1'),
    vanos('evan2'),
    vanos('avan1'),
    vanos('avan2'),
];

/** The standard a channel is judged by, itself or the same quantity read from another block; null for none. */
export function standardFor(channel: string): Standard | null {
    const same = sameQuantity(channel);
    return STANDARDS.find((s) => same.includes(s.channel)) ?? null;
}

/**
 * `ok` within its limits · `low` / `high` outside them · `full` at the top of the car's display ·
 * `unmeasured` the DME had not measured yet · `no-samples` recorded, but never under the standard's
 * condition, or without a channel it needs (`needs`): no verdict, which is not a pass.
 */
export type StandardVerdict = 'ok' | 'low' | 'high' | 'full' | 'unmeasured' | 'no-samples';

export interface StandardResult {
    id: string;
    channel: string;
    verdict: StandardVerdict;
    /** What was judged: the mean or the maximum, of the value or of the gap to `minus`. */
    value: number | null;
    n: number;
    stat: Standard['stat'];
    minus?: string;
    when?: readonly Clause[];
    low?: number;
    high?: number;
    fullFrom?: number;
    source: Standard['source'];
    basis: Standard['basis'];
    /** Channels the recording has to hold as well before this can be judged. */
    needs?: string[];
}

export interface Judged {
    /** Outside their limits first, then the rest in the table's order. */
    results: StandardResult[];
    /** Recorded channels nothing here is held against. */
    noStandard: string[];
}

interface Sample {
    time: number;
    values: Partial<Record<string, number | null>>;
}

/** Is this a reading outside its limits? */
export const isOutside = (v: StandardVerdict): boolean => v === 'low' || v === 'high';

/** Judge a recording: every standard whose value was recorded, over the samples given. */
export function judgeByStandards(recorded: readonly string[], samples: readonly Sample[]): Judged {
    const has = (c: string) => sameQuantity(c).some((x) => recorded.includes(x));
    const used = new Set<string>();
    const results: StandardResult[] = [];
    for (const s of STANDARDS) {
        if (!has(s.channel)) continue;
        const parts = [s.channel, ...(s.minus ? [s.minus] : [])];
        parts.flatMap(sameQuantity).forEach((c) => used.add(c));
        const wanted = [...new Set([...parts, ...(s.when ?? []).map((c) => c.channel)])];
        const needs = wanted.filter((c) => !has(c));
        // Which recorded column carries each: resolved once, since a long drive is tens of thousands of samples.
        const from = wanted.map((c) => [c, sameQuantity(c).filter((x) => recorded.includes(x))] as const);
        let n = 0;
        let sum = 0;
        let max = -Infinity;
        let held = 0;
        for (const x of needs.length ? [] : samples) {
            const v: Record<string, number> = {};
            for (const [c, columns] of from)
                for (const col of columns) {
                    const y = x.values[col];
                    if (typeof y !== 'number' || !Number.isFinite(y)) continue;
                    v[c] = y;
                    break;
                }
            const a = v[s.channel];
            const b = s.minus ? v[s.minus] : 0;
            if (a === undefined || b === undefined || (s.when && !holds(s.when, v))) continue;
            // The value the DME starts from is no reading until it has once said another.
            if (n === 0 && a === s.unmeasuredAt) {
                held++;
                continue;
            }
            n++;
            sum += a - b;
            max = Math.max(max, a - b);
        }
        const value = n === 0 ? null : s.stat === 'max' ? max : sum / n;
        results.push({
            id: s.id,
            channel: s.channel,
            verdict:
                value === null
                    ? held > 0
                        ? 'unmeasured'
                        : 'no-samples'
                    : s.low !== undefined && value < s.low
                      ? 'low'
                      : s.high !== undefined && value > s.high
                        ? 'high'
                        : s.fullFrom !== undefined && value >= s.fullFrom
                          ? 'full'
                          : 'ok',
            value: value === null ? null : Math.round(value * 1000) / 1000,
            n,
            stat: s.stat,
            ...(s.minus ? { minus: s.minus } : {}),
            ...(s.when ? { when: s.when } : {}),
            ...(s.low !== undefined ? { low: s.low } : {}),
            ...(s.high !== undefined ? { high: s.high } : {}),
            ...(s.fullFrom !== undefined ? { fullFrom: s.fullFrom } : {}),
            source: s.source,
            basis: s.basis,
            ...(needs.length ? { needs } : {}),
        });
    }
    return {
        results: [...results.filter((r) => isOutside(r.verdict)), ...results.filter((r) => !isOutside(r.verdict))],
        noStandard: recorded.filter((c) => !used.has(c)),
    };
}
