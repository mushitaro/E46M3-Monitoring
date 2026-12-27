/**
 * What a live value is held against, so a recording can be judged as soon as it is taken.
 *
 * A limit comes from the car's own data or it is not here (owner, 2026-12-26: 「根拠が無いものは設定しては
 * いけません」). Three places were read for each value:
 *
 *  - the SGBDs (MSS54DS0, SMG2): targets, but no tolerance; the DME's value table has an empty RANGE column.
 *  - INPA's screens for the DME (MSS54M3.IPO): the ranges beside the bars are the bars' own scale.
 *  - the control units' programs. This is where the limits are: the constants the DME (CSL 0401, the same
 *    values in the owner's car) and SMG II (the program read out of the owner's car) compare with before
 *    they store a fault or send a warning.
 *
 * So a limit here says when the control unit itself calls the value a fault, or warns. It is not a line
 * between a healthy part and a tired one: inside it means "not a fault to the control unit", and `basis`
 * says what each one decides and which of the control unit's own conditions a recording cannot see.
 *
 * Looked for and not found, so no standard: the oil temperature (the program raises the idle speed from
 * 115 °C, `KL_LFR_N_TOG`, but calls no temperature a fault), SMG II's hydraulic and gearbox temperatures,
 * and `evan2`/`avan2` (the S54 has one intake and one exhaust camshaft).
 *
 * A value with no entry has NO standard, and the answer says that: silence would read as "fine". Add an
 * entry only with its source; never a figure of this app's own.
 *
 * Pure: samples in, verdicts out. A verdict is a reading against a figure, never a cause.
 */
import { sameQuantity } from './captureWindows.ts';
import { compare } from './criteria.ts';
import type { Clause } from './plan.ts';

export interface Standard {
    id: string;
    channel: string;
    /** Judge `channel - minus` in the same sample: a target against its actual, two sensors of one thing. */
    minus?: string;
    /** Only samples where all of these hold are judged. */
    when?: readonly Clause[];
    /** `mean` of what was judged, or `each` sample: the one furthest out, else the one nearest a limit. */
    stat: 'mean' | 'each';
    /** Below this is `low`; above `high` is `high`. */
    low?: number;
    high?: number;
    /** The limit itself is already outside (the program compares with "or equal"). */
    atLimit?: true;
    /** Two sensors: the gap allowed (second) at the smaller of the two readings (first), interpolated. */
    curve?: readonly (readonly [number, number])[];
    /** Not judged for this long after `when` begins to hold inside the recording: the engine has just started. */
    settleS?: number;
    /** The program smooths the value first: a first-order filter with this time constant. */
    smoothS?: number;
    /** Outside only when it was outside for `s` of some `withinS` seconds; what is told is the mean. */
    lasting?: { s: number; withinS: number };
    /** Readings that are low before the first one that is not are left out: a pump still building its pressure. */
    onceWithin?: true;
    /** From here up the car's own display is full: a statement about the display, not a fault. */
    fullFrom?: number;
    /** The value the DME holds before it has measured: samples of it before the first other value are no reading. */
    unmeasuredAt?: number;
    /** `program` — read out of a control unit's program by analysis; `basis` names the program and the constant. */
    source: 'program';
    basis: { ja: string; en: string };
}

/** What `basis` begins with: whose limit it is, and that crossing it is a fault to that control unit. */
const DME = (ja: string, en: string) => ({ source: 'program' as const, basis: { ja: `DME のプログラム（CSL 0401）：${ja}`, en: `The DME's program (CSL 0401): ${en}` } });
const SMG = (ja: string, en: string) => ({ source: 'program' as const, basis: { ja: `SMG II のプログラム（E46 M3 の一台から読んだもの）：${ja}`, en: `SMG II's program (read out of one E46 M3): ${en}` } });

