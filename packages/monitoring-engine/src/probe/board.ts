/**
 * The PROBE board: the parts the assistant places on the PROBE tab for a session, and the owner's
 * opening, closing and reordering of them (operator, 2026-11-02).
 *
 * The screen is variable in what it shows, not in how it draws it. The assistant chooses parts from
 * a fixed catalogue and says what each shows — a module, a run, the channels — and the tab draws
 * every value from its own data. The one part that carries the assistant's own words is `message`,
 * and it is drawn as the assistant's, so an estimate never wears a measurement's face.
 *
 * A board belongs to a session (a CO-WORK record) and is kept on this device only, beside MEMORY's
 * journal (the app's src/lib/probe/boardStore.ts). With nothing placed, the board is empty.
 *
 * Pure: the bridge and the view apply the same rules.
 */

import type { ProbeSample } from './criteria.ts';
import type { Judge, ProbeStep } from './plan.ts';
import { channelStats } from './compare.ts';

export const PART_KINDS = ['message', 'faults', 'scan', 'plan', 'judges', 'compare', 'values', 'graph'] as const;
export type PartKind = (typeof PART_KINDS)[number];

/**
 * graph: the numbers drawn large, side by side, in this order (owner, 2026-11-13: the target beside
 * the actual, the difference large, and — only when asked — the run's max, min and mean beside the
 * main one). `value` and `target` are the newest readings; `delta` is value − target; `max`, `min`
 * and `mean` are of the value since the run began.
 */
export const READOUTS = ['value', 'target', 'delta', 'max', 'min', 'mean'] as const;
export type Readout = (typeof READOUTS)[number];
/** What a graph shows large when the assistant has not said: the value, and its target when it has one. */
export const defaultReadouts = (channels: readonly string[] | undefined): Readout[] => ((channels?.length ?? 0) > 1 ? ['value', 'target'] : ['value']);

export const BOARD_LIMITS = {
    parts: 12,
    title: 60,
    text: 400,
    channels: 12,
    /** graph: the values beside the main one. */
    context: 6,
    /** graph: the window, seconds. */
    seconds: { min: 10, max: 300, default: 30 },
} as const;

/** What the assistant asks for: a kind and what to show. */
export interface PartSpec {
    kind: PartKind;
    /** A short heading of the assistant's. */
    title?: string;
    /** message: one or two sentences, the assistant's own words. */
    text?: string;
    /** faults: the module whose fault read to show (the module in session). */
    module?: string;
    /** judges, values, compare: the run (default: the session's last). */
    run?: number;
    /** compare: the earlier run — of this session, or of another (`record`). Default: the run
     *  before, else the last run of the session this one follows. */
    against?: { record?: string; run?: number };
    /** values, compare: only these channels. graph: the value to watch, then its target if it has one. */
    channels?: string[];
    /** graph: the values that say what the car was doing (engine speed, throttle), drawn small beside it. */
    context?: string[];
    /** graph: how many seconds the line shows, the newest at the right (default 30). */
    seconds?: number;
    /**
     * graph: how far from its target the value may be before its colour changes, in its own unit.
     * The assistant's number, and drawn as the assistant's; without it the colour does not change.
     */
    band?: number;
    /** graph: the numbers drawn large, in order (READOUTS). Default: defaultReadouts. */
    show?: Readout[];
}

export interface Part extends PartSpec {
    /** `p1`, `p2` … in the order placed on this board; never reused. */
    id: string;
    /** Placed by the assistant; opened, closed and moved by the owner. */
    open: boolean;
    at: number;
}

export interface Board {
    record: string;
    parts: Part[];
    /** The last id handed out. */
    seq: number;
}

export const emptyBoard = (record: string): Board => ({ record, parts: [], seq: 0 });

const RUN = (n: unknown) => n === undefined || (Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 99);
const MODULE = /^[a-z0-9_]{2,32}$/;
const RECORD = /^[0-9A-Za-z-]{8,64}$/;
/** A channel as a run records it — `19:v`, `adapt:6:lu_adapt`, or a module's read value `smg2:STATUS_IO_LESEN:STAT_…_WERT`. */
const CHANNEL = /^[A-Za-z0-9_:.*]{1,140}$/;
const text = (s: unknown, max: number) => typeof s === 'string' && s.trim().length > 0 && s.length <= max;

