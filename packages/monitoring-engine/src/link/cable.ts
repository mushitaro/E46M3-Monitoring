/**
 * The cable: Mate's (`../mate`) with the line settings, the error words and the choice of this app.
 *
 * Mate moves bytes and knows neither DS2 nor its errors. Which way a browser reaches the car is decided
 * by ds2-core's `detectTransportKind`, `?transport=` included.
 */
import { Ds2Error, detectTransportKind, type Ds2ErrorCode, type Ds2ErrorKind, type TransportKind } from '@tsunagi/ds2-core';
import { CableError, WebSerialCable, WebUsbFtdiCable, type CableErrorCode, type CablePort, type LineSettings, type SerialPortLike } from '../mate/index.ts';

/**
 * DS2 uses even parity: with 8N1 every byte that has an even number of set bits is a framing error, and
 * the first byte of every DME answer is one. DTR and RTS stay low; some K+DCAN cables switch on them.
 */
export const DS2_LINE: LineSettings = { baudRate: 9600, dataBits: 8, parity: 'even', stopBits: 1, dtr: false, rts: false };

/**
 * How long the FTDI chip holds a short answer, in ms. A recording asks in small round trips, so it
 * wants the answer sooner; the rest of the time that would only wake the page 250 times a second.
 */
export const LATENCY_MS = { log: 4, idle: 16 } as const;

export interface SelectedCable {
    kind: Exclude<TransportKind, 'none'>;
    cable: CablePort;
}

/** The cable this browser can use. It is decided at connect time, so an adapter plugged in later counts. */
export function createCable(): SelectedCable {
    const kind = detectTransportKind();
    switch (kind) {
        case 'web-serial':
            return { kind, cable: new WebSerialCable(DS2_LINE) };
        case 'web-usb-ftdi':
            return { kind, cable: new WebUsbFtdiCable(DS2_LINE, { latencyMs: LATENCY_MS.idle }) };
        default:
            throw new Ds2Error(
                'PORT_UNSUPPORTED',
                'This browser cannot reach a USB cable. Use Chrome or Edge on a computer, or Chrome for Android with a USB OTG adapter.',
                { kind: 'protocol' },
            );
    }
}

/** A serial port that is already at hand: one the browser was allowed before, or the practice car's. */
export function serialCable(requestPort: () => Promise<SerialPortLike>): SelectedCable {
    return { kind: 'web-serial', cable: new WebSerialCable(DS2_LINE, { requestPort }) };
}

const DS2_CODE: Record<CableErrorCode, { code: Ds2ErrorCode; kind: Ds2ErrorKind }> = {
    'unsupported-browser': { code: 'PORT_UNSUPPORTED', kind: 'protocol' },
    'unsupported-cable': { code: 'DEVICE_UNSUPPORTED', kind: 'protocol' },
    'not-connected': { code: 'PORT_NOT_OPEN', kind: 'protocol' },
    timeout: { code: 'READ_TIMEOUT', kind: 'timeout' },
    'receive-failed': { code: 'READ_FAILED', kind: 'electrical' },
    'send-failed': { code: 'WRITE_FAILED', kind: 'electrical' },
};

/** The cable's own error in the app's words. Anything else, such as a closed port chooser, is given back as it is. */
export function cableError(e: unknown): unknown {
    if (!(e instanceof CableError)) return e;
    const { code, kind } = DS2_CODE[e.code];
    return new Ds2Error(code, e.message, { kind, detail: e.cause instanceof Error ? { errorName: e.cause.name } : {}, cause: e });
}
