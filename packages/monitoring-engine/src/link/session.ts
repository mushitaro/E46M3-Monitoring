/**
 * One link to the car, with no screen: the session the app's hook (`src/hooks/useDs2Link.ts`) and
 * any other app's screens drive.
 *
 * Moved out of the hook unchanged in what it sends and when (2026-11-11). What it owns is the
 * session state machine and the discipline that the two apps share:
 *
 *   - error and errorKind are set by ONE helper and cleared by ONE helper. A
 *     stale "electrical" beside a fresh timeout is worse than no classification.
 *   - the keep-alive TIMER lives in the hook; the decision to skip lives here (`heartbeat`) and in
 *     the link. Gating the interval on UI state would be a second, weaker copy of the gate's rule.
 *   - both endings of a telemetry run land in the same teardown. A run stops
 *     because the user pressed stop OR because the link failed, and on an
 *     unstable cable the second is the common one.
 *
 * What the screen sees is one immutable snapshot (`getSnapshot`), replaced whenever a field changes
 * and announced to `subscribe`rs — the shape `useSyncExternalStore` reads. What the operations read
 * at send time (the mode, the module, the fitment, the car's state) are fields of this object, never
 * the snapshot: a value captured at render time can be stale in the one direction that matters.
 */

import {
    Ds2Address,
    Ds2Control,
    Ds2Error,
    type Ds2Link,
    FTDI_VENDOR_ID,
    buildDs2Frame,
    frameToBytes,
    describeStatus,
    isPositiveResponse,
    WebSerialTransport,
    createDs2Transport,
    detectTransportKind,
    isDs2Error,
    latencyTimerOf,
    toHex,
    type Ds2ByteTransport,
    type Ds2ErrorKind,
    type Ds2Frame,
    type Ds2Target,
    type TransportKind,
} from '@tsunagi/ds2-core';
import {
    ERROR_MEMORY_ENTRIES,
    ERROR_MEMORY_QUICKTEST,
    MSS54_ADAPTATION_BLOCKS,
    adaptationBlockMinLength,
    blockBySelection,
    decodeAdaptationBlock,
    decodeLiveBlock,
    liveBlockRequest,
    parseQuickTest,
    channelId,
    planBlockReads,
    type ChannelId,
    type ErrorMemoryEntry,
    type ErrorMemoryQuickTest,
} from '@tsunagi/ds2-mss54';
import { appNow, monoNow } from '../clock.ts';
import { kwpRequest, kwpExchange, kwpFrameOf, parseDtcsByStatus, type KwpFrame } from '../kwpOnDs2.ts';
import { finishFrame, initialShm } from '../sgbd/jobFrame.ts';
import { runSgbdJobLive, type SgbdTables } from '../sgbd/vm.ts';
import { whyNotSendable } from '../actuationGate.ts';
import type { ReadRecord } from '../investigation/readRecord.ts';
import { moduleProtocol, type ModuleProtocol } from '../moduleProtocol.ts';
import { loadEcuCatalog } from '../ecuCatalog.ts';
import { jobReturnsVin, withoutVin } from '../vin.ts';
import { otherAddressFor, otherAddressesOf } from '../otherAddress.ts';
import { bestTelegram, loadTelegrams } from '../telegrams.ts';
import { PracticePort, setPracticeAnswers } from '../practiceEcu.ts';
import { loadJobFramesOracle, type JobFramesOracle } from '../sgbd/agreedFrame.ts';
import { practiceCar, practiceDmeOf } from '../practiceCar.ts';
import { loadPracticeFleet, practiceModelFor, type PracticeFleet } from '../practiceFleet.ts';
import { learnPracticeBattery, type PracticeBattery } from '../practiceDmeBattery.ts';
import { ADAPTATION_READ } from '../sgbd/adaptationReads.ts';
import { speedSourcesFor } from '../speedSources.ts';
import { SAMPLE_TIMEOUT_MS, SPEED_REFRESH_MS, runProbe, type ProbeDeps, type ProbePlan, type ProbeRun } from '../probe/executor.ts';
import { modulesOf } from '../probe/plan.ts';
import { runScan, type ScanRun, type ScanTarget } from '../probe/scan.ts';
import { CLUSTER_VIN_UNVERIFIED } from '../clusterVin.ts';
import { EMPTY_IDENTITY, loadIdentity, type Identity } from '../identity.ts';
import { entriesOfPages, nextFaultPage } from '../faultPages.ts';
import { NO_FAULT_LAYOUTS, decodeByLayout, loadFaultLayouts, type FaultLayouts } from '../faultLayouts.ts';
import { answerFrame, decodeFaultRead, decodeRead, foldResults, telemetryValues, loadSgbdResults, type DecodedRead, type SgbdFaultRead, type SgbdResultsTable } from '../sgbd/results.ts';
import { hasFaultJob, readFaultsByJob, type JobFaultRead } from '../sgbd/faultRead.ts';
import { decisionFor } from '../policy.ts';
import type { CatalogJob } from '../ecuCatalog.ts';
import { mayReadWhileMoving, withdrawn } from '../ledger.ts';
import { exchangeMeasurement, nativeMeasurement, validMeasurement, type NativeMeasurement } from '../sgbd/nativeMeasurement.ts';
import { moduleLogGate, moduleLogHeldValues, moduleLogHeldWants, moduleLogKwpValues, moduleLogSequence, moduleLogValues, type ModuleLogRead } from '../sgbd/logChannels.ts';
import { DME_ADDRESS, commonIdent, fittedFrom, frameVerdict, isCommonIdent, isM3, kwpIdentityGroup, mayModuleBeSent, ruleFor, type Fitment, type Fitted } from '../variants.ts';
import type { Ledger } from '../ledger.ts';
import { mayRun, clearFaultsCommand, frameReadsInJob, readerOf, isReadOnlyControl, permitCovers, readFramesOf, telegramBytes, type ActuationPermit, type ReadFrames, type SendRequirement } from '../runGate.ts';
import { isReadNature, natureOf, MIN_RUN_VOLTAGE, ENGINE_RUNNING_RPM } from '../policy.ts';
import { NotSentError, notSentOf, type NotSent } from './notSent.ts';
import { BARE_MARKER, OrderedLink, type AskOptions, type Marker } from './orderedLink.ts';
import {
    VEHICLE_STATE_MAX_AGE_MS,
    motionOf,
    vehicleStateFrom,
    type LiveValues,
    type Motion,
    type VehicleState,
} from '../vehicleState.ts';
import type {
    AdaptationRead,
    CommsLogLine,
    JobRunResult,
    LinkFailure,
    LinkMode,
    LinkState,
    LiveSample,
    ParkedObservation,
    RawFaultRead,
} from './types.ts';

/**
 * While a screen that sends only on a standing car is open (`setWatchMotion`), the car's speed is read
 * on a quiet line every this many beats (4 s), so the screen says the car moves before anyone presses.
 */
export const MOTION_WATCH_BEATS = 2;

/** How often the hook calls `heartbeat`. */
export const KEEP_ALIVE_INTERVAL_MS = 2000;

/**
 * Hand the event loop back once per sample.
 *
 * This is a YIELD, not a cadence — the sample rate is still the round-trip time.
 * It is here because of a failure mode that only a fast device produces: when
 * the ECU answers synchronously (PRACTICE, or a future in-process simulator),
 * every await in an exchange resolves as a MICROTASK, and microtasks do not
 * yield to the macrotask queue. The poll loop then starves timers, rendering
 * and input outright — the tab simply stops responding.
 *
 * Real hardware hides this completely: a 197 ms round trip is a real wait, and
 * so was the 30 ms resync settle that used to be paid on every clean attempt.
 * Removing that settle (correctly — it was 30 ms of pure loss per exchange) is
 * what exposed the starvation. That is the shape of the bug worth remembering:
 * the accidental yield was load-bearing, and nothing said so.
 *
 * Deliberately setTimeout and NOT scheduler.yield(). scheduler.yield() resumes
 * in a continuation that is prioritised ahead of newly queued tasks, which is
 * the point of it — and it means a tight loop calling it still starves
 * rendering. Measured: the tab stayed unresponsive with scheduler.yield() and
 * recovered with setTimeout.
 *
 * setTimeout(0) is clamped to ~4 ms once nested, so this puts a ~250 Hz ceiling
 * on the loop. That is far above anything DS2 can do — a real round trip is
 * ~197 ms, i.e. about 5 Hz — so the ceiling is never the binding constraint on
 * a vehicle, only on a simulator that has no rate to report anyway.
 */
function yieldToEventLoop(): Promise<void> {
    return new Promise((r) => setTimeout(r, 0));
}

/**
 * The comms log is a ring buffer, not an unbounded array and not a DOM node.
 * The old app kept it only in the DOM, trimmed at 400 lines and lost it on
 * every reload — including the reloads its own service worker triggered — so
 * there was never anything to attach to a bug report.
 */
const LOG_CAPACITY = 5000;

/** What the connect log calls each backend. It has to name the one actually in use: the two do
 *  not measure the same thing, so a session that says the wrong one makes every timing in it
 *  unattributable. */
const TRANSPORT_LABEL: Record<Exclude<TransportKind, 'none'>, string> = {
    'web-serial': 'Web Serial',
    'web-usb-ftdi': 'WebUSB (FTDI)',
};

/**
 * A dismissed device chooser, from either backend.
 *
 * `navigator.serial.requestPort()` and `navigator.usb.requestDevice()` both reject with a
 * NotFoundError when the picker is closed without choosing. Neither transport wraps that
 * rejection — deliberately, and both say so in a comment — so the name survives to here. The
 * message test is a belt-and-braces for an engine that gets the name wrong.
 */
function isUserCancel(e: unknown): boolean {
    if (!(e instanceof Error)) return false;
    return e.name === 'NotFoundError' || /no (port|device) selected/i.test(e.message);
}

/**
 * How a job's frame is asked. A start whose stop is in hand is asked again like a read: heard twice, the
 * part is on, as it is heard once. One with no stop (a pulse, a counted step) goes once: with no answer
 * nobody knows whether it was heard, and sending it again could do it twice. A stop is sent until it is
 * answered, ahead of everything else. A read inside such a job is asked again as any read is.
 */
function askingFor(permit: ActuationPermit | undefined, bytes: Uint8Array, moduleId: string): AskOptions | undefined {
    if (permit?.kind === 'stop') return { urgent: true };
    return permit?.held || frameReadsInJob(bytes, readerOf(bytes, moduleId)) ? undefined : { attempts: 1 };
}

/**
 * Thrown where the app refuses before anything is sent. A plain Error on purpose: the
 * electrical-fault dialog must not claim a wiring problem for a decision of our own.
 */
function refuse(message: string): never {
    throw new Error(message);
}

/** The gate would let it go, on a car measured stationary only. */
const waitsOnMotion = (gate: ReturnType<typeof moduleLogGate>) => 'frame' in gate && gate.frame === null;
/** A sampled read of another module than the DME waits as PROBE's does (executor `SAMPLE_TIMEOUT_MS`). */
const sampleTimeout = (address: number) => (address === DME_ADDRESS ? {} : { timeoutMs: SAMPLE_TIMEOUT_MS });
const hex2 = (n: number) => `0x${n.toString(16).padStart(2, '0')}`;

/** The DME, which is where the car's speed is read from whichever module is in session. */
const DME = Ds2Address.DME;
/** MSS54 live block 19, "operating measurements": `v` and `v_asc` at offsets 0 and 2. */
const SPEED_BLOCK = 19;
/** The DME's own calculated gear (block 83, `gang`), read beside a recording that does not carry it. */
const GEAR_BLOCK = 83;
const GEAR_CHANNEL = channelId(GEAR_BLOCK, 'gang');
/** How often that gear is read: once a second is enough to tell a moment's gear, and costs a twentieth of a run. */
const GEAR_EVERY_S = 1;

/** A recording's channels changed while it ran: from `time` (its seconds) on, these, at `blocks` round trips a sample. */
export interface LogRetuned {
    /** Module channels actually installed at this sample boundary. */
    moduleChannels: string[];
    time: number;
    channels: ChannelId[];
    blocks: number;
}

/** The DME blocks a recording reads each sample: its channels', and the speed block when other modules' reads need the car's motion. */
function logBlocks(channels: readonly ChannelId[], withModules: boolean) {
    const planned = planBlockReads(channels).blocks;
    const speedBlock = blockBySelection(SPEED_BLOCK);
    // Not one of the channels: only the other modules' gate asks for it.
    const speedAdded = withModules && !!speedBlock && !planned.some((b) => b.selection === SPEED_BLOCK);
    return { blocks: speedAdded ? [...planned, speedBlock] : planned, wanted: new Set<ChannelId>(channels), speedAdded };
}

/** Engine speed (`n`) and battery (`ub`): measured before a job that drives something. */
const ENGINE_BLOCK = 3;

/** A cable this browser has already been allowed: an FTDI device over WebUSB, or a port over Web Serial. */
async function hasPermittedCable(): Promise<boolean> {
    const nav = navigator as unknown as {
        usb?: { getDevices(): Promise<{ vendorId: number }[]> };
        serial?: { getPorts(): Promise<unknown[]> };
    };
    try {
        const kind = detectTransportKind();
        if (kind === 'web-usb-ftdi') return (await nav.usb!.getDevices()).some((d) => d.vendorId === FTDI_VENDOR_ID);
        if (kind === 'web-serial') return (await nav.serial!.getPorts()).length > 0;
        return false;
    } catch {
        return false;
    }
}

/**
 * The transport for a reconnect: over WebUSB the FTDI transport already takes an allowed device
 * before it would ask; over Web Serial the first allowed port is handed in, so `requestPort` — the
 * chooser — is never reached.
 */
function permittedTransport(): ReturnType<typeof createDs2Transport> {
    const selected = createDs2Transport();
    if (selected.kind !== 'web-serial') return selected;
    const serial = (navigator as unknown as { serial: { getPorts(): Promise<unknown[]> } }).serial;
    return {
        kind: 'web-serial',
        transport: new WebSerialTransport({
            requestPort: async () => {
                const [port] = await serial.getPorts();
                if (!port) throw new Error('No allowed serial port.');
                return port as never;
            },
        }),
    };
}

/** What the screen sees of the link: replaced, never mutated, whenever one field changes. */
export interface LinkSnapshot {
    state: LinkState;
    mode: LinkMode;
    error: string | null;
    errorKind: Ds2ErrorKind | null;
    log: CommsLogLine[];
    /**
     * The identity's answer data, and the frame asked and the frame answered (hex), so a screen can read
     * it by the module's own IDENT job (canvas M2: 「SMG II の識別」). The frames are absent where the
     * answer came from a group's own question.
     */
    ident: { hex: string; length: number; request?: string; answer?: string } | null;
    /** Which module each address said it is on this link (variants), the DME's first. */
    fitment: Fitment;
    faults: ErrorMemoryEntry[] | null;
    quickTest: ErrorMemoryQuickTest | null;
    rawFaults: RawFaultRead[] | null;
    adaptations: AdaptationRead[] | null;
    lastRun: JobRunResult | null;
    /**
     * The last all-module scan, and how far one in progress has got. The scan stays across a module
     * switch (DISCONNECT, CONNECT): the list and the assistant's `monitoring_faults` read it. Whether
     * it was taken on this connection is `scanLive`; only such a scan vouches for a read (readFittedJob).
     */
    scan: ScanRun | null;
    scanLive: boolean;
    scanProgress: { done: number; total: number } | null;
    vehicleState: VehicleState | null;
    motion: Motion;
    /**
     * The last error's shape when it was the link's own refusal just before sending (`lastNotSent`), so
     * a screen can say it in the owner's words with the values measured then. Null with the error.
     */
    notSent: NotSent | null;
    /**
     * The module in session stopped answering its heartbeat (LINE_LOST_BEATS in a row): the cable or
     * the K-line is gone. Cleared, with its error, by the first beat that answers again.
     */
    lineLost: boolean;
    /**
     * How many times the line came back after being lost, or after a stop nobody answered: counted when the
     * module answers its beat again, never when the session ends or opens. `lineLost` turning false is not that: DISCONNECT clears it too.
     */
    lineReturns: number;
}

/** Who is told what, as it happens. Each may change at any time (`setHandlers`). */
export interface LinkHandlers {
    onFailure?: (failure: LinkFailure) => void;
    /** Told about each read that answered on a car measured stationary. Vehicle only. */
    onObserved?: (o: ParkedObservation) => void;
    /** Told about every read sent to the car and what came back, either way (the preview's read
     *  records). Vehicle only: PRACTICE sends nothing to a car. */
    onRead?: (r: Omit<ReadRecord, 'id'>) => void;
    /** Told when a job that drives something ran in PRACTICE through this send path (policy: practice first). */
    onPracticed?: (p: { moduleId: string; jobId: string; at: string }) => void;
    /**
     * Whether a DME that is not the MSS54 has had its own speed job seen above 0 km/h on a car (the ledger's
     * `speedSourceSeen`; owner, 2026-11-26, docs/NO-STOP.md D3). Until it has, its 0 is not taken as
     * stationary: a reading that never moves proves nothing. Vehicle only; PRACTICE does not ask.
     */
    speedSourceSeen?: (dmeModuleId: string) => boolean;
    /** Told when such a DME's own speed job answered above 0 on the car: the source is then the car's. Vehicle only. */
    onSpeedSourceSeen?: (s: { moduleId: string; job: string; kmh: number; at: string }) => void;
    /** Told about every run of a job that drives something on the car, either way (policy: record runs). Vehicle only. */
    onActuated?: (r: { moduleId: string; jobId: string; kind: 'run' | 'follow' | 'stop'; telegram: string; response: string | null; outcome: 'ok' | 'rejected' | 'failed'; reason: string | null; at: string; ecuIdent?: string }) => void;
}

/**
 * Who answered at a module's address while its part was on: the IDENT frame and the whole answer. A stop
 * nobody answered goes again after a reconnect only to a module that answers the same (`stopAgain`).
 */
export interface StopIdentity {
    mode: LinkMode;
    moduleId: string;
    address: number;
    /** The module's own IDENT frame, or null for the identification every link makes (`identify`). */
    request: string | null;
    answer: string;
}

const INITIAL: LinkSnapshot = {
    state: 'disconnected',
    mode: 'vehicle',
    error: null,
    errorKind: null,
    log: [],
    ident: null,
    fitment: new Map(),
    faults: null,
    quickTest: null,
    rawFaults: null,
    adaptations: null,
    lastRun: null,
    scan: null,
    scanLive: false,
    scanProgress: null,
    vehicleState: null,
    motion: 'unknown',
    notSent: null,
    lineLost: false,
    lineReturns: 0,
};

/** Heartbeats (or operations) in a row without an answer before the line is taken as lost (beats 2 s apart). */
export const LINE_LOST_BEATS = 2;