/** What is wrong with a part as asked for, in a sentence the assistant can act on — or null. */
export function partProblem(p: unknown): string | null {
    if (!p || typeof p !== 'object') return 'a part is an object with a kind';
    const x = p as Partial<PartSpec>;
    if (!PART_KINDS.includes(x.kind as PartKind)) return `part.kind must be one of ${PART_KINDS.join(', ')}`;
    if (x.title !== undefined && !text(x.title, BOARD_LIMITS.title)) return `part.title is up to ${BOARD_LIMITS.title} characters`;
    if (x.kind === 'message' && !text(x.text, BOARD_LIMITS.text)) return `a message part needs text, up to ${BOARD_LIMITS.text} characters`;
    if (x.kind !== 'message' && x.text !== undefined) return 'only a message part carries text: the tab draws every other part from its own data';
    if (x.module !== undefined && (typeof x.module !== 'string' || !MODULE.test(x.module))) return 'part.module must be a module id';
    if (!RUN(x.run)) return 'part.run must be a run number, from 1';
    if (x.against !== undefined) {
        const a = x.against;
        if (!a || typeof a !== 'object') return 'part.against is {record?, run?}';
        if (a.record !== undefined && (typeof a.record !== 'string' || !RECORD.test(a.record))) return 'part.against.record must be a session id';
        if (!RUN(a.run)) return 'part.against.run must be a run number, from 1';
    }
    if (x.kind === 'graph') {
        if (!Array.isArray(x.channels) || x.channels.length < 1 || x.channels.length > 2) return 'a graph part names channels: [the value, its target?] (35:evan1_ist, 35:evan1_soll)';
        if (x.context !== undefined && (!Array.isArray(x.context) || x.context.length > BOARD_LIMITS.context || !x.context.every((c) => typeof c === 'string' && CHANNEL.test(c)))) {
            return `part.context names up to ${BOARD_LIMITS.context} channels (3:n, 3:wdk)`;
        }
        const w = BOARD_LIMITS.seconds;
        if (x.seconds !== undefined && !(Number.isInteger(x.seconds) && x.seconds >= w.min && x.seconds <= w.max)) return `part.seconds is a whole number from ${w.min} to ${w.max}`;
        if (x.band !== undefined && !(typeof x.band === 'number' && Number.isFinite(x.band) && x.band > 0)) return 'part.band is a positive number, in the value’s own unit';
        if (x.band !== undefined && x.channels.length < 2) return 'part.band needs a target: channels: [the value, its target]';
        if (x.show !== undefined) {
            const problem = showProblem(x.show, x.channels);
            if (problem) return problem;
        }
    } else if (x.context !== undefined || x.seconds !== undefined || x.band !== undefined || x.show !== undefined) {
        return 'only a graph part takes context, seconds, band and show';
    }
    if (
        x.channels !== undefined &&
        (!Array.isArray(x.channels) || x.channels.length === 0 || x.channels.length > BOARD_LIMITS.channels || !x.channels.every((c) => typeof c === 'string' && CHANNEL.test(c)))
    ) {
        return `part.channels names 1-${BOARD_LIMITS.channels} channels (19:v, adapt:6:lu_adapt)`;
    }
    return null;
}

/** What is wrong with a graph's `show`, given its channels — or null. */
function showProblem(show: unknown, channels: readonly string[]): string | null {
    if (!Array.isArray(show) || show.length < 1 || show.length > READOUTS.length || !show.every((r) => READOUTS.includes(r as Readout))) {
        return `part.show lists 1-${READOUTS.length} of ${READOUTS.join(', ')}, in the order to draw them large`;
    }
    if (new Set(show).size !== show.length) return 'part.show names each readout once';
    if (channels.length < 2 && show.some((r) => r === 'target' || r === 'delta')) return 'part.show: target and delta need a target: channels: [the value, its target]';
    return null;
}

/**
 * Change which numbers a graph part on the board shows large (`show`), keeping its place, its
 * open or closed state and everything else about it. All or nothing, like `place`.
 */
export function setShow(board: Board, changes: readonly unknown[]): Board {
    const byId = new Map<string, Readout[]>();
    for (const c of changes) {
        if (!c || typeof c !== 'object') throw new Error('set is a list of {id, show}');
        const { id, show } = c as { id?: unknown; show?: unknown };
        const part = board.parts.find((p) => p.id === id);
        if (!part) throw new Error(`No part ${String(id)} on this board; monitoring_status lists the board.`);
        if (part.kind !== 'graph') throw new Error(`${part.id} is a ${part.kind} part; only a graph takes show`);
        const problem = showProblem(show, part.channels ?? []);
        if (problem) throw new Error(problem);
        byId.set(part.id, [...(show as Readout[])]);
    }
    return { ...board, parts: board.parts.map((p) => (byId.has(p.id) ? { ...p, show: byId.get(p.id) } : p)) };
}

