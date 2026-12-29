/**
 * The car as the session talks to it: Mate's link (`../mate`) carrying the telegrams of `../ds2-next`.
 *
 * The two copies do the work: Mate keeps time and order, repeats reads and brings the line back;
 * ds2-next frames a message and says whether an answer belongs to a request. What is added here is the
 * app's own: which module's rules hold at which address, how long each is given, the send guard, and the
 * words (`Ds2Error`) the screens, the records and PROBE read a failure by.
 */
import {
    Ds2Control,
    Ds2Error,
    classifyEchoMismatch,
    describeStatus,
    toHex,
    type Ds2ErrorKind,
    type Ds2Frame,
} from '@tsunagi/ds2-core';
import { MSS54_TIMING, SMG2_TIMING, ds2Framing, ds2Peer, dscMk60Peer, kombi46Peer, kombi46rPeer, kwpFraming, mss54Peer, smg2Peer } from '../ds2-next/index.ts';
import { bodyOf, buildDs2Frame, frameFrom, isPositiveResponse } from '../ds2Frame.ts';
import { KWP_FORMAT, KWP_IDLE_MS, KWP_REGEN_MS, KWP_TESTER, KWP_TIMEOUT_MS, type KwpAnswer, type KwpFrame } from '../kwpOnDs2.ts';
import { Link, LinkError, type CableObserver, type CablePort, type Framing, type Judgement, type Peer, type Timing } from '../mate/index.ts';
import { DS2_LINE, cableError, type CableTransport } from './cable.ts';

/** One module on the wire, reached through the link's one gate. */
export interface Ds2Target {
    readonly address: number;
    /** Asked once. */
    exchange(control: number, payload?: Uint8Array, timeoutMs?: number): Promise<Ds2Frame>;
    /** Asked again when the line, not the module, was the trouble. A refusal is an answer. */
    exchangeWithRetry(control: number, payload?: Uint8Array, options?: RetryOptions): Promise<Ds2Frame>;
}

export interface RetryOptions {
    /** How many times it is asked in all. Three unless given. */
    attempts?: number;
    timeoutMs?: number;
}

/** Null to send the whole frame, else why not. Sees the bytes and nothing else, so it is a backstop. */
export type SendGuard = (frame: Uint8Array) => string | null;

/** What an operation that holds the gate may ask. */
export interface HeldLine {
    kwp(frame: KwpFrame, timeoutMs?: number): Promise<KwpAnswer>;
    /** One BMW-FAST exchange, by the service and its answer. PRACTICE only: no car is connected that way here. */
    fast(target: number, service: Uint8Array, timeoutMs: number): Promise<Uint8Array>;
}

export interface CarLinkOptions {
    /** Which module is known to be at an address, by its id in the ECU data; null while it is not known. */
    moduleAt?: (address: number) => string | null;
    /** The simulated car answers at once and needs no rest. */
    practice?: boolean;
    /** How long an answer is waited for in all. */
    waitMs?: number;
}

const WAIT_MS = 2000;
const ATTEMPTS = 3;

/** What most modules' SGBDs set. The link listens on until `waitMs` before it takes a module for silent. */
const ANSWER_MS = 500;
/** Twice the longest documented one, because the browser and the cable can hold bytes back too. */
const BETWEEN_BYTES_MS = 100;
/** Two modules (SHD, SPM) each missed a request that followed another module's answer at once. */
const REST_MS = 25;
/** Where the module's own SGBD rests longer. */
const LONGER_REST_MS: Readonly<Record<string, number>> = {
    bms43ds0: 100, bms46ds0: 100, bms46ds1: 100, ms420ds0: 100, ms430ds0: 100,
    ueb2: 70, dsc_e46: 45, ascmk20: 45, gr2: 40,
};
const MK60 = 0x29;

export class CarLink {
    private readonly transport: CableTransport;
    private readonly tap: Tap;
    private readonly practice: boolean;
    private readonly waitMs: number;
    private readonly moduleAt: (address: number) => string | null;
    private readonly peers = new Map<string, Peer>();
    private link: Link | null = null;
    private held = false;
    private sendGuard: SendGuard | null = null;

    constructor(transport: CableTransport, options: CarLinkOptions = {}) {
        this.transport = transport;
        this.tap = new Tap(transport.cable);
        this.practice = options.practice ?? false;
        this.waitMs = options.waitMs ?? WAIT_MS;
        this.moduleAt = options.moduleAt ?? (() => null);
    }

