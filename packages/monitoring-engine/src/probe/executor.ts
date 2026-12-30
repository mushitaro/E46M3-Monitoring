/**
 * The tab's side of PROBE: runs one plan on one link, by itself, and records everything it sent,
 * everything that came back, and everything it declined to send and why.
 *
 * ## Two lanes on one wire
 *
 * Every cycle reads the DME's live blocks the plan needs and the plan's RAM reads that are due. The
 * car's speed (block 19) is what every other decision here rests on, so it is read in every cycle
 * that decides something on it — a one-shot step still pending, a module read that may go only
 * parked — and otherwise at least every `SPEED_REFRESH_MS`, to keep the car's state fresh. A plan of one block
 * then costs one exchange a sample, not two (operator, 2026-11-13: TUNER reads one block at about
 * 4 Hz on the same cable; PROBE, reading block 19 beside it every cycle, could not pass half that).
 * Then, at most ONE one-shot step (a module's fault memory, a catalogue read) goes out, if its
 * `when` matches the car as just measured and the gate lets it. One per cycle keeps the sample
 * cadence a property of the wire rather than of the plan.
 *
 * ## What it never does
 *
 *   - Send a frame without asking runGate (`mayRun` for catalogue reads, `mayRunProtocolRead` for
 *     the frames it builds). The gate is read each time, so a kill list that lands mid-run applies
 *     to the next frame.
 *   - Retry a refusal. A NEGATIVE_RESPONSE is the module saying no; the step is marked `rejected`
 *     and the answer recorded verbatim (tsunagi-m-link §19). Transport failures are the link's to
 *     retry, and it already did — here a step gets one more cycle, then it is `failed`.
 *   - Assume the car is still. A step that may go only parked goes only on the speed read in the
 *     same cycle, and waits otherwise. Nothing here tells anyone to drive.
 */

import { Ds2Address, buildDs2Frame, buildReadMemoryPayload, isDs2Error, toHex, type Ds2Frame } from '@tsunagi/ds2-core';
import type { CarLink, LineTally } from '../link/carLink.ts';
import {
    MSS54_ADAPTATION_BLOCKS,
    adaptationBlockMinLength,
    blockBySelection,
    channelId,
    decodeAdaptationBlock,
    decodeLiveBlock,
    formatErrorCode,
    liveBlockRequest,
    planBlockReads,
    type ChannelId,
    type LiveValueBlock,
} from '@tsunagi/ds2-mss54';
import type { CatalogJob } from '../ecuCatalog.ts';
import { entriesOfPages, nextFaultPage } from '../faultPages.ts';
import type { Ledger } from '../ledger.ts';
import type { ModuleProtocol } from '../moduleProtocol.ts';
import { isReadOnlyControl, mayRun, mayRunProtocolRead, telegramBytes, type RunBlockKey } from '../runGate.ts';
import { nativeMeasurement, type NativeMeasurement } from '../sgbd/nativeMeasurement.ts';
import { answerFrame, decodeFaultRead, decodeRead, telemetryValues, foldResults, type ReadValue, type SgbdFaultRead, type SgbdResultsTable } from '../sgbd/results.ts';
import { readCanValues } from '../sgbd/canMessage.ts';
import { jobReturnsVin, withoutVin } from '../vin.ts';
import { readSequence, sequenceOf, type SequenceExchange } from '../sgbd/sequenceRead.ts';
import { kwpFrameOf, parseDtcsByStatus, type KwpFrame } from '../kwpOnDs2.ts';
import { hasFaultJob, readFaultsByJob } from '../sgbd/faultRead.ts';
import { jobCode } from '../sgbd/jobCode.ts';
import { runSgbdJob } from '../sgbd/vm.ts';
import type { Telegram } from '../telegrams.ts';
import { isCommonIdent } from '../variants.ts';
import { motionOf, vehicleStateFrom, type Motion } from '../vehicleState.ts';
import { holds, judge, type JudgeResult, type ProbeSample } from './criteria.ts';
import { RunClock, type RunTiming } from './runTiming.ts';
import { moduleChannel, ramSegment, type Judge, type ProbeStep } from './plan.ts';

const SPEED_CHANNELS: ChannelId[] = ['19:v' as ChannelId, '19:v_asc' as ChannelId];
const SPEED_BLOCK = 19;
/**
 * The longest a run goes without reading the speed when nothing in the cycle decides on it: well
 * inside `VEHICLE_STATE_MAX_AGE_MS`, so the car's state shown while a plan runs never lapses.
 */
export const SPEED_REFRESH_MS = 2000;
/** Live-lane transport failures in a row that end the run: the cable or the DME has gone. */
const LINK_LOST_AFTER = 3;
/**
 * How long a sampled read of a module other than the DME waits for its answer before it is asked again:
 * twice what BMW's own SGBDs wait for these modules (500 ms; SMG II answers within 0.1 s of its request).
 * The link's 2000 ms cost a recording two seconds each time a request was not heard. An answer that comes
 * later than this is dropped by the link before it asks again (carLink).
 */
export const SAMPLE_TIMEOUT_MS = 1000;
/** Cycles a one-shot step may fail on transport before it is given up as `failed`. */
const ONE_SHOT_ATTEMPTS = 2;

/**
 * Another frame of this tab held the link's gate (a heartbeat, a read on the screen). The line said
 * nothing, so it is not a failure of the line: the frame goes on a later cycle.
 */
const gateHeld = (e: unknown) => isDs2Error(e) && e.code === 'GATE_HELD';

export interface ProbeModule {
    protocol: ModuleProtocol;
    /** A catalogue job of this module and its best telegram; null when the job is not in the catalogue. */
    job(jobId: string): { job: CatalogJob; telegram: Telegram | null } | null;
    /** The module's SGBD code for reading its answers (lib/sgbd/results); null where none ships. */
    results?: SgbdResultsTable | null;
    /** A fault code's text in the module's own catalogue (English), null where it has none. */
    faultText?(code: string): string | null;
}

/** A fault a step read, as the module's own SGBD (or the MSS54's layout, or ISO 14230 for the MK60) reads it. */
export interface ProbeFault {
    code: string | number | null;
    text: string | null;
    /** What kind of fault, as the SGBD says (present, stored, …), where it says. */
    kinds?: string[];
    /** The rest of the entry (its count, the conditions it was stored under, the odometer), where the module's own job read it. */
    values?: ReadValue[];
}

export interface ProbePlan {
    id: string;
    v: number;
    steps: readonly ProbeStep[];
    judge?: readonly Judge[];
}

export interface ProbeDeps {
    measurementExchange?(module: string, spec: NativeMeasurement, job: CatalogJob): Promise<{ value: number | null; request: string; response: string }>;
    /** Whether the connected engine supports MSS54 blocks. LinkSession supplies the identified fitment. */
    mss54?: boolean;
    link: Pick<CarLink, 'to' | 'assertPositive'>;
    /** What the line cost beyond the exchanges, since the run began (carLink); absent where the link does not count it. */
    lineTally?(): LineTally;
    module(moduleId: string): ProbeModule | null;
    /** Read each time: a kill list that arrives mid-run applies to the next frame. */
    ledger(): Ledger;
    now(): number;
    /** Hands the event loop back once per cycle (see useDs2Link's yieldToEventLoop). */
    pause(): Promise<void>;
    stopped(): boolean;
    /** A read that answered on a car measured stationary in the same cycle — for the ledger. */
    onObserved?(o: { id: string; telegram: string; response: string; at: number }): void;
    onSample?(s: ProbeSample): void;
    /** The run as it is being written — its steps and exchanges, for whoever asks how it is going. */
    onStart?(run: ProbeRun): void;
    onExchange?(e: ProbeExchange): void;
    /** A one-shot step settled: what the hub's PROBE line counts. */
    onStep?(n: number, state: StepState): void;
    /**
     * One KWP-on-DS2 exchange (the DSC MK60, lib/kwpOnDs2), as the scan and the module's own screen
     * send it; absent where the link cannot, and its fault steps are refused.
     */
    kwpExchange?(moduleId: string, address: number, f: KwpFrame, job?: string): Promise<{ data: Uint8Array; bytes?: Uint8Array }>;
    maxSamples?: number;
    maxSeconds?: number;
}

