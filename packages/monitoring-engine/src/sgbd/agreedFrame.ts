'use client';

/**
 * What a job that drives something may send: what the app and EdiabasLib build alike.
 *
 * The owner decided (2026-11-15) which jobs run on the car, and (2026-11-18) that every one the table
 * opens must run — with values or without, one frame or several, on every module the app carries. The
 * app builds what it sends by running the module's own SGBD code (./jobFrame.ts, ./vm.ts). Before that
 * goes to a car it must be what BMW's own job runner builds for the same values and the same answers:
 * `job-frames.oracle.json` records, for each job and each set of values tried, what EdiabasLib sent and
 * what it was answered (tools/sgbd/gen_job_frames.py). A run is open only where
 *   - EdiabasLib was run with exactly those values and sent something, and the app's job, handed
 *     EdiabasLib's answers in turn, builds exactly the frames EdiabasLib sent, in order; or
 *   - for a number between two values EdiabasLib was run with: every value tried from one to the other
 *     (the other values as they were) agreed on a single frame, and the app's job builds one frame.
 * Anything else is not offered and not sent: values nobody compared are values nobody checked.
 *
 * A job with no values is the case with no values: its frame joins the module's telegram table
 * (`withAgreedFrames`), so every view that sends a job's telegram sends this one.
 *
 * What this proves is the bytes. Whether the module does what the job says is proved only on a car.
 */

import { readEcuData } from '../ecuData.ts';
import { finishFrame, initialShm, jobFrameFrom } from './jobFrame.ts';
import { loadSgbdResults, type SgbdResultsTable } from './results.ts';
import { drain, traceSgbdJobSteps, type SgbdTables } from './vm.ts';
import type { CatalogJob } from '../ecuCatalog.ts';
import { framesOfModule, learnReadControls, ownReadControls } from '../runGate.ts';
import { otherAddressesOf } from '../otherAddress.ts';
import type { Telegram, TelegramTable } from '../telegrams.ts';

/** How gen_job_frames.py tried an argument: every choice, a spread of numbers, or not at all (free text, bytes). */
export type OracleArgKind = 'choice' | 'number' | 'text';

export interface OracleCase {
    args: string[];
    /** The frames EdiabasLib sent, in order, checksum included. */
    sends: string[];
    /** What each was answered in the simulation (schema 2). */
    answers?: string[];
    jobStatus: string | null;
}

export interface OracleEntry {
    sgbd: string;
    kinds?: OracleArgKind[];
    values: string[][];
    cases: OracleCase[];
    /** Why the job was not run at all (an argument takes free text or bytes). */
    untried?: string;
}

export interface JobFramesOracle {
    schema: number;
    jobs: Record<string, OracleEntry>;
    generatedAt?: string;
}

declare const agreed: unique symbol;

/**
 * What a run sends, where the app and EdiabasLib build it alike. Only this file makes one, so a gate
 * handed one knows it was compared; the gate still checks it is for this job and these values.
 */
export interface AgreedFrame {
    readonly moduleId: string;
    readonly jobId: string;
    readonly args: readonly string[];
    /** The first frame (the only one, for most jobs), checksum included, lowercase hex. */
    readonly hex: string;
    /** Every frame of a run that sends several, in order, the first included. Absent: one frame. */
    readonly sequence?: readonly string[];
    /** `exact`: EdiabasLib was run with these values. `range`: a number between two tried values. */
    readonly basis: 'exact' | 'range';
    /**
     * EdiabasLib's run of these values ended OKAY. A job that stopped on an error (a condition its SGBD
     * checks first: ABS_REGELSIMULATION's brake light switch) sent only what came before it, so its frames
     * say nothing of what it does when it runs through (runGate: a provisional job goes as a read only then).
     */
    readonly endedOkay?: true;
    readonly [agreed]: true;
}

export type AgreedResult = { ok: true; frame: AgreedFrame } | { ok: false; why: string };

const key = (moduleId: string, jobId: string) => `${moduleId}:${jobId}`;
/**
 * Why a frame that reads the clock (time, date, ticks: a login's seed) differs: built at another moment,
 * it is another frame, so it can never be the one EdiabasLib was seen to send.
 */