/**
 * Place parts: after those on the board, or — `replace` — instead of them. `remove` takes part ids
 * off first. All or nothing: the first problem throws its sentence and the board is unchanged.
 */
export function place(board: Board, specs: readonly unknown[], opts: { replace?: boolean; remove?: readonly string[]; now: number }): { board: Board; placed: string[] } {
    for (const s of specs) {
        const problem = partProblem(s);
        if (problem) throw new Error(problem);
    }
    const unknown = (opts.remove ?? []).filter((id) => !board.parts.some((p) => p.id === id));
    if (unknown.length) throw new Error(`No part ${unknown.join(', ')} on this board; monitoring_status lists the board.`);
    const kept = opts.replace ? [] : board.parts.filter((p) => !(opts.remove ?? []).includes(p.id));
    if (kept.length + specs.length > BOARD_LIMITS.parts) {
        throw new Error(`A board holds ${BOARD_LIMITS.parts} parts; it has ${kept.length}. Remove some (remove) or start over (replace).`);
    }
    let seq = board.seq;
    const placed: Part[] = (specs as PartSpec[]).map((s) => ({ ...pick(s), id: `p${++seq}`, open: true, at: opts.now }));
    return { board: { record: board.record, parts: [...kept, ...placed], seq }, placed: placed.map((p) => p.id) };
}

/** Only the fields a part is made of: whatever else came with the call is not kept. */
function pick(s: PartSpec): PartSpec {
    const out: PartSpec = { kind: s.kind };
    if (s.title !== undefined) out.title = s.title.trim();
    if (s.text !== undefined) out.text = s.text.trim();
    if (s.module !== undefined) out.module = s.module;
    if (s.run !== undefined) out.run = s.run;
    if (s.against !== undefined) out.against = { ...(s.against.record ? { record: s.against.record } : {}), ...(s.against.run ? { run: s.against.run } : {}) };
    if (s.channels !== undefined) out.channels = [...s.channels];
    if (s.context !== undefined) out.context = [...s.context];
    if (s.seconds !== undefined) out.seconds = s.seconds;
    if (s.band !== undefined) out.band = s.band;
    if (s.show !== undefined) out.show = [...s.show];
    return out;
}

/** The owner opening or closing a part. */
export function toggle(board: Board, id: string): Board {
    return { ...board, parts: board.parts.map((p) => (p.id === id ? { ...p, open: !p.open } : p)) };
}

/** The owner moving a part one place up (-1) or down (+1). */
export function move(board: Board, id: string, by: -1 | 1): Board {
    const i = board.parts.findIndex((p) => p.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= board.parts.length) return board;
    const parts = [...board.parts];
    [parts[i], parts[j]] = [parts[j], parts[i]];
    return { ...board, parts };
}

/** The board as the assistant reads it back: what is on it, in the owner's order, and what is open. */
export function boardLine(board: Board): Array<{ id: string; kind: PartKind; title: string | null; open: boolean; show?: Readout[] }> {
    return board.parts.map((p) => ({ id: p.id, kind: p.kind, title: p.title ?? null, open: p.open, ...(p.kind === 'graph' ? { show: p.show ?? defaultReadouts(p.channels) } : {}) }));
}


/**
 * The channels a plan reads, out of those a run recorded: a block is read whole, but what it was read
 * for is what is shown (D2-4). Every recorded channel when the plan names none of them, or there is
 * no plan.
 */
export function plannedChannels(plan: { steps: readonly ProbeStep[]; judge?: readonly Judge[] } | null, recorded: readonly string[]): string[] {
    if (!plan) return [...recorded];
    const named = new Set<string>();
    for (const st of plan.steps) {
        if (st.kind === 'sample') st.channels.forEach((c) => named.add(c));
        if (st.kind === 'capture') st.condition.forEach((c) => named.add(c.channel));
    }
    for (const j of plan.judge ?? []) named.add(j.channel);
    const wanted = (k: string) => named.has(k) || [...named].some((c) => c.endsWith(':*') && k.startsWith(c.slice(0, -1)));
    const out = recorded.filter(wanted);
    return out.length > 0 ? out : [...recorded];
}

/** How many value cards PROBE's picture shows beside its own graph: a glance takes in six, not a whole block. */
export const AUTO_CARDS = 6;

/**
 * What PROBE's MULTI (the board's picture) shows — one answer for the screen and for the assistant
 * (#16, 2026-11-28: the screen drew its own graph and cards while the assistant was told the board
 * was empty). In this order: the first open graph part, large; the first open compare part that has
 * something to compare; a run in progress with no graph placed, as its own graph of the first planned
 * channel and cards of the next six (operator, 2026-11-12); the assistant's latest words; the first
 * open values part with a run to draw; otherwise nothing.
 */
