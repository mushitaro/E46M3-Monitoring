/**
 * What a live value is held against, so a recording can be judged as soon as it is taken.
 *
 * A limit comes from BMW's own files or it is not here (owner, 2026-12-26: 「それもSGBDからとってよ」). The
 * DME's SGBD (MSS54DS0) publishes none for a live value: its value table's RANGE column is empty in all 80
 * rows, and no result comment states a minimum or a maximum. It names targets (VANOS, idle speed) but no
 * tolerance. INPA's own screens for this DME (MSS54M3.IPO, read 2026-12-26 at the owner's choice) carry a
 * valid range beside each bar's scale, but for every live value they show the two are the same (voltage
 * 0 to 18 V, coolant to 120 °C): the bar's scale, not a limit. The one real range there, uneven running
 * 0 to 1.5 % per cylinder, is of a job DATALOG does not record. So this app's guide figures for voltage,
 * temperatures, sensors, lambda and VANOS were removed, and those values have no standard. The one entry
 * left says where it is from:
 *
 *  - `program` — read out of a DME program by analysis. It is that program's own threshold, not a
 *                measurement on this car, and `basis` names the program. It is not from the SGBD.
 *
 * A value with no entry has NO standard, and the answer says that: silence would read as "fine". Add an
 * entry only with its source; never a figure of this app's own.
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
    source: 'program';
    basis: { ja: string; en: string };
}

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
export function judgeByStandards(recorded: readonly string[], samples: readonly Sample[], table: readonly Standard[] = STANDARDS): Judged {
    const has = (c: string) => sameQuantity(c).some((x) => recorded.includes(x));
    const used = new Set<string>();
    const results: StandardResult[] = [];
    for (const s of table) {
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