/** Why a job whose EdiabasLib run was cut by the simulation's clock does not agree: outside the app (runCoverage). */
export const IFH_CUT = 'EdiabasLib’s simulation gave no answer in time (EDIABAS_IFH_0009)';
export const CLOCK = 'its frame carries the clock, so no run of it is the one compared: ';
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const bytesOf = (hex: string) => Uint8Array.from(hex.trim().split(/\s+/), (h) => parseInt(h, 16));
const make = (f: Omit<AgreedFrame, typeof agreed>) => f as unknown as AgreedFrame;

/**
 * The case as the job itself sends it. EDIABAS runs the SGBD's INITIALISIERUNG before its first job,
 * and EdiabasLib's trace of a job begins with what that sent (an IDENT, for some modules); the app's
 * link has its own start, so those frames are not the job's.
 */
export function ownFrames(oracle: JobFramesOracle | null, moduleId: string, jobId: string, c: OracleCase): OracleCase {
    if (jobId === 'INITIALISIERUNG') return c;
    const init = oracle?.jobs[key(moduleId, 'INITIALISIERUNG')]?.cases.find((x) => x.args.length === 0)?.sends ?? [];
    if (init.length === 0 || init.length > c.sends.length || !init.every((s, i) => s === c.sends[i])) return c;
    return { ...c, sends: c.sends.slice(init.length), answers: c.answers?.slice(init.length) };
}

/**
 * How many of the interpreter's steps go between two of its pauses when a job is agreed in slices
 * (`agreeInSlices`): a few milliseconds on a desk, some tens on a head unit.
 */
const PAUSE_EVERY = 4096;

/** The case EdiabasLib was run with for exactly these values, agreed or not. */
function exactAgreement(entry: OracleEntry, table: SgbdResultsTable | null, moduleId: string, address: number, jobId: string, whole: OracleCase, oracle: JobFramesOracle | null = null): AgreedResult {
    return drain(exactAgreementSteps(entry, table, moduleId, address, jobId, whole, oracle));
}

/** `exactAgreement`, pausing inside the job's run (vm `PAUSE`): the same comparison, across several moments. */
function* exactAgreementSteps(
    entry: OracleEntry,
    table: SgbdResultsTable | null,
    moduleId: string,
    address: number,
    jobId: string,
    whole: OracleCase,
    oracle: JobFramesOracle | null = null,
): Generator<Uint8Array, AgreedResult, unknown> {
    let c = ownFrames(oracle, moduleId, jobId, whole);
    // Another module's address this module's own jobs send to, only as D1 lists it (otherAddress).
    const also = otherAddressesOf(moduleId);
    // A job whose one frame is the same as INITIALISIERUNG's (MFL's, PDC's and the BMBT's IDENT, whose
    // INITIALISIERUNG also sends the IDENT): EdiabasLib's trace holds that frame once. It is the job's
    // own when the job's own code builds exactly it.
    if (c.sends.length === 0 && whole.sends.length === 1) {
        const own = jobFrameFrom(table, address, jobId, whole.args, also);
        if (own.ok && !own.usedClock && own.hex === whole.sends[0]) c = whole;
    }
    if (c.sends.length === 0) return { ok: false, why: `EdiabasLib sends nothing for ${jobId}(${c.args.join(';')})${c.jobStatus ? ` — ${c.jobStatus}` : ''}` };
    if (c.sends.length === 1) {
        const built = jobFrameFrom(table, address, jobId, c.args, also);
        if (!built.ok) return { ok: false, why: built.why };
        // A frame built from the clock is another frame at another moment: never the one compared.
        if (built.usedClock) return { ok: false, why: `${CLOCK}the app builds ${built.hex} now, EdiabasLib ${c.sends[0]} then` };
        if (built.hex !== c.sends[0]) return { ok: false, why: `the app builds ${built.hex}, EdiabasLib ${c.sends[0]}` };
        return { ok: true, frame: make({ moduleId, jobId, args: [...c.args], hex: built.hex, basis: 'exact', ...(whole.jobStatus === 'OKAY' ? { endedOkay: true as const } : {}) }) };
    }
    // Several frames: the job, handed EdiabasLib's answers in turn, must build EdiabasLib's frames in turn.
    const code = table?.jobs[jobId];
    if (!table || !code) return { ok: false, why: `the code of ${jobId} is not carried` };
    if (!c.answers || c.answers.length !== c.sends.length) return { ok: false, why: `EdiabasLib's answers to ${jobId} were not recorded` };
    const answers = c.answers;
    let mismatch: string | null = null;
    let traced;
    try {
        traced = yield* traceSgbdJobSteps(
            { code: fromBase64(code.code), base: code.base },
            {
                pauseEvery: PAUSE_EVERY,
                args: c.args,
                tables: table.tables as SgbdTables,
                shm: initialShm(table),
                padAnswers: true,
                maxSends: c.sends.length + 1,
                reply: (req, i) => {
                    if (i >= c.sends.length) return null;
                    const built = finishFrame(req, address, also);
                    if (!built.ok || built.hex !== c.sends[i]) {
                        mismatch = `frame ${i + 1}: the app builds ${built.ok ? built.hex : built.why}, EdiabasLib ${c.sends[i]}`;
                        return null;
                    }
                    return bytesOf(answers[i]);
                },
            },
        );
    } catch (e) {
        return { ok: false, why: `the job did not run: ${e instanceof Error ? e.message : String(e)}` };
    }
    if (traced?.run.usedClock) return { ok: false, why: `${CLOCK}${mismatch ?? 'its frames are built from the clock'}` };
    if (mismatch) return { ok: false, why: mismatch };
    if (traced.requests.length < c.sends.length) return { ok: false, why: `the app's job sends ${traced.requests.length} frames, EdiabasLib ${c.sends.length}` };
    // Past EdiabasLib's last frame the job may ask again (a status it polls): only a frame it already sent.
    if (traced.requests.length > c.sends.length) {
        const extra = finishFrame(traced.requests[c.sends.length], address, also);
        // EdiabasLib's run was cut by its simulation's clock (EDIABAS_IFH_0009: no answer in time), not ended
        // by the job: what the job sends after that is not known, so it does not agree (tools/sgbd/gen_job_frames.py --recheck).
        const again = extra.ok && c.sends.includes(extra.hex);
        if (!again && /IFH_0009/.test(c.jobStatus ?? '')) return { ok: false, why: `${IFH_CUT}: EdiabasLib's run stopped after ${c.sends.length} frames, and the app's job sends more` };
        if (!again) return { ok: false, why: `after EdiabasLib's last frame the app's job would send ${extra.ok ? extra.hex : extra.why}` };
    }
    void entry;
    return { ok: true, frame: make({ moduleId, jobId, args: [...c.args], hex: c.sends[0], sequence: [...c.sends], basis: 'exact', ...(whole.jobStatus === 'OKAY' ? { endedOkay: true as const } : {}) }) };
}

