import {
    Ds2Control,
    Ds2Error,
    Ds2Link,
    Ds2Status,
    DS2_MIN_FRAME_LENGTH,
    buildDs2Frame,
    isDs2Error,
    parseDs2Frame,
    type Ds2ByteTransport,
    type Ds2Frame,
    type Ds2LinkOptions,
    type Ds2Target,
    type RetryOptions,
    type SendGuard,
} from '@tsunagi/ds2-core';

/**
 * A `Ds2Link` that never takes a late answer for the answer to the next request.
 *
 * A DS2 answer names its module and nothing else: not the block, not the address, not the job. So a
 * request that was given up on and answered afterwards hands its bytes to whatever is asked next, and
 * they decode. On a simulated DME that answers in order, one answer 2.2 s late or later did that in a
 * recording and in PROBE (one answer behind from there on).
 *
 * After a failure, and only then, the link asks something whose answer cannot be mistaken (a marker)
 * before it asks that module anything else, and drops every answer that comes before the marker's.
 * When every answer comes, the frames and their timing are those of `Ds2Link`.
 *
 * Which marker goes to which address is the session's to know (`markers`). An address with none is
 * asked as `Ds2Link` asks it.
 */

/** A frame the app sends anyway, and how its answer is told from others. */
export interface Marker {
    /** `bare`: its answer is an acknowledgement with no data. `ident`: the module's known identity. */
    kind: 'bare' | 'ident';
    control: number;
    payload: Uint8Array;
    answers(frame: Ds2Frame): boolean;
}

export interface AskOptions extends RetryOptions {
    /** A stop: it goes out before anything else, the marker included. */
    urgent?: boolean;
}

/** The heartbeat (0x9E): an acknowledgement with no data. */
export const BARE_MARKER: Marker = {
    kind: 'bare',
    control: Ds2Control.KEEP_ALIVE,
    payload: new Uint8Array(0),
    answers: (f) => f.controlOrStatus === Ds2Status.ACKNOWLEDGE && f.payload.length === 0,
};

/** Requests whose answer always carries data, so a late one is never an empty acknowledgement. */
const ANSWERED_WITH_DATA: ReadonlySet<number> = new Set([Ds2Control.IDENT, Ds2Control.READ_ERROR_MEMORY, Ds2Control.READ_MEMORY, Ds2Control.READ_IO_STATUS]);

/** No byte for this long after a marker's answer: nothing asked earlier is still being answered. */
const QUIET_MS = 500;
/** A marker with no answer this long after a late one: the module did not hear it, so it goes again. */
const UNHEARD_MS = 500;
const POLL_MS = 5;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** What may still come from one address. */
type Owed = Set<'data' | Marker['kind']>;

export class OrderedLink extends Ds2Link {
    /** The exchanges themselves. Used only while this link's own gate is held, so its gate is never contended. */
    private readonly wire: Ds2Link;
    private readonly bytes: Ds2ByteTransport;
    private readonly markers: (address: number) => readonly Marker[];
    private readonly owed = new Map<number, Owed>();
    private urgent = 0;
    private guard: SendGuard | null = null;

    constructor(transport: Ds2ByteTransport, options: Ds2LinkOptions, markers: (address: number) => readonly Marker[]) {
        super(transport, options);
        this.bytes = transport;
        this.wire = new Ds2Link(transport, options);
        this.markers = markers;
    }

    override setSendGuard(guard: SendGuard | null): void {
        super.setSendGuard(guard);
        this.guard = guard;
        this.wire.setSendGuard(guard);
    }

    override to(address: number): Ds2Target {
        const base = super.to(address);
        return {
            ...base,
            exchange: (control, payload = new Uint8Array(0), timeoutMs) => this.single(address, control, payload, timeoutMs),
            exchangeWithRetry: (control, payload = new Uint8Array(0), options = {}) => this.ask(address, control, payload, options),
        };
    }

    override exchange(control: number, payload: Uint8Array = new Uint8Array(0), timeoutMs?: number): Promise<Ds2Frame> {
        return this.single(this.address, control, payload, timeoutMs);
    }