const supply = (n: 1 | 2): Standard => ({
    id: `sensor-supply-${n}`,
    channel: `3:uext${n}m`,
    stat: 'each',
    low: 4.497,
    high: 5.513,
    atLimit: true,
    ...DME(
        '4.50 V 以下か 5.51 V 以上が続くと、センサ電源の故障として記録する（K_UEXTM_DIAG_MIN / MAX）',
        'stores a sensor supply fault when it stays at 4.50 V or below, or 5.51 V or above (K_UEXTM_DIAG_MIN / MAX)',
    ),
});
const lambda = (bank: 1 | 2): Standard => ({
    id: `lambda-${bank}`,
    channel: `19:la_f_regler${bank}`,
    when: [
        { channel: '3:tmot', op: '>=', value: 69 },
        { channel: '3:tmot', op: '<=', value: 100 },
        { channel: '3:n', op: '>', value: 0 },
    ],
    stat: 'mean',
    low: 0.82,
    high: 1.18,
    lasting: { s: 20, withinS: 44 },
    ...DME(
        '補正が 0.82 未満か 1.18 超の時間が 44 秒のうち 20 秒を超えると、燃料系の故障と判断する（K_KSD_…_LAM_MIN / MAX）。DME は学習値の変化も足し、回転と負荷の範囲も見る。条件は BMW の機能説明書で読んだもので、プログラムの処理では未確認',
        'takes it as a fuel system fault when the correction is below 0.82 or above 1.18 for more than 20 of 44 seconds (K_KSD_…_LAM_MIN / MAX). The DME also adds the change of the learned values and looks at the speed and load range. The conditions are from BMW\'s functional description, not confirmed in the program code',
    ),
});
const vanos = (cam: 'evan1' | 'avan1', ja: string, en: string): Standard => ({
    id: `vanos-${cam}`,
    channel: `35:${cam}_ist`,
    minus: `35:${cam}_soll`,
    when: [{ channel: '35:n', op: '>', value: 0 }],
    stat: 'each',
    low: -10,
    high: 10,
    // The longest wait for oil pressure after a start (KL_EVAN_T_DRUCK: 120 s at −30 °C, 40 s from 70 °C).
    settleS: 120,
    smoothS: 5,
    ...DME(
        `${ja}カムの実際の角度と目標の差を 5 秒の遅れでならした値が 10° を超えると、VANOS の故障として記録する（K_${cam.toUpperCase()}_XD_MAX）`,
        `stores a VANOS fault when the gap between the ${en} cam's actual and target angle, smoothed over 5 s, is over 10° (K_${cam.toUpperCase()}_XD_MAX)`,
    ),
});
const smg = (result: string) => `smg2:STATUS_IO_LESEN:${result}`;
const smgSupply = (n: 'A' | 'B'): Standard => ({
    id: `smg2-sensor-supply-${n.toLowerCase()}`,
    channel: smg(`STAT_USENS${n}_WERT`),
    stat: 'each',
    low: 4.493,
    high: 5.507,
    atLimit: true,
    ...SMG(`4.49 V 以下か 5.51 V 以上が続くと、センサ電源 ${n} の故障として記録する`, `stores a fault of sensor supply ${n} when it stays at 4.49 V or below, or 5.51 V or above`),
});