const asNumber = (v: string): number | null => {
    if (!/^-?(0x[0-9a-f]+|\d+(\.\d+)?)$/i.test(v.trim())) return null;
    const n = v.trim().toLowerCase().includes('0x') ? parseInt(v, 16) : Number(v);
    return Number.isFinite(n) ? n : null;
};

/**
 * For each number argument, the stretches EdiabasLib's tried values cover without a gap: every tried
 * value from one end to the other agreed on a single frame, with the other values as in `around`.
 */
function numberSpans(
    entry: OracleEntry,
    table: SgbdResultsTable | null,
    moduleId: string,
    address: number,
    jobId: string,
    around: readonly string[],
    i: number,
    oracle: JobFramesOracle | null,
): Array<{ lo: number; hi: number; integer: boolean }> {
    const tried: Array<{ n: number; ok: boolean; integer: boolean }> = [];
    for (const c of entry.cases) {
        if (!c.args.every((v, j) => j === i || v === around[j])) continue;
        const n = asNumber(c.args[i]);
        if (n === null) continue;
        const r = exactAgreement(entry, table, moduleId, address, jobId, c, oracle);
        tried.push({ n, ok: r.ok && !r.frame.sequence, integer: Number.isInteger(n) });
    }
    tried.sort((a, b) => a.n - b.n);
    const spans: Array<{ lo: number; hi: number; integer: boolean }> = [];
    let run: typeof tried = [];
    const close = () => {
        if (run.length >= 2) spans.push({ lo: run[0].n, hi: run[run.length - 1].n, integer: run.every((x) => x.integer) });
        run = [];
    };
    for (const t of tried) {
        if (t.ok) run.push(t);
        else close();
    }
    close();
    return spans;
}