    override exchangeWithRetry(control: number, payload: Uint8Array = new Uint8Array(0), options: AskOptions = {}): Promise<Ds2Frame> {
        return this.ask(this.address, control, payload, options);
    }

    /**
     * Run `stop` ahead of everything else: a marker being waited for is let go, a retry is not begun, and
     * reads asked for meanwhile are told the gate is held, until it has finished.
     */
    async first<T>(stop: () => Promise<T>): Promise<T> {
        this.urgent++;
        try {
            return await stop();
        } finally {
            this.urgent--;
        }
    }

    private async gated<T>(urgent: boolean, fn: () => Promise<T>): Promise<T> {
        if (this.urgent > 0 && !urgent) throw gateHeld();
        return this.withGate(fn);
    }

    /** One exchange. A heartbeat (0x9E, or the IDENT of a module without one) goes as it is: nobody reads its answer. */
    private single(address: number, control: number, payload: Uint8Array, timeoutMs?: number): Promise<Ds2Frame> {
        return this.gated(false, async () => {
            const beat = control === Ds2Control.KEEP_ALIVE || control === Ds2Control.IDENT;
            if (!beat && this.owes(address)) await this.settle(address, timeoutMs, false);
            try {
                const frame = await this.wire.to(address).exchange(control, payload, timeoutMs);
                // It may have been a late answer to something else, and the heartbeat's own still to come.
                if (beat && this.owed.has(address)) this.owe(address, control);
                return frame;
            } catch (e) {
                this.failed(address, control, e);
                throw e;
            }
        });
    }

    private ask(address: number, control: number, payload: Uint8Array, options: AskOptions): Promise<Ds2Frame> {
        const { urgent = false, ...retry } = options;
        const attempts = retry.attempts ?? 3;
        const once = async () => {
            try {
                return await this.wire.to(address).exchangeWithRetry(control, payload, { ...retry, attempts: 1 });
            } catch (e) {
                this.failed(address, control, e);
                throw e;
            }
        };
        return this.gated(urgent, async () => {
            let last: unknown;
            for (let attempt = 1; attempt <= attempts; attempt++) {
                try {
                    if (this.owes(address)) {
                        // The stop goes now. What answers it may be older than it, so it is sent again behind
                        // the marker, and that answer is the one that counts.
                        if (urgent) await once().then(() => this.owe(address, control), (e: unknown) => {
                            if (notSent(e)) throw e;
                        });
                        await this.settle(address, retry.timeoutMs, urgent);
                    }
                    return await once();
                } catch (e) {
                    last = e;
                    if (notSent(e)) throw e;
                    if (attempt === attempts) break;
                    const broken = isDs2Error(e) && e.kind === 'electrical';
                    await this.pause((broken ? this.timings.breakSettleMs : this.timings.retryDelayMs) * attempt + this.timings.resyncSettleMs, urgent);
                }
            }
            throw last;
        });
    }

    // ---- what may still come ------------------------------------------------

    private owe(address: number, control: number): void {
        const owed = this.owed.get(address) ?? new Set();
        owed.add('data');
        if (!ANSWERED_WITH_DATA.has(control)) owed.add('bare');
        if (control === Ds2Control.IDENT) owed.add('ident');
        this.owed.set(address, owed);
    }

    private failed(address: number, control: number, e: unknown): void {
        if (!notSent(e)) this.owe(address, control);
    }

    /** Whether an earlier question to this address may still be answered (and a marker can tell). */
    owes(address: number): boolean {
        return this.owed.has(address) && this.usable(address).length > 0;
    }

    /** The markers the send guard lets go to this address now. */
    private usable(address: number): readonly Marker[] {
        return this.markers(address).filter((m) => !this.guard?.(buildDs2Frame(address, m.control, m.payload)));
    }