/** The sentence a lost line leaves in `error` (the screen says it in the owner's words from `lineLost`). */
export const LINE_LOST_MESSAGE = 'The line is lost: the module stopped answering its heartbeat (cable pulled or K-line down). Retrying.';

export class LinkSession {
    private snap: LinkSnapshot = INITIAL;
    private readonly listeners = new Set<() => void>();

    /**
     * The mode, read at send time rather than at render time.
     *
     * The byte-level refusal in `runRead` is the last thing between a control
     * byte and the car, and a `mode` captured in a closure can be stale in the
     * one direction that matters: a callback created while PRACTICE was on,
     * still held after a reconnect to a vehicle, would wave through 0x0c. A field
     * is read when the bytes go, so it cannot be older than the link.
     *
     * Written in exactly one place, next to the snapshot's `mode`, so the two cannot drift.
     */
    private modeNow: LinkMode = 'vehicle';
    /** The module the reads on screen came from; a connect to another one drops them. */
    private readsOf: string | null = null;
    /** The connection the last scan was taken on (`scanLive`). */
    private scanLink: Ds2Link | null = null;
    /**
     * What each address said to its common IDENT on this link, and which module that makes it
     * (variants). Empty at every connect: it is a fact about the car on the other end, and the
     * next connect may be another car. The link's send guard reads this; the screen the snapshot.
     */
    private fitmentNow: Map<number, Fitted> = new Map();
    /** What the module in session said to its own IDENT on the heartbeat (an address no rule tells apart has no other). */
    private beatIdent: StopIdentity | null = null;
    private askedWho = false;
    /** The group rules and the module map, loaded once a page; connect waits for them. */
    private identity: Identity = EMPTY_IDENTITY;
    private identityLoad: Promise<Identity> | null = null;
    /** Where each module's own SGBD reads its fault codes (faultLayouts), loaded once a page with the identity. */
    private faultLayouts: FaultLayouts = NO_FAULT_LAYOUTS;
    private faultLayoutsLoad: Promise<FaultLayouts> | null = null;
    private vehicleNow: VehicleState | null = null;

    private link: OrderedLink | null = null;
    /** Held alongside the link because the latency timer is a BACKEND capability, not a link one,
     *  and the run boundary that operates it lives here. */
    private transport: Ds2ByteTransport | null = null;
    private logLines: CommsLogLine[] = [];
    private polling = false;
    /** The loop running is a recording's (not PROBE's), and the channels it was asked to change to. */
    private logging = false;
    private logTune: { channels: ChannelId[]; reads: ModuleLogRead[]; ledger: (() => Ledger) | null } | null = null;
    private finished = true;
    /** An operation (`run`) is between its frames: the heartbeat keeps out of its gaps. */
    private busy = false;
    // The last failure's sentence, readable at once by a caller that awaited the operation — the
    // assistant's facade, which must say why a read was not sent rather than that it was.
    private lastErrorNow: string | null = null;
    private lastNotSentNow: NotSent | null = null;
    private handlers: LinkHandlers = {};
    private transportKindNow: TransportKind | null = null;
    /**
     * The module this session talks to, and the frames its own SGBD lets the app send it.
     *
     * Read at send time. The address is LATCHED at connect: a module picked while a link is open
     * would otherwise retarget it under whatever the operator was looking at, which is why the
     * picker is disabled while connected — and why every operation below re-checks it rather than
     * trusting that it was.
     */
    private target: ModuleProtocol;
    /** The address the open link was connected for. Null when there is no link. */
    private sessionAddress: number | null = null;
    /** The last identity read, for the failure report. */
    private identNow: { hex: string; length: number } | null = null;
    private motionTimer: ReturnType<typeof setTimeout> | null = null;
    /** Heartbeats in a row that went unanswered, and whether one is in flight. */
    private missedBeats = 0;
    /**
     * A stop spent all its attempts unanswered. The line may be back before enough beats are missed to call it
     * lost, so the next answered beat counts as its return. Once: a module that answers its beat and never its
     * stop is not sent that stop for ever.
     */
    private stopUnheard: 'no' | 'waits' | 'counted' = 'no';
    private beating = false;

    constructor(options: { target: ModuleProtocol } & LinkHandlers) {
        this.target = options.target;
        const { onFailure, onObserved, onRead, onPracticed, onActuated, speedSourceSeen, onSpeedSourceSeen } = options;
        this.handlers = { onFailure, onObserved, onRead, onPracticed, onActuated, speedSourceSeen, onSpeedSourceSeen };
    }

    // -- What the screen reads -----------------------------------------------------------------