/** What may be sent for these values, if the app and EdiabasLib build it alike. Pure. */
export function agreedFrameFrom(
    oracle: JobFramesOracle | null,
    table: SgbdResultsTable | null,
    moduleId: string,
    address: number,
    jobId: string,
    args: readonly string[],
): AgreedResult {
    const entry = oracle?.jobs[key(moduleId, jobId)];
    if (!entry) return { ok: false, why: `EdiabasLib's frames for ${jobId} are not here to compare with` };
    const exact = entry.cases.find((x) => same(x.args, args));
    if (exact) return exactAgreement(entry, table, moduleId, address, jobId, exact, oracle);
    // A number between tried values: every other value as in a case EdiabasLib was run with, and each
    // number that differs from that case inside a stretch every tried value of which agreed.
    const kinds = entry.kinds;
    if (!kinds || kinds.length !== args.length) return { ok: false, why: `${jobId}(${args.join(';')}) was not compared with EdiabasLib` };
    const numbers = kinds.flatMap((k, i) => (k === 'number' ? [i] : []));
    const base = entry.cases.find((c) => c.args.length === args.length && c.args.every((v, i) => kinds[i] === 'number' ? v === entry.values[i][0] : v === args[i]));
    if (!base || numbers.length === 0) return { ok: false, why: `${jobId}(${args.join(';')}) was not compared with EdiabasLib` };
    for (const i of numbers) {
        if (args[i] === base.args[i]) continue;
        const n = asNumber(args[i]);
        const inside = n !== null && numberSpans(entry, table, moduleId, address, jobId, base.args, i, oracle).some((s) => n >= s.lo && n <= s.hi && (!s.integer || Number.isInteger(n)));
        if (!inside) return { ok: false, why: `${args[i]} for ${jobId}'s argument ${i + 1} is outside what EdiabasLib was run with` };
    }
    const built = jobFrameFrom(table, address, jobId, args, otherAddressesOf(moduleId));
    if (!built.ok) return { ok: false, why: built.why };
    return { ok: true, frame: make({ moduleId, jobId, args: [...args], hex: built.hex, basis: 'range' }) };
}

/**
 * Every set of values EdiabasLib was run with that the app may send, in the order it was run. The
 * screen and the assistant choose among these; a number between them is checked by `agreedFrameFrom`.
 */
export function agreedCasesFrom(
    oracle: JobFramesOracle | null,
    table: SgbdResultsTable | null,
    moduleId: string,
    address: number,
    jobId: string,
): AgreedFrame[] {
    const entry = oracle?.jobs[key(moduleId, jobId)];
    if (!entry) return [];
    const out: AgreedFrame[] = [];
    for (const c of entry.cases) {
        const r = exactAgreement(entry, table, moduleId, address, jobId, c, oracle);
        if (r.ok) out.push(r.frame);
    }
    return out;
}

/** Which arguments of a job are numbers the screen may type within the stretches EdiabasLib covered. */
export function numberArgs(oracle: JobFramesOracle | null, moduleId: string, jobId: string): number[] {
    return (oracle?.jobs[key(moduleId, jobId)]?.kinds ?? []).flatMap((k, i) => (k === 'number' ? [i] : []));
}

/** The agreed frame as the telegram the gate and the link take: certain, its sequence along. */
export function telegramOfAgreed(frame: AgreedFrame): Telegram {
    const control = parseInt(frame.hex.split(' ')[2] ?? '0', 16);
    return {
        hex: frame.hex,
        cmd: control,
        cmdName: 'built by its own code, as EdiabasLib builds it',
        occurrences: 1,
        confidence: 'single',
        basis: 'agreed',
        ...(frame.sequence ? { sequence: [...frame.sequence] } : {}),
        ...(frame.endedOkay ? { endedOkay: true as const } : {}),
    };
}

/** The telegram of a job the app answers itself: nothing is sent. */
const LOCAL: Telegram = { hex: '', cmd: -1, cmdName: 'nothing sent: the app runs its code', occurrences: 0, confidence: 'single', basis: 'agreed', local: true };

/**
 * Whether the job sends nothing, as EdiabasLib ran it and as its own code runs here, and ends without an
 * error: INFO and its kind, which answer from the SGBD file's own tables. INITIALISIERUNG is not one:
 * what it sets up is the line, and the link does that itself.
 */
export function answersLocally(oracle: JobFramesOracle | null, results: SgbdResultsTable | null, moduleId: string, jobId: string, whole: OracleCase): boolean {
    return drain(answersLocallySteps(oracle, results, moduleId, jobId, whole));
}

