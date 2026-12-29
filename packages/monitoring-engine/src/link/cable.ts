/**
 * The cable the session talks through: Mate (`../mate`, a copy of mushitaro/mate-tsunagi) with the
 * settings and words of this app. `CarLink` talks through it.
 *
 * Mate moves bytes and knows neither DS2 nor its errors. The line settings, the error codes the
 * screens and the failure reports read, and `?transport=` are added here.
 */
import { Ds2Error, type Ds2ByteTransport, type Ds2ErrorCode, type Ds2ErrorKind, type LinkTiming, type TransportKind } from '@tsunagi/ds2-core';
import {
    CableError,
    WebSerialCable,
    WebUsbFtdiCable,
    cableSupport,
    chooseCable,
    type CableErrorCode,
    type CablePort,
    type CableSupport,
    type LineSettings,
    type SerialPortLike,
} from '../mate/index.ts';

/**
 * DS2 uses even parity: with 8N1 every byte that has an even number of set bits is a framing error, and
 * the first byte of every DME answer is one. DTR and RTS stay low; some K+DCAN cables switch on them.
 */
export const DS2_LINE: LineSettings = { baudRate: 9600, dataBits: 8, parity: 'even', stopBits: 1, dtr: false, rts: false };

/**
 * How long the FTDI chip holds a short answer, in ms. A recording asks in small round trips, so it
 * wants the answer sooner; the rest of the time that would only wake the page 250 times a second.
 */
const LATENCY_MS = { log: 4, idle: 16 } as const;

const DS2_CODE: Record<CableErrorCode, { code: Ds2ErrorCode; kind: Ds2ErrorKind }> = {
    'unsupported-browser': { code: 'PORT_UNSUPPORTED', kind: 'protocol' },
    'unsupported-cable': { code: 'DEVICE_UNSUPPORTED', kind: 'protocol' },
    'not-connected': { code: 'PORT_NOT_OPEN', kind: 'protocol' },
    timeout: { code: 'READ_TIMEOUT', kind: 'timeout' },
    'receive-failed': { code: 'READ_FAILED', kind: 'electrical' },
    'send-failed': { code: 'WRITE_FAILED', kind: 'electrical' },
};

/** What the browser offers, and `location.search`. Null while the page is prerendered: there is no browser yet. */
export interface CableEnv extends CableSupport {
    readonly search: string;
}

function readCableEnv(): CableEnv | null {
    if (typeof navigator === 'undefined' || typeof location === 'undefined') return null;
    return { ...cableSupport(), search: location.search };
}

/**
 * Which way this browser reaches the car. `?transport=webusb` and `?transport=webserial` pin one, and
 * answer 'none' where it is missing: whoever typed it is testing that path, not the other.
 */
export function detectTransportKind(env: CableEnv | null = readCableEnv()): TransportKind {
    if (!env) return 'none';
    const forced = new URLSearchParams(env.search).get('transport');
    if (forced === 'webusb') return env.webUsb ? 'web-usb-ftdi' : 'none';
    if (forced === 'webserial') return env.webSerial ? 'web-serial' : 'none';
    const cable = chooseCable(env);
    return cable === 'webusb-ftdi' ? 'web-usb-ftdi' : (cable ?? 'none');
}

export interface SelectedTransport {
    kind: Exclude<TransportKind, 'none'>;
    transport: CableTransport;
}

export function createDs2Transport(env: CableEnv | null = readCableEnv()): SelectedTransport {
    const kind = detectTransportKind(env);
    switch (kind) {
        case 'web-serial':
            return { kind, transport: new CableTransport(new WebSerialCable(DS2_LINE)) };
        case 'web-usb-ftdi':
            return { kind, transport: new CableTransport(new WebUsbFtdiCable(DS2_LINE, { latencyMs: LATENCY_MS.idle })) };
        default:
            throw new Ds2Error(
                'PORT_UNSUPPORTED',
                'This browser cannot reach a USB cable. Use Chrome or Edge on a computer, or Chrome for Android with a USB OTG adapter.',
                { kind: 'protocol' },
            );
    }
}

/** A serial port that is already at hand: one the browser was allowed before, or the practice car's. */
export function serialTransport(requestPort: () => Promise<SerialPortLike>): CableTransport {
    return new CableTransport(new WebSerialCable(DS2_LINE, { requestPort }));
}

export class CableTransport implements Ds2ByteTransport {
    readonly cable: CablePort;
    /** Whether a recording runs. It asks in many small round trips. */
    private recording = false;

    constructor(cable: CablePort) {
        this.cable = cable;
    }

    open(): Promise<void> {
        return this.cable.connect().catch(asDs2Error);
    }

    close(): Promise<void> {
        return this.cable.disconnect();
    }

    write(bytes: Uint8Array): Promise<void> {
        return this.cable.send(bytes).catch(asDs2Error);
    }

    readExact(length: number, timeoutMs: number): Promise<Uint8Array> {
        return this.cable.take(length, timeoutMs).catch((e: unknown) =>
            // What had arrived is still queued. A failure report reads the count to say where the line went quiet.
            asDs2Error(e, { expected: length, received: this.cable.queued, timeoutMs }),
        );
    }

    purge(): void {
        this.cable.discard();
    }

    bufferedLength(): number {
        return this.cable.queued;
    }

    hasReadError(): boolean {
        return this.cable.fault !== null;
    }

    peekReadError(): Error | null {
        return this.cable.fault;
    }

    recoverRead(settleMs?: number): Promise<void> {
        return this.cable.resume(settleMs).catch(asDs2Error);
    }

    setTiming(timing: LinkTiming | null): void {
        this.cable.observe(
            timing && {
                arrived: (at) => timing.rx(at),
                sendStarted: (at) => timing.writeStart(at),
                sendFinished: (at) => timing.writeEnd(at),
                waitStarted: (at) => timing.parkStart(at),
                waitFinished: (at) => timing.parkEnd(at),
            },
        );
    }

    /**
     * How long bytes may be held between the wire and the page. The link adds it to its waits, and listens
     * that long after every answer for bytes that do not belong there. In a recording that listening would
     * be the largest part of the pause between two polls, so it is given up there: the waits themselves are
     * long enough for the cable (`CarLink`), and stray bytes are thrown away before the next request.
     */
    get deliveryMs(): number {
        return this.recording ? 0 : LATENCY_MS.idle;
    }

    /** Never rejects: a chip that refuses records more slowly, and the recording is what matters. */
    async setLatency(mode: 'log' | 'idle'): Promise<void> {
        this.recording = mode === 'log';
        await this.cable.setLatency?.(LATENCY_MS[mode]).catch(() => {});
    }
}

/** Anything that is not the cable's own error, such as a closed port chooser, passes through. */
function asDs2Error(e: unknown, detail: Record<string, unknown> = {}): never {
    throw cableError(e, detail) ?? e;
}

/** The cable's own error in the app's words, or null when it is something else. */
export function cableError(e: unknown, detail: Record<string, unknown> = {}): Ds2Error | null {
    if (!(e instanceof CableError)) return null;
    const { code, kind } = DS2_CODE[e.code];
    const errorName = e.cause instanceof Error ? { errorName: e.cause.name } : {};
    return new Ds2Error(code, e.message, { kind, detail: { ...detail, ...errorName }, cause: e });
}
