/**
 * The car as the session talks to it: Mate's link (`../mate`) carrying DS2 (`ds2Peer.ts`) and the two
 * KWP2000 shapes.
 *
 * Mate keeps time and order, asks a read again, brings the line back, and never gives a late answer to
 * the next request. What is added here is the app's: the one gate that refuses instead of queueing, the
 * send guard, which frame goes once, that a stop goes ahead of everything, and the words (`Ds2Error`) the
 * screens, the records and PROBE read a failure by.
 */
import {
    DS2_DEFAULT_TIMINGS,
    Ds2Address,
    Ds2Control,
    Ds2Error,
    buildDs2Frame,
    classifyEchoMismatch,
    describeStatus,
    isPositiveResponse,
    toHex,
    type Ds2ErrorKind,
    type Ds2Frame,
    type SendGuard,
} from '@tsunagi/ds2-core';
import { KWP_IDLE_MS, KWP_OUT_OF_FRAME, KWP_REGEN_MS, KWP_TIMEOUT_MS, judgeKwp, kwpAddress, kwpAnswerFrame, kwpFraming, type KwpAnswer, type KwpFrame } from '../kwpOnDs2.ts';
import { Link, LinkError, permitWrite, type CablePort, type Judgement, type OwnSteps, type Peer, type Steps } from '../mate/index.ts';
import { fastFraming, type MeasurementLine } from '../sgbd/nativeMeasurement.ts';
import { DS2_LINE, LATENCY_MS, cableError } from './cable.ts';
import { BARE_MARKER, bodyOf, ds2Framing, frameOf, hex, judgeDs2, markerBetween, type Marker } from './ds2Peer.ts';

/** One module on the wire, reached through the link's one gate. */
export interface CarTarget {
    readonly address: number;
    /** One exchange onto the line as it is. */
    exchange(control: number, payload?: Uint8Array, timeoutMs?: number): Promise<Ds2Frame>;
    /** Asked again when the line, not the module, was the trouble. A refusal is an answer. */
    exchangeWithRetry(control: number, payload?: Uint8Array, options?: AskOptions): Promise<Ds2Frame>;
}

export interface AskOptions {
    /** How many times it is asked in all. Three unless given. */
    attempts?: number;
    timeoutMs?: number;
    /** It changes something: it goes out once, whatever `attempts` says. */
    drives?: boolean;
    /**
     * It changes something, and heard twice it is as heard once (a start whose stop is in hand, a fault clear):
     * asked again like a read, but not put on a line nothing came back from.
     */
    acts?: boolean;
    /** A stop: it goes ahead of everything else, and is sent until it is answered. */
    urgent?: boolean;
}

export interface CarLinkOptions {
    /** The markers that can go to an address (`ds2Peer.ts`), most wanted first. None: it is asked as before. */
    markers?: (address: number) => readonly Marker[];
    /** The answer the module there is known to give to the common IDENT: status and data. */
    identity?: (address: number) => Uint8Array | null;
    /** For a test. */
    waits?: Partial<Waits>;
}

/** What the line cost beyond the exchanges themselves, since `resetTally`. */
export interface LineTally {
    /** Rests waited between two modules, and their time. */
    rests: number;
    restMs: number;
    /** Requests with no answer in time, by address: each cost its whole timeout. */
    unheard: Record<number, number>;
    /** The rest each address has now, where it is no longer `REST_MS`. */
    grown: Record<number, number>;
}

interface Waits extends Omit<Steps, 'source'> {
    answerMs: number;
}

/**
 * The waits of the link this one takes over from, measured on the car (`packages/ds2-core/src/link.ts`).
 * A rest between two telegrams to the DME was tried there from 0 to 40 ms and changed nothing, so there is
 * none. Between two modules there is one, and behind the own answer of the others (`PROMPT`): `REST_MS`.
 */