    readonly subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    };

    readonly getSnapshot = (): LinkSnapshot => this.snap;

    /** Why the last operation failed, or null: read straight after awaiting it. */
    readonly lastError = (): string | null => this.lastErrorNow;
    /**
     * The last error's shape when it was the link's own refusal just before sending (moving, battery,
     * engine, permit, or the car's state could not be measured), with the values it measured; null
     * otherwise. Cleared with the error.
     */
    readonly lastNotSent = (): NotSent | null => this.lastNotSentNow;

    /** The module operations go to (latched at connect; see `target`). */
    readonly setTarget = (target: ModuleProtocol): void => {
        this.target = target;
    };

    readonly setHandlers = (handlers: LinkHandlers): void => {
        this.handlers = handlers;
    };

    /** An operation or a run is in progress: what the unload guard and the wake lock protect. */
    get inFlight(): boolean {
        return this.snap.state === 'busy' || this.snap.state === 'logging';
    }

    private update(patch: Partial<LinkSnapshot>): void {
        if (this.vinJob && patch.lastRun) patch = { ...patch, lastRun: withoutVin(patch.lastRun) };
        let changed = false;
        for (const k of Object.keys(patch) as (keyof LinkSnapshot)[]) {
            if (!Object.is(patch[k], this.snap[k])) {
                changed = true;
                break;
            }
        }
        if (!changed) return;
        this.snap = { ...this.snap, ...patch };
        for (const l of [...this.listeners]) l();
    }

    /**
     * The job being sent returns the VIN (vin.ts `jobReturnsVin`): while it runs, no answer byte reaches
     * the `>_` log, the ledger, CO-WORK or the record, and its answer keeps only the VIN's last seven
     * characters (運営者の計画 2026-11-29、VIN). The VIN never leaves the tab.
     */
    private vinJob: string | null = null;

    private readonly append = (kind: CommsLogLine['kind'], text: string): void => {
        if (this.vinJob && kind === 'rx' && /^[0-9a-f]{2}( [0-9a-f]{2})*$/i.test(text.trim())) text = `${text.trim().split(/\s+/).length} bytes (they carry the VIN: kept in the tab)`;
        const line = { t: appNow(), kind, text };
        const next = this.logLines.concat(line);
        if (next.length > LOG_CAPACITY) next.splice(0, next.length - LOG_CAPACITY);
        this.logLines = next;
        this.update({ log: next });
    };

    /** One helper sets both. */
    private failWith(e: unknown): void {
        const message = e instanceof Error ? e.message : String(e);
        this.lastErrorNow = message;
        this.lastNotSentNow = notSentOf(e);
        this.update({ error: message, errorKind: isDs2Error(e) ? e.kind : 'unclassified', notSent: this.lastNotSentNow });
        this.append('error', message);
    }

    /** One helper clears both. */
    readonly clearError = (): void => {
        this.lastErrorNow = null;
        this.lastNotSentNow = null;
        this.update({ error: null, errorKind: null, notSent: null });
    };

    /**
     * The module in session, and the link's view of it.
     *
     * Refuses when the target moved since connect: an operation must go to the module the link was
     * opened for or nowhere. The bytes for every frame below come from `target`, so this is the
     * one place an operation learns where it is sending.
     */
    private session(link: Ds2Link): { target: ModuleProtocol; to: Ds2Target } {
        const target = this.target;
        const at = this.sessionAddress;
        if (at === null || target.address !== at) {
            refuse(`The module changed under an open link (connected to ${at === null ? 'none' : hex2(at)}, now ${hex2(target.address)}). Disconnect and connect again.`);
        }
        return { target, to: link.to(at) };
    }

    /**
     * What tells the module at `address` that every earlier request has been answered (orderedLink): the
     * heartbeat where that module takes one, and its common IDENT where this link knows its answer. Both
     * are frames this link sends to it anyway.
     */
    private readonly markersFor = (address: number): readonly Marker[] => {
        const fitted = this.fitmentNow.get(address);
        const target = this.target;
        const out: Marker[] = [];
        const beaten = fitted?.moduleId === 'mss54' || (target.address === address && target.keepAlive !== null && (!fitted || fitted.moduleId === target.moduleId));
        if (beaten) out.push(BARE_MARKER);
        const known = fitted && !fitted.identRequest ? (fitted.answer?.toLowerCase() ?? null) : null;
        if (known) {
            out.push({
                kind: 'ident',
                control: Ds2Control.IDENT,
                payload: new Uint8Array(0),
                answers: (f) => toHex(Uint8Array.from([f.address, f.length, f.controlOrStatus, ...f.payload, f.checksum])) === known,
            });
        }
        return out;
    };

    /**
     * Tell `onRead` about one read: the frame as it went, and the frame that came back or the error
     * that came instead. Only the car's — PRACTICE sends nothing to one — and never into the read:
     * a record of a read must not become a failure of it.
     */
    private noteRead(to: Ds2Target, moduleId: string, job: string, control: number, payload: Uint8Array, result: { frame: Ds2Frame } | { error: unknown }): void {
        const onRead = this.handlers.onRead;
        if (this.modeNow !== 'vehicle' || !onRead) return;
        try {
            const state = this.vehicleNow;
            const base = {
                at: appNow(),
                module: moduleId,
                job,
                request: toHex(buildDs2Frame(to.address, control, payload)),
                speedKmh: state?.speedKmh ?? null,
                motion: motionOf(state, appNow()),
            };
            if ('frame' in result) {
                const ok = isPositiveResponse(result.frame);
                const status = result.frame.controlOrStatus;
                onRead({
                    ...base,
                    response: toHex(result.frame.payload),
                    outcome: ok ? 'ok' : 'rejected',
                    reason: ok ? null : `${describeStatus(status)} (status 0x${status.toString(16).padStart(2, '0')})`,
                });
            } else {
                const message = result.error instanceof Error ? result.error.message : String(result.error);
                onRead({ ...base, response: null, outcome: 'failed', reason: message.slice(0, 300) });
            }
        } catch {
            /* the record is lost, the read is not */
        }
    }

    /**
     * Send `address` the common IDENT, once a link, and record which module its group's rule says it
     * is (variants). Silence is not kept — a module asleep now may answer in a minute — and an
     * address whose common IDENT is not its own is refused rather than asked.
     */
    private async identify(link: Ds2Link, address: number, fresh = false): Promise<Fitted> {
        const known = this.fitmentNow.get(address);
        if (known && !fresh) return known;
        const id = this.identity;
        if (!id.identOk.has(address)) refuse(`${hex2(address)}: the common IDENT is not this address's own; which module is here is not asked.`);
        const to = link.to(address);
        const frameHex = toHex(commonIdent(address));
        this.append('tx', `IDENT ${frameHex} (which module is at ${hex2(address)}${ruleFor(id.rules, address) ? `, chosen by ${ruleFor(id.rules, address)!.group}` : ''})`);
        let answer: Uint8Array | null = null;
        try {
            const frame = await to.exchangeWithRetry(0x00, new Uint8Array(0), this.identAsk());
            answer = Uint8Array.from([frame.address, frame.length, frame.controlOrStatus, ...frame.payload, frame.checksum]);
            this.noteRead(to, hex2(address), 'IDENT', 0x00, new Uint8Array(0), { frame });
        } catch (e) {
            this.noteRead(to, hex2(address), 'IDENT', 0x00, new Uint8Array(0), { error: e });
            if (isDs2Error(e) && e.code === 'NOT_SENT') throw e;
        }
        const { fitted: f } = await this.resolveFitted(link, address, answer);
        this.rememberIdentity(f);
        this.append(
            f.answer === null ? 'info' : 'rx',
            f.answer === null
                ? `${hex2(address)}: no answer to its IDENT`
                : `${hex2(address)} is ${f.sgbd ?? '?'}${f.sgbd && !f.moduleId ? ' (its SGBD is not carried: IDENT only)' : ''}${f.moduleId ? ` → ${f.moduleId}` : ''}`,
        );
        return f;
    }

    private rememberIdentity(fitted: Fitted): void {
        const current = new Map(this.fitmentNow);
        if (fitted.answer === null) current.delete(fitted.address);
        else current.set(fitted.address, fitted);
        this.fitmentNow = current;
        this.update({ fitment: current });
    }

    private async resolveFitted(link: Ds2Link, address: number, answer: Uint8Array | null) {
        const id = this.identity;
        let f = fittedFrom(id.rules, id.modules, address, answer);
        let identifiedPayload: Uint8Array | null = null;
        // The gearbox group tries KWP after silence or rejection of common IDENT.
        // A positive DS2 answer at 0x32 stays on the DS2 branch even when its variant is unknown.
        const kwp = kwpIdentityGroup(id.rules, address);
        if (this.link === link && !this.snap.lineLost && !f.sgbd && kwp && this.transport &&
            (address === DME_ADDRESS || !answer || answer[2] !== 0xa0)) {
            const data = Uint8Array.of(0x1a,0x80);
            const request = toHex(kwpRequest(address,data));
            try {
                const transport = this.transport;
                this.append('tx', kwp.name + ' IDENT ' + request);
                const reply = await link.withGate(() => kwpExchange(transport,{target:address,data,hex:request,source:kwp.name + ' IDENT'}));
                this.append('rx', toHex(reply.bytes));
                if (reply.data[0] === 0x5a && reply.data[1] === 0x80 && reply.data.length >= 14) {
                    const key = [...reply.data.slice(10,14)].map(b => b.toString(16).padStart(2,'0')).join('');
                    const name = kwp.variants[key];
                    const entry = id.modules.find(m => m.address === address && m.sgbd.replace(/\.prg$/i, '').toUpperCase() === name);
                    f = { address, sgbd: name ?? null, moduleId: entry?.id ?? null, answer: toHex(reply.bytes), identRequest: request };
                    identifiedPayload = reply.data;
                }
            } catch (e) {
                this.append('warn', kwp.name + ' IDENT: ' + (e instanceof Error ? e.message : String(e)));
            }
        }
        if (this.link !== link || this.snap.lineLost) throw new Error('The identified connection has changed.');
        return { fitted: f, identifiedPayload };
    }

    /**
     * Before any frame but the common IDENT goes to `address` for `moduleId`: identify what decides
     * (the DME — is this an M3? — and the address itself, when it has a rule), then refuse unless
     * variants says this module's frames may go there. The link's send guard is the backstop
     * under this; this is where the module is known and the refusal can say so.
     */
    private async clearFor(address: number, moduleId: string): Promise<void> {
        const link = this.link ?? refuse('No open link.');
        const id = this.identity;
        if (mayModuleBeSent(address, moduleId, this.fitmentNow, id.rules).ok) return;
        if (!this.fitmentNow.has(DME_ADDRESS) && id.identOk.has(DME_ADDRESS)) await this.identify(link, DME_ADDRESS);
        if (address !== DME_ADDRESS && ruleFor(id.rules, address) && !this.fitmentNow.has(address)) await this.identify(link, address);
        const v = mayModuleBeSent(address, moduleId, this.fitmentNow, id.rules);
        if (!v.ok) {
            this.append('warn', `${moduleId}: not sent — ${v.reason}`);
            throw new Ds2Error('NOT_SENT', `${moduleId}: not sent — ${v.reason}`, { kind: 'refused', detail: { address, moduleId, reason: v.reason } });
        }
    }

    /**
     * `exchangeWithRetry`, with the read told to `onRead` whichever way it went — after `clearFor`
     * has said the module is the one at that address, for every frame but the common IDENT.
     */
    private async readFrame(to: Ds2Target, moduleId: string, job: string, control: number, payload: Uint8Array, options?: AskOptions): Promise<Ds2Frame> {
        if (!isCommonIdent(buildDs2Frame(to.address, control, payload))) await this.clearFor(to.address, moduleId);
        try {
            const frame = await to.exchangeWithRetry(control, payload, options);
            this.noteRead(to, moduleId, job, control, payload, { frame });
            return frame;
        } catch (e) {
            this.noteRead(to, moduleId, job, control, payload, { error: e });
            throw e;
        }
    }

    /**
     * A new reading of the car. The motion it implies lapses to `unknown` by itself once the
     * reading is older than VEHICLE_STATE_MAX_AGE_MS — a "parked" that nobody refreshed must not
     * keep saying so.
     */
    private noteVehicle(values: LiveValues): VehicleState | null {
        const next = vehicleStateFrom(values, appNow(), this.vehicleNow);
        return next ? this.noteVehicleState(next) : null;
    }

    private noteVehicleState(next: VehicleState, quiet = false): VehicleState {
        this.vehicleNow = next;
        const motion = motionOf(next, next.at);
        // The heartbeat's reading (`quiet`) tells the screen only what changed: the same speed and motion
        // again keeps the motion fresh without drawing the page again every few seconds.
        const was = this.snap.vehicleState;
        if (!quiet || motion !== this.snap.motion || was?.speedKmh !== next.speedKmh || was?.rpm !== next.rpm || was?.voltageV !== next.voltageV) this.update({ vehicleState: next, motion });
        if (this.motionTimer) clearTimeout(this.motionTimer);
        this.motionTimer = setTimeout(() => this.update({ motion: 'unknown' }), VEHICLE_STATE_MAX_AGE_MS + 1);
        return next;
    }

    /**
     * A DME that is not the MSS54, asked for the car's speed, battery and engine speed by its own jobs
     * (STATUS_GESCHWINDIGKEIT, STATUS_UBATT, STATUS_MOTORDREHZAHL; on the five DS2 DMEs carried all three
     * send the same status frame, so it goes once). Each frame is the one EdiabasLib was seen to send for
     * the job, and each value is read by the job's own code from the answer (sgbd/results), by its unit.
     * Null when the DME is not identified or its jobs are not carried.
     *
     * `sourceOnCar`: the speed job has been seen above 0 on a car (this answer included), so its 0 means
     * stationary (owner, 2026-11-26, docs/NO-STOP.md D3). A shipped source marked `usable` counts as seen.
     */
    private async readDmeState(link: Ds2Link): Promise<{ moduleId: string; speedKmh: number | null; voltageV: number | null; rpm: number | null; sourceOnCar: boolean } | null> {
        const moduleId = this.fitmentNow.get(DME_ADDRESS)?.moduleId;
        if (!moduleId) return null;
        const candidate = speedSourcesFor(moduleId, null).find((x) => x.moduleId === moduleId);
        const table = await loadSgbdResults(moduleId);
        const oracle = await loadJobFramesOracle();
        if (!table || !oracle) return null;
        const frameOf = (job: string) => {
            const cases = oracle.jobs[moduleId + ':' + job]?.cases.filter((c) => c.args.length === 0 && c.sends.length === 1);
            return cases?.length === 1 ? cases[0].sends[0] : null;
        };
        const wanted = [
            { what: 'speed' as const, job: candidate?.job ?? 'STATUS_GESCHWINDIGKEIT', unit: /^km\/h$/i },
            { what: 'voltage' as const, job: 'STATUS_UBATT', unit: /^v$/i },
            { what: 'rpm' as const, job: 'STATUS_MOTORDREHZAHL', unit: /^(1\/min|u\/min|rpm|min-1|min\^-1)$/i },
        ];
        const answers = new Map<string, Uint8Array | null>();
        const out: Record<'speed' | 'voltage' | 'rpm', number | null> = { speed: null, voltage: null, rpm: null };
        for (const w of wanted) {
            const hex = frameOf(w.job);
            const request = hex ? telegramBytes(hex) : null;
            if (!hex || !request || request[0] !== DME_ADDRESS || request[2] !== Ds2Control.READ_IO_STATUS) continue;
            if (!answers.has(hex)) {
                try {
                    const frame = await this.readFrame(link.to(DME), moduleId, w.job, request[2], request.slice(3, -1));
                    answers.set(hex, isPositiveResponse(frame) ? answerFrame(frame.address, frame.controlOrStatus, frame.payload) : null);
                } catch {
                    answers.set(hex, null);
                }
            }
            const answer = answers.get(hex);
            if (!answer) continue;
            const v = telemetryValues(table, w.job, hex, answer).find((x) => w.unit.test(x.unit ?? ''))?.value;
            out[w.what] = typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
        }
        if (this.link !== link || this.fitmentNow.get(DME_ADDRESS)?.moduleId !== moduleId) return null;
        let sourceOnCar = !!candidate?.usable || (this.handlers.speedSourceSeen?.(moduleId) ?? false);
        if (this.modeNow === 'vehicle' && out.speed !== null && out.speed > 0 && !sourceOnCar) {
            sourceOnCar = true;
            this.append('rx', `${moduleId}'s own speed reading moved (${out.speed} km/h): it now attests the car stationary at 0`);
            this.handlers.onSpeedSourceSeen?.({ moduleId, job: candidate?.job ?? 'STATUS_GESCHWINDIGKEIT', kmh: out.speed, at: new Date(appNow()).toISOString() });
        }
        return { moduleId, speedKmh: out.speed, voltageV: out.voltage, rpm: out.rpm, sourceOnCar };
    }

    /** Why the last motion measurement was not `parked`, when there is more to say than the motion. */
    private motionWhy: string | null = null;
    /** Beats since a non-M3 DME's speed was last read on a quiet line (heartbeat). */
    private beatsSinceSpeed = 0;

    /** Let go of the timer the session keeps (the motion lapse). The link itself is left as it is. */
    readonly dispose = (): void => {
        if (this.motionTimer) clearTimeout(this.motionTimer);
        this.motionTimer = null;
    };

    /**
     * Read the car's speed from the DME, now, and say whether it is standing still.
     *
     * The preflight PLAN §4-4 asked for: what the gate decided at render time is checked against a
     * measurement taken immediately before the bytes go. Anything short of a decoded zero —
     * no DME, a refusal, a short block, a speed above zero — is not `parked`.
     */
    private async measureMotion(link: Ds2Link): Promise<Motion> {
        // Which DME answers decides how it is measured: the common IDENT first, when this connection has not asked yet.
        if (!this.fitmentNow.has(DME_ADDRESS) && this.identity.identOk.has(DME_ADDRESS)) await this.identify(link, DME_ADDRESS).catch(() => null);
        // Block 19 has MSS54 semantics. A different or unidentified DME cannot attest stationary this way.
        if (this.fitmentNow.has(DME_ADDRESS) && !isM3(this.fitmentNow)) {
            const state = await this.readDmeState(link);
            if (!state || state.speedKmh === null) return 'unknown';
            const noted = this.noteVehicleState({ speedKmh: state.speedKmh, speedCanKmh: null, rpm: state.rpm, voltageV: state.voltageV, at: appNow() });
            const motion = motionOf(noted, noted.at);
            // A 0 from a speed job never seen moving on a car proves nothing about the car (D3): not parked yet.
            if (motion === 'parked' && this.modeNow === 'vehicle' && !state.sourceOnCar) {
                this.motionWhy = `${state.moduleId}'s own speed reading has not been seen above 0 on this car yet: it is trusted once the car has moved a little with the cable connected (it reads every 10 s while connected)`;
                return 'unknown';
            }
            return motion;
        }
        // With no cached identity, readFrame identifies the DME on this connection before transmitting.
        const block = blockBySelection(SPEED_BLOCK);
        if (!block) return 'unknown';
        const req = liveBlockRequest(SPEED_BLOCK);
        try {
            this.append('tx', `Speed preflight (DME block ${SPEED_BLOCK})`);
            const frame = await this.readFrame(link.to(DME), 'mss54', `LIVE_${SPEED_BLOCK}`, req.control, req.payload, { attempts: 2 });
            link.assertPositive(frame, `Speed (DME block ${SPEED_BLOCK})`);
            const values: LiveValues = {};
            for (const v of decodeLiveBlock(block, frame)) values[channelId(SPEED_BLOCK, v.symbol)] = v.value;
            const state = this.noteVehicle(values);
            const motion = motionOf(state, appNow());
            // The evidence the read below was sent on, kept with it.
            this.append('rx', `speed ${state?.speedKmh ?? '—'} km/h, CAN ${state?.speedCanKmh ?? '—'} km/h → ${motion}`);
            return motion;
        } catch (e) {
            this.append('warn', `speed preflight failed: ${e instanceof Error ? e.message : String(e)}`);
            return 'unknown';
        }
    }

    /**
     * The car, measured now, before a read that may go only parked: every read the app sends — the
     * screen's DIAGNOSIS READ, a SERVICE read, an assistant's refresh — waits on the DME saying
     * 0 km/h in the same call. The verdict that let a control light was computed earlier and is not
     * evidence about this moment. Returns the motion measured, or null when none was needed.
     */
    private async preflight(link: Ds2Link, what: string, requires: SendRequirement): Promise<Motion | null> {
        if (requires !== 'parked') return null;
        this.motionWhy = null;
        const measured = await this.measureMotion(link);
        if (measured !== 'parked') {
            throw new NotSentError(
                what,
                measured === 'moving' ? 'moving' : 'link',
                `the car could not be shown to be stationary (${measured}). ` +
                    (this.motionWhy ?? 'No stationary reading from the fitted DME'),
                { motion: measured, speedKmh: measured === 'moving' ? (this.vehicleNow?.speedKmh ?? null) : null },
            );
        }
        return measured;
    }

    /**
     * Before a job that drives something: the battery and the engine, measured now from the DME's
     * block 3 (`ub`, `n`), on top of the speed the parked preflight already read (policy
     * OWNER_RULES.measureBeforeSend). Anything unmeasured, a battery under MIN_RUN_VOLTAGE, or the
     * engine not as the job's own SGBD asks, and nothing is sent.
     */
    private async preflightRun(link: Ds2Link, what: string, engine: 'off' | 'run' | null): Promise<void> {
        const block = blockBySelection(ENGINE_BLOCK);
        const wanted = engine ?? undefined;
        const notSent = (reason: 'link' | 'voltage' | 'engine', why: string, measured: { voltageV?: number | null; rpm?: number | null } = {}) =>
            new NotSentError(what, reason, why, { ...measured, ...(wanted ? { engineWanted: wanted } : {}), minVoltageV: MIN_RUN_VOLTAGE });
        if (this.fitmentNow.has(DME_ADDRESS) && !isM3(this.fitmentNow)) {
            // Another E46's DME: its own battery and engine-speed jobs, read by their own code (D3).
            this.append('tx', 'Battery and engine preflight (the DME\'s own jobs)');
            const state = await this.readDmeState(link);
            const measured = { voltageV: state?.voltageV ?? null, rpm: state?.rpm ?? null };
            if (!state) throw notSent('link', 'the battery and the engine could not be measured (the DME did not answer its own status jobs)');
            this.append('rx', `battery ${measured.voltageV ?? '—'} V, engine ${measured.rpm ?? '—'} rpm`);
            this.noteRunState(measured.voltageV, measured.rpm);
            return this.judgeRun(measured, engine, notSent);
        }
        if (!isM3(this.fitmentNow) || !block) throw notSent('link', 'the DME has not been identified, so the battery and the engine cannot be measured');
        const req = liveBlockRequest(ENGINE_BLOCK);
        this.append('tx', `Battery and engine preflight (DME block ${ENGINE_BLOCK})`);
        let values: LiveValues;
        try {
            const frame = await this.readFrame(link.to(DME), 'mss54', `LIVE_${ENGINE_BLOCK}`, req.control, req.payload, { attempts: 2 });
            link.assertPositive(frame, `Battery and engine (DME block ${ENGINE_BLOCK})`);
            values = {};
            for (const v of decodeLiveBlock(block, frame)) values[channelId(ENGINE_BLOCK, v.symbol)] = v.value;
        } catch (e) {
            throw notSent('link', `the battery and the engine could not be measured (${e instanceof Error ? e.message : String(e)})`);
        }
        const ub = values[`${ENGINE_BLOCK}:ub`] ?? null;
        const rpm = values[`${ENGINE_BLOCK}:n`] ?? null;
        this.append('rx', `battery ${ub ?? '—'} V, engine ${rpm ?? '—'} rpm`);
        this.noteRunState(ub, rpm);
        this.judgeRun({ voltageV: ub, rpm }, engine, notSent);
    }

    /** The battery and the engine against what a run needs (policy OWNER_RULES.measureBeforeSend). */
    private judgeRun(
        measured: { voltageV: number | null; rpm: number | null },
        engine: 'off' | 'run' | null,
        notSent: (reason: 'link' | 'voltage' | 'engine', why: string, measured?: { voltageV?: number | null; rpm?: number | null }) => NotSentError,
    ): void {
        const { voltageV: ub, rpm } = measured;
        if (ub === null || !Number.isFinite(ub)) throw notSent('voltage', 'the battery voltage could not be read', measured);
        if (ub < MIN_RUN_VOLTAGE) throw notSent('voltage', `the battery reads ${ub.toFixed(1)} V, under ${MIN_RUN_VOLTAGE} V`, measured);
        if (engine === 'off' && (rpm === null || rpm > 0)) throw notSent('engine', `its SGBD asks for the engine stopped, and it reads ${rpm ?? '—'} rpm`, measured);
        if (engine === 'run' && (rpm === null || rpm < ENGINE_RUNNING_RPM)) throw notSent('engine', `its SGBD asks for the engine running, and it reads ${rpm ?? '—'} rpm`, measured);
    }

    private async readNativeMeasurement(link: Ds2Link, module: string, spec: NativeMeasurement, ledger: Ledger, job: CatalogJob) {
        if (!validMeasurement(spec, module, job.id)) throw new Error('Invalid measurement definition');
        if (withdrawn(ledger, module + ':' + job.id)) throw new Error('This measurement was withdrawn');
        if (job.class !== 'read' || job.args.length || job.catalogOnly) throw new Error('Invalid measurement job');
        const controller = this.identity.modules.find(m => m.id === module);
        if (!controller || controller.address !== (module === 'gs30' ? 0x32 : DME_ADDRESS)) throw new Error('Invalid measurement target');
        const decision = decisionFor(module, job, controller.group);
        if (decision.how !== 'run') throw new Error('Measurement is disabled');
        const port = this.transport ?? refuse('No open transport.');
        await this.clearFor(controller.address, module);
        await this.preflight(link, job.id, decision.when === 'moving' || mayReadWhileMoving(ledger, module + ':' + job.id) ? 'none' : 'parked');
        const reading = await link.withGate(() => {
            if (this.link !== link || this.transport !== port || this.snap.lineLost || this.fitmentNow.get(controller.address)?.moduleId !== module) {
                throw new Error('The identified controller connection has changed.');
            }
            return exchangeMeasurement(port, controller.address, spec, this.modeNow === 'practice');
        });
        this.append('tx', reading.request);
        this.append('rx', reading.response);
        return reading;
    }

    /**
     * One KWP-on-DS2 read (kwpOnDs2; DSC MK60). Its identity and fault read go while the car moves,
     * as every module's own do (operator, 2026-11-12: 「MK60 の読み取りは、走行中も取れるように」; the first
     * reads, 2026-11-10, were parked only). A caller that holds a ledger verdict passes its `requires`.
     * Under the link's gate, so one frame is in flight; recorded like a read.
     *
     * These frames go on the transport, under the link's gate but not through its send guard, so the
     * module is cleared here as `readFrame` clears every DS2 frame: on a car not identified as an M3,
     * which DSC is fitted is not known, and nothing is sent.
     */
    private async kwpRead(link: Ds2Link, address: number, moduleId: string, job: string, frame: KwpFrame, requires: SendRequirement = 'none', sampled = false) {
        await this.clearFor(address, moduleId);
        await this.preflight(link, `${moduleId} ${job}`, requires);
        const transport = this.transport ?? refuse('No open transport.');
        // A recording's samples are not each told in the comms log, as a DS2 module's are not.
        if (!sampled) this.append('tx', `${job} ${frame.hex} (${frame.source})`);
        const record = (response: string | null, outcome: 'ok' | 'rejected' | 'failed', reason: string | null) => {
            const onRead = this.handlers.onRead;
            if (this.modeNow !== 'vehicle' || !onRead) return;
            try {
                const state = this.vehicleNow;
                onRead({ at: appNow(), module: moduleId, job, request: frame.hex, response, outcome, reason, speedKmh: state?.speedKmh ?? null, motion: motionOf(state, appNow()) });
            } catch {
                /* the record is lost, the read is not */
            }
        };
        try {
            // One more try on silence, after a longer quiet: the answer to the first may be what
            // the line lacked (2026-11-10). A refusal or a wrong answer is an answer, not tried again.
            const answer = await link.withGate(() => kwpExchange(transport, frame)).catch(async (e) => {
                if (!(isDs2Error(e) && e.code === 'READ_TIMEOUT')) throw e;
                this.append('warn', `${job}: no answer; once more after 500 ms of quiet`);
                await new Promise((r) => setTimeout(r, 500));
                return link.withGate(() => kwpExchange(transport, frame));
            });
            if (!sampled) this.append('rx', toHex(answer.bytes));
            record(toHex(answer.bytes), 'ok', null);
            return answer;
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            record(null, isDs2Error(e) && e.code === 'NEGATIVE_RESPONSE' ? 'rejected' : 'failed', message.slice(0, 300));
            throw e;
        }
    }

    /**
     * Tell the shell an operation failed, for the preview's error records. Wrapped so that nothing
     * the receiver does can turn into a second failure of the operation being reported: this runs
     * on the error path of a link talking to a car.
     */
    private notifyFailure(job: string, e: unknown, mode: LinkMode = this.modeNow, transport = this.transportKindNow): void {
        try {
            this.handlers.onFailure?.({
                job,
                error: e instanceof Error ? e.message : String(e),
                errorKind: isDs2Error(e) ? e.kind : 'unclassified',
                mode,
                transport,
                ident: this.identNow,
                log: this.logLines,
            });
        } catch {
            /* a report about a failure must never become one */
        }
    }

    /**
     * `permittedOnly`: open only a device this browser has already been allowed — never the
     * chooser. The assistant's reconnect (operator, 2026-10-28) goes this way: a voice cannot
     * pick a device, and must not be the one to allow a new one.
     *
     * `target`: the module to open for, when it was chosen in the same breath — the assistant's
     * module switch (operator, 2026-11-01) — and the page has not rendered it yet.
     */
    readonly connect = async (nextMode: LinkMode, permittedOnly = false, target?: ModuleProtocol): Promise<void> => {
        if (target) this.target = target;
        // What was read belongs to the module it was read from. Another module's link must not
        // show the previous one's faults as its own (a DSC switch showed the DME's 0x2C).
        if (this.readsOf !== null && this.readsOf !== this.target.moduleId) {
            this.update({ ident: null, faults: null, quickTest: null, rawFaults: null, adaptations: null, lastRun: null });
        }
        this.readsOf = this.target.moduleId;
        this.clearError();
        // The scan is kept for the list and the assistant, but no longer vouches for this connection.
        this.scanLink = null;
        this.update({ state: 'connecting', scanLive: false });
        try {
            // PRACTICE deliberately does not go through createDs2Transport: it wraps the
            // simulated port in a REAL WebSerialTransport, so the simulator drives the actual
            // transport class rather than a mock of it.
            const address = this.target.address;
            // PRACTICE answers the frames EdiabasLib was run with as its simulation did (practiceEcu).
            if (nextMode === 'practice') setPracticeAnswers(await loadJobFramesOracle());
            const selected =
                nextMode === 'practice'
                    ? {
                          kind: 'web-serial' as const,
                          transport: new WebSerialTransport({
                              // The practice car: the DME, the module asked for, and every module such a
                              // car carries (practiceCar), so a scan finds what a car would.
                              requestPort: async () => {
                                  const fleet = await loadPracticeFleet();
                                  const ident = practiceCar.idents[DME_ADDRESS];
                                  const dme = practiceModelFor(fleet, ident)?.module ?? practiceDmeOf(ident);
                                  const table = dme ? await loadSgbdResults(dme) : null;
                                  const model = practiceModelFor(fleet, ident);
                                  return new PracticePort([address, ...practiceCar.fitted], table?.practiceLearned, fleet, model && table ? practiceBatteryOf(model, table, await loadJobFramesOracle()) : null);
                              },
                          }),
                      }
                    : permittedOnly
                      ? permittedTransport()
                      : createDs2Transport();
            // The link's own address is the DME's only because it has to be something; every
            // operation below names the module it sends to (`session`).
            const link = new OrderedLink(selected.transport, { address: Ds2Address.DME }, this.markersFor);
            // Which module is where is asked again on every link, and nothing but a common IDENT
            // goes anywhere until it has been (variants): the guard is on before the port opens.
            this.identity = await (this.identityLoad ??= loadIdentity());
            this.faultLayouts = await (this.faultLayoutsLoad ??= loadFaultLayouts());
            this.fitmentNow = new Map();
            this.beatIdent = null;
            this.askedWho = false;
            this.update({ fitment: this.fitmentNow });
            link.setSendGuard((frame) => frameVerdict(frame, this.fitmentNow, this.identity.rules, this.identity.identOk));
            await link.connect();
            this.link = link;
            this.sessionAddress = address;
            this.transport = selected.transport;
            this.transportKindNow = selected.kind;
            this.modeNow = nextMode;
            this.missedBeats = 0;
            this.stopUnheard = 'no';
            this.update({ mode: nextMode, state: 'connected', lineLost: false });
            this.append(
                'info',
                nextMode === 'practice'
                    ? `PRACTICE mode — no vehicle attached. Values are synthetic. Module ${this.target.moduleId} at ${hex2(address)}.`
                    : `Connected over ${TRANSPORT_LABEL[selected.kind]} at 9600 8E1. Module ${this.target.moduleId} at ${hex2(address)}.`,
            );
        } catch (e) {
            this.link = null;
            this.transport = null;
            this.sessionAddress = null;
            this.update({ state: 'disconnected' });
            // Closing the picker is not a failure. Turning "changed their mind" into a red
            // error line is how people learn to ignore the red line that means something.
            if (isUserCancel(e)) {
                this.append('info', 'Connection cancelled — no device selected.');
                return;
            }
            this.failWith(e);
            // The transport that was tried, re-detected: `selected` is out of scope here, and a
            // connect can fail before one was chosen. Recorded because a failed connect is the
            // failure that leaves nothing else behind.
            this.notifyFailure('Connect', e, nextMode, nextMode === 'practice' ? 'web-serial' : detectTransportKind());
        }
    };

    /**
     * Connect again, to the car, through a cable this browser has already been allowed. Null when the
     * link is open; otherwise why not, in a sentence. The chooser is never shown: no allowed cable is
     * a refusal, and the first connection stays a person's, on the screen.
     */
    readonly reconnectPermitted = async (target?: ModuleProtocol): Promise<string | null> => {
        if (this.link) return 'The link is already open.';
        if (!(await hasPermittedCable())) {
            return 'No cable has been allowed on this device yet. The first connection is made on the screen (CONNECT); after that it can be made again by voice.';
        }
        await this.connect('vehicle', true, target);
        return this.link ? null : 'The allowed cable did not open. Check that it is plugged in, then try again or connect on the screen.';
    };

    readonly disconnect = async (): Promise<void> => {
        this.polling = false;
        const link = this.link;
        this.link = null;
        this.transport = null;
        this.transportKindNow = null;
        this.sessionAddress = null;
        // Back to the strict default. A field left reading 'practice' after the
        // link is gone would greet the next connection with the wrong answer if
        // anything ever read it before connect() writes it.
        this.modeNow = 'vehicle';
        this.missedBeats = 0;
        this.update({ state: 'disconnected', lineLost: false });
        if (link) {
            try {
                await link.disconnect();
                this.append('info', 'Disconnected.');
            } catch (e) {
                this.failWith(e);
            }
        }
    };

    /**
     * A heartbeat in flight holds the gate for one exchange (longer on a dead line): an operation —
     * above all a STOP — waits it out rather than failing on GATE_HELD.
     */
    private async lineFree(link: Ds2Link): Promise<void> {
        for (let waited = 0; link.isBusy && waited < 3000; waited += 20) await new Promise((r) => setTimeout(r, 20));
    }

    /** Wraps an operation in the busy state and the shared error handling. */
    private async run<T>(what: string, fn: (link: Ds2Link) => Promise<T>, stop = false): Promise<T | null> {
        const link = this.link;
        if (!link) return null;
        // A stop goes ahead of a marker being waited for and of a read about to be asked again.
        if (!stop) return this.runNow(what, fn, link, false);
        this.stopping++;
        return link.first(() => this.runNow(what, fn, link, true)).finally(() => this.stopping--);
    }

    /** Stops on their way out: the IDENT one of them needs first (`clearFor`) goes with it, not behind it. */
    private stopping = 0;
    private identAsk(): AskOptions {
        return { attempts: 2, urgent: this.stopping > 0 };
    }

    private async runNow<T>(what: string, fn: (link: Ds2Link) => Promise<T>, link: OrderedLink, stop: boolean): Promise<T | null> {
        this.unansweredRunNow = false;
        this.clearError();
        this.update({ state: 'busy' });
        this.busy = true;
        try {
            await this.lineFree(link);
            const result = await fn(link);
            this.update({ state: 'connected' });
            // The line answered this operation, or its IDENT went unanswered (`stopAgain`).
            if (result === 'no-answer') this.lineSilent(link);
            else this.lineAnswered();
            if (stop && result !== null && typeof result === 'object') this.stopUnheard = 'no';
            return result;
        } catch (e) {
            this.update({ state: 'connected' });
            this.append('warn', `${what} failed`);
            this.failWith(e);
            this.notifyFailure(what, e);
            // An operation the line did not answer counts as a missed beat: the beats wait while it runs,
            // and a stop on a dead line can hold the link for seconds (IJ04). One that answered resets it.
            if (isDs2Error(e) && (e.code === 'READ_TIMEOUT' || e.kind === 'electrical')) {
                this.lineMissed();
                if (stop && this.stopUnheard === 'no') this.stopUnheard = 'waits';
            }
            return null;
        } finally {
            this.busy = false;
        }
    }

    /**
     * An address's fault memory read by its module's own FS_LESEN (sgbd/faultRead; operator
     * 2026-11-13): the job sends what its SGBD sends, answer by answer, each frame through the gate
     * and `readFrame` (so the module must be the one at the address). Candidates are tried in turn
     * while one refuses; a silent address is not asked again. Null: no candidate carries the job.
     */
    private async jobFaultRead(link: Ds2Link, address: number, modules: readonly string[]): Promise<{ module: string; read: JobFaultRead } | null> {
        let last: { module: string; read: JobFaultRead } | null = null;
        for (const m of modules) {
            const table = await loadSgbdResults(m);
            if (!table || !hasFaultJob(table)) continue;
            const read = await readFaultsByJob(
                table,
                m,
                address,
                async (control, payload) => {
                    try {
                        const f = await this.readFrame(link.to(address), m, 'FS_LESEN', control, payload, this.modeNow === 'practice' ? { attempts: 1, timeoutMs: 400 } : { attempts: 1 });
                        return answerFrame(f.address, f.controlOrStatus, f.payload);
                    } catch (e) {
                        // A refusal is an answer the job reads (its status byte), as EDIABAS hands it over.
                        const status = isDs2Error(e) && e.code === 'NEGATIVE_RESPONSE' ? (e.detail as { status?: unknown } | undefined)?.status : undefined;
                        if (typeof status === 'number') return answerFrame(address, status, new Uint8Array(0));
                        throw e;
                    }
                },
                (e) => isDs2Error(e) && e.kind === 'timeout',
            );
            last = { module: m, read };
            if (read.outcome === 'answered' || read.outcome === 'silent') break;
        }
        return last;
    }

    // The identity and the fault memory are read while the car moves too (operator, 2026-11-04;
    // runGate `fault-read`). A caller that holds a ledger verdict passes its `requires`.
    readonly readIdent = (requires: SendRequirement = 'none') =>
        this.run('Read identity', async (link) => {
            const { target, to } = this.session(link);
            if (target.kwp) {
                const f = target.kwp.ident ?? refuse(`${target.moduleId}: its SGBD carries no identity frame; nothing is sent.`);
                const answer = await this.kwpRead(link, target.address, target.moduleId, 'IDENT', f, requires);
                const value = { hex: toHex(answer.data), length: answer.data.length, request: f.hex, answer: toHex(answer.bytes) };
                this.identNow = value;
                this.update({ ident: value });
                return value;
            }
            const group = ruleFor(this.identity.rules, to.address);
            const ident = target.ident ?? (group && this.identity.identOk.has(to.address)
                ? { hex: toHex(commonIdent(to.address)), control: 0, payload: new Uint8Array(), source: group.group }
                : refuse(`${target.moduleId}: its SGBD carries no short IDENT frame; nothing is sent.`));
            await this.preflight(link, 'Identity read', requires);
            this.append('tx', `IDENT ${ident.hex} (${ident.source})`);
            const common = isCommonIdent(buildDs2Frame(to.address, ident.control, ident.payload));
            const canAskGroup = common && this.identity.identOk.has(to.address) && !!kwpIdentityGroup(this.identity.rules, to.address);
            let frame: Ds2Frame | null = null;
            let timeout: unknown;
            try {
                frame = await this.readFrame(to, target.moduleId, 'IDENT', ident.control, ident.payload);
            } catch (error) {
                if (!canAskGroup || !isDs2Error(error) || error.code !== 'READ_TIMEOUT') throw error;
                timeout = error;
            }
            let payload = frame?.payload;
            if (common) {
                const result = await this.resolveFitted(link, to.address, frame && frameToBytes(frame));
                this.rememberIdentity(result.fitted);
                if (result.identifiedPayload) payload = result.identifiedPayload;
                else if (frame) link.assertPositive(frame, 'Identity read');
            } else if (frame) link.assertPositive(frame, 'Identity read');
            if (!payload) throw timeout;
            this.append('rx', toHex(payload));
            // The frames, where this answer is the frame's own (not a group's question answered instead).
            const frames = frame && payload === frame.payload ? { request: toHex(buildDs2Frame(to.address, ident.control, ident.payload)), answer: toHex(frameToBytes(frame)) } : {};
            const value = { hex: toHex(payload), length: payload.length, ...frames };
            this.identNow = value;
            this.update({ ident: value });
            return value;
        });

    readonly readFaults = (requires: SendRequirement = 'none') =>
        this.run('Read fault memory', async (link) => {
            const { target, to } = this.session(link);
            if (target.kwp) {
                if (target.kwp.faults.length === 0) refuse(`${target.moduleId}: its SGBD carries no fault-read frame; nothing is sent.`);
                const out: RawFaultRead[] = [];
                const answers: { request: string; answer: Uint8Array }[] = [];
                for (const f of target.kwp.faults) {
                    const answer = await this.kwpRead(link, target.address, target.moduleId, 'FS_LESEN', f, requires);
                    answers.push({ request: f.hex, answer: answer.bytes });
                    out.push({ request: f.hex, response: toHex(answer.data), source: f.source });
                }
                // Its own FS_LESEN reads what came back (sgbd/results, replayed: nothing more is sent).
                // Read to its end, that is the reading; otherwise the ISO 14230 estimate, beside the bytes.
                const read = decodeFaultRead(await loadSgbdResults(target.moduleId), answers);
                if (read && read.stopped === null && read.status === 'OKAY' && out.length > 0) {
                    this.append('rx', `FS_LESEN (${target.moduleId}'s own job, on the answer): ${read.faults.length} entr${read.faults.length === 1 ? 'y' : 'ies'}`);
                    out[0] = { ...out[0], jobFaults: read };
                } else {
                    for (const [i, x] of answers.entries()) {
                        const dtcs = parseDtcsByStatus(x.answer.slice(4, x.answer.length - 1));
                        this.append('rx', dtcs ? `${dtcs.length} code(s), read as ISO 14230 lays a $58 answer out — not yet confirmed on a MK60` : `${x.answer.length - 5} bytes — not the $58 shape`);
                        if (dtcs) out[i] = { ...out[i], kwpDtcs: dtcs };
                    }
                    if (read) this.append('warn', `FS_LESEN (${target.moduleId}'s own job): ${read.stopped ? `stopped — ${read.stopped.reason}` : read.status ?? 'no verdict'}`);
                }
                this.update({ faults: null, quickTest: null, rawFaults: out });
                return out;
            }
            await this.preflight(link, 'Fault read', requires);
            if (target.decoder !== 'mss54') {
                // The module's own FS_LESEN, where its SGBD has one (sgbd/faultRead).
                const jr = await this.jobFaultRead(link, target.address, [target.moduleId]);
                if (jr) {
                    const { read } = jr;
                    this.append(
                        read.outcome === 'answered' ? 'rx' : 'warn',
                        `FS_LESEN (${target.moduleId}'s own job): ${read.outcome}, ${read.read.faults.length} entr${read.read.faults.length === 1 ? 'y' : 'ies'}${read.reason ? ` — ${read.reason}` : ''}`,
                    );
                    if (read.outcome !== 'answered') throw new Error(`Fault read: ${read.outcome}${read.reason ? ` — ${read.reason}` : ''}`);
                    const out: RawFaultRead[] = read.exchanges.map((x, i) => ({
                        request: x.request,
                        response: x.response ?? '',
                        source: 'FS_LESEN (the SGBD job, run here)',
                        ...(i === 0 && read.read.status === 'OKAY' ? { jobFaults: read.read } : {}),
                    }));
                    this.update({ faults: null, quickTest: null, rawFaults: out });
                    return out;
                }
                if (target.faults.length === 0) refuse(`${target.moduleId}: its SGBD carries no short fault-read frame; nothing is sent.`);
                // No decoder: send the module's own FS_LESEN frames and keep what came back.
                const out: RawFaultRead[] = [];
                for (const f of target.faults) {
                    this.append('tx', `FS ${f.hex} (${f.source})`);
                    const frame = await this.readFrame(to, target.moduleId, 'FS_LESEN', f.control, f.payload);
                    // A refusal after an answer keeps the answer (the door mirrors answer `04 00` and
                    // refuse `04 01`): the frames that came back are the read, and the log says where it stopped.
                    if (out.length > 0 && !isPositiveResponse(frame)) {
                        this.append('info', `FS ${f.hex} refused (status 0x${frame.controlOrStatus.toString(16).padStart(2, '0')}) after ${out.length} answered frame(s); kept what came back.`);
                        break;
                    }
                    link.assertPositive(frame, `Fault read ${f.hex}`);
                    this.append('rx', `${frame.payload.length} bytes — no decoder for this module`);
                    out.push({ request: f.hex, response: toHex(frame.payload), source: f.source });
                }
                this.withDecoded(target.moduleId, out);
                this.update({ faults: null, quickTest: null, rawFaults: out });
                return out;
            }
            this.append('tx', 'FS quicktest (control 0x04, arg 0x00)');
            const q = await this.readFrame(to, target.moduleId, 'FS_QUICKTEST', ERROR_MEMORY_QUICKTEST.control, ERROR_MEMORY_QUICKTEST.payload);
            link.assertPositive(q, 'Fault quicktest');
            const parsedQuick = parseQuickTest(q, 'errorMemory');
            this.update({ quickTest: parsedQuick });
            this.append('rx', `quicktest status 0x${parsedQuick.status.toString(16)}`);

            this.append('tx', 'FS entries (control 0x04, arg 0x01)');
            const e = await this.readFrame(to, target.moduleId, 'FS_LESEN', ERROR_MEMORY_ENTRIES.control, ERROR_MEMORY_ENTRIES.payload);
            link.assertPositive(e, 'Fault entries');
            const asked: { payload: Uint8Array }[] = [ERROR_MEMORY_QUICKTEST, ERROR_MEMORY_ENTRIES];
            const answers = [q, e];
            let cutShort: unknown = null;
            for (let page = nextFaultPage(to.address, asked, answers); page; page = nextFaultPage(to.address, asked, answers)) {
                this.append('tx', `FS entries ${page.hex}`);
                try {
                    const more = await this.readFrame(to, target.moduleId, 'FS_LESEN', page.control, page.payload);
                    link.assertPositive(more, 'Fault entries');
                    asked.push(page);
                    answers.push(more);
                } catch (error) {
                    cutShort = error;
                    break;
                }
            }
            const entries = entriesOfPages(asked, answers) ?? [];
            this.append('rx', `${entries.length} entr${entries.length === 1 ? 'y' : 'ies'}`);
            this.update({ rawFaults: null, faults: entries });
            // What came is shown, and the error says that it is not all: a short list must not pass for the whole one.
            if (cutShort) throw cutShort;
            return entries;
        });

    /**
     * The faults in a module's raw fault read, where its own SGBD reads them (faultLayouts), put on the
     * entries read. Nothing where the module has no proved layout or the read is partial.
     */
    private withDecoded(moduleId: string, reads: RawFaultRead[]): void {
        const layout = this.faultLayouts.modules[moduleId];
        if (!layout) return;
        const decoded = decodeByLayout(layout, reads);
        const compact = (h: string) => h.replace(/\s+/g, '').toLowerCase();
        const entries = reads.find((r) => layout.entries !== null && compact(r.request).slice(0, -2) === compact(layout.entries));
        if (decoded && entries) {
            entries.decoded = decoded;
            this.append('rx', `${decoded.length} code(s), read where ${layout.sgbd}'s own FS_LESEN reads them — not yet confirmed on a car`);
        }
    }

    /**
     * The learned values: lambda trim, throttle and pedal zeroes, crank-wheel
     * segment deviation and knock adaptation per cylinder, lifetime misfire
     * counters, highest RPM and speed ever seen.
     *
     * Same control byte as a live block (0x0B) and the same decoder — the only
     * difference is which selections and which field table, which is exactly why
     * this is one loop and not a second protocol.
     *
     * Two honesty properties this deliberately keeps:
     *
     *   - a block whose payload is SHORTER than its field table needs is
     *     recorded as `short`, and its out-of-range fields decode to null rather
     *     than to a plausible number from adjacent bytes. Block 6 declares
     *     `ExpectedLength = 83` while its own fields reach offset 92, so this is
     *     not hypothetical.
     *   - one failing block does not abandon the rest. Reading four of five and
     *     saying which one failed beats reading none, and the per-block error is
     *     kept beside the block instead of being flattened into the link error.
     */
    readonly readAdaptations = () =>
        this.run('Read adaptations', async (link) => {
            const { target, to } = this.session(link);
            if (target.decoder !== 'mss54' || (this.fitmentNow.has(DME_ADDRESS) && !isM3(this.fitmentNow))) refuse(`${target.moduleId}: no identified MSS54 adaptation-block decoder; nothing is sent.`);
            const out: AdaptationRead[] = [];
            for (const block of MSS54_ADAPTATION_BLOCKS) {
                const req = liveBlockRequest(block.selection);
                this.append('tx', `Adaptation block ${block.selection} (control 0x${req.control.toString(16)})`);
                try {
                    const frame = await this.readFrame(to, target.moduleId, `ADAPT_${block.selection}`, req.control, req.payload);
                    link.assertPositive(frame, `Adaptation block ${block.selection}`);
                    const need = adaptationBlockMinLength(block);
                    const short = frame.payload.length < need;
                    if (short) this.append('warn', `block ${block.selection}: ${frame.payload.length} bytes, needs ${need}`);
                    else this.append('rx', `${frame.payload.length} bytes`);
                    out.push({
                        selection: block.selection,
                        name: block.name,
                        values: decodeAdaptationBlock(block, frame.payload),
                        payloadLength: frame.payload.length,
                        requiredLength: need,
                        short,
                        error: null,
                        at: appNow(),
                    });
                } catch (e) {
                    const message = e instanceof Error ? e.message : String(e);
                    this.append('warn', `block ${block.selection} failed: ${message}`);
                    out.push({
                        selection: block.selection,
                        name: block.name,
                        values: [],
                        payloadLength: 0,
                        requiredLength: adaptationBlockMinLength(block),
                        short: false,
                        error: message,
                        at: appNow(),
                    });
                }
            }
            this.update({ adaptations: out });
            return out;
        });

    /**
     * Sends one gated read and keeps what came back.
     *
     * Takes the FRAME, not a job id. The caller has already been through
     * `mayRun`, which is where the decision lives; this function's job is to put
     * those exact bytes on the wire and report what returned. It re-parses and
     * re-checks the frame anyway — a function that transmits should not take
     * "somebody upstream checked" on trust.
     */
    readonly runRead = (jobId: string, hex: string, requires: SendRequirement = 'parked', permit?: ActuationPermit, read?: ReadFrames) =>
        this.run(
            `Run ${jobId}`,
            async (link) => {
                const result = await this.sendJob(link, this.session(link).target, jobId, hex, requires, permit, read);
                // Something new is on: the line's return would stop it with what was unanswered before.
                if (permit?.kind === 'run') this.stopUnheard = 'no';
                return result;
            },
            permit?.kind === 'stop',
        );

    /**
     * Who is at the module's address, as this open link heard it: null when it never said (or no link is
     * open, when the mode it was opened in is gone too). Asked of what is known; nothing is sent.
     */
    readonly identityNow = (moduleId: string): StopIdentity | null => {
        const target = this.target;
        if (!this.link || target.moduleId !== moduleId) return null;
        const fitted = this.fitmentNow.get(target.address);
        if (fitted?.answer && fitted.moduleId === moduleId) return { mode: this.modeNow, moduleId, address: target.address, request: null, answer: fitted.answer };
        return this.beatIdent?.moduleId === moduleId ? this.beatIdent : null;
    };

    /**
     * The stop nobody answered, after a reconnect (owner, 2026-12-29): sent only when the module in
     * session is the one it was for and answers its IDENT exactly as it did while the part was on. Another
     * module, one with another IDENT, or PRACTICE in place of the car is `not-same`, and nothing but the IDENT goes.
     * The IDENT names a part and its version, not a car: the same part in another car answers the same.
     * One that says nothing (the key is off) is `no-answer`: the line is lost until it speaks, and is asked then.
     */
    readonly stopAgain = async (jobId: string, hex: string, permit: ActuationPermit, was: StopIdentity): Promise<JobRunResult | 'not-same' | 'no-answer' | null> => {
        const target = this.target;
        if (permit.kind !== 'stop' || this.modeNow !== was.mode || this.sessionAddress !== was.address || target.moduleId !== was.moduleId) return 'not-same';
        return this.run<JobRunResult | 'not-same' | 'no-answer'>(`Run ${jobId}`, async (link) => {
            const to = this.session(link).to;
            const b = was.request === null ? null : (telegramBytes(was.request) ?? refuse(`${jobId}: the IDENT kept for ${was.moduleId} is not a frame`));
            let answer: string | null;
            try {
                answer = b
                    ? toHex((await this.readFrame(to, was.moduleId, 'IDENT', b[2], b.slice(3, b.length - 1), this.identAsk())).payload)
                    : (await this.identify(link, was.address)).answer;
            } catch (e) {
                answer = isDs2Error(e) && e.code === 'NEGATIVE_RESPONSE' ? '' : null;
            }
            if (answer === null) {
                this.append('warn', `${jobId}: ${hex2(was.address)} does not answer its IDENT; its stop waits until it does.`);
                return 'no-answer';
            }
            if (answer !== was.answer) {
                this.append('warn', `${jobId}: the module at ${hex2(was.address)} does not answer its IDENT as it did when the part was on; its stop is not sent.`);
                return 'not-same';
            }
            // Asked while it was silent, its answers may still come, and a stop sent over them goes twice (`OrderedLink`).
            // This one goes once: its IDENT is asked again first, which hears them out.
            if (this.link === link && this.link.owes(was.address)) await to.exchangeWithRetry(0x00, new Uint8Array(0), this.identAsk()).catch(() => undefined);
            return this.sendJob(link, target, jobId, hex, 'none', permit);
        }, true);
    };

    /** Read a catalogued job on the module this link actually scanned, without reopening the cable. */
    readonly readFittedJob = (moduleId: string, address: number, jobId: string, ledger: () => Ledger) =>
        this.run(`Read ${jobId}`, async link => {
            // Only a scan taken on this very connection says which module is here.
            const scan = this.scanLink === link ? this.snap.scan : null;
            const result = scan?.results.find(r => Number(r.address) === address);
            const fitted = this.fitmentNow.get(address)?.moduleId ?? result?.variant?.moduleId;
            const single = result?.modules.length === 1 && result.modules[0] === moduleId;
            // A negative fault-memory reply does not undo an earlier positive identification.
            const identifiedBeforeRefusal = result?.outcome === 'rejected' && result.variant?.basis === 'identified' &&
                result.variant.moduleId === moduleId && this.fitmentNow.get(address)?.moduleId === moduleId;
            const currentIdentity = this.fitmentNow.get(address);
            // DATALOG may have opened a new target. A fresh positive IDENT on that same
            // physical connection is sufficient even before another all-module scan.
            const exactIdentity = currentIdentity?.moduleId === moduleId && !!currentIdentity.answer &&
                currentIdentity.sgbd?.toLowerCase() === moduleId;
            const scanned = result && (identifiedBeforeRefusal || ['identified', 'answered'].includes(result.outcome)) &&
                (fitted ? fitted === moduleId : !result.variant && single && result.ident?.outcome === 'answered');
            if (!exactIdentity && !scanned) throw new Error('この接続で対象モジュールを確認できません');
            const [profile, table] = await Promise.all([loadEcuCatalog(moduleId), loadTelegrams(moduleId)]);
            const job = profile.jobs.find(j => j.id === jobId);
            if (profile.id !== moduleId || profile.address !== address || table?.module !== moduleId ||
                table.address !== address || !job || !isReadNature(natureOf(moduleId, job)) || job.args.length)
                throw new Error('このモジュールの読み取り項目を確認できません');
            const frame = bestTelegram(table, jobId);
            const verdict = mayRun(job, frame, ledger(), { moduleId, motion: this.snap.motion, group: profile.group });
            if (!verdict.allowed || !frame || this.link !== link || (this.scanLink === link ? this.snap.scan : null) !== scan || this.fitmentNow.get(address) !== currentIdentity || this.snap.lineLost)
                throw new Error('この接続で実行できる読み取りではありません');
            return this.sendJob(link, moduleProtocol(moduleId, address, table), jobId, frame.hex, verdict.requires, undefined, readFramesOf(verdict));
        });

    private async sendJob(link: Ds2Link, target: ModuleProtocol, jobId: string, hex: string, requires: SendRequirement, permit?: ActuationPermit, read?: ReadFrames): Promise<JobRunResult> {
        const vin = await loadEcuCatalog(target.moduleId)
            .then((p) => jobReturnsVin(p.jobs.find((j) => j.id === jobId) ?? {}))
            .catch(() => false);
        if (!vin) return this.sendJobAs(link, target, jobId, hex, requires, permit, read);
        this.vinJob = `${target.moduleId}:${jobId}`;
        try {
            return withoutVin(await this.sendJobAs(link, target, jobId, hex, requires, permit, read));
        } finally {
            this.vinJob = null;
        }
    }

    private async sendJobAs(link: Ds2Link, target: ModuleProtocol, jobId: string, hex: string, requires: SendRequirement, permit?: ActuationPermit, read?: ReadFrames): Promise<JobRunResult> {
        const to = link.to(target.address);
        // A job that sends nothing is answered by its own code here (runGate: `local`).
        if (!permit && read?.local) return this.answerLocally(target.moduleId, jobId);
        // A job that sends several frames, and anything that drives a KWP-on-DS2 module, runs as
        // its own code runs (`runByCode`): each frame it builds goes only if the permit names it.
        if (permit && (target.kwp || (permit.sequence?.length ?? 0) > 1)) return this.runByCode(link, jobId, hex, permit);
        // A read that sends several frames, or any read of a KWP-on-DS2 module, likewise: each frame its
        // code builds goes only if it is the next of the frames the gate opened, and a read (2026-11-29).
        if (!permit && (target.kwp || (read?.sequence?.length ?? 0) > 1 || (read?.args?.length ?? 0) > 0)) return this.readByCode(link, jobId, hex, requires, read);
        // A job whose own frame goes to another module's address (otherAddress, D1) likewise: the link
        // asks that address who it is before the frame goes there.
        const first = telegramBytes(hex);
        if (first && first[0] !== target.address && otherAddressFor(target.moduleId, first[0])) return permit ? this.runByCode(link, jobId, hex, permit) : this.readByCode(link, jobId, hex, requires, read);
        // Otherwise a KWP-on-DS2 module is sent its identity and its fault read, and nothing else:
        // the catalogue path builds DS2 frames, which this module would read as something else.
        if (target.kwp) refuse(`${jobId}: ${target.moduleId} speaks KWP2000-shaped frames; only its identity, its fault read and what the owner's table opens are built for it.`);
        const bytes = telegramBytes(hex);
        if (!bytes) {
            // A plain Error on purpose: this is the APP refusing, not
            // the link failing, and the electrical-fault dialog must not
            // claim a wiring problem for a bug in our own data.
            throw new Error(`${jobId}: telegram is not a well-formed frame: ${hex}`);
        }
        // The frame names its module in its first byte, and it goes to that module or nowhere.
        // The link used to strip the byte and send the rest to the DME.
        if (bytes[0] !== target.address) {
            throw new Error(
                `${jobId}: the telegram is addressed to ${hex2(bytes[0])}, the link is talking to ${target.moduleId} at ${hex2(target.address)}`,
            );
        }
        const control = bytes[2];
        // Belt and braces. If this fires on a vehicle, the gate above it
        // has a hole and the car is one line away from being written to.
        //
        // PRACTICE is the one thing that widens it, and it widens ONLY
        // here — `mayActuate` still hands a vehicle whatever `mayRun`
        // said, unchanged. The simulated ECU is where the actuator send
        // path gets to execute before an M3 is the first thing it
        // executes against.
        // A frame that drives something goes with the gate's permit for exactly these bytes.
        const permitted = permit !== undefined && permitCovers(permit, target.moduleId, jobId, hex, Date.now());
        if (permit && !permitted) throw new NotSentError(jobId, 'permission', 'the permit does not cover this frame');
        const refusal = whyNotSendable(control, this.modeNow, target.moduleId, permitted);
        if (refusal) throw new Error(`${jobId}: ${refusal}`);
        const payload = bytes.slice(3, bytes.length - 1);
        // A read the owner has not cleared for a moving car goes only when the DME says
        // 0 km/h in this same call. A run that drives something is measured further (battery,
        // engine); its stop is never held back by a measurement.
        const measured = permit && permit.kind !== 'run' ? null : await this.preflight(link, jobId, permit ? 'parked' : requires);
        if (permit?.kind === 'run') await this.preflightRun(link, jobId, permit.engine);
        this.append('tx', `${jobId}: ${hex}`);
        const drives = permitted || !isReadOnlyControl(control, target.moduleId);
        const frame = await this.readFrame(to, target.moduleId, jobId, control, payload, askingFor(permit, bytes, target.moduleId))
            .then((f) => {
                link.assertPositive(f, jobId);
                return f;
            })
            .catch((e: unknown) => {
                this.noteUnanswered(permit, e);
                if (drives) this.noteRun(target.moduleId, jobId, permit?.kind ?? 'run', hex, null, isDs2Error(e) && e.code === 'NEGATIVE_RESPONSE' ? 'rejected' : 'failed', e);
                throw e;
            });
        if (drives) this.noteRun(target.moduleId, jobId, permit?.kind ?? 'run', hex, toHex(frame.payload), 'ok', null);
        // Read by the job's own code where it ships. A failure to read is not a failure of
        // the read: the bytes stand either way.
        let decoded: DecodedRead | null = null;
        try {
            const table = await loadSgbdResults(target.moduleId);
            const reply = answerFrame(frame.address, frame.controlOrStatus, frame.payload);
            decoded = decodeRead(table, jobId, hex, reply);
            if (table && decoded && ADAPTATION_READ.test(jobId)) {
                decoded = { ...decoded, values: telemetryValues(table, jobId, hex, reply) };
            }
        } catch {
            decoded = null;
        }
        const result: JobRunResult = {
            jobId,
            request: hex,
            response: toHex(frame.payload),
            payloadLength: frame.payload.length,
            at: appNow(),
            error: null,
            decoded,
        };
        this.append('rx', `${frame.payload.length} bytes`);
        this.update({ lastRun: result });
        if (measured === 'parked' && this.modeNow === 'vehicle') {
            try {
                this.handlers.onObserved?.({
                    moduleId: target.moduleId,
                    jobId,
                    telegram: hex,
                    response: this.vinJob ? '' : result.response,
                    at: new Date(result.at).toISOString(),
                    ecuIdent: this.target.moduleId === target.moduleId && this.target.address === target.address ? this.identNow?.hex : undefined,
                });
            } catch {
                /* recording a fact must never fail the read it is about */
            }
        }
        return result;
    }

    /**
     * A job that drives something, run as its own SGBD code runs (sgbd/vm `runSgbdJobLive`): the job
     * builds each frame, reads each answer and decides what to send next, as EDIABAS runs it. Each frame
     * goes only if it is the next of the permit's frames — the ones its code and EdiabasLib send
     * (sgbd/agreedFrame) — or one already sent, asked again (a status it polls). A frame the module's
     * answer led somewhere else is not sent, and the run ends there. DS2 frames go as every frame does
     * (`readFrame`); a KWP-on-DS2 module's (the DSC MK60) as its reads do (`kwpExchange`).
     */
    private async runByCode(link: Ds2Link, jobId: string, hex: string, permit: ActuationPermit): Promise<JobRunResult> {
        const { target, to } = this.session(link);
        if (!permitCovers(permit, target.moduleId, jobId, hex, Date.now())) throw new NotSentError(jobId, 'permission', 'the permit does not cover this frame');
        const table = await loadSgbdResults(target.moduleId);
        // A run of a job that takes values goes by the part it drives (`STEUERN_STELLGLIED(HYDROPUMPE)`).
        const code = table?.jobs[jobId.replace(/\(.*\)$/, '')];
        if (!table || !code) throw new Error(`${jobId}: its code is not carried, so its frames cannot be built here`);
        const frames = permit.sequence ?? [permit.hex];
        if (permit.kind === 'run') {
            await this.preflight(link, jobId, 'parked');
            await this.preflightRun(link, jobId, permit.engine);
        }
        if (target.kwp) await this.clearFor(target.address, target.moduleId);
        const transport = target.kwp ? (this.transport ?? refuse('No open transport.')) : null;
        const sent: string[] = [];
        let last: { payload: string; length: number } = { payload: '', length: 0 };
        let rejected = false;
        const unanswered = (e: unknown): never => {
            this.noteUnanswered(permit, e);
            throw e;
        };
        const run = await runSgbdJobLive(
            { code: Uint8Array.from(atob(code.code), (c) => c.charCodeAt(0)), base: code.base },
            {
                args: permit.args ?? [],
                tables: table.tables as SgbdTables,
                shm: initialShm(table),
                // PRACTICE answers as EdiabasLib's simulation did (bare positive frames): read them as it
                // does. On a car a short answer stops the run.
                padAnswers: this.modeNow === 'practice',
                maxSends: 16,
                exchange: async (req) => {
                    const built = finishFrame(req, target.address, otherAddressesOf(target.moduleId));
                    if (!built.ok) throw new Error(`${jobId}: ${built.why}`);
                    const i = sent.length;
                    if (built.hex !== frames[i] && !(i >= frames.length && sent.includes(built.hex))) {
                        throw new NotSentError(jobId, 'permission', `frame ${i + 1}: the job would send ${built.hex}, not ${frames[i] ?? 'more than it was compared with'}`);
                    }
                    // A frame to another module's address (D1): there only when its IDENT says the module listed.
                    const other = built.bytes[0] !== target.address && built.bytes[0] !== 0xb8 ? await this.otherFor(link, target.moduleId, built.bytes[0], jobId) : null;
                    sent.push(built.hex);
                    this.append('tx', `${jobId} [${i + 1}/${frames.length}]: ${built.hex}${other ? ` (to ${other.module} at 0x${built.bytes[0].toString(16).padStart(2, '0')})` : ''}`);
                    if (other) {
                        const f = await this.readFrame(link.to(built.bytes[0]), other.module, jobId, built.bytes[2], built.bytes.slice(3, built.bytes.length - 1), askingFor(permit, built.bytes, target.moduleId)).catch(unanswered);
                        this.append('rx', `${f.payload.length} bytes (${other.module})`);
                        return answerFrame(f.address, f.controlOrStatus, f.payload);
                    }
                    if (transport) {
                        const f = kwpFrameOf(built.hex, `${jobId} (its own code)`);
                        if (!f) throw new Error(`${jobId}: ${built.hex} is not a KWP-on-DS2 frame`);
                        const answer = await link.withGate(() => kwpExchange(transport, f)).catch(unanswered);
                        this.append('rx', toHex(answer.bytes));
                        last = { payload: toHex(answer.data), length: answer.data.length };
                        return answer.bytes;
                    }
                    const f = await this.readFrame(to, target.moduleId, jobId, built.bytes[2], built.bytes.slice(3, built.bytes.length - 1), askingFor(permit, built.bytes, target.moduleId)).catch(unanswered);
                    if (f.controlOrStatus !== 0xa0) rejected = true;
                    this.append('rx', `${f.payload.length} bytes`);
                    last = { payload: toHex(f.payload), length: f.payload.length };
                    return answerFrame(f.address, f.controlOrStatus, f.payload);
                },
            },
        ).catch((e: unknown) => {
            this.noteRun(target.moduleId, jobId, permit.kind, sent.join(' | ') || hex, null, 'failed', e);
            throw e;
        });
        if (run.stopped && sent.length === 0) {
            const e = new Error(`${jobId}: ${run.stopped.reason}`);
            this.noteRun(target.moduleId, jobId, permit.kind, hex, null, 'failed', e);
            throw e;
        }
        const failed = run.stopped && !/no answer|more than/.test(run.stopped.reason) ? run.stopped.reason : null;
        this.noteRun(target.moduleId, jobId, permit.kind, sent.join(' | '), last.payload, failed ? 'failed' : rejected ? 'rejected' : 'ok', failed ? new Error(failed) : null);
        if (failed) throw new Error(`${jobId}: ${failed}`);
        const result: JobRunResult = { jobId, request: sent.join(' | '), response: last.payload, payloadLength: last.length, at: appNow(), error: null, decoded: null };
        this.update({ lastRun: result });
        return result;
    }

    /**
     * A job that sends nothing (INFO and its kind): its own code runs here and answers from the SGBD
     * file's tables. A frame it tried to build would not go: the run would stop there.
     */
    private async answerLocally(moduleId: string, jobId: string): Promise<JobRunResult> {
        const table = await loadSgbdResults(moduleId);
        const code = table?.jobs[jobId];
        if (!table || !code) throw new Error(`${jobId}: its code is not carried, so it cannot be answered here`);
        const run = await runSgbdJobLive(
            { code: Uint8Array.from(atob(code.code), (c) => c.charCodeAt(0)), base: code.base },
            {
                args: [],
                tables: table.tables as SgbdTables,
                shm: initialShm(table),
                maxSends: 0,
                exchange: async () => {
                    throw new NotSentError(jobId, 'permission', 'it was compared sending nothing');
                },
            },
        );
        if (run.stopped) throw new Error(`${jobId}: ${run.stopped.reason}`);
        this.append('info', `${jobId}: answered by its own code, nothing sent`);
        const decoded: DecodedRead = { ...foldResults(run.results), stopped: null, provenance: 'sgbd-job' };
        const result: JobRunResult = { jobId, request: '', response: '', payloadLength: 0, at: appNow(), error: null, decoded };
        this.update({ lastRun: result });
        return result;
    }

    /** Addresses that answered the common IDENT the link sent them itself (otherAddress `askIdent`), per link. */
    private answered = new WeakMap<Ds2Link, Set<number>>();

    /** Send `address` the common IDENT once a link; whether it answered. Silence is asked again next time. */
    private async answersIdent(link: Ds2Link, address: number): Promise<boolean> {
        const seen = this.answered.get(link) ?? new Set<number>();
        this.answered.set(link, seen);
        if (seen.has(address)) return true;
        const to = link.to(address);
        this.append('tx', `IDENT ${toHex(commonIdent(address))} (is anything at ${hex2(address)})`);
        try {
            const frame = await to.exchangeWithRetry(0x00, new Uint8Array(0), this.identAsk());
            this.noteRead(to, hex2(address), 'IDENT', 0x00, new Uint8Array(0), { frame });
            seen.add(address);
            this.append('rx', `${hex2(address)} answered its IDENT`);
            return true;
        } catch (e) {
            this.noteRead(to, hex2(address), 'IDENT', 0x00, new Uint8Array(0), { error: e });
            this.append('info', `${hex2(address)}: no answer to its IDENT`);
            return false;
        }
    }

    /**
     * A frame of `moduleId`'s own job to another module's address (otherAddress, D1): sent there only
     * when that address says it is a module the list names — by its IDENT where the address has a rule,
     * as any module's frames (`clearFor`). The module that answers there, or a refusal (S5).
     */
    private async otherFor(link: Ds2Link, moduleId: string, address: number, jobId: string): Promise<{ module: string }> {
        const o = otherAddressFor(moduleId, address) ?? refuse(`${jobId}: ${moduleId}'s job sends to 0x${address.toString(16)}, which is not listed for it; nothing is sent there`);
        if (this.link !== link) refuse('The identified connection has changed.');
        // Each module the list names, the one already identified there first: the first its IDENT allows.
        const at = this.fitmentNow.get(address)?.moduleId;
        let why: unknown = null;
        for (const candidate of at && o.expect.includes(at) ? [at] : o.expect) {
            try {
                await this.clearFor(address, candidate);
                // An address no rule tells apart (0x57 on an M3): its common IDENT must be answered on this
                // connection, so the frame goes to a module that is there, not into the line.
                if (!ruleFor(this.identity.rules, address) && (this.identity.identOk.has(address) ? (await this.identify(link, address)).answer === null : o.askIdent && !(await this.answersIdent(link, address)))) {
                    refuse(`${jobId}: 0x${address.toString(16)} (the ${o.part.en}) did not answer its IDENT: nothing is sent there`);
                }
                return { module: this.fitmentNow.get(address)?.moduleId ?? candidate };
            } catch (e) {
                why = e;
                if (this.link !== link) break;
            }
        }
        throw why instanceof Error ? why : new Error(`${jobId}: 0x${address.toString(16)} is not the ${o.part.en} (${o.expect.join(', ')}): nothing is sent there`);
    }

    /**
     * A read run as its own SGBD code runs: a read that sends several frames, a read with values, any
     * read of a KWP-on-DS2 module. Each frame the job builds goes only if it is the next of the frames
     * the gate opened (its own code and EdiabasLib build them alike, sgbd/agreedFrame), or one already
     * sent asked again, and only if it reads (runGate.frameReadsInJob). The answer is read by the job itself.
     */
    private async readByCode(link: Ds2Link, jobId: string, hex: string, requires: SendRequirement, read?: ReadFrames): Promise<JobRunResult> {
        const { target, to } = this.session(link);
        const table = await loadSgbdResults(target.moduleId);
        const code = table?.jobs[jobId];
        if (!table || !code) throw new Error(`${jobId}: its code is not carried, so its frames cannot be built here`);
        const frames = (read?.sequence?.length ? [...read.sequence] : [hex]).map((h) => h.trim().toLowerCase().replace(/\s+/g, ' '));
        for (const f of frames) {
            const b = telegramBytes(f);
            const own = b && b[0] === (target.kwp ? 0xb8 : target.address);
            if (!b || (!own && !otherAddressFor(target.moduleId, b[0])) || !frameReadsInJob(b, readerOf(b, target.moduleId))) throw new Error(`${jobId}: ${f} is not a read for ${target.moduleId}`);
        }
        const measured = await this.preflight(link, jobId, requires);
        if (target.kwp) await this.clearFor(target.address, target.moduleId);
        const transport = target.kwp ? (this.transport ?? refuse('No open transport.')) : null;
        const sent: string[] = [];
        let last: { answer: Uint8Array | null; payload: string; length: number } = { answer: null, payload: '', length: 0 };
        const run = await runSgbdJobLive(
            { code: Uint8Array.from(atob(code.code), (c) => c.charCodeAt(0)), base: code.base },
            {
                args: read?.args ?? [],
                tables: table.tables as SgbdTables,
                shm: initialShm(table),
                padAnswers: this.modeNow === 'practice',
                maxSends: 16,
                exchange: async (req) => {
                    const built = finishFrame(req, target.address, otherAddressesOf(target.moduleId));
                    if (!built.ok) throw new Error(`${jobId}: ${built.why}`);
                    const i = sent.length;
                    if (built.hex !== frames[i] && !(i >= frames.length && sent.includes(built.hex))) {
                        throw new NotSentError(jobId, 'permission', `frame ${i + 1}: the job would send ${built.hex}, not ${frames[i] ?? 'more than it was compared with'}`);
                    }
                    // A frame to another module's address (D1): there only when its IDENT says the module listed.
                    const other = built.bytes[0] !== target.address && built.bytes[0] !== 0xb8 ? await this.otherFor(link, target.moduleId, built.bytes[0], jobId) : null;
                    sent.push(built.hex);
                    this.append('tx', `${jobId} [${i + 1}/${frames.length}]: ${built.hex}${other ? ` (to ${other.module} at 0x${built.bytes[0].toString(16).padStart(2, '0')})` : ''}`);
                    if (other) {
                        const f = await this.readFrame(link.to(built.bytes[0]), other.module, jobId, built.bytes[2], built.bytes.slice(3, built.bytes.length - 1));
                        this.append('rx', `${f.payload.length} bytes (${other.module})`);
                        return answerFrame(f.address, f.controlOrStatus, f.payload);
                    }
                    if (transport) {
                        const f = kwpFrameOf(built.hex, `${jobId} (its own code)`);
                        if (!f) throw new Error(`${jobId}: ${built.hex} is not a KWP-on-DS2 frame`);
                        const answer = await link.withGate(() => kwpExchange(transport, f));
                        this.append('rx', toHex(answer.bytes));
                        last = { answer: answer.bytes, payload: toHex(answer.data), length: answer.data.length };
                        return answer.bytes;
                    }
                    const f = await this.readFrame(to, target.moduleId, jobId, built.bytes[2], built.bytes.slice(3, built.bytes.length - 1));
                    link.assertPositive(f, jobId);
                    this.append('rx', `${f.payload.length} bytes`);
                    const reply = answerFrame(f.address, f.controlOrStatus, f.payload);
                    last = { answer: reply, payload: toHex(f.payload), length: f.payload.length };
                    return reply;
                },
            },
        );
        if (run.stopped && sent.length === 0) throw new Error(`${jobId}: ${run.stopped.reason}`);
        const failed = run.stopped && !/no answer|more than/.test(run.stopped.reason) ? run.stopped.reason : null;
        if (failed) throw new Error(`${jobId}: ${failed}`);
        const decoded: DecodedRead = { ...foldResults(run.results), stopped: run.stopped, provenance: 'sgbd-job' };
        const result: JobRunResult = { jobId, request: sent.join(' | '), response: last.payload, payloadLength: last.length, at: appNow(), error: null, decoded };
        this.update({ lastRun: result });
        if (measured === 'parked' && this.modeNow === 'vehicle') {
            try {
                this.handlers.onObserved?.({
                    moduleId: target.moduleId,
                    jobId,
                    telegram: result.request,
                    response: this.vinJob ? '' : result.response,
                    at: new Date(result.at).toISOString(),
                    ecuIdent: this.target.moduleId === target.moduleId && this.target.address === target.address ? this.identNow?.hex : undefined,
                });
            } catch {
                /* recording a fact must never fail the read it is about */
            }
        }
        return result;
    }

    /**
     * A start whose answer never came: the part may be on. Said apart from a refusal and from a frame that
     * was not sent, so the caller can send its stop.
     */
    private unansweredRunNow = false;
    readonly lastRunUnanswered = (): boolean => this.unansweredRunNow;
    private noteUnanswered(permit: ActuationPermit | undefined, e: unknown): void {
        if (permit?.kind === 'run' && isDs2Error(e) && !['NEGATIVE_RESPONSE', 'NOT_SENT', 'GATE_HELD'].includes(e.code)) this.unansweredRunNow = true;
    }

    /** A run of a job that drives something: PRACTICE's is practice, the car's is a record. */
    private noteRun(moduleId: string, jobId: string, kind: 'run' | 'follow' | 'stop', telegram: string, response: string | null, outcome: 'ok' | 'rejected' | 'failed', e: unknown) {
        if (this.vinJob) response = null;
        // A procedure's status re-ask is the same run asked again: only its failures are news.
        if (kind === 'follow' && outcome === 'ok') return;
        const at = new Date(appNow()).toISOString();
        try {
            if (this.modeNow === 'practice') {
                if (outcome === 'ok' && kind === 'run') this.handlers.onPracticed?.({ moduleId, jobId, at });
                return;
            }
            this.handlers.onActuated?.({ moduleId, jobId, kind, telegram, response, outcome, reason: e ? (e instanceof Error ? e.message : String(e)).slice(0, 300) : null, at, ecuIdent: this.identNow?.hex });
        } catch {
            /* recording a run must never fail it */
        }
    }

    /**
     * Clears fault memory. The one mutating command this app sends.
     *
     * The frame is BUILT from the protocol (`clearFaultsCommand`), not replayed
     * from the telegram scrape — see runGate.ts for why, and for the check that
     * both derivations agree on all three modules.
     *
     * Callers must confirm first. This function does not ask: a transmit
     * function that also owns the confirmation is a transmit function that can
     * be called without one.
     */
    readonly clearFaults = () =>
        this.run('Clear fault memory', async (link) => {
            const { target, to } = this.session(link);
            // Built from the protocol, and sent only where the module's own FS_LOESCHEN sends the
            // same bytes — the two derivations have to agree before this goes anywhere.
            const { control, payload } = clearFaultsCommand();
            if (!target.clear || target.clear.control !== control || target.clear.payload.length !== payload.length) {
                refuse(`${target.moduleId}: its SGBD does not clear fault memory with this frame; nothing is sent.`);
            }
            // Parked, measured now (AGENTS.md: the clear is a person's, on the screen, stopped). Since
            // fault reads go while moving (2026-11-04) the button can show on the road, so the speed
            // is read right before, as for every parked-only read: only 0 km/h lets it go.
            await this.preflight(link, 'Clear fault memory', 'parked');
            this.append('tx', `Clear fault memory ${target.clear.hex} (${target.clear.source})`);
            // Recorded like a read (operator, 2026-11-09): the frame sent and what came back, so
            // the owner's record shows the clear and the read after it side by side. Asked again with no
            // answer, as a read is: a memory cleared twice is a cleared memory.
            const frame = await this.readFrame(to, target.moduleId, 'FS_LOESCHEN', control, payload);
            link.assertPositive(frame, 'Clear fault memory');
            this.append('info', 'fault memory cleared — freeze frames are gone with it');
            // The displayed faults are now a claim about a memory that no
            // longer holds them. Drop them and make the operator re-read.
            this.update({ faults: null, quickTest: null, rawFaults: null });
            return { moduleId: target.moduleId, telegram: toHex(buildDs2Frame(to.address, control, payload)), response: toHex(frame.payload), ecuIdent: this.identNow?.hex };
        });

    /**
     * Telemetry.
     *
     * No interval. Requests are awaited back to back, so the sample rate IS the
     * round-trip time — and one sample costs one exchange PER BLOCK, which is
     * why the caller is shown the block count rather than being asked for a
     * cadence it cannot honour.
     *
     * The channels can change while it runs (`retuneLog`): the run goes on, the next sample is
     * taken with the new blocks, and `onRetune` says when — a segment of the one recording, not a
     * second recording. The DME's own calculated gear (`83:gang`) is read beside it once a second
     * when it is not among the channels, so a moment of the run can be told by its gear; that read
     * is its own exchange, not one of the sample's blocks.
     */
    readonly startLog = (
        channels: readonly ChannelId[],
        onSample: (s: LiveSample) => void,
        onEnd: (failure: string | null) => void,
        /**
         * Other modules' read values the run records too (sgbd/logChannels), and the ledger
         * their gate reads. Each goes once per sample as the gate lets it (the owner's table:
         * status reads go on a moving car too) — measured on the DME's speed read in that sample.
         */
        modules?: { reads: readonly ModuleLogRead[]; ledger: () => Ledger },
        options?: { onRetune?(at: LogRetuned): void },
    ): void => {
        const link = this.link;
        if (!link || this.polling) return;
        let to: Ds2Target;
        const mss54 = this.target.decoder === 'mss54' && (!this.fitmentNow.has(DME_ADDRESS) || isM3(this.fitmentNow));
        try {
            const s = this.session(link);
            if (!mss54 && (channels.length || !modules?.reads.length)) refuse(`${s.target.moduleId}: select this car's identified module channels.`);
            to = s.to;
        } catch (e) {
            this.failWith(e);
            return;
        }
        let ledgerOf = modules?.ledger ?? null;
        let moduleReads = [...(modules?.reads ?? [])];
        let tuned = logBlocks(channels, mss54 && moduleReads.length > 0);
        if (!tuned.blocks.length && !moduleReads.length) return;
        const gearBlock = blockBySelection(GEAR_BLOCK);

        this.polling = true;
        this.logTune = null;
        this.logging = true;
        this.finished = false;
        this.update({ state: 'logging' });
        const t0 = monoNow();
        const elapsed = () => (monoNow() - t0) / 1000;
        this.append('info', `Recording ${channels.length} channel(s) across ${tuned.blocks.length} block(s)${moduleReads.length ? ` and ${moduleReads.length} module read(s)` : ''}.`);

        // Arm the low latency timer for the duration of the run.
        //
        // The 16 ms default was ruled out as a throughput lever by a sweep on the BULK READ,
        // and that conclusion does not carry here: a bulk read moves 122-byte chunks where the
        // packetisation tail is a small share of a long response, while a datalog exchange is
        // 13 to 94 bytes and there are two or three of them per sample, so the tail dominates
        // and is paid several times a second. The price is real — 4 ms is 250 idle wakeups a
        // second against 62.5, each one a transferIn resolving on this thread — which is why it
        // is armed for a run rather than made the default.
        //
        // Null on Web Serial: no equivalent knob exists there, so a run gets whatever the
        // driver does. That is worth knowing when comparing sample rates across backends.
        const latency = this.transport ? latencyTimerOf(this.transport) : null;
        void latency?.('log');

        /** One live block, the heartbeat's hold on the gate waited out; null when every try lost it. */
        const readBlock = async (selection: number): Promise<Ds2Frame | null> => {
            const req = liveBlockRequest(selection);
            // The heartbeat can hold the gate when a poll comes
            // round. That is contention, not a link fault, and
            // it must not end a run — exchangeWithRetry takes
            // the gate once around its whole retry loop, so the
            // only losing window is acquisition. Wait a tick and
            // ask again rather than tearing the run down.
            let frame: Ds2Frame | null = null;
            for (let attempt = 0; attempt < 3 && frame === null; attempt++) {
                try {
                    frame = await to.exchangeWithRetry(req.control, req.payload, {
                        attempts: 2,
                    });
                } catch (e) {
                    if (!isDs2Error(e) || e.code !== 'GATE_HELD') throw e;
                    await new Promise((r) => setTimeout(r, 20));
                }
            }
            if (frame) {
                this.noteRead(to, this.target.moduleId, `LIVE_${selection}`, req.control, req.payload, { frame });
                link.assertPositive(frame, `Live block ${selection}`);
            }
            return frame;
        };
        /** Each other module's read goes on `link.to` directly, under the link's send guard: only to a module that is the one at its address. */
        const clearReads = async (reads: ModuleLogRead[]) => {
            for (const read of [...reads]) {
                try {
                    await this.clearFor(read.address, read.module);
                } catch (e) {
                    reads.splice(reads.indexOf(read), 1);
                    this.append('info', `${read.module} ${read.job.id}: not recorded (${e instanceof Error ? e.message : String(e)}).`);
                }
            }
        };

        void (async () => {
            let failure: string | null = null;
            let gearAt = -Infinity;
            let speedAt = -Infinity;
            try {
                // Asked over a heartbeat, a module that is there would be taken for silent and left out of the run.
                await this.lineFree(link);
                // The blocks are the MSS54's: only to a DME that has said it is one.
                if (tuned.blocks.length) await this.clearFor(to.address, this.target.moduleId);
                await clearReads(moduleReads);
                if (!tuned.blocks.length && !moduleReads.length) refuse('No selected measurement belongs to an identified module.');
                while (this.polling && this.link) {
                    // New channels, asked for while the run goes on: from this sample on.
                    const tune = this.logTune;
                    if (tune) {
                        this.logTune = null;
                        const reads = [...tune.reads];
                        if (tune.ledger) ledgerOf = tune.ledger;
                        await clearReads(reads);
                        moduleReads = reads;
                        tuned = logBlocks(tune.channels, mss54 && moduleReads.length > 0);
                        if (!tuned.blocks.length && !moduleReads.length) refuse('No selected measurement belongs to an identified module.');
                        this.append('info', `Recording now ${tune.channels.length} channel(s) across ${tuned.blocks.length} block(s)${moduleReads.length ? ` and ${moduleReads.length} module read(s)` : ''}; the run goes on.`);
                        options?.onRetune?.({ time: elapsed(), channels: [...tune.channels], blocks: tuned.blocks.length,
                            moduleChannels: reads.flatMap(read => [...read.wanted].map(result => `${read.module}:${read.job.id}:${result}`)) });
                    }
                    const { blocks, wanted } = tuned;
                    const values: LiveSample['values'] = {};
                    let speed: LiveValues | null = null;
                    let incomplete = false;
                    // The speed block only the other modules' gate asks for goes with every sample while one of
                    // their reads may go only parked; otherwise as often as keeps the car's state fresh (PROBE's
                    // rule, executor): before a read that may go while moving it only took time.
                    const speedDue = !tuned.speedAdded || elapsed() * 1000 - speedAt >= SPEED_REFRESH_MS || !ledgerOf ||
                        moduleReads.some((read) => !nativeMeasurement(read.results, read.module, read.job.id) && waitsOnMotion(moduleLogGate(read, ledgerOf!(), 'unknown')));
                    for (const block of blocks) {
                        if (block.selection === SPEED_BLOCK && !speedDue) continue;
                        const frame = await readBlock(block.selection);
                        if (block.selection === SPEED_BLOCK && frame) speedAt = elapsed() * 1000;
                        // Every retry lost the gate. Skip the whole sample
                        // rather than emitting one with holes in it — a
                        // partial row is worse than a missing one, because
                        // it looks like a reading.
                        if (frame === null) { incomplete = true; break; }
                        // Keyed by (selection, symbol). `block.selection` was
                        // already in hand here; the old line threw it away
                        // and used `v.symbol`, which is how one column ended
                        // up holding two blocks' readings.
                        const decoded = decodeLiveBlock(block, frame);
                        for (const v of decoded) {
                            const id = channelId(block.selection, v.symbol);
                            if (wanted.has(id)) values[id] = v.value;
                        }
                        // A recording that reads the speed block keeps the car's state fresh as
                        // a side effect, whether or not the speed is among the logged channels.
                        if (block.selection === 3 || block.selection === SPEED_BLOCK) {
                            const all: LiveValues = {};
                            for (const v of decoded) all[channelId(block.selection, v.symbol)] = v.value;
                            if (block.selection === SPEED_BLOCK) {
                                this.noteVehicle(all);
                                speed = all;
                            } else if (this.vehicleNow) {
                                this.vehicleNow = { ...this.vehicleNow, rpm: all['3:n'] ?? null, voltageV: all['3:ub'] ?? null };
                            }
                        }
                    }
                    // The gear, once a second, when the channels do not carry it: measured by the DME
                    // in this sample, never carried over from an earlier one.
                    if (mss54 && !incomplete && gearBlock && !wanted.has(GEAR_CHANNEL) && elapsed() - gearAt >= GEAR_EVERY_S) {
                        const frame = await readBlock(GEAR_BLOCK);
                        if (frame) {
                            gearAt = elapsed();
                            const g = decodeLiveBlock(gearBlock, frame).find((v) => v.symbol === 'gang');
                            if (g) values[GEAR_CHANNEL] = g.value;
                        }
                    }
                    // Other modules' reads: on the car as measured in this sample, through the gate.
                    if (!incomplete && moduleReads.length > 0 && ledgerOf) {
                        const now = appNow();
                        const motion = speed ? motionOf(vehicleStateFrom(speed, now), now) : 'unknown';
                        for (const read of [...moduleReads]) {
                            for (const r of read.wanted) values[`${read.module}:${read.job.id}:${r}` as ChannelId] = null;
                            const spec = nativeMeasurement(read.results, read.module, read.job.id);
                            if (spec) {
                                const channel = [read.module, read.job.id, spec.result].join(':');
                                const result = await this.readNativeMeasurement(link, read.module, spec, ledgerOf(), read.job);
                                (values as Record<string, number | null>)[channel] = result.value;
                                continue;
                            }
                            const gate = moduleLogGate(read, ledgerOf(), motion);
                            if ('refused' in gate) {
                                moduleReads.splice(moduleReads.indexOf(read), 1);
                                this.append('info', `${read.module} ${read.job.id}: not recorded (${gate.refused}).`);
                                continue;
                            }
                            if (!gate.frame) continue;
                            const bytes = gate.frame;
                            // A held read (the steering's maximum left and right): its own code runs across
                            // the samples and must want this frame now, or it is not sent.
                            if (read.held && !moduleLogHeldWants(read, bytes)) {
                                moduleReads.splice(moduleReads.indexOf(read), 1);
                                this.append('info', `${read.module} ${read.job.id}: its own code would send another frame; no longer recorded.`);
                                continue;
                            }
                            if (read.kwp) {
                                // A KWP-on-DS2 module (the DSC MK60): its frame, as its own code and
                                // EdiabasLib build it, goes on the transport as every read of it does
                                // (kwpRead: the module cleared first, one frame in flight), and its own
                                // code reads the whole answer.
                                const f = kwpFrameOf(toHex(bytes), `${read.job.id} (DATALOG)`);
                                if (!f) {
                                    moduleReads.splice(moduleReads.indexOf(read), 1);
                                    this.append('info', `${read.module} ${read.job.id}: not recorded (run_block_noTelegram).`);
                                    continue;
                                }
                                try {
                                    const answer = await this.kwpRead(link, read.address, read.module, read.job.id, f, 'none', true);
                                    Object.assign(values, read.held ? moduleLogHeldValues(read, answer.bytes) : moduleLogKwpValues(read, bytes, answer.bytes));
                                } catch (e) {
                                    if (!(isDs2Error(e) && (e.code === 'NEGATIVE_RESPONSE' || e.code === 'NOT_SENT'))) throw e;
                                    // The module said no, or it is not the one at that address: this read
                                    // stops, the run goes on. Not retried.
                                    moduleReads.splice(moduleReads.indexOf(read), 1);
                                    this.append('info', `${read.module} ${read.job.id}: ${e.code === 'NOT_SENT' ? 'not sent' : 'refused by the module'}; no longer recorded.`);
                                }
                                continue;
                            }
                            const mod = link.to(read.address);
                            if (gate.sequence) {
                                // A job that sends several frames: all of them for this sample, each the one
                                // its own code builds next (sgbd/sequenceRead).
                                try {
                                    Object.assign(values, await moduleLogSequence(read, gate.sequence, async (control, payload) => {
                                        for (let attempt = 0; ; attempt++) {
                                            try {
                                                const f = await mod.exchangeWithRetry(control, payload, { attempts: 2, ...sampleTimeout(read.address) });
                                                this.noteRead(mod, read.module, read.job.id, control, payload, { frame: f });
                                                link.assertPositive(f, read.job.id);
                                                return f;
                                            } catch (e) {
                                                if (!isDs2Error(e) || e.code !== 'GATE_HELD' || attempt >= 2) throw e;
                                                await new Promise((r) => setTimeout(r, 20));
                                            }
                                        }
                                    }));
                                } catch (e) {
                                    // The gate stayed held: this sample goes without it.
                                    if (isDs2Error(e) && e.code === 'GATE_HELD') continue;
                                    // The line failed: the run ends, as for any other read.
                                    if (isDs2Error(e) && e.code !== 'NEGATIVE_RESPONSE' && e.code !== 'NOT_SENT') throw e;
                                    // The module said no, or the job would send another frame. Not retried.
                                    moduleReads.splice(moduleReads.indexOf(read), 1);
                                    this.append('info', `${read.module} ${read.job.id}: ${e instanceof Error ? e.message : String(e)}; no longer recorded.`);
                                }
                                continue;
                            }
                            let frame: Ds2Frame | null = null;
                            for (let attempt = 0; attempt < 3 && frame === null; attempt++) {
                                try {
                                    frame = await mod.exchangeWithRetry(bytes[2], bytes.slice(3, bytes.length - 1), { attempts: 2, ...sampleTimeout(read.address) });
                                } catch (e) {
                                    if (!isDs2Error(e) || e.code !== 'GATE_HELD') throw e;
                                    await new Promise((r) => setTimeout(r, 20));
                                }
                            }
                            // The gate stayed held: this sample goes without it.
                            if (frame === null) continue;
                            this.noteRead(mod, read.module, read.job.id, bytes[2], bytes.slice(3, bytes.length - 1), { frame });
                            if (!isPositiveResponse(frame)) {
                                // The module said no: this read stops, the run goes on. Not retried.
                                moduleReads.splice(moduleReads.indexOf(read), 1);
                                this.append('info', `${read.module} ${read.job.id}: refused by the module (status 0x${frame.controlOrStatus.toString(16)}); no longer recorded.`);
                                continue;
                            }
                            Object.assign(values, read.held ? moduleLogHeldValues(read, answerFrame(frame.address, frame.controlOrStatus, frame.payload)) : moduleLogValues(read, bytes, frame));
                        }
                    }
                    if (!mss54 && !moduleReads.length) throw new Error('No identified module can supply the selected values.');
                    if (!incomplete) onSample({ time: elapsed(), values });
                    await yieldToEventLoop();
                }
            } catch (e) {
                failure = e instanceof Error ? e.message : String(e);
                this.failWith(e);
                this.notifyFailure('Datalog', e);
            } finally {
                // Single exit point — a double-fire is impossible, and a
                // failed run cannot quietly return the link to idle.
                this.polling = false;
                this.logging = false;
                this.logTune = null;
                this.update({ state: 'connected' });
                // Restored HERE and nowhere else, for the reason the comment above gives: a
                // run that ended by failing must not leave the chip waking four times a
                // second more than it needs to for the rest of the session, and stopLog is
                // not that place — it only asks the loop to stop, and the loop is still
                // finishing a sample when it returns.
                void latency?.('idle');
                if (!this.finished) {
                    this.finished = true;
                    onEnd(failure);
                }
            }
        })();
    };

    /**
     * New channels for the recording that is running: the run goes on, and from its next sample it
     * reads these (and these other modules' reads) instead. False when no recording is running, or
     * when the channels would leave the DME nothing to read.
     */
    readonly retuneLog = (
        channels: readonly ChannelId[],
        modules?: { reads: readonly ModuleLogRead[]; ledger: () => Ledger },
    ): boolean => {
        if (!this.polling || !this.logging) return false;
        const hasModules = Boolean(modules?.reads.length);
        if (channels.length && (this.target.decoder !== 'mss54' || !isM3(this.fitmentNow))) return false;
        if (!planBlockReads(channels).blocks.length && !hasModules) return false;
        this.logTune = { channels: [...channels], reads: [...(modules?.reads ?? [])], ledger: modules?.ledger ?? null };
        return true;
    };

    readonly stopLog = (): void => {
        this.polling = false;
    };

    /**
     * Every module's fault memory, one address at a time (probe/scan): the assistant's
     * `monitoring_scan`, the start of an AI-mode investigation.
     *
     * One operation, like a READ: the link is busy for its length (about a second an address, most
     * of it waiting on modules that are not fitted). Each frame is a read record; an address with
     * one candidate SGBD that answered on a car measured still is a ledger fact, as on DIAGNOSIS.
     */
    readonly scanAll = (targets: readonly ScanTarget[], ledger: () => Ledger) =>
        this.run('Scan all modules', async (link) => {
            this.append('info', `Scan: ${targets.length} address(es), each module's own fault read.`);
            let done = 0;
            this.update({ scanProgress: { done, total: targets.length } });
            try {
                const result = await runScan(targets, {
                    ledger,
                    identity: {
                        rules: this.identity.rules,
                        identOk: this.identity.identOk,
                        fitment: () => this.fitmentNow,
                        identify: (address) => this.identify(link, address),
                    },
                    // On an M3 the speed read says the DME is there; on another car its IDENT, asked again.
                    dmeAnswers: async () =>
                        isM3(this.fitmentNow) ? (await this.measureMotion(link)) !== 'unknown' : (await this.identify(link, DME_ADDRESS, true).catch(() => null))?.answer != null,
                    // PRACTICE answers only the DME and the module on the screen; the rest are silent there by
                    // design, and the car's two-second wait for each would make a practice scan a minute of nothing.
                    exchange: (address, moduleId, job, f, options) =>
                        this.readFrame(link.to(address), moduleId, job, f.control, f.payload, this.modeNow === 'practice' ? { ...options, timeoutMs: 400 } : options),
                    // The DSC MK60: the screen's own read.
                    kwpExchange: (moduleId, job, f) => {
                        const address = targets.find((t) => t.kwp && t.modules[0] === moduleId)?.address ?? refuse(`${moduleId}: not in this scan.`);
                        return this.kwpRead(link, address, moduleId, job, f);
                    },
                    decodeKwpBySgbd: async (moduleId, xs) => decodeFaultRead(await loadSgbdResults(moduleId), xs),
                    // Every other module: its own FS_LESEN, run here (sgbd/faultRead).
                    jobRead: (t) => this.jobFaultRead(link, t.address, t.modules),
                    // The MSS54 alone.
                    decode: (t, frames) => entriesOfPages(t.frames, frames),
                    // Every other module: its own FS_LESEN code reads the answers. Where SGBDs share the
                    // address, the first whose job sends these frames and reads them to its end; else the
                    // first that got anywhere, with where it stopped.
                    decodeBySgbd: async (t, xs) => {
                        let first: (SgbdFaultRead & { module: string }) | null = null;
                        for (const id of t.modules) {
                            const read = decodeFaultRead(
                                await loadSgbdResults(id),
                                xs.map((x) => ({ request: x.request, answer: answerFrame(x.frame.address, x.frame.controlOrStatus, x.frame.payload) })),
                            );
                            if (!read) continue;
                            if (read.stopped === null && read.status === 'OKAY') return { ...read, module: id };
                            first ??= { ...read, module: id };
                        }
                        return first;
                    },
                    stopped: () => this.link !== link,
                    pause: yieldToEventLoop,
                    now: () => appNow(),
                    onResult: (r) => {
                        this.update({ scanProgress: { done: ++done, total: targets.length } });
                        this.append(r.outcome === 'answered' ? 'rx' : 'info', `${r.address} ${r.modules.join('/')}: ${r.outcome}${r.reason ? ` — ${r.reason}` : ''}`);
                    },
                });
                if (this.modeNow === 'vehicle') {
                    for (const r of result.results) {
                        if (r.outcome !== 'answered' || r.modules.length !== 1) continue;
                        // A KWP answer is not a ledger fact here, as it is not on the module's own screen.
                        if (targets.some((t) => t.kwp && t.modules[0] === r.modules[0])) continue;
                        for (const x of r.exchanges) {
                            // A login or an identity sent first (the job's, or the IDENT that chose the
                            // module) is not this module's fault read.
                            if (x.response === null || x.refused || x.request.split(' ')[2] !== '04') continue;
                            try {
                                this.handlers.onObserved?.({ moduleId: r.modules[0], jobId: 'FS_LESEN', telegram: x.request, response: x.response, at: new Date().toISOString(), ecuIdent: this.identNow?.hex });
                            } catch {
                                /* recording a fact must never fail the scan it is about */
                            }
                        }
                    }
                }
                // The module the link is for was among them: what the scan read of it is its fault
                // read, the same frames DIAGNOSIS sends, so opening it shows them rather than asking again.
                const own = result.results.find(
                    (r) => r.outcome === 'answered' && this.sessionAddress !== null && parseInt(r.address, 16) === this.sessionAddress && r.modules.includes(this.target.moduleId),
                );
                if (own && Array.isArray(own.decoded)) {
                    this.update({ rawFaults: null, quickTest: null, faults: own.decoded as ErrorMemoryEntry[] });
                } else if (own) {
                    // What answered is kept; a KWP answer's codes go on its first row, as the screen's own read lays them.
                    const reads: RawFaultRead[] = own.exchanges
                        .filter((x) => x.response !== null && !isCommonIdent(telegramBytes(x.request) ?? new Uint8Array(0)))
                        .map((x, i) => ({
                            request: x.request,
                            response: x.response ?? '',
                            source: 'FS_LESEN (SGBD telegram)',
                            ...(own.kwpDtcs ? { kwpDtcs: i === 0 ? own.kwpDtcs : [] } : {}),
                        }));
                    this.withDecoded(this.target.moduleId, reads);
                    this.update({ faults: null, quickTest: null, rawFaults: reads });
                }
                // Each other module's faults, where its own SGBD reads them (faultLayouts; not yet on a car).
                // Not where its own job or code read them already (sgbdFaults), nor a KWP answer.
                for (const r of result.results) {
                    if (r.outcome !== 'answered' || Array.isArray(r.decoded) || r.sgbdFaults || r.kwpDtcs) continue;
                    const id = r.variant?.moduleId ?? (r.modules.length === 1 ? r.modules[0] : null);
                    const layout = id ? this.faultLayouts.modules[id] : undefined;
                    const decoded = layout ? decodeByLayout(layout, r.exchanges) : null;
                    if (decoded) r.faults = decoded;
                }
                this.scanLink = link;
                this.update({ scan: result, scanLive: true });
                // The cluster's VIN read (clusterVin): whether it was read, never what it said.
                if (result.vin) {
                    const v = result.vin;
                    this.append(
                        v.vinShort ? 'info' : 'warn',
                        `${v.address} ${v.moduleId}: VIN (last seven) ${v.vinShort ? 'read' : `not read — ${v.outcome}${v.reason ? `, ${v.reason}` : ''}`} by ${v.job}${CLUSTER_VIN_UNVERIFIED ? ' — not confirmed on a car yet' : ''}.`,
                    );
                }
                this.append('info', `Scan ended (${result.end}).`);
                return result;
            } finally {
                this.update({ scanProgress: null });
            }
        });

    /**
     * Run a PROBE plan on this link until it ends or `stopLog` is called.
     *
     * The same run boundary as a datalog — state `logging`, the low latency timer armed, one exit —
     * because to the link it is one: back-to-back exchanges until told to stop. What differs is in
     * probe/executor, which asks runGate for every frame and records everything it declined.
     * The module in session does not limit it: a plan names its modules, and `link.to` reaches them.
     */
    readonly startProbe = async (
        plan: ProbePlan,
        deps: Pick<ProbeDeps, 'module' | 'ledger' | 'onSample' | 'onExchange' | 'onStep' | 'onStart'>,
    ): Promise<ProbeRun | null> => {
        const link = this.link;
        if (!link || this.polling) return null;
        this.polling = true;
        this.finished = false;
        this.update({ state: 'logging' });
        this.append('info', `PROBE plan v${plan.v}: ${plan.steps.length} step(s).`);
        const latency = this.transport ? latencyTimerOf(this.transport) : null;
        void latency?.('log');
        try {
            await this.lineFree(link);
            // The executor sends on `link.to` directly; the link's guard holds back anything to an
            // address not yet identified. So identify first what the plan reaches: the DME (its speed
            // block every cycle) and every address of its modules that has a rule.
            const id = this.identity;
            const addresses = new Set<number>([DME_ADDRESS]);
            for (const m of modulesOf(plan.steps)) {
                const a = deps.module(m)?.protocol.address;
                if (a !== undefined && ruleFor(id.rules, a)) addresses.add(a);
            }
            for (const a of addresses) {
                if (id.identOk.has(a)) await this.identify(link, a).catch((e) => this.append('warn', `IDENT ${hex2(a)}: ${e instanceof Error ? e.message : String(e)}`));
            }
            const mss54 = isM3(this.fitmentNow);
            if (!mss54 && modulesOf(plan.steps).includes('mss54')) throw new Error('This plan requires an identified MSS54.');
            for (const moduleId of modulesOf(plan.steps)) {
                const protocol = deps.module(moduleId)?.protocol;
                if (protocol) await this.clearFor(protocol.address, moduleId);
            }
            link.resetTally();
            const run = await runProbe(plan, {
                ...deps,
                lineTally: () => link.tally(),
                mss54,
                measurementExchange: (module, spec, job) => this.readNativeMeasurement(link, module, spec, deps.ledger(), job),
                // The run reads the speed block when a cycle decides on it and at least every
                // `SPEED_REFRESH_MS` (executor): the car's state is kept from it, as a recording keeps
                // it, so the status and the read records say how fast the car is while a plan runs
                // (2026-11-09: null all drive).
                onSample: (sample) => {
                    this.noteVehicle(sample.values);
                    deps.onSample?.(sample);
                },
                // Each frame the plan sent is a read record too; a frame the gate held back was
                // never sent, and is not.
                onExchange: (x) => {
                    deps.onExchange?.(x);
                    if (x.outcome === 'refused' || this.modeNow !== 'vehicle') return;
                    try {
                        this.handlers.onRead?.({
                            at: appNow(),
                            module: x.module,
                            job: x.what,
                            request: x.request,
                            response: x.response,
                            outcome: x.outcome,
                            reason: x.reason?.slice(0, 300) ?? null,
                            speedKmh: this.vehicleNow?.speedKmh ?? null,
                            motion: x.motion,
                        });
                    } catch {
                        /* the record is lost, the run is not */
                    }
                },
                link,
                // The DSC MK60's fault read, as the scan and its own screen send it.
                // A sampled read (`job`) is not told in the comms log each time, as a DS2 module's is not.
                kwpExchange: (moduleId, address, f, job) => this.kwpRead(link, address, moduleId, job ?? 'FS_LESEN', f, 'none', job !== undefined),
                now: () => appNow(),
                pause: yieldToEventLoop,
                stopped: () => !this.polling || this.link !== link,
                onObserved: (o) => {
                    if (this.modeNow !== 'vehicle') return;
                    const [moduleId, jobId] = [o.id.slice(0, o.id.indexOf(':')), o.id.slice(o.id.indexOf(':') + 1)];
                    try {
                        this.handlers.onObserved?.({ moduleId, jobId, telegram: o.telegram, response: o.response, at: new Date(o.at).toISOString(), ecuIdent: this.identNow?.hex });
                    } catch {
                        /* recording a fact must never fail the run it is about */
                    }
                },
            });
            this.append('info', `PROBE ended (${run.end}): ${run.samples.length} sample(s), ${run.exchanges.length} exchange(s) recorded.`);
            if (run.end === 'link-lost') this.notifyFailure('PROBE', new Error('the DME stopped answering'));
            return run;
        } catch (e) {
            this.failWith(e);
            this.notifyFailure('PROBE', e);
            return null;
        } finally {
            this.polling = false;
            this.finished = true;
            this.update({ state: 'connected' });
            void latency?.('idle');
        }
    };

    /** Read the car's speed (DME block 19) now, as an operation of its own. */
    readonly readVehicleState = () => this.run('Read vehicle state', async (link) => this.measureMotion(link));

    /**
     * The car as a run's conditions ask for it — standing, the battery, the engine — read for the screen
     * (SERVICE, canvas M6: a procedure chosen shows each condition with what the DME says now). Reads only:
     * the speed as `readVehicleState`, then on the M3 the battery and the engine speed (DME block 3), kept
     * in the vehicle state beside the speed. Nothing is judged here; the run measures again before it sends
     * (`preflightRun`), and that measurement is the one the gate takes.
     */
    readonly readRunConditions = () =>
        this.run('Read run conditions', async (link) => {
            const motion = await this.measureMotion(link);
            // Another E46's DME answered all three in measureMotion (readDmeState), and they are noted.
            if (!isM3(this.fitmentNow)) return motion;
            const values = await this.readEngineBlock(link).catch((e) => {
                this.append('warn', `battery and engine read failed: ${e instanceof Error ? e.message : String(e)}`);
                return null;
            });
            if (values) this.noteRunState(values[`${ENGINE_BLOCK}:ub`] ?? null, values[`${ENGINE_BLOCK}:n`] ?? null);
            return motion;
        });

    /** DME block 3 (the MSS54's battery and engine speed), decoded. */
    private async readEngineBlock(link: Ds2Link): Promise<LiveValues> {
        const block = blockBySelection(ENGINE_BLOCK);
        if (!block) throw new Error(`DME block ${ENGINE_BLOCK} is not defined`);
        const req = liveBlockRequest(ENGINE_BLOCK);
        this.append('tx', `Battery and engine (DME block ${ENGINE_BLOCK})`);
        const frame = await this.readFrame(link.to(DME), 'mss54', `LIVE_${ENGINE_BLOCK}`, req.control, req.payload, { attempts: 2 });
        link.assertPositive(frame, `Battery and engine (DME block ${ENGINE_BLOCK})`);
        const values: LiveValues = {};
        for (const v of decodeLiveBlock(block, frame)) values[channelId(ENGINE_BLOCK, v.symbol)] = v.value;
        this.append('rx', `battery ${values[`${ENGINE_BLOCK}:ub`] ?? '—'} V, engine ${values[`${ENGINE_BLOCK}:n`] ?? '—'} rpm`);
        return values;
    }

    /**
     * The battery and the engine speed just measured, kept beside the speed so the screen says what was
     * measured (the conditions under a procedure, canvas M6). The speed and its age are left as they were.
     */
    private noteRunState(voltageV: number | null, rpm: number | null): void {
        const now = this.vehicleNow;
        if (!now) return;
        const num = (v: number | null) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
        this.noteVehicleState({ ...now, voltageV: num(voltageV), rpm: num(rpm) });
    }

    /**
     * One beat of the heartbeat, called every KEEP_ALIVE_INTERVAL_MS by whoever keeps the timer (the
     * hook). Runs on every state, because the case it exists for is a human reading values with the
     * bus otherwise silent.
     *
     * To the module in session, and only where there is evidence it takes one: the MSS54
     * (measured) and modules whose own SGBD has DIAGNOSE_AUFRECHT. SMG II and DSC have no
     * such job, and a frame they never send themselves is not ours to send every 2 s.
     * Only on a quiet line. An operation or a run sends its own frames, and the link's gate is
     * free for an instant between two of them: a tester-present that lands there makes the
     * next frame of the run fail as if the line were gone. That is how PROBE runs on
     * 2026-11-09 ended "link-lost" after about three minutes on a link that was still up.
     */
    readonly heartbeat = (): void => {
        if (this.busy || this.polling || this.beating) return;
        const link = this.link;
        // A screen that sends only on a standing car is open: its speed, read every MOTION_WATCH_BEATS
        // beats on a quiet line, without an operation (no `busy`, so the screen does not flicker). What
        // it says is shown, never taken as leave: a run measures again just before it sends (preflight).
        if (link && this.watchingMotion && this.snap.state === 'connected' && !this.snap.lineLost && !link.isBusy && ++this.beatsSinceMotion >= MOTION_WATCH_BEATS) {
            this.beatsSinceMotion = 0;
            this.beating = true;
            // The module in session is beaten after it in the same beat, so its keep-alive keeps its pace.
            void this.quietMotion(link)
                // While something is on, the DME falling silent on the same K-line counts as a missed beat:
                // a pulled cable silences every module, and the module in session is asked right after.
                .catch((e: unknown) => {
                    if (this.watching && this.link === link && isDs2Error(e) && e.code === 'READ_TIMEOUT') this.lineMissed();
                })
                .finally(() => {
                    this.beating = false;
                    if (!this.busy && !this.polling && this.link === link) this.beatModule(link);
                });
            return;
        }
        // Another E46's DME whose own speed job has not been seen moving on this car: read it every
        // fifth beat (10 s) on a quiet line, so a short drive with the cable in opens it (D3). A read
        // the owner decided goes while moving (r_status). Not in PRACTICE, not once it has been seen.
        if (link && this.modeNow === 'vehicle' && this.fitmentNow.has(DME_ADDRESS) && !isM3(this.fitmentNow) && !link.isBusy) {
            const dme = this.fitmentNow.get(DME_ADDRESS)?.moduleId;
            const seen = !dme || speedSourcesFor(dme, null).some((x) => x.moduleId === dme && x.usable) || (this.handlers.speedSourceSeen?.(dme) ?? false);
            if (!seen && ++this.beatsSinceSpeed >= 5) {
                this.beatsSinceSpeed = 0;
                this.beating = true;
                void this.readDmeState(link)
                    .then((st) => {
                        if (st && st.speedKmh !== null && this.link === link) this.noteVehicleState({ speedKmh: st.speedKmh, speedCanKmh: null, rpm: st.rpm, voltageV: st.voltageV, at: appNow() });
                    })
                    .catch(() => undefined)
                    .finally(() => {
                        this.beating = false;
                    });
                return;
            }
        }
        if (link) this.beatModule(link);
    };

    /** The heartbeat's frame to the module in session, where it takes one (`heartbeat`). */
    private beatModule(link: Ds2Link): void {
        const at = this.sessionAddress;
        const target = this.target;
        if (at === null || target.address !== at) return;
        // Not to an address its IDENT said is another module (SC10 F01: SMG II's 0x9E reached a GS20).
        const fitted = this.fitmentNow.get(at);
        if (fitted && (fitted.moduleId || fitted.sgbd) && fitted.moduleId !== target.moduleId) return;
        // The module's own keep-alive where it has one. A module without (SMG II, DSC) is beaten only
        // while something is on there (`watch`), with its own IDENT — the read its SGBD sends and the
        // app sends on a moving car too — because that is when a pulled cable has to be noticed.
        // While the line is lost the module is asked with its IDENT too, so its return is noticed.
        // While something is on, a module with a keep-alive that has not said who it is on this link is asked
        // once, in place of one beat: its stop goes again after a reconnect only to the same answer.
        const askWho = this.watching && target.keepAlive !== null && target.ident !== null && !this.askedWho && !this.snap.lineLost && this.identityNow(target.moduleId) === null;
        if (askWho && !link.isBusy) this.askedWho = true;
        // Nothing but its IDENT goes to an address with a rule until it has answered it (the send guard): beaten
        // with the keep-alive instead, a line lost before that was never heard to come back.
        const unsaid = !fitted && target.ident !== null && !!ruleFor(this.identity.rules, at);
        const frame = askWho || (unsaid && (this.watching || this.snap.lineLost)) ? target.ident : target.keepAlive ?? (this.watching || this.snap.lineLost ? target.ident : null);
        if (!frame || link.isBusy) return;
        // Any answer, a refusal included, is the line up; silence is a miss; a held gate or a frame the
        // send guard keeps back is neither (`null`).
        this.beating = true;
        let again = false;
        void link
            .to(at)
            .exchange(frame.control, frame.payload)
            .then(
                (f) => {
                    if (frame === target.ident && this.link === link) this.beatIdent = { mode: this.modeNow, moduleId: target.moduleId, address: at, request: frame.hex, answer: toHex(f.payload) };
                    return true;
                },
                (e: unknown) => {
                    const kept = isDs2Error(e) && (e.code === 'GATE_HELD' || e.code === 'NOT_SENT');
                    if (askWho && kept) this.askedWho = false;
                    return askWho || kept ? null : false;
                },
            )
            .then((answered) => {
                if (this.link !== link || answered === null) return;
                if (answered) return this.lineAnswered(true);
                // The beat held the gate for its whole exchange, so its silence is the line's even when an
                // operation began waiting meanwhile (an output's time-out stop, IJ04): dropping it left a
                // pulled cable unsaid until that stop had spent all its attempts.
                this.lineMissed();
                again = !this.snap.lineLost;
            })
            .finally(() => {
                this.beating = false;
                // A miss is asked again at once rather than on the next tick (which a beat still in flight
                // makes skip): a pulled cable is said after two silences, not four ticks.
                if (again && this.link === link && !this.busy && !this.polling) this.beatModule(link);
            });
    }

    /** A beat (or an operation while something is on) went unanswered: enough in a row is the line lost. */
    private lineMissed(): void {
        this.missedBeats++;
        if (this.missedBeats < LINE_LOST_BEATS || this.snap.lineLost) return;
        this.append('error', LINE_LOST_MESSAGE);
        this.lastErrorNow = LINE_LOST_MESSAGE;
        this.lastNotSentNow = null;
        this.update({ lineLost: true, error: LINE_LOST_MESSAGE, errorKind: null, notSent: null });
    }

    /** An IDENT asked twice went unanswered: the line is lost now, so the module is beaten until it speaks and its return is counted. */
    private lineSilent(link: Ds2Link): void {
        if (this.link !== link) return;
        this.missedBeats = Math.max(this.missedBeats, LINE_LOST_BEATS - 1);
        this.lineMissed();
    }

    /** The module answered: the line is up (and back, if it was lost). */
    private lineAnswered(beat = false): void {
        this.missedBeats = 0;
        const unheard = this.stopUnheard === 'waits' && (beat || this.snap.lineLost);
        if (unheard) this.stopUnheard = 'counted';
        if (!this.snap.lineLost) {
            if (unheard) this.update({ lineReturns: this.snap.lineReturns + 1 });
            return;
        }
        this.append('info', 'The module answers its heartbeat again: the line is back.');
        if (this.lastErrorNow === LINE_LOST_MESSAGE) this.clearError();
        this.update({ lineLost: false, lineReturns: this.snap.lineReturns + 1 });
    }

    /** A screen that sends only on a standing car is open: read the speed on the heartbeat (`MOTION_WATCH_BEATS`). */
    private watchingMotion = false;
    private beatsSinceMotion = 0;
    readonly setWatchMotion = (on: boolean): void => {
        if (on && !this.watchingMotion) this.beatsSinceMotion = MOTION_WATCH_BEATS - 1;
        this.watchingMotion = on;
    };

    /**
     * The car's speed for the screen, read by the DME as `measureMotion` reads it, but quietly: one try,
     * not in the comms log, not in the read records (it is the heartbeat's, every few seconds). Which DME
     * answers decides how, as in `measureMotion`: the common IDENT first, when this connection has not asked.
     */
    private async quietMotion(link: Ds2Link): Promise<void> {
        if (!this.fitmentNow.has(DME_ADDRESS) && this.identity.identOk.has(DME_ADDRESS)) await this.identify(link, DME_ADDRESS).catch(() => null);
        if (!this.fitmentNow.has(DME_ADDRESS) || this.link !== link) return;
        if (!isM3(this.fitmentNow)) {
            const st = await this.readDmeState(link);
            if (st && st.speedKmh !== null && this.link === link) this.noteVehicleState({ speedKmh: st.speedKmh, speedCanKmh: null, rpm: st.rpm, voltageV: st.voltageV, at: appNow() }, true);
            return;
        }
        const block = blockBySelection(SPEED_BLOCK);
        if (!block) return;
        const req = liveBlockRequest(SPEED_BLOCK);
        const frame = await link.to(DME).exchange(req.control, req.payload);
        if (this.link !== link || !isPositiveResponse(frame)) return;
        const values: LiveValues = {};
        for (const v of decodeLiveBlock(block, frame)) values[channelId(SPEED_BLOCK, v.symbol)] = v.value;
        const next = vehicleStateFrom(values, appNow(), this.vehicleNow);
        if (next) this.noteVehicleState(next, true);
    }

    /** Something is on at the module in session, or its stop was not answered (the page's arming): beat it even without a keep-alive. */
    private watching = false;
    readonly setWatch = (on: boolean): void => {
        this.watching = on;
    };

    /**
     * The stops of whatever is on, written straight to the open transport, as the page goes away
     * (pagehide): no gate, no measurement, no answer awaited — there is no later in which to await one.
     * Only frames the caller already holds as the release of an output it started (lib/arming), and
     * only to the module in session: a stop is never held back (the owner's rule: always stoppable).
     * Returns how many were handed to the transport.
     */
    readonly lastGasp = (stopHexes: readonly string[]): number => {
        const transport = this.transport;
        const at = this.sessionAddress;
        if (!transport || at === null) return 0;
        let n = 0;
        for (const hex of stopHexes) {
            const bytes = telegramBytes(hex);
            if (!bytes || bytes[0] !== at) continue;
            this.append('tx', `Stop at page leave: ${hex}`);
            void transport.write(bytes).catch(() => {});
            n++;
        }
        return n;
    };

    /**
     * Let the cable go when the page is hidden and the link idle (operator, 2026-10-28). The
     * interface is the device's one claim, and a tab that keeps it while out of sight starves the
     * next one: on the head unit the launcher pauses this app, and TUNER ACW opened beside it then
     * failed claimInterface on a cable this tab was not using. Only an idle link on the car — never
     * while a read is in flight (`busy`) or a recording or a PROBE run is going (`logging`): those
     * the owner left running. Connecting again is on the screen, as always.
     */
    readonly releaseWhileHidden = (): void => {
        if (this.snap.state !== 'connected' || this.modeNow !== 'vehicle') return;
        this.append('info', 'The screen was hidden while the link was idle: the cable is released for other apps.');
        void this.disconnect();
    };

    readonly clearLog = (): void => {
        this.logLines = [];
        this.update({ log: [] });
    };
}