export type ExchangeOutcome = 'ok' | 'refused' | 'rejected' | 'failed';

export interface ProbeExchange {
    /** Seconds since the run began. */
    t: number;
    step: number;
    module: string;
    /** The job, `FS_LESEN`, `LIVE_19` or `RAM_FFD1A2`. */
    what: string;
    request: string | null;
    response: string | null;
    outcome: ExchangeOutcome;
    /** The gate's key, the ECU's status, or the transport's message. */
    reason?: string;
    motion: Motion;
    /** The answer as the module's own SGBD job reads it, where its code ships (lib/sgbd/results). */
    values?: ReadValue[];
    /** A fault step's faults, read from the step's answers (on its last exchange); absent where nothing could read them. */
    faults?: ProbeFault[];
}

export type StepState = 'pending' | 'done' | 'refused' | 'rejected' | 'failed';

export interface ProbeRun {
    planId: string;
    planV: number;
    startedAt: number;
    endedAt: number;
    end: 'done' | 'stopped' | 'link-lost' | 'limit';
    samples: ProbeSample[];
    exchanges: ProbeExchange[];
    captures: Array<{ step: number; at: number; from: number; to: number }>;
    steps: Array<{
        n: number;
        /** What the step is (the plan's), so a run's steps can be read without the plan beside it. */
        kind?: ProbeStep['kind'];
        do?: string;
        module?: string;
        state: StepState;
        sent: number;
        reason?: string;
        /**
         * A pending step that is due but held: why it has not gone yet (`parked only` — the car was
         * measured moving, or its motion could not be measured). Cleared when it goes.
         */
        waiting?: string;
    }>;
    judges: JudgeResult[];
    /**
     * The learned values an `adapt` step read: the MSS54's keyed `adapt:<selection>:<symbol>`, null
     * where the block answered too short to hold the field; SMG II's keyed `adapt:smg2.<argument>:<RESULT>`
     * (0 clutch, 1 gearbox, 2 gearbox data). Empty when the plan has no such step; absent on runs kept
     * before the step existed.
     */
    adaptations?: Record<string, number | null>;
    /** Where the time went (runTiming); absent on runs kept before it was measured. */
    timing?: RunTiming;
}

const isLive = (c: string) => /^\d{1,3}:/.test(c);

/** Why a due step has not gone: the car as measured this cycle. */
const heldFor = (motion: Motion) => (motion === 'moving' ? 'parked only: the car was measured moving' : 'parked only: the car could not be measured stationary');

/** A module's read job sampled every cycle (`module:JOB:RESULT` channels), grouped per job. */
interface ModuleLane {
    module: string;
    job: string;
    /** The results asked for; `*` is every number the job reports. */
    results: Set<string>;
    /** No longer read this run, and why (a refusal, a rejection, repeated transport failures). */
    dropped?: string;
    failures: number;
    answered: boolean;
}

function moduleLanes(steps: readonly ProbeStep[], judges: readonly Judge[]): ModuleLane[] {
    const lanes = new Map<string, ModuleLane>();
    const add = (c: string) => {
        const m = moduleChannel(c);
        if (!m) return;
        const key = `${m.module}:${m.job}`;
        const lane = lanes.get(key) ?? { module: m.module, job: m.job, results: new Set<string>(), failures: 0, answered: false };
        lane.results.add(m.result);
        lanes.set(key, lane);
    };
    for (const s of steps) {
        if (s.kind === 'sample') s.channels.forEach(add);
        if (s.kind === 'capture') s.condition.forEach((c) => add(c.channel));
    }
    for (const j of judges) {
        add(j.channel);
        j.where?.forEach((c) => add(c.channel));
    }
    return [...lanes.values()];
}

const hexOf = (b: ArrayLike<number>) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');
const withChecksum = (b: Uint8Array) => {
    let x = 0;
    for (const v of b) x ^= v;
    return Uint8Array.from([...b, x]);
};

/**
 * `3:*` asks for the whole of block 3. A block is read whole whichever of its values is named, so
 * one of its own channels stands for it.
 */
function expandWhole(c: string): string | null {
    const m = /^(\d{1,3}):\*$/.exec(c);
    if (!m) return c;
    const first = blockBySelection(Number(m[1]))?.fields[0];
    return first ? channelId(Number(m[1]), first.symbol) : null;
}

/** Every live channel the plan needs, plus the speed unless `withSpeed` is false. */
function liveChannels(steps: readonly ProbeStep[], judges: readonly Judge[], withSpeed = true): ChannelId[] {
    const out = new Set<string>(withSpeed ? SPEED_CHANNELS : []);
    for (const s of steps) {
        if (s.kind === 'sample') s.channels.forEach((c) => {
            const x = expandWhole(c);
            if (x) out.add(x);
        });
        if (s.kind === 'capture') s.condition.forEach((c) => isLive(c.channel) && out.add(c.channel));
    }
    for (const j of judges) {
        if (isLive(j.channel)) out.add(j.channel);
        j.where?.forEach((c) => isLive(c.channel) && out.add(c.channel));
    }
    return [...out] as ChannelId[];
}

/** Big-endian unsigned, which is how the DME lays out its words. A reading, not a decode. */
function beUint(bytes: Uint8Array): number {
    let v = 0;
    for (const b of bytes) v = v * 256 + b;
    return v;
}

const isOneShot = (s: ProbeStep): s is Extract<ProbeStep, { kind: 'faults' | 'read' | 'adapt' }> =>
    s.kind === 'faults' || s.kind === 'read' || s.kind === 'adapt';

function oneShotDue(s: ProbeStep, motion: Motion): boolean {
    if (!isOneShot(s)) return false;
    return s.when === 'any' || s.when === motion;
}