    /** Wait, unless a stop comes: then the retry this waits for is not begun. */
    private async pause(ms: number, urgent: boolean): Promise<void> {
        const end = Date.now() + ms;
        for (let left = ms; left > 0; left = end - Date.now()) {
            this.yieldToStop(urgent);
            await sleep(Math.min(left, 20));
        }
        this.yieldToStop(urgent);
    }

    private yieldToStop(urgent: boolean): void {
        if (this.urgent > 0 && !urgent) throw gateHeld();
    }

    /**
     * Send a marker and drop what comes before its answer. A marker whose like is itself owed proves
     * nothing by its answer alone, so another is used where there is one; where there is not, the line
     * has to stay quiet for a while after it.
     */
    private async settle(address: number, timeoutMs = this.timings.responseTimeoutMs, urgent: boolean): Promise<void> {
        const owed = this.owed.get(address)!;
        const markers = this.usable(address);
        const marker = markers.find((m) => !owed.has(m.kind)) ?? markers[0];
        const request = buildDs2Frame(address, marker.control, marker.payload);
        const deadline = Date.now() + timeoutMs;
        let quietNeeded = owed.has(marker.kind);
        let heard = false;

        for (;;) {
            await this.wire.resync();
            await this.bytes.write(request);
            const seen = await this.awaitMarker(address, request, marker, deadline, urgent);
            if (seen === 'answered') break;
            owed.add(marker.kind);
            heard ||= seen === 'again';
            if (!heard) {
                throw new Ds2Error('READ_TIMEOUT', `No answer from 0x${address.toString(16)} to the frame sent to clear late answers`, { kind: 'timeout' });
            }
            quietNeeded = true;
            // It answers, but never as the marker's answer is known: a quiet line then has to do.
            if (seen === 'silent' || Date.now() >= deadline) break;
        }
        if (quietNeeded) await this.quiet(urgent);
        this.owed.delete(address);
    }

    private async awaitMarker(address: number, request: Uint8Array, marker: Marker, deadline: number, urgent: boolean): Promise<'answered' | 'again' | 'silent'> {
        let echoed = false;
        let other = false;
        let until = deadline;
        for (;;) {
            const head = await this.take(2, until, urgent);
            if (!head) return other ? 'again' : 'silent';
            const rest = head[0] === address && head[1] >= DS2_MIN_FRAME_LENGTH ? await this.take(head[1] - 2, deadline, urgent) : null;
            let frame: Ds2Frame | null = null;
            const bytes = Uint8Array.of(...head, ...(rest ?? []));
            try {
                if (rest) frame = parseDs2Frame(bytes);
            } catch {
                /* two frames ran into each other: ask again */
            }
            if (!frame) {
                await sleep(UNHEARD_MS / 5);
                return 'again';
            }
            if (!echoed && bytes.length === request.length && bytes.every((b, i) => b === request[i])) echoed = true;
            else if (echoed && marker.answers(frame)) return 'answered';
            else {
                other = true;
                until = Math.min(deadline, Date.now() + UNHEARD_MS);
            }
        }
    }

    private async take(count: number, until: number, urgent: boolean): Promise<Uint8Array | null> {
        while (this.bytes.bufferedLength() < count && !this.bytes.hasReadError()) {
            this.yieldToStop(urgent);
            if (Date.now() >= until) return null;
            await sleep(POLL_MS);
        }
        return this.bytes.readExact(count, 1);
    }

    private async quiet(urgent: boolean): Promise<void> {
        let last = Date.now();
        while (Date.now() - last < QUIET_MS) {
            this.yieldToStop(urgent);
            await sleep(POLL_MS);
            if (this.bytes.bufferedLength() > 0) {
                this.bytes.purge();
                last = Date.now();
            }
        }
    }
}

function gateHeld(): Ds2Error {
    return new Ds2Error('GATE_HELD', 'A stop is going out', { kind: 'protocol' });
}

/** Nothing went on the wire, so nothing can come back late. */
function notSent(e: unknown): boolean {
    return isDs2Error(e) && (e.code === 'NOT_SENT' || e.code === 'GATE_HELD');
}