    async connect(): Promise<void> {
        await this.transport.open();
        const { transport, practice } = this;
        this.peers.clear();
        this.link = new Link({
            cable: this.tap,
            wire: {
                line: DS2_LINE,
                returnsOwnBytes: true,
                get deliveryMs() {
                    return practice ? 0 : transport.deliveryMs;
                },
            },
            gate: (peer, body) => {
                // The guard knows DS2 frames. What goes in KWP's shape is cleared by its caller (`clearFor`).
                const reason = peer.framing === ds2Framing ? (this.sendGuard?.(ds2Framing.encode(peer.address, body)) ?? null) : null;
                return reason === null ? 'read' : { refused: reason };
            },
            readTries: ATTEMPTS,
        });
    }

    async disconnect(): Promise<void> {
        this.link?.close();
        this.link = null;
        await this.transport.close();
    }

    /** Installs (null: clears) the check every DS2 frame passes right before it is sent, repeats included. */
    setSendGuard(guard: SendGuard | null): void {
        this.sendGuard = guard;
    }

    /**
     * One operation on the line at a time. A second one is told so (`GATE_HELD`) instead of being queued: an
     * operation that comes late may no longer be wanted, and the caller is the one who knows.
     */
    async withGate<T>(work: (line: HeldLine) => Promise<T>): Promise<T> {
        if (this.held) throw new Ds2Error('GATE_HELD', 'Another device operation is already in progress', { kind: 'protocol' });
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

    to(address: number): Ds2Target {
        if (!Number.isInteger(address) || address < 0 || address > 0xff) throw new RangeError(`DS2 address out of range: ${address}`);
        const ask = (control: number, payload: Uint8Array | undefined, tries: number, timeoutMs: number | undefined) =>
            this.withGate(() => this.ds2(address, control, payload ?? new Uint8Array(0), tries, timeoutMs));
        return {
            address,
            exchange: (control, payload, timeoutMs) => ask(control, payload, 1, timeoutMs),
            exchangeWithRetry: (control, payload, { attempts = ATTEMPTS, timeoutMs } = {}) => ask(control, payload, attempts, timeoutMs),
        };
    }

    /** Tester present to `address`, when nothing else is on the line. Whether it was taken; never throws. */
    async keepAlive(address: number): Promise<boolean> {
        if (!this.link || this.held) return false;
        return this.to(address).exchange(Ds2Control.KEEP_ALIVE).then(isPositiveResponse, () => false);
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

    private readonly line: HeldLine = {
        kwp: async (frame, timeoutMs = KWP_TIMEOUT_MS) => {
            const peer = this.peer(`kwp ${frame.target}`, () => this.kwpPeer(frame.target));
            const { body, declined } = await this.ask(peer, frame.data, 1, timeoutMs);
            const bytes = Uint8Array.from([KWP_FORMAT, KWP_TESTER, frame.target, body.length, ...body]);
            const whole = Uint8Array.from([...bytes, bytes.reduce((x, b) => x ^ b, 0)]);
            // The next request may go to another module, whose own rest does not know of this one's.
            if (!this.practice) await new Promise((r) => setTimeout(r, KWP_REGEN_MS));
            if (declined) {
                const [, service = 0, code = 0] = body;
                throw new Ds2Error('NEGATIVE_RESPONSE', `The module refused service 0x${service.toString(16)} (code 0x${code.toString(16)}): ${toHex(whole)}`, {
                    kind: 'refused',
                    detail: { got: toHex(whole), service, code },
                });
            }
            return { data: body, bytes: whole };
        },
        fast: async (target, service, timeoutMs) => {
            if (!this.practice) throw new Error('BMW-FAST goes to the practice car only');
            const peer = this.peer(`fast ${target}`, () => servicePeer(target, fastFraming, this.timing(timeoutMs, 0)));
            return (await this.ask(peer, service, 1, timeoutMs)).body;
        },
    };

    private async ds2(address: number, control: number, payload: Uint8Array, tries: number, timeoutMs: number | undefined): Promise<Ds2Frame> {
        buildDs2Frame(address, control, payload); // Too long is the caller's mistake, said before anything waits.
        const moduleId = this.moduleAt(address);
        const peer = this.peer(`${address} ${moduleId}`, () => this.ds2Peer(address, moduleId));
        // What is asked for is the whole wait; the link counts the late part (`lateMs`) apart.
        const answerMs = timeoutMs === undefined ? undefined : Math.max(1, timeoutMs - (peer.timing.lateMs ?? 0));
        return frameFrom(address, (await this.ask(peer, bodyOf(control, payload), tries, answerMs)).body);
    }

    private peer(key: string, make: () => Peer): Peer {
        let peer = this.peers.get(key);
        if (!peer) this.peers.set(key, (peer = make()));
        return peer;
    }

    /** Sends one body; a refusal comes back like an answer. Every other failure is a `Ds2Error`. */
    private async ask(peer: Peer, body: Uint8Array, tries: number, answerMs?: number): Promise<{ body: Uint8Array; declined: boolean }> {
        if (!this.link) throw new Ds2Error('PORT_NOT_OPEN', 'The cable is not open', { kind: 'protocol' });
        try {
            return { body: await this.link.read(peer, body, { tries, answerMs }), declined: false };
        } catch (e) {
            if (!(e instanceof LinkError)) throw e;
            if (e.code === 'declined' && e.reply) return { body: e.reply, declined: true };
            throw this.explain(e, peer, body);
        }
    }

    private ds2Peer(address: number, moduleId: string | null): Peer {
        const { waitMs } = this;
        const at = `${moduleId} at 0x${address.toString(16).padStart(2, '0')}`;
        switch (at) {
            // Their logins are the SGBD jobs' own telegrams, where a job needs one (`login: false`).
            case 'mss54 at 0x12': return mss54Peer({ login: false, timing: this.timing(waitMs, MSS54_TIMING.restMs, MSS54_TIMING.shownRest) });
            case 'smg2 at 0x32': return smg2Peer({ login: false, timing: this.timing(waitMs, SMG2_TIMING.restMs, SMG2_TIMING.shownRest) });
            case 'kombi46 at 0x80': return kombi46Peer({ timing: this.timing(waitMs, REST_MS) });
            case 'kombi46r at 0x80': return kombi46rPeer({ timing: this.timing(waitMs, REST_MS) });
            default: return ds2Peer({ name: moduleId ? at : at.replace('null at ', ''), address, timing: this.timing(waitMs, LONGER_REST_MS[moduleId ?? ''] ?? REST_MS) });
        }
    }

    private kwpPeer(target: number): Peer {
        // The quiet before a request is the app's own finding (`KWP_IDLE_MS`), longer than the documented rest.
        const timing: Timing = { ...this.timing(KWP_TIMEOUT_MS, KWP_IDLE_MS), afterOthersMs: this.practice ? 0 : KWP_IDLE_MS, answerMs: KWP_TIMEOUT_MS, lateMs: 0, restFloorMs: undefined };
        return target === MK60 ? dscMk60Peer({ timing }) : servicePeer(target, kwpFraming, timing);
    }

    private timing(waitMs: number, restMs: number, shownRest?: Timing['shownRest']): Timing {
        if (this.practice) return { answerMs: waitMs, lateMs: 0, betweenBytesMs: BETWEEN_BYTES_MS, restMs: 0 };
        const answerMs = Math.min(ANSWER_MS, waitMs);
        return {
            answerMs,
            lateMs: waitMs - answerMs,
            betweenBytesMs: BETWEEN_BYTES_MS,
            betweenBytesCeilingMs: 4 * BETWEEN_BYTES_MS,
            restMs,
            // On record: MSS54 and SMG II answer with their short rest also when another module spoke last.
            ...(shownRest ? { shownRest, afterOthersMs: shownRest.ms } : { restFloorMs: 0, afterOthersMs: Math.min(restMs, REST_MS) }),
        };
    }

    /** Mate's failure in the words the app has for it. */
    private explain(e: LinkError, peer: Peer, body: Uint8Array): Ds2Error {
        const sent = peer.framing.encode(peer.address, body);
        const got = this.tap.received;
        const error = (code: Ds2Error['code'], kind: Ds2ErrorKind, message: string, detail: Record<string, unknown> = {}) =>
            new Ds2Error(code, message, { kind, detail, cause: e });
        const silent = (expected: number, received: number) =>
            error('READ_TIMEOUT', 'timeout', `${e.message} (${toHex(sent)}; received ${received} of ${expected} byte(s))`, { expected, received });
        switch (e.code) {
            case 'gate-closed':
                return error('NOT_SENT', 'refused', `Not sent (${toHex(sent)}): ${e.message}`, { frame: toHex(sent), reason: e.message });
            case 'no-answer':
            case 'cut-short': {
                const answer = got.subarray(sent.length);
                const step = peer.framing.examine(answer);
                return silent(step.kind === 'more' ? step.total : answer.length, answer.length);
            }
            case 'not-returned': {
                if (got.length < sent.length) return silent(sent.length, got.length);
                const echo = got.slice(0, sent.length);
                const analysis = classifyEchoMismatch(sent, echo, peer.address);
                return error('ECHO_MISMATCH', analysis.kind, `Unexpected K-line echo (sent ${toHex(sent)}, got ${toHex(echo)}) — ${analysis.verdict}`, {
                    analysis, sent: toHex(sent), got: toHex(echo),
                });
            }
            case 'broken-answer': {
                const answer = got.subarray(sent.length);
                const detail = { got: toHex(answer) };
                const step = peer.framing.examine(answer);
                if (peer.isOwn ? !peer.isOwn(answer) : step.kind === 'frame' && step.frame.address !== peer.address) {
                    return error('ADDRESS_MISMATCH', 'desync', `An answer of something else than ${peer.name}: ${toHex(answer)}`, detail);
                }
                if (step.kind === 'broken' && peer.framing === ds2Framing && answer[1] < 4) {
                    return error('FRAME_LENGTH_INVALID', 'desync', `${e.message}: ${toHex(answer)}`, detail);
                }
                if (step.kind === 'broken') return error('CHECKSUM_MISMATCH', peer.framing === ds2Framing ? 'protocol' : 'desync', `${e.message}: ${toHex(answer)}`, detail);
                return error('FRAME_LENGTH_INVALID', 'desync', `${e.message}: ${toHex(answer)}`, detail);
            }
            case 'line-disturbed':
                return error('READ_FAILED', 'electrical', e.message, { errorName: this.tap.fault?.name ?? null });
            case 'closed':
                return error('PORT_NOT_OPEN', 'protocol', e.message);
            default:
                return cableError(e.cause) ?? error('READ_FAILED', 'electrical', e.message);
        }
    }
}

/** A module spoken to in KWP2000's services that ds2-next has no part for. */
function servicePeer(address: number, framing: Framing, timing: Timing): Peer {
    const YES = 0x40;
    const NO = 0x7f;
    return {
        name: `0x${address.toString(16)}`,
        address,
        framing,
        timing,
        judge: (sent, reply): Judgement => {
            if (reply.address !== address) return 'unrelated';
            if (reply.body[0] === NO) return 'declined';
            return reply.body[0] === sent[0] + YES ? 'answer' : 'unrelated';
        },
    };
}

/** BMW-FAST: the length in the first byte, and a sum instead of an XOR at the end. */
export const fastFraming: Framing = {
    encode(address, body) {
        const head = [0x80 + body.length, address, KWP_TESTER, ...body];
        return Uint8Array.from([...head, sum(head)]);
    },
    examine(bytes) {
        if (bytes.length === 0) return { kind: 'more', total: 1 };
        const length = bytes[0] & 0x3f;
        if ((bytes[0] & 0xc0) !== 0x80 || length === 0) return { kind: 'broken', reason: 'a message cannot begin like this' };
        const total = 3 + length + 1;
        if (bytes.length < total) return { kind: 'more', total };
        const whole = bytes.subarray(0, total);
        if (sum(whole.subarray(0, -1)) !== whole[total - 1]) return { kind: 'broken', reason: 'the check does not come out' };
        return { kind: 'frame', total, frame: { address: whole[2], body: whole.slice(3, -1) } };
    },
};
const sum = (bytes: ArrayLike<number>) => Array.from(bytes).reduce((a, b) => a + b, 0) & 0xff;

/**
 * The cable, remembering what came back since the last send. Mate says what went wrong; the bytes are what a
 * failure report and the screen show about it.
 */
class Tap implements CablePort {
    received: Uint8Array = new Uint8Array(0);
    private readonly cable: CablePort;

    constructor(cable: CablePort) {
        this.cable = cable;
    }

    get kind() { return this.cable.kind; }
    get queued() { return this.cable.queued; }
    get fault() { return this.cable.fault; }
    get keepsLineOnBaudChange() { return this.cable.keepsLineOnBaudChange; }
    connect() { return this.cable.connect(); }
    disconnect() { return this.cable.disconnect(); }
    discard() { this.cable.discard(); }
    resume(quietMs?: number) { return this.cable.resume(quietMs); }
    changeBaudRate(baudRate: number) { return this.cable.changeBaudRate(baudRate); }
    observe(observer: CableObserver | null) { this.cable.observe(observer); }

    send(bytes: Uint8Array) {
        this.received = new Uint8Array(0);
        return this.cable.send(bytes);
    }

    async take(count: number, timeoutMs: number) {
        const got = await this.cable.take(count, timeoutMs);
        this.received = Uint8Array.from([...this.received, ...got]);
        return got;
    }
}