export type BoardPicture =
    | { kind: 'graph'; part: Part }
    | { kind: 'compare'; part: Part }
    | { kind: 'auto'; run: number; graph: string; cards: string[] }
    | { kind: 'message'; part: Part }
    | { kind: 'values'; part: Part }
    | { kind: 'empty' };

export function boardPicture(
    board: Pick<Board, 'parts'> | null,
    ctx: {
        /** This session's run in progress, if one is. */
        recording: { n: number; samples: readonly ProbeSample[] } | null;
        /** The session's current plan, whose channels the picture draws. */
        plan: { steps: readonly ProbeStep[]; judge?: readonly Judge[] } | null;
        /** Whether a compare part has anything to compare (the view's own reading of the runs). */
        compares?: (p: Part) => boolean;
        /** Whether a values part has a run to draw. */
        hasRun?: (p: Part) => boolean;
    },
): BoardPicture {
    const parts = (board?.parts ?? []).filter((p) => p.open);
    const graph = parts.find((p) => p.kind === 'graph');
    if (graph) return { kind: 'graph', part: graph };
    const compare = parts.find((p) => p.kind === 'compare');
    if (compare && (ctx.compares?.(compare) ?? false)) return { kind: 'compare', part: compare };
    const rec = ctx.recording && ctx.recording.samples.length > 0 ? ctx.recording : null;
    if (rec) {
        const channels = plannedChannels(ctx.plan, [...channelStats({ samples: rec.samples as ProbeSample[] })].map(([k]) => k));
        if (channels.length > 0) return { kind: 'auto', run: rec.n, graph: channels[0], cards: channels.slice(1, 1 + AUTO_CARDS) };
    }
    const message = [...parts].reverse().find((p) => p.kind === 'message');
    if (message) return { kind: 'message', part: message };
    const values = parts.find((p) => p.kind === 'values');
    if (values && (ctx.hasRun?.(values) ?? false)) return { kind: 'values', part: values };
    return { kind: 'empty' };
}

/** The newest number of each channel in a run's samples. */
export function newestValues(samples: readonly ProbeSample[]): Map<string, number> {
    const out = new Map<string, number>();
    for (let i = samples.length - 1; i >= 0; i--) {
        for (const [k, v] of Object.entries(samples[i].values)) if (!out.has(k) && typeof v === 'number' && Number.isFinite(v)) out.set(k, v);
    }
    return out;
}

/** One value as the picture shows it: the newest, and the run's mean, low, high and count so far. */
export interface PictureValue {
    channel: string;
    value: number | null;
    mean: number | null;
    min: number | null;
    max: number | null;
    n: number;
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

function valuesOf(channels: readonly string[], samples: readonly ProbeSample[]): PictureValue[] {
    const stats = channelStats({ samples: samples as ProbeSample[] });
    const newest = newestValues(samples);
    return channels.map((channel) => {
        const s = stats.get(channel);
        const v = newest.get(channel);
        return {
            channel,
            value: v === undefined ? null : round3(v),
            mean: s ? round3(s.mean) : null,
            min: s ? round3(s.min) : null,
            max: s ? round3(s.max) : null,
            n: s?.n ?? 0,
        };
    });
}

/**
 * The picture as the assistant reads it back, with the numbers the screen draws: for its own graph
 * and cards, each channel's newest value and the run's mean, low and high so far. A placed part is
 * named by its id (the board lists it); `samples` are the run the picture draws, when it is the one
 * in progress or a stored run the caller found.
 */
export function pictureLine(
    pic: BoardPicture,
    samples: readonly ProbeSample[] | null,
): { kind: BoardPicture['kind']; part?: string; run?: number; graph?: PictureValue; cards?: PictureValue[]; values?: PictureValue[] } {
    switch (pic.kind) {
        case 'auto': {
            const [graph, ...cards] = valuesOf([pic.graph, ...pic.cards], samples ?? []);
            return { kind: 'auto', run: pic.run, graph, cards };
        }
        case 'graph':
            return { kind: 'graph', part: pic.part.id, ...(samples ? { values: valuesOf(pic.part.channels ?? [], samples) } : {}) };
        case 'values':
            return { kind: 'values', part: pic.part.id, ...(samples ? { values: valuesOf(pic.part.channels ?? [...channelStats({ samples: samples as ProbeSample[] }).keys()], samples).slice(0, BOARD_LIMITS.channels) } : {}) };
        case 'compare':
        case 'message':
            return { kind: pic.kind, part: pic.part.id };
        default:
            return { kind: 'empty' };
    }
}