/**
 * Another E46's DME on the practice car: its battery, where its own STATUS_UBATT reads it in the block
 * the practice car answers (practiceDmeBattery), so the battery preflight measures 12.5 V parked and
 * 13.9 V running as it would on such a car.
 */
function practiceBatteryOf(model: PracticeFleet['models'][string], table: SgbdResultsTable, oracle: JobFramesOracle | null): PracticeBattery | null {
    const sends = oracle?.jobs[model.module + ':STATUS_UBATT']?.cases.find((c) => c.args.length === 0 && c.sends.length === 1)?.sends[0];
    const request = sends ? telegramBytes(sends) : null;
    if (!sends || !request || request[2] !== Ds2Control.READ_IO_STATUS) return null;
    const learned = table.practiceLearned?.module === model.module ? table.practiceLearned : undefined;
    const block = request[3];
    const base = learned && block === learned.speedBlock ? Uint8Array.from(learned.payload) : new Uint8Array(model.rpm?.length ?? 32);
    const keep = [
        ...(model.rpm ? Array.from({ length: model.rpm.width }, (_, k) => model.rpm!.offset + k) : []),
        ...(learned && block === learned.speedBlock ? [learned.speedOffset] : []),
    ];
    return learnPracticeBattery(table, 'STATUS_UBATT', sends, base, keep);
}