function* answersLocallySteps(
    oracle: JobFramesOracle | null,
    results: SgbdResultsTable | null,
    moduleId: string,
    jobId: string,
    whole: OracleCase,
): Generator<Uint8Array, boolean, unknown> {
    if (jobId === 'INITIALISIERUNG') return false;
    const c = ownFrames(oracle, moduleId, jobId, whole);
    if (c.sends.length > 0 || (c.jobStatus && c.jobStatus !== 'OKAY')) return false;
    const code = results?.jobs[jobId];
    if (!results || !code) return false;
    try {
        const traced = yield* traceSgbdJobSteps(
            { code: fromBase64(code.code), base: code.base },
            { pauseEvery: PAUSE_EVERY, args: [], tables: results.tables as SgbdTables, shm: initialShm(results), padAnswers: true, maxSends: 1, reply: () => null },
        );
        return traced.requests.length === 0 && !traced.run.stopped && !traced.run.usedClock;
    } catch {
        return false;
    }
}

/**
 * The module's telegram table with every job that takes no values given the frame(s) its own code
 * and EdiabasLib build alike. Where the table's scraped frame differs, EdiabasLib's is the one: BMW's
 * runner is the reference, the scrape a reading of it; where they do not agree, the job has none. Pure.
 */
export function withAgreedFrames(
    table: TelegramTable,
    oracle: JobFramesOracle | null,
    results: SgbdResultsTable | null,
    catalog?: readonly Pick<CatalogJob, 'id' | 'class'>[],
): TelegramTable {
    // What this module's own SGBD reads with (runGate.ownReadControls), learned before any of its jobs is
    // gated: from every frame its jobs send, by the nature of each job. Without the jobs nothing is learned
    // and only the common read bytes read.
    if (catalog) learnReadControls(table.module, ownReadControls(table.module, catalog, undefined, framesOfModule(table.module, table.jobs, oracle)));
    if (!oracle) return table;
    const jobs: Record<string, Telegram[]> = { ...table.jobs };
    const steppers = new Map<string, (until: number) => boolean>();
    const prefix = `${table.module}:`;
    for (const [k, entry] of Object.entries(oracle.jobs)) {
        if (!k.startsWith(prefix) || entry.values.length !== 0) continue;
        const jobId = k.slice(prefix.length);
        const c = entry.cases.find((x) => x.args.length === 0);
        if (!c) continue;
        // Where EdiabasLib was run with the job and the two do not agree (or it sends nothing, or its
        // frame carries the clock), the scraped frame is not what the job sends either: none is kept.
        // A job that sends nothing on either side and ends without an error is the app's to answer.
        // Agreed when first asked for: each runs the job's own code, and a module's every job at once
        // (SMG II's take seconds) would hold up a connect and the page's first seconds. `agreeInSlices`
        // agrees them all ahead, a few milliseconds at a time, through the same stepper.
        const agree = function* (): Generator<Uint8Array, Telegram[], unknown> {
            const r = yield* exactAgreementSteps(entry, results, table.module, table.address, jobId, c, oracle);
            if (r.ok) return [telegramOfAgreed(r.frame)];
            return (yield* answersLocallySteps(oracle, results, table.module, jobId, c)) ? [LOCAL] : [];
        };
        let held: Telegram[] | null = null;
        let going: Generator<Uint8Array, Telegram[], unknown> | null = null;
        const step = (until: number): boolean => {
            if (held !== null) return true;
            going ??= agree();
            for (;;) {
                const r = going.next();
                if (r.done) {
                    held = r.value;
                    going = null;
                    return true;
                }
                if (now() >= until) return false;
            }
        };
        steppers.set(jobId, step);
        Object.defineProperty(jobs, jobId, {
            enumerable: true,
            configurable: true,
            get: () => {
                step(Infinity);
                return held as Telegram[];
            },
            set: (v: Telegram[]) => {
                held = v;
                going = null;
            },
        });
    }
    if (steppers.size) pending.set(jobs, steppers);
    return { ...table, jobs, scraped: table.scraped ?? table.jobs };
}