const T = DS2_DEFAULT_TIMINGS;
const WAITS: Waits = {
    answerMs: T.responseTimeoutMs,
    againAfterMs: T.retryDelayMs,
    faultRestMs: T.breakSettleMs,
    faultRounds: T.breakRecoveryRounds,
    settleMs: T.resyncSettleMs,
    quietMs: T.drainQuietMs,
    quietRounds: T.drainMaxRounds,
    resumeMs: T.readRecoverySettleMs,
};
const SOURCE = 'packages/ds2-core/src/link.ts, DS2_DEFAULT_TIMINGS';
const ATTEMPTS = 3;
/**
 * The quiet a request waits for behind an answer (`PROMPT`: behind another module's only). Every module hears every answer on the
 * one line, and takes the next request as a new telegram only after a quiet: on the owner's car (2026-11-28
 * to 12-30, SMG II, KOMBI46R) a PROBE reading the DME and one more module lost 57 to 73 % of its cycles to
 * requests nobody heard, while two requests to the DME or SMG II in a row lost none.
 * The others do not hear one behind their own answer either: a scan there (2026-12-30) asked the cluster, the
 * body module, the airbag and the steering angle sensor for their faults straight behind their IDENT and got
 * nothing, and the same frame was heard 0 times of 16 with no rest and 16 of 16 after 40 ms. BMW's SGBDs leave 25 ms
 * (most) to 100 ms (MSS54). What the app does in between (decoding, the screen) is part of it. Not confirmed
 * on the car that 50 ms is enough: an address that did not hear a request after its rest, and heard the same
 * one sent again, gets twice the rest from then on.
 */
export const REST_MS = 50;
/** The longest an address's rest grows to. */
export const REST_MAX_MS = 200;
/**
 * The modules that hear a request straight behind their own answer: the DME and SMG II, on every drive so far.
 * They are what a recording reads over and over, so a rest here would cost its pace.
 */
export const PROMPT: ReadonlySet<number> = new Set([Ds2Address.DME, 0x32]);
/** No byte for this long after an answer: nothing asked earlier is still being answered. */
const QUIET_MS = 500;
const POLL_MS = 5;