export const STANDARDS: readonly Standard[] = [
    {
        id: 'oil-level',
        channel: '3:tog_level_k',
        stat: 'mean',
        low: 82,
        fullFrom: 99,
        unmeasuredAt: 110,
        ...DME(
            '82 mm 未満で警告、99 mm で表示が満量、110 mm ちょうどは未測定。入れすぎの境目は分かっていない',
            'warning below 82 mm, display full at 99 mm, exactly 110 mm is not measured yet. No overfill limit is known',
        ),
    },
    {
        id: 'battery-running',
        channel: '3:ub',
        when: [{ channel: '3:n', op: '>', value: 0 }],
        stat: 'each',
        low: 8.9,
        high: 16,
        atLimit: true,
        settleS: 60,
        ...DME(
            '始動から 60 秒たったあとの 8.9 V 以下か、16.0 V 以上が続くと、電源電圧の故障として記録する（K_UB_ML_MIN、K_UB_DIAG_MAX）。充電が足りているかの境目ではない',
            'stores a supply voltage fault when it stays at 8.9 V or below from 60 s after the start, or at 16.0 V or above (K_UB_ML_MIN, K_UB_DIAG_MAX). It does not say whether the battery is being charged well',
        ),
    },
    {
        id: 'coolant',
        channel: '3:tmot',
        stat: 'mean',
        high: 117,
        atLimit: true,
        lasting: { s: 10, withinS: 10 },
        ...DME('117 °C 以上が 10 秒続くと、メーターに水温の警告を出す（K_TMOT_STA）', 'sends the coolant temperature warning to the cluster after 10 s at 117 °C or above (K_TMOT_STA)'),
    },
    supply(1),
    supply(2),
    {
        id: 'idle-speed',
        channel: '3:n',
        minus: '3:llr_n_soll',
        when: [
            { channel: '19:v', op: '==', value: 0 },
            // The DME's own word for idling (ZUSTAND_MOTOR, M_LL).
            { channel: '4:zustand_motor', op: '==', value: 4 },
            { channel: '3:tmot', op: '>=', value: 20 },
            { channel: '3:tmot', op: '<=', value: 110 },
        ],
        stat: 'mean',
        low: -200,
        high: 400,
        lasting: { s: 5, withinS: 5 },
        ...DME(
            '停車中のアイドルで、目標より 200 rpm を超えて低いか、400 rpm を超えて高い状態が 5 秒続くと、アイドル制御の故障として記録する（K_LFROBD_DNO / DNU）。DME は、アイドル制御のトルクが限界まで動いていることも条件にしていて、それは記録からは分からない',
            'stores an idle control fault when, idling at a standstill, the speed is more than 200 rpm below its target or more than 400 rpm above it for 5 s (K_LFROBD_DNO / DNU). The DME also asks that its idle torque control is at its end, which a recording cannot show',
        ),
    },
    {
        id: 'throttle-sensors',
        channel: '3:wdk1',
        minus: '3:wdk2',
        stat: 'each',
        curve: [[0, 4], [25, 6], [100, 10]],
        ...DME(
            '二つのスロットルセンサの差が、全閉で 4 %、開度 25 % で 6 %、全開で 10 % を超えて続くと、故障として記録する（KL_WDK_MAX_DIFF）',
            'stores a fault when the two throttle sensors stay further apart than 4 % closed, 6 % at 25 % opening, 10 % wide open (KL_WDK_MAX_DIFF)',
        ),
    },
    {
        id: 'pedal-sensors',
        channel: '3:pwg1',
        minus: '3:pwg2',
        stat: 'each',
        curve: [[0, 4], [50, 7], [100, 10]],
        ...DME(
            '二つのアクセルペダルセンサの差が、踏んでいないとき 4 %、50 % で 7 %、全開で 10 % を超えて続くと、故障として記録する（KL_PWG_MAX_DIFF）',
            'stores a fault when the two pedal sensors stay further apart than 4 % released, 7 % at 50 %, 10 % fully pressed (KL_PWG_MAX_DIFF)',
        ),
    },
    lambda(1),
    lambda(2),
    vanos('evan1', '吸気', 'intake'),
    vanos('avan1', '排気', 'exhaust'),
    {
        id: 'smg2-pressure',
        channel: smg('STAT_PHYD_WERT'),
        stat: 'each',
        low: 40,
        high: 88,
        onceWithin: true,
        ...SMG(
            '油圧がいったん上がったあとで 39.9 bar（変速の途中は 37.4 bar）を下回るか、88.8 bar を超えると、油圧の故障として記録する。読める値は小数を切り捨てた整数',
            'stores a hydraulic pressure fault when, once built up, it falls below 39.9 bar (37.4 bar during a shift) or goes above 88.8 bar. The value read is a whole number, rounded down',
        ),
    },
    {
        id: 'smg2-battery',
        channel: smg('STAT_UBAT_WERT'),
        stat: 'each',
        low: 6,
        high: 16,
        atLimit: true,
        ...SMG('6.0 V 以下か 16.0 V 以上が続くと、電源電圧の故障として記録する', 'stores a supply voltage fault when it stays at 6.0 V or below, or 16.0 V or above'),
    },
    smgSupply('A'),
    smgSupply('B'),
];

/** The standard a channel is judged by, itself or the same quantity read from another block; null for none. */
export function standardFor(channel: string): Standard | null {
    const same = sameQuantity(channel);
    return STANDARDS.find((s) => same.includes(s.channel)) ?? null;
}

/**
 * `ok` within its limits · `low` / `high` outside them · `full` at the top of the car's display ·
 * `unmeasured` the DME had not measured yet · `no-samples` recorded, but never under the standard's
 * condition, without a channel it needs (`needs`), or past a limit but not recorded long enough to say
 * whether it stayed there: no verdict, which is not a pass.
 */
export type StandardVerdict = 'ok' | 'low' | 'high' | 'full' | 'unmeasured' | 'no-samples';