/** How long the page is held at a time while jobs are agreed ahead. */
const SLICE_MS = 25;
/** The page's turn: setTimeout, not scheduler.yield, as the link's own loop yields (link/session `yieldToEventLoop`). */
const pauseOnce = (): Promise<void> => new Promise<void>((r) => setTimeout(r, 0));

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** The steppers of a table's jobs not yet agreed, by the table's `jobs` (withAgreedFrames). */
const pending = new WeakMap<object, Map<string, (until: number) => boolean>>();

/**
 * Agrees every job of a table `withAgreedFrames` made, ahead of the first read of its rows, `sliceMs` at a
 * time with `pause` between: the same agreement its jobs make when first asked for, spread so that the
 * page keeps answering (a head unit went silent for more than 20 s when SMG II's rows asked for all of its
 * jobs at once, 2026-12-17). A job already asked for is not agreed again. Resolves when every one is.
 */
export async function agreeInSlices(table: TelegramTable | null, opts: { sliceMs?: number; pause?: () => Promise<void> } = {}): Promise<void> {
    const steppers = table ? pending.get(table.jobs) : undefined;
    if (!steppers) return;
    const sliceMs = opts.sliceMs ?? SLICE_MS;
    const pause = opts.pause ?? pauseOnce;
    let until = now() + sliceMs;
    for (const step of steppers.values()) {
        while (!step(until)) {
            await pause();
            until = now() + sliceMs;
        }
        if (now() >= until) {
            await pause();
            until = now() + sliceMs;
        }
    }
    pending.delete(table!.jobs);
}

/**
 * What a run of a job that takes values is called in the permit, the log and the ledger: the job and
 * the part it drives, its first value (`STEUERN_STELLGLIED(HYDROPUMPE)`), as a procedure is called by
 * its program (`TESTPRG_STARTEN(0x01)`). Practising one part opens no other. A job without values is
 * called by its id.
 */
export function runName(jobId: string, args: readonly string[] | undefined): string {
    return args && args.length ? `${jobId}(${args[0]})` : jobId;
}

/** Whether this frame is the agreed one for this job and these values: what a gate asks. */
export function isAgreedFor(frame: AgreedFrame | undefined, moduleId: string, jobId: string, args: readonly string[] | undefined, hex: string): boolean {
    return !!frame && !!args && frame.moduleId === moduleId && frame.jobId === jobId && same(frame.args, args) && frame.hex === hex;
}

let oracleOnce: Promise<JobFramesOracle | null> | null = null;

export function loadJobFramesOracle(): Promise<JobFramesOracle | null> {
    oracleOnce ??= readEcuData('job-frames.oracle.json')
        .then((r) => (r.ok ? (r.json() as Promise<JobFramesOracle>) : null))
        .catch(() => null);
    return oracleOnce;
}

/** What may be sent for these values, if the app and EdiabasLib build it alike. */
export async function agreedFrame(moduleId: string, address: number, jobId: string, args: readonly string[]): Promise<AgreedResult> {
    const [oracle, table] = await Promise.all([loadJobFramesOracle(), loadSgbdResults(moduleId)]);
    return agreedFrameFrom(oracle, table, moduleId, address, jobId, args);
}

/** Every set of values the app may send for this job. */
export async function agreedCases(moduleId: string, address: number, jobId: string): Promise<AgreedFrame[]> {
    const [oracle, table] = await Promise.all([loadJobFramesOracle(), loadSgbdResults(moduleId)]);
    return agreedCasesInSlices(oracle, table, moduleId, address, jobId);
}

/**
 * `agreedCasesFrom`, a slice at a time: a job with many values compared runs its code once for each
 * (ACTUATOR's items ask for every one of a module's jobs at once). The same frames, in the same order.
 */
export async function agreedCasesInSlices(
    oracle: JobFramesOracle | null,
    table: SgbdResultsTable | null,
    moduleId: string,
    address: number,
    jobId: string,
    pause: () => Promise<void> = pauseOnce,
): Promise<AgreedFrame[]> {
    const entry = oracle?.jobs[key(moduleId, jobId)];
    if (!entry) return [];
    const out: AgreedFrame[] = [];
    let until = now() + SLICE_MS;
    for (const c of entry.cases) {
        const g = exactAgreementSteps(entry, table, moduleId, address, jobId, c, oracle);
        let r = g.next();
        for (;;) {
            if (now() >= until) {
                await pause();
                until = now() + SLICE_MS;
            }
            if (r.done) break;
            r = g.next();
        }
        if (r.value.ok) out.push(r.value.frame);
    }
    return out;
}