/** `exchange`: nothing is cleared before it or behind it. */
const AS_IT_IS: OwnSteps = { clear: 'after-a-failure', settle: 'never', clearAtEnd: false, source: 'packages/ds2-core/src/link.ts, exchangeInner' };
/** A KWP frame: what the line carried in the quiet before it is not its answer. */
const AFTER_QUIET: OwnSteps = { clear: 'every-try', settle: 'never', clearAtEnd: false, source: 'kwpOnDs2.ts' };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class CarLink {
    private readonly cable: CablePort;
    private readonly waits: Waits;
    private readonly markers: (address: number) => readonly Marker[];
    private readonly identity: (address: number) => Uint8Array | null;
    private readonly peers = new Map<string, Peer>();
    private link: Link | null = null;
    private guard: SendGuard | null = null;
    private held = false;
    private stops = 0;
    /** Ends the reads that are under way when a stop comes. */
    private letGo = new AbortController();
    /** What failed and may still be answered, by address: Mate knows that there is something, this says what. */
    private readonly open = new Map<number, Uint8Array[]>();
    /** Addresses whose identity is not used as a marker right now. */
    private readonly unsure = new Set<number>();
    /** Addresses whose last request did not come back from the line at all: the cable is off, or stands still and carries on later. */
    private readonly unproven = new Set<number>();
    private repeated = false;
    private readonly restOf = new Map<number, number>();
    /** Addresses whose last request came behind another module's answer and was not heard. */
    private readonly missed = new Set<number>();
    /** Who is asked now, whether it came behind an answer that asks for a rest, and whether it was heard. */
    private asked = { address: -1, behind: false, heard: false };
    private readonly unheard = new Map<number, number>();
    /** The link's own counts when the tally began. */
    private restsBefore = { rests: 0, restMs: 0 };

    constructor(cable: CablePort, options: CarLinkOptions = {}) {
        this.cable = cable;
        this.waits = { ...WAITS, ...options.waits };
        this.markers = options.markers ?? (() => []);
        this.identity = options.identity ?? (() => null);
    }

    async connect(): Promise<void> {
        await this.cable.connect().catch((e: unknown) => {
            throw cableError(e);
        });
        const { answerMs: _, ...steps } = this.waits;
        this.open.clear();
        this.unproven.clear();
        this.peers.clear();
        this.restOf.clear();
        this.missed.clear();
        this.asked = { address: -1, behind: false, heard: false };
        this.restsBefore = { rests: 0, restMs: 0 };
        this.link = new Link({
            cable: this.cable,
            baudRate: DS2_LINE.baudRate,
            returnsOwnBytes: true,
            steps: { ...steps, source: SOURCE },
            readTries: ATTEMPTS,
            gate: (peer, body) => {
                // The guard knows DS2 frames. What goes in KWP's shape is cleared by its caller (`clearFor`).
                const reason = peer.framing === ds2Framing ? (this.guard?.(ds2Framing.encode(peer.address, body)) ?? null) : null;
                if (reason !== null) return { refused: reason };
                return peer.name.startsWith('drive') && !isMarker(body) ? 'write' : 'read';
            },
            onEvent: (e) => {
                if (e.kind !== 'repeat') return;
                this.repeated = true;
                if (e.after === 'no-answer') this.notHeard();
            },
        });
    }

    async disconnect(): Promise<void> {
        this.link?.close();
        this.link = null;
        await this.cable.disconnect();
    }

    /** Installs (null: clears) the check every DS2 frame passes right before it is sent, repeats and markers included. */
    setSendGuard(guard: SendGuard | null): void {
        this.guard = guard;
    }

    /** How long the cable may hold a short answer: less while a recording runs. A cable without the setting is left alone. */
    async setLatency(mode: keyof typeof LATENCY_MS): Promise<void> {
        await this.cable.setLatency?.(LATENCY_MS[mode]).catch(() => {});
    }

    /** Hands bytes to the cable and waits for nothing: the page is going away. */
    sendAtPageLeave(bytes: Uint8Array): void {
        void this.cable.send(bytes).catch(() => {});
    }

    // ---- the gate -----------------------------------------------------------

    /**
     * One operation on the line at a time. A second one is told so (`GATE_HELD`) instead of being queued: an
     * operation that comes late may no longer be wanted, and the caller is the one who knows.
     */
    async withGate<T>(work: (line: MeasurementLine) => Promise<T>): Promise<T> {
        if (this.stops > 0) throw gateHeld('A stop is going out');
        if (this.held) throw gateHeld('Another device operation is already in progress');
        this.held = true;
        try {
            return await work(this.line);
        } finally {
            this.held = false;
        }
    }

    get isBusy(): boolean {
        return this.held;
    }

    /**
     * Runs `stop` ahead of everything else: a read under way ends with the exchange that is on the wire, and
     * reads asked for meanwhile are told the gate is held. Inside, what is `urgent` does not wait for the gate.
     */
    async first<T>(stop: () => Promise<T>): Promise<T> {
        this.stops++;
        this.letGo.abort();
        try {
            return await stop();
        } finally {
            if (--this.stops === 0) this.letGo = new AbortController();
        }
    }

    // ---- the rest behind an answer -----------------------------------------

    tally(): LineTally {
        const { rests, restMs } = this.rested();
        return {
            rests: rests - this.restsBefore.rests,
            restMs: Math.round(restMs - this.restsBefore.restMs),
            unheard: Object.fromEntries(this.unheard),
            grown: Object.fromEntries(this.restOf),
        };
    }

    resetTally(): void {
        this.restsBefore = this.rested();
        this.unheard.clear();
    }

    private rested(): { rests: number; restMs: number } {
        const s = this.link?.statistics();
        return { rests: s?.restsBehindAnother ?? 0, restMs: s?.restedBehindAnotherMs ?? 0 };
    }

    private asks(address: number): void {
        this.asked = { address, behind: this.asked.heard && (this.asked.address !== address || !PROMPT.has(address)), heard: false };
    }

    /** Heard now, and not when it came behind an answer: that rest was too short. */
    private heard(address: number): void {
        this.asked.heard = true;
        if (this.missed.delete(address)) this.restOf.set(address, Math.min(REST_MAX_MS, (this.restOf.get(address) ?? REST_MS) * 2));
    }

    /** No answer in time. */
    private notHeard(): void {
        const { address, behind } = this.asked;
        this.unheard.set(address, (this.unheard.get(address) ?? 0) + 1);
        if (behind) this.missed.add(address);
        // It left the line quiet for that long: the next try does not come behind an answer.
        this.asked.behind = false;
    }

    // ---- DS2 ----------------------------------------------------------------

    to(address: number): CarTarget {
        if (!Number.isInteger(address) || address < 0 || address > 0xff) throw new RangeError(`DS2 address out of range: ${address}`);
        return {
            address,
            exchange: (control, payload = new Uint8Array(0), timeoutMs) => {
                // A heartbeat goes as it is, whatever is still open: nobody reads its answer.
                const beat = control === Ds2Control.KEEP_ALIVE || control === Ds2Control.IDENT;
                return this.withGate(() => this.ask(address, bodyOf(control, payload), { tries: 1, steps: AS_IT_IS, timeoutMs, marked: !beat }));
            },
            exchangeWithRetry: (control, payload = new Uint8Array(0), { attempts = ATTEMPTS, timeoutMs, drives, acts, urgent } = {}) => {
                const body = bodyOf(control, payload);
                if (urgent) return this.stop(address, body, attempts, timeoutMs);
                // An IDENT is told from other answers by what it says.
                return this.withGate(() => this.ask(address, body, { tries: drives ? 1 : attempts, drives, acts, timeoutMs, marked: control !== Ds2Control.IDENT }));
            },
        };
    }

    /** A refusal is a fact about the module, so it is reported with its number and never asked again. */
    assertPositive(frame: Ds2Frame, what: string): Ds2Frame {
        if (isPositiveResponse(frame)) return frame;
        const status = frame.controlOrStatus;
        const description = describeStatus(status);
        throw new Ds2Error('NEGATIVE_RESPONSE', `${what} rejected by the ECU: ${description} (status 0x${status.toString(16).padStart(2, '0')})`, {
            kind: 'refused',
            detail: { status, what, description },
        });
    }

    private async ask(address: number, body: Uint8Array, how: { tries: number; steps?: OwnSteps; timeoutMs?: number; drives?: boolean; acts?: boolean; marked: boolean }): Promise<Ds2Frame> {
        const link = this.connected();
        const { tries, steps, drives = false, acts = false, timeoutMs: answerMs } = how;
        const marked = how.marked && this.usable(address).length > 0;
        const peer = this.ds2(address, marked, drives);
        const { signal } = this.letGo;
        const once = async () => {
            if (marked && (acts || tries === 1) && this.unproven.has(address)) await this.signOfLife(address, tries, answerMs);
            if (marked) await this.untilTold(address, body, tries, answerMs, () => signal.aborted);
            this.repeated = false;
            this.asks(address);
            const sent = drives ? link.write(peer, body, permitWrite(peer, body, FOR_ITS_TURN_MS), { answerMs, signal }) : link.read(peer, body, { tries, answerMs, steps, signal });
            return this.keepBooks(link, peer, body, sent);
        };
        const before = link.statistics().thrownAway;
        try {
            return frameOf(address, await once());
        } catch (e) {
            if (!(e instanceof LinkError)) throw e;
            // The module talks, but the identity it is known by did not come: it was busy and did not hear the
            // question, or it answers it differently now. The line decides instead (`untilTold`).
            if (marked && e.outcome === 'not-sent' && (e.code === 'no-answer' || e.code === 'line-disturbed') && link.statistics().thrownAway > before && !signal.aborted) {
                this.unsure.add(address);
                try {
                    return frameOf(address, await once().catch((again: unknown) => this.explain(again, peer, body)));
                } finally {
                    this.unsure.delete(address);
                }
            }
            return this.explain(e, peer, body);
        }
    }

    /**
     * A stop. It goes out at once, and again when nothing answers. While an earlier answer may still come,
     * what answers it could be that one, so it is sent again behind a marker, and that answer is the one that
     * counts.
     */
    private async stop(address: number, body: Uint8Array, attempts: number, answerMs?: number): Promise<Ds2Frame> {
        const link = this.connected();
        const marked = body[0] !== Ds2Control.IDENT && this.usable(address).length > 0;
        const peer = this.ds2(address, marked, true);
        const permit = () => permitWrite(peer, body, FOR_ITS_TURN_MS);
        const send = async () => {
            this.asks(address);
            const sent = await link.writeAtOnce(peer, body, permit(), { answerMs, ...(marked ? { again: permit() } : {}) });
            if (sent.kind === 'answered') return { sure: frameOf(address, await this.keepBooks(link, peer, body, Promise.resolve(sent.body))), reply: null };
            this.note(link, peer, body);
            if (!sent.reply) {
                this.unproven.add(address);
                this.notHeard();
            }
            last = this.cable.fault
                ? new Ds2Error('READ_FAILED', `${sent.message} (${this.cable.fault.name})`, { kind: 'electrical', detail: { errorName: this.cable.fault.name } })
                : new Ds2Error('READ_TIMEOUT', sent.message, { kind: 'timeout' });
            return { sure: null, reply: sent.reply };
        };
        let last: unknown;
        try {
            for (let attempt = 1; attempt <= attempts; attempt++) {
                try {
                    const { sure, reply } = await send();
                    if (sure) return sure;
                    // The marker behind it was not answered either, or not in a way that tells: it is no help now.
                    this.unsure.add(address);
                    if (reply && !marked) return frameOf(address, reply);
                    if (reply) {
                        // The module talks and the stop has gone out. Once the line is quiet, one more is certain.
                        await this.untilTold(address, body, 1, answerMs, () => false);
                        const again = await send();
                        if (again.sure) return again.sure;
                    }
                } catch (e) {
                    last = await this.explain(e, peer, body).catch((x: unknown) => x);
                    if (last instanceof Ds2Error && last.code === 'NOT_SENT') throw last;
                }
                if (attempt < attempts) await sleep((this.cable.fault ? this.waits.faultRestMs : this.waits.againAfterMs) * attempt);
            }
        } finally {
            this.unsure.delete(address);
        }
        throw last;
    }

    // ---- what may still come ------------------------------------------------

    /** Whether an earlier question to this address may still be answered (and a marker can tell). */
    owes(address: number): boolean {
        return (this.open.has(address) || this.unproven.has(address)) && this.usable(address).length > 0;
    }

    /** The markers the send guard lets go to this address now. */
    private usable(address: number): readonly Marker[] {
        return this.markers(address).filter((m) => !this.guard?.(buildDs2Frame(address, m.body[0])));
    }

    private known(address: number): readonly Marker[] {
        return this.usable(address).filter((m) => m.kind !== 'ident' || !this.unsure.has(address));
    }

    private async keepBooks(link: Link, peer: Peer, body: Uint8Array, sent: Promise<Uint8Array>): Promise<Uint8Array> {
        try {
            const answer = await sent;
            this.unproven.delete(peer.address);
            this.heard(peer.address);
            if (this.repeated || link.openRequests(peer) === 0) this.note(link, peer, body);
            return answer;
        } catch (e) {
            this.note(link, peer, body);
            if (e instanceof LinkError && e.code === 'no-answer' && e.outcome !== 'not-sent') this.notHeard();
            if (e instanceof LinkError && e.code === 'not-returned' && e.returned === 'nothing') this.unproven.add(peer.address);
            else if (e instanceof LinkError && e.reply) this.unproven.delete(peer.address);
            // What a module says when it refuses is an answer; the caller reads it.
            if (e instanceof LinkError && e.code === 'declined' && e.reply) return e.reply;
            throw e;
        }
    }

    private note(link: Link, peer: Peer, body: Uint8Array): void {
        if (link.openRequests(peer) === 0) return void this.open.delete(peer.address);
        const open = this.open.get(peer.address) ?? [];
        if (!open.some((b) => hex(b) === hex(body))) open.push(body);
        this.open.set(peer.address, open);
    }

    /**
     * Where no marker can be told from everything that is open, the line decides: the module is asked for a
     * sign of life, and then nothing may come for a while. After that nothing earlier is taken as open.
     */
    private async untilTold(address: number, next: Uint8Array, tries: number, answerMs: number | undefined, givesWay: () => boolean): Promise<void> {
        const link = this.connected();
        const open = this.open.get(address);
        const sign = this.usable(address)[0];
        const peer = this.ds2(address, false, false);
        if (!open || link.openRequests(peer) === 0 || !sign || markerBetween(this.known(address), open, next)) return;
        await this.signOfLife(address, tries, answerMs);
        for (let last = Date.now(); Date.now() - last < QUIET_MS; ) {
            if (givesWay()) throw gateHeld('A stop is going out');
            await sleep(POLL_MS);
            if (this.cable.queued > 0) {
                this.cable.discard();
                last = Date.now();
            }
        }
        link.forgetOpen(peer);
        this.open.delete(address);
    }

    /**
     * Any answer from the module. What goes once, or changes something, goes behind it when the request before did not even come back
     * from the line: a line that only stands still carries it to the module all the same, and the app would
     * have said that it failed. Mate asks its marker first as well, but out of the command's own wait: with a
     * late marker the command goes out with no time left for its answer.
     */
    private async signOfLife(address: number, tries: number, answerMs: number | undefined): Promise<void> {
        const sign = this.usable(address)[0];
        const peer = this.ds2(address, false, false);
        try {
            await this.connected().read({ ...peer, judge: () => 'answer' }, sign.body, { tries, answerMs, signal: this.stops > 0 ? undefined : this.letGo.signal });
        } catch (e) {
            await this.explain(e, peer, sign.body);
        }
        this.unproven.delete(address);
    }

    private ds2(address: number, marked: boolean, drives: boolean): Peer {
        const name = `${drives ? 'drive ' : ''}0x${address.toString(16).padStart(2, '0')}`;
        return this.peer(`${name} ${marked}`, () => {
            const rest = () => this.restOf.get(address) ?? REST_MS;
            const peer: Peer = {
                name,
                address,
                framing: ds2Framing,
                timing: {
                    answerMs: this.waits.answerMs,
                    get restMs() {
                        return PROMPT.has(address) ? 0 : rest();
                    },
                    get restBehindAnotherMs() {
                        return rest();
                    },
                },
                judge: (sent, reply): Judgement => {
                    const identity = this.identity(address);
                    return judgeDs2(sent, reply.body, this.othersOpen(peer), identity && hex(identity));
                },
                ...(marked ? { marker: (bodies: readonly Uint8Array[]) => markerBetween(this.known(address), bodies.slice(0, -1), bodies.at(-1)!)?.body ?? null } : {}),
            };
            return peer;
        });
    }

    private othersOpen(peer: Peer): boolean {
        return (this.link?.openRequests(peer) ?? 0) > 0;
    }

    private peer(key: string, make: () => Peer): Peer {
        let peer = this.peers.get(key);
        if (!peer) this.peers.set(key, (peer = make()));
        return peer;
    }

    // ---- the KWP2000 shapes -------------------------------------------------

    /**
     * One KWP-on-DS2 frame, sent once. The line is given its quiet first, and the module its rest after.
     * `urgent` is a stop's: it goes ahead of everything, after that same quiet.
     */
    async kwp(frame: KwpFrame, { timeoutMs = KWP_TIMEOUT_MS, urgent = false }: { timeoutMs?: number; urgent?: boolean } = {}): Promise<KwpAnswer> {
        if (!urgent) return this.withGate((line) => line.kwp(frame, timeoutMs));
        const link = this.connected();
        const peer = this.kwpPeer(frame.target, true);
        const sent = await link.writeAtOnce(peer, frame.data, permitWrite(peer, frame.data, FOR_ITS_TURN_MS), { answerMs: timeoutMs }).catch((e: unknown) => this.explain(e, peer, frame.data));
        const data = sent.kind === 'answered' ? sent.body : sent.reply;
        if (!data) throw new Ds2Error('READ_TIMEOUT', sent.kind === 'left' ? sent.message : 'no answer', { kind: 'timeout' });
        return this.kwpAnswer(frame.target, data);
    }

    private readonly line: MeasurementLine = {
        kwp: async (frame, timeoutMs = KWP_TIMEOUT_MS) => {
            await sleep(KWP_IDLE_MS);
            return this.kwpAnswer(frame.target, await this.askOnce(this.kwpPeer(frame.target, false), frame.data, timeoutMs));
        },
        fast: (target, service, timeoutMs) => {
            const peer = this.peer(`fast ${target}`, () => ({
                name: `0x${target.toString(16)}`,
                address: target,
                framing: fastFraming,
                timing: { answerMs: this.waits.answerMs, restMs: 0 },
                judge: () => 'answer',
            }));
            return this.askOnce(peer, service, timeoutMs);
        },
    };

    private async askOnce(peer: Peer, body: Uint8Array, answerMs: number): Promise<Uint8Array> {
        try {
            this.asks(peer.address);
            const answer = await this.connected().read(peer, body, { tries: 1, steps: AFTER_QUIET, answerMs, signal: this.letGo.signal });
            this.asked.heard = true;
            return answer;
        } catch (e) {
            if (e instanceof LinkError && e.code === 'declined' && e.reply) return e.reply;
            return this.explain(e, peer, body);
        }
    }

    private async kwpAnswer(target: number, data: Uint8Array): Promise<KwpAnswer> {
        const bytes = kwpAnswerFrame(target, data);
        // The SGBD's next request waits this long after an answer.
        await sleep(KWP_REGEN_MS);
        if (data[0] === 0x7f) {
            const [, service, code] = data;
            throw new Ds2Error('NEGATIVE_RESPONSE', `The module refused service 0x${(service ?? 0).toString(16)} (code 0x${(code ?? 0).toString(16)}): ${toHex(bytes)}`, {
                kind: 'refused',
                detail: { got: toHex(bytes), service: service ?? null, code: code ?? null },
            });
        }
        return { data, bytes };
    }

    private kwpPeer(target: number, stop: boolean): Peer {
        return this.peer(`kwp ${target} ${stop}`, () => {
            const peer: Peer = {
                name: `${stop ? 'drive ' : ''}0x${target.toString(16)} (KWP)`,
                address: kwpAddress(target),
                framing: kwpFraming,
                timing: { answerMs: KWP_TIMEOUT_MS, restMs: stop ? KWP_IDLE_MS : 0 },
                judge: (sent, reply) => judgeKwp(sent, reply.body, this.othersOpen(peer)),
            };
            return peer;
        });
    }

    // ---- the app's words ----------------------------------------------------

    private connected(): Link {
        if (!this.link) throw new Ds2Error('PORT_NOT_OPEN', 'The cable is not open', { kind: 'protocol' });
        return this.link;
    }

    /** Mate's failure in the words the app has for it. Never returns. */
    private async explain(e: unknown, peer: Peer, body: Uint8Array): Promise<never> {
        if (!(e instanceof LinkError)) throw e;
        const sent = peer.framing.encode(peer.address, body);
        const got = e.received ?? new Uint8Array(0);
        const error = (code: Ds2Error['code'], kind: Ds2ErrorKind, message: string, detail: Record<string, unknown> = {}) => new Ds2Error(code, message, { kind, detail, cause: e });
        const fault = e.cause instanceof Error && e.cause.cause instanceof Error ? e.cause.cause.name : e.cause instanceof Error ? e.cause.name : null;
        switch (e.code) {
            case 'gate-closed':
            case 'no-permit':
                throw error('NOT_SENT', 'refused', `Not sent (${toHex(sent)}): ${e.message}`, { frame: toHex(sent), reason: e.message });
            case 'cancelled':
                throw gateHeld('A stop is going out');
            case 'closed':
                throw error('PORT_NOT_OPEN', 'protocol', e.message);
            case 'no-answer':
            case 'cut-short':
                throw error('READ_TIMEOUT', 'timeout', `${e.message} (sent ${toHex(sent)}${got.length ? `, got ${toHex(got)}` : ''})`, { received: got.length });
            case 'not-returned': {
                if (e.returned !== 'other') throw error('READ_TIMEOUT', 'timeout', e.message, { received: got.length });
                const analysis = classifyEchoMismatch(sent, got, peer.address & 0xff);
                throw error('ECHO_MISMATCH', analysis.kind, `Unexpected K-line echo (sent ${toHex(sent)}, got ${toHex(got)}) — ${analysis.verdict}`, {
                    analysis, sent: toHex(sent), got: toHex(got), latchedError: this.cable.fault?.name ?? null, stillBuffered: this.cable.queued,
                });
            }
            case 'broken-answer': {
                const detail = { got: toHex(got) };
                const message = `${e.message}: ${toHex(got)}`;
                const foreign = peer.framing === ds2Framing ? got[0] !== peer.address : e.message.includes(KWP_OUT_OF_FRAME);
                if (foreign) throw error('ADDRESS_MISMATCH', 'desync', message, detail);
                if (peer.framing === ds2Framing && got.length === 2) throw error('FRAME_LENGTH_INVALID', 'desync', message, detail);
                throw error('CHECKSUM_MISMATCH', peer.framing === ds2Framing ? 'protocol' : 'desync', message, detail);
            }
            case 'declined':
                throw error('NEGATIVE_RESPONSE', 'refused', e.message);
            // Earlier answers took the whole time of this one: for the caller it had no answer.
            case 'line-disturbed':
                if (!this.cable.fault && fault === null) throw error('READ_TIMEOUT', 'timeout', e.message);
                throw error('READ_FAILED', 'electrical', `${e.message} (${this.cable.fault?.name ?? fault})`, { errorName: this.cable.fault?.name ?? fault });
            case 'lost': {
                const own = cableError(e.cause);
                throw own instanceof Ds2Error ? own : error('READ_FAILED', 'electrical', `${e.message} (${fault})`, { errorName: fault });
            }
        }
    }
}

/** How long a permit holds: until the request has had its turn behind what is on the wire and a marker. */
const FOR_ITS_TURN_MS = 60_000;

const isMarker = (body: Uint8Array): boolean => body.length === 1 && (body[0] === Ds2Control.IDENT || body[0] === BARE_MARKER.body[0]);

function gateHeld(message: string): Ds2Error {
    return new Ds2Error('GATE_HELD', message, { kind: 'protocol' });
}