export interface StandardResult {
    id: string;
    channel: string;
    verdict: StandardVerdict;
    /** What was judged, of the value or of the gap to `minus` (`stat`). */
    value: number | null;
    n: number;
    stat: Standard['stat'];
    minus?: string;
    when?: readonly Clause[];
    /** The limits `value` was held against; for a `curve`, those at the two readings it was taken from. */
    low?: number;
    high?: number;
    atLimit?: true;
    lasting?: Standard['lasting'];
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

/** Readings further apart than this are two stretches: nothing is known of the time between them. */
const GAP_S = 2;
/** A first-order filter has followed 99 % of a step after this many time constants. */
const FILTER_SETTLED = 4.6;
/** A value a rounding away from a limit is at it. */
const EPS = 0.001;

/** How long before a window the recording still counts towards it: the longest any standard looks back. */
const LEAD_S = Math.max(...STANDARDS.map((s) => (s.settleS ?? 0) + (s.smoothS ?? 0) * FILTER_SETTLED + (s.lasting?.withinS ?? 0)));

/** A curve's value at `x`, held at its ends. */
function interpolate(curve: readonly (readonly [number, number])[], x: number): number {
    if (x <= curve[0][0]) return curve[0][1];
    for (let i = 1; i < curve.length; i++) {
        const [x0, y0] = curve[i - 1];
        const [x1, y1] = curve[i];
        if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
    return curve[curve.length - 1][1];
}

type Side = 'low' | 'high' | null;

/** One value a standard is held against, with the limits as they were for it. */
interface Reading {
    time: number;
    value: number;
    low: number | undefined;
    high: number | undefined;
    side: Side;
    /** Before smoothing, on which side it was. */
    rawSide: Side;
    /** Seconds since its stretch began: `when` holding all along, with no gap. */
    held: number;
}

function sideOf(s: Standard, value: number, low?: number, high?: number): Side {
    if (low !== undefined && (s.atLimit ? value <= low + EPS : value < low)) return 'low';
    if (high !== undefined && (s.atLimit ? value >= high - EPS : value > high)) return 'high';
    return null;
}

/** A channel's value in a sample; its columns are looked up once, not once a sample. */
type Read = (channel: string) => (x: Sample) => number | undefined;

/** Every value a standard is held against, in time order; `unmeasured` when only the DME's starting value was there. */
function readingsOf(s: Standard, samples: readonly Sample[], read: Read): { readings: Reading[]; unmeasured: boolean } {
    const when = (s.when ?? []).map((c) => ({ ...c, read: read(c.channel) }));
    const actual = read(s.channel);
    const other = s.minus ? read(s.minus) : null;
    const readings: Reading[] = [];
    let measured = false;
    let unmeasured = false;
    /** When the stretch began; null while `when` does not hold. */
    let since: number | null = null;
    /** The recording showed `when` not holding before this stretch: it saw the engine start. */
    let sawStart = false;
    let last = 0;
    let smooth = 0;
    for (const x of samples) {
        const a = actual(x);
        const b = other ? other(x) : 0;
        if (a === undefined || b === undefined) continue;
        let missing = false;
        let held = true;
        for (const c of when) {
            const y = c.read(x);
            if (y === undefined) missing = true;
            else if (!compare(y, c.op, c.value)) held = false;
        }
        if (missing) continue;
        if (!held) {
            since = null;
            sawStart = true;
            continue;
        }
        // The value the DME starts from is no reading until it has once said another.
        if (!measured && a === s.unmeasuredAt) {
            unmeasured = true;
            continue;
        }
        measured = true;
        const raw = a - b;
        const limit = s.curve ? interpolate(s.curve, Math.min(a, b)) : null;
        const low = limit === null ? s.low : -limit;
        const high = limit === null ? s.high : limit;
        const rawSide = sideOf(s, raw, low, high);
        const dt = x.time - last;
        last = x.time;
        if (since === null || dt > GAP_S) {
            if (since !== null) sawStart = false;
            since = x.time;
            // What the filter held before is not known: a first value past a limit has to stay there to count.
            smooth = rawSide === null ? raw : 0;
        } else if (s.smoothS) smooth += (raw - smooth) * (1 - Math.exp(-dt / s.smoothS));
        const lasted = x.time - since;
        if (sawStart && lasted < (s.settleS ?? 0)) continue;
        const value = s.smoothS ? smooth : raw;
        readings.push({ time: x.time, value, low, high, side: s.smoothS ? sideOf(s, value, low, high) : rawSide, rawSide, held: lasted });
    }
    if (!s.onceWithin) return { readings, unmeasured };
    const up = readings.findIndex((r) => r.side !== 'low');
    return { readings: up > 0 ? readings.slice(up) : readings, unmeasured };
}

const meanOf = (rs: readonly Reading[]) => rs.reduce((sum, r) => sum + r.value, 0) / rs.length;

/** The readings of the first time, ending in the window, that was outside for as long as `lasting` asks. */
function outsideForLong(readings: readonly Reading[], { s, withinS }: { s: number; withinS: number }, from: number): { side: Side; readings: Reading[] } | null {
    for (const side of ['low', 'high'] as const) {
        /** The spans between two neighbouring readings that were both outside on this side. */
        const spans: { from: number; to: number; at: Reading }[] = [];
        let head = 0;
        let total = 0;
        for (let i = 1; i < readings.length; i++) {
            const r = readings[i];
            const before = readings[i - 1];
            if (r.held === 0) {
                head = spans.length;
                total = 0;
                continue;
            }
            if (r.side !== side || before.side !== side) continue;
            spans.push({ from: before.time, to: r.time, at: r });
            total += r.time - before.time;
            const start = r.time - withinS;
            while (spans[head].to <= start) total -= spans[head].to - spans[head++].from;
            if (r.time >= from && total - Math.max(0, start - spans[head].from) >= s - EPS) return { side, readings: spans.slice(head).map((x) => x.at) };
        }
    }
    return null;
}

function judgeOne(s: Standard, samples: readonly Sample[], read: Read, from: number): Pick<StandardResult, 'verdict' | 'value' | 'n' | 'low' | 'high'> {
    const all = readingsOf(s, samples, read);
    const seen = all.readings.filter((r) => r.time >= from);
    const limits = { ...(s.low !== undefined ? { low: s.low } : {}), ...(s.high !== undefined ? { high: s.high } : {}) };
    if (seen.length === 0) return { verdict: all.unmeasured ? 'unmeasured' : 'no-samples', value: null, n: 0, ...limits };
    const n = seen.length;
    const longest = seen.reduce((m, r) => Math.max(m, r.held), 0);

    if (s.lasting) {
        const long = outsideForLong(all.readings, s.lasting, from);
        if (long?.side) return { verdict: long.side, value: meanOf(long.readings), n, ...limits };
        const open = seen.some((r) => r.side !== null) && longest < s.lasting.withinS;
        return { verdict: open ? 'no-samples' : 'ok', value: meanOf(seen), n, ...limits };
    }
    if (s.stat === 'mean') {
        const value = meanOf(seen);
        return { verdict: sideOf(s, value, s.low, s.high) ?? (s.fullFrom !== undefined && value >= s.fullFrom ? 'full' : 'ok'), value, n, ...limits };
    }
    /** Distance to the nearest limit; below zero past it. */
    const room = (r: Reading) => Math.min(r.value - (r.low ?? -Infinity), (r.high ?? Infinity) - r.value);
    const worst = seen.reduce((w, r) => (room(r) < room(w) ? r : w));
    const open = s.smoothS !== undefined && seen.some((r) => r.rawSide !== null) && longest < s.smoothS * FILTER_SETTLED;
    return {
        verdict: worst.side ?? (open ? 'no-samples' : 'ok'),
        value: worst.value,
        n,
        ...(worst.low !== undefined ? { low: worst.low } : {}),
        ...(worst.high !== undefined ? { high: worst.high } : {}),
    };
}

const round = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Judge a recording: every standard whose value was recorded, over the samples from `from` on. Hand in the
 * samples before it too: a limit that asks how long a value stayed there looks back past the window.
 */
export function judgeByStandards(recorded: readonly string[], samples: readonly Sample[], { from = -Infinity, table = STANDARDS }: { from?: number; table?: readonly Standard[] } = {}): Judged {
    const has = (c: string) => sameQuantity(c).some((x) => recorded.includes(x));
    const used = new Set<string>();
    const results: StandardResult[] = [];
    const near = from === -Infinity ? samples : samples.filter((x) => x.time >= from - LEAD_S);
    for (const s of table) {
        if (!has(s.channel)) continue;
        const parts = [s.channel, ...(s.minus ? [s.minus] : [])];
        parts.flatMap(sameQuantity).forEach((c) => used.add(c));
        const wanted = [...new Set([...parts, ...(s.when ?? []).map((c) => c.channel)])];
        const needs = wanted.filter((c) => !has(c));
        const read: Read = (c) => {
            const columns = sameQuantity(c).filter((x) => recorded.includes(x));
            return (x) => {
                for (const col of columns) {
                    const y = x.values[col];
                    if (typeof y === 'number' && Number.isFinite(y)) return y;
                }
                return undefined;
            };
        };
        const { verdict, value, n, low, high } = judgeOne(s, needs.length ? [] : near, read, from);
        results.push({
            id: s.id,
            channel: s.channel,
            verdict,
            value: value === null ? null : round(value),
            n,
            stat: s.stat,
            ...(s.minus ? { minus: s.minus } : {}),
            ...(s.when ? { when: s.when } : {}),
            ...(low !== undefined ? { low: round(low) } : {}),
            ...(high !== undefined ? { high: round(high) } : {}),
            ...(s.atLimit ? { atLimit: s.atLimit } : {}),
            ...(s.lasting ? { lasting: s.lasting } : {}),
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