export async function runProbe(plan: ProbePlan, deps: ProbeDeps): Promise<ProbeRun> {
    const startedAt = deps.now();
    const secs = () => (deps.now() - startedAt) / 1000;
    const judges = plan.judge ?? [];
    const run: ProbeRun = {
        planId: plan.id,
        planV: plan.v,
        startedAt,
        endedAt: startedAt,
        end: 'done',
        samples: [],
        exchanges: [],
        captures: [],
        steps: plan.steps.map((s) => ({ n: s.n, kind: s.kind, do: s.do, ...('module' in s && s.module ? { module: s.module } : {}), state: isOneShot(s) ? 'pending' : 'done', sent: 0 })),
        judges: [],
        adaptations: {},
    };
    const stepOf = (n: number) => run.steps[n - 1];
    const failures = new Map<number, number>();
    const record = (e: Omit<ProbeExchange, 't'> & { t?: number }) => {
        const x = { ...e, t: e.t ?? secs() };
        // A job that returns the VIN: its answer's bytes stay out of the run (vin.ts), as on its own screen.
        if (x.response !== null && returnsVin(x.module, x.what)) {
            const kept = withoutVin({ response: x.response, decoded: { values: x.values ?? [] } });
            x.response = kept.response;
            if (x.values) x.values = kept.decoded!.values;
        }
        run.exchanges.push(x);
        deps.onExchange?.(x);
    };
    const returnsVin = (module: string, what: string) => {
        const job = deps.module(module)?.job(what)?.job;
        return !!job && jobReturnsVin(job);
    };
    const observe = (o: { id: string; telegram: string; response: string; at: number }) => {
        const [module, what] = o.id.split(':');
        deps.onObserved?.(returnsVin(module, what) ? { ...o, response: '' } : o);
    };

    const { blocks: allBlocks } = planBlockReads(liveChannels(plan.steps, judges));
    let blocks: LiveValueBlock[] = deps.mss54 === false ? [] : allBlocks;
    // Whether the plan itself reads the speed block: then it goes every cycle, as the plan asked.
    const speedPlanned = planBlockReads(liveChannels(plan.steps, judges, false)).blocks.some((b) => b.selection === SPEED_BLOCK);
    let speedReadAt: number | null = null;
    const ramSteps = plan.steps.filter((s): s is Extract<ProbeStep, { kind: 'ram' }> => s.kind === 'ram');
    const hasLiveSteps = plan.steps.some((s) => s.kind === 'sample' || s.kind === 'ram' || s.kind === 'capture');
    const lanes = moduleLanes(plan.steps, judges);
    const clock = new RunClock(() => deps.lineTally?.() ?? null);
    const page = () => clock.time('page', () => deps.pause());
    deps.onStart?.(run);
    const dme = deps.link.to(Ds2Address.DME);
    let lost = 0;
    let cycle = 0;
    const lastCapture = new Map<number, number>();

    for (;;) {
        if (deps.stopped()) {
            run.end = 'stopped';
            break;
        }
        if ((deps.maxSamples && run.samples.length >= deps.maxSamples) || (deps.maxSeconds && secs() >= deps.maxSeconds)) {
            run.end = 'limit';
            break;
        }

        // ---- the live lane: DME blocks, then RAM reads that are due ---------------------------
        const values: Record<string, number | null> = {};
        let laneFailed = false;
        let held = false;
        // The speed goes in this cycle when something here is decided on it: a one-shot step not yet
        // settled (a parked-only one goes only on the speed read in the same cycle), a module read that
        // may go only parked, or the plan's own channels; otherwise when it is due. A module read the
        // owner lets go while moving is decided on nothing here: reading the DME before each of them
        // more than halved their rate.
        const needSpeed =
            speedPlanned ||
            lanes.some((l) => !l.dropped && laneWaitsOnMotion(l)) ||
            plan.steps.some((s) => isOneShot(s) && stepOf(s.n).state === 'pending') ||
            speedReadAt === null ||
            deps.now() - speedReadAt >= SPEED_REFRESH_MS;
        let speedRead = false;
        for (const block of blocks.filter((b) => needSpeed || b.selection !== SPEED_BLOCK)) {
            const id = `mss54:LIVE_${block.selection}`;
            const gate = mayRunProtocolRead(id, 'dme-measured', deps.ledger(), 'unknown');
            if (!gate.allowed) {
                blocks = blocks.filter((b) => b !== block);
                record({ step: 0, module: 'mss54', what: `LIVE_${block.selection}`, request: null, response: null, outcome: 'refused', reason: gate.reason, motion: 'unknown' });
                continue;
            }
            const req = liveBlockRequest(block.selection);
            try {
                const frame = await clock.time(`mss54 LIVE_${block.selection}`, () => dme.exchangeWithRetry(req.control, req.payload, { attempts: 2 }));
                deps.link.assertPositive(frame, `Live block ${block.selection}`);
                for (const v of clock.timeSync('decode', () => decodeLiveBlock(block, frame))) values[channelId(block.selection, v.symbol)] = v.value;
                if (block.selection === SPEED_BLOCK) speedRead = true;
            } catch (e) {
                if (gateHeld(e)) {
                    held = true;
                    break;
                }
                if (isDs2Error(e) && (e.code === 'NEGATIVE_RESPONSE' || e.code === 'PAYLOAD_TOO_SHORT')) {
                    // The DME said no, or answered short: a fact about this block, not the line.
                    blocks = blocks.filter((b) => b !== block);
                    record({ step: 0, module: 'mss54', what: `LIVE_${block.selection}`, request: toHex(buildDs2Frame(Ds2Address.DME, req.control, req.payload)), response: null, outcome: 'rejected', reason: e.message, motion: 'unknown' });
                } else {
                    // A transport failure: what the line said is kept, so a run that ends link-lost
                    // can be read for why (timeout, framing, a closed port).
                    record({ step: 0, module: 'mss54', what: `LIVE_${block.selection}`, request: toHex(buildDs2Frame(Ds2Address.DME, req.control, req.payload)), response: null, outcome: 'failed', reason: e instanceof Error ? e.message : String(e), motion: 'unknown' });
                    laneFailed = true;
                    break;
                }
            }
        }
        for (const s of laneFailed || held ? [] : ramSteps) {
            if (cycle % s.every !== 0) continue;
            const id = `mss54:RAM_${s.address}`;
            const segment = ramSegment(s.address, s.bytes);
            const gate = mayRunProtocolRead(id, 'dme-measured', deps.ledger(), 'unknown');
            if (segment === null || !gate.allowed) {
                if (stepOf(s.n).state !== 'refused') {
                    stepOf(s.n).state = 'refused';
                    stepOf(s.n).reason = segment === null ? 'outside the RAM windows' : (gate as { reason: string }).reason;
                    record({ step: s.n, module: 'mss54', what: `RAM_${s.address}`, request: null, response: null, outcome: 'refused', reason: stepOf(s.n).reason, motion: 'unknown' });
                }
                continue;
            }
            try {
                const frame = await clock.time(`mss54 RAM_${s.address}`, () => dme.exchangeWithRetry(0x06, buildReadMemoryPayload(segment, parseInt(s.address, 16), s.bytes), { attempts: 2 }));
                deps.link.assertPositive(frame, `RAM ${s.address}`);
                values[`ram:${s.address}`] = frame.payload.length >= s.bytes ? beUint(frame.payload.slice(0, s.bytes)) : null;
            } catch (e) {
                if (gateHeld(e)) {
                    held = true;
                    break;
                }
                if (isDs2Error(e) && e.code === 'NEGATIVE_RESPONSE') {
                    stepOf(s.n).state = 'rejected';
                    stepOf(s.n).reason = e.message;
                    record({ step: s.n, module: 'mss54', what: `RAM_${s.address}`, request: null, response: null, outcome: 'rejected', reason: e.message, motion: 'unknown' });
                } else {
                    record({ step: s.n, module: 'mss54', what: `RAM_${s.address}`, request: null, response: null, outcome: 'failed', reason: e instanceof Error ? e.message : String(e), motion: 'unknown' });
                    laneFailed = true;
                    break;
                }
            }
        }
        if (held) {
            await page();
            continue;
        }
        if (laneFailed) {
            if (++lost >= LINK_LOST_AFTER) {
                run.end = 'link-lost';
                break;
            }
            await page();
            continue;
        }
        lost = 0;

        const now = deps.now();
        if (speedRead) speedReadAt = now;
        // Only the speed read in this cycle says how the car is: a cycle without it is `unknown`, and
        // nothing in it waits on the motion (needSpeed above).
        const motion = motionOf(vehicleStateFrom(values, now), now);

        // ---- the module lane: other modules' read jobs whose values the plan samples -----------
        let moduleHeld = false;
        for (const lane of lanes) {
            if (lane.dropped) continue;
            const r = await moduleRead(lane, motion, values);
            if (r === 'held') {
                moduleHeld = true;
                break;
            }
        }
        if (moduleHeld) {
            await page();
            continue;
        }

        const t = secs();
        if (hasLiveSteps) {
            const sample = { t, values };
            run.samples.push(sample);
            clock.sampled();
            // The assistant may ask while the run goes on: kept near enough, not computed every sample.
            if (run.samples.length % 10 === 0) run.timing = clock.read();
            deps.onSample?.(sample);
            for (const s of plan.steps) {
                if (s.kind !== 'capture') continue;
                const count = run.captures.filter((c) => c.step === s.n).length;
                const after = lastCapture.get(s.n);
                if (count >= (s.times ?? 99) || (after !== undefined && t <= after)) continue;
                if (holds(s.condition, values)) {
                    const c = { step: s.n, at: t, from: Math.max(0, t - s.preS), to: t + s.postS };
                    run.captures.push(c);
                    lastCapture.set(s.n, c.to);
                }
            }
        }

        // ---- the one-shot lane: at most one step, if its `when` is now -------------------------
        // At most one step goes. A step held for a stationary car says why on itself and lets the
        // next due step have the cycle: a parked-only read no longer stands in front of a fault read
        // that may go while moving.
        for (const s of plan.steps) {
            const st = stepOf(s.n);
            if (st.state !== 'pending' || !oneShotDue(s, motion)) continue;
            const exchanges = run.exchanges.length;
            const sent = st.sent;
            const from = performance.now();
            if (s.kind === 'adapt') await (s.module === 'smg2' ? smgAdaptShot(s, motion) : adaptShot(s, motion));
            else if (s.kind === 'faults' || s.kind === 'read') await oneShot(s, motion);
            const held = st.state === 'pending' && st.sent === sent && run.exchanges.length === exchanges && st.waiting !== undefined;
            if (!held) {
                clock.add(`step ${s.n}`, performance.now() - from);
                break;
            }
        }

        if (!hasLiveSteps && run.steps.every((s) => s.state !== 'pending')) {
            run.end = 'done';
            break;
        }
        cycle++;
        await page();
    }

    run.endedAt = deps.now();
    run.timing = clock.read();
    run.judges = judges.map((j) => judge(j, run.samples));
    return run;

    /**
     * The MSS54's learned values, every block the table can read, as the ADAPTATION tab reads them.
     * Each block asks the gate on its own; a block the DME refuses is recorded and the rest still
     * go, because four of five learned blocks beat none.
     */
    async function adaptShot(s: Extract<ProbeStep, { kind: 'adapt' }>, motion: Motion) {
        const st = stepOf(s.n);
        const settle = (state: StepState, reason?: string) => {
            st.state = state;
            if (reason) st.reason = reason;
            deps.onStep?.(s.n, state);
        };
        const gates = MSS54_ADAPTATION_BLOCKS.map((b) => ({ block: b, gate: mayRunProtocolRead(`mss54:ADAPT_${b.selection}`, 'status-read', deps.ledger(), motion) }));
        const blocked = gates.find((g) => !g.gate.allowed);
        if (blocked && !blocked.gate.allowed) {
            // A moving car is not a refusal: the step waits for the car to stop.
            if (blocked.gate.reason === 'run_block_moving') {
                st.waiting = heldFor(motion);
                return;
            }
            settle('refused', blocked.gate.reason);
            record({ step: s.n, module: 'mss54', what: `ADAPT_${blocked.block.selection}`, request: null, response: null, outcome: 'refused', reason: blocked.gate.reason, motion });
            return;
        }
        if (gates.some((g) => g.gate.allowed && g.gate.requires === 'parked') && motion !== 'parked') {
            st.waiting = heldFor(motion);
            return;
        }
        delete st.waiting;

        for (const { block } of gates) {
            const req = liveBlockRequest(block.selection);
            const what = `ADAPT_${block.selection}`;
            const hex = toHex(buildDs2Frame(Ds2Address.DME, req.control, req.payload));
            try {
                const frame = await dme.exchangeWithRetry(req.control, req.payload, { attempts: 2 });
                deps.link.assertPositive(frame, `Adaptation block ${block.selection}`);
                const response = toHex(frame.payload);
                record({ step: s.n, module: 'mss54', what, request: hex, response, outcome: 'ok', motion });
                if (frame.payload.length < adaptationBlockMinLength(block)) {
                    record({ step: s.n, module: 'mss54', what, request: hex, response, outcome: 'rejected', reason: `answered ${frame.payload.length} bytes, needs ${adaptationBlockMinLength(block)}`, motion });
                }
                for (const v of decodeAdaptationBlock(block, frame.payload)) run.adaptations![`adapt:${block.selection}:${v.symbol}`] = v.value;
                if (motion === 'parked') observe({ id: `mss54:${what}`, telegram: hex, response, at: deps.now() });
            } catch (e) {
                if (gateHeld(e)) return;
                const message = e instanceof Error ? e.message : String(e);
                const refused = isDs2Error(e) && e.code === 'NEGATIVE_RESPONSE';
                record({ step: s.n, module: 'mss54', what, request: hex, response: null, outcome: refused ? 'rejected' : 'failed', reason: message, motion });
                if (!refused) {
                    const n = (failures.get(s.n) ?? 0) + 1;
                    failures.set(s.n, n);
                    if (n >= ONE_SHOT_ATTEMPTS) settle('failed', message);
                    return;
                }
            }
        }
        st.sent++;
        if (st.sent >= (s.times ?? 1)) settle('done');
    }

    /**
     * Whether this module read may go only to a car measured stationary, asked of the gate as things
     * stand now (a kill list, the owner's leave): then the speed is read before it in the same cycle.
     */
    function laneWaitsOnMotion(lane: ModuleLane): boolean {
        const mod = deps.module(lane.module);
        const hit = lane.job.startsWith('FS_') ? null : mod?.job(lane.job);
        // The link measures the car itself for a native measurement; a lane that is refused is dropped by moduleRead.
        if (!mod || !hit || nativeMeasurement(mod.results, lane.module, lane.job)) return false;
        const v = mayRun(hit.job, hit.telegram, deps.ledger(), { moduleId: lane.module, motion: 'unknown' });
        return v.allowed && v.requires === 'parked';
    }

    /**
     * One module read job for the sample: its gate, its frame, its answer read by the job's own SGBD
     * code into the channels the plan named. 'held' when another frame of this tab holds the link.
     */
    async function moduleRead(lane: ModuleLane, motion: Motion, values: Record<string, number | null>): Promise<'ok' | 'held' | 'skipped'> {
        const channels = [...lane.results].filter((r) => r !== '*').map((r) => `${lane.module}:${lane.job}:${r}`);
        for (const c of channels) values[c] = null;
        const what = lane.job;
        const drop = (outcome: ExchangeOutcome, reason: string, request: string | null = null) => {
            lane.dropped = reason;
            record({ step: 0, module: lane.module, what, request, response: null, outcome, reason, motion });
            return 'skipped' as const;
        };
        const mod = deps.module(lane.module);
        if (!mod) return drop('refused', 'unknown module');
        const hit = mod.job(lane.job);
        if (!hit || hit.job.class !== 'read' || hit.job.args.length || lane.job.startsWith('FS_')) return drop('refused', 'not an argument-free telemetry read');
        // Never sampled, as in DATALOG (sgbd/logChannels): its answer would sit in every sample's record.
        if (jobReturnsVin(hit.job)) return drop('refused', 'it returns the VIN, which is not recorded');
        const spec = nativeMeasurement(mod.results, lane.module, what);
        if (spec) {
            if (!deps.measurementExchange) return drop('refused','This link cannot read the native measurement');
            try {
                const r = await clock.time(`${lane.module} ${what}`, () => deps.measurementExchange!(lane.module, spec, hit.job));
                record({ step: 0, module: lane.module, what, request: r.request, response: r.response,
                    outcome: r.value === null ? 'rejected' : 'ok', motion });
                values[[lane.module, what, spec.result].join(':')] = r.value;
                lane.failures = 0;
                return 'ok';
            } catch (e) {
                if (gateHeld(e)) return 'held';
                const reason = e instanceof Error ? e.message : String(e);
                record({ step: 0, module: lane.module, what, request: null, response: null, outcome: 'failed', reason, motion });
                if (++lane.failures >= LINK_LOST_AFTER) lane.dropped = reason;
                return 'skipped';
            }
        }
        if (!mod.results?.jobs[lane.job]) return drop('refused', 'no SGBD code ships to read this answer (tools/gen_sgbd_results.py)');
        const verdict = mayRun(hit.job, hit.telegram, deps.ledger(), { moduleId: lane.module, motion });
        // Moving, or not measured parked: this sample goes without it; it is read when it may be.
        if (!verdict.allowed) return verdict.reason === 'run_block_moving' ? 'skipped' : drop('refused', verdict.reason);
        if (verdict.requires === 'parked' && motion !== 'parked') return 'skipped';
        const bytes = telegramBytes(verdict.telegram.hex);
        if (!bytes || bytes[0] !== mod.protocol.address) return drop('refused', 'run_block_noTelegram');
        const hex = verdict.telegram.hex;
        // A KWP-on-DS2 module (the DSC MK60): the frame its own code and EdiabasLib build alike goes as
        // every read of it does (the link's kwpExchange), and its own code reads the whole answer.
        if (mod.protocol.kwp) {
            const f = kwpFrameOf(hex, `${what} (PROBE)`);
            if (!f || !deps.kwpExchange) return drop('refused', f ? 'KWP2000-shaped frames: this link cannot send them here' : 'run_block_noTelegram');
            try {
                const answer = await clock.time(`${lane.module} ${what}`, () => deps.kwpExchange!(lane.module, mod.protocol.address, f, what));
                const whole = answer.bytes ?? Uint8Array.from([0xb8, 0xf1, f.target, answer.data.length, ...answer.data, 0]);
                lane.failures = 0;
                const results = mod.results;
                const telemetry = clock.timeSync('decode', () => telemetryValues(results, what, hex, whole, true));
                for (const v of telemetry) {
                    if (typeof v.value !== 'number') continue;
                    const c = `${lane.module}:${lane.job}:${v.name}`;
                    if (lane.results.has('*') || lane.results.has(v.name)) values[c] = v.value;
                }
                if (!lane.answered) {
                    lane.answered = true;
                    record({ step: 0, module: lane.module, what, request: hex, response: toHex(whole), outcome: 'ok', motion, values: telemetry });
                    if (!telemetry.length) record({ step: 0, module: lane.module, what, request: hex, response: toHex(whole), outcome: 'rejected', reason: 'no complete numeric result', motion });
                }
                if (motion === 'parked') observe({ id: `${lane.module}:${what}`, telegram: hex, response: toHex(whole), at: deps.now() });
                return 'ok';
            } catch (e) {
                if (gateHeld(e)) return 'held';
                const message = e instanceof Error ? e.message : String(e);
                if (isDs2Error(e) && (e.code === 'NEGATIVE_RESPONSE' || e.code === 'NOT_SENT')) return drop('rejected', message, hex);
                record({ step: 0, module: lane.module, what, request: hex, response: null, outcome: 'failed', reason: message, motion });
                if (++lane.failures >= LINK_LOST_AFTER) lane.dropped = message;
                return 'skipped';
            }
        }
        const sequence = sequenceOf(verdict.telegram);
        try {
            let request = hex;
            let response: string;
            let telemetry: ReadValue[];
            if (sequence) {
                const r = await clock.time(`${lane.module} ${what}`, () => sequenceExchange(mod, lane.module, what, sequence, { attempts: 2, timeoutMs: SAMPLE_TIMEOUT_MS }));
                ({ request, response } = r);
                telemetry = r.read.numbers;
            } else {
                const frame = await clock.time(`${lane.module} ${what}`, () => deps.link.to(mod.protocol.address).exchangeWithRetry(bytes[2], bytes.slice(3, bytes.length - 1), {
                    attempts: 2,
                    ...(mod.protocol.address === Ds2Address.DME ? {} : { timeoutMs: SAMPLE_TIMEOUT_MS }),
                }));
                deps.link.assertPositive(frame, `${lane.module} ${what}`);
                response = toHex(frame.payload);
                const results = mod.results;
                telemetry = clock.timeSync('decode', () => [
                    ...telemetryValues(results, what, hex, answerFrame(frame.address, frame.controlOrStatus, frame.payload)),
                    ...readCanValues(lane.module, lane.job, frame.controlOrStatus, frame.payload),
                ]);
            }
            lane.failures = 0;
            for (const v of telemetry) {
                if (typeof v.value !== 'number') continue;
                const c = `${lane.module}:${lane.job}:${v.name}`;
                if (lane.results.has('*') || lane.results.has(v.name)) values[c] = v.value;
            }
            // The first answer of the run is kept whole, as evidence of what this read looks like.
            if (!lane.answered) {
                lane.answered = true;
                record({ step: 0, module: lane.module, what, request, response, outcome: 'ok', motion, values: telemetry });
                if (!telemetry.length) record({ step: 0, module: lane.module, what, request, response, outcome: 'rejected', reason: 'no complete numeric result', motion });
            }
            if (motion === 'parked') observe({ id: `${lane.module}:${what}`, telegram: request, response, at: deps.now() });
            return 'ok';
        } catch (e) {
            if (gateHeld(e)) return 'held';
            const message = e instanceof Error ? e.message : String(e);
            if (isDs2Error(e) && e.code === 'NEGATIVE_RESPONSE') return drop('rejected', message, hex);
            // The job's own code would send another frame than the ones agreed: it will next time too.
            if (sequence && !isDs2Error(e)) return drop('refused', message, hex);
            record({ step: 0, module: lane.module, what, request: hex, response: null, outcome: 'failed', reason: message, motion });
            if (++lane.failures >= LINK_LOST_AFTER) lane.dropped = message;
            return 'skipped';
        }
    }

    /**
     * A read job that sends several frames, run by its own code (sgbd/sequenceRead). The frames and the
     * answers are kept as evidence joined in order; an IDENT it asks first is kept without its bytes,
     * as in the fault read (`jobFaults`): they name the car's parts.
     */
    async function sequenceExchange(mod: ProbeModule, module: string, jobId: string, frames: readonly string[], retry?: { attempts: number; timeoutMs?: number }) {
        const to = deps.link.to(mod.protocol.address);
        const read = await readSequence({ module, address: mod.protocol.address, jobId, results: mod.results!, frames }, async (control, payload) => {
            const frame = await to.exchangeWithRetry(control, payload, retry);
            deps.link.assertPositive(frame, `${module} ${jobId}`);
            return frame;
        });
        const shown = (x: SequenceExchange) => (telegramBytes(x.request)?.[2] === 0x00 ? `(IDENT: ${x.frame.payload.length} bytes)` : toHex(x.frame.payload));
        return { read, request: read.exchanges.map((x) => x.request).join(' | '), response: read.exchanges.map(shown).join(' | ') };
    }

    /**
     * SMG II's learned values: ADAPTIONSWERTE_LESEN with argument 0 (clutch), 1 (gearbox) and 2
     * (gearbox data). The frame for each argument is built by the job's own code (a dry run of
     * lib/sgbd/vm), must carry a control byte that reads on SMG II, and goes through the gate like
     * the MSS54's blocks. A refusal of one argument is recorded and the others still go.
     */
    async function smgAdaptShot(s: Extract<ProbeStep, { kind: 'adapt' }>, motion: Motion) {
        const st = stepOf(s.n);
        const settle = (state: StepState, reason?: string) => {
            st.state = state;
            if (reason) st.reason = reason;
            deps.onStep?.(s.n, state);
        };
        const job = 'ADAPTIONSWERTE_LESEN';
        const mod = deps.module('smg2');
        const code = mod?.results?.jobs[job];
        if (!mod || !code || !mod.results) {
            settle('refused', 'no SGBD code ships for SMG II learned values');
            record({ step: s.n, module: 'smg2', what: job, request: null, response: null, outcome: 'refused', reason: st.reason, motion });
            return;
        }
        const results = mod.results;
        const gates = ['0', '1', '2'].map((arg) => ({ arg, gate: mayRunProtocolRead(`smg2:${job}:${arg}`, 'status-read', deps.ledger(), motion) }));
        const blocked = gates.find((g) => !g.gate.allowed);
        if (blocked && !blocked.gate.allowed) {
            if (blocked.gate.reason === 'run_block_moving') {
                st.waiting = heldFor(motion);
                return;
            }
            settle('refused', blocked.gate.reason);
            record({ step: s.n, module: 'smg2', what: `${job}(${blocked.arg})`, request: null, response: null, outcome: 'refused', reason: blocked.gate.reason, motion });
            return;
        }
        if (gates.some((g) => g.gate.allowed && g.gate.requires === 'parked') && motion !== 'parked') {
            st.waiting = heldFor(motion);
            return;
        }
        delete st.waiting;
        const to = deps.link.to(mod.protocol.address);
        for (const { arg } of gates) {
            const what = `${job}(${arg})`;
            const dry = runSgbdJob({ code: jobCode(code), base: code.base }, { args: [arg], tables: results.tables });
            const req = dry.request;
            if (!req || req.length < 3 || req[0] !== mod.protocol.address || !isReadOnlyControl(req[2], 'smg2')) {
                record({ step: s.n, module: 'smg2', what, request: req ? hexOf(req) : null, response: null, outcome: 'refused', reason: req ? 'the job builds a frame that is not a read on SMG II' : `the job built no frame (${dry.stopped?.reason ?? 'no send'})`, motion });
                continue;
            }
            const sent = withChecksum(req);
            const hex = hexOf(sent);
            try {
                const frame = await to.exchangeWithRetry(req[2], req.slice(3), { attempts: 2 });
                deps.link.assertPositive(frame, `SMG II ${what}`);
                const response = toHex(frame.payload);
                const run2 = runSgbdJob({ code: jobCode(code), base: code.base }, { args: [arg], tables: results.tables, sent, answer: answerFrame(frame.address, frame.controlOrStatus, frame.payload) });
                const folded = foldResults(run2.results);
                record({ step: s.n, module: 'smg2', what, request: hex, response, outcome: 'ok', motion, values: folded.values });
                if (run2.stopped) record({ step: s.n, module: 'smg2', what, request: hex, response, outcome: 'rejected', reason: `read stopped: ${run2.stopped.reason}`, motion });
                for (const v of folded.values) if (typeof v.value === 'number') run.adaptations![`adapt:smg2.${arg}:${v.name}`] = v.value;
                if (motion === 'parked') observe({ id: `smg2:${what}`, telegram: hex, response, at: deps.now() });
            } catch (e) {
                if (gateHeld(e)) return;
                const message = e instanceof Error ? e.message : String(e);
                const refused = isDs2Error(e) && e.code === 'NEGATIVE_RESPONSE';
                record({ step: s.n, module: 'smg2', what, request: hex, response: null, outcome: refused ? 'rejected' : 'failed', reason: message, motion });
                if (!refused) {
                    const n = (failures.get(s.n) ?? 0) + 1;
                    failures.set(s.n, n);
                    if (n >= ONE_SHOT_ATTEMPTS) settle('failed', message);
                    return;
                }
            }
        }
        st.sent++;
        if (st.sent >= (s.times ?? 1)) settle('done');
    }

    async function oneShot(s: Extract<ProbeStep, { kind: 'faults' | 'read' }>, motion: Motion) {
        const st = stepOf(s.n);
        const mod = deps.module(s.module);
        const settle = (state: StepState, reason?: string) => {
            st.state = state;
            if (reason) st.reason = reason;
            deps.onStep?.(s.n, state);
        };
        // A KWP-on-DS2 module (DSC MK60): its fault read goes as the scan sends it (its own frames,
        // read by its own FS_LESEN code where that reads to the end, else as ISO 14230 lays a $58 out).
        if (mod?.protocol.kwp) {
            if (s.kind === 'faults' && mod.protocol.kwp.faults.length > 0 && deps.kwpExchange) return kwpFaults(s, mod, motion);
            if (s.kind === 'read' && deps.kwpExchange) return kwpJobRead(s, mod, motion);
            settle('refused', 'KWP2000-shaped frames: this link cannot send them here');
            record({ step: s.n, module: s.module, what: s.kind === 'read' ? s.job : 'FS_LESEN', request: null, response: null, outcome: 'refused', reason: st.reason, motion });
            return;
        }
        if (!mod) {
            settle('refused', 'unknown module');
            record({ step: s.n, module: s.module, what: s.kind === 'read' ? s.job : 'FS_LESEN', request: null, response: null, outcome: 'refused', reason: 'unknown module', motion });
            return;
        }

        // What would go out, and whether the gate lets it.
        let frames: Array<{ hex: string; control: number; payload: Uint8Array }>;
        let what: string;
        let requires: 'parked' | 'none';
        // A read job that sends several frames goes as its own code runs it, not as its first frame.
        let sequence: readonly string[] | null = null;
        if (s.kind === 'faults') {
            what = 'FS_LESEN';
            // The module's own FS_LESEN conducts the read where its code ships, as DIAGNOSIS and the scan do.
            const byJob = mod.protocol.decoder !== 'mss54' && hasFaultJob(mod.results ?? null);
            if (!byJob && mod.protocol.faults.length === 0) {
                settle('refused', 'no fault-read frame in its SGBD');
                record({ step: s.n, module: s.module, what, request: null, response: null, outcome: 'refused', reason: st.reason, motion });
                return;
            }
            const gate = mayRunProtocolRead(`${s.module}:FS_LESEN`, 'fault-read', deps.ledger(), motion);
            if (!gate.allowed) return refuse(gate.reason);
            if (byJob) {
                if (gate.requires === 'parked' && motion !== 'parked') {
                    st.waiting = heldFor(motion);
                    return;
                }
                delete st.waiting;
                return jobFaults(s, mod, mod.results!, motion);
            }
            frames = [...mod.protocol.faults];
            requires = gate.requires;
        } else {
            what = s.job;
            const hit = mod.job(s.job);
            if (!hit) {
                settle('refused', 'not in the catalogue');
                record({ step: s.n, module: s.module, what, request: null, response: null, outcome: 'refused', reason: st.reason, motion });
                return;
            }
            const verdict = mayRun(hit.job, hit.telegram, deps.ledger(), { moduleId: s.module, motion });
            if (!verdict.allowed) return refuse(verdict.reason);
            const bytes = telegramBytes(verdict.telegram.hex);
            if (!bytes || bytes[0] !== mod.protocol.address) return refuse('run_block_noTelegram');
            frames = [{ hex: verdict.telegram.hex, control: bytes[2], payload: bytes.slice(3, bytes.length - 1) }];
            requires = verdict.requires;
            if (mod.results?.jobs[what]) sequence = sequenceOf(verdict.telegram);
        }
        // The car as measured this cycle. Not parked: the step waits, and says so on the step (the
        // run's overview shows it); no exchange is recorded, because nothing was sent — it goes when
        // the car stops.
        if (requires === 'parked' && motion !== 'parked') {
            st.waiting = heldFor(motion);
            return;
        }
        delete st.waiting;

        const to = deps.link.to(mod.protocol.address);
        const answers: Array<{ request: string; frame: Ds2Frame }> = [];
        for (const f of frames) {
            try {
                if (sequence) {
                    const { read, request, response } = await sequenceExchange(mod, s.module, what, sequence);
                    record({ step: s.n, module: s.module, what, request, response, outcome: 'ok', motion, values: read.values });
                    if (motion === 'parked') observe({ id: `${s.module}:${what}`, telegram: request, response, at: deps.now() });
                    continue;
                }
                const frame = await to.exchangeWithRetry(f.control, f.payload);
                deps.link.assertPositive(frame, `${s.module} ${what}`);
                const response = toHex(frame.payload);
                let decoded: ReturnType<typeof decodeRead> = null;
                if (s.kind === 'read') {
                    try {
                        decoded = decodeRead(mod.results ?? null, what, f.hex, answerFrame(frame.address, frame.controlOrStatus, frame.payload));
                    } catch {
                        decoded = null;
                    }
                }
                answers.push({ request: f.hex, frame });
                // The MSS54 is asked on until every fault it counted has come. The loop goes on to what is added here.
                if (s.kind === 'faults' && mod.protocol.decoder === 'mss54' && answers.length === frames.length) {
                    const page = nextFaultPage(mod.protocol.address, frames, answers.map((a) => a.frame));
                    if (page) frames.push(page);
                }
                // A fault read's faults, once every frame has answered: on its last exchange.
                const faults = s.kind === 'faults' && answers.length === frames.length ? faultsOf(mod, frames, answers) : null;
                record({ step: s.n, module: s.module, what, request: f.hex, response, outcome: 'ok', motion, ...(decoded ? { values: decoded.values } : {}), ...(faults ? { faults } : {}) });
                if (motion === 'parked') observe({ id: `${s.module}:${what}`, telegram: f.hex, response, at: deps.now() });
            } catch (e) {
                if (gateHeld(e)) return;
                if (isDs2Error(e) && e.code === 'NEGATIVE_RESPONSE') {
                    settle('rejected', e.message);
                    record({ step: s.n, module: s.module, what, request: f.hex, response: null, outcome: 'rejected', reason: e.message, motion });
                    return;
                }
                const n = (failures.get(s.n) ?? 0) + 1;
                failures.set(s.n, n);
                const message = e instanceof Error ? e.message : String(e);
                record({ step: s.n, module: s.module, what, request: f.hex, response: null, outcome: 'failed', reason: message, motion });
                if (n >= ONE_SHOT_ATTEMPTS) settle('failed', message);
                return;
            }
        }
        st.sent++;
        if (st.sent >= (s.times ?? 1)) settle('done');

        function refuse(reason: RunBlockKey) {
            // A moving car is not a refusal of the step — it waits for the car to stop.
            if (reason === 'run_block_moving') {
                st.waiting = heldFor(motion);
                return;
            }
            settle('refused', reason);
            record({ step: s.n, module: s.module, what, request: null, response: null, outcome: 'refused', reason, motion });
        }
    }

    /**
     * A module's fault memory read by its own FS_LESEN (../sgbd/faultRead), as DIAGNOSIS and the scan read
     * it. The frames found in its table are not that read: SMG II's holds `04 00`, which answers with the
     * count and the odometer only, and sending it left a stored fault without its code (2026-12-26).
     *
     * An IDENT the job sends first is recorded without its bytes: they name the car's parts.
     */
    async function jobFaults(s: Extract<ProbeStep, { kind: 'faults' }>, mod: ProbeModule, table: SgbdResultsTable, motion: Motion) {
        const st = stepOf(s.n);
        const settle = (state: StepState, reason?: string) => {
            st.state = state;
            if (reason) st.reason = reason;
            deps.onStep?.(s.n, state);
        };
        const to = deps.link.to(mod.protocol.address);
        const sent: Array<Parameters<typeof record>[0]> = [];
        // What the line did, kept apart from the job's own account of it: the job ends on any of these alike.
        let held = false;
        let lineError: string | null = null;
        const read = await readFaultsByJob(
            table,
            s.module,
            mod.protocol.address,
            async (control, payload) => {
                const bytes = buildDs2Frame(mod.protocol.address, control, payload);
                const ident = isCommonIdent(bytes);
                const x = { step: s.n, module: s.module, what: ident ? 'IDENT' : 'FS_LESEN', request: toHex(bytes), motion };
                try {
                    const f = await to.exchangeWithRetry(control, payload);
                    deps.link.assertPositive(f, `${s.module} FS_LESEN`);
                    const response = toHex(f.payload);
                    sent.push({ ...x, t: secs(), outcome: 'ok', ...(ident ? { response: null, reason: `identification (${f.payload.length} bytes), not kept` } : { response }) });
                    if (motion === 'parked' && !ident) observe({ id: `${s.module}:FS_LESEN`, telegram: x.request, response, at: deps.now() });
                    return answerFrame(f.address, f.controlOrStatus, f.payload);
                } catch (e) {
                    if (gateHeld(e)) {
                        held = true;
                        throw e;
                    }
                    const message = e instanceof Error ? e.message : String(e);
                    // A refusal is an answer the job reads (its status byte), as EDIABAS hands it over.
                    const status = isDs2Error(e) && e.code === 'NEGATIVE_RESPONSE' ? (e.detail as { status?: unknown } | undefined)?.status : undefined;
                    sent.push({ ...x, t: secs(), response: null, outcome: typeof status === 'number' ? 'rejected' : 'failed', reason: message });
                    if (typeof status === 'number') return answerFrame(mod.protocol.address, status, new Uint8Array(0));
                    lineError = message;
                    throw e;
                }
            },
            (e) => isDs2Error(e) && e.kind === 'timeout',
        );
        // The faults go on the read's last exchange that was answered, once the job got to its verdict.
        const faults = held || lineError !== null ? null : sgbdFaults(read.read);
        const last = sent.reduce((at, x, i) => (x.outcome === 'ok' ? i : at), -1);
        sent.forEach((x, i) => record(faults && i === last ? { ...x, faults } : x));
        // Another frame held the link: the read starts over on a later cycle.
        if (held) return;
        if (lineError !== null) {
            const n = (failures.get(s.n) ?? 0) + 1;
            failures.set(s.n, n);
            if (n >= ONE_SHOT_ATTEMPTS) settle('failed', lineError);
            return;
        }
        if (read.outcome === 'refused') {
            settle('refused', read.reason);
            record({ step: s.n, module: s.module, what: 'FS_LESEN', request: null, response: null, outcome: 'refused', reason: read.reason, motion });
            return;
        }
        if (read.outcome === 'rejected') return settle('rejected', sent.find((x) => x.outcome === 'rejected')?.reason ?? read.reason);
        // The job ended before the module answered anything: nothing was read, and the step does not say it was.
        if (last < 0) {
            settle('failed', read.reason);
            record({ step: s.n, module: s.module, what: 'FS_LESEN', request: null, response: null, outcome: 'failed', reason: read.reason, motion });
            return;
        }
        st.sent++;
        // Answered, but the job did not get to its verdict: the bytes are kept, and the step says where it ended.
        if (st.sent >= (s.times ?? 1)) settle('done', faults ? undefined : read.reason);
    }

    /**
     * One read of a DSC MK60 job: the frame its own code and EdiabasLib build alike (the gate's), KWP-shaped
     * on the DS2 line as every read of it goes, and the whole answer read by the job's own code.
     */
    async function kwpJobRead(s: Extract<ProbeStep, { kind: 'read' }>, mod: ProbeModule, motion: Motion) {
        const st = stepOf(s.n);
        const what = s.job;
        const settle = (state: StepState, reason?: string) => {
            st.state = state;
            if (reason) st.reason = reason;
            deps.onStep?.(s.n, state);
        };
        const refuse = (reason: string) => {
            settle('refused', reason);
            record({ step: s.n, module: s.module, what, request: null, response: null, outcome: 'refused', reason, motion });
        };
        const hit = mod.job(what);
        if (!hit) return refuse('not in the catalogue');
        const verdict = mayRun(hit.job, hit.telegram, deps.ledger(), { moduleId: s.module, motion });
        if (!verdict.allowed) {
            if (verdict.reason === 'run_block_moving') {
                st.waiting = heldFor(motion);
                return;
            }
            return refuse(verdict.reason);
        }
        if (verdict.requires === 'parked' && motion !== 'parked') {
            st.waiting = heldFor(motion);
            return;
        }
        delete st.waiting;
        // One frame, the job's own: a job that sends several is not read here.
        const f = (verdict.telegram.sequence?.length ?? 0) > 1 ? null : kwpFrameOf(verdict.telegram.hex, `${what} (PROBE)`);
        if (!f || f.hex !== verdict.telegram.hex.trim().toLowerCase().replace(/\s+/g, ' ')) return refuse('run_block_noTelegram');
        try {
            const answer = await deps.kwpExchange!(s.module, mod.protocol.address, f, what);
            const whole = answer.bytes ?? Uint8Array.from([0xb8, 0xf1, f.target, answer.data.length, ...answer.data, 0]);
            let decoded: ReturnType<typeof decodeRead> = null;
            try {
                decoded = decodeRead(mod.results ?? null, what, f.hex, whole);
            } catch {
                decoded = null;
            }
            record({ step: s.n, module: s.module, what, request: f.hex, response: toHex(answer.data), outcome: 'ok', motion, ...(decoded ? { values: decoded.values } : {}) });
            if (motion === 'parked') observe({ id: `${s.module}:${what}`, telegram: f.hex, response: toHex(answer.data), at: deps.now() });
        } catch (e) {
            if (gateHeld(e)) return;
            const message = e instanceof Error ? e.message : String(e);
            const rejected = isDs2Error(e) && (e.code === 'NEGATIVE_RESPONSE' || e.code === 'NOT_SENT');
            record({ step: s.n, module: s.module, what, request: f.hex, response: null, outcome: rejected ? 'rejected' : 'failed', reason: message, motion });
            if (rejected) return settle('rejected', message);
            const n = (failures.get(s.n) ?? 0) + 1;
            failures.set(s.n, n);
            if (n >= ONE_SHOT_ATTEMPTS) settle('failed', message);
            return;
        }
        st.sent++;
        if (st.sent >= (s.times ?? 1)) settle('done');
    }

    /** The DSC MK60's fault memory: its own FS_LESEN frames, KWP-shaped on the DS2 line, as the scan reads it. */
    async function kwpFaults(s: Extract<ProbeStep, { kind: 'faults' }>, mod: ProbeModule, motion: Motion) {
        const st = stepOf(s.n);
        const settle = (state: StepState, reason?: string) => {
            st.state = state;
            if (reason) st.reason = reason;
            deps.onStep?.(s.n, state);
        };
        const gate = mayRunProtocolRead(`${s.module}:FS_LESEN`, 'fault-read', deps.ledger(), motion);
        if (!gate.allowed) {
            if (gate.reason === 'run_block_moving') {
                st.waiting = heldFor(motion);
                return;
            }
            settle('refused', gate.reason);
            record({ step: s.n, module: s.module, what: 'FS_LESEN', request: null, response: null, outcome: 'refused', reason: gate.reason, motion });
            return;
        }
        if (gate.requires === 'parked' && motion !== 'parked') {
            st.waiting = heldFor(motion);
            return;
        }
        delete st.waiting;
        const frames = mod.protocol.kwp?.faults ?? [];
        const answers: { request: string; answer: Uint8Array }[] = [];
        const dtcs: ProbeFault[] = [];
        let shaped = true;
        for (const [i, f] of frames.entries()) {
            try {
                const answer = await deps.kwpExchange!(s.module, mod.protocol.address, f);
                if (answer.bytes) answers.push({ request: f.hex, answer: answer.bytes });
                const read = parseDtcsByStatus(answer.data);
                if (read) dtcs.push(...read.map((d) => ({ code: d.code, text: mod.faultText?.(String(d.code)) ?? null, kinds: [`status 0x${d.status.toString(16).padStart(2, '0')}`] })));
                else shaped = false;
                let faults: ProbeFault[] | null = null;
                if (i === frames.length - 1) {
                    const own = answers.length === frames.length ? sgbdFaults(decodeFaultRead(mod.results ?? null, answers)) : null;
                    faults = own ?? (shaped ? dtcs : null);
                }
                record({ step: s.n, module: s.module, what: 'FS_LESEN', request: f.hex, response: toHex(answer.data), outcome: 'ok', motion, ...(faults ? { faults } : {}) });
            } catch (e) {
                if (gateHeld(e)) return;
                const message = e instanceof Error ? e.message : String(e);
                const rejected = isDs2Error(e) && e.code === 'NEGATIVE_RESPONSE';
                record({ step: s.n, module: s.module, what: 'FS_LESEN', request: f.hex, response: null, outcome: rejected ? 'rejected' : 'failed', reason: message, motion });
                if (rejected) return settle('rejected', message);
                const n = (failures.get(s.n) ?? 0) + 1;
                failures.set(s.n, n);
                if (n >= ONE_SHOT_ATTEMPTS) settle('failed', message);
                return;
            }
        }
        st.sent++;
        if (st.sent >= (s.times ?? 1)) settle('done');
    }

    /** A DS2 fault read's faults: the MSS54's from its layout, any other module's by its own FS_LESEN code. */
    function faultsOf(mod: ProbeModule, asked: ReadonlyArray<{ payload: Uint8Array }>, answers: Array<{ request: string; frame: Ds2Frame }>): ProbeFault[] | null {
        try {
            if (mod.protocol.decoder === 'mss54') {
                return entriesOfPages(asked, answers.map((a) => a.frame))?.map((f) => {
                    const code = formatErrorCode(f.errorCode);
                    return { code, text: mod.faultText?.(code) ?? null, kinds: [`type ${formatErrorCode(f.errorType)}`, `count ${f.frequencyCounter}`] };
                }) ?? null;
            }
            return sgbdFaults(decodeFaultRead(mod.results ?? null, answers.map((x) => ({ request: x.request, answer: answerFrame(x.frame.address, x.frame.controlOrStatus, x.frame.payload) }))));
        } catch {
            return null;
        }
    }
}

/** A module's own FS_LESEN reading as PROBE keeps it; null where it did not read to its end. */
function sgbdFaults(read: SgbdFaultRead | null): ProbeFault[] | null {
    if (!read || read.stopped !== null || read.status !== 'OKAY') return null;
    return read.faults.map((f) => ({ code: f.code, text: f.text, kinds: f.kinds, ...(f.values.length ? { values: f.values } : {}) }));
}

/** The blocks a plan reads, for a cost line like the datalog's. */
export function probeBlocks(plan: Pick<ProbePlan, 'steps' | 'judge'>): number[] {
    return planBlockReads(liveChannels(plan.steps, plan.judge ?? [])).blocks.map((b) => b.selection);
}

